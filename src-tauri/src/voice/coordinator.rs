use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

use super::audio::{list_input_devices, start_capture, MicCaptureHandle};
use super::engine::{valid_model_size, VoiceEngine, WorkerCmd};
use super::inject::inject_text;
use super::overlay;
use super::settings::{
    load_settings, model_location, model_path, save_settings, VoiceActivationMode, VoiceSettings,
    MODEL_DISPLAY_NAME, MODEL_EXPECTED_BYTES,
};
use super::sound;

const ESCAPE_ACCELERATOR: &str = "Escape";
const DEBOUNCE_MS: u64 = 35;
const HOLD_RELEASE_GRACE_MS: u64 = 55;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatusDto {
    pub settings_error: Option<String>,
    pub shortcut_unavailable: bool,
    pub settings: VoiceSettings,
    pub model_name: String,
    pub model_installed: bool,
    pub model_shared: bool,
    pub model_size_bytes: u64,
    pub model_expected_bytes: u64,
    pub model_loaded: bool,
    pub model_loading: bool,
    pub is_downloading: bool,
    pub active_backend: Option<String>,
    pub is_recording: bool,
    pub is_transcribing: bool,
    pub runtime_available: bool,
    pub runtime_error: Option<String>,
}

#[derive(Clone)]
struct ActiveDictation {
    pulse_id: Option<String>,
    capture: Arc<Mutex<Option<MicCaptureHandle>>>,
    worker_tx: mpsc::Sender<WorkerCmd>,
}

#[derive(Clone, Serialize)]
struct PulseDictationResult {
    id: String,
    text: Option<String>,
    error: Option<String>,
}

fn emit_pulse_result(app: &AppHandle, id: String, text: Option<String>, error: Option<String>) {
    let result = PulseDictationResult { id, text, error };
    let _ = app.emit_to("pulso-compact", "pulse-dictation-result", result.clone());
    let _ = app.emit_to("main", "pulse-dictation-result", result);
}

pub struct VoiceCoordinator {
    engine: Arc<VoiceEngine>,
    settings: Mutex<VoiceSettings>,
    registered_shortcut: Mutex<Option<Shortcut>>,
    theme: Mutex<String>,
    active: Mutex<Option<ActiveDictation>>,
    is_recording: AtomicBool,
    is_transcribing: AtomicBool,
    shortcut_paused: AtomicBool,
    last_press_ms: AtomicU64,
    release_gen: Arc<AtomicU64>,
    dictation_gen: Arc<AtomicU64>,
}

