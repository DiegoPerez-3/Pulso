#[cfg(test)]
mod account_tests;
mod accounts;
mod actions;
mod analysis;
#[cfg(test)]
mod analysis_tests;
mod currency;
mod dates;
mod movements;
pub use analysis::analyze;
mod initial;
#[cfg(test)]
mod initial_tests;
pub mod interchange;
mod legacy;
mod planning;
#[cfg(test)]
mod planning_tests;
mod professional;
#[cfg(test)]
mod professional_tests;
mod report;
mod schedule;
#[cfg(test)]
mod service_tests;
mod services;
#[cfg(test)]
mod tests;
mod validation;

use actions::Action;
use chrono::NaiveDate;
pub use initial::import_initial;
pub use report::FinanceData;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde_json::Value;
pub use services::validate_project_links;
pub use validation::validate_snapshot;

type LedgerResult<T> = Result<T, Box<dyn std::error::Error>>;

fn installed(db: &Connection) -> rusqlite::Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='finance_meta')",
        [],
        |r| r.get(0),
    )
}

fn migrate(db: &Connection) -> LedgerResult<()> {
    let version: i64 = db.query_row("SELECT version FROM finance_meta WHERE id=1", [], |r| {
        r.get(0)
    })?;
    if !(1..=11).contains(&version) {
        return Err("Esta versión de Pulso no puede abrir las cuentas guardadas.".into());
    }
    if version == 1 {
        db.execute_batch(include_str!("initial.sql"))?;
    }
    if version < 3 {
        db.execute_batch(include_str!("collection_modes.sql"))?;
    }
    if version < 4 {
        db.execute_batch(include_str!("services.sql"))?;
    }
    if version < 5 {
        db.execute_batch(include_str!("domain_tracking.sql"))?;
    }
    if version < 6 {
        db.execute_batch(include_str!("accounts.sql"))?;
        initial::recover_categories(db)?;
    }
    if version < 7 {
        db.execute_batch(include_str!("classification.sql"))?;
    }
    if version < 8 {
        db.execute_batch(include_str!("professional.sql"))?;
    }
    if version < 9 {
        db.execute_batch(include_str!("planning.sql"))?;
    }
    if version < 10 {
        db.execute_batch(include_str!("currency.sql"))?;
    }
    if version < 11 {
        db.execute_batch(include_str!("distribution.sql"))?;
        validation::validate_snapshot(db)?;
    }
    Ok(())
}

// Older backups can be inspected read-only, before the migration runs.
fn legacy_distribution(db: &Connection) -> LedgerResult<bool> {
    if db.query_row("SELECT version<11 FROM finance_meta WHERE id=1", [], |r| {
        r.get::<_, bool>(0)
    })? {
        return Ok(true);
    }
    Ok(db.query_row(
        "SELECT legacy_distribution FROM finance_meta WHERE id=1",
        [],
        |r| r.get(0),
    )?)
}

