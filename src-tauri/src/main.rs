#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[path = "pulso/mod.rs"]
mod pulso_agent;
#[cfg(feature = "pulso-demo")]
mod pulso_demo;
mod pulso_desktop;
mod pulso_feedback;
mod pulso_tools;
mod storage;

use pulso::agents::{self, AgentsSnapshot};
use pulso::backup::{self, BackupPreview, BackupStatus};
use pulso::finance::{self, FinanceData};
use pulso::voice::{self, tray, VoiceCoordinator, VoiceSettings, VoiceStatusDto};
use std::{
    env, fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use storage::WorkspaceDb;
use tauri::{Emitter, Manager, State};

struct DesktopState(Mutex<Option<WorkspaceDb>>);

impl DesktopState {
    fn with_db<T, E: std::fmt::Display>(
        &self,
        app: &tauri::AppHandle,
        action: impl FnOnce(&mut WorkspaceDb) -> Result<T, E>,
    ) -> Result<T, String> {
        let mut state = self.0.lock().map_err(|_| "Base local no disponible")?;
        let db = match *state {
            Some(ref mut db) => db,
            None => state.insert(
                open_profile(app)
                    .map_err(|error| format!("No se pudo abrir la base local: {error}"))?,
            ),
        };
        action(db).map_err(|error| error.to_string())
    }
}

#[tauri::command]
async fn load_workspace(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    today: String,
) -> Result<Option<String>, String> {
    let (workspace, restored) = state.with_db(&app, |db| {
        // A restore changes the database generation. Only notify the other windows
        // once load has accepted the new generation and refreshed the session.
        let restored = db.check_identity().is_err();
        db.load(personal_day(&today))
            .map(|document| (document, restored))
    })?;
    if restored {
        let _ = app.emit("profile-changed", ());
    }
    Ok(workspace)
}

fn fresh_demo() -> bool {
    cfg!(feature = "pulso-demo-empty")
        || (cfg!(feature = "pulso-demo")
            && env::var("PULSO_DEMO_NEW_PROFILE").as_deref() == Ok("1")
            && env::var_os("PULSO_DEMO_DATA_DIR").is_some_and(|p| !p.is_empty()))
}
fn personal_day(day: &str) -> Option<&str> {
    (fresh_demo()
        || (!cfg!(feature = "pulso-demo") && env::var("WEEKORA_DEMO").as_deref() != Ok("1")))
    .then_some(day)
}

#[tauri::command]
async fn read_profile(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
) -> Result<pulso::profile::Snapshot, String> {
    state.with_db(&app, |db| pulso::profile::read(db.connection()))
}

#[tauri::command]
async fn save_profile(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    generation: String,
    revision: i64,
    options: pulso::profile::Preferences,
) -> Result<pulso::profile::Snapshot, String> {
    let profile = state.with_db(&app, |db| {
        pulso::profile::save(db.connection(), &generation, revision, options)
    })?;
    let _ = app.emit("profile-changed", ());
    Ok(profile)
}

#[tauri::command]
async fn finish_welcome(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    state: State<'_, DesktopState>,
    request: pulso::profile::WelcomeCommit,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Completá la bienvenida desde la ventana principal.".into());
    }
    state.with_db(&app, |db| db.finish_welcome(&request))?;
    let _ = app.emit("profile-changed", ());
    Ok(())
}

#[tauri::command]
async fn save_workspace(
    app: tauri::AppHandle,
    data: String,
    state: State<'_, DesktopState>,
) -> Result<(), String> {
    state.with_db(&app, |db| db.save(&data))
}

fn open_profile(app: &tauri::AppHandle) -> Result<WorkspaceDb, Box<dyn std::error::Error>> {
    let profile = voice::settings::profile_dir(app)?;
    fs::create_dir_all(&profile)?;
    let mut db = WorkspaceDb::open(&profile.join("workspace.sqlite3"))?;
    // The first command may be a ledger read or a daily backup, before the UI loads.
    let today = pulso::workspace::local_day(db.connection())?;
    db.load(personal_day(&today))?;
    #[cfg(feature = "pulso-demo")]
    if !fresh_demo() {
        pulso_demo::initialize(&mut db, &today)?;
    }
    Ok(db)
}

