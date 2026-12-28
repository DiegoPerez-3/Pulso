use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use libloading::Library;

const ABI_HEADER_HASH: &str = "86b16dd97ad1cb58";

pub const TRANSCRIBE_OK: u32 = 0;
pub const TRANSCRIBE_ERR_OOM: u32 = 7;
pub const TRANSCRIBE_ERR_BACKEND: u32 = 8;

pub const TRANSCRIBE_BACKEND_AUTO: u32 = 0;
pub const TRANSCRIBE_BACKEND_CPU: u32 = 1;

pub const TRANSCRIBE_DEVICE_TYPE_GPU: u32 = 1;
pub const TRANSCRIBE_DEVICE_TYPE_IGPU: u32 = 2;

pub const TRANSCRIBE_TASK_TRANSCRIBE: u32 = 0;
pub const TRANSCRIBE_TIMESTAMPS_AUTO: u32 = 1;
pub const TRANSCRIBE_KV_TYPE_AUTO: u32 = 0;
pub const TRANSCRIBE_PNC_MODE_DEFAULT: u32 = 0;
pub const TRANSCRIBE_ITN_MODE_DEFAULT: u32 = 0;
pub const TRANSCRIBE_STREAM_COMMIT_AUTO: u32 = 0;

pub const TRANSCRIBE_ABI_MODEL_LOAD_PARAMS: u32 = 0;
pub const TRANSCRIBE_ABI_SESSION_PARAMS: u32 = 1;
pub const TRANSCRIBE_ABI_RUN_PARAMS: u32 = 2;
pub const TRANSCRIBE_ABI_STREAM_PARAMS: u32 = 3;
pub const TRANSCRIBE_ABI_CAPABILITIES: u32 = 4;
pub const TRANSCRIBE_ABI_STREAM_UPDATE: u32 = 9;
pub const TRANSCRIBE_ABI_STREAM_TEXT: u32 = 10;
pub const TRANSCRIBE_ABI_BACKEND_DEVICE: u32 = 13;

#[repr(C)]
pub struct transcribe_model {
    _unused: [u8; 0],
}

