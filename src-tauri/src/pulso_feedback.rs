use pulso::voice::sound::{self, Cue};
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

#[cfg(windows)]
mod native;

pub const WINDOW: &str = "pulso-notice";
const TRANSIENT: Duration = Duration::from_secs(4);

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Sent,
    Reply,
    Pending,
    Saved,
    Error,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NoticeKind {
    Reply,
    Pending,
    Error,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    kind: NoticeKind,
    id: Option<i64>,
    #[serde(skip)]
    expires: Option<Instant>,
}

#[derive(Default)]
pub struct Feedback {
    at_home: AtomicBool,
    notice: Mutex<Option<Notice>>,
}

pub fn is_focused(window: &WebviewWindow) -> bool {
    #[cfg(windows)]
    {
        native::focused(window)
    }
    #[cfg(not(windows))]
    {
        window.is_focused().unwrap_or(false)
    }
}

fn main_focused(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .as_ref()
        .is_some_and(is_focused)
}

fn compact_focused(app: &AppHandle) -> bool {
    app.get_webview_window("pulso-compact")
        .as_ref()
        .is_some_and(is_focused)
}

fn present_in_app(app: &AppHandle, kind: NoticeKind) -> bool {
    compact_focused(app)
        || (main_focused(app)
            && (kind != NoticeKind::Pending
                || app.state::<Feedback>().at_home.load(Ordering::Relaxed)))
}

pub fn home(app: &AppHandle, visible: bool) {
    app.state::<Feedback>()
        .at_home
        .store(visible, Ordering::Relaxed);
    update_windows(app);
}

pub fn phase(app: &AppHandle, run: &str, phase: Phase, id: Option<i64>) {
    let _ = app.emit(
        "pulso-feedback",
        serde_json::json!({"run":run,"phase":phase,"id":id}),
    );
}

pub fn announce(app: &AppHandle, kind: NoticeKind, id: Option<i64>) {
    let needs_review = kind == NoticeKind::Pending;
    if !needs_review && present_in_app(app, kind) {
        return;
    }
    let state = app.state::<Feedback>();
    let Ok(mut current) = state.notice.lock() else {
        return;
    };
    if !needs_review
        && current
            .as_ref()
            .is_some_and(|notice| notice.kind == NoticeKind::Pending)
    {
        return;
    }
    let expires = (!needs_review).then(|| Instant::now() + TRANSIENT);
    *current = Some(Notice { kind, id, expires });
    drop(current);
    update_windows(app);
    if expires.is_some() {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(TRANSIENT).await;
            update_windows(&app);
        });
    }
}

pub fn clear(app: &AppHandle, id: Option<i64>) {
    let state = app.state::<Feedback>();
    if let Ok(mut current) = state.notice.lock() {
        if id.is_none() || current.as_ref().is_some_and(|notice| notice.id == id) {
            *current = None;
        }
    }
    update_windows(app);
}

pub fn review(app: &AppHandle) -> Result<(), String> {
    let notice = app
        .state::<Feedback>()
        .notice
        .lock()
        .ok()
        .and_then(|mut notice| notice.take());
    crate::pulso_desktop::open(app)?;
    if let Some(notice) = notice {
        app.emit_to("pulso-compact", "pulso-review-notice", notice.id)
            .map_err(|e| e.to_string())?;
    }
    update_windows(app);
    Ok(())
}

pub fn reply_started(app: &AppHandle, run: &str) -> bool {
    phase(app, run, Phase::Reply, None);
    let foreground = present_in_app(app, NoticeKind::Reply);
    if foreground {
        sound::play(app, Cue::Reply);
    }
    foreground
}

pub fn reply_finished(app: &AppHandle, sounded: bool) {
    if !sounded {
        sound::play(app, Cue::Reply);
    }
    announce(app, NoticeKind::Reply, None);
}

pub fn update_windows(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || draw_notice(&handle));
}

pub fn attach(dot: &WebviewWindow, notice: &WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    {
        native::attach(dot, notice)
    }
    #[cfg(not(windows))]
    {
        let _ = (dot, notice);
        Ok(())
    }
}

fn draw_notice(app: &AppHandle) {
    let Some(window) = app.get_webview_window(WINDOW) else {
        return;
    };
    let Some(dot) = app.get_webview_window("pulso-dot") else {
        return;
    };
    let dot_enabled = crate::pulso_desktop::dot_enabled(app);
    let state = app.state::<Feedback>();
    let notice = state.notice.lock().ok().and_then(|mut current| {
        if !dot_enabled
            || current.as_ref().is_some_and(|notice| {
                notice
                    .expires
                    .is_some_and(|end| Instant::now() >= end || present_in_app(app, notice.kind))
            })
        {
            *current = None;
        }
        current
            .as_ref()
            .filter(|notice| !present_in_app(app, notice.kind))
            .cloned()
    });

    let _ = crate::pulso_desktop::show_widget(&dot, dot_enabled && !compact_focused(app));
    let visible = notice.is_some() && position_notice(&window, &dot).is_some();
    let _ = app.emit_to(WINDOW, "pulso-notice", notice.filter(|_| visible));
    let _ = crate::pulso_desktop::show_widget(&window, visible);
}

#[cfg(windows)]
use native::position_notice;

#[cfg(not(windows))]
fn position_notice(window: &WebviewWindow, dot: &WebviewWindow) -> Option<()> {
    let monitor = dot.current_monitor().ok()??;
    let area = monitor.work_area();
    let dot_pos = dot.outer_position().ok()?;
    let dot_size = dot.outer_size().ok()?;
    let dpr = monitor.scale_factor();
    let left = area.position.x;
    let top = area.position.y;
    let right = left + area.size.width as i32;
    let bottom = top + area.size.height as i32;
    let [x, y, width, height] = notice_bounds(
        [
            dot_pos.x,
            dot_pos.y,
            dot_pos.x + dot_size.width as i32,
            dot_pos.y + dot_size.height as i32,
        ],
        [left, top, right, bottom],
        dpr,
    );
    window
        .set_size(tauri::PhysicalSize::new(width as u32, height as u32))
        .ok()?;
    window.set_position(tauri::PhysicalPosition::new(x, y)).ok()
}

fn notice_bounds(dot: [i32; 4], area: [i32; 4], dpr: f64) -> [i32; 4] {
    let [dot_x, dot_y, dot_right, dot_bottom] = dot;
    let [left, top, right, bottom] = area;
    let width = (202.0 * dpr).round() as i32;
    let height = (44.0 * dpr).round() as i32;
    let gap = (7.0 * dpr).round() as i32;
    let mut x = dot_x - width - gap;
    let mut y = dot_y + (dot_bottom - dot_y - height) / 2;
    if x < left {
        x = dot_right + gap;
        if x + width > right {
            x = dot_x;
            y = dot_y - height - gap;
            if y < top {
                y = dot_bottom + gap;
            }
        }
    }
    [
        x.clamp(left, (right - width).max(left)),
        y.clamp(top, (bottom - height).max(top)),
        width,
        height,
    ]
}

#[tauri::command]
pub fn pulso_play_cue(app: AppHandle, window: WebviewWindow, cue: Cue) -> Result<(), String> {
    if !matches!(window.label(), "main" | "pulso-compact")
        || matches!(cue, Cue::Send | Cue::Reply | Cue::Pending)
    {
        return Err("Señal de interfaz no disponible.".into());
    }
    sound::play(&app, cue);
    Ok(())
}