#[tauri::command]
async fn get_finance(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    today: String,
) -> Result<FinanceData, String> {
    state.with_db(&app, |db| finance::read(db.connection(), &today))
}

#[tauri::command]
async fn apply_finance(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    today: String,
    action: serde_json::Value,
    request_id: String,
) -> Result<FinanceData, String> {
    state.with_db(&app, |db| {
        db.check_identity()?;
        finance::apply(db.connection(), &today, action, &request_id)
    })
}

#[tauri::command]
async fn import_finance(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    today: String,
    payload: serde_json::Value,
) -> Result<FinanceData, String> {
    state.with_db(&app, |db| {
        db.check_identity()?;
        finance::import_initial(db.connection(), &today, payload)
    })
}

#[tauri::command]
async fn finance_report(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    today: String,
    query: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let data = state.with_db(&app, |db| finance::read(db.connection(), &today))?;
    finance::analyze(
        &serde_json::to_value(data).map_err(|e| e.to_string())?,
        query,
        true,
    )
}
#[tauri::command]
async fn parse_finance_csv(text: String, delimiter: String) -> Result<Vec<Vec<String>>, String> {
    finance::interchange::parse_csv(&text, &delimiter)
}
#[tauri::command]
async fn export_finance(
    window: tauri::WebviewWindow,
    payload: finance::interchange::Export,
) -> Result<bool, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || {
        use std::{fs::OpenOptions, io::Write};
        let bytes = finance::interchange::export(&payload)?;
        let ext = payload.format.as_str();
        let Some(path) = rfd::FileDialog::new()
            .set_parent(&window)
            .set_title("Exportar selección")
            .add_filter("Movimientos", &[ext])
            .set_file_name(format!("Pulso.{ext}"))
            .save_file()
        else {
            return Ok(false);
        };
        if path
            .extension()
            .and_then(|e| e.to_str())
            .is_none_or(|e| !e.eq_ignore_ascii_case(ext))
        {
            return Err(format!("Usá la extensión .{ext}."));
        }
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|_| {
                "Elegí un nombre nuevo y una carpeta con permiso de escritura.".to_string()
            })?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    Err("El selector está disponible en Windows.".into())
}
#[tauri::command]
async fn backup_status(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
) -> Result<BackupStatus, String> {
    state.with_db(&app, |db| backup::status(db.connection()))
}

#[tauri::command]
async fn run_backup(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    today: String,
    force: bool,
) -> Result<BackupStatus, String> {
    state.with_db(&app, |db| {
        db.check_identity()?;
        backup::run(db.connection(), &today, force)
    })
}

#[cfg(windows)]
async fn pick_path(window: tauri::WebviewWindow, folder: bool) -> Result<Option<PathBuf>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dialog = rfd::FileDialog::new().set_parent(&window);
        if folder {
            dialog
                .set_title("Carpeta para la copia de Pulso")
                .pick_folder()
        } else {
            dialog
                .set_title("Restaurar copia de Pulso")
                .add_filter("Copia de Pulso", &["sqlite3"])
                .pick_file()
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(not(windows))]
async fn pick_path(
    _window: tauri::WebviewWindow,
    _folder: bool,
) -> Result<Option<PathBuf>, String> {
    Err("El selector de copias está disponible en Windows.".into())
}

