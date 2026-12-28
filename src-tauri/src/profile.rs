//! Local identity and workspace options. Device permissions never travel in this document.
use rusqlite::{params, Connection, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    pub name: String,
    pub finance: bool,
    pub clients: bool,
    pub billing: bool,
    pub domains: bool,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Welcome {
    Pending,
    Skipped,
    Completed,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub version: i64,
    pub generation: String,
    pub revision: i64,
    pub welcome: Welcome,
    pub options: Preferences,
}

fn validate(options: &Preferences) -> Result<(), String> {
    if options.name != options.name.trim()
        || options.name.chars().any(char::is_control)
        || options.name.encode_utf16().count() > 40
    {
        return Err("Revisá el nombre del perfil. Usá hasta 40 caracteres en una línea.".into());
    }
    if options.billing && !(options.clients && options.finance) {
        return Err("Cobros y servicios requiere Clientes y Finanzas.".into());
    }
    Ok(())
}

fn exists(db: &Connection) -> rusqlite::Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='workspace_profile')",
        [],
        |row| row.get(0),
    )
}

// Called before the empty workspace and the accounting tables are created. A valid old
// document with zero lists is still an existing profile.
pub(crate) fn initialize(tx: &Transaction<'_>, preserve: bool) -> Result<(), String> {
    if exists(tx).map_err(error)? {
        validate_backup(tx)?;
        // Before the first-run flow shipped, even a used profile could still be
        // pending. The receipt column marks the migration, including empty spaces.
        if !tx.query_row("SELECT EXISTS(SELECT 1 FROM pragma_table_info('workspace_profile') WHERE name='welcome_id')",[],|row| row.get::<_,bool>(0)).map_err(error)?
        {
            tx.execute_batch(
                "ALTER TABLE workspace_profile ADD COLUMN welcome_id TEXT;
                UPDATE workspace_profile SET welcome='skipped', revision=revision+1
                WHERE welcome='pending';",
            )
            .map_err(error)?;
        }
        return Ok(());
    }
    let old = preserve || tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM workspace) OR EXISTS(SELECT 1 FROM sqlite_schema WHERE name='finance_meta')",
        [],
        |row| row.get::<_,bool>(0),
    ).map_err(error)?;
    let options = Preferences {
        name: String::new(),
        finance: old,
        clients: old,
        billing: old,
        domains: old,
    };
    tx.execute_batch(
        "CREATE TABLE workspace_profile(
            id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL,
            revision INTEGER NOT NULL CHECK(revision>0), welcome TEXT NOT NULL,
            options TEXT NOT NULL CHECK(json_valid(options)), welcome_id TEXT
        ) STRICT;",
    )
    .map_err(error)?;
    tx.execute(
        "INSERT INTO workspace_profile(id,version,revision,welcome,options) VALUES(1,1,1,?1,?2)",
        params![
            if old { "skipped" } else { "pending" },
            serde_json::to_string(&options).map_err(error)?
        ],
    )
    .map_err(error)?;
    Ok(())
}

fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn decode(db: &Connection) -> Result<(i64, Welcome, Preferences), String> {
    let (version, revision, welcome, json): (i64, i64, String, String) = db
        .query_row(
            "SELECT version,revision,welcome,options FROM workspace_profile
         WHERE id=1 AND (SELECT count(*) FROM workspace_profile)=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .map_err(|_| "No se pudo leer el perfil local.")?;
    if version != 1 || !(1..=9_007_199_254_740_991).contains(&revision) {
        return Err("Esta versión no admite el formato del perfil.".into());
    }
    let welcome = match welcome.as_str() {
        "pending" => Welcome::Pending,
        "skipped" => Welcome::Skipped,
        "completed" => Welcome::Completed,
        _ => return Err("El estado de bienvenida del perfil no es válido.".into()),
    };
    let options =
        serde_json::from_str(&json).map_err(|_| "Las preferencias del perfil no son válidas.")?;
    validate(&options)?;
    Ok((revision, welcome, options))
}

pub(crate) fn validate_backup(db: &Connection) -> Result<(), String> {
    if exists(db).map_err(error)? {
        decode(db)?;
    }
    Ok(())
}

fn snapshot(db: &Connection) -> Result<Snapshot, String> {
    crate::backup::check_session(db)?;
    let generation = db
        .query_row(
            "SELECT generation FROM workspace_identity WHERE id=1",
            [],
            |row| row.get(0),
        )
        .map_err(error)?;
    let (revision, welcome, options) = decode(db)?;
    Ok(Snapshot {
        version: 1,
        generation,
        revision,
        welcome,
        options,
    })
}

/// Read the validated workspace choices using the caller's transaction.
pub fn options(db: &Connection) -> Result<Preferences, String> {
    Ok(decode(db)?.2)
}

pub fn read(db: &mut Connection) -> Result<Snapshot, String> {
    let tx = db.transaction().map_err(error)?;
    let current = snapshot(&tx)?;
    tx.commit().map_err(error)?;
    Ok(current)
}

pub fn save(
    db: &mut Connection,
    generation: &str,
    revision: i64,
    options: Preferences,
) -> Result<Snapshot, String> {
    validate(&options)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(error)?;
    let current = snapshot(&tx)?;
    if current.generation != generation || current.revision != revision {
        return Err("Otra ventana modificó el perfil. Revisá los cambios antes de guardar.".into());
    }
    if current.options != options {
        tx.execute(
            "UPDATE workspace_profile SET options=?1, revision=revision+1 WHERE id=1",
            [serde_json::to_string(&options).map_err(error)?],
        )
        .map_err(error)?;
    }
    let updated = snapshot(&tx)?;
    tx.commit().map_err(error)?;
    Ok(updated)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WelcomeCommit {
    pub generation: String,
    pub revision: i64,
    pub id: String,
    pub options: Preferences,
    pub skip: bool,
    pub document: Option<String>,
    pub original: Option<serde_json::Value>,
}

/// Returns false for a retry after a lost IPC response. The editor write shares
/// this transaction, so a receipt can never exist for a missing first task.
pub fn finish_welcome(tx: &Transaction<'_>, request: &WelcomeCommit) -> Result<bool, String> {
    validate(&request.options)?;
    if request.id.is_empty()
        || request.id.len() > 64
        || (request.skip && request.document.is_some())
    {
        return Err("Solicitud de bienvenida inválida.".into());
    }
    let current = snapshot(tx)?;
    if current.generation != request.generation {
        return Err("Cambió el espacio. Volvé a abrir Pulso.".into());
    }
    let status = if request.skip { "skipped" } else { "completed" };
    if current.welcome != Welcome::Pending {
        let same: bool = tx
            .query_row(
                "SELECT welcome_id IS ?1 AND welcome=?2 FROM workspace_profile WHERE id=1",
                params![request.id, status],
                |row| row.get(0),
            )
            .map_err(error)?;
        if same
            && current.revision.checked_sub(1) == Some(request.revision)
            && current.options == request.options
        {
            return Ok(false);
        }
    }
    if current.welcome != Welcome::Pending || request.revision != current.revision {
        return Err(
            "Otra ventana modificó el perfil. Revisá los cambios antes de continuar.".into(),
        );
    }
    if request.skip && current.options != request.options {
        return Err("Omitir debe conservar la configuración original.".into());
    }
    tx.execute("UPDATE workspace_profile SET welcome=?1,options=?2,welcome_id=?3,revision=revision+1 WHERE id=1",
        params![status,serde_json::to_string(&request.options).map_err(error)?,request.id]).map_err(error)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE workspace(id INTEGER PRIMARY KEY, revision INTEGER, document TEXT);",
        )
        .unwrap();
        crate::backup::ensure_workspace_identity(&db).unwrap();
        db
    }

    #[test]
    fn fresh_reopen_conflict_and_invalid_options() {
        let mut db = db();
        let tx = db.transaction().unwrap();
        initialize(&tx, false).unwrap();
        tx.commit().unwrap();
        let first = read(&mut db).unwrap();
        assert_eq!(first.welcome, Welcome::Pending);
        assert!(!first.options.finance);
        let mut next = first.options.clone();
        next.name = "Ana".into();
        next.finance = true;
        let saved = save(&mut db, &first.generation, 1, next.clone()).unwrap();
        assert_eq!(saved.revision, 2);
        assert!(save(&mut db, &first.generation, 1, first.options.clone()).is_err());
        assert!(save(&mut db, "other", 2, next.clone()).is_err());
        next.billing = true;
        assert!(save(&mut db, &first.generation, 2, next.clone()).is_err());
        next.clients = true;
        next.name = "x".repeat(41);
        assert!(save(&mut db, &first.generation, 2, next).is_err());
        let tx = db.transaction().unwrap();
        initialize(&tx, false).unwrap();
        tx.commit().unwrap();
        assert_eq!(read(&mut db).unwrap().options, saved.options);
    }

    #[test]
    fn migration_only_skips_pending_profiles_that_predate_the_welcome_flow() {
        let mut db = db();
        let tx = db.transaction().unwrap();
        initialize(&tx, false).unwrap();
        tx.commit().unwrap();
        let p = read(&mut db).unwrap();
        let mut options = p.options;
        options.name = "Ana".into();
        options.clients = true;
        let saved = save(&mut db, &p.generation, p.revision, options.clone()).unwrap();
        db.execute_batch("ALTER TABLE workspace_profile DROP COLUMN welcome_id;")
            .unwrap();
        for _ in 0..2 {
            let tx = db.transaction().unwrap();
            initialize(&tx, false).unwrap();
            tx.commit().unwrap();
            let next = read(&mut db).unwrap();
            assert_eq!(next.welcome, Welcome::Skipped);
            assert_eq!(next.revision, saved.revision + 1);
            assert_eq!(next.options, options);
        }
    }

    #[test]
    fn old_empty_workspace_keeps_access_without_inferring_a_name() {
        let mut db = db();
        db.execute("INSERT INTO workspace VALUES(1,9,'{}')", [])
            .unwrap();
        let tx = db.transaction().unwrap();
        initialize(&tx, false).unwrap();
        tx.commit().unwrap();
        let p = read(&mut db).unwrap();
        assert_eq!(p.welcome, Welcome::Skipped);
        assert!(p.options.billing && p.options.domains && p.options.name.is_empty());
        db.execute("UPDATE workspace_profile SET version=2", [])
            .unwrap();
        assert!(validate_backup(&db).is_err());
        assert!(initialize(&db.transaction().unwrap(), false).is_err());
    }
}
