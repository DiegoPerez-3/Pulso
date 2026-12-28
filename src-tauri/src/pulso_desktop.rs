use crate::pulso_feedback as feedback;
use pulso::voice::sound::{AppAudio, AudioMode};
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, str::FromStr, sync::Mutex};
use tauri::{
    AppHandle, Emitter, Listener, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const COMPACT: &str = "pulso-compact";
const DOT: &str = "pulso-dot";

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Assistance {
    pub assistant: bool,
    pub agents: bool,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Position {
    x: i32,
    y: i32,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Settings {
    assistance: Assistance,
    shortcut: String,
    dot: bool,
    compact_position: Option<Position>,
    dot_position: Option<Position>,
    audio_mode: AudioMode,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            assistance: Assistance::default(),
            shortcut: "Ctrl+Alt+P".into(),
            dot: true,
            compact_position: None,
            dot_position: None,
            audio_mode: AudioMode::Complete,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatus {
    shortcut: String,
    dot: bool,
    shortcut_error: Option<String>,
    audio_mode: AudioMode,
}

struct WindowState {
    settings: Settings,
    path: PathBuf,
    shortcut_error: Option<String>,
}

impl WindowState {
    fn save(&self) -> Result<(), String> {
        let temporary = self.path.with_extension("tmp");
        let bytes = serde_json::to_vec_pretty(&self.settings).map_err(|e| e.to_string())?;
        fs::write(&temporary, bytes).map_err(|e| e.to_string())?;
        fs::rename(&temporary, &self.path).map_err(|e| e.to_string())
    }
    fn status(&self) -> DesktopStatus {
        DesktopStatus {
            shortcut: self.settings.shortcut.clone(),
            dot: self.settings.dot,
            shortcut_error: self.shortcut_error.clone(),
            audio_mode: self.settings.audio_mode,
        }
    }
}

pub struct DesktopWindows(Mutex<WindowState>);

pub fn assistance(app: &AppHandle) -> Result<Assistance, String> {
    app.try_state::<DesktopWindows>()
        .ok_or("Escritorio no disponible.")?
        .0
        .lock()
        .map(|s| s.settings.assistance)
        .map_err(|_| "Ajustes no disponibles.".to_string())
}

#[tauri::command]
pub fn profile_assistance(app: AppHandle) -> Result<Assistance, String> {
    assistance(&app)
}

#[tauri::command]
pub fn save_assistance(
    app: AppHandle,
    previous: Assistance,
    next: Assistance,
) -> Result<(), String> {
    let windows = app.state::<DesktopWindows>();
    let change = || {
        let mut state = windows.0.lock().map_err(|_| "Ajustes no disponibles.")?;
        if state.settings.assistance != previous {
            return Err(
                "Otra ventana modificó el perfil. Revisá los cambios antes de guardar.".to_string(),
            );
        }
        state.settings.assistance = next;
        if let Err(e) = state.save() {
            state.settings.assistance = previous;
            return Err(e);
        }
        Ok(state)
    };
    let mut state = if !next.assistant && previous.assistant {
        crate::pulso_agent::while_idle(&app, change)?
    } else {
        change()?
    };
    if previous.assistant != next.assistant {
        if next.assistant {
            state.shortcut_error = register_shortcut(&app, &state.settings.shortcut).err();
        } else {
            if state.shortcut_error.is_none() {
                if let Ok(key) = Shortcut::from_str(&state.settings.shortcut) {
                    let _ = app.global_shortcut().unregister(key);
                }
            }
            state.shortcut_error = None;
        }
    }
    drop(state);
    pulso::voice::tray::sync_assistant(next.assistant, dot_enabled(&app));
    if !next.assistant {
        let _ = hide(&app);
    }
    feedback::update_windows(&app);
    let _ = app.emit("profile-changed", ());
    Ok(())
}

fn place(window: &WebviewWindow, saved: Option<Position>) -> Result<(), String> {
    let monitors = window.available_monitors().map_err(|e| e.to_string())?;
    let monitor = saved
        .and_then(|p| {
            monitors
                .iter()
                .find(|m| {
                    let area = m.work_area();
                    p.x >= area.position.x
                        && p.y >= area.position.y
                        && p.x < area.position.x + area.size.width as i32
                        && p.y < area.position.y + area.size.height as i32
                })
                .cloned()
        })
        .or(window.primary_monitor().map_err(|e| e.to_string())?);
    let Some(monitor) = monitor else {
        return Ok(());
    };
    let area = monitor.work_area();
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let gap = (16.0 * monitor.scale_factor()) as i32;
    let right = area.position.x + area.size.width as i32 - size.width as i32;
    let bottom = area.position.y + area.size.height as i32 - size.height as i32;
    let position = saved.unwrap_or(Position {
        x: right - gap,
        y: bottom - gap,
    });
    window
        .set_position(PhysicalPosition::new(
            position
                .x
                .clamp(area.position.x, right.max(area.position.x)),
            position
                .y
                .clamp(area.position.y, bottom.max(area.position.y)),
        ))
        .map_err(|e| e.to_string())
}

fn track(window: &WebviewWindow) {
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            if label == DOT {
                let _ = set_dot(&app, Some(false));
            } else {
                let _ = hide(&app);
            }
            return;
        }
        let state = app.state::<DesktopWindows>();
        if let Ok(mut state) = state.0.lock() {
            match event {
                WindowEvent::Moved(position) => {
                    let position = Some(Position {
                        x: position.x,
                        y: position.y,
                    });
                    if label == DOT {
                        state.settings.dot_position = position;
                    } else {
                        state.settings.compact_position = position;
                    }
                }
                WindowEvent::Focused(false) => {
                    let _ = state.save();
                }
                _ => {}
            }
        };
        if matches!(
            event,
            WindowEvent::Focused(_)
                | WindowEvent::Moved(_)
                | WindowEvent::ScaleFactorChanged { .. }
        ) {
            feedback::update_windows(&app);
        }
    });
}

pub(super) fn show_widget(window: &WebviewWindow, show: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            IsWindowVisible, ShowWindow, SW_HIDE, SW_SHOWNOACTIVATE,
        };
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        unsafe {
            if (IsWindowVisible(hwnd.0.cast()) != 0) != show {
                ShowWindow(
                    hwnd.0.cast(),
                    if show { SW_SHOWNOACTIVATE } else { SW_HIDE },
                );
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    if show { window.show() } else { window.hide() }.map_err(|e| e.to_string())
}

#[cfg(windows)]
fn match_caption_to_workspace(window: &WebviewWindow) {
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CAPTION_COLOR};

    let Ok(hwnd) = window.hwnd() else { return };
    // Same #151618 as --bg. COLORREF stores red in the least significant byte.
    let color = u32::from_le_bytes([0x15, 0x16, 0x18, 0]);
    // SAFETY: the handle belongs to this live window. DWM reads one COLORREF
    // synchronously. Older Windows versions keep the default caption.
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd.0.cast(),
            DWMWA_CAPTION_COLOR as u32,
            std::ptr::from_ref(&color).cast(),
            std::mem::size_of_val(&color) as u32,
        );
    }
}

