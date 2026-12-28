use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::diff::StablePrefixTracker;
use super::ffi::{LoadedSession, TranscribeRuntime};
use super::overlay;
use super::resample::pcm_rms;
use super::settings::{
    is_valid_gguf, model_path, models_dir, MODEL_DOWNLOAD_URL, MODEL_EXPECTED_BYTES, MODEL_FILENAME,
};

const IDLE_UNLOAD_SECONDS: u64 = 300;
const BASE_PREVIEW_INTERVAL_MS: u64 = 750;
const SLOW_PREVIEW_INTERVAL_MS: u64 = 1800;
const MIN_PREVIEW_SAMPLES: usize = 8_800; // ~0.55s at 16 kHz
const MIN_FINAL_SAMPLES: usize = 2_880; // ~0.18s at 16 kHz
const MAX_GPU_PREVIEW_SAMPLES: usize = 35 * 16_000;

pub enum WorkerCmd {
    Audio(Vec<f32>),
    Stop(mpsc::Sender<Result<String, String>>),
    Cancel,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressPayload {
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub status: String,
    pub error: Option<String>,
}

pub struct VoiceEngine {
    session: Arc<Mutex<Option<LoadedSession>>>,
    backend_label: Arc<Mutex<Option<String>>>,
    in_use: Arc<AtomicBool>,
    is_loading: Arc<AtomicBool>,
    last_activity_s: Arc<AtomicU64>,
    is_downloading: Arc<AtomicBool>,
    cancel_download: Arc<AtomicBool>,
}

impl VoiceEngine {
    pub fn new() -> Arc<Self> {
        let engine = Arc::new(Self {
            session: Arc::new(Mutex::new(None)),
            backend_label: Arc::new(Mutex::new(None)),
            in_use: Arc::new(AtomicBool::new(false)),
            is_loading: Arc::new(AtomicBool::new(false)),
            last_activity_s: Arc::new(AtomicU64::new(epoch_now())),
            is_downloading: Arc::new(AtomicBool::new(false)),
            cancel_download: Arc::new(AtomicBool::new(false)),
        });

        let weak = Arc::downgrade(&engine);
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(30));
            let Some(eng) = weak.upgrade() else {
                break;
            };
            eng.maybe_unload_idle();
        });

        engine
    }

    pub fn is_loaded(&self) -> bool {
        self.session.lock().map(|g| g.is_some()).unwrap_or(false)
    }

    pub fn is_loading(&self) -> bool {
        self.is_loading.load(Ordering::Acquire)
    }

    pub fn is_downloading(&self) -> bool {
        self.is_downloading.load(Ordering::Acquire)
    }

    pub fn active_backend(&self) -> Option<String> {
        self.backend_label.lock().ok().and_then(|g| g.clone())
    }

    pub fn runtime_status(&self) -> (bool, Option<String>) {
        if self.is_loaded() {
            return (true, None);
        }
        match TranscribeRuntime::runtime_dll_present() {
            Ok(()) => (true, None),
            Err(err) => (false, Some(err)),
        }
    }

    pub fn unload_now(&self) -> bool {
        if self.in_use.load(Ordering::Acquire) {
            return false;
        }
        let Ok(mut guard) = self.session.lock() else {
            return false;
        };
        let was_loaded = guard.take().is_some();
        if let Ok(mut b) = self.backend_label.lock() {
            *b = None;
        }
        was_loaded
    }

    pub fn touch(&self) {
        self.last_activity_s.store(epoch_now(), Ordering::Release);
    }

    fn maybe_unload_idle(&self) {
        if self.in_use.load(Ordering::Acquire) {
            return;
        }
        let elapsed = epoch_now().saturating_sub(self.last_activity_s.load(Ordering::Acquire));
        if elapsed < IDLE_UNLOAD_SECONDS {
            return;
        }
        if let Ok(mut guard) = self.session.try_lock() {
            if guard.is_some() {
                *guard = None;
                if let Ok(mut b) = self.backend_label.lock() {
                    *b = None;
                }
            }
        }
    }

    pub fn ensure_loaded(&self, app: &AppHandle) -> Result<(), String> {
        self.touch();
        let mut guard = self
            .session
            .lock()
            .map_err(|_| "Motor de voz ocupado".to_string())?;
        if guard.is_some() {
            return Ok(());
        }
        let path = model_path(app)?;
        if is_valid_gguf(&path).is_none() {
            return Err("Falta descargar el modelo de voz Parakeet TDT 0.6B v3.".to_string());
        }
        self.is_loading.store(true, Ordering::Release);
        let _loading_guard = InUseGuard(Arc::clone(&self.is_loading));
        let _ = app.emit("voice-state-changed", ());
        let loaded = LoadedSession::open(&path)?;
        if let Ok(mut b) = self.backend_label.lock() {
            *b = Some(loaded.backend_label.clone());
        }
        *guard = Some(loaded);
        self.touch();
        Ok(())
    }

    pub fn warmup_async(self: &Arc<Self>, app: AppHandle, delay_ms: u64) {
        if self.is_loaded() || self.is_loading() || self.is_downloading() {
            return;
        }
        let eng = Arc::clone(self);
        std::thread::spawn(move || {
            if delay_ms > 0 {
                std::thread::sleep(Duration::from_millis(delay_ms));
            }
            if eng.is_loaded() || eng.is_loading() || eng.is_downloading() {
                return;
            }
            let _ = eng.ensure_loaded(&app);
            let _ = app.emit("voice-state-changed", ());
        });
    }

    pub fn spawn_dictation_worker(self: &Arc<Self>, app: AppHandle, rx: mpsc::Receiver<WorkerCmd>) {
        let eng = Arc::clone(self);
        std::thread::spawn(move || {
            eng.in_use.store(true, Ordering::Release);
            let _guard = InUseGuard(Arc::clone(&eng.in_use));
            eng.run_worker(app, rx);
        });
    }

    fn run_worker(&self, app: AppHandle, rx: mpsc::Receiver<WorkerCmd>) {
        // Warm/load the model while incoming mic frames queue safely in `rx`.
        let load_res = self.ensure_loaded(&app);
        let mut leased = match load_res {
            Ok(()) => self.session.lock().ok().and_then(|mut g| g.take()),
            Err(err) => {
                let _ = app.emit("voice-error", &err);
                drain_to_stop_err(rx, err);
                return;
            }
        };

        let Some(mut session) = leased.take() else {
            let err = "No se pudo reservar el motor de transcripción.".to_string();
            drain_to_stop_err(rx, err);
            return;
        };

        let result = if session.supports_streaming {
            self.run_native_stream(&app, &mut session, rx)
        } else {
            self.run_periodic_preview(&app, &mut session, rx)
        };

        // Return session so subsequent dictations stay instant.
        if let Ok(mut guard) = self.session.lock() {
            *guard = Some(session);
        }
        self.touch();

        if let Some((reply, text_res)) = result {
            let _ = reply.send(text_res);
        }
    }

    fn run_native_stream(
        &self,
        app: &AppHandle,
        session: &mut LoadedSession,
        rx: mpsc::Receiver<WorkerCmd>,
    ) -> Option<(mpsc::Sender<Result<String, String>>, Result<String, String>)> {
        if let Err(err) = session.stream_begin() {
            return drain_to_stop_err(rx, err);
        }
        while let Ok(cmd) = rx.recv() {
            match cmd {
                WorkerCmd::Audio(chunk) => {
                    self.touch();
                    if let Ok((c, t)) = session.stream_feed(&chunk) {
                        if c || t {
                            let (committed, tentative, _) = session.stream_text();
                            overlay::emit_stream_text(app, &committed, &tentative);
                        }
                    }
                }
                WorkerCmd::Stop(reply) => {
                    let out = session.stream_finalize().map(|s| s.trim().to_string());
                    return Some((reply, out));
                }
                WorkerCmd::Cancel => {
                    session.stream_reset();
                    return None;
                }
            }
        }
        session.stream_reset();
        None
    }

    fn run_periodic_preview(
        &self,
        app: &AppHandle,
        session: &mut LoadedSession,
        rx: mpsc::Receiver<WorkerCmd>,
    ) -> Option<(mpsc::Sender<Result<String, String>>, Result<String, String>)> {
        let mut pcm_all: Vec<f32> = Vec::with_capacity(16_000 * 12);
        let mut tracker = StablePrefixTracker::new();
        let mut last_preview = Instant::now();
        let mut last_preview_len = 0usize;
        let mut preview_interval = Duration::from_millis(BASE_PREVIEW_INTERVAL_MS);
        let stop_reply: mpsc::Sender<Result<String, String>>;

        'loop_rx: loop {
            match rx.recv_timeout(Duration::from_millis(60)) {
                Ok(WorkerCmd::Audio(chunk)) => {
                    self.touch();
                    pcm_all.extend_from_slice(&chunk);
                }
                Ok(WorkerCmd::Stop(reply)) => {
                    while let Ok(extra) = rx.try_recv() {
                        match extra {
                            WorkerCmd::Audio(chunk) => pcm_all.extend_from_slice(&chunk),
                            WorkerCmd::Cancel => return None,
                            WorkerCmd::Stop(_) => {}
                        }
                    }
                    stop_reply = reply;
                    break 'loop_rx;
                }
                Ok(WorkerCmd::Cancel) => {
                    return None;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return None,
            }

            let new_samples = pcm_all.len().saturating_sub(last_preview_len);
            if pcm_all.len() >= MIN_PREVIEW_SAMPLES
                && pcm_all.len() <= MAX_GPU_PREVIEW_SAMPLES
                && new_samples >= 4_000
                && last_preview.elapsed() >= preview_interval
                && pcm_rms(&pcm_all) > 0.0025
            {
                let started = Instant::now();
                if let Ok(hypothesis) = session.transcribe_pcm(&pcm_all) {
                    let snap = tracker.update(&hypothesis);
                    if !snap.committed.is_empty() || !snap.tentative.is_empty() {
                        overlay::emit_stream_text(app, &snap.committed, &snap.tentative);
                    }
                }
                let elapsed = started.elapsed();
                if elapsed > Duration::from_millis(450) {
                    preview_interval = Duration::from_millis(SLOW_PREVIEW_INTERVAL_MS);
                }
                last_preview = Instant::now();
                last_preview_len = pcm_all.len();
            }
        }

        let reply = stop_reply;
        if pcm_all.len() < MIN_FINAL_SAMPLES || pcm_rms(&pcm_all) < 0.0022 {
            return Some((reply, Ok(String::new())));
        }

        let final_text = session.transcribe_pcm(&pcm_all);
        Some((reply, final_text))
    }

    pub fn start_download(self: &Arc<Self>, app: AppHandle) -> Result<(), String> {
        if self
            .is_downloading
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return Err("Ya hay una descarga de modelo en curso.".to_string());
        }
        self.cancel_download.store(false, Ordering::Release);
        let _ = app.emit("voice-state-changed", ());

        let eng = Arc::clone(self);
        std::thread::spawn(move || {
            let res = eng.download_blocking(&app);
            eng.is_downloading.store(false, Ordering::Release);
            match res {
                Ok(()) => {
                    let _ = app.emit(
                        "voice-download-progress",
                        DownloadProgressPayload {
                            downloaded_bytes: MODEL_EXPECTED_BYTES,
                            total_bytes: MODEL_EXPECTED_BYTES,
                            percent: 100.0,
                            status: "completed".to_string(),
                            error: None,
                        },
                    );
                    if super::settings::load_settings(&app).enabled {
                        eng.warmup_async(app.clone(), 0);
                    }
                    let _ = app.emit("voice-state-changed", ());
                }
                Err(err) => {
                    let cancelled = eng.cancel_download.load(Ordering::Acquire);
                    let _ = app.emit(
                        "voice-download-progress",
                        DownloadProgressPayload {
                            downloaded_bytes: 0,
                            total_bytes: MODEL_EXPECTED_BYTES,
                            percent: 0.0,
                            status: if cancelled { "cancelled" } else { "error" }.to_string(),
                            error: if cancelled { None } else { Some(err) },
                        },
                    );
                    let _ = app.emit("voice-state-changed", ());
                }
            }
        });

        Ok(())
    }

    pub fn cancel_model_download(&self) {
        self.cancel_download.store(true, Ordering::Release);
    }

    fn download_blocking(&self, app: &AppHandle) -> Result<(), String> {
        let dir = models_dir(app)?;
        fs::create_dir_all(&dir)
            .map_err(|e| format!("No se pudo crear la carpeta de modelos: {e}"))?;
        let dest = dir.join(MODEL_FILENAME);
        let part = dest.with_extension("gguf.part");

        let agent = ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(20))
            .timeout_read(Duration::from_secs(30))
            .build();
        let resp = agent
            .get(MODEL_DOWNLOAD_URL)
            .call()
            .map_err(|e| format!("No se pudo conectar para descargar el modelo: {e}"))?;

        let total_bytes = resp
            .header("Content-Length")
            .and_then(|s| s.parse::<u64>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(MODEL_EXPECTED_BYTES);

        let mut reader = resp.into_reader();
        let mut out = File::create(&part)
            .map_err(|e| format!("No se pudo crear archivo temporal de descarga: {e}"))?;

        let mut buf = vec![0u8; 64 * 1024];
        let mut downloaded: u64 = 0;
        let mut checked_magic = false;
        let mut last_emit = Instant::now();

        loop {
            if self.cancel_download.load(Ordering::Acquire) {
                drop(out);
                let _ = fs::remove_file(&part);
                return Err("Descarga cancelada".to_string());
            }
            let n = reader
                .read(&mut buf)
                .map_err(|e| format!("Error de lectura durante la descarga: {e}"))?;
            if n == 0 {
                break;
            }
            if !checked_magic {
                checked_magic = true;
                if n < 4 || &buf[..4] != b"GGUF" {
                    drop(out);
                    let _ = fs::remove_file(&part);
                    return Err(
                        "El archivo descargado no tiene encabezado GGUF válido.".to_string()
                    );
                }
            }
            out.write_all(&buf[..n])
                .map_err(|e| format!("No se pudo escribir el modelo en disco: {e}"))?;
            downloaded += n as u64;

            if last_emit.elapsed() >= Duration::from_millis(120) {
                last_emit = Instant::now();
                let percent = ((downloaded as f64 / total_bytes.max(1) as f64) * 100.0).min(99.9);
                let _ = app.emit(
                    "voice-download-progress",
                    DownloadProgressPayload {
                        downloaded_bytes: downloaded,
                        total_bytes,
                        percent,
                        status: "downloading".to_string(),
                        error: None,
                    },
                );
            }
        }

        out.flush()
            .map_err(|e| format!("Error al finalizar la escritura del modelo: {e}"))?;
        drop(out);

        if self.cancel_download.load(Ordering::Acquire) {
            let _ = fs::remove_file(&part);
            return Err("Descarga cancelada".into());
        }
        if is_valid_gguf(&part).is_none() {
            let _ = fs::remove_file(&part);
            return Err("La descarga terminó incompleta o dañada.".to_string());
        }

        if dest.exists() {
            let _ = fs::remove_file(&dest);
        }
        fs::rename(&part, &dest).map_err(|e| format!("No se pudo guardar el modelo final: {e}"))?;
        Ok(())
    }
}

fn drain_to_stop_err(
    rx: mpsc::Receiver<WorkerCmd>,
    err: String,
) -> Option<(mpsc::Sender<Result<String, String>>, Result<String, String>)> {
    while let Ok(cmd) = rx.recv() {
        match cmd {
            WorkerCmd::Stop(reply) => return Some((reply, Err(err))),
            WorkerCmd::Cancel => return None,
            WorkerCmd::Audio(_) => {}
        }
    }
    None
}

struct InUseGuard(Arc<AtomicBool>);
impl Drop for InUseGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

fn epoch_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub fn valid_model_size(path: &Path) -> Option<u64> {
    is_valid_gguf(path)
}
