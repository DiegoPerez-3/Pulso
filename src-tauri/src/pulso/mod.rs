mod attachments;
mod destinations;
mod google_approval;
mod history;
mod journal;
mod references;
mod runner;
use crate::pulso_feedback::{self as feedback, NoticeKind, Phase};
use crate::pulso_tools::task_groups;
use journal::Journal;
use pulso::pulso_cloud::{CloudClient, CloudModel};
use pulso::pulso_files::FileConnector;
use pulso::voice::sound::{self, Cue};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn encoded(v: impl serde::Serialize) -> Result<Value> {
    serde_json::to_value(v).map_err(err)
}
fn required<'a>(args: &'a Value, key: &str) -> Result<&'a str> {
    args[key]
        .as_str()
        .filter(|v| !v.trim().is_empty())
        .ok_or_else(|| format!("Falta {key}."))
}
fn id(args: &Value) -> Result<i64> {
    args["id"]
        .as_i64()
        .ok_or_else(|| "Falta el identificador.".into())
}
fn uid() -> String {
    uuid::Uuid::new_v4().to_string()
}
const LOCAL: &str = "local";

fn suggested_model(models: &[CloudModel]) -> Option<&CloudModel> {
    models
        .iter()
        .find(|model| model.id == "gpt-6.1-luna")
        .or_else(|| models.iter().find(|model| model.id.ends_with("-luna")))
        .or_else(|| models.first())
}

fn model_for_turn<'a>(models: &'a [CloudModel], selected: Option<&str>) -> Result<&'a CloudModel> {
    match selected {
        Some(id) => models.iter().find(|model| model.id == id).ok_or_else(|| {
            format!("El modelo {id} ya no está disponible. Elegí otro en Ajustes → Cuenta.")
        }),
        None => suggested_model(models)
            .ok_or_else(|| "La cuenta no tiene un modelo disponible para Pulso.".to_owned()),
    }
}

#[derive(Default)]
struct Runtime {
    initialized: bool,
    running: Option<(String, String, Arc<AtomicBool>)>,
    // Only the initiating window can cancel this particular authorization.
    authorization: Option<(String, String)>,
    draft: String,
    draft_revision: u64,
    context: Value,
    choice: Option<destinations::PendingChoice>,
    google_permission: Option<google_approval::Pending>,
    editor_queue: Arc<tokio::sync::Mutex<()>>,
    account_changes: Arc<tokio::sync::Mutex<()>>,
    google_queue: Arc<tokio::sync::Mutex<()>>,
    barrier: Option<(String, tokio::sync::oneshot::Sender<bool>)>,
}
impl Runtime {
    fn cancel_authorization(&self, window: &str, id: &str) -> bool {
        if let (Some((label, attempt)), Some((_, _, cancel))) = (&self.authorization, &self.running)
        {
            if label == window && attempt == id {
                cancel.store(true, Ordering::Release);
                return true;
            }
        }
        false
    }
}
#[test]
fn cancellation_is_bound_to_the_origin_and_current_authorization() {
    let cancel = Arc::new(AtomicBool::new(false));
    let mut runtime = Runtime {
        running: Some(("job".into(), "example".into(), cancel.clone())),
        ..Default::default()
    };
    assert!(!runtime.cancel_authorization("main", "first"));
    runtime.authorization = Some(("main".into(), "second".into()));
    assert!(!runtime.cancel_authorization("main", "first"));
    assert!(!runtime.cancel_authorization("pulso-compact", "second"));
    assert!(!cancel.load(Ordering::Acquire));
    assert!(runtime.cancel_authorization("main", "second"));
    assert!(cancel.load(Ordering::Acquire));
}

#[derive(Default)]
pub struct Agent(Mutex<Runtime>);

// Prevent a new turn from claiming the agent between the idle check and the device write.
pub fn while_idle<T>(app: &AppHandle, change: impl FnOnce() -> Result<T>) -> Result<T> {
    let state = app.state::<Agent>();
    let mut agent = state
        .0
        .lock()
        .map_err(|_| "Asistente no disponible.".to_owned())?;
    if agent.running.is_some() || agent.google_permission.is_some() {
        return Err("Terminá o cancelá la consulta antes de desactivar el asistente.".into());
    }
    let result = change()?;
    agent.context = json!({"page":"Inicio"});
    Ok(result)
}