#[repr(C)]
pub struct transcribe_session {
    _unused: [u8; 0],
}

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct transcribe_backend_device {
    pub struct_size: u64,
    pub name: *const c_char,
    pub description: *const c_char,
    pub kind: *const c_char,
    pub device_id: *const c_char,
    pub memory_total: u64,
    pub memory_free: u64,
    pub device_type: u32,
}

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct transcribe_model_load_params {
    pub struct_size: u64,
    pub backend: u32,
    pub gpu_device: c_int,
}

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct transcribe_session_params {
    pub struct_size: u64,
    pub n_threads: c_int,
    pub kv_type: u32,
    pub n_ctx: i32,
}

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct transcribe_run_params {
    pub struct_size: u64,
    pub task: u32,
    pub timestamps: u32,
    pub pnc: u32,
    pub itn: u32,
    pub language: *const c_char,
    pub target_language: *const c_char,
    pub keep_special_tags: bool,
    pub family: *const c_void,
    pub spec_k_drafts: i32,
}

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct transcribe_capabilities {
    pub struct_size: u64,
    pub native_sample_rate: i32,
    pub n_languages: c_int,
    pub languages: *const *const c_char,
    pub max_timestamp_kind: u32,
    pub supports_language_detect: bool,
    pub supports_translate: bool,
    pub supports_streaming: bool,
    pub supports_spec_decode: bool,
    pub max_audio_ms: i64,
    pub n_translate_target_languages: c_int,
    pub translate_target_languages: *const *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct transcribe_stream_params {
    pub struct_size: u64,
    pub family: *const c_void,
    pub commit_policy: u32,
    pub stable_prefix_agreement_n: u32,
}

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct transcribe_stream_update {
    pub struct_size: u64,
    pub result_changed: bool,
    pub is_final: bool,
    pub revision: i32,
    pub input_received_ms: i64,
    pub audio_committed_ms: i64,
    pub buffered_ms: i64,
    pub committed_changed: bool,
    pub tentative_changed: bool,
}

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct transcribe_stream_text {
    pub struct_size: u64,
    pub full_text: *const c_char,
    pub full_text_bytes: u64,
    pub committed_text: *const c_char,
    pub committed_text_bytes: u64,
    pub tentative_text: *const c_char,
    pub tentative_text_bytes: u64,
    pub raw_tentative_start_bytes: u64,
}

const _: () = {
    assert!(std::mem::size_of::<transcribe_backend_device>() == 64);
    assert!(std::mem::size_of::<transcribe_model_load_params>() == 16);
    assert!(std::mem::size_of::<transcribe_session_params>() == 24);
    assert!(std::mem::size_of::<transcribe_run_params>() == 64);
    assert!(std::mem::size_of::<transcribe_capabilities>() == 56);
    assert!(std::mem::size_of::<transcribe_stream_params>() == 24);
    assert!(std::mem::size_of::<transcribe_stream_update>() == 48);
    assert!(std::mem::size_of::<transcribe_stream_text>() == 64);
};

#[derive(Clone, Debug)]
pub struct BackendDeviceInfo {
    pub name: String,
    pub description: String,
    pub kind: String,
    pub device_type: u32,
}

type FnStatusString = unsafe extern "C" fn(c_int) -> *const c_char;
type FnAbiStructSize = unsafe extern "C" fn(u32) -> usize;
type FnInitBackends = unsafe extern "C" fn(*const c_char) -> u32;
type FnBackendDeviceCount = unsafe extern "C" fn() -> c_int;
type FnBackendDeviceInit = unsafe extern "C" fn(*mut transcribe_backend_device);
type FnGetBackendDevice = unsafe extern "C" fn(c_int, *mut transcribe_backend_device) -> u32;
type FnModelLoadParamsInit = unsafe extern "C" fn(*mut transcribe_model_load_params);
type FnSessionParamsInit = unsafe extern "C" fn(*mut transcribe_session_params);
type FnRunParamsInit = unsafe extern "C" fn(*mut transcribe_run_params);
type FnCapabilitiesInit = unsafe extern "C" fn(*mut transcribe_capabilities);
type FnStreamParamsInit = unsafe extern "C" fn(*mut transcribe_stream_params);
type FnStreamUpdateInit = unsafe extern "C" fn(*mut transcribe_stream_update);
type FnStreamTextInit = unsafe extern "C" fn(*mut transcribe_stream_text);
type FnModelLoadFile = unsafe extern "C" fn(
    *const c_char,
    *const transcribe_model_load_params,
    *mut *mut transcribe_model,
) -> u32;
type FnModelFree = unsafe extern "C" fn(*mut transcribe_model);
type FnModelBackend = unsafe extern "C" fn(*const transcribe_model) -> *const c_char;
type FnModelGetDevice =
    unsafe extern "C" fn(*const transcribe_model, *mut transcribe_backend_device) -> u32;
type FnModelGetCapabilities =
    unsafe extern "C" fn(*const transcribe_model, *mut transcribe_capabilities) -> u32;
type FnSessionInit = unsafe extern "C" fn(
    *mut transcribe_model,
    *const transcribe_session_params,
    *mut *mut transcribe_session,
) -> u32;
type FnSessionFree = unsafe extern "C" fn(*mut transcribe_session);
type FnRun = unsafe extern "C" fn(
    *mut transcribe_session,
    *const f32,
    c_int,
    *const transcribe_run_params,
) -> u32;
type FnFullText = unsafe extern "C" fn(*const transcribe_session) -> *const c_char;
type FnStreamBegin = unsafe extern "C" fn(
    *mut transcribe_session,
    *const transcribe_run_params,
    *const transcribe_stream_params,
) -> u32;
type FnStreamFeed = unsafe extern "C" fn(
    *mut transcribe_session,
    *const f32,
    c_int,
    *mut transcribe_stream_update,
) -> u32;
type FnStreamFinalize =
    unsafe extern "C" fn(*mut transcribe_session, *mut transcribe_stream_update) -> u32;
type FnStreamReset = unsafe extern "C" fn(*mut transcribe_session);
type FnStreamGetText =
    unsafe extern "C" fn(*const transcribe_session, *mut transcribe_stream_text) -> u32;

pub struct TranscribeRuntime {
    _lib: Library,
    libs_dir: PathBuf,
    status_string: FnStatusString,
    backend_device_count: FnBackendDeviceCount,
    backend_device_init: FnBackendDeviceInit,
    get_backend_device: FnGetBackendDevice,
    model_load_params_init: FnModelLoadParamsInit,
    session_params_init: FnSessionParamsInit,
    run_params_init: FnRunParamsInit,
    capabilities_init: FnCapabilitiesInit,
    stream_params_init: FnStreamParamsInit,
    stream_update_init: FnStreamUpdateInit,
    stream_text_init: FnStreamTextInit,
    model_load_file: FnModelLoadFile,
    model_free: FnModelFree,
    model_backend: FnModelBackend,
    model_get_device: FnModelGetDevice,
    model_get_capabilities: FnModelGetCapabilities,
    session_init: FnSessionInit,
    session_free: FnSessionFree,
    run: FnRun,
    full_text: FnFullText,
    stream_begin: FnStreamBegin,
    stream_feed: FnStreamFeed,
    stream_finalize: FnStreamFinalize,
    stream_reset: FnStreamReset,
    stream_get_text: FnStreamGetText,
}

unsafe impl Send for TranscribeRuntime {}
unsafe impl Sync for TranscribeRuntime {}

static RUNTIME: OnceLock<Result<Arc<TranscribeRuntime>, String>> = OnceLock::new();

impl TranscribeRuntime {
    pub fn runtime_dll_present() -> Result<(), String> {
        find_libs_dir().map(|_| ())
    }

    pub fn get_or_init() -> Result<Arc<Self>, String> {
        RUNTIME.get_or_init(Self::load).clone()
    }

    pub fn libs_dir(&self) -> &Path {
        &self.libs_dir
    }

    pub fn devices(&self) -> Vec<BackendDeviceInfo> {
        let count = unsafe { (self.backend_device_count)() };
        let mut out = Vec::new();
        for index in 0..count.max(0) {
            let mut raw: transcribe_backend_device = unsafe { std::mem::zeroed() };
            unsafe { (self.backend_device_init)(&mut raw) };
            let status = unsafe { (self.get_backend_device)(index, &mut raw) };
            if status == TRANSCRIBE_OK {
                out.push(BackendDeviceInfo {
                    name: unsafe { read_c_str(raw.name) },
                    description: unsafe { read_c_str(raw.description) },
                    kind: unsafe { read_c_str(raw.kind) },
                    device_type: raw.device_type,
                });
            }
        }
        out
    }

    pub fn format_status(&self, code: u32) -> String {
        let ptr = unsafe { (self.status_string)(code as c_int) };
        let msg = unsafe { read_c_str(ptr) };
        if msg.is_empty() {
            format!("código {code}")
        } else {
            msg
        }
    }

    fn load() -> Result<Arc<Self>, String> {
        let libs_dir = find_libs_dir()?;
        let dll_path = libs_dir.join("transcribe.dll");

        #[cfg(windows)]
        set_windows_dll_directory(&libs_dir)?;

        let lib = unsafe { Library::new(&dll_path) }.map_err(|e| {
            format!(
                "No se pudo cargar el motor nativo de voz ({}): {e}",
                dll_path.display()
            )
        })?;

        unsafe {
            let abi_size: FnAbiStructSize = *lib
                .get::<FnAbiStructSize>(b"transcribe_abi_struct_size\0")
                .map_err(|e| format!("Falta símbolo transcribe_abi_struct_size: {e}"))?;

            for (which, expected, label) in [
                (
                    TRANSCRIBE_ABI_MODEL_LOAD_PARAMS,
                    std::mem::size_of::<transcribe_model_load_params>(),
                    "model_load_params",
                ),
                (
                    TRANSCRIBE_ABI_SESSION_PARAMS,
                    std::mem::size_of::<transcribe_session_params>(),
                    "session_params",
                ),
                (
                    TRANSCRIBE_ABI_RUN_PARAMS,
                    std::mem::size_of::<transcribe_run_params>(),
                    "run_params",
                ),
                (
                    TRANSCRIBE_ABI_STREAM_PARAMS,
                    std::mem::size_of::<transcribe_stream_params>(),
                    "stream_params",
                ),
                (
                    TRANSCRIBE_ABI_CAPABILITIES,
                    std::mem::size_of::<transcribe_capabilities>(),
                    "capabilities",
                ),
                (
                    TRANSCRIBE_ABI_STREAM_UPDATE,
                    std::mem::size_of::<transcribe_stream_update>(),
                    "stream_update",
                ),
                (
                    TRANSCRIBE_ABI_STREAM_TEXT,
                    std::mem::size_of::<transcribe_stream_text>(),
                    "stream_text",
                ),
                (
                    TRANSCRIBE_ABI_BACKEND_DEVICE,
                    std::mem::size_of::<transcribe_backend_device>(),
                    "backend_device",
                ),
            ] {
                let got = abi_size(which);
                if got != expected {
                    return Err(format!(
                        "ABI incompatible en transcribe.dll ({ABI_HEADER_HASH}) para {label}: esperado {expected}, obtenido {got}"
                    ));
                }
            }

            let status_string: FnStatusString = load_sym(&lib, b"transcribe_status_string\0")?;
            let init_backends: FnInitBackends = load_sym(&lib, b"transcribe_init_backends\0")?;

            let c_dir = CString::new(libs_dir.to_string_lossy().as_bytes())
                .map_err(|_| "Ruta de librerías nativas inválida".to_string())?;
            let status = init_backends(c_dir.as_ptr());
            if status != TRANSCRIBE_OK {
                let reason = read_c_str(status_string(status as c_int));
                return Err(format!(
                    "No se pudieron inicializar los backends de transcripción ({status}): {reason}"
                ));
            }

            let runtime = Self {
                status_string,
                backend_device_count: load_sym(&lib, b"transcribe_backend_device_count\0")?,
                backend_device_init: load_sym(&lib, b"transcribe_backend_device_init\0")?,
                get_backend_device: load_sym(&lib, b"transcribe_get_backend_device\0")?,
                model_load_params_init: load_sym(&lib, b"transcribe_model_load_params_init\0")?,
                session_params_init: load_sym(&lib, b"transcribe_session_params_init\0")?,
                run_params_init: load_sym(&lib, b"transcribe_run_params_init\0")?,
                capabilities_init: load_sym(&lib, b"transcribe_capabilities_init\0")?,
                stream_params_init: load_sym(&lib, b"transcribe_stream_params_init\0")?,
                stream_update_init: load_sym(&lib, b"transcribe_stream_update_init\0")?,
                stream_text_init: load_sym(&lib, b"transcribe_stream_text_init\0")?,
                model_load_file: load_sym(&lib, b"transcribe_model_load_file\0")?,
                model_free: load_sym(&lib, b"transcribe_model_free\0")?,
                model_backend: load_sym(&lib, b"transcribe_model_backend\0")?,
                model_get_device: load_sym(&lib, b"transcribe_model_get_device\0")?,
                model_get_capabilities: load_sym(&lib, b"transcribe_model_get_capabilities\0")?,
                session_init: load_sym(&lib, b"transcribe_session_init\0")?,
                session_free: load_sym(&lib, b"transcribe_session_free\0")?,
                run: load_sym(&lib, b"transcribe_run\0")?,
                full_text: load_sym(&lib, b"transcribe_full_text\0")?,
                stream_begin: load_sym(&lib, b"transcribe_stream_begin\0")?,
                stream_feed: load_sym(&lib, b"transcribe_stream_feed\0")?,
                stream_finalize: load_sym(&lib, b"transcribe_stream_finalize\0")?,
                stream_reset: load_sym(&lib, b"transcribe_stream_reset\0")?,
                stream_get_text: load_sym(&lib, b"transcribe_stream_get_text\0")?,
                libs_dir,
                _lib: lib,
            };

            Ok(Arc::new(runtime))
        }
    }
}

unsafe fn load_sym<T: Copy>(lib: &Library, name: &[u8]) -> Result<T, String> {
    let sym = lib.get::<T>(name).map_err(|e| {
        let s = String::from_utf8_lossy(name);
        format!("Falta símbolo {s} en transcribe.dll: {e}")
    })?;
    Ok(*sym)
}

unsafe fn read_c_str(ptr: *const c_char) -> String {
    if ptr.is_null() {
        return String::new();
    }
    CStr::from_ptr(ptr).to_string_lossy().into_owned()
}

fn find_libs_dir() -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    if let Some(env_dir) = std::env::var_os("WEEKORA_TRANSCRIBE_LIBS_DIR") {
        if !env_dir.is_empty() {
            candidates.push(PathBuf::from(env_dir));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.to_path_buf());
            candidates.push(dir.join("transcribe-libs"));
            if let Some(parent) = dir.parent() {
                candidates.push(parent.to_path_buf());
            }
        }
    }
    #[cfg(debug_assertions)]
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("transcribe-libs"));

    for dir in &candidates {
        if dir.join("transcribe.dll").is_file() {
            return Ok(dir.clone());
        }
    }
    Err("No se encontraron las librerías nativas de transcripción (transcribe.dll).".to_string())
}