#[tauri::command]
async fn choose_backup_folder(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    state: State<'_, DesktopState>,
    today: String,
) -> Result<Option<BackupStatus>, String> {
    let Some(folder) = pick_path(window.clone(), true).await? else {
        return Ok(None);
    };
    let previous = state.with_db(&app, |db| backup::status(db.connection()))?;
    #[cfg(windows)]
    if folder.join(previous.file_name).is_file()
        && previous.folder.as_ref().map(PathBuf::from).as_ref() != Some(&folder)
    {
        let file_name = previous.file_name;
        let replace = tauri::async_runtime::spawn_blocking(move || {
            rfd::MessageDialog::new().set_parent(&window)
                .set_title("Ya existe una copia en esta carpeta")
                .set_description(format!("¿Querés reemplazar {file_name} con los datos de esta instalación? Para recuperar los datos que tiene ese archivo, elegí No y usá Restaurar copia."))
                .set_buttons(rfd::MessageButtons::YesNo).show() == rfd::MessageDialogResult::Yes
        }).await.map_err(|e|e.to_string())?;
        if !replace {
            return Ok(None);
        }
    }
    state.with_db(&app, |db| {
        db.check_identity()?;
        backup::configure(db.connection(), &folder)?;
        backup::run(db.connection(), &today, true).map(Some)
    })
}

#[tauri::command]
async fn choose_restore_file(
    window: tauri::WebviewWindow,
) -> Result<Option<(PathBuf, BackupPreview)>, String> {
    let Some(file) = pick_path(window, false).await? else {
        return Ok(None);
    };
    let preview = backup::inspect(&file)?;
    Ok(Some((file, preview)))
}

#[tauri::command]
async fn restore_backup(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    path: PathBuf,
    snapshot_id: String,
) -> Result<(), String> {
    state.with_db(&app, |db| {
        db.check_identity()?;
        backup::restore_checked(db.connection(), &path, &snapshot_id).map(|_| ())
    })
}

#[tauri::command]
fn voice_status(app: tauri::AppHandle, voice: State<'_, Arc<VoiceCoordinator>>) -> VoiceStatusDto {
    voice.status(&app)
}

#[tauri::command]
fn set_voice_enabled(
    app: tauri::AppHandle,
    voice: State<'_, Arc<VoiceCoordinator>>,
    enabled: bool,
) -> Result<VoiceSettings, String> {
    voice.set_enabled(&app, enabled)
}

#[tauri::command]
fn unload_voice_model(app: tauri::AppHandle, voice: State<'_, Arc<VoiceCoordinator>>) -> bool {
    voice.unload_model(&app)
}

#[tauri::command]
fn list_voice_microphones(voice: State<'_, Arc<VoiceCoordinator>>) -> Vec<String> {
    voice.list_microphones()
}

#[tauri::command]
fn save_voice_settings(
    app: tauri::AppHandle,
    voice: State<'_, Arc<VoiceCoordinator>>,
    settings: VoiceSettings,
) -> Result<VoiceSettings, String> {
    voice.update_settings(&app, settings)
}

#[tauri::command]
fn pause_voice_shortcut(
    app: tauri::AppHandle,
    voice: State<'_, Arc<VoiceCoordinator>>,
    paused: bool,
) {
    voice.set_shortcut_paused(&app, paused);
}

#[tauri::command]
fn download_voice_model(
    app: tauri::AppHandle,
    voice: State<'_, Arc<VoiceCoordinator>>,
) -> Result<(), String> {
    voice.start_download(&app)
}

#[tauri::command]
fn cancel_voice_download(voice: State<'_, Arc<VoiceCoordinator>>) {
    voice.cancel_download();
}

#[tauri::command]
fn trigger_voice_dictation(
    app: tauri::AppHandle,
    voice: State<'_, Arc<VoiceCoordinator>>,
    pulse_id: Option<String>,
    finish: Option<bool>,
) -> Result<(), String> {
    if let Some(id) = pulse_id {
        voice
            .inner()
            .control_pulse_dictation(&app, id, finish.unwrap_or(false))
    } else {
        voice.inner().toggle_manual(&app)
    }
}

#[tauri::command]
fn cancel_voice_recording(
    app: tauri::AppHandle,
    voice: State<'_, Arc<VoiceCoordinator>>,
    pulse_id: Option<String>,
) {
    if let Some(id) = pulse_id {
        voice.cancel_pulse_recording(&app, &id);
    } else {
        voice.cancel_recording(&app);
    }
}