fn dir(app: &AppHandle) -> Result<PathBuf> {
    Ok(pulso::voice::settings::profile_dir(app)?.join("assistant"))
}
fn cloud(app: &AppHandle) -> Result<CloudClient> {
    CloudClient::new(dir(app)?.join("cuentas")).map_err(err)
}
fn google(app: &AppHandle, owner: &str) -> Result<pulso::pulso_integrations::Google> {
    let google = pulso::pulso_integrations::Google::open(&dir(app)?, owner)?;
    let app = app.clone();
    let owner = owner.to_owned();
    Ok(google.with_approval(move |request| {
        google_approval::request(app.clone(), owner.clone(), request)
    }))
}
fn journal(app: &AppHandle) -> Result<Journal> {
    let j = Journal::open(&dir(app)?)?;
    let state = app.state::<Agent>();
    let mut s = state.0.lock().map_err(err)?;
    if !s.initialized {
        j.recover()?;
        app.state::<crate::DesktopState>()
            .with_db(app, |db| j.recover_links(db.connection()))?;
        s.initialized = true;
    }
    Ok(j)
}
fn owner(app: &AppHandle) -> Result<String> {
    Ok(cloud(app)?
        .status()
        .map_err(err)?
        .active_account_id
        .unwrap_or_else(|| LOCAL.to_owned()))
}
fn connector_dir(app: &AppHandle, owner: &str) -> Result<std::path::PathBuf> {
    use sha2::{Digest, Sha256};
    Ok(dir(app)?
        .join("conectores")
        .join(format!("{:x}", Sha256::digest(owner.as_bytes()))))
}
fn files(app: &AppHandle, owner: &str) -> Result<FileConnector> {
    FileConnector::open(&connector_dir(app, owner)?)
}
fn notify(app: &AppHandle) {
    let _ = app.emit("pulso-changed", ());
}
fn check_ui(window: &WebviewWindow) -> Result<()> {
    if !matches!(window.label(), "main" | "pulso-compact") {
        return Err("La ventana no tiene acceso al asistente.".into());
    }
    Ok(())
}
struct Job {
    app: AppHandle,
    id: String,
    owner: String,
    screen: Value,
    references: Value,
    selections: Mutex<crate::pulso_tools::destinations::Selections>,
    cancel: Arc<AtomicBool>,
    reply_started: AtomicBool,
    reply_sounded: AtomicBool,
}
impl Job {
    fn claim(app: &AppHandle, owner: &str) -> Result<Self> {
        Self::begin(app, owner, None)
    }
    fn authorization(
        app: &AppHandle,
        window: &WebviewWindow,
        owner: &str,
        args: &Value,
    ) -> Result<Self> {
        let request = required(args, "attempt")?;
        if request.len() > 80 {
            return Err("Identificador de autorización inválido.".into());
        }
        Self::begin(
            app,
            owner,
            Some((window.label().to_owned(), request.to_owned())),
        )
    }
    fn begin(
        app: &AppHandle,
        owner: &str,
        authorization: Option<(String, String)>,
    ) -> Result<Self> {
        let state = app.state::<Agent>();
        let mut s = state.0.lock().map_err(err)?;
        if s.running.is_some() {
            return Err("Pulso tiene una operación en curso.".into());
        }
        let id = uid();
        let cancel = Arc::new(AtomicBool::new(false));
        s.authorization = authorization;
        s.running = Some((id.clone(), owner.to_owned(), cancel.clone()));
        s.draft.clear();
        s.draft_revision += 1;
        let screen = s.context.clone();
        drop(s);
        notify(app);
        Ok(Self {
            app: app.clone(),
            id,
            owner: owner.into(),
            screen,
            references: Value::Null,
            selections: Mutex::default(),
            cancel,
            reply_started: AtomicBool::new(false),
            reply_sounded: AtomicBool::new(false),
        })
    }
    fn begin_reply(&self) {
        if !self.reply_started.swap(true, Ordering::AcqRel) {
            self.reply_sounded.store(
                feedback::reply_started(&self.app, &self.id),
                Ordering::Release,
            );
        }
    }
    fn check(&self) -> Result<()> {
        if self.cancel.load(Ordering::Acquire) {
            Err("Se detuvo el pedido.".into())
        } else {
            Ok(())
        }
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        let state = self.app.state::<Agent>();
        if let Ok(mut s) = state.0.lock() {
            if s.running.as_ref().is_some_and(|(id, _, _)| id == &self.id) {
                s.running = None;
                s.authorization = None;
                s.choice = None;
                s.draft.clear();
                s.draft_revision += 1;
            }
        }
        notify(&self.app);
    }
}

