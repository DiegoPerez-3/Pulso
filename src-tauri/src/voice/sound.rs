use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicU8, Ordering},
    Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
#[repr(u8)]
pub enum AudioMode {
    #[default]
    Complete,
    Alerts,
    Silent,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Cue {
    Send,
    Reply,
    Pending,
    Saved,
    Error,
    Task,
    Move,
    Open,
    Close,
    Navigate,
}

impl AudioMode {
    fn allows(self, cue: Cue) -> bool {
        self == Self::Complete || (self == Self::Alerts && cue.is_alert())
    }
}

impl Cue {
    fn is_alert(self) -> bool {
        matches!(self, Self::Pending | Self::Saved | Self::Error)
    }
}

#[derive(Default)]
pub struct AppAudio {
    mode: AtomicU8,
    last: Mutex<Option<Instant>>,
}

impl AppAudio {
    pub fn set(&self, mode: AudioMode) {
        self.mode.store(mode as u8, Ordering::Relaxed);
    }

    fn mode(&self) -> AudioMode {
        match self.mode.load(Ordering::Relaxed) {
            1 => AudioMode::Alerts,
            2 => AudioMode::Silent,
            _ => AudioMode::Complete,
        }
    }
}

pub fn dictation_enabled(app: &AppHandle, enabled: bool) -> bool {
    enabled
        && app
            .try_state::<AppAudio>()
            .is_none_or(|audio| audio.mode() == AudioMode::Complete)
}

pub fn play(app: &AppHandle, cue: Cue) {
    let Some(audio) = app.try_state::<AppAudio>() else {
        return;
    };
    if !audio.mode().allows(cue) {
        return;
    }
    let Ok(mut last) = audio.last.lock() else {
        return;
    };
    if matches!(
        cue,
        Cue::Task | Cue::Move | Cue::Open | Cue::Close | Cue::Navigate
    ) && last.is_some_and(|when| when.elapsed() < Duration::from_millis(115))
    {
        return;
    }
    *last = Some(Instant::now());
    let wav: &[u8] = match cue {
        Cue::Send => include_bytes!("../../../public/sounds/send.wav"),
        Cue::Reply => include_bytes!("../../../public/sounds/reply.wav"),
        Cue::Pending => include_bytes!("../../../public/sounds/pending.wav"),
        Cue::Saved => include_bytes!("../../../public/sounds/saved.wav"),
        Cue::Error => include_bytes!("../../../public/sounds/error.wav"),
        Cue::Task => include_bytes!("../../../public/sounds/task.wav"),
        Cue::Move => include_bytes!("../../../public/sounds/move.wav"),
        Cue::Open => include_bytes!("../../../public/sounds/open.wav"),
        Cue::Close => include_bytes!("../../../public/sounds/close.wav"),
        Cue::Navigate => include_bytes!("../../../public/sounds/navigate.wav"),
    };
    play_memory_wav(wav);
}

pub fn play_start(enabled: bool) {
    if enabled {
        play_memory_wav(include_bytes!("../../../public/sounds/listen-start.wav"));
    }
}

pub fn play_stop(enabled: bool) {
    if enabled {
        play_memory_wav(include_bytes!("../../../public/sounds/listen-stop.wav"));
    }
}

#[cfg(windows)]
fn play_memory_wav(wav: &'static [u8]) {
    use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};

    unsafe {
        let _ = PlaySoundW(
            wav.as_ptr() as *const u16,
            std::ptr::null_mut(),
            SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
        );
    }
}

#[cfg(not(windows))]
fn play_memory_wav(_wav: &'static [u8]) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audio_modes_keep_alerts_separate_from_routine_cues() {
        for cue in [
            Cue::Send,
            Cue::Reply,
            Cue::Task,
            Cue::Move,
            Cue::Open,
            Cue::Close,
            Cue::Navigate,
        ] {
            assert!(AudioMode::Complete.allows(cue));
            assert!(!AudioMode::Alerts.allows(cue));
            assert!(!AudioMode::Silent.allows(cue));
        }
        for cue in [Cue::Pending, Cue::Saved, Cue::Error] {
            assert!(AudioMode::Complete.allows(cue));
            assert!(AudioMode::Alerts.allows(cue));
            assert!(!AudioMode::Silent.allows(cue));
        }
    }
}
