use pulso::finance;
use rusqlite::{Connection, OpenFlags};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, ffi::OsStr, io, path::Path, process::ExitCode};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    today: String,
    #[serde(default)]
    start_empty: bool,
    analysis: Option<Value>,
    export: Option<finance::interchange::Export>,
    csv: Option<[String; 2]>,
    action: Option<Value>,
    request_id: Option<String>,
    initial_import: Option<Value>,
    workspace: Option<Value>,
}

fn execute() -> Result<Value, String> {
    let database = env::args_os().nth(1).ok_or("Falta la base de la demo.")?;
    let request: Request =
        serde_json::from_reader(io::stdin().lock()).map_err(|_| "Solicitud de demo inválida.")?;
    if let Some(export) = request.export {
        use base64::{engine::general_purpose::STANDARD, Engine};
        return Ok(json!({"base64":STANDARD.encode(finance::interchange::export(&export)?)}));
    }
    if let Some([text, delimiter]) = request.csv {
        return Ok(json!(finance::interchange::parse_csv(&text, &delimiter)?));
    }
    let mut connection = Connection::open(database).map_err(|e| e.to_string())?;
    // Only initializes an unused demo profile. Never reset a populated file.
    if request.start_empty {
        finance::initialize_empty(&mut connection, &request.today)?;
    }
    let data = if let Some(payload) = request.initial_import {
        finance::import_initial(&mut connection, &request.today, payload)?
    } else {
        match request.action {
            Some(action) => finance::apply_preview(
                &mut connection,
                &request.today,
                action,
                request
                    .request_id
                    .as_deref()
                    .ok_or("Falta el identificador de la operación.")?,
                request.workspace.as_ref().map(Value::to_string).as_deref(),
            )?,
            None => finance::read(&mut connection, &request.today)?,
        }
    };
    let value = serde_json::to_value(data).map_err(|e| e.to_string())?;
    if let Some(query) = request.analysis {
        return finance::analyze(&value, query, true);
    }
    Ok(value)
}

// The development preview returns a full snapshot. The operator's import accepts
// only the confirmed workbook payload on stdin and prints counts after commit.
fn import_from_stdin(database: &Path) -> Result<Value, &'static str> {
    if database.as_os_str().is_empty() || database == Path::new(":memory:") {
        return Err("Indicá la ruta de un archivo SQLite en disco.");
    }
    let payload: Value = serde_json::from_reader(io::stdin().lock())
        .map_err(|_| "El contenido de la entrada debe ser JSON válido en UTF-8.")?;
    let count = |key: &str| {
        payload
            .get(key)
            .and_then(Value::as_array)
            .map(Vec::len)
            .ok_or("La carga debe contener las listas expenses e incomes.")
    };
    let expenses = count("expenses")?;
    let incomes = count("incomes")?;
    let mut db = Connection::open_with_flags(
        database,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
    )
    .map_err(|_| "No se pudo abrir la base SQLite indicada.")?;
    let (empty, workspace, finance_tables, backup, identity): (bool, bool, bool, bool, bool) = db.query_row(
        "SELECT NOT EXISTS(SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'),
                EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspace'),
                EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='finance_meta'),
                EXISTS(SELECT 1 FROM sqlite_schema WHERE name='weekora_backup_manifest'),
                EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspace_identity')",
        [],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?))
    ).map_err(|_| "No se pudo identificar la base SQLite.")?;
    if backup || !(empty || workspace || finance_tables) {
        return Err("Elegí la base de datos de trabajo de Pulso.");
    }
    if workspace {
        db.prepare("SELECT id, revision, document FROM workspace LIMIT 0")
            .map_err(|_| "La estructura del espacio de Pulso es incompatible.")?;
    }
    finance::validate_snapshot(&db).map_err(|_| "La estructura de las cuentas es incompatible.")?;
    if identity {
        // Bind the connection to the same generation checked by the app's import transaction.
        db.execute_batch("CREATE TEMP TABLE weekora_session AS SELECT id,generation FROM main.workspace_identity WHERE id=1;")
            .map_err(|_| "No se pudo identificar el espacio de Pulso.")?;
    }
    let today: String = db
        .query_row("SELECT date('now', 'localtime')", [], |row| row.get(0))
        .map_err(|_| "No se pudo leer la fecha local.")?;
    finance::import_initial(&mut db, &today, payload)
        .map_err(|_| "No se aplicó la carga inicial. Revisá las filas, los períodos y si la base ya tiene operaciones.")?;
    Ok(json!({ "gastos": expenses, "ingresos": incomes }))
}

fn inspect_copy(database: &Path) -> Result<Value, &'static str> {
    let copy =
        pulso::backup::inspect(database).map_err(|_| "No se pudo validar la copia de Pulso.")?;
    Ok(
        json!({"proyectos":copy.projects,"checklists":copy.checklists,"clientes":copy.customers,
        "gastos":copy.expenses,"ingresos":copy.incomes}),
    )
}

fn main() -> ExitCode {
    let mut arguments = env::args_os().skip(1);
    let mode = arguments.next();
    let import = mode.as_deref() == Some(OsStr::new("--importar-inicial"));
    if import || mode.as_deref() == Some(OsStr::new("--inspeccionar-copia")) {
        let result = match (arguments.next(), arguments.next(), import) {
            (Some(database), None, true) => import_from_stdin(Path::new(&database)),
            (Some(database), None, false) => inspect_copy(Path::new(&database)),
            _ => Err("Indicá una única ruta SQLite después del modo de operación."),
        };
        return match result {
            Ok(receipt) => {
                println!("{receipt}");
                ExitCode::SUCCESS
            }
            Err(message) => {
                eprintln!("{message}");
                ExitCode::FAILURE
            }
        };
    }
    let response = execute().unwrap_or_else(|message| json!({ "error": message }));
    println!("{response}");
    ExitCode::SUCCESS
}