// Only a recognizable local desktop configuration can carry legacy choices.
fn device_settings(bytes: Option<&[u8]>, demo: bool) -> Settings {
    let saved = bytes.and_then(|b| serde_json::from_slice::<serde_json::Value>(b).ok());
    let legacy = saved.as_ref().is_some_and(|v| {
        v.get("assistance").is_none()
            && v.get("shortcut").is_some_and(|s| s.is_string())
            && v.get("dot").is_some_and(|d| d.is_boolean())
    });
    let parsed = saved.and_then(|v| serde_json::from_value::<Settings>(v).ok());
    let preserve = (legacy && parsed.is_some()) || (demo && bytes.is_none());
    let mut settings = parsed.unwrap_or_default();
    if preserve {
        settings.assistance = Assistance {
            assistant: true,
            agents: true,
        };
    }
    settings
}

#[test]
fn device_options_are_local_and_respect_explicit_choices() {
    let disabled = Assistance::default();
    assert_eq!(device_settings(None, false).assistance, disabled);
    assert_eq!(device_settings(Some(b"{}"), false).assistance, disabled);
    assert_eq!(
        device_settings(Some(b"invalid"), false).assistance,
        disabled
    );
    let old = device_settings(Some(br#"{"shortcut":"Ctrl+Alt+P","dot":false}"#), false);
    assert!(old.assistance.assistant && old.assistance.agents && !old.dot);
    let mut next = old;
    next.assistance.assistant = false;
    let saved = serde_json::to_vec(&next).unwrap();
    assert_eq!(
        device_settings(Some(&saved), true).assistance,
        next.assistance
    );
}

pub fn setup(app: &AppHandle) -> Result<(), String> {
    let root = pulso::voice::settings::profile_dir(app)?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let path = root.join("pulso-windows.json");
    let bytes = fs::read(&path).ok();
    let mut settings = device_settings(
        bytes.as_deref(),
        cfg!(feature = "pulso-demo") && !crate::fresh_demo() && !path.exists(),
    );
    app.state::<AppAudio>().set(settings.audio_mode);
    let mut shortcut_error = if settings.assistance.assistant {
        register_shortcut(app, &settings.shortcut).err()
    } else {
        None
    };
    if cfg!(feature = "pulso-demo")
        && shortcut_error.is_some()
        && settings.shortcut == Settings::default().shortcut
    {
        let alternative = "Ctrl+Alt+Shift+P";
        if register_shortcut(app, alternative).is_ok() {
            settings.shortcut = alternative.into();
            shortcut_error = None;
        }
    }
    app.manage(DesktopWindows(Mutex::new(WindowState {
        settings: settings.clone(),
        path,
        shortcut_error,
    })));
    let compact = WebviewWindowBuilder::new(app, COMPACT, WebviewUrl::App("pulso.html".into()))
        .title("Pulso · Conversación")
        .inner_size(440.0, 650.0)
        .min_inner_size(360.0, 420.0)
        .decorations(false)
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .background_color(tauri::window::Color(16, 19, 24, 255))
        .disable_drag_drop_handler()
        .build()
        .map_err(|e| e.to_string())?;
    place(&compact, settings.compact_position)?;
    track(&compact);
    let dot = WebviewWindowBuilder::new(app, DOT, WebviewUrl::App("pulso-dot.html".into()))
        .title("Pulso · Acceso flotante")
        .inner_size(56.0, 56.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .disable_drag_drop_handler()
        .build()
        .map_err(|e| e.to_string())?;
    place(&dot, settings.dot_position)?;
    track(&dot);
    let notice = WebviewWindowBuilder::new(
        app,
        feedback::WINDOW,
        WebviewUrl::App("pulso-dot.html".into()),
    )
    .title("Pulso · Aviso")
    .inner_size(202.0, 44.0)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .visible(false)
    .focused(false)
    .skip_taskbar(true)
    .always_on_top(true)
    .disable_drag_drop_handler()
    .build()
    .map_err(|e| e.to_string())?;
    feedback::attach(&dot, &notice)?;
    pulso::voice::tray::sync_assistant(settings.assistance.assistant, settings.dot);
    feedback::update_windows(app);
    if let Some(main) = app.get_webview_window("main") {
        #[cfg(windows)]
        match_caption_to_workspace(&main);
        let handle = app.clone();
        main.on_window_event(move |event| {
            if matches!(event, WindowEvent::Focused(_)) {
                feedback::update_windows(&handle);
            }
        });
    }
    let handle = app.clone();
    app.listen("pulso-notice-ready", move |_| {
        feedback::update_windows(&handle)
    });
    let handle = app.clone();
    app.listen("pulso-compact-ready", move |_| {
        if let Some(window) = handle.get_webview_window(COMPACT) {
            if feedback::is_focused(&window) {
                let _ = handle.emit_to(COMPACT, "pulso-focus", ());
            }
        }
    });
    let handle = app.clone();
    app.listen("pulso-open-compact", move |_| {
        let _ = open(&handle);
    });
    let handle = app.clone();
    app.listen("pulso-toggle-dot", move |_| {
        let app = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if let Err(error) = set_dot(&app, None) {
                pulso::voice::tray::sync_dot_enabled(dot_enabled(&app));
                eprintln!("No se pudo cambiar el acceso flotante: {error}");
            }
        });
    });
    Ok(())
}

fn register_shortcut(app: &AppHandle, value: &str) -> Result<(), String> {
    let shortcut = Shortcut::from_str(value).map_err(|_| "Combinación de teclas inválida.")?;
    if shortcut.mods.is_empty() {
        return Err("Usá al menos Ctrl, Alt o Mayús en el atajo.".into());
    }
    app.global_shortcut()
        .register(shortcut)
        .map_err(|_| "El atajo ya está en uso. Elegí otra combinación.".into())
}

pub fn handle_shortcut(app: &AppHandle, shortcut: &Shortcut, event: ShortcutState) -> bool {
    let Some(state) = app.try_state::<DesktopWindows>() else {
        return false;
    };
    let matches = state
        .0
        .lock()
        .ok()
        .filter(|s| s.settings.assistance.assistant && s.shortcut_error.is_none())
        .and_then(|s| Shortcut::from_str(&s.settings.shortcut).ok())
        .is_some_and(|registered| registered.id() == shortcut.id());
    if matches && event == ShortcutState::Pressed {
        if app
            .get_webview_window(COMPACT)
            .as_ref()
            .is_some_and(feedback::is_focused)
        {
            let _ = hide(app);
        } else {
            let _ = open(app);
        }
    }
    matches
}

pub fn open(app: &AppHandle) -> Result<(), String> {
    if !assistance(app)?.assistant {
        return Err("Activá el asistente en Ajustes → Personalización.".into());
    }
    let window = app
        .get_webview_window(COMPACT)
        .ok_or("La conversación todavía se está preparando.")?;
    let position = window
        .outer_position()
        .ok()
        .map(|p| Position { x: p.x, y: p.y });
    place(&window, position)?;
    window.show().map_err(|e| e.to_string())?;
    window.unminimize().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    feedback::clear(app, None);
    if let Some(dot) = app.get_webview_window(DOT) {
        let _ = show_widget(&dot, false);
    }
    if let Some(notice) = app.get_webview_window(feedback::WINDOW) {
        let _ = show_widget(&notice, false);
    }
    app.emit_to(COMPACT, "pulso-focus", ())
        .map_err(|e| e.to_string())
}

fn hide(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(COMPACT) {
        window.hide().map_err(|e| e.to_string())?;
    }
    feedback::update_windows(app);
    Ok(())
}

pub fn dot_enabled(app: &AppHandle) -> bool {
    app.state::<DesktopWindows>()
        .0
        .lock()
        .is_ok_and(|state| state.settings.assistance.assistant && state.settings.dot)
}

fn set_dot(app: &AppHandle, show: Option<bool>) -> Result<DesktopStatus, String> {
    if !assistance(app)?.assistant {
        return Err("Activá el asistente en Personalización.".into());
    }
    let state = app.state::<DesktopWindows>();
    let mut state = state.0.lock().map_err(|_| "Ajustes no disponibles.")?;
    let previous = state.settings.dot;
    let show = show.unwrap_or(!previous);
    state.settings.dot = show;
    if let Err(error) = state.save() {
        state.settings.dot = previous;
        return Err(error);
    }
    let status = state.status();
    drop(state);
    pulso::voice::tray::sync_dot_enabled(show);
    if show {
        feedback::update_windows(app);
    } else {
        feedback::clear(app, None);
    }
    Ok(status)
}

pub fn persist(app: &AppHandle) {
    if let Some(state) = app.try_state::<DesktopWindows>() {
        if let Ok(state) = state.0.lock() {
            let _ = state.save();
        }
    }
}

#[cfg(windows)]
fn open_usage() -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let verb: Vec<u16> = "open\0".encode_utf16().collect();
    let url: Vec<u16> = "https://chatgpt.com/settings/usage\0"
        .encode_utf16()
        .collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            url.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("No se pudo abrir el navegador predeterminado.".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn open_usage() -> Result<(), String> {
    Err("La demo de escritorio está preparada para Windows.".into())
}

#[tauri::command]
pub fn pulso_desktop(
    app: AppHandle,
    window: WebviewWindow,
    action: String,
    value: Option<String>,
) -> Result<DesktopStatus, String> {
    match window.label() {
        feedback::WINDOW if action == "reviewNotice" => {}
        DOT if action == "open" => return desktop_action(app, "reviewNotice".into(), None),
        "main" | COMPACT if action != "reviewNotice" => {}
        _ => return Err("Acción no disponible en esta ventana.".into()),
    }
    desktop_action(app, action, value)
}

fn desktop_action(
    app: AppHandle,
    action: String,
    value: Option<String>,
) -> Result<DesktopStatus, String> {
    match action.as_str() {
        "usage" => open_usage()?,
        "reviewNotice" => feedback::review(&app)?,
        "audioMode" => {
            let mode = match value.as_deref() {
                Some("complete") => AudioMode::Complete,
                Some("alerts") => AudioMode::Alerts,
                Some("silent") => AudioMode::Silent,
                _ => return Err("Elegí un modo de sonido válido.".into()),
            };
            let state = app.state::<DesktopWindows>();
            let mut state = state.0.lock().map_err(|_| "Ajustes no disponibles.")?;
            let previous = state.settings.audio_mode;
            state.settings.audio_mode = mode;
            if let Err(error) = state.save() {
                state.settings.audio_mode = previous;
                return Err(error);
            }
            app.state::<AppAudio>().set(mode);
            let _ = app.emit("pulso-audio-mode", mode);
            return Ok(state.status());
        }
        "open" => open(&app)?,
        "hide" => hide(&app)?,
        "workspace" => {
            let target = value
                .map(|v| serde_json::from_str::<serde_json::Value>(&v))
                .transpose()
                .map_err(|_| "Destino inválido.")?;
            if let Some(target) = target.as_ref() {
                if !target.get("kind").is_some_and(|v| v.is_string())
                    || !target.get("id").is_some_and(|v| v.is_string())
                {
                    return Err("Destino inválido.".into());
                }
            }
            pulso::voice::tray::reveal_main_window(&app);
            if let Some(target) = target {
                app.emit_to("main", "pulso-open", target)
                    .map_err(|e| e.to_string())?;
            }
            hide(&app)?;
        }
        "dot" => {
            let show = match value.as_deref() {
                Some("true" | "1") => true,
                Some("false" | "0") => false,
                _ => return Err("Indicá si querés mostrar el acceso flotante.".into()),
            };
            return set_dot(&app, Some(show));
        }
        "shortcut" => {
            if !assistance(&app)?.assistant {
                return Err("Activá el asistente en Personalización.".into());
            }
            let value = value.ok_or("Falta la combinación de teclas.")?;
            let state = app.state::<DesktopWindows>();
            let mut state = state.0.lock().map_err(|_| "Ajustes no disponibles.")?;
            let next = Shortcut::from_str(&value).map_err(|_| "Combinación de teclas inválida.")?;
            let previous = Shortcut::from_str(&state.settings.shortcut).ok();
            if previous.as_ref().is_none_or(|old| old.id() != next.id())
                || state.shortcut_error.is_some()
            {
                register_shortcut(&app, &value)?;
                if state.shortcut_error.is_none() {
                    if let Some(old) = previous {
                        let _ = app.global_shortcut().unregister(old);
                    }
                }
                state.settings.shortcut = value;
                state.shortcut_error = None;
            }
        }
        "status" => {}
        _ => return Err("Acción de ventana desconocida.".into()),
    }
    let state = app.state::<DesktopWindows>();
    let state = state.0.lock().map_err(|_| "Ajustes no disponibles.")?;
    if action != "status" {
        state.save()?;
    }
    Ok(state.status())
}
