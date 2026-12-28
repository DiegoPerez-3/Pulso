use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder,
};

use super::settings::{is_automated_qa_session, OverlayPosition};

const OVERLAY_LABEL: &str = "recording_overlay";
const OVERLAY_COMPACT_W: f64 = 256.0;
const OVERLAY_COMPACT_H: f64 = 48.0;
const OVERLAY_STREAM_W: f64 = 400.0;
const OVERLAY_STREAM_H: f64 = 124.0;
const OVERLAY_TOP_OFFSET: f64 = 8.0;
const OVERLAY_BOTTOM_OFFSET: f64 = 44.0;
const LEVEL_THROTTLE_MS: u64 = 33;

static OVERLAY_VISIBLE: AtomicBool = AtomicBool::new(false);
static OVERLAY_SEQ: AtomicU64 = AtomicU64::new(0);
static LAST_LEVEL_EMIT_MS: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowOverlayPayload {
    pub state: String,
    pub position: OverlayPosition,
    pub theme: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamTextPayload {
    pub committed: String,
    pub tentative: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamPhasePayload {
    pub phase: String,
    pub kind: Option<String>,
}

pub fn prewarm_overlay(app: &AppHandle) {
    if is_automated_qa_session() {
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1200));
        let run_app = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            ensure_overlay_window(&run_app);
        });
    });
}

pub fn ensure_overlay_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(existing) = app.get_webview_window(OVERLAY_LABEL) {
        return Some(existing);
    }

    let window =
        WebviewWindowBuilder::new(app, OVERLAY_LABEL, WebviewUrl::App("overlay.html".into()))
            .title("Pulso · Dictado por voz")
            .inner_size(OVERLAY_STREAM_W, OVERLAY_STREAM_H)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .closable(false)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focusable(false)
            .focused(false)
            .visible(false)
            .build()
            .ok()?;

    apply_non_activating_style(&window);
    Some(window)
}

#[cfg(windows)]
fn apply_non_activating_style(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    if let Ok(hwnd) = window.hwnd() {
        let raw = hwnd.0 as windows_sys::Win32::Foundation::HWND;
        unsafe {
            let current = GetWindowLongPtrW(raw, GWL_EXSTYLE);
            let next = current | (WS_EX_NOACTIVATE as isize) | (WS_EX_TOOLWINDOW as isize);
            if next != current {
                SetWindowLongPtrW(raw, GWL_EXSTYLE, next);
            }
        }
    }
}

#[cfg(not(windows))]
fn apply_non_activating_style(_window: &tauri::WebviewWindow) {}

#[cfg(windows)]
fn force_topmost_noactivate(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
    };

    if let Ok(hwnd) = window.hwnd() {
        let raw = hwnd.0 as windows_sys::Win32::Foundation::HWND;
        unsafe {
            let _ = SetWindowPos(
                raw,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }
}

#[cfg(not(windows))]
fn force_topmost_noactivate(_window: &tauri::WebviewWindow) {}

pub fn show_overlay(app: &AppHandle, state: &str, position: OverlayPosition, theme: &str) {
    let seq = OVERLAY_SEQ.fetch_add(1, Ordering::AcqRel) + 1;
    let state_str = state.to_string();
    let theme_str = theme.to_string();
    let app_clone = app.clone();

    let _ = app.run_on_main_thread(move || {
        let Some(window) = ensure_overlay_window(&app_clone) else {
            return;
        };
        apply_non_activating_style(&window);

        let (width, height) = if state_str == "streaming" {
            (OVERLAY_STREAM_W, OVERLAY_STREAM_H)
        } else {
            (OVERLAY_COMPACT_W, OVERLAY_COMPACT_H)
        };

        let _ = window.set_size(LogicalSize::new(width, height));
        if let Some((x, y)) = calculate_overlay_position(&app_clone, width, height, position) {
            let _ = window.set_position(LogicalPosition::new(x, y));
        }

        let _ = window.show();
        force_topmost_noactivate(&window);
        OVERLAY_VISIBLE.store(true, Ordering::Release);

        // If a newer show/hide sequence superseded us before the main-thread closure ran, skip stale payload.
        if OVERLAY_SEQ.load(Ordering::Acquire) == seq {
            let _ = app_clone.emit_to(
                OVERLAY_LABEL,
                "show-overlay",
                ShowOverlayPayload {
                    state: state_str,
                    position,
                    theme: theme_str,
                },
            );
        }
    });
}

pub fn hide_overlay(app: &AppHandle) {
    OVERLAY_VISIBLE.store(false, Ordering::Release);
    let seq = OVERLAY_SEQ.fetch_add(1, Ordering::AcqRel) + 1;
    let _ = app.emit_to(OVERLAY_LABEL, "hide-overlay", ());

    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(260));
        if OVERLAY_SEQ.load(Ordering::Acquire) != seq {
            return;
        }
        let run_app = app_clone.clone();
        let _ = app_clone.run_on_main_thread(move || {
            if OVERLAY_SEQ.load(Ordering::Acquire) == seq {
                if let Some(window) = run_app.get_webview_window(OVERLAY_LABEL) {
                    let _ = window.hide();
                }
            }
        });
    });
}