#[tauri::command]
pub async fn pulso_api(
    app: AppHandle,
    window: WebviewWindow,
    action: String,
    args: Value,
) -> Result<Value> {
    check_ui(&window)?;
    if matches!(
        action.as_str(),
        "context"
            | "contextIndex"
            | "taskGroups"
            | "saveTasks"
            | "currentElement"
            | "chooseDestination"
            | "googlePermission"
            | "restoreFile"
            | "attachmentDraft"
            | "integrationVerifyMail"
    ) && !crate::pulso_desktop::assistance(&app)?.assistant
    {
        return Err("Activá el asistente en Ajustes → Personalización.".into());
    }
    let state = app.state::<Agent>();
    if action == "cancelAuthorization" {
        let id = required(&args, "attempt")?;
        let guard = state.0.lock().map_err(err)?;
        return Ok(Value::Bool(guard.cancel_authorization(window.label(), id)));
    }
    if action == "integrationSummary" {
        let cloud = cloud(&app)?.status().map_err(err)?;
        let owner_id = cloud.active_account_id.as_deref().unwrap_or(LOCAL);
        let active = cloud
            .accounts
            .iter()
            .find(|a| a.id == owner_id && a.signed_in);
        // Return only counts and capabilities. No history, email, paths or resource ids.
        let folders = FileConnector::folder_count(&connector_dir(&app, owner_id)?).ok();
        let services = pulso::pulso_integrations::Google::summary(&dir(&app)?, owner_id).ok();
        if owner(&app)? != owner_id {
            return Err("La cuenta activa cambió.".into());
        }
        return Ok(
            json!({"signedIn":active.is_some(),"planEnabled":active.is_some_and(|a|a.plan_enabled),"folders":folders,"google":services}),
        );
    }
    let j = journal(&app)?;
    let account = owner(&app)?;
    if matches!(
        action.as_str(),
        "folders"
            | "folderAdd"
            | "folderSample"
            | "folderRemove"
            | "login"
            | "logout"
            | "switch"
            | "integrations"
    ) && args.get("owner").is_some()
        && required(&args, "owner")? != account
    {
        return Err("Cambió la cuenta activa. Volvé a abrir sus ajustes.".into());
    }
    match action.as_str() {
        "taskGroups" | "saveTasks" => {
            let response = id(&args)?;
            let run = required(&args, "run")?;
            if required(&args, "owner")? != account || !j.finished_reply(&account, response, run)? {
                return Err("Esta respuesta ya no está disponible en la cuenta activa.".into());
            }
            let desktop = app.state::<crate::DesktopState>();
            if action == "taskGroups" {
                return desktop.with_db(&app, |db| {
                    encoded(task_groups::groups(
                        db.connection(),
                        &account,
                        response,
                        run,
                    )?)
                });
            }
            let request = serde_json::from_value::<task_groups::Request>(args).map_err(err)?;
            let _guard = EditorGuard::acquire(&app).await?;
            let changes = state.0.lock().map_err(err)?.account_changes.clone();
            let _stable = changes
                .try_lock()
                .map_err(|_| "La cuenta está cambiando. Volvé a intentarlo.")?;
            if owner(&app)? != account {
                return Err("La cuenta activa cambió.".into());
            }
            if !crate::pulso_desktop::assistance(&app)?.assistant {
                return Err("El asistente está desactivado en este equipo.".into());
            }
            let receipt = desktop.with_db(&app, |db| task_groups::save(db, &request))?;
            notify(&app);
            Ok(receipt)
        }
        "currentElement" => {
            if required(&args, "owner")? != account {
                return Err("La cuenta activa cambió.".into());
            }
            let (_, status, private, _) = j.action(&account, id(&args)?)?;
            let item = private["reviews"]
                .as_array()
                .and_then(|rows| {
                    rows.iter().find(|r| {
                        status == "saved" && r["id"] == args["element"] && r["kind"] == args["kind"]
                    })
                })
                .ok_or("El cambio ya no está disponible.")?;
            let _guard = EditorGuard::acquire(&app).await?;
            if owner(&app)? != account {
                return Err("La cuenta activa cambió.".into());
            }
            app.state::<crate::DesktopState>().with_db(&app, |db| {
                db.check_identity()?;
                crate::pulso_tools::review::current(
                    db.connection(),
                    required(item, "generation")?,
                    required(item, "kind")?,
                    required(item, "id")?,
                )
            })
        }
        "chooseDestination" => destinations::answer_choice(&app, &account, &args),
        "googlePermission" => google_approval::decide(&app, &account, &args),
        "historySearch" | "historyExchange" | "favorite" | "favoritesSearch" => {
            if required(&args, "owner")? != account {
                return Err("La cuenta del historial cambió.".into());
            }
            if action == "favorite" {
                history::favorite(
                    &j.0,
                    &account,
                    id(&args)?,
                    args["value"]
                        .as_bool()
                        .ok_or("Falta el estado de favorito.")?,
                )?;
                notify(&app);
                Ok(Value::Null)
            } else if action == "favoritesSearch" {
                history::search(
                    &j.0,
                    &account,
                    args["query"].as_str().unwrap_or(""),
                    None,
                    args["offset"].as_u64().unwrap_or(0) as usize,
                    true,
                )
            } else if action == "historyExchange" {
                j.exchange(&account, id(&args)?)
            } else {
                j.search(
                    &account,
                    required(&args, "query")?,
                    None,
                    args["offset"].as_u64().unwrap_or(0) as usize,
                )
            }
        }
        "snapshot" => {
            let cloud = cloud(&app)?.status().map_err(err)?;
            if args["settings"] == true {
                let memories = if args["memory"] == true {
                    j.memories(&account)?
                } else {
                    Vec::new()
                };
                let usage = j.usage(&account)?;
                let model = j.model(&account)?;
                let guard = state.0.lock().map_err(err)?;
                return Ok(
                    json!({"owner":account,"account":cloud,"memories":memories,"usage":usage,"model":model,
                "busy":guard.running.is_some(),"googlePermission":guard.google_permission.as_ref().and_then(|p|p.view(&account))}),
                );
            }
            let history = j.history(&account, args["before"].as_i64().unwrap_or(i64::MAX))?;
            let task_counts = app
                .state::<crate::DesktopState>()
                .with_db(&app, |db| task_groups::counts(db.connection(), &account))?;
            let favorites = history::favorites(&j.0, &account)?;
            let mem = j.memories(&account)?;
            let usage = j.usage(&account)?;
            let model = j.model(&account)?;
            let guard = state.0.lock().map_err(err)?;
            Ok(
                json!({"owner":account,"account":cloud,"history":history,"taskCounts":task_counts,"favorites":favorites,"memories":mem,"usage":usage,"model":model,
                "busy":guard.running.is_some(),"draft":guard.draft,"draftRevision":guard.draft_revision,"run":guard.running.as_ref().map(|i|&i.0),
                "googlePermission":guard.google_permission.as_ref().and_then(|p|p.view(&account)),
                "destinationChoice":guard.choice.as_ref().filter(|c|c.owner==account).map(|c|json!({"token":c.token,"title":c.question.title,"options":c.question.options}))}),
            )
        }
        "sync" if window.label() == "main" => {
            let mut guard = state.0.lock().map_err(err)?;
            if guard
                .barrier
                .as_ref()
                .is_some_and(|(n, _)| Some(n.as_str()) == args["key"].as_str())
            {
                if let Some((_, sender)) = guard.barrier.take() {
                    let _ = sender.send(args["ok"] == true);
                }
            }
            Ok(Value::Null)
        }
        "context" if window.label() == "main" => {
            let view: TurnContext = serde_json::from_value(args.clone()).map_err(err)?;
            state.0.lock().map_err(err)?.context = serde_json::to_value(view).map_err(err)?;
            let _ = app.emit_to("pulso-compact", "pulso-context-changed", ());
            feedback::home(&app, args["page"] == "Inicio");
            Ok(Value::Null)
        }
        "login" | "switch" | "logout" => {
            let changes = state.0.lock().map_err(err)?.account_changes.clone();
            let _account = changes
                .try_lock()
                .map_err(|_| "La cuenta está cambiando. Volvé a intentarlo.")?;
            if owner(&app)? != account {
                return Err("La cuenta activa cambió.".into());
            }
            let job = if action == "logout" {
                Job::claim(&app, &account)?
            } else {
                Job::authorization(&app, &window, &account, &args)?
            };
            feedback::clear(&app, None);
            let client = cloud(&app)?;
            match action.as_str() {
                "login" => {
                    client
                        .sign_in(
                            args["id"].as_str(),
                            args["enablePlan"] == true,
                            job.cancel.clone(),
                        )
                        .await
                        .map_err(err)?;
                }
                "switch" => {
                    client
                        .select_account(required(&args, "id")?, job.cancel.clone())
                        .await
                        .map_err(err)?;
                }
                _ => {
                    let result = client.sign_out(required(&args, "id")?).await.map_err(err)?;
                    return encoded(result);
                }
            }
            Ok(Value::Null)
        }
        "models" | "setModel" => {
            if account == LOCAL || required(&args, "owner")? != account {
                return Err("La cuenta activa cambió. Volvé a abrir sus ajustes.".into());
            }
            let _job = if action == "setModel" {
                Some(Job::claim(&app, &account)?)
            } else {
                None
            };
            let models = cloud(&app)?.models().await.map_err(err)?;
            if owner(&app)? != account {
                return Err("La cuenta activa cambió. Volvé a abrir sus ajustes.".into());
            }
            if action == "setModel" {
                let selected = match args.get("id") {
                    Some(Value::Null) => None,
                    _ => Some(required(&args, "id")?),
                };
                model_for_turn(&models, selected)?;
                j.set_model(&account, selected)?;
            }
            Ok(json!({"suggested":suggested_model(&models).map(|m| &m.id), "models":models}))
        }
        "remember" | "editMemory" | "forget" => {
            let _job = Job::claim(&app, &account)?;
            let mut j = j;
            if action == "remember" {
                j.remember(&account, required(&args, "text")?)?;
            } else {
                j.change_memory(
                    &account,
                    id(&args)?,
                    if action == "editMemory" {
                        Some(required(&args, "text")?)
                    } else {
                        None
                    },
                )?;
            }
            Ok(Value::Null)
        }
        "contextIndex" => {
            if required(&args, "owner")? != account {
                return Err("La cuenta activa cambió.".into());
            }
            let mut index = app.state::<crate::DesktopState>().with_db(&app, |db| {
                crate::pulso_tools::context_index(db.connection())
            })?;
            index["current"] = state.0.lock().map_err(err)?.context.clone();
            Ok(index)
        }
        "attachmentOpen" | "attachmentSaveAs" | "attachmentDraft" => {
            if required(&args, "owner")? != account {
                return Err("La cuenta activa cambió.".into());
            }
            let id = required(&args, "id")?;
            if action == "attachmentDraft" {
                attachments::draft(&j, &account, id)
            } else if action == "attachmentOpen" {
                attachments::open(&j, &account, id)
            } else {
                attachments::save_as(attachments::stored(&j, &account, id)?).await
            }
        }
        "integrations" => google(&app, &account)?.snapshot(),
        "integrationVerifyMail" => {
            if required(&args, "owner")? != account {
                return Err("La cuenta activa cambió.".into());
            }
            let job = Job::claim(&app, &account)?;
            let record = id(&args)?;
            let (_, status, private, preview) = j.action(&account, record)?;
            if private["kind"] != "google" || !matches!(status.as_str(), "failed" | "executing") {
                return Err("Elegí un intento de Gmail pendiente de comprobación.".into());
            }
            let receipt = google(&app, &account)?
                .for_turn(job.cancel.clone())
                .verify_mail(&private)
                .await?;
            j.update(
                record,
                "saved",
                "Comprobado en Gmail",
                &json!({"detail":preview,"receipt":receipt}),
            )?;
            notify(&app);
            Ok(receipt)
        }
        cmd if cmd.starts_with("integration") => {
            if required(&args, "owner")? != account {
                return Err(
                    "La cuenta activa cambió. Volvé a abrir Ajustes → Integraciones.".into(),
                );
            }
            if account == LOCAL && cmd == "integrationConnect" {
                return Err("Iniciá sesión antes de conectar Google.".into());
            }
            let job = if cmd == "integrationConnect" {
                Some(Job::authorization(&app, &window, &account, &args)?)
            } else {
                None
            };
            let mut integration = google(&app, &account)?;
            if let Some(job) = &job {
                integration = integration.for_turn(job.cancel.clone())
            }
            let response = integration.settings(cmd, &args).await?;
            if matches!(
                cmd,
                "integrationDisconnect" | "integrationMode" | "integrationSelection"
            ) || (cmd == "integrationToggle" && args["enabled"] == false)
            {
                // Pending approvals also check the grant epoch at execution.
                let guard = state.0.lock().map_err(err)?;
                if let Some((_, running_owner, cancel)) = guard
                    .running
                    .as_ref()
                    .filter(|_| guard.authorization.is_none())
                {
                    if running_owner == &account {
                        cancel.store(true, Ordering::Release);
                    }
                }
            }
            if owner(&app)? != account {
                return Err("La cuenta activa cambió.".into());
            }
            if cmd == "integrationConnect" && window.is_visible().unwrap_or(false) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            if !matches!(cmd, "integrationChoices" | "integrationOpen") {
                notify(&app)
            }
            Ok(response)
        }
        "folders" => encoded(files(&app, &account)?.folders()?),
        "folderAdd" | "folderSample" => {
            let job = Job::claim(&app, &account)?;
            if account == LOCAL {
                return Err("Iniciá sesión para compartir una carpeta con esta cuenta.".into());
            }
            if args["consent"] != true {
                return Err("Autorizá el uso de fragmentos de esta carpeta.".into());
            }
            let fc = files(&app, &account)?;
            let path = if action == "folderSample" {
                fc.sample_folder()?
            } else {
                let path = tauri::async_runtime::spawn_blocking(|| {
                    rfd::FileDialog::new()
                        .set_title("Elegí la carpeta que Pulso podrá consultar")
                        .pick_folder()
                })
                .await
                .map_err(err)?;
                let Some(path) = path else {
                    return Ok(Value::Null);
                };
                path
            };
            job.check()?;
            if owner(&app)? != account {
                return Err("La cuenta activa cambió.".into());
            }
            let grant = fc.register_folder(&path)?;
            notify(&app);
            encoded(grant)
        }
        "folderRemove" => {
            let changes = state.0.lock().map_err(err)?.account_changes.clone();
            let _lock = changes
                .try_lock()
                .map_err(|_| "La cuenta está cambiando. Volvé a intentarlo.")?;
            if owner(&app)? != account {
                return Err("La cuenta activa cambió.".into());
            }
            files(&app, &account)?.revoke_folder(required(&args, "id")?)?;
            let guard = state.0.lock().map_err(err)?;
            if let Some((_, running_owner, cancel)) = guard
                .running
                .as_ref()
                .filter(|_| guard.authorization.is_none())
            {
                if *running_owner == account {
                    cancel.store(true, Ordering::Release);
                }
            }
            drop(guard);
            notify(&app);
            Ok(Value::Null)
        }
        "restoreFile" => {
            let _job = Job::claim(&app, &account)?;
            let (_, status, private, _) = j.action(&account, id(&args)?)?;
            if status != "saved" || private["kind"] != "file" {
                return Err("Elegí una edición guardada.".into());
            }
            let p = encoded(files(&app, &account)?.prepare_restore(required(&private, "id")?)?)?;
            let n = j.append(
                &account,
                &uid(),
                "action",
                "Restaurar la versión anterior",
                "pending",
                &p["preview"],
                &json!({"kind":"file","id":p["id"]}),
            )?;
            Ok(json!(n))
        }
        _ => Err("Opción de Pulso desconocida.".into()),
    }
}

