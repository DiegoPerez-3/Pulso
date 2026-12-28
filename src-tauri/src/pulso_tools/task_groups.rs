use super::*;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Request {
    pub owner: String,
    pub id: i64,
    pub run: String,
    generation: String,
    request_id: String,
    checklist_id: String,
    section_id: Option<String>,
    texts: Vec<String>,
}

// A receipt is the link to the answer, not a second journal write. Reading it
// by account + run + response reconstructs the link even after a lost IPC reply.
fn schema(db: &Connection) -> Result<(), String> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS pulso_task_groups(
        request_id TEXT PRIMARY KEY, owner TEXT NOT NULL, generation TEXT NOT NULL,
        response INTEGER NOT NULL, run TEXT NOT NULL, receipt TEXT NOT NULL CHECK(json_valid(receipt))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS pulso_task_response ON pulso_task_groups(owner,generation,response);").map_err(error)
}

pub(crate) fn counts(db: &Connection, owner: &str) -> Result<Value, String> {
    schema(db)?;
    let mut q=db.prepare("SELECT response,count(*) FROM pulso_task_groups JOIN workspace_identity USING(generation)
        WHERE owner=? GROUP BY response").map_err(error)?;
    let mut counts = json!({});
    let mut rows = q.query([owner]).map_err(error)?;
    while let Some(row) = rows.next().map_err(error)? {
        counts[row.get::<_, i64>(0).map_err(error)?.to_string()] =
            json!(row.get::<_, i64>(1).map_err(error)?);
    }
    Ok(counts)
}

pub(crate) fn groups(
    db: &Connection,
    owner: &str,
    id: i64,
    run: &str,
) -> Result<Vec<Value>, String> {
    schema(db)?;
    let mut q = db
        .prepare(
            "SELECT receipt FROM pulso_task_groups g JOIN workspace_identity USING(generation)
        WHERE owner=? AND response=? AND run=? ORDER BY g.rowid",
        )
        .map_err(error)?;
    let rows = q
        .query_map(params![owner, id, run], |row| row.get::<_, String>(0))
        .map_err(error)?;
    rows.map(|row| serde_json::from_str(&row.map_err(error)?).map_err(error))
        .collect()
}

pub(crate) fn save(db: &mut WorkspaceDb, req: &Request) -> Result<Value, String> {
    if req.request_id.trim().is_empty() || req.request_id.len() > 256 || req.texts.is_empty() {
        return Err("Elegí al menos una tarea y revisá la solicitud.".into());
    }
    db.check_identity()?;
    schema(db.connection())?;
    let tx = db
        .connection()
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(error)?;
    pulso::backup::check_session(&tx)?;
    let (generation, revision, mut ws) = state(&tx)?;
    if generation != req.generation {
        return Err("El espacio cambió. Volvé a elegir el destino.".into());
    }
    let prior:Option<(String,i64,String,String,String)>=tx.query_row(
        "SELECT owner,response,run,generation,receipt FROM pulso_task_groups WHERE request_id=?",
        [&req.request_id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).optional().map_err(error)?;
    if let Some((owner, response, run, epoch, encoded)) = prior {
        let receipt: Value = serde_json::from_str(&encoded).map_err(error)?;
        if owner == req.owner
            && response == req.id
            && run == req.run
            && epoch == generation
            && receipt["checklistId"] == req.checklist_id
            && receipt["sectionId"] == json!(req.section_id)
            && receipt["tasks"].as_array().is_some_and(|tasks| {
                tasks
                    .iter()
                    .map(|t| t["text"].as_str())
                    .eq(req.texts.iter().map(|s| Some(s.as_str())))
            })
        {
            return Ok(receipt);
        }
        return Err("Este intento ya se usó para otra operación.".into());
    }
    let list = ws["checklists"]
        .as_array_mut()
        .and_then(|ls| ls.iter_mut().find(|l| l["id"] == req.checklist_id))
        .ok_or("La checklist ya no está disponible. Elegí otro destino.")?;
    let mut label = list["name"].as_str().unwrap_or_default().to_string();
    if let Some(section) = &req.section_id {
        let s = list["sections"]
            .as_array()
            .and_then(|ss| {
                ss.iter()
                    .find(|s| s["id"] == *section && section != "loose")
            })
            .ok_or("La sección ya no está disponible. Elegí otro destino.")?;
        label.push_str(" · ");
        label.push_str(
            s["title"]
                .as_str()
                .filter(|s| !s.is_empty())
                .unwrap_or("Sección sin título"),
        );
    }
    let mut tasks = Vec::new();
    for text in &req.texts {
        if text.trim().is_empty() {
            return Err("Completá el texto de cada tarea seleccionada.".into());
        }
        let id = new_id(&tx)?;
        let args = json!({"checklistId":req.checklist_id,"sectionId":req.section_id,"text":text,"kind":"task"});
        catalog::validate_workspace_args("add_block", &args)?;
        workspace::add_block(list, &args, &id)?;
        tasks.push(json!({"id":id,"text":text}));
    }
    let receipt = json!({"requestId":req.request_id,"checklistId":req.checklist_id,"sectionId":req.section_id,
        "generation":generation,"label":label,"tasks":tasks});
    let encoded = ws.to_string();
    pulso::workspace::validate_current(&encoded)?;
    let changed = tx
        .execute(
            "UPDATE workspace SET document=?,revision=revision+1 WHERE id=1 AND revision=?",
            params![encoded, revision],
        )
        .map_err(error)?;
    if changed != 1 {
        return Err("Otra ventana modificó el espacio.".into());
    }
    finance::validate_project_links(&tx)?;
    tx.execute("INSERT INTO pulso_task_groups(request_id,owner,generation,response,run,receipt) VALUES(?,?,?,?,?,?)",
        params![req.request_id,req.owner,generation,req.id,req.run,receipt.to_string()]).map_err(error)?;
    tx.commit().map_err(error)?;
    db.accept_committed_revision(revision + 1);
    Ok(receipt)
}
