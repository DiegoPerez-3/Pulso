//! Explicit, locally validated operations available to Pulso.
//! Proposals contain an opaque ID. The executable action and its preconditions
//! stay in SQLite, so confirmation cannot substitute another amount or target.
pub(crate) mod availability;
mod catalog;
pub(crate) mod destinations;
mod preview;
mod queries;
pub(crate) mod review;
pub(crate) mod task_groups;
#[cfg(test)]
mod tests;
mod workspace;

use crate::storage::WorkspaceDb;
use pulso::finance;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[cfg(test)]
pub use catalog::catalog;
pub use catalog::for_profile;
pub fn writes_records(name: &str) -> bool {
    name == "finance_action" || catalog::workspace_names().contains(&name)
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Prepared {
    pub mode: String,
    pub preview: Value,
    pub payload: Value,
    #[serde(skip)]
    pub reviews: Vec<Value>,
}

#[derive(Serialize, Deserialize)]
struct Operation {
    generation: String,
    today: String,
    revision: i64,
    before_finance: Option<Value>,
    workspace: Option<Value>,
    finance: Option<Value>,
    result: Value,
}

fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn ensure_schema(db: &Connection) -> Result<(), String> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS pulso_operations (
        id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)),
        request_id TEXT UNIQUE, result TEXT CHECK(result IS NULL OR json_valid(result))
    ) STRICT;",
    )
    .map_err(error)
}

fn state(db: &Connection) -> Result<(String, i64, Value), String> {
    let (generation, revision, document):(String,i64,String)=db.query_row(
        "SELECT i.generation,w.revision,w.document FROM workspace_identity i JOIN workspace w ON w.id=i.id WHERE i.id=1",
        [],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?))).map_err(error)?;
    Ok((
        generation,
        revision,
        serde_json::from_str(&document).map_err(error)?,
    ))
}

// The compact chat only needs labels and IDs, never the contents of blocks.
pub(crate) fn context_index(db: &Connection) -> Result<Value, String> {
    let (generation, _, ws) = state(db)?;
    let rows = |key: &str| ws[key].as_array().into_iter().flatten();
    let projects: Vec<_> = rows("projects")
        .map(|p| json!({"id":p["id"],"name":p["name"]}))
        .collect();
    let checklists: Vec<_> = rows("checklists")
        .map(|list| {
            let sections = list["sections"].as_array().into_iter().flatten();
            let labels: Vec<_>=sections.clone().map(|s|json!({"id":s["id"],"title":s["title"]})).collect();
            let blocks: Vec<_> = list["loose"].as_array().into_iter().flatten()
                .chain(sections.flat_map(|s| s["blocks"].as_array().into_iter().flatten()))
                .map(|block| &block["id"]).collect();
            json!({"id":list["id"],"name":list["name"],"projectId":list["projectId"],"blockIds":blocks,"sections":labels})
        }).collect();
    let mut index = json!({"generation":generation,"projects":projects,"checklists":checklists});
    index["financeScopes"] = json!([]);
    if pulso::profile::options(db)?.finance
        && db
            .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='finance_spaces'")
            .map_err(error)?
            .exists([])
            .map_err(error)?
    {
        let mut stmt=db.prepare("SELECT DISTINCT s.id,a.currency,s.name || CASE WHEN s.currency=a.currency THEN '' ELSE ' · ' || a.currency END
            FROM finance_spaces s JOIN finance_accounts a ON s.id=a.space_id WHERE s.archived=0 ORDER BY s.rowid").map_err(error)?;
        let scopes=stmt.query_map([],|r| Ok(json!({"spaceId":r.get::<_,String>(0)?,"currency":r.get::<_,String>(1)?,"section":r.get::<_,String>(2)?}))).map_err(error)?.collect::<rusqlite::Result<Vec<_>>>().map_err(error)?;
        index["financeScopes"] = json!(scopes);
    }
    Ok(index)
}

fn new_id(db: &Connection) -> Result<String, String> {
    db.query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))
        .map_err(error)
}

fn valid_day(day: &str) -> Result<(), String> {
    if chrono::NaiveDate::parse_from_str(day, "%Y-%m-%d")
        .ok()
        .is_none_or(|d| d.to_string() != day)
    {
        return Err("La fecha de la operación no es válida.".into());
    }
    Ok(())
}