#[cfg(windows)]
fn set_windows_dll_directory(dir: &Path) -> Result<(), String> {
    use windows_sys::Win32::System::LibraryLoader::SetDllDirectoryW;

    let mut wide: Vec<u16> = dir.as_os_str().to_string_lossy().encode_utf16().collect();
    wide.push(0);
    let ok = unsafe { SetDllDirectoryW(wide.as_ptr()) };
    if ok == 0 {
        return Err(format!(
            "No se pudo configurar el directorio de DLLs ({})",
            dir.display()
        ));
    }
    Ok(())
}

pub struct LoadedSession {
    runtime: Arc<TranscribeRuntime>,
    model: *mut transcribe_model,
    session: *mut transcribe_session,
    pub backend_label: String,
    pub supports_streaming: bool,
    pub native_sample_rate: i32,
}

unsafe impl Send for LoadedSession {}

impl Drop for LoadedSession {
    fn drop(&mut self) {
        if !self.session.is_null() {
            unsafe { (self.runtime.session_free)(self.session) };
            self.session = std::ptr::null_mut();
        }
        if !self.model.is_null() {
            unsafe { (self.runtime.model_free)(self.model) };
            self.model = std::ptr::null_mut();
        }
    }
}

impl LoadedSession {
    pub fn open(model_path: &Path) -> Result<Self, String> {
        let runtime = TranscribeRuntime::get_or_init()?;
        let c_path = CString::new(model_path.to_string_lossy().as_bytes())
            .map_err(|_| "Ruta del modelo inválida".to_string())?;

        let mut model: *mut transcribe_model = std::ptr::null_mut();
        let mut load_params: transcribe_model_load_params = unsafe { std::mem::zeroed() };
        unsafe { (runtime.model_load_params_init)(&mut load_params) };
        load_params.backend = TRANSCRIBE_BACKEND_AUTO;
        load_params.gpu_device = 0;

        let mut status =
            unsafe { (runtime.model_load_file)(c_path.as_ptr(), &load_params, &mut model) };
        if status == TRANSCRIBE_ERR_BACKEND || status == TRANSCRIBE_ERR_OOM {
            load_params.backend = TRANSCRIBE_BACKEND_CPU;
            status =
                unsafe { (runtime.model_load_file)(c_path.as_ptr(), &load_params, &mut model) };
        }
        if status != TRANSCRIBE_OK || model.is_null() {
            return Err(format!(
                "No se pudo cargar Parakeet TDT 0.6B v3 ({}): {}",
                status,
                runtime.format_status(status)
            ));
        }

        let mut session_params: transcribe_session_params = unsafe { std::mem::zeroed() };
        unsafe { (runtime.session_params_init)(&mut session_params) };
        session_params.n_threads = 0;
        session_params.kv_type = TRANSCRIBE_KV_TYPE_AUTO;
        session_params.n_ctx = 0;

        let mut session: *mut transcribe_session = std::ptr::null_mut();
        let s_status = unsafe { (runtime.session_init)(model, &session_params, &mut session) };
        if s_status != TRANSCRIBE_OK || session.is_null() {
            unsafe { (runtime.model_free)(model) };
            return Err(format!(
                "No se pudo abrir la sesión de transcripción ({}): {}",
                s_status,
                runtime.format_status(s_status)
            ));
        }

        let backend = unsafe { read_c_str((runtime.model_backend)(model)) };
        let mut dev: transcribe_backend_device = unsafe { std::mem::zeroed() };
        unsafe { (runtime.backend_device_init)(&mut dev) };
        let dev_status = unsafe { (runtime.model_get_device)(model, &mut dev) };
        let backend_label = if dev_status == TRANSCRIBE_OK {
            let desc = unsafe { read_c_str(dev.description) };
            let kind = unsafe { read_c_str(dev.kind) };
            if dev.device_type == TRANSCRIBE_DEVICE_TYPE_GPU
                || dev.device_type == TRANSCRIBE_DEVICE_TYPE_IGPU
            {
                if desc.is_empty() {
                    format!("{kind} GPU")
                } else {
                    format!("{desc} ({kind})")
                }
            } else if !desc.is_empty() {
                desc
            } else {
                backend
            }
        } else {
            backend
        };

        let mut caps: transcribe_capabilities = unsafe { std::mem::zeroed() };
        unsafe { (runtime.capabilities_init)(&mut caps) };
        let _ = unsafe { (runtime.model_get_capabilities)(model, &mut caps) };

        Ok(Self {
            runtime,
            model,
            session,
            backend_label,
            supports_streaming: caps.supports_streaming,
            native_sample_rate: if caps.native_sample_rate > 0 {
                caps.native_sample_rate
            } else {
                16_000
            },
        })
    }

