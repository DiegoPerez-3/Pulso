//! Public-client sign-in and stateless Responses transport.
//! Store credentials in Pulso's DPAPI vault, separate from other local clients.
mod auth;
mod stream;
#[cfg(test)]
mod tests;
mod vault;

pub(crate) use auth::open_browser;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, OnceLock, Weak,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
pub use stream::{FunctionCall, ResponseRequest, ResponseResult, StreamEvent};
pub(crate) use vault::protect;
pub use vault::{AccountSummary, CloudStatus};

const ISSUER: &str = "https://auth.openai.com";
const RESOURCE: &str = "https://api.openai.com/v1";
const SCOPES: &str =
    "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const PLAN_SCOPE: &str = "chatgpt.tokens.use.direct";
const MAX_BODY: usize = 2 * 1024 * 1024;
type Result<T> = std::result::Result<T, CloudError>;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudError {
    pub code: String,
    pub message: String,
    pub http_status: Option<u16>,
    pub request_id: Option<String>,
    pub detail: Option<Value>,
}
impl CloudError {
    fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            http_status: None,
            request_id: None,
            detail: None,
        }
    }
    fn cancelled() -> Self {
        Self::new("cancelled", "La solicitud se canceló.")
    }
    fn network(_: impl std::fmt::Display) -> Self {
        Self::new(
            "network_error",
            "No se pudo conectar con OpenAI. Volvé a intentar.",
        )
    }
    fn storage(_: impl std::fmt::Display) -> Self {
        Self::new(
            "credential_storage",
            "No se pudieron guardar o abrir las credenciales protegidas de Pulso.",
        )
    }
}
impl std::fmt::Display for CloudError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)?;
        if let Some(status) = self.http_status {
            write!(f, " [HTTP {status}")?;
            if let Some(code) = diagnostic_atom(&self.code) {
                write!(f, "; código: {code}")?;
            }
            if let Some(detail) = &self.detail {
                if let Some(param) = detail["param"].as_str().and_then(diagnostic_atom) {
                    write!(f, "; parámetro: {param}")?;
                }
                let transport = &detail["transport"];
                if let Some(media) = transport["mediaType"].as_str() {
                    write!(f, "; formato: {media}")?;
                }
                if let Some(kind) = transport["bodyKind"].as_str() {
                    write!(f, "; cuerpo: {kind}")?;
                }
                if let Some(keys) = transport["keys"].as_array() {
                    let labels: Vec<_> = keys.iter().filter_map(Value::as_str).collect();
                    if !labels.is_empty() {
                        write!(f, "; campos: {}", labels.join(","))?;
                    }
                }
            }
            if let Some(id) = self.request_id.as_deref().and_then(diagnostic_atom) {
                write!(f, "; solicitud: {id}")?;
            }
            write!(f, "]")?;
        }
        Ok(())
    }
}
impl std::error::Error for CloudError {}

#[derive(Clone)]
struct Endpoints {
    issuer: String,
    discovery: String,
    api: String,
}
impl Default for Endpoints {
    fn default() -> Self {
        Self {
            issuer: ISSUER.into(),
            discovery: format!("{ISSUER}/.well-known/openid-configuration"),
            api: RESOURCE.into(),
        }
    }
}
impl Endpoints {
    fn for_directory(_directory: &std::path::Path) -> Result<Self> {
        // Release builds do not contain endpoint overrides.
        #[cfg(debug_assertions)]
        if let Some(value) = std::env::var_os("PULSO_QA_ENDPOINT") {
            let base = value
                .to_str()
                .ok_or_else(|| CloudError::new("qa_endpoint", "Endpoint QA inválido."))?;
            let url = reqwest::Url::parse(base)
                .map_err(|_| CloudError::new("qa_endpoint", "Endpoint QA inválido."))?;
            if url.scheme() != "http"
                || url.host_str() != Some("127.0.0.1")
                || url.port().is_none()
                || url.path() != "/"
                || url.query().is_some()
                || url.fragment().is_some()
                || !url.username().is_empty()
                || url.password().is_some()
            {
                return Err(CloudError::new(
                    "qa_endpoint",
                    "El ensayo requiere HTTP de loopback con puerto explícito.",
                ));
            }
            let profile = std::env::var_os("PULSO_DEMO_DATA_DIR")
                .map(PathBuf::from)
                .ok_or_else(|| {
                    CloudError::new(
                        "qa_profile",
                        "El ensayo requiere un perfil de prueba explícito.",
                    )
                })?
                .canonicalize()
                .map_err(CloudError::storage)?;
            if !_directory.starts_with(profile) {
                return Err(CloudError::new(
                    "qa_profile",
                    "El almacén no pertenece al perfil de prueba.",
                ));
            }
            let base = url.as_str().trim_end_matches('/');
            return Ok(Self {
                issuer: base.into(),
                discovery: format!("{base}/discovery"),
                api: format!("{base}/v1"),
            });
        }
        Ok(Self::default())
    }
}