// Either chat window can override the published context for one turn.
#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnContext {
    page: String,
    project_id: Option<String>,
    checklist_id: Option<String>,
    block_id: Option<String>,
    period: Option<String>,
    date: Option<String>,
    section: Option<String>,
    space_id: Option<String>,
    currency: Option<String>,
    finance_view: Option<String>,
    finance_filters: Option<Value>,
    finance_selection: Option<Value>,
    label: Option<String>,
}

#[tauri::command]
pub async fn pulso_start(
    app: AppHandle,
    window: WebviewWindow,
    text: String,
    attachments: Option<Vec<attachments::Upload>>,
    expected_owner: Option<String>,
    submission: Option<String>,
    screen: Option<TurnContext>,
    references: Option<references::References>,
) -> Result<()> {
    check_ui(&window)?;
    let message = text.trim();
    if !crate::pulso_desktop::assistance(&app)?.assistant {
        return Err("Activá el asistente en Ajustes → Personalización.".into());
    }
    if message.is_empty() || message.chars().count() > 12000 {
        return Err("Escribí entre 1 y 12.000 caracteres.".into());
    }
    let mut j = journal(&app)?;
    let who = owner(&app)?;
    let mut job = Job::claim(&app, &who)?;
    // The assistant may have been switched off while resolving the active account.
    if !crate::pulso_desktop::assistance(&app)?.assistant {
        return Err("Activá el asistente en Ajustes → Personalización.".into());
    }
    let mut label = None;
    if let Some(view) = screen {
        job.screen = json!({
            "page":view.page, "projectId":view.project_id, "checklistId":view.checklist_id,
            "blockId":view.block_id, "period":view.period, "date":view.date, "section":view.section,"spaceId":view.space_id,"currency":view.currency,"financeView":view.finance_view,"financeFilters":view.finance_filters,"financeSelection":view.finance_selection
        });
        label = view
            .label
            .map(|name| name.chars().take(180).collect::<String>());
    }
    let uploads = attachments.unwrap_or_default();
    if expected_owner
        .as_deref()
        .is_some_and(|expected| expected != who)
        || (!uploads.is_empty() && expected_owner.as_deref() != Some(who.as_str()))
    {
        return Err("La cuenta activa cambió. Revisá el mensaje antes de enviarlo.".into());
    }
    let files = tauri::async_runtime::spawn_blocking(move || attachments::prepare(uploads))
        .await
        .map_err(err)??;
    let selected = if !files.is_empty() {
        if who == LOCAL {
            return Err("Conectá tu cuenta de ChatGPT para enviar adjuntos.".into());
        }
        let models = cloud(&app)?.models().await.map_err(err)?;
        let selected = model_for_turn(&models, j.model(&who)?.as_deref())?.clone();
        if attachments::requires_vision(&files) && !selected.supports_images {
            return Err("El modelo elegido no anuncia compatibilidad con imágenes. Elegí un modelo con visión en Ajustes → Cuenta.".into());
        }
        Some(selected)
    } else {
        None
    };
    job.check()?;
    let primary = matches!(
        job.screen["page"].as_str(),
        Some("Proyecto" | "Editor" | "Finanzas")
    );
    let needs_index = primary || references.as_ref().is_some_and(|r| r.needs_index());
    let guard = if needs_index {
        Some(EditorGuard::acquire(&app).await?)
    } else {
        None
    };
    let (profile, index) = app.state::<crate::DesktopState>().with_db(&app, |db| {
        let profile = pulso::profile::read(db.connection())?;
        let index = if needs_index {
            crate::pulso_tools::context_index(db.connection())?
        } else {
            Value::Null
        };
        Ok::<_, String>((profile, index))
    })?;
    drop(guard);
    job.check()?;
    crate::pulso_tools::availability::screen(&profile.options, &job.screen)?;
    if primary {
        references::check_screen(
            &serde_json::from_value(job.screen.clone()).map_err(err)?,
            &index,
        )?;
    }
    let generation = profile.generation;
    let mut preview = json!({"context":job.screen,"generation":generation});
    if let Some(refs) = references {
        refs.check_visibility(&profile.options)?;
        job.references = refs.validate(&j, &who, message, &index)?;
        preview["references"] = job.references.clone();
        job.check()?;
    }
    if let Some(label) = label {
        preview["contextLabel"] = json!(label);
    }
    attachments::append(&mut j, &who, &job.id, message, &files, preview)?;
    let content = attachments::model_input(files, message);
    if let Some(ticket) = submission {
        let _ = window.emit("pulso-turn-accepted", ticket);
    }
    feedback::clear(&app, None);
    feedback::phase(&app, &job.id, Phase::Sent, None);
    sound::play(&app, Cue::Send);
    let result = runner::answer(&app, &mut j, &job, message, selected, content).await;
    if let Err(ref error) = result {
        let status = if job.cancel.load(Ordering::Acquire) {
            "cancelled"
        } else {
            "failed"
        };
        j.append(
            &who,
            &job.id,
            "assistant",
            error,
            status,
            &Value::Null,
            &Value::Null,
        )?;
        j.cancel_pending(&who, &job.id)?;
        feedback::clear(&app, None);
        if status == "failed" {
            feedback::phase(&app, &job.id, Phase::Error, None);
            sound::play(&app, Cue::Error);
            feedback::announce(&app, NoticeKind::Error, None);
        }
    } else {
        job.begin_reply();
        feedback::reply_finished(&app, job.reply_sounded.load(Ordering::Acquire));
    }
    notify(&app);
    result
}