fn finance_action(args: &Value, id: &str) -> Result<Value, String> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Args {
        action: Value,
    }
    let mut action = serde_json::from_value::<Args>(args.clone())
        .map_err(|_| "Indicá una acción contable válida.")?
        .action;
    let kind = action["type"]
        .as_str()
        .ok_or("Falta el tipo de operación contable.")?
        .to_owned();
    if !catalog::finance_names().contains(&kind.as_str()) {
        return Err("Esa operación contable no está disponible para Pulso.".into());
    }
    if matches!(kind.as_str(), "createIncome" | "createExpense")
        && (!action["spaceId"].is_string()
            || !action["currency"].is_string()
            || (kind == "createExpense" && !action["treatment"].is_string()))
    {
        return Err("Aclarar el espacio, moneda y tipo de movimiento antes de registrar.".into());
    }
    if (kind.starts_with("create") && kind != "createRule") || kind == "settle" {
        // The application generates identities. The model selects existing IDs only.
        if action.get("id").is_some() {
            return Err("Las altas reciben su identificador al prepararse.".into());
        }
        action["id"] = json!(format!("pulso:{id}"));
        if kind == "createIncome" && action["newCustomerName"].is_string() {
            action["newCustomerId"] = json!(format!("pulso-customer:{id}"));
        }
    }
    Ok(action)
}

/// Prepare only validates and records a proposal. Trial mutations roll back.
pub fn prepare(
    db: &mut WorkspaceDb,
    name: &str,
    args: &Value,
    today: &str,
) -> Result<Prepared, String> {
    prepare_routed(db, name, args, today, None, None)
}

struct DestinationSnapshot {
    generation: String,
    revision: i64,
    finances: Option<Value>,
}

fn prepare_routed(
    db: &mut WorkspaceDb,
    name: &str,
    args: &Value,
    today: &str,
    new_list: Option<&Value>,
    expected: Option<&DestinationSnapshot>,
) -> Result<Prepared, String> {
    valid_day(today)?;
    db.check_identity()?;
    if name == "get_finances" {
        availability::section(
            &pulso::profile::options(db.connection())?,
            args["section"].as_str().unwrap_or_default(),
        )?;
    }
    if name.starts_with("get_") {
        return queries::read(db, name, args, today).map(|preview| Prepared {
            mode: "read".into(),
            preview,
            payload: Value::Null,
            reviews: vec![],
        });
    }
    if name != "finance_action" && !catalog::workspace_names().contains(&name) {
        return Err("La herramienta solicitada no existe.".into());
    }
    // Bring scheduled installments up to date before taking the proposal snapshot.
    finance::read(db.connection(), today)?;
    ensure_schema(db.connection())?;
    let id = new_id(db.connection())?;
    let tx = db
        .connection()
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(error)?;
    pulso::backup::check_session(&tx)?;
    let (generation, revision, document) = state(&tx)?;
    let before_finance = finance::snapshot_in_transaction(&tx, today)?;
    if expected.is_some_and(|s| {
        s.generation != generation
            || s.revision != revision
            || s.finances.as_ref().is_some_and(|f| f != &before_finance)
    }) {
        return Err(
            "Los datos cambiaron mientras elegías el destino. Volvé a consultar el registro."
                .into(),
        );
    }
    let mut reviews = Vec::new();
    let (mode, updated, action, result, preview) = if name == "finance_action" {
        let action = finance_action(args, &id)?;
        availability::action(&pulso::profile::options(&tx)?, &action)?;
        let after = serde_json::to_value(finance::apply_in_transaction(
            &tx,
            today,
            action.clone(),
            &format!("pulso:{id}"),
        )?)
        .map_err(error)?;
        let summary = catalog::finance_label(action["type"].as_str().unwrap_or_default());
        let target = queries::financial_receipt_target(&action, &after);
        let mut preview = preview::finance(&action, &before_finance, &after, &document, today);
        preview["target"] = target.clone();
        let immediate = matches!(
            action["type"].as_str(),
            Some("createCustomer" | "createDomain")
        ) || (action["type"] == "createService" && action["mode"] == "none");
        (
            if immediate { "execute" } else { "confirm" },
            None,
            Some(action),
            json!({"message":summary,"target":target,"changed":true}),
            preview,
        )
    } else {
        // The newly chosen checklist and its first block share one revision and receipt.
        let mut scoped_args = args.clone();
        let base = if let Some(list) = new_list {
            let list_id = new_id(&tx)?;
            scoped_args["checklistId"] = json!(list_id);
            let next =
                workspace::change("create_checklist", list, &document, &list_id, today)?.document;
            reviews.extend(review::capture(
                &generation,
                "create_checklist",
                &list_id,
                list,
                &document,
                &next,
            ));
            next
        } else {
            document
        };
        let change = workspace::change(name, &scoped_args, &base, &id, today)?;
        let element_id = if name.starts_with("create_") || name == "add_block" {
            id.as_str()
        } else {
            args["id"].as_str().unwrap_or_default()
        };
        reviews.extend(review::capture(
            &generation,
            name,
            element_id,
            &scoped_args,
            &base,
            &change.document,
        ));
        if let Some(action) = &change.finance {
            finance::apply_in_transaction(&tx, today, action.clone(), &format!("pulso:{id}"))?;
        }
        let encoded = change.document.to_string();
        pulso::workspace::validate_current(&encoded)?;
        tx.execute("UPDATE workspace SET document=?1 WHERE id=1", [encoded])
            .map_err(error)?;
        finance::validate_project_links(&tx)?;
        (
            if change.confirm { "confirm" } else { "execute" },
            Some(change.document),
            change.finance,
            change.result,
            change.preview,
        )
    };
    tx.rollback().map_err(error)?;
    let op = Operation {
        generation,
        today: today.into(),
        revision,
        before_finance: action.as_ref().map(|_| before_finance),
        workspace: updated,
        finance: action,
        result,
    };
    db.connection()
        .execute(
            "INSERT INTO pulso_operations(id,payload) VALUES(?1,?2)",
            params![id, serde_json::to_string(&op).map_err(error)?],
        )
        .map_err(error)?;
    Ok(Prepared {
        mode: mode.into(),
        preview,
        payload: json!({"id":id}),
        reviews,
    })
}