#[derive(Clone)]
pub struct CloudClient {
    directory: PathBuf,
    http: Client,
    endpoints: Endpoints,
    epoch: Arc<AtomicU64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudModel {
    pub id: String,
    pub display_name: String,
    pub supports_images: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignOutResult {
    pub status: CloudStatus,
    pub remote_revocation_confirmed: bool,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

impl CloudClient {
    pub fn new(directory: PathBuf) -> Result<Self> {
        std::fs::create_dir_all(&directory).map_err(CloudError::storage)?;
        let directory = directory.canonicalize().map_err(CloudError::storage)?;
        let endpoints = Endpoints::for_directory(&directory)?;
        static EPOCHS: OnceLock<Mutex<HashMap<PathBuf, Weak<AtomicU64>>>> = OnceLock::new();
        let mut epochs = EPOCHS
            .get_or_init(Default::default)
            .lock()
            .map_err(CloudError::storage)?;
        epochs.retain(|_, epoch| epoch.strong_count() > 0);
        let epoch = epochs
            .get(&directory)
            .and_then(Weak::upgrade)
            .unwrap_or_else(|| Arc::new(AtomicU64::new(0)));
        epochs.insert(directory.clone(), Arc::downgrade(&epoch));
        let http = Client::builder()
            .use_native_tls()
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(120))
            .redirect(reqwest::redirect::Policy::none())
            .user_agent(concat!("Pulso/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(CloudError::network)?;
        Ok(Self {
            directory,
            http,
            endpoints,
            epoch,
        })
    }

    pub fn status(&self) -> Result<CloudStatus> {
        // Atomic replacement makes a read-only status snapshot safe while
        // another request holds the refresh lock across its network exchange.
        Ok(vault::load(&self.directory)?.status())
    }

    pub async fn select_account(&self, id: &str, cancel: Arc<AtomicBool>) -> Result<CloudStatus> {
        self.sign_in(Some(id), false, cancel).await
    }

    pub async fn models(&self) -> Result<Vec<CloudModel>> {
        let cancel = Arc::new(AtomicBool::new(false));
        let generation = self.epoch.load(Ordering::SeqCst);
        let bearer = self.bearer(&cancel, generation).await?;
        let response = self
            .controlled(
                &cancel,
                generation,
                self.http
                    .get(format!("{}/models", self.endpoints.api))
                    .timeout(Duration::from_secs(30))
                    .bearer_auth(&bearer.0)
                    .send(),
            )
            .await?
            .map_err(CloudError::network)?;
        let value = read_json(response).await?;
        let models = value["models"].as_array().ok_or_else(|| {
            CloudError::new(
                "model_catalog",
                "OpenAI devolvió un catálogo de modelos incompatible.",
            )
        })?;
        Ok(models
            .iter()
            .filter(|model| model["visibility"] == "list")
            .filter_map(|model| {
                Some(CloudModel {
                    id: model["slug"].as_str()?.into(),
                    display_name: model["display_name"].as_str()?.into(),
                    supports_images: model["input_modalities"]
                        .as_array()
                        .is_some_and(|modes| modes.iter().any(|mode| mode == "image")),
                })
            })
            .collect())
    }

    async fn controlled<T>(
        &self,
        cancel: &AtomicBool,
        generation: u64,
        work: impl std::future::Future<Output = T>,
    ) -> Result<T> {
        tokio::pin!(work);
        loop {
            if cancel.load(Ordering::SeqCst) || self.epoch.load(Ordering::SeqCst) != generation {
                return Err(CloudError::cancelled());
            }
            tokio::select! {
                result=&mut work=>return Ok(result),
                _=tokio::time::sleep(Duration::from_millis(75))=>{},
            }
        }
    }
}

async fn read_bytes(
    mut response: reqwest::Response,
    limit: usize,
) -> Result<(u16, Option<String>, Vec<u8>)> {
    let status = response.status().as_u16();
    let request_id = response
        .headers()
        .get("x-request-id")
        .and_then(|s| s.to_str().ok())
        .map(str::to_owned);
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(CloudError::network)? {
        if bytes.len() + chunk.len() > limit {
            return Err(CloudError::new(
                "response_too_large",
                "La respuesta de OpenAI excede el tamaño admitido.",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok((status, request_id, bytes))
}

async fn read_json(response: reqwest::Response) -> Result<Value> {
    let (status, request_id, bytes) = read_bytes(response, MAX_BODY).await?;
    let value = serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null);
    if !(200..300).contains(&status) {
        return Err(remote_error(status, request_id, &value));
    }
    if value.is_null() {
        return Err(CloudError::new(
            "invalid_response",
            "OpenAI devolvió una respuesta incompleta.",
        ));
    }
    Ok(value)
}

fn remote_error(status: u16, request_id: Option<String>, value: &Value) -> CloudError {
    let error = &value["error"];
    let code = error["code"]
        .as_str()
        .or_else(|| error.as_str())
        .and_then(diagnostic_atom)
        .unwrap_or_else(|| {
            match status {
                401 => "unauthorized",
                403 => "permission_denied",
                429 => "usage_limit",
                _ => "remote_error",
            }
            .into()
        });
    let message = match code.as_str() {
        "subscription_sharing_usage_limit_exceeded" | "usage_limit" => {
            "Llegaste a un límite de uso. Revisá el uso de esta app en la configuración de ChatGPT."
        }
        "subscription_sharing_user_not_eligible" => {
            "La cuenta o el espacio elegidos no tienen habilitado el uso del plan en esta app."
        }
        "invalid_grant"
        | "invalid_refresh_token"
        | "token_expired"
        | "refresh_token_expired"
        | "refresh_token_invalidated"
        | "refresh_token_reused" => {
            "La sesión venció o fue revocada. Volvé a continuar con ChatGPT."
        }
        "unauthorized" | "subscription_sharing_invalid_user" => {
            "ChatGPT no aceptó esta sesión. Revisá la cuenta y sus permisos."
        }
        "permission_denied" => "OpenAI no autorizó esta solicitud para la cuenta elegida.",
        "subscription_sharing_unsupported_capability" => {
            "La solicitud usa una función que el plan no admite."
        }
        _ => "OpenAI no pudo completar la solicitud.",
    };
    // Preserve diagnostics without returning token endpoint payloads or echoing credentials.
    let field = |key: &str| error[key].as_str().and_then(diagnostic_atom);
    let detail = Some(
        serde_json::json!({"code":field("code"),"param":field("param"),"type":field("type"),"keys":diagnostic_keys(value)}),
    );
    CloudError {
        code,
        message: message.into(),
        http_status: Some(status),
        request_id: request_id.as_deref().and_then(diagnostic_atom),
        detail,
    }
}

// Diagnostic metadata is deliberately restricted: no response text, arguments,
// provider messages, arbitrary key names, token payloads or request headers.
fn diagnostic_atom(value: &str) -> Option<String> {
    (!value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_.-[]".contains(&b)))
    .then(|| value.to_owned())
}
fn diagnostic_keys(value: &Value) -> Vec<String> {
    let Some(object) = value.as_object() else {
        return Vec::new();
    };
    let allowed = [
        "id",
        "object",
        "type",
        "status",
        "output",
        "response",
        "error",
        "detail",
        "code",
        "param",
        "message",
        "usage",
        "delta",
        "sequence_number",
        "created_at",
        "model",
        "data",
    ];
    let mut keys: Vec<String> = object
        .keys()
        .filter(|key| allowed.contains(&key.as_str()))
        .cloned()
        .collect();
    if keys.len() < object.len() {
        keys.push("otros".into());
    }
    keys
}