#[tauri::command]
fn sync_voice_theme(app: tauri::AppHandle, voice: State<'_, Arc<VoiceCoordinator>>, theme: String) {
    voice.set_theme(&app, theme);
}

#[tauri::command]
fn show_main_after_save_error(app: tauri::AppHandle) {
    tray::reveal_main_window(&app);
}

#[tauri::command]
async fn quit_weekora(
    app: tauri::AppHandle,
    voice: State<'_, Arc<VoiceCoordinator>>,
) -> Result<(), String> {
    tray::perform_quit(&app, voice.inner());
    Ok(())
}

#[tauri::command]
#[cfg(feature = "pulso-demo")]
async fn get_agents_snapshot(app: tauri::AppHandle) -> Result<AgentsSnapshot, String> {
    if cfg!(feature = "pulso-demo-empty") || !pulso_desktop::assistance(&app)?.agents {
        return Ok(AgentsSnapshot::empty(agents::now_epoch_ms()));
    }
    Ok(pulso_demo::agents_snapshot(agents::now_epoch_ms()))
}

#[tauri::command]
#[cfg(not(feature = "pulso-demo"))]
async fn get_agents_snapshot(app: tauri::AppHandle) -> Result<AgentsSnapshot, String> {
    if !pulso_desktop::assistance(&app)?.agents || voice::settings::is_automated_qa_session() {
        return Ok(AgentsSnapshot::empty(agents::now_epoch_ms()));
    }
    tauri::async_runtime::spawn_blocking(agents::collect_local_snapshot)
        .await
        .map_err(|error| format!("No se pudo leer el estado local de agentes: {error}"))
}

#[tauri::command]
#[cfg(feature = "pulso-demo")]
async fn get_antigravity_quotas(
    app: tauri::AppHandle,
) -> Option<agents::antigravity_quota::QuotaSnapshot> {
    if cfg!(feature = "pulso-demo-empty") || !pulso_desktop::assistance(&app).ok()?.agents {
        return None;
    }
    Some(agents::antigravity_quota::demo(agents::now_epoch_ms()))
}

#[tauri::command]
#[cfg(not(feature = "pulso-demo"))]
async fn get_antigravity_quotas(
    app: tauri::AppHandle,
) -> Option<agents::antigravity_quota::QuotaSnapshot> {
    if !pulso_desktop::assistance(&app).ok()?.agents || voice::settings::is_automated_qa_session() {
        return None;
    }
    agents::antigravity_quota::read().await
}

#[cfg(windows)]
fn focus_existing_instance() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
    };

    if !cfg!(feature = "pulso-demo") && pulso::voice::settings::is_automated_qa_session() {
        return false;
    }
    let class: Vec<u16> = "Tauri Window\0".encode_utf16().collect();
    let name = if cfg!(feature = "pulso-demo") {
        "Pulso · Pruebas\0"
    } else {
        "Pulso\0"
    };
    let title: Vec<u16> = name.encode_utf16().collect();
    let mut hwnd = unsafe { FindWindowW(class.as_ptr(), title.as_ptr()) };
    if hwnd.is_null() && !cfg!(feature = "pulso-demo") {
        // The older installation opens the same personal profile.
        let legacy_title: Vec<u16> = "Weekora\0".encode_utf16().collect();
        hwnd = unsafe { FindWindowW(class.as_ptr(), legacy_title.as_ptr()) };
    }
    if hwnd.is_null() {
        return false;
    }
    unsafe {
        ShowWindow(hwnd, SW_SHOW);
        if IsIconic(hwnd) != 0 {
            ShowWindow(hwnd, SW_RESTORE);
        }
        SetForegroundWindow(hwnd);
    }
    true
}

#[cfg(not(windows))]
fn focus_existing_instance() -> bool {
    false
}

