use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Arc, Mutex,
};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::SampleFormat;
use tauri::AppHandle;

use super::overlay;
use super::resample::{Resampler16k, SpectrumAnalyzer};

pub struct MicCaptureHandle {
    stop_flag: Arc<AtomicBool>,
    // Dropping a cpal::Stream must stay off the audio callback thread; store it here.
    _stream: cpal::Stream,
}

impl MicCaptureHandle {
    pub fn stop(self) {
        self.stop_flag.store(true, Ordering::Release);
        drop(self._stream);
    }
}

pub fn list_input_devices() -> Vec<String> {
    let host = cpal::default_host();
    let Ok(devices) = host.input_devices() else {
        return Vec::new();
    };
    let mut names = Vec::new();
    for dev in devices {
        if let Ok(name) = dev.name() {
            if !names.contains(&name) {
                names.push(name);
            }
        }
    }
    names
}

pub fn start_capture(
    app: AppHandle,
    device_name: Option<&str>,
    pcm_tx: mpsc::Sender<Vec<f32>>,
    pulse_id: Option<String>,
) -> Result<MicCaptureHandle, String> {
    let host = cpal::default_host();
    let device = select_input_device(&host, device_name)
        .ok_or_else(|| "No hay ningún micrófono disponible en Windows.".to_string())?;

    let chosen = device
        .default_input_config()
        .map_err(|e| format!("No se pudo leer la configuración del micrófono: {e}"))?;
    let sample_rate = chosen.sample_rate().0;
    let channels = chosen.channels();
    let format = chosen.sample_format();
    let config: cpal::StreamConfig = chosen.into();

    let stop_flag = Arc::new(AtomicBool::new(false));
    let stop_cb = Arc::clone(&stop_flag);
    let state = Arc::new(Mutex::new((
        Resampler16k::new(sample_rate, channels),
        SpectrumAnalyzer::new(),
    )));

    let err_fn = |err| {
        eprintln!("pulso voice audio error: {err}");
    };

    let process_f32 = {
        let app = app.clone();
        let state = Arc::clone(&state);
        let pcm_tx = pcm_tx.clone();
        let stop = Arc::clone(&stop_cb);
        move |interleaved: &[f32]| {
            if stop.load(Ordering::Acquire) {
                return;
            }
            if let Ok(mut guard) = state.lock() {
                let (resampler, analyzer) = &mut *guard;
                let pcm_16k = resampler.push(interleaved);
                if pcm_16k.is_empty() {
                    return;
                }
                if let Some(buckets) = analyzer.push(&pcm_16k) {
                    overlay::emit_levels(&app, &buckets, pulse_id.as_deref());
                }
                let _ = pcm_tx.send(pcm_16k);
            }
        }
    };

    let stream = match format {
        SampleFormat::F32 => {
            let cb = process_f32;
            device.build_input_stream(&config, move |data: &[f32], _| cb(data), err_fn, None)
        }
        SampleFormat::I16 => {
            let cb = process_f32;
            device.build_input_stream(
                &config,
                move |data: &[i16], _| {
                    let converted: Vec<f32> =
                        data.iter().map(|&s| s as f32 / i16::MAX as f32).collect();
                    cb(&converted);
                },
                err_fn,
                None,
            )
        }
        SampleFormat::U16 => {
            let cb = process_f32;
            device.build_input_stream(
                &config,
                move |data: &[u16], _| {
                    let converted: Vec<f32> = data
                        .iter()
                        .map(|&s| (s as f32 - 32768.0) / 32768.0)
                        .collect();
                    cb(&converted);
                },
                err_fn,
                None,
            )
        }
        other => {
            return Err(format!("Formato de audio no compatible: {other:?}"));
        }
    }
    .map_err(|e| {
        let reason=e.to_string();
        if reason.contains("0x80070005") || reason.contains("E_ACCESSDENIED") {
            "Windows bloqueó el micrófono. Revisá el permiso de las aplicaciones de escritorio en Privacidad y seguridad.".to_string()
        } else {
            "No se pudo abrir el micrófono. Revisá el dispositivo de entrada y los permisos de Windows.".to_string()
        }
    })?;

    stream
        .play()
        .map_err(|e| format!("No se pudo iniciar la captura de micrófono: {e}"))?;

    Ok(MicCaptureHandle {
        stop_flag,
        _stream: stream,
    })
}

fn select_input_device(host: &cpal::Host, desired: Option<&str>) -> Option<cpal::Device> {
    if let Some(target) = desired.filter(|s| !s.trim().is_empty()) {
        if let Ok(devices) = host.input_devices() {
            for dev in devices {
                if dev.name().ok().as_deref() == Some(target) {
                    return Some(dev);
                }
            }
        }
    }
    host.default_input_device()
}
