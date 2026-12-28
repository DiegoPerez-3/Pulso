//! Per-Pulso-account Google connections. Only the desktop UI can change grants.
mod actions;
mod delivery;
mod mcp;
mod oauth;
pub use actions::{is_write, label, links};
#[cfg(test)]
mod tests;

use crate::pulso_cloud::{open_browser, protect};
use reqwest::{Client, Url};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use zeroize::Zeroizing;
pub type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
fn field<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v[key]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("Falta {key}."))
}
fn locked<T: Serialize>(v: &T) -> Result<Vec<u8>> {
    protect(&Zeroizing::new(serde_json::to_vec(v).map_err(err)?), true).map_err(err)
}
fn unlocked<T: DeserializeOwned>(v: &[u8]) -> Result<T> {
    serde_json::from_slice(&Zeroizing::new(protect(v, false).map_err(err)?)).map_err(err)
}

const SERVICES: [&str; 3] = ["gmail", "calendar", "drive"];
const DESKTOP_CLIENT: &str = include_str!(concat!(env!("OUT_DIR"), "/google-client.json"));
const FOLDER: &str = "application/vnd.google-apps.folder";
#[derive(Serialize)]
pub struct GooglePermission {
    pub service: String,
    pub tool: String,
    pub email: String,
    pub message: String,
}
type PermissionFuture = std::pin::Pin<Box<dyn std::future::Future<Output = Result<bool>> + Send>>;
type PermissionHandler = Arc<dyn Fn(GooglePermission) -> PermissionFuture + Send + Sync>;
#[derive(Clone)]
pub struct Google {
    path: PathBuf,
    http: Client,
    cancel: Option<Arc<AtomicBool>>,
    approval: Option<PermissionHandler>,
    #[cfg(test)]
    endpoint: Option<String>,
}
#[derive(Clone, Default, Serialize, Deserialize)]
struct Selection {
    #[serde(default)]
    ids: Vec<String>,
    #[serde(default)]
    names: std::collections::BTreeMap<String, String>,
}
#[derive(Clone, Serialize, Deserialize)]
struct ClientConfig {
    id: String,
    secret: String,
}
impl ClientConfig {
    fn bundled() -> Result<Self> {
        serde_json::from_str(DESKTOP_CLIENT).map_err(|_| {
            "La conexión con Google no está disponible en esta versión de Pulso.".into()
        })
    }
}
#[derive(Clone, Serialize, Deserialize)]
struct Tokens {
    #[serde(default)]
    client_id: Option<String>,
    access: String,
    refresh: String,
    expires: i64,
}
struct Grant {
    epoch: i64,
    email: String,
    enabled: bool,
    mode: String,
    selection: Selection,
}
impl Google {
    fn folder(root: &Path, owner: &str) -> std::path::PathBuf {
        root.join("google")
            .join(format!("{:x}", Sha256::digest(owner.as_bytes())))
    }
    pub fn open(root: &Path, owner: &str) -> Result<Self> {
        let folder = Self::folder(root, owner);
        std::fs::create_dir_all(&folder).map_err(err)?;
        let google = Self {
            path: folder.join("integrations.sqlite3"),
            cancel: None,
            approval: None,
            http: Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(30))
                .build()
                .map_err(err)?,
            #[cfg(test)]
            endpoint: None,
        };
        let db = google.db()?;
        db.execute_batch("PRAGMA journal_mode=WAL;
          CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY CHECK(id=1), data BLOB NOT NULL);
          CREATE TABLE IF NOT EXISTS grants(
              service TEXT PRIMARY KEY, epoch INTEGER NOT NULL DEFAULT 0,
              email TEXT NOT NULL DEFAULT '',enabled INTEGER NOT NULL DEFAULT 0,
              mode TEXT NOT NULL DEFAULT 'read',selection TEXT NOT NULL DEFAULT '{}',tokens BLOB);
          CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,email TEXT NOT NULL, started INTEGER NOT NULL, status TEXT NOT NULL,receipt TEXT);
          CREATE UNIQUE INDEX IF NOT EXISTS delivery_pending ON deliveries(fingerprint) WHERE status='uncertain';
          INSERT OR IGNORE INTO grants(service) VALUES('gmail'),('drive'),('calendar');").map_err(err)?;
        Ok(google)
    }
    fn db(&self) -> Result<Connection> {
        let db = Connection::open(&self.path).map_err(err)?;
        db.busy_timeout(Duration::from_secs(3)).map_err(err)?;
        Ok(db)
    }
    fn grant(&self, s: &str) -> Result<Grant> {
        if !SERVICES.contains(&s) {
            return Err("Integración desconocida.".into());
        }
        let (epoch, email, enabled, mode, selected): (i64, String, bool, String, String) = self
            .db()?
            .query_row(
                "SELECT epoch,email,enabled,mode,selection FROM grants WHERE service=?",
                [s],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .map_err(err)?;
        Ok(Grant {
            epoch,
            email,
            enabled,
            mode,
            selection: serde_json::from_str(&selected).map_err(err)?,
        })
    }
    fn active(&self, s: &str, expected: i64) -> Result<Grant> {
        self.check_cancel()?;
        let grant = self.grant(s)?;
        if !grant.enabled || grant.email.is_empty() || grant.epoch != expected {
            return Err("Los permisos cambiaron. Revisalos en Ajustes → Integraciones → Servicios de Google.".into());
        }
        Ok(grant)
    }
    pub fn with_approval<F, Fut>(mut self, request: F) -> Self
    where
        F: Fn(GooglePermission) -> Fut + Send + Sync + 'static,
        Fut: std::future::Future<Output = Result<bool>> + Send + 'static,
    {
        self.approval = Some(Arc::new(move |prompt| Box::pin(request(prompt))));
        self
    }
    pub fn for_turn(mut self, cancel: Arc<AtomicBool>) -> Self {
        self.cancel = Some(cancel);
        self
    }
    fn check_cancel(&self) -> Result<()> {
        if self
            .cancel
            .as_ref()
            .is_some_and(|v| v.load(Ordering::Acquire))
        {
            return Err("Se detuvo el pedido.".into());
        }
        Ok(())
    }
    fn refresh_client(&self, client_id: Option<&str>) -> Result<ClientConfig> {
        if let Some(id) = client_id {
            return ClientConfig::bundled().and_then(|cfg| {
                if cfg.id == id {
                    Ok(cfg)
                } else {
                    Err("Volvé a conectar la cuenta de Google desde Ajustes → Integraciones → Servicios de Google.".into())
                }
            });
        }
        // Tokens issued before the bundled client belong to the original client.
        let data: Vec<u8> = self
            .db()?
            .query_row("SELECT data FROM config WHERE id=1", [], |r| r.get(0))
            .map_err(|_| {
                "Volvé a conectar la cuenta de Google desde Ajustes → Integraciones → Servicios de Google.".to_string()
            })?;
        unlocked(&data)
    }
    pub fn summary(root: &Path, owner: &str) -> Result<Value> {
        let mut items = vec![];
        let path = Self::folder(root, owner).join("integrations.sqlite3");
        if path.try_exists().map_err(err)? {
            let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                .map_err(err)?;
            for id in SERVICES {
                let (connected,enabled,count):(bool,bool,usize)=db.query_row(
                    "SELECT email!='',enabled,coalesce(json_array_length(selection,'$.ids'),0) FROM grants WHERE service=?",
                    [id], |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))
                ).map_err(err)?;
                if connected {
                    items.push(json!({"id":id,"connected":true,"enabled":enabled,"count":count}));
                }
            }
        }
        Ok(json!({"available":!DESKTOP_CLIENT.is_empty(),"items":items}))
    }
    pub fn snapshot(&self) -> Result<Value> {
        let mut items = vec![];
        for s in SERVICES {
            let g = self.grant(s)?;
            items.push(json!({
                "id":s,"epoch":g.epoch,"connected":!g.email.is_empty(),"email":g.email,"enabled":g.enabled,
                "mode":g.mode,"selected":g.selection.ids,"selectedNames":g.selection.names
            }));
        }
        Ok(json!({"items":items,"available":!DESKTOP_CLIENT.is_empty()}))
    }
    pub async fn settings(&self, action: &str, args: &Value) -> Result<Value> {
        if action == "integrations" {
            return self.snapshot();
        }
        if action == "integrationOpen" {
            let url = field(args, "url")?;
            if !safe_link(url) {
                return Err("Enlace de Google inválido.".into());
            }
            open_browser(url).map_err(err)?;
            return Ok(Value::Null);
        }
        let service = field(args, "service")?;
        let grant = self.grant(service)?;
        let changed = "El permiso cambió en otra ventana. Volvé a revisar el servicio.";
        if args["epoch"]
            .as_i64()
            .is_some_and(|expected| expected != grant.epoch)
        {
            return Err(changed.into());
        }
        match action {
            "integrationConnect" => {
                self.connect(
                    service,
                    args["mode"].as_str().unwrap_or("read"),
                    grant.epoch,
                )
                .await?
            }
            "integrationDisconnect" => {
                if self.db()?.execute(
                    "UPDATE grants SET epoch=epoch+1,enabled=0,email='',tokens=NULL,mode='read',selection='{}' WHERE service=? AND epoch=?",
                    params![service, grant.epoch],
                ).map_err(err)? != 1 {
                    return Err(changed.into());
                }
            }
            "integrationToggle" => {
                if grant.email.is_empty() {
                    return Err("Primero conectá la cuenta de Google.".into());
                }
                let enabled = args["enabled"]
                    .as_bool()
                    .ok_or("Falta indicar el permiso.")?;
                if self.db()?.execute(
                    "UPDATE grants SET epoch=epoch+1,enabled=? WHERE service=? AND epoch=?",
                    params![enabled, service, grant.epoch],
                ).map_err(err)? != 1 {
                    return Err(changed.into());
                }
            }
            "integrationMode" if service == "gmail" && args["mode"] == "read" => {
                if self.db()?.execute(
                    "UPDATE grants SET epoch=epoch+1,mode='read' WHERE service=? AND epoch=?",
                    params![service, grant.epoch],
                ).map_err(err)? != 1 {
                    return Err(changed.into());
                }
            }
            "integrationChoices" => return match self.choices(service, &grant, args).await {
                Err(e) if e == oauth::REAUTHORIZE => Ok(json!({"cause":"authorizationRequired"})),
                other => other,
            },
            "integrationSelection" if service != "gmail" => {
                self.active(service, grant.epoch)?;
                let ids: Vec<String> =
                    serde_json::from_value(args["selected"].clone()).map_err(err)?;
                if ids.len() > 64
                    || ids
                        .iter()
                        .any(|v| v.is_empty() || v.len() > 512 || v.chars().any(char::is_control))
                {
                    return Err("Selección inválida o demasiado extensa.".into());
                }
                let names = ids
                    .iter()
                    .filter_map(|k| {
                        args["selectedNames"][k]
                            .as_str()
                            .map(|v| (k.clone(), v.chars().take(180).collect()))
                    })
                    .collect();
                let sel = serde_json::to_string(&Selection { ids, names }).map_err(err)?;
                if self
                    .db()?
                    .execute(
                        "UPDATE grants SET epoch=epoch+1,selection=? WHERE service=? AND epoch=?",
                        params![sel, service, grant.epoch],
                    )
                    .map_err(err)?
                    != 1
                {
                    return Err("Volvé a elegir los recursos en la cuenta activa.".into());
                }
            }
            _ => return Err("Opción de integración desconocida.".into()),
        }
        Ok(Value::Null)
    }
}
fn safe_link(url: &str) -> bool {
    Url::parse(url).is_ok_and(|u| {
        u.scheme() == "https"
            && u.username().is_empty()
            && u.password().is_none()
            && u.port().is_none()
            && (matches!(
                u.host_str(),
                Some(
                    "mail.google.com"
                        | "calendar.google.com"
                        | "drive.google.com"
                        | "docs.google.com"
                        | "sheets.google.com"
                        | "slides.google.com"
                )
            ) || (u.host_str() == Some("www.google.com") && u.path() == "/calendar/event"))
    })
}
