use super::*;
use fs2::FileExt;
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::Path,
};
use zeroize::Zeroize;

pub(super) struct Secret(pub String);
impl Drop for Secret {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Tokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub id_token: Option<String>,
    pub expires_at: u64,
    pub earliest_refresh_at: Option<u64>,
    pub scopes: Vec<String>,
}
impl Drop for Tokens {
    fn drop(&mut self) {
        self.access_token.zeroize();
        if let Some(token) = &mut self.refresh_token {
            token.zeroize();
        }
        if let Some(token) = &mut self.id_token {
            token.zeroize();
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Account {
    pub id: String,
    pub issuer: String,
    pub subject: String,
    pub email: Option<String>,
    pub name: Option<String>,
    pub tokens: Option<Tokens>,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Vault {
    #[serde(default)]
    pub host_id: String,
    pub active_account_id: Option<String>,
    pub accounts: Vec<Account>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountSummary {
    pub id: String,
    pub registration_label: String,
    pub workspace_label: Option<String>,
    pub email: Option<String>,
    pub name: Option<String>,
    pub scopes: Vec<String>,
    pub signed_in: bool,
    pub plan_enabled: bool,
    pub expires_at: Option<u64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudStatus {
    pub active_account_id: Option<String>,
    pub accounts: Vec<AccountSummary>,
}
impl Vault {
    pub fn status(&self) -> CloudStatus {
        CloudStatus {
            active_account_id: self.active_account_id.clone(),
            accounts: self
                .accounts
                .iter()
                .map(|a| {
                    let tokens = a.tokens.as_ref();
                    AccountSummary {
                        id: a.id.clone(),
                        registration_label: format!(
                            "Conexión {}",
                            a.id.chars()
                                .rev()
                                .take(8)
                                .collect::<String>()
                                .chars()
                                .rev()
                                .collect::<String>()
                        ),
                        workspace_label: None,
                        email: a.email.clone(),
                        name: a.name.clone(),
                        scopes: tokens.map(|t| t.scopes.clone()).unwrap_or_default(),
                        signed_in: tokens.is_some(),
                        plan_enabled: tokens
                            .is_some_and(|t| t.scopes.iter().any(|s| s == PLAN_SCOPE)),
                        expires_at: tokens.map(|t| t.expires_at),
                    }
                })
                .collect(),
        }
    }
}

pub(super) fn try_lock(path: &Path) -> Result<File> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path.join("siwc.lock"))
        .map_err(CloudError::storage)?;
    file.try_lock_exclusive().map_err(|e| {
        if e.kind() == std::io::ErrorKind::WouldBlock
            || e.raw_os_error() == fs2::lock_contended_error().raw_os_error()
        {
            CloudError::new(
                "credential_busy",
                "La cuenta está actualizándose. Volvé a intentar en un momento.",
            )
        } else {
            CloudError::storage(e)
        }
    })?;
    Ok(file)
}
pub(super) async fn lock(path: &Path) -> Result<File> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(90);
    loop {
        match try_lock(path) {
            Ok(file) => return Ok(file),
            Err(error)
                if error.code == "credential_busy" && tokio::time::Instant::now() < deadline =>
            {
                tokio::time::sleep(Duration::from_millis(75)).await
            }
            Err(error) => return Err(error),
        }
    }
}
pub(super) fn load(path: &Path) -> Result<Vault> {
    let file = path.join("siwc.dpapi");
    let bytes = match fs::read(file) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vault::default()),
        Err(error) => return Err(CloudError::storage(error)),
    };
    if bytes.len() > MAX_BODY {
        return Err(CloudError::storage("size"));
    }
    let mut plain = protect(&bytes, false)?;
    let result = serde_json::from_slice(&plain).map_err(CloudError::storage);
    plain.zeroize();
    result
}
pub(super) fn save(path: &Path, vault: &Vault) -> Result<()> {
    let mut plain = serde_json::to_vec(vault).map_err(CloudError::storage)?;
    let protected = protect(&plain, true);
    plain.zeroize();
    let bytes = protected?;
    let target = path.join("siwc.dpapi");
    let stage = path.join(format!("siwc.{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&stage)
            .map_err(CloudError::storage)?;
        file.write_all(&bytes).map_err(CloudError::storage)?;
        file.sync_all().map_err(CloudError::storage)?;
        drop(file);
        atomic_replace(&stage, &target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(stage);
    }
    result
}

#[cfg(windows)]
pub(crate) fn protect(bytes: &[u8], encrypt: bool) -> Result<Vec<u8>> {
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(bytes.len()).map_err(CloudError::storage)?,
        pbData: bytes.as_ptr() as *mut u8,
    };
    let mut output: CRYPT_INTEGER_BLOB = unsafe { std::mem::zeroed() };
    // Current-user DPAPI intentionally omits CRYPTPROTECT_LOCAL_MACHINE.
    let success = unsafe {
        if encrypt {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
    };
    if success == 0 {
        return Err(CloudError::storage(std::io::Error::last_os_error()));
    }
    let result =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        if !encrypt {
            std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize).zeroize();
        }
        LocalFree(output.pbData.cast());
    }
    Ok(result)
}
#[cfg(not(windows))]
pub(crate) fn protect(_: &[u8], _: bool) -> Result<Vec<u8>> {
    Err(CloudError::new(
        "unsupported_platform",
        "El almacenamiento protegido de Pulso está disponible en Windows.",
    ))
}
#[cfg(windows)]
fn atomic_replace(stage: &Path, target: &Path) -> Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };
    let stage: Vec<u16> = stage.as_os_str().encode_wide().chain(Some(0)).collect();
    let target: Vec<u16> = target.as_os_str().encode_wide().chain(Some(0)).collect();
    if unsafe {
        MoveFileExW(
            stage.as_ptr(),
            target.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    } == 0
    {
        return Err(CloudError::storage(std::io::Error::last_os_error()));
    }
    Ok(())
}
#[cfg(not(windows))]
fn atomic_replace(stage: &Path, target: &Path) -> Result<()> {
    fs::rename(stage, target).map_err(CloudError::storage)
}
