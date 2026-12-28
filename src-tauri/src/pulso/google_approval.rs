use super::*;
use pulso::pulso_integrations::GooglePermission;
use tokio::sync::oneshot;
// Journal row IDs are positive. This review target exists only while Google waits.
const REVIEW_TARGET: i64 = -1;

pub(super) struct Pending {
    owner: String,
    token: String,
    request: GooglePermission,
    response: oneshot::Sender<bool>,
}

impl Pending {
    pub(super) fn view(&self, owner: &str) -> Option<Value> {
        (self.owner == owner).then(|| json!({"token": self.token, "request": self.request}))
    }
}

struct Waiting {
    app: AppHandle,
    token: String,
}

impl Drop for Waiting {
    fn drop(&mut self) {
        let state = self.app.state::<Agent>();
        if let Ok(mut runtime) = state.0.lock() {
            if runtime
                .google_permission
                .as_ref()
                .is_some_and(|p| p.token == self.token)
            {
                runtime.google_permission = None;
            }
        }
        feedback::clear(&self.app, Some(REVIEW_TARGET));
        notify(&self.app);
    }
}

pub(super) async fn request(
    app: AppHandle,
    account: String,
    request: GooglePermission,
) -> Result<bool> {
    let state = app.state::<Agent>();
    let queue = state.0.lock().map_err(err)?.google_queue.clone();
    let _turn = queue.lock().await;
    if owner(&app)? != account {
        return Err("Cambió la cuenta de Pulso.".into());
    }
    let token = uid();
    let (response, mut answer) = oneshot::channel();
    let _waiting = Waiting {
        app: app.clone(),
        token: token.clone(),
    };
    state.0.lock().map_err(err)?.google_permission = Some(Pending {
        owner: account.clone(),
        token,
        request,
        response,
    });
    notify(&app);
    sound::play(&app, Cue::Pending);
    feedback::announce(&app, NoticeKind::Pending, Some(REVIEW_TARGET));
    loop {
        tokio::select! {
            result = &mut answer => return result.map_err(|_| "Se cerró la solicitud de Google.".into()),
            _ = tokio::time::sleep(Duration::from_secs(1)) => {
                if owner(&app)? != account { return Err("Cambió la cuenta de Pulso.".into()); }
            }
        }
    }
}

pub(super) fn decide(app: &AppHandle, owner: &str, args: &Value) -> Result<Value> {
    let token = required(args, "token")?;
    let allow = args["allow"]
        .as_bool()
        .ok_or("Elegí permitir o descartar.")?;
    let state = app.state::<Agent>();
    let mut runtime = state.0.lock().map_err(err)?;
    let pending = runtime
        .google_permission
        .as_ref()
        .ok_or("Esta solicitud ya terminó.")?;
    if pending.owner != owner || pending.token != token {
        return Err("Esta decisión corresponde a otra solicitud.".into());
    }
    let pending = runtime.google_permission.take().unwrap();
    drop(runtime);
    pending
        .response
        .send(allow)
        .map_err(|_| "Esta solicitud ya terminó.")?;
    notify(app);
    Ok(Value::Null)
}