pub fn destroy_overlay(app: &AppHandle) {
    OVERLAY_VISIBLE.store(false, Ordering::Release);
    OVERLAY_SEQ.fetch_add(1, Ordering::AcqRel);
    if let Some(window) = app.get_webview_window(OVERLAY_LABEL) {
        let _ = window.destroy();
    }
}

#[derive(Clone, Serialize)]
struct PulseMicLevel<'a> {
    id: &'a str,
    levels: &'a [f32],
}

pub fn emit_levels(app: &AppHandle, levels: &[f32], pulse_id: Option<&str>) {
    if pulse_id.is_none() && !OVERLAY_VISIBLE.load(Ordering::Acquire) {
        return;
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let prev = LAST_LEVEL_EMIT_MS.load(Ordering::Relaxed);
    if now.saturating_sub(prev) < LEVEL_THROTTLE_MS {
        return;
    }
    LAST_LEVEL_EMIT_MS.store(now, Ordering::Relaxed);
    if let Some(id) = pulse_id {
        let _ = app.emit_to("main", "pulse-mic-level", PulseMicLevel { id, levels });
    } else {
        let _ = app.emit_to(OVERLAY_LABEL, "mic-level", levels);
    }
}

pub fn emit_stream_text(app: &AppHandle, committed: &str, tentative: &str) {
    if !OVERLAY_VISIBLE.load(Ordering::Acquire) {
        return;
    }
    let _ = app.emit_to(
        OVERLAY_LABEL,
        "stream-text",
        StreamTextPayload {
            committed: committed.to_string(),
            tentative: tentative.to_string(),
        },
    );
}

pub fn emit_stream_phase(app: &AppHandle, phase: &str, kind: Option<&str>) {
    if !OVERLAY_VISIBLE.load(Ordering::Acquire) {
        return;
    }
    let _ = app.emit_to(
        OVERLAY_LABEL,
        "stream-phase",
        StreamPhasePayload {
            phase: phase.to_string(),
            kind: kind.map(ToString::to_string),
        },
    );
}

pub fn emit_theme(app: &AppHandle, theme: &str) {
    let _ = app.emit_to(OVERLAY_LABEL, "voice-theme", theme);
}

fn calculate_overlay_position(
    app: &AppHandle,
    width: f64,
    height: f64,
    position: OverlayPosition,
) -> Option<(f64, f64)> {
    let monitor = cursor_monitor(app)?;
    let scale = monitor.scale_factor().max(1.0);
    let mx = monitor.position().x as f64 / scale;
    let my = monitor.position().y as f64 / scale;
    let mw = monitor.size().width as f64 / scale;
    let mh = monitor.size().height as f64 / scale;

    let x = mx + (mw - width) / 2.0;
    let y = match position {
        OverlayPosition::Top => my + OVERLAY_TOP_OFFSET,
        OverlayPosition::Bottom => my + mh - height - OVERLAY_BOTTOM_OFFSET,
    };
    Some((x, y))
}

#[cfg(windows)]
fn cursor_monitor(app: &AppHandle) -> Option<tauri::Monitor> {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

    let mut pt = POINT { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut pt) } != 0 {
        if let Ok(monitors) = app.available_monitors() {
            for monitor in monitors {
                let pos = monitor.position();
                let size = monitor.size();
                if pt.x >= pos.x
                    && pt.x < pos.x + size.width as i32
                    && pt.y >= pos.y
                    && pt.y < pos.y + size.height as i32
                {
                    return Some(monitor);
                }
            }
        }
    }
    app.primary_monitor().ok().flatten()
}

#[cfg(not(windows))]
fn cursor_monitor(app: &AppHandle) -> Option<tauri::Monitor> {
    app.primary_monitor().ok().flatten()
}