pub fn migrate_existing(db: &Connection) -> Result<(), String> {
    if db.is_autocommit() {
        return Err("La migración necesita una transacción activa.".into());
    }
    if installed(db).map_err(|e| e.to_string())? {
        migrate(db).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn initialize(db: &Connection, today: NaiveDate, seed_demo: bool) -> LedgerResult<()> {
    if !installed(db)? {
        db.execute_batch(include_str!("schema.sql"))?;
        db.execute("INSERT INTO finance_meta (id,version) VALUES (1,1)", [])?;
        migrate(db)?;
        if seed_demo {
            db.execute(
                "UPDATE finance_meta SET legacy_distribution=1 WHERE id=1",
                [],
            )?;
            schedule::seed(db, today)?;
        }
        return Ok(());
    }
    migrate(db)
}

pub fn initialize_empty_in_transaction(db: &Connection, today: &str) -> Result<(), String> {
    if db.is_autocommit() {
        return Err("La inicialización necesita una transacción activa.".into());
    }
    dates::parse(today)
        .and_then(|day| initialize(db, day, false))
        .map_err(|e| e.to_string())
}

pub fn initialize_empty(db: &mut Connection, today: &str) -> Result<(), String> {
    (|| -> LedgerResult<()> {
        let day = dates::parse(today)?;
        db.pragma_update(None, "foreign_keys", true)?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        crate::backup::check_session(&tx)?;
        crate::workspace::migrate_if_present(&tx)?;
        initialize(&tx, day, false)?;
        tx.commit()?;
        Ok(())
    })()
    .map_err(|e| e.to_string())
}

fn run(
    db: &mut Connection,
    today: &str,
    mutation: Option<(Action, &str)>,
    preview_workspace: Option<&str>,
) -> LedgerResult<FinanceData> {
    let today = dates::parse(today)?;
    db.pragma_update(None, "foreign_keys", true)?;
    // Acquire the writer lock before observing the billing cursor or the request
    // receipt. A second window always evaluates its intent against committed data.
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let data = run_transaction(&tx, today, mutation, preview_workspace)?;
    tx.commit()?;
    Ok(data)
}

fn run_transaction(
    tx: &rusqlite::Transaction<'_>,
    today: NaiveDate,
    mutation: Option<(Action, &str)>,
    preview_workspace: Option<&str>,
) -> LedgerResult<FinanceData> {
    crate::backup::check_session(tx)?;
    crate::workspace::migrate_if_present(tx)?;
    initialize(tx, today, true)?;
    schedule::generate(tx, today)?;
    if let Some((action, id)) = mutation {
        if id.trim().is_empty() || id.len() > 256 {
            return Err("Identificador de operación inválido.".into());
        }
        let prior: Option<String> = tx
            .query_row(
                "SELECT action FROM finance_requests WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .optional()?;
        match prior {
            Some(previous) if serde_json::from_str::<Action>(&previous)? != action => {
                return Err("La operación ya existe con otros datos.".into())
            }
            Some(_) => (),
            None => {
                if let Some(document) = preview_workspace {
                    crate::workspace::sync_preview(tx, document)?;
                }
                let encoded = serde_json::to_value(&action)?;
                let existing_create = if let (Some(id), Some(kind)) =
                    (encoded["id"].as_str(), encoded["type"].as_str())
                {
                    tx.query_row(
                        "SELECT action FROM finance_requests WHERE json_extract(action,'$.id')=?1
                        AND json_extract(action,'$.type')=?2 LIMIT 1",
                        params![id, kind],
                        |r| r.get::<_, String>(0),
                    )
                    .optional()?
                } else {
                    None
                };
                if let Some(prior) = existing_create {
                    if serde_json::from_str::<Action>(&prior)? != action {
                        return Err(
                            "Ese identificador ya se usó para crear un registro con otros datos."
                                .into(),
                        );
                    }
                } else {
                    actions::execute(tx, today, &action)?;
                }
                tx.execute(
                    "INSERT INTO finance_requests (id,action) VALUES (?1,?2)",
                    params![id, serde_json::to_string(&action)?],
                )?;
            }
        }
    }
    let data = report::snapshot(tx, today)?;
    Ok(data)
}

pub fn read(connection: &mut Connection, today: &str) -> Result<FinanceData, String> {
    run(connection, today, None, None).map_err(|e| e.to_string())
}

pub fn apply(
    connection: &mut Connection,
    today: &str,
    action: Value,
    request_id: &str,
) -> Result<FinanceData, String> {
    apply_preview(connection, today, action, request_id, None)
}

pub fn apply_preview(
    connection: &mut Connection,
    today: &str,
    action: Value,
    request_id: &str,
    workspace: Option<&str>,
) -> Result<FinanceData, String> {
    let action = serde_json::from_value(action)
        .map_err(|_| "Los datos de la operación no son válidos.".to_owned())?;
    run(connection, today, Some((action, request_id)), workspace).map_err(|e| e.to_string())
}

/// Agent orchestration owns the surrounding transaction so a user-confirmed
/// operation and its delivery receipt commit together.
pub fn apply_in_transaction(
    tx: &rusqlite::Transaction<'_>,
    today: &str,
    action: Value,
    request_id: &str,
) -> Result<FinanceData, String> {
    let action = serde_json::from_value(action)
        .map_err(|_| "Los datos de la operación no son válidos.".to_owned())?;
    let day = dates::parse(today).map_err(|e| e.to_string())?;
    run_transaction(tx, day, Some((action, request_id)), None).map_err(|e| e.to_string())
}

pub fn snapshot_in_transaction(tx: &Connection, today: &str) -> Result<Value, String> {
    dates::parse(today)
        .and_then(|day| report::snapshot(tx, day))
        .and_then(|data| Ok(serde_json::to_value(data)?))
        .map_err(|e| e.to_string())
}