    pub fn transcribe_pcm(&mut self, pcm_16k: &[f32]) -> Result<String, String> {
        if pcm_16k.is_empty() {
            return Ok(String::new());
        }
        let n_samples = i32::try_from(pcm_16k.len())
            .map_err(|_| "El audio grabado superó el tamaño máximo admitido.".to_string())?;

        let mut run_params: transcribe_run_params = unsafe { std::mem::zeroed() };
        unsafe { (self.runtime.run_params_init)(&mut run_params) };
        run_params.task = TRANSCRIBE_TASK_TRANSCRIBE;
        run_params.timestamps = TRANSCRIBE_TIMESTAMPS_AUTO;
        run_params.pnc = TRANSCRIBE_PNC_MODE_DEFAULT;
        run_params.itn = TRANSCRIBE_ITN_MODE_DEFAULT;
        run_params.language = std::ptr::null();
        run_params.target_language = std::ptr::null();
        run_params.keep_special_tags = false;

        let status =
            unsafe { (self.runtime.run)(self.session, pcm_16k.as_ptr(), n_samples, &run_params) };
        if status != TRANSCRIBE_OK {
            return Err(format!(
                "Error al transcribir ({}): {}",
                status,
                self.runtime.format_status(status)
            ));
        }
        let text = unsafe { read_c_str((self.runtime.full_text)(self.session)) };
        Ok(text.trim().to_string())
    }

