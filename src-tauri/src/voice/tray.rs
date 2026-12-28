use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

use super::coordinator::VoiceCoordinator;
use super::overlay;
use super::settings::is_automated_qa_session;

static EXITING_APP: AtomicBool = AtomicBool::new(false);
static TRAY_VOICE_ITEM: OnceLock<Mutex<Option<CheckMenuItem<tauri::Wry>>>> = OnceLock::new();
static CHAT_ENABLED: AtomicBool = AtomicBool::new(false);
static TRAY_CHAT_ITEM: OnceLock<MenuItem<tauri::Wry>> = OnceLock::new();
static TRAY_DOT_ITEM: OnceLock<CheckMenuItem<tauri::Wry>> = OnceLock::new();

pub fn sync_assistant(enabled: bool, dot: bool) {
    CHAT_ENABLED.store(enabled, Ordering::Release);
    if let Some(item) = TRAY_CHAT_ITEM.get() {
        let _ = item.set_enabled(enabled);
    }
    if let Some(item) = TRAY_DOT_ITEM.get() {
        let _ = item.set_enabled(enabled);
    }
    sync_dot_enabled(enabled && dot);
}

fn open_from_tray(app: &AppHandle) {
    if CHAT_ENABLED.load(Ordering::Acquire) {
        let _ = app.emit("pulso-open-compact", ());
    } else {
        reveal_main_window(app);
    }
}

pub fn sync_dot_enabled(enabled: bool) {
    if let Some(item) = TRAY_DOT_ITEM.get() {
        let _ = item.set_checked(enabled);
    }
}

pub fn sync_voice_enabled(enabled: bool) {
    if let Some(lock) = TRAY_VOICE_ITEM.get() {
        if let Ok(guard) = lock.lock() {
            if let Some(item) = guard.as_ref() {
                let _ = item.set_checked(enabled);
            }
        }
    }
}

