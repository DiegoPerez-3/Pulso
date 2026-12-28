use super::*;
use crate::{
    pulso_tools::{
        self,
        destinations::{Next, Question},
    },
    DesktopState,
};
use tokio::sync::oneshot;

pub(super) struct PendingChoice {
    pub owner: String,
    pub token: String,
    pub question: Question,
    sender: oneshot::Sender<Option<String>>,
}

pub(super) fn answer_choice(app: &AppHandle, owner: &str, args: &Value) -> Result<Value> {
    let state = app.state::<Agent>();
    let mut runtime = state.0.lock().map_err(err)?;
    let current = runtime.choice.as_ref().ok_or("La elección ya terminó.")?;
    if current.owner != owner || args["token"] != current.token {
        return Err("Esta elección corresponde a otro pedido.".into());
    }
    let id = match args.get("id") {
        Some(Value::Null) => None,
        Some(Value::String(id)) if current.question.options.iter().any(|o| o.id == *id) => {
            Some(id.clone())
        }
        _ => return Err("Elegí uno de los destinos disponibles.".into()),
    };
    let choice = runtime.choice.take().ok_or("La elección ya terminó.")?;
    choice
        .sender
        .send(id)
        .map_err(|_| "El pedido terminó antes de la elección.")?;
    drop(runtime);
    notify(app);
    Ok(Value::Null)
}

pub(super) async fn prepare(
    app: &AppHandle,
    job: &Job,
    message: &str,
    name: &str,
    args: &Value,
) -> Result<pulso_tools::Prepared> {
    loop {
        job.check()?;
        let next = {
            let _guard = EditorGuard::acquire(app).await?;
            app.state::<DesktopState>().with_db(app, |db| {
                let today = pulso::workspace::local_day(db.connection()).map_err(err)?;
                let selections = job.selections.lock().map_err(err)?;
                let mut screen = job.screen.clone();
                if job.references["mentions"]
                    .as_array()
                    .is_some_and(|rows| !rows.is_empty())
                {
                    if !screen.is_object() {
                        screen = json!({});
                    }
                    screen["mentions"] = job.references["mentions"].clone();
                }
                pulso_tools::destinations::prepare_turn(
                    db,
                    name,
                    args,
                    &today,
                    &screen,
                    message,
                    &selections,
                )
            })?
        };
        let question = match next {
            Next::Prepared(prepared) => {
                job.selections
                    .lock()
                    .map_err(err)?
                    .retain(|_, id| id != "/create");
                return Ok(prepared);
            }
            Next::Choose(question) => question,
        };
        let key = question.key.clone();
        let (sender, mut response) = oneshot::channel();
        app.state::<Agent>().0.lock().map_err(err)?.choice = Some(PendingChoice {
            owner: job.owner.clone(),
            token: uid(),
            question,
            sender,
        });
        notify(app);
        feedback::phase(app, &job.id, Phase::Pending, None);
        loop {
            tokio::select! {
                answer = &mut response => {
                    let Some(id) = answer.map_err(|_|"Se cerró la elección de destino.")? else {
                        job.cancel.store(true,Ordering::Release);
                        return Err("Se descartó el pedido.".into());
                    };
                    job.selections.lock().map_err(err)?.insert(key,id);
                    break;
                }
                _ = tokio::time::sleep(Duration::from_millis(180)) => job.check()?,
            }
        }
    }
}