#[tauri::command]
pub fn pulso_stop(app: AppHandle, window: WebviewWindow, state: State<'_, Agent>) -> Result<()> {
    check_ui(&window)?;
    {
        let guard = state.0.lock().map_err(err)?;
        if guard.authorization.is_none() {
            if let Some((_, _, cancel)) = &guard.running {
                cancel.store(true, Ordering::Release);
            }
        }
    }
    notify(&app);
    Ok(())
}

#[tauri::command]
pub async fn pulso_decide(
    app: AppHandle,
    window: WebviewWindow,
    id: i64,
    approve: bool,
) -> Result<()> {
    check_ui(&window)?;
    let who = owner(&app)?;
    let mut j = journal(&app)?;
    let (run, status, private, preview) = j.action(&who, id)?;
    if status == "saved" || status == "cancelled" {
        return Ok(());
    }
    if status != "pending" && status != "executing" {
        return Err("Esta acción ya terminó.".into());
    }
    let live = app.state::<Agent>().0.lock().map_err(err)?.running.clone();
    let _recovery = if let Some((current, owner, cancel)) = live {
        if current != run || owner != who || cancel.load(Ordering::Acquire) || status == "executing"
        {
            return Err("Hay otra operación en curso.".into());
        }
        None
    } else {
        Some(Job::claim(&app, &who)?)
    };
    if !approve {
        if status == "executing" {
            return Err("Comprobá el resultado antes de descartar esta acción.".into());
        }
        j.transition(&who, id, "pending", "cancelled")?;
        feedback::clear(&app, Some(id));
        notify(&app);
        return Ok(());
    }
    if !crate::pulso_desktop::assistance(&app)?.assistant {
        return Err("Activá el asistente antes de confirmar el cambio.".into());
    }
    if status == "executing" && private["kind"] == "google" {
        let mut integration = google(&app, &who)?;
        if let Some(job) = &_recovery {
            integration = integration.for_turn(job.cancel.clone());
        }
        match integration.verify_mail(&private).await {
            Ok(receipt) => j.update(
                id,
                "saved",
                "Comprobado en Gmail",
                &json!({"detail":preview,"receipt":receipt}),
            )?,
            Err(reason) => {
                let mut failure = preview;
                failure["checkGoogle"] = json!(integration.needs_verification(&private)?);
                j.update(id, "failed", &reason, &failure)?;
                notify(&app);
                return Err(reason);
            }
        }
        notify(&app);
        return Ok(());
    }
    if status == "pending" && !j.transition(&who, id, "pending", "executing")? {
        return Ok(());
    }
    feedback::clear(&app, Some(id));
    runner::commit(&app, &mut j, &who, &run, id, &private, &preview)
        .await
        .map(|_| ())
}

