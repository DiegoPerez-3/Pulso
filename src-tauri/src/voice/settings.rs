use std::{
    env, fs,
    io::Read,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use tauri::Manager;

pub const MODEL_ID: &str = "parakeet-tdt-0.6b-v3";
pub const MODEL_DISPLAY_NAME: &str = "NVIDIA Parakeet TDT 0.6B v3";
pub const MODEL_FILENAME: &str = "parakeet-tdt-0.6b-v3-Q8_0.gguf";
pub const MODEL_DOWNLOAD_URL: &str =
    "https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf/resolve/main/parakeet-tdt-0.6b-v3-Q8_0.gguf";
pub const MODEL_EXPECTED_BYTES: u64 = 739_508_576;
pub const MODEL_MIN_VALID_BYTES: u64 = 450_000_000;
pub const DEFAULT_SHORTCUT: &str = "CommandOrControl+Space";
const DEMO_SHORTCUT: &str = "CommandOrControl+Alt+Space";

fn default_shortcut() -> &'static str {
    if cfg!(feature = "pulso-demo") {
        DEMO_SHORTCUT
    } else {
        DEFAULT_SHORTCUT
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceActivationMode {
    Hold,
    Toggle,
}

impl Default for VoiceActivationMode {
    fn default() -> Self {
        Self::Hold
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OverlayPosition {
    Bottom,
    Top,
}

impl Default for OverlayPosition {
    fn default() -> Self {
        Self::Bottom
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSettings {
    pub enabled: bool,
    pub shortcut: String,
    pub mode: VoiceActivationMode,
    pub device_name: Option<String>,
    pub overlay_position: OverlayPosition,
    pub sound_enabled: bool,
}

impl Default for VoiceSettings {
    fn default() -> Self {
        Self {
            enabled: !is_automated_qa_session(),
            shortcut: default_shortcut().to_string(),
            mode: VoiceActivationMode::Hold,
            device_name: None,
            overlay_position: OverlayPosition::Bottom,
            sound_enabled: true,
        }
    }
}

pub fn is_automated_qa_session() -> bool {
    if env::var("WEEKORA_EXIT_ON_CLOSE").as_deref() == Ok("1") {
        return true;
    }
    if env::var_os("WEEKORA_DATA_DIR")
        .filter(|v| !v.is_empty())
        .is_some()
    {
        return true;
    }
    env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
        .map(|args| args.contains("--remote-debugging-port="))
        .unwrap_or(false)
}

pub fn profile_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    #[cfg(feature = "pulso-demo")]
    if app.config().identifier != "ar.deltanube.pulso.pruebas" {
        return Err("La demo necesita la configuración de Pulso Pruebas.".into());
    }
    let variable = if cfg!(feature = "pulso-demo") {
        "PULSO_DEMO_DATA_DIR"
    } else {
        "WEEKORA_DATA_DIR"
    };
    match env::var_os(variable).filter(|p| !p.is_empty()) {
        Some(path) => Ok(PathBuf::from(path)),
        None => {
            let root = app
                .path()
                .app_local_data_dir()
                .map_err(|e| format!("No se pudo resolver la carpeta local: {e}"))?;
            if cfg!(debug_assertions) {
                Ok(root.join("development"))
            } else {
                Ok(root)
            }
        }
    }
}

pub fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(profile_dir(app)?.join("voice-settings.json"))
}

fn read_preferences(path: &Path) -> Result<Option<VoiceSettings>, String> {
    let error = || {
        "No se pudieron leer los ajustes de voz. Revisá voice-settings.json antes de guardar cambios.".to_string()
    };
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str(&raw).map(Some).map_err(|_| error()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(error()),
    }
}

fn initial_settings(dir: &Path) -> Result<VoiceSettings, String> {
    use std::io::Write;
    let path = dir.join("voice-settings.json");
    if let Some(mut settings) = read_preferences(&path)? {
        if settings.shortcut.trim().is_empty() {
            settings.shortcut = default_shortcut().to_string();
        }
        return Ok(settings);
    }
    // Before explicit opt-in, users could use dictation without ever saving preferences.
    if dir.join("workspace.sqlite3").is_file() {
        return Ok(VoiceSettings::default());
    }
    let initial = VoiceSettings {
        enabled: false,
        ..Default::default()
    };
    let error = "No se pudieron inicializar los ajustes de voz.";
    fs::create_dir_all(dir).map_err(|_| error)?;
    let mut file = fs::File::create_new(&path).map_err(|_| error)?;
    file.write_all(&serde_json::to_vec_pretty(&initial).map_err(|_| error)?)
        .map_err(|_| error)?;
    Ok(initial)
}

pub fn load_settings(app: &tauri::AppHandle) -> VoiceSettings {
    profile_dir(app)
        .and_then(|dir| initial_settings(&dir))
        .unwrap_or_else(|_| VoiceSettings {
            enabled: false,
            ..Default::default()
        })
}

pub fn preferences_error(app: &tauri::AppHandle) -> Option<String> {
    settings_path(app)
        .and_then(|path| read_preferences(&path))
        .err()
}

#[cfg(test)]
#[test]
fn new_voice_preferences_are_opt_in_and_existing_profiles_are_preserved() {
    let dir = std::env::temp_dir().join(format!("pulso-initial-voice-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let path = dir.join("voice-settings.json");
    assert!(!initial_settings(&dir).unwrap().enabled);
    let workspace = dir.join("workspace.sqlite3");
    fs::write(&workspace, b"").unwrap();
    assert!(!initial_settings(&dir).unwrap().enabled);
    fs::remove_file(&path).unwrap();
    assert_eq!(initial_settings(&dir).unwrap(), VoiceSettings::default());
    assert!(!path.exists());
    let custom = VoiceSettings {
        enabled: true,
        sound_enabled: false,
        ..Default::default()
    };
    fs::write(&path, serde_json::to_vec(&custom).unwrap()).unwrap();
    assert_eq!(initial_settings(&dir).unwrap(), custom);
    fs::write(&path, b"{").unwrap();
    assert!(initial_settings(&dir).is_err());
    assert_eq!(fs::read(&path).unwrap(), b"{");
    fs::remove_file(path).unwrap();
    fs::remove_file(workspace).unwrap();
    fs::remove_dir(dir).unwrap();
}

pub fn save_settings(
    app: &tauri::AppHandle,
    mut next: VoiceSettings,
) -> Result<VoiceSettings, String> {
    if next.shortcut.trim().is_empty() {
        next.shortcut = default_shortcut().to_string();
    }
    let path = settings_path(app)?;
    read_preferences(&path)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear la carpeta de ajustes: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(&next)
        .map_err(|e| format!("Error al serializar ajustes de voz: {e}"))?;
    fs::write(&tmp, json).map_err(|e| format!("No se pudo escribir voz settings: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("No se pudo guardar voz settings: {e}"))?;
    Ok(next)
}

pub fn models_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(custom) = env::var_os("WEEKORA_MODELS_DIR").filter(|p| !p.is_empty()) {
        return Ok(PathBuf::from(custom));
    }
    if cfg!(feature = "pulso-demo")
        && std::env::var_os("PULSO_DEMO_DATA_DIR").is_some_and(|path| !path.is_empty())
    {
        return Ok(profile_dir(app)?.join("models"));
    }
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("No se pudo resolver la carpeta de modelos: {e}"))?;
    Ok(root.join("models"))
}

pub fn model_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    model_location(app).map(|(path, _)| path)
}

pub fn model_location(app: &tauri::AppHandle) -> Result<(PathBuf, bool), String> {
    let own = models_dir(app)?.join(MODEL_FILENAME);
    if cfg!(feature = "pulso-demo")
        && !cfg!(feature = "pulso-demo-empty")
        && !env::var_os("WEEKORA_MODELS_DIR").is_some_and(|path| !path.is_empty())
    {
        let shared = app
            .path()
            .local_data_dir()
            .map_err(|e| format!("No se pudo resolver la carpeta local de Pulso: {e}"))?
            .join("ar.deltanube.personalworkspace")
            .join("models")
            .join(MODEL_FILENAME);
        return Ok(prefer_shared_model(own, shared));
    }
    Ok((own, false))
}

fn prefer_shared_model(own: PathBuf, shared: PathBuf) -> (PathBuf, bool) {
    if is_valid_gguf(&shared).is_some() {
        (shared, true)
    } else {
        (own, false)
    }
}

pub fn is_valid_gguf(path: &Path) -> Option<u64> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() < MODEL_MIN_VALID_BYTES {
        return None;
    }
    let mut file = fs::File::open(path).ok()?;
    let mut magic = [0u8; 4];
    file.read_exact(&mut magic).ok()?;
    if &magic != b"GGUF" {
        return None;
    }
    Some(meta.len())
}