    pub fn stream_begin(&mut self) -> Result<(), String> {
        let mut run_params: transcribe_run_params = unsafe { std::mem::zeroed() };
        unsafe { (self.runtime.run_params_init)(&mut run_params) };
        run_params.task = TRANSCRIBE_TASK_TRANSCRIBE;
        run_params.timestamps = TRANSCRIBE_TIMESTAMPS_AUTO;
        run_params.pnc = TRANSCRIBE_PNC_MODE_DEFAULT;
        run_params.itn = TRANSCRIBE_ITN_MODE_DEFAULT;
        run_params.language = std::ptr::null();
        run_params.target_language = std::ptr::null();

        let mut stream_params: transcribe_stream_params = unsafe { std::mem::zeroed() };
        unsafe { (self.runtime.stream_params_init)(&mut stream_params) };
        stream_params.commit_policy = TRANSCRIBE_STREAM_COMMIT_AUTO;

        let status =
            unsafe { (self.runtime.stream_begin)(self.session, &run_params, &stream_params) };
        if status != TRANSCRIBE_OK {
            return Err(format!(
                "No se pudo iniciar stream nativo ({}): {}",
                status,
                self.runtime.format_status(status)
            ));
        }
        Ok(())
    }

    pub fn stream_feed(&mut self, pcm_16k: &[f32]) -> Result<(bool, bool), String> {
        let n_samples = i32::try_from(pcm_16k.len()).unwrap_or(i32::MAX);
        let mut update: transcribe_stream_update = unsafe { std::mem::zeroed() };
        unsafe { (self.runtime.stream_update_init)(&mut update) };
        let status = unsafe {
            (self.runtime.stream_feed)(self.session, pcm_16k.as_ptr(), n_samples, &mut update)
        };
        if status != TRANSCRIBE_OK {
            return Err(self.runtime.format_status(status));
        }
        Ok((update.committed_changed, update.tentative_changed))
    }