#[cfg(all(windows, feature = "pulso-demo"))]
struct DemoInstance(windows_sys::Win32::Foundation::HANDLE);
#[cfg(all(windows, feature = "pulso-demo"))]
impl Drop for DemoInstance {
    fn drop(&mut self) {
        unsafe {
            windows_sys::Win32::Foundation::CloseHandle(self.0);
        }
    }
}
#[cfg(all(windows, feature = "pulso-demo"))]
fn claim_demo_instance() -> Result<Option<DemoInstance>, String> {
    use std::hash::{Hash, Hasher};
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    env::var_os("PULSO_DEMO_DATA_DIR").hash(&mut hash);
    let name: Vec<u16> = format!("Local\\PulsoPruebas-{:x}\0", hash.finish())
        .encode_utf16()
        .collect();
    let handle = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
    if handle.is_null() {
        return Err("No se pudo identificar la instancia de Pulso Pruebas.".into());
    }
    let guard = DemoInstance(handle);
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        for _ in 0..20 {
            if focus_existing_instance() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        return Ok(None);
    }
    Ok(Some(guard))
}

fn main() {
    #[cfg(all(windows, feature = "pulso-demo"))]
    let Some(_instance) = claim_demo_instance().expect("No se pudo iniciar Pulso Pruebas") else {
        return;
    };
    if !cfg!(feature = "pulso-demo") && focus_existing_instance() {
        return;
    }
    let builder = tauri::Builder::default()
        .manage(DesktopState(Mutex::new(None)))
        .manage(VoiceCoordinator::new())
        .manage(voice::sound::AppAudio::default())
        .manage(pulso_feedback::Feedback::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if pulso_desktop::handle_shortcut(app, shortcut, event.state()) {
                        return;
                    }
                    if let Some(coord) = app.try_state::<Arc<VoiceCoordinator>>() {
                        let inner = Arc::clone(&*coord);
                        inner.handle_shortcut_input(app, shortcut, event.state());
                    }
                })
                .build(),
        )
        .setup(|app| {
            let voice = app.state::<Arc<VoiceCoordinator>>();
            voice.init(app.handle());
            let tray_result = tray::setup_tray(app.handle(), voice.inner());
            if let Err(err) = &tray_result {
                eprintln!("No se pudo crear el ícono de bandeja de Pulso: {err}");
            }
            tray::install_main_close_handler(app.handle(), tray_result.is_ok())?;
            pulso_desktop::setup(app.handle())?;
            Ok(())
        });
    macro_rules! handlers {
        ($($additional:path),* $(,)?) => {
            tauri::generate_handler![
            load_workspace,
            read_profile,
            save_profile,
            finish_welcome,
            pulso_desktop::profile_assistance,
            pulso_desktop::save_assistance,
            save_workspace,
            get_finance,
            apply_finance,
            import_finance,
            finance_report, parse_finance_csv, export_finance,
            backup_status,
            run_backup,
            choose_backup_folder,
            choose_restore_file,
            restore_backup,
            voice_status,
            set_voice_enabled,
            unload_voice_model,
            list_voice_microphones,
            save_voice_settings,
            pause_voice_shortcut,
            download_voice_model,
            cancel_voice_download,
            trigger_voice_dictation,
            cancel_voice_recording,
            sync_voice_theme,
            show_main_after_save_error,
            quit_weekora,
            get_agents_snapshot,
            get_antigravity_quotas,
            $($additional),*
            ]
        };
    }
    let builder = builder
        .manage(pulso_agent::Agent::default())
        .invoke_handler(handlers![
            pulso_agent::pulso_api,
            pulso_agent::pulso_start,
            pulso_agent::pulso_stop,
            pulso_agent::pulso_decide,
            pulso_desktop::pulso_desktop,
            pulso_feedback::pulso_play_cue
        ]);
    builder
        .build(tauri::generate_context!())
        .expect("No se pudo iniciar Pulso")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                pulso_desktop::persist(app);
                let _ = app.global_shortcut().unregister_all();
            }
        });
}