/// Call only after the coordinator has authorized the prepared mode.
pub fn execute(
    db: &mut WorkspaceDb,
    prepared: &Value,
    request_id: &str,
    today: &str,
) -> Result<Value, String> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Token {
        id: String,
    }
    let token: Token =
        serde_json::from_value(prepared.clone()).map_err(|_| "La propuesta no es válida.")?;
    valid_day(today)?;
    if request_id.trim().is_empty() || request_id.len() > 256 {
        return Err("Identificador de operación inválido.".into());
    }
    db.check_identity()?;
    ensure_schema(db.connection())?;
    let tx = db
        .connection()
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(error)?;
    pulso::backup::check_session(&tx)?;
    let (encoded, prior_id, result): (String, Option<String>, Option<String>) = tx
        .query_row(
            "SELECT payload,request_id,result FROM pulso_operations WHERE id=?1",
            [&token.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(error)?
        .ok_or("La propuesta ya no está disponible.")?;
    let op: Operation = serde_json::from_str(&encoded).map_err(error)?;
    let (generation, revision, _) = state(&tx)?;
    if generation != op.generation {
        return Err("El espacio fue restaurado. Volvé a preparar la operación.".into());
    }
    if let Some(result) = result {
        if prior_id.as_deref() != Some(request_id) {
            return Err("La propuesta ya se ejecutó con otra solicitud.".into());
        }
        return serde_json::from_str(&result).map_err(error);
    }
    if tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pulso_operations WHERE request_id=?1)",
            [request_id],
            |r| r.get::<_, bool>(0),
        )
        .map_err(error)?
    {
        return Err("El identificador de solicitud ya corresponde a otra propuesta.".into());
    }
    if today != op.today || revision != op.revision {
        return Err(
            "El espacio cambió desde la propuesta. Revisá una propuesta actualizada.".into(),
        );
    }
    if let Some(expected) = &op.before_finance {
        if finance::snapshot_in_transaction(&tx, today)? != *expected {
            return Err(
                "Las cuentas cambiaron desde la propuesta. Revisá los importes actualizados."
                    .into(),
            );
        }
    }
    if let Some(action) = op.finance {
        availability::action(&pulso::profile::options(&tx)?, &action)?;
        finance::apply_in_transaction(&tx, today, action, &format!("pulso:{}", token.id))?;
    }
    let updated = op.workspace.is_some();
    if let Some(document) = op.workspace {
        let encoded = document.to_string();
        pulso::workspace::validate_current(&encoded)?;
        let changed = tx
            .execute(
                "UPDATE workspace SET document=?1,revision=revision+1 WHERE id=1 AND revision=?2",
                params![encoded, op.revision],
            )
            .map_err(error)?;
        if changed != 1 {
            return Err("Otra ventana guardó cambios en el espacio.".into());
        }
        finance::validate_project_links(&tx)?;
    }
    tx.execute(
        "UPDATE pulso_operations SET request_id=?1,result=?2 WHERE id=?3",
        params![request_id, op.result.to_string(), token.id],
    )
    .map_err(error)?;
    tx.commit().map_err(error)?;
    if updated {
        db.accept_committed_revision(op.revision + 1);
    }
    Ok(op.result)
}