impl VoiceCoordinator {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            engine: VoiceEngine::new(),
            settings: Mutex::new(VoiceSettings::default()),
            registered_shortcut: Mutex::new(None),
            theme: Mutex::new("orbital".to_string()),
            active: Mutex::new(None),
            is_recording: AtomicBool::new(false),
            is_transcribing: AtomicBool::new(false),
            shortcut_paused: AtomicBool::new(false),
            last_press_ms: AtomicU64::new(0),
            release_gen: Arc::new(AtomicU64::new(0)),
            dictation_gen: Arc::new(AtomicU64::new(0)),
        })
    }

    pub fn init(&self, app: &AppHandle) {
        let loaded = load_settings(app);
        if let Ok(mut guard) = self.settings.lock() {
            *guard = loaded.clone();
        }
        if loaded.enabled {
            let _ = self.apply_global_shortcut(app, &loaded);
            overlay::prewarm_overlay(app);
            self.warmup_if_installed(app, 900);
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.settings.lock().map(|g| g.enabled).unwrap_or(false)
    }

    pub fn status(&self, app: &AppHandle) -> VoiceStatusDto {
        let settings = self.settings.lock().map(|g| g.clone()).unwrap_or_default();
        let location = model_location(app).ok();
        let size = location.as_ref().and_then(|(p, _)| valid_model_size(p));
        let (runtime_available, runtime_error) = self.engine.runtime_status();
        VoiceStatusDto {
            settings_error: super::settings::preferences_error(app),
            shortcut_unavailable: settings.enabled
                && !self.shortcut_paused.load(Ordering::Acquire)
                && self.registered_shortcut.lock().is_ok_and(|r| r.is_none()),
            settings,
            model_name: MODEL_DISPLAY_NAME.to_string(),
            model_installed: size.is_some(),
            model_shared: size.is_some() && location.is_some_and(|(_, shared)| shared),
            model_size_bytes: size.unwrap_or(0),
            model_expected_bytes: MODEL_EXPECTED_BYTES,
            model_loaded: self.engine.is_loaded(),
            model_loading: self.engine.is_loading(),
            is_downloading: self.engine.is_downloading(),
            active_backend: self.engine.active_backend(),
            is_recording: self.is_recording.load(Ordering::Acquire),
            is_transcribing: self.is_transcribing.load(Ordering::Acquire),
            runtime_available,
            runtime_error,
        }
    }

    pub fn list_microphones(&self) -> Vec<String> {
        list_input_devices()
    }

    pub fn set_theme(&self, app: &AppHandle, theme: String) {
        let clean = if theme == "mineral" {
            "mineral"
        } else {
            "orbital"
        }
        .to_string();
        if let Ok(mut guard) = self.theme.lock() {
            *guard = clean.clone();
        }
        overlay::emit_theme(app, &clean);
    }

    pub fn update_settings(
        &self,
        app: &AppHandle,
        next: VoiceSettings,
    ) -> Result<VoiceSettings, String> {
        let previous = self.settings.lock().map_err(|e| e.to_string())?.clone();
        if next.enabled && !previous.enabled {
            let status = self.status(app);
            if !status.runtime_available || !status.model_installed {
                return Err("Prepará el motor y el modelo en Voz y sonidos.".into());
            }
            if self.list_microphones().is_empty() {
                return Err("Revisá el micrófono y los permisos de Windows.".into());
            }
        }
        self.apply_global_shortcut(app, &next)?;
        let saved = match save_settings(app, next) {
            Ok(settings) => settings,
            Err(error) => {
                let _ = self.apply_global_shortcut(app, &previous);
                return Err(error);
            }
        };
        if let Ok(mut guard) = self.settings.lock() {
            *guard = saved.clone();
        }
        if saved.enabled {
            overlay::prewarm_overlay(app);
            self.warmup_if_installed(app, 150);
        } else {
            self.cancel_recording(app);
            self.engine.unload_now();
            overlay::destroy_overlay(app);
        }
        super::tray::sync_voice_enabled(saved.enabled);
        let _ = app.emit("voice-state-changed", ());
        Ok(saved)
    }

    pub fn set_enabled(&self, app: &AppHandle, enabled: bool) -> Result<VoiceSettings, String> {
        let mut next = self.settings.lock().map(|g| g.clone()).unwrap_or_default();
        next.enabled = enabled;
        self.update_settings(app, next)
    }

    pub fn unload_model(&self, app: &AppHandle) -> bool {
        let freed = self.engine.unload_now();
        let _ = app.emit("voice-state-changed", ());
        freed
    }

    pub fn set_shortcut_paused(&self, app: &AppHandle, paused: bool) {
        self.shortcut_paused.store(paused, Ordering::Release);
        if paused {
            if let Ok(mut reg) = self.registered_shortcut.lock() {
                if let Some(previous) = *reg {
                    if app.global_shortcut().unregister(previous).is_ok() {
                        *reg = None;
                    }
                }
            }
        } else {
            let needs_register = self
                .registered_shortcut
                .lock()
                .map(|reg| reg.is_none())
                .unwrap_or(false);
            if needs_register {
                if let Ok(settings) = self.settings.lock().map(|g| g.clone()) {
                    if settings.enabled {
                        let _ = self.apply_global_shortcut(app, &settings);
                    }
                }
            }
        }
    }

    pub fn warmup_if_installed(&self, app: &AppHandle, delay_ms: u64) {
        if !self.is_enabled() {
            return;
        }
        if model_path(app)
            .ok()
            .and_then(|p| valid_model_size(&p))
            .is_some()
        {
            self.engine.warmup_async(app.clone(), delay_ms);
        }
    }

    pub fn start_download(&self, app: &AppHandle) -> Result<(), String> {
        if !self.engine.runtime_status().0 {
            return Err("Falta el motor de dictado en esta instalación.".into());
        }
        if model_location(app)?.1 {
            return Err(
                "El modelo de dictado ya está disponible en la instalación de Pulso.".into(),
            );
        }
        self.engine.start_download(app.clone())
    }

    pub fn cancel_download(&self) {
        self.engine.cancel_model_download();
    }

    pub fn toggle_manual(self: &Arc<Self>, app: &AppHandle) -> Result<(), String> {
        if self.is_recording.load(Ordering::Acquire) {
            if self.finish_recording(app, None) {
                Ok(())
            } else {
                Err("Ya hay un dictado en curso.".to_string())
            }
        } else {
            self.begin_recording(app, None)
        }
    }

    pub fn control_pulse_dictation(
        self: &Arc<Self>,
        app: &AppHandle,
        id: String,
        finish: bool,
    ) -> Result<(), String> {
        if !finish {
            return self.begin_recording(app, Some(id));
        }
        if self.finish_recording(app, Some(&id)) {
            Ok(())
        } else {
            Err("El dictado de Pulso ya terminó.".to_string())
        }
    }

    pub fn handle_shortcut_input(
        self: &Arc<Self>,
        app: &AppHandle,
        shortcut: &Shortcut,
        state: ShortcutState,
    ) {
        if shortcut.key == Code::Escape && shortcut.mods.is_empty() {
            if state == ShortcutState::Pressed && self.is_recording.load(Ordering::Acquire) {
                self.cancel_recording(app);
            }
            return;
        }

        if self.shortcut_paused.load(Ordering::Acquire) {
            return;
        }

        let settings = self.settings.lock().map(|g| g.clone()).unwrap_or_default();
        if !settings.enabled {
            return;
        }

        match (settings.mode, state) {
            (VoiceActivationMode::Hold, ShortcutState::Pressed) => {
                // Cancel any pending key-repeat release grace timer immediately.
                self.release_gen.fetch_add(1, Ordering::AcqRel);
                if self.is_recording.load(Ordering::Acquire) {
                    return;
                }
                if !self.debounce_pass() {
                    return;
                }
                if let Err(err) = self.begin_recording(app, None) {
                    eprintln!("pulso voice start error: {err}");
                }
            }
            (VoiceActivationMode::Hold, ShortcutState::Released) => {
                if !self.is_recording.load(Ordering::Acquire) {
                    return;
                }
                let gen = self.release_gen.fetch_add(1, Ordering::AcqRel) + 1;
                let this = Arc::clone(self);
                let app_clone = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(HOLD_RELEASE_GRACE_MS));
                    if this.release_gen.load(Ordering::Acquire) == gen
                        && this.is_recording.load(Ordering::Acquire)
                    {
                        this.finish_recording(&app_clone, None);
                    }
                });
            }
            (VoiceActivationMode::Toggle, ShortcutState::Pressed) => {
                if !self.debounce_pass() {
                    return;
                }
                if self.is_recording.load(Ordering::Acquire) {
                    self.finish_recording(app, None);
                } else if let Err(err) = self.begin_recording(app, None) {
                    eprintln!("pulso voice start error: {err}");
                }
            }
            (VoiceActivationMode::Toggle, ShortcutState::Released) => {}
        }
    }

    pub fn cancel_recording(&self, app: &AppHandle) {
        self.cancel_matching_recording(app, None, None, None);
    }

    pub fn cancel_pulse_recording(&self, app: &AppHandle, id: &str) {
        self.cancel_matching_recording(app, Some(id), None, None);
    }

    fn cancel_matching_recording(
        &self,
        app: &AppHandle,
        pulse_id: Option<&str>,
        generation: Option<u64>,
        error: Option<String>,
    ) {
        let Ok(mut slot) = self.active.lock() else {
            return;
        };
        if generation.is_some_and(|gen| gen != self.dictation_gen.load(Ordering::Acquire))
            || pulse_id
                .is_some_and(|id| slot.as_ref().and_then(|a| a.pulse_id.as_deref()) != Some(id))
        {
            return;
        }
        self.dictation_gen.fetch_add(1, Ordering::AcqRel);
        self.release_gen.fetch_add(1, Ordering::AcqRel);
        self.is_recording.store(false, Ordering::Release);
        self.is_transcribing.store(false, Ordering::Release);
        unregister_escape(app);
        overlay::hide_overlay(app);

        if let Some(active) = slot.take() {
            let _ = active.worker_tx.send(WorkerCmd::Cancel);
            if let Some(cap) = active.capture.lock().ok().and_then(|mut g| g.take()) {
                cap.stop();
            }
            if let Some(id) = active.pulse_id {
                emit_pulse_result(app, id, None, error);
            } else if let Some(message) = error {
                let _ = app.emit("voice-error", message);
            }
        }
        let _ = app.emit("voice-state-changed", ());
    }

    fn begin_recording(
        self: &Arc<Self>,
        app: &AppHandle,
        pulse_id: Option<String>,
    ) -> Result<(), String> {
        let mut slot = self
            .active
            .lock()
            .map_err(|_| "Estado del dictado no disponible")?;
        if self.is_recording.load(Ordering::Acquire) || self.is_transcribing.load(Ordering::Acquire)
        {
            return if pulse_id.is_some() {
                Err("Ya hay un dictado en curso.".to_string())
            } else {
                Ok(())
            };
        }

        let installed = model_path(app)
            .ok()
            .and_then(|p| valid_model_size(&p))
            .is_some();
        if !installed {
            super::tray::reveal_main_window(app);
            let _ = app.emit("open-voice-settings", ());
            return Err("Primero descargá el modelo de voz en Dictado por voz.".to_string());
        }

        let settings = self.settings.lock().map(|g| g.clone()).unwrap_or_default();
        if pulse_id.is_some() && !settings.enabled {
            return Err("Activá el dictado en el perfil para hablar con Pulso.".to_string());
        }
        let theme = self
            .theme
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| "orbital".to_string());

        let gen = self.dictation_gen.fetch_add(1, Ordering::AcqRel) + 1;
        let (worker_tx, worker_rx) = mpsc::channel::<WorkerCmd>();
        let (pcm_tx, pcm_rx) = mpsc::channel::<Vec<f32>>();
        let capture_slot: Arc<Mutex<Option<MicCaptureHandle>>> = Arc::new(Mutex::new(None));

        let forward_tx = worker_tx.clone();
        std::thread::spawn(move || {
            while let Ok(chunk) = pcm_rx.recv() {
                if forward_tx.send(WorkerCmd::Audio(chunk)).is_err() {
                    break;
                }
            }
        });

        self.engine.spawn_dictation_worker(app.clone(), worker_rx);
        let in_chat = pulse_id.is_some();
        let meter_id = pulse_id.clone();
        *slot = Some(ActiveDictation {
            pulse_id,
            capture: Arc::clone(&capture_slot),
            worker_tx,
        });

        self.is_recording.store(true, Ordering::Release);
        register_escape(app);
        sound::play_start(sound::dictation_enabled(app, settings.sound_enabled));
        if !in_chat {
            overlay::show_overlay(app, "streaming", settings.overlay_position, &theme);
        }
        let _ = app.emit("voice-state-changed", ());

        let this = Arc::clone(self);
        let app_cap = app.clone();
        let device_name = settings.device_name.clone();
        std::thread::spawn(move || {
            match start_capture(app_cap.clone(), device_name.as_deref(), pcm_tx, meter_id) {
                Ok(handle) => {
                    if let Ok(mut slot) = capture_slot.lock() {
                        if this.dictation_gen.load(Ordering::Acquire) == gen
                            && this.is_recording.load(Ordering::Acquire)
                        {
                            *slot = Some(handle);
                            return;
                        }
                    }
                    handle.stop();
                }
                Err(err) => {
                    if this.dictation_gen.load(Ordering::Acquire) == gen
                        && this.is_recording.load(Ordering::Acquire)
                    {
                        this.cancel_matching_recording(&app_cap, None, Some(gen), Some(err));
                    }
                }
            }
        });

        Ok(())
    }

    fn finish_recording(self: &Arc<Self>, app: &AppHandle, pulse_id: Option<&str>) -> bool {
        let Ok(slot) = self.active.lock() else {
            return false;
        };
        let Some(active) = slot.as_ref() else {
            return false;
        };
        if !self.is_recording.load(Ordering::Acquire) || active.pulse_id.as_deref() != pulse_id {
            return false;
        }
        let active = active.clone();
        let gen = self.dictation_gen.fetch_add(1, Ordering::AcqRel) + 1;
        self.is_recording.store(false, Ordering::Release);
        self.is_transcribing.store(true, Ordering::Release);
        unregister_escape(app);

        let settings = self.settings.lock().map(|g| g.clone()).unwrap_or_default();
        sound::play_stop(sound::dictation_enabled(app, settings.sound_enabled));
        overlay::emit_stream_phase(app, "working", Some("transcribing"));
        let _ = app.emit("voice-state-changed", ());

        let this = Arc::clone(self);
        let app_clone = app.clone();
        std::thread::spawn(move || {
            if let Some(cap) = active.capture.lock().ok().and_then(|mut g| g.take()) {
                cap.stop();
            }
            let (reply_tx, reply_rx) = mpsc::channel();
            let _ = active.worker_tx.send(WorkerCmd::Stop(reply_tx));
            let res = reply_rx
                .recv_timeout(Duration::from_secs(30))
                .unwrap_or_else(|_| Err("Se agotó el tiempo al finalizar el dictado.".to_string()));

            let Ok(mut slot) = this.active.lock() else {
                return;
            };
            if this.dictation_gen.load(Ordering::Acquire) != gen {
                return;
            }
            slot.take();
            overlay::hide_overlay(&app_clone);
            this.is_transcribing.store(false, Ordering::Release);

            if let Some(id) = active.pulse_id {
                let (text, error) = match res {
                    Ok(text) if !text.trim().is_empty() => (Some(text.trim().to_string()), None),
                    Ok(_) => (None, Some("No se detectó voz. Probá de nuevo.".to_string())),
                    Err(error) => (None, Some(error)),
                };
                emit_pulse_result(&app_clone, id, text, error);
                let _ = app_clone.emit("voice-state-changed", ());
                return;
            }
            drop(slot);
            match res {
                Ok(text) if !text.trim().is_empty() => {
                    let clean = text.trim().to_string();
                    let _ = app_clone.emit("voice-last-transcript", &clean);
                    if let Err(err) = inject_text(&clean) {
                        let _ = app_clone.emit("voice-error", &err);
                    }
                }
                Ok(_) => {}
                Err(err) => {
                    let _ = app_clone.emit("voice-error", &err);
                }
            }
            let _ = app_clone.emit("voice-state-changed", ());
        });
        true
    }

    fn apply_global_shortcut(
        &self,
        app: &AppHandle,
        settings: &VoiceSettings,
    ) -> Result<(), String> {
        let mut reg = self
            .registered_shortcut
            .lock()
            .map_err(|_| "Estado de atajos no disponible".to_string())?;
        let parsed = parse_shortcut(&settings.shortcut)?;
        let next = settings.enabled.then_some(parsed);
        if *reg == next {
            return Ok(());
        }
        if let Some(shortcut) = next {
            app.global_shortcut().register(shortcut).map_err(|e| {
                format!(
                    "No se pudo registrar el atajo {}: {e}. Probá otra combinación.",
                    settings.shortcut
                )
            })?;
        }
        if let Some(previous) = *reg {
            if let Err(error) = app.global_shortcut().unregister(previous) {
                if let Some(shortcut) = next {
                    let _ = app.global_shortcut().unregister(shortcut);
                }
                return Err(format!("No se pudo liberar el atajo anterior: {error}"));
            }
        }
        *reg = next;
        Ok(())
    }

    fn debounce_pass(&self) -> bool {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let prev = self.last_press_ms.swap(now, Ordering::AcqRel);
        now.saturating_sub(prev) >= DEBOUNCE_MS
    }
}