    pub fn stream_finalize(&mut self) -> Result<String, String> {
        let mut update: transcribe_stream_update = unsafe { std::mem::zeroed() };
        unsafe { (self.runtime.stream_update_init)(&mut update) };
        let status = unsafe { (self.runtime.stream_finalize)(self.session, &mut update) };
        if status != TRANSCRIBE_OK {
            return Err(self.runtime.format_status(status));
        }
        let (_, _, full) = self.stream_text();
        Ok(full)
    }

    pub fn stream_reset(&mut self) {
        unsafe { (self.runtime.stream_reset)(self.session) };
    }

    pub fn stream_text(&self) -> (String, String, String) {
        let mut raw: transcribe_stream_text = unsafe { std::mem::zeroed() };
        unsafe { (self.runtime.stream_text_init)(&mut raw) };
        let _ = unsafe { (self.runtime.stream_get_text)(self.session, &mut raw) };
        let committed = unsafe { read_c_str(raw.committed_text) };
        let tentative = unsafe { read_c_str(raw.tentative_text) };
        let full = unsafe { read_c_str(raw.full_text) };
        (committed, tentative, full)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_transcribe_runtime_and_finds_backends() {
        let rt = TranscribeRuntime::get_or_init().expect("transcribe.dll debería cargar");
        let devices = rt.devices();
        assert!(
            !devices.is_empty(),
            "debería registrar al menos un backend de cómputo"
        );
    }

    #[test]
    fn smoke_loads_parakeet_if_installed() {
        let Some(local) = std::env::var_os("LOCALAPPDATA") else {
            return;
        };
        let path = PathBuf::from(local)
            .join("ar.deltanube.personalworkspace")
            .join("models")
            .join("parakeet-tdt-0.6b-v3-Q8_0.gguf");
        if !path.is_file() {
            return;
        }
        let mut session = LoadedSession::open(&path).expect("Parakeet TDT 0.6B v3 debería abrir");
        let silence = vec![0.0f32; 16_000];
        let text = session
            .transcribe_pcm(&silence)
            .expect("transcribe_pcm debería ejecutarse sin error");
        assert!(
            session.backend_label.contains("Vulkan") || !session.backend_label.is_empty(),
            "backend esperado, obtenido {:?}",
            session.backend_label
        );
        assert!(text.len() < 120);
    }
}