struct EditorGuard {
    _permit: tokio::sync::OwnedMutexGuard<()>,
    app: AppHandle,
    key: String,
}
impl EditorGuard {
    async fn acquire(app: &AppHandle) -> Result<Self> {
        let key = uid();
        let (tx, rx) = tokio::sync::oneshot::channel();
        let queue = app
            .state::<Agent>()
            .0
            .lock()
            .map_err(err)?
            .editor_queue
            .clone();
        let guard = Self {
            _permit: queue.lock_owned().await,
            app: app.clone(),
            key: key.clone(),
        };
        app.state::<Agent>().0.lock().map_err(err)?.barrier = Some((key.clone(), tx));
        app.emit_to("main", "pulso-editor-lock", key).map_err(err)?;
        match tokio::time::timeout(Duration::from_secs(8), rx).await {
            Ok(Ok(true)) => Ok(guard),
            _ => Err(
                "No se pudo sincronizar el editor. Revisá el guardado en la ventana principal."
                    .into(),
            ),
        }
    }
}
impl Drop for EditorGuard {
    fn drop(&mut self) {
        if let Ok(mut s) = self.app.state::<Agent>().0.lock() {
            if s.barrier.as_ref().is_some_and(|b| b.0 == self.key) {
                s.barrier = None;
            }
        }
        let _ = self
            .app
            .emit_to("main", "pulso-editor-release", self.key.clone());
    }
}