fn parse_shortcut(raw: &str) -> Result<Shortcut, String> {
    let shortcut =
        Shortcut::from_str(raw.trim()).map_err(|e| format!("Atajo inválido ({raw}): {e}"))?;
    #[cfg(windows)]
    if shortcut.key == Code::Backquote {
        return left_of_one().map(|key| Shortcut::new(Some(shortcut.mods), key));
    }
    Ok(shortcut)
}

#[cfg(windows)]
fn left_of_one() -> Result<Code, String> {
    use windows_sys::Win32::UI::{
        Input::KeyboardAndMouse::{
            GetKeyboardLayout, MapVirtualKeyExW, MAPVK_VSC_TO_VK_EX, VK_OEM_3, VK_OEM_5,
        },
        WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    };
    // The physical Backquote position is VK_OEM_5 on Latin American layouts and
    // VK_OEM_3 on US layouts. RegisterHotKey expects that layout's virtual key.
    let vk = unsafe {
        let window = GetForegroundWindow();
        let thread = if window.is_null() {
            0
        } else {
            GetWindowThreadProcessId(window, std::ptr::null_mut())
        };
        MapVirtualKeyExW(0x29, MAPVK_VSC_TO_VK_EX, GetKeyboardLayout(thread))
    };
    match u16::try_from(vk).ok() {
        Some(VK_OEM_3) => Ok(Code::Backquote),
        Some(VK_OEM_5) => Ok(Code::Backslash),
        _ => Err(
            "Windows no pudo registrar la tecla a la izquierda del 1 con la distribución activa."
                .into(),
        ),
    }
}

fn register_escape(app: &AppHandle) {
    if let Ok(esc) = Shortcut::from_str(ESCAPE_ACCELERATOR) {
        let _ = app.global_shortcut().register(esc);
    }
}

fn unregister_escape(app: &AppHandle) {
    if let Ok(esc) = Shortcut::from_str(ESCAPE_ACCELERATOR) {
        let _ = app.global_shortcut().unregister(esc);
    }
}