pub fn setup_tray(app: &AppHandle, coordinator: &Arc<VoiceCoordinator>) -> Result<(), String> {
    if !cfg!(feature = "pulso-demo") && is_automated_qa_session() {
        return Ok(());
    }

    let open_title = if cfg!(feature = "pulso-demo") {
        "Abrir espacio de pruebas"
    } else {
        "Abrir espacio personal"
    };
    let open_item = MenuItem::with_id(app, "open", open_title, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let voice_toggle = CheckMenuItem::with_id(
        app,
        "toggle-voice",
        "Dictado por voz activo",
        true,
        coordinator.is_enabled(),
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    if let Ok(mut guard) = TRAY_VOICE_ITEM.get_or_init(|| Mutex::new(None)).lock() {
        *guard = Some(voice_toggle.clone());
    }
    let voice_item = MenuItem::with_id(app, "voice", "Ajustes de dictado…", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit_item =
        MenuItem::with_id(app, "quit", "Salir", true, None::<&str>).map_err(|e| e.to_string())?;

    let compact_item =
        MenuItem::with_id(app, "pulso-chat", "Abrir conversación", false, None::<&str>)
            .map_err(|e| e.to_string())?;
    let dot_title = if cfg!(feature = "pulso-demo") {
        "Acceso flotante de Pruebas"
    } else {
        "Acceso flotante de Pulso"
    };
    let dot_item = CheckMenuItem::with_id(app, "pulso-dot", dot_title, false, false, None::<&str>)
        .map_err(|e| e.to_string())?;
    let _ = TRAY_CHAT_ITEM.set(compact_item.clone());
    let _ = TRAY_DOT_ITEM.set(dot_item.clone());
    let menu = Menu::with_items(
        app,
        &[
            &compact_item,
            &open_item,
            &dot_item,
            &voice_toggle,
            &voice_item,
            &sep,
            &quit_item,
        ],
    )
    .map_err(|e| e.to_string())?;

    let mut builder = TrayIconBuilder::with_id(if cfg!(feature = "pulso-demo") {
        "pulso-demo-tray"
    } else {
        "weekora-tray"
    })
    .menu(&menu)
    .tooltip(if cfg!(feature = "pulso-demo") {
        "Pulso · Pruebas"
    } else {
        "Pulso · Espacio personal"
    })
    .show_menu_on_left_click(false)
    .on_menu_event(|app, event| match event.id.as_ref() {
        "open" => reveal_main_window(app),
        "pulso-chat" => open_from_tray(app),
        "pulso-dot" if CHAT_ENABLED.load(Ordering::Acquire) => {
            let _ = app.emit("pulso-toggle-dot", ());
        }
        "toggle-voice" => {
            if let Some(coord) = app.try_state::<Arc<VoiceCoordinator>>() {
                let next = !coord.is_enabled();
                if coord.set_enabled(app, next).is_err() {
                    reveal_main_window(app);
                    let _ = app.emit_to("main", "open-voice-settings", ());
                }
            }
        }
        "voice" => {
            reveal_main_window(app);
            let _ = app.emit_to("main", "open-voice-settings", ());
        }
        "quit" => request_graceful_exit(app),
        _ => {}
    })
    .on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } = event
        {
            open_from_tray(tray.app_handle());
        }
    });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn reveal_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn hide_to_tray(window: &tauri::WebviewWindow) -> tauri::Result<bool> {
    window.hide()?;
    #[cfg(windows)]
    {
        // A second launch can call ShowWindow before the original instance
        // receives focus. Tao may still think the window is already hidden.
        use windows_sys::Win32::UI::WindowsAndMessaging::{IsWindowVisible, ShowWindow, SW_HIDE};
        let hwnd = window.hwnd()?.0.cast();
        // SAFETY: the close handler runs on the owning thread with a live HWND.
        unsafe {
            if IsWindowVisible(hwnd) != 0 {
                ShowWindow(hwnd, SW_HIDE);
            }
            return Ok(IsWindowVisible(hwnd) == 0);
        }
    }
    #[cfg(not(windows))]
    Ok(true)
}

/// The title bar must work even if the renderer is busy. Keeping the webview
/// alive preserves drafts, active forms and the in-flight autosave.
pub fn install_main_close_handler(app: &AppHandle, tray_ready: bool) -> Result<(), String> {
    let main = app
        .get_webview_window("main")
        .ok_or("Falta la ventana principal.")?;
    let app = app.clone();
    let exit_on_close = !cfg!(feature = "pulso-demo") && is_automated_qa_session();
    main.on_window_event(move |event| {
        #[cfg(windows)]
        if matches!(event, tauri::WindowEvent::Focused(true)) {
            // focus_existing_instance restores the HWND outside of Tao. Sync
            // its visibility flag without reopening a window that just closed.
            if let Some(window) = app.get_webview_window("main") {
                if window.is_visible().unwrap_or(false) {
                    let _ = window.show();
                }
            }
        }
        let tauri::WindowEvent::CloseRequested { api, .. } = event else {
            return;
        };
        api.prevent_close();
        if EXITING_APP.load(Ordering::Acquire) {
            return;
        }
        if exit_on_close {
            request_graceful_exit(&app);
            return;
        }
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        // Never leave the user with a hidden window and no tray icon.
        if !tray_ready || !hide_to_tray(&window).unwrap_or(false) {
            if let Err(error) = window.minimize() {
                eprintln!("No se pudo minimizar la ventana de Pulso: {error}");
            }
        }
        if let Err(error) = app.emit_to("main", "workspace-hidden", ()) {
            eprintln!("No se pudo solicitar el guardado de Pulso: {error}");
            reveal_main_window(&app);
        }
    });
    Ok(())
}

pub fn perform_quit(app: &AppHandle, coordinator: &Arc<VoiceCoordinator>) {
    if EXITING_APP.swap(true, Ordering::AcqRel) {
        return;
    }
    let app_clone = app.clone();
    let coord_clone = Arc::clone(coordinator);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(30));
        coord_clone.cancel_recording(&app_clone);
        overlay::destroy_overlay(&app_clone);
        if let Some(main_win) = app_clone.get_webview_window("main") {
            let _ = main_win.destroy();
        }
        app_clone.exit(0);
    });
}

fn request_graceful_exit(app: &AppHandle) {
    // A timeout is not proof that SQLite committed the pending writes.
    if let Err(error) = app.emit_to("main", "tray-quit-requested", ()) {
        eprintln!("No se pudo solicitar la salida de Pulso: {error}");
        reveal_main_window(app);
    }
}
