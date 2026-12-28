//! A portable SQLite snapshot and machine-local backup preferences.
use chrono::NaiveDate;
use rusqlite::{
    backup::{Backup, StepResult},
    Connection, OpenFlags, OptionalExtension, TransactionBehavior,
};
use serde::Serialize;
use std::{
    error::Error,
    ffi::OsString,
    fs, io,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

type Operation<T> = Result<T, Box<dyn Error>>;
const FILE_NAME: &str = "pulso-backup.sqlite3";
const SETTINGS_FILE: &str = "backup-preferences.sqlite3";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    pub folder: Option<String>,
    pub last_backup_day: Option<String>,
    pub file_name: &'static str,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupPreview {
    pub snapshot_id: String,
    pub projects: usize,
    pub checklists: usize,
    pub customers: usize,
    pub expenses: usize,
    pub incomes: usize,
}

pub fn ensure_workspace_identity(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS workspace_identity (
            id INTEGER PRIMARY KEY CHECK(id=1), generation TEXT NOT NULL
         ) STRICT;
         INSERT OR IGNORE INTO workspace_identity(id,generation) VALUES(1,lower(hex(randomblob(16))));"
    )
}

// Desktop connections remember which restored generation their user last saw.
// The preview engine also uses this module, but has no desktop session. Call
// inside the writer transaction (or the preferences lock shared with restore).
pub fn check_session(db: &Connection) -> Result<(), String> {
    let desktop: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM temp.sqlite_schema WHERE type='table' AND name='weekora_session')",
            [],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if desktop {
        let valid: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM temp.weekora_session s
                 JOIN main.workspace_identity i ON i.id=s.id AND i.generation=s.generation WHERE i.id=1)",
                [],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if !valid {
            return Err("Otra ventana restauró una copia. Cerrá y volvé a abrir este espacio antes de realizar cambios.".to_owned());
        }
    }
    Ok(())
}

fn db_path(db: &Connection) -> Operation<PathBuf> {
    let path = db
        .path()
        .filter(|s| !s.is_empty())
        .ok_or("La base local no tiene una ruta en disco.")?;
    Ok(fs::canonicalize(path)?)
}

fn preferences(db: &Connection) -> Operation<Connection> {
    let file = db_path(db)?.with_file_name(SETTINGS_FILE);
    let settings = Connection::open(file)?;
    settings.busy_timeout(Duration::from_secs(5))?;
    settings.execute_batch(
        "PRAGMA synchronous=FULL;
         CREATE TABLE IF NOT EXISTS backup_settings (
           id INTEGER PRIMARY KEY CHECK(id=1),
           folder TEXT, last_day TEXT, stage_id TEXT NOT NULL
         ) STRICT;
         INSERT OR IGNORE INTO backup_settings(id,stage_id) VALUES(1,lower(hex(randomblob(16))));",
    )?;
    Ok(settings)
}

fn read_status(settings: &Connection) -> Operation<BackupStatus> {
    Ok(settings.query_row(
        "SELECT folder,last_day FROM backup_settings WHERE id=1",
        [],
        |r| {
            Ok(BackupStatus {
                folder: r.get(0)?,
                last_backup_day: r.get(1)?,
                file_name: FILE_NAME,
            })
        },
    )?)
}

pub fn status(db: &Connection) -> Result<BackupStatus, String> {
    preferences(db)
        .and_then(|s| read_status(&s))
        .map_err(|e| e.to_string())
}

pub fn configure(db: &mut Connection, folder: &Path) -> Result<BackupStatus, String> {
    configure_folder(db, folder).map_err(|e| e.to_string())
}

fn configure_folder(db: &Connection, folder: &Path) -> Operation<BackupStatus> {
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("Elegí una carpeta existente para la copia.".into());
    }
    let folder = folder
        .to_str()
        .ok_or("La ruta de la carpeta no es válida.")?;
    let mut settings = preferences(db)?;
    let tx = settings.transaction_with_behavior(TransactionBehavior::Immediate)?;
    check_session(db)?;
    tx.execute(
        "UPDATE backup_settings SET last_day=CASE WHEN folder=?1 THEN last_day END,
             folder=?1 WHERE id=1",
        [folder],
    )?;
    let info = read_status(&tx)?;
    tx.commit()?;
    Ok(info)
}

// A stable, installation-specific temp name lets the next attempt clean an
// interrupted copy. The preferences transaction serializes users of this name.
struct StagingFile(PathBuf);
impl StagingFile {
    fn new(folder: &Path, settings: &Connection, label: &str) -> Operation<Self> {
        let id: String =
            settings.query_row("SELECT stage_id FROM backup_settings WHERE id=1", [], |r| {
                r.get(0)
            })?;
        if id.len() != 32 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
            return Err("El identificador local de copias no es válido.".into());
        }
        let file = Self(folder.join(format!(".weekora-{label}-{id}.tmp")));
        file.remove_remnants()?;
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&file.0)?;
        Ok(file)
    }
    fn remove_remnants(&self) -> io::Result<()> {
        for suffix in ["-journal", "-wal", "-shm", ""] {
            if let Err(err) = fs::remove_file(suffixed(&self.0, suffix)) {
                if err.kind() != io::ErrorKind::NotFound {
                    return Err(err);
                }
            }
        }
        Ok(())
    }
}
impl Drop for StagingFile {
    fn drop(&mut self) {
        let _ = self.remove_remnants();
    }
}
fn suffixed(path: &Path, suffix: &str) -> PathBuf {
    let mut name = OsString::from(path);
    name.push(suffix);
    name.into()
}

#[cfg(windows)]
fn publish(stage: &Path, target: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };
    // Canonical parent supplies the extended-length Windows path and ensures
    // both names are on the same filesystem. The destination need not exist.
    let folder = fs::canonicalize(stage.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
    let wide = |p: &Path| -> io::Result<Vec<u16>> {
        Ok(folder
            .join(p.file_name().ok_or(io::ErrorKind::InvalidInput)?)
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect())
    };
    let src = wide(stage)?;
    let dst = wide(target)?;
    // SAFETY: both vectors are independently owned, NUL-terminated UTF-16 names
    // and remain allocated throughout this synchronous system call.
    let success = unsafe {
        MoveFileExW(
            src.as_ptr(),
            dst.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if success == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}
#[cfg(not(windows))]
fn publish(stage: &Path, target: &Path) -> io::Result<()> {
    fs::rename(stage, target)?;
    fs::File::open(target.parent().ok_or(io::ErrorKind::InvalidInput)?)?.sync_all()
}

fn copy_pages(source: &Connection, destination: &mut Connection) -> Operation<()> {
    let copy = Backup::new(source, destination)?;
    let timeout = Instant::now() + Duration::from_secs(5);
    loop {
        match copy.step(-1)? {
            StepResult::Done => return Ok(()),
            StepResult::More => continue,
            StepResult::Busy | StepResult::Locked if Instant::now() < timeout => {
                std::thread::sleep(Duration::from_millis(40))
            }
            _ => return Err("La base está en uso. Volvé a intentar la operación.".into()),
        }
    }
}

fn read_only(file: &Path) -> Operation<Connection> {
    let source = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    source.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;")?;
    Ok(source)
}

fn verify(db: &Connection) -> Operation<BackupPreview> {
    db.pragma_update(None, "trusted_schema", false)?;
    let bad: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type IN ('trigger','view') OR lower(sql) LIKE 'create virtual table%')",
        [], |r|r.get(0))?;
    if bad {
        return Err("La copia contiene un esquema que esta versión de Pulso no admite.".into());
    }
    let manifest: Option<(i64, String)> = db
        .query_row(
            "SELECT version,snapshot_id FROM weekora_backup_manifest
         WHERE id=1 AND application='ar.deltanube.personalworkspace'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|_| "El archivo no es una copia compatible de Pulso.")?;
    let Some((1 | 2, snapshot_id)) = manifest else {
        return Err("Esta versión no admite el formato de la copia.".into());
    };
    if snapshot_id.len() != 32 || !snapshot_id.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("El identificador de la copia no es válido.".into());
    }
    let check: String = db.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    if check != "ok" {
        return Err("La copia no pasó la verificación de integridad de SQLite.".into());
    }
    if db.prepare("PRAGMA foreign_key_check")?.exists([])? {
        return Err("La copia contiene referencias de datos incompletas.".into());
    }
    let row: Option<(i64, String)> = db
        .query_row(
            "SELECT revision,document FROM workspace WHERE id=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let (projects, checklists) = if let Some((revision, document)) = row {
        if revision < 1 {
            return Err("La revisión del espacio guardado es inválida.".into());
        }
        crate::workspace::counts(&document)?
    } else {
        (0, 0)
    };
    crate::profile::validate_backup(db)?;
    crate::finance::validate_snapshot(db)?;
    let mut preview = BackupPreview {
        snapshot_id,
        projects,
        checklists,
        customers: 0,
        expenses: 0,
        incomes: 0,
    };
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='finance_meta')",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        (preview.customers, preview.expenses, preview.incomes) = db.query_row(
            "SELECT (SELECT count(*) FROM finance_customers),(SELECT count(*) FROM finance_expenses),(SELECT count(*) FROM finance_incomes)",
            [], |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
    }
    Ok(preview)
}

pub fn inspect(file: &Path) -> Result<BackupPreview, String> {
    read_only(file)
        .and_then(|db| verify(&db))
        .map_err(|e| e.to_string())
}

pub fn run(db: &mut Connection, today: &str, force: bool) -> Result<BackupStatus, String> {
    create_snapshot(db, today, force).map_err(|e| e.to_string())
}

fn create_snapshot(db: &Connection, today: &str, force: bool) -> Operation<BackupStatus> {
    let date = NaiveDate::parse_from_str(today, "%Y-%m-%d")?;
    if today != date.format("%Y-%m-%d").to_string() {
        return Err("La fecha local no es válida.".into());
    }
    let mut settings = preferences(db)?;
    let tx = settings.transaction_with_behavior(TransactionBehavior::Immediate)?;
    check_session(db)?;
    let current = read_status(&tx)?;
    let Some(folder) = &current.folder else {
        return if force {
            Err("Elegí primero una carpeta de copias.".into())
        } else {
            Ok(current)
        };
    };
    let folder = Path::new(folder);
    let target = folder.join(FILE_NAME);
    if !force && current.last_backup_day.as_deref() == Some(today) && target.is_file() {
        return Ok(current);
    }
    if !folder.is_dir() {
        return Err("La carpeta de copias no está disponible.".into());
    }
    if target.exists() && fs::canonicalize(&target)? == db_path(db)? {
        return Err("La copia y la base que estás usando deben ser archivos distintos.".into());
    }
    for suffix in ["-wal", "-shm", "-journal"] {
        if suffixed(&target, suffix).try_exists()? {
            return Err(
                "La copia de destino está abierta en SQLite. Cerrala y volvé a intentar.".into(),
            );
        }
    }
    let stage = StagingFile::new(folder, &tx, "backup")?;
    {
        let mut tmp = Connection::open(&stage.0)?;
        copy_pages(db, &mut tmp)?;
        // The published artifact is always standalone, even if the live
        // database uses WAL. No journal/SHM companion is needed on the other PC.
        tmp.execute_batch("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;
                CREATE TABLE weekora_backup_manifest(
                    id INTEGER PRIMARY KEY CHECK(id=1), application TEXT NOT NULL,
                    version INTEGER NOT NULL, snapshot_id TEXT NOT NULL
                ) STRICT;
                INSERT INTO weekora_backup_manifest VALUES(1,'ar.deltanube.personalworkspace',2,lower(hex(randomblob(16))));")?;
        verify(&tmp)?;
        tmp.close().map_err(|(_, err)| err)?;
    }
    fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(&stage.0)?
        .sync_all()?;
    // Same-directory replacement. Never unlink the previous copy first.
    publish(&stage.0, &target)?;
    tx.execute("UPDATE backup_settings SET last_day=?1 WHERE id=1", [today])?;
    let info = read_status(&tx)?;
    tx.commit()?;
    Ok(info)
}

pub fn restore_checked(
    db: &mut Connection,
    file: &Path,
    snapshot_id: &str,
) -> Result<BackupStatus, String> {
    restore_snapshot(db, file, snapshot_id).map_err(|e| e.to_string())
}

fn restore_snapshot(
    db: &mut Connection,
    file: &Path,
    snapshot_id: &str,
) -> Operation<BackupStatus> {
    let live = db_path(db)?;
    if fs::canonicalize(file)? == live {
        return Err("Elegí una copia diferente de la base que está abierta.".into());
    }
    let mut settings = preferences(db)?;
    let tx = settings.transaction_with_behavior(TransactionBehavior::Immediate)?;
    check_session(db)?;
    let stage = StagingFile::new(
        live.parent()
            .ok_or("No se pudo identificar la carpeta del perfil.")?,
        &tx,
        "restore",
    )?;
    let mut staged = Connection::open(&stage.0)?;
    copy_pages(&read_only(file)?, &mut staged)?;
    let staged_preview = verify(&staged)?;
    if staged_preview.snapshot_id != snapshot_id {
        return Err(
            "La copia cambió desde la vista previa. Volvé a elegirla para revisar su contenido."
                .into(),
        );
    }
    staged.execute_batch("PRAGMA journal_mode=DELETE; PRAGMA foreign_keys=ON;")?;
    let migration = staged.transaction_with_behavior(TransactionBehavior::Immediate)?;
    migration.execute("DROP TABLE weekora_backup_manifest", [])?;
    crate::profile::initialize(&migration, true)?;
    migration.execute(
        "UPDATE workspace_profile SET welcome='skipped' WHERE welcome='pending'",
        [],
    )?;
    let today = crate::workspace::local_day(&migration)?;
    crate::workspace::migrate_profile(&migration, Some(&today))?;
    crate::finance::validate_snapshot(&migration)?;
    ensure_workspace_identity(&migration)?;
    migration.execute(
        "UPDATE workspace_identity SET generation=lower(hex(randomblob(16))) WHERE id=1",
        [],
    )?;
    migration.commit()?;
    let info = read_status(&tx)?;
    // SQLite owns the destination write transaction (and WAL). Failure or
    // interruption rolls it back; already-open OS file handles stay valid.
    copy_pages(&staged, db)?;
    Ok(info)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn restore(db: &mut Connection, file: &Path) -> Result<BackupStatus, String> {
        let preview = inspect(file)?;
        restore_checked(db, file, &preview.snapshot_id)
    }

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let nonce: String = Connection::open_in_memory()
                .unwrap()
                .query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))
                .unwrap();
            let dir = std::env::temp_dir().join(format!("weekora-backup-test-{nonce}"));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
        fn folder(&self, name: &str) -> PathBuf {
            let path = self.0.join(name);
            fs::create_dir(&path).unwrap();
            path
        }
        fn db(&self, name: &str, title: &str) -> Connection {
            let db = Connection::open(self.folder(name).join("workspace.sqlite3")).unwrap();
            db.execute_batch(
                "PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
                CREATE TABLE workspace(id INTEGER PRIMARY KEY, revision INTEGER, document TEXT);",
            )
            .unwrap();
            let document = json!({
                "version":2,"theme":"mineral","lastProject":"project","lastChecklist":"list",
                "groups":[],"ungroupedCollapsed":false,
                "projects":[{"id":"project","name":title,"status":"Pausado","color":"ice"}],
                "checklists":[{"id":"list","projectId":"project","name":"Checklist","color":"ice","loose":[],
                    "sections":[{"id":"s","title":"Pendientes","blocks":[
                        {"id":"p","kind":"paragraph","text":"Orden original","done":false},
                        {"id":"t","kind":"task","text":"Completar","done":true}
                    ]}]}]
            });
            db.execute(
                "INSERT INTO workspace VALUES(1,9,?1)",
                [document.to_string()],
            )
            .unwrap();
            ensure_workspace_identity(&db).unwrap();
            db
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn revision(db: &Connection) -> i64 {
        db.query_row("SELECT revision FROM workspace", [], |r| r.get(0))
            .unwrap()
    }
    fn text(db: &Connection, sql: &str) -> String {
        db.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn profile_survives_restore_and_invalid_profile_never_replaces_live_data() {
        let f = Fixture::new();
        let mut db = f.db("source", "Origen");
        let folder = f.folder("copies");
        configure(&mut db, &folder).unwrap();
        let tx = db.transaction().unwrap();
        crate::profile::initialize(&tx, true).unwrap();
        tx.commit().unwrap();
        let before = crate::profile::read(&mut db).unwrap();
        let mut options = before.options;
        options.name = "Martina".into();
        options.domains = false;
        crate::profile::save(
            &mut db,
            &before.generation,
            before.revision,
            options.clone(),
        )
        .unwrap();
        assert_eq!(revision(&db), 9);
        create_snapshot(&db, "2026-12-26", true).unwrap();
        let file = folder.join(FILE_NAME);
        let mut dest = f.db("dest", "Otro");
        restore(&mut dest, &file).unwrap();
        let restored = crate::profile::read(&mut dest).unwrap();
        assert_eq!(restored.options, options);
        assert_ne!(restored.generation, before.generation);
        Connection::open(&file)
            .unwrap()
            .execute("UPDATE workspace_profile SET version=99", [])
            .unwrap();
        assert!(restore(&mut dest, &file).is_err());
        assert_eq!(crate::profile::read(&mut dest).unwrap().options, options);
    }

    #[test]
    fn daily_snapshot_includes_committed_wal_and_replaces_only_once() {
        let f = Fixture::new();
        let mut db = f.db("live", "Con WAL");
        let folder = f.folder("copies");
        configure(&mut db, &folder).unwrap();
        let target = folder.join(FILE_NAME);
        let day = "2026-11-07";
        // The second connection has a transaction in WAL. The copy must see
        // the committed revision (9), never its uncommitted revision (10).
        let writer = Connection::open(db_path(&db).unwrap()).unwrap();
        writer
            .execute_batch("BEGIN IMMEDIATE; UPDATE workspace SET revision=10;")
            .unwrap();
        assert_eq!(
            Some(day),
            run(&mut db, day, false).unwrap().last_backup_day.as_deref()
        );
        assert_eq!(revision(&read_only(&target).unwrap()), 9);
        writer.execute_batch("COMMIT").unwrap();
        assert_eq!(inspect(&target).unwrap().projects, 1);
        let first = fs::read(&target).unwrap();
        run(&mut db, day, false).unwrap();
        assert_eq!(fs::read(&target).unwrap(), first);
        run(&mut db, "2026-11-08", false).unwrap();
        assert_eq!(revision(&read_only(&target).unwrap()), 10);
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
        assert_eq!(
            text(&read_only(&target).unwrap(), "PRAGMA journal_mode"),
            "delete"
        );
    }

    #[test]
    fn rejected_snapshot_and_unavailable_destination_preserve_last_good_file() {
        let f = Fixture::new();
        let mut db = f.db("live", "Original");
        let folder = f.folder("copies");
        configure(&mut db, &folder).unwrap();
        run(&mut db, "2026-11-07", false).unwrap();
        let target = folder.join(FILE_NAME);
        let before = fs::read(&target).unwrap();
        db.execute("UPDATE workspace SET document='{}'", [])
            .unwrap();
        assert!(run(&mut db, "2026-11-08", false).is_err());
        assert_eq!(fs::read(&target).unwrap(), before);
        assert_eq!(
            status(&db).unwrap().last_backup_day.as_deref(),
            Some("2026-11-07")
        );
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
        let elsewhere = f.0.join("disconnected");
        fs::rename(&folder, &elsewhere).unwrap();
        assert!(run(&mut db, "2026-11-08", false).is_err());
        assert_eq!(fs::read(elsewhere.join(FILE_NAME)).unwrap(), before);
    }

    #[test]
    fn neutral_opening_preserves_each_contributor_surplus_and_installments_after_restore() {
        use crate::finance;
        let f = Fixture::new();
        let day = "2026-11-07";
        let mut src = f.db("opening", "Estudio");
        let book = json!({"expenses":[
            {"description":"Material","advancedBy":"Vera","amountCents":4100,"paidOn":"2026-10-02"},
            {"description":"Viaje","advancedBy":"Leo","amountCents":1900,"paidOn":"2026-10-01"}
        ], "incomes":[
            {"customerName":"A","firstPaidOn":"2026-10-05","amountCents":3000,"collectionMode":"once"},
            {"customerName":"B","firstPaidOn":"2026-10-06","amountCents":7001,"monthlyCents":7001,
             "paidThrough":"2026-10","nextDueDate":"2026-11-10"}
        ]});
        let imported = finance::import_initial(&mut src, day, book).unwrap();
        let expected = serde_json::to_value(imported).unwrap();
        assert_eq!(expected["legacyDistribution"], false);
        let second = &expected["incomes"][1];
        assert_eq!(
            second["allocations"],
            json!([
                {"person":"Vera","amountCents":1100,"expenseId":"initial-expense-1"},
                {"person":"Leo","amountCents":1900,"expenseId":"initial-expense-2"}
            ])
        );
        assert_eq!(second["firstShareCents"], 0);
        assert_eq!(second["secondShareCents"], 0);
        assert!(!expected["installments"].as_array().unwrap().is_empty());
        let copies = f.folder("copies");
        configure(&mut src, &copies).unwrap();
        run(&mut src, day, true).unwrap();
        let file = copies.join(FILE_NAME);
        let mut dest = f.db("other", "Destino");
        restore(&mut dest, &file).unwrap();
        let mut restored = Connection::open(db_path(&dest).unwrap()).unwrap();
        for _ in 0..2 {
            assert_eq!(
                serde_json::to_value(finance::read(&mut restored, day).unwrap()).unwrap(),
                expected
            );
        }
        Connection::open(&file)
            .unwrap()
            .execute(
                "UPDATE finance_initial_incomes SET unassigned_cents=4000 WHERE source_row=2",
                [],
            )
            .unwrap();
        assert!(inspect(&file).is_err());
    }

    #[test]
    fn restores_full_snapshot_to_live_wal_with_fresh_generation_and_local_preferences() {
        let f = Fixture::new();
        let mut src = f.db("source", "Proyecto restaurado");
        let original_data = crate::finance::read(&mut src, "2026-11-07").unwrap();
        let src_generation = text(&src, "SELECT generation FROM workspace_identity");
        let copies = f.folder("copies");
        configure(&mut src, &copies).unwrap();
        run(&mut src, "2026-11-07", true).unwrap();
        let target = copies.join(FILE_NAME);
        let preview = inspect(&target).unwrap();
        assert_eq!(preview.snapshot_id.len(), 32);
        assert_eq!(preview.checklists, 1);
        assert_eq!(
            (
                preview.projects,
                preview.customers,
                preview.expenses,
                preview.incomes
            ),
            (1, 2, 2, 1)
        );
        let mut dest = f.db("destination", "Proyecto previo");
        let dest_path = db_path(&dest).unwrap();
        let mut other = Connection::open(&dest_path).unwrap();
        other.execute_batch(
            "CREATE TEMP TABLE weekora_session AS SELECT id,generation FROM main.workspace_identity;"
        ).unwrap();
        let prior_folder = f.folder("local-copies");
        configure(&mut dest, &prior_folder).unwrap();
        let old_generation = text(&dest, "SELECT generation FROM workspace_identity");
        let legacy_target = copies.join("weekora-backup.sqlite3");
        fs::copy(&target, &legacy_target).unwrap();
        let restored = restore(&mut dest, &legacy_target).unwrap();
        assert_eq!(restored.folder.as_deref(), prior_folder.to_str());
        let live_generation = text(&dest, "SELECT generation FROM workspace_identity");
        assert_ne!(src_generation, live_generation);
        assert_ne!(old_generation, live_generation);
        assert!(check_session(&other).is_err());
        assert!(configure(&mut other, &copies).is_err());
        assert!(run(&mut other, "2026-11-08", true).is_err());
        assert!(restore(&mut other, &target).is_err());
        assert_eq!(
            text(&dest, "SELECT document FROM workspace"),
            text(&src, "SELECT document FROM workspace")
        );
        let result = crate::finance::read(&mut dest, "2026-11-07").unwrap();
        assert_eq!(
            serde_json::to_value(original_data).unwrap(),
            serde_json::to_value(result).unwrap()
        );
        assert!(!dest
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='weekora_backup_manifest')",
                [],
                |r| r.get::<_, bool>(0)
            )
            .unwrap());
        drop(dest);
        let reopened = Connection::open(dest_path).unwrap();
        assert_eq!(
            text(&reopened, "SELECT generation FROM workspace_identity"),
            live_generation
        );
        assert_eq!(text(&reopened, "PRAGMA integrity_check"), "ok");
        assert_eq!(
            status(&reopened).unwrap().folder.as_deref(),
            prior_folder.to_str()
        );
    }

    #[test]
    fn v5_receipts_open_balances_and_transfers_survive_two_restores() {
        use crate::finance;
        const DAY: &str = "2026-05-11";
        let f = Fixture::new();
        let mut src = f.db("before", "Antes");
        let copies = f.folder("old");
        configure(&mut src, &copies).unwrap();
        src.execute_batch(include_str!("finance/schema.sql"))
            .unwrap();
        src.execute("INSERT INTO finance_meta VALUES(1,1)", [])
            .unwrap();
        for ddl in [
            include_str!("finance/initial.sql"),
            include_str!("finance/collection_modes.sql"),
            include_str!("finance/services.sql"),
            include_str!("finance/domain_tracking.sql"),
        ] {
            src.execute_batch(ddl).unwrap();
        }
        src.execute_batch("UPDATE workspace SET document=json_set(document,'$.projects[0].status','En mantenimiento');
            INSERT INTO finance_domains VALUES('site','taller.example','Antes','2026-10-10',12,'project',0);
            INSERT INTO finance_customers VALUES('client','Cliente');
            INSERT INTO finance_services(id,customer_id,project_id,mode,amount_cents) VALUES('service','client','project','oneoff',10000);
            INSERT INTO finance_incomes VALUES(19,'receipt','service','Ingreso','2026-05-03',10000);
            INSERT INTO finance_installments VALUES('bill','service','2026-04','2026-04-10',10000,'receipt');
            INSERT INTO finance_expenses VALUES(8,'advance','Gasto','2026-03-02',6000);").unwrap();
        let action = json!({"type":"createExpense","id":"advance","description":"Gasto","paidOn":"2026-03-02","amountCents":6000});
        src.execute(
            "INSERT INTO finance_requests VALUES('original',?1)",
            [action.to_string()],
        )
        .unwrap();
        run(&mut src, DAY, true).unwrap();
        let file = copies.join(FILE_NAME);
        let original = fs::read(&file).unwrap();
        let mut dest = f.db("migrated", "Destino");
        restore(&mut dest, &file).unwrap();
        assert_eq!(fs::read(&file).unwrap(), original);
        let migrated = serde_json::to_value(finance::read(&mut dest, DAY).unwrap()).unwrap();
        assert_eq!(
            text(
                &dest,
                "SELECT json_extract(document,'$.projects[0].status') FROM workspace"
            ),
            "En mantenimiento"
        );
        assert_eq!(migrated["services"][0]["projectId"], "project");
        assert_eq!(migrated["domains"][0]["projectId"], "project");
        assert_eq!(migrated["domains"][0]["dueDate"], "2026-10-10");
        assert_eq!(migrated["incomes"][0]["id"], "receipt");
        assert_eq!(migrated["installments"][0]["incomeId"], "receipt");
        assert_eq!(migrated["legacyDistribution"], true);
        assert_eq!(migrated["expenses"][0]["advancedBy"], "Participante A");
        assert_eq!(migrated["incomes"][0]["recoveredCents"], 6000);
        assert_eq!(migrated["incomes"][0]["firstShareCents"], 2000);
        assert_eq!(migrated["incomes"][0]["secondShareCents"], 2000);
        assert!(migrated["incomes"][0]["accountId"].is_null());
        assert_eq!(
            serde_json::to_value(finance::apply(&mut dest, DAY, action, "original").unwrap())
                .unwrap(),
            migrated
        );
        for (n,a) in [
            json!({"type":"setOpening","spaceId":"company","currency":"ARS","accountId":"company:general","openingOn":"2026-05-03","openingCents":10000}),
            json!({"type":"createAccount","spaceId":"company","currency":"ARS","kind":"bank","name":"Banco","id":"bank"}),
            json!({"type":"createTransfer","spaceId":"company","currency":"ARS","accountId":"company:general","destinationAccountId":"bank","description":"Pasaje","paidOn":DAY,"amountCents":5000,"id":"move"})
        ].into_iter().enumerate(){
            finance::apply(&mut dest,DAY,a,&format!("after-{n}")).unwrap();
        }
        let expected = serde_json::to_value(finance::read(&mut dest, DAY).unwrap()).unwrap();
        assert_eq!(expected["accounts"][1]["balanceCents"], 5000);
        let updated = f.folder("new");
        configure(&mut dest, &updated).unwrap();
        run(&mut dest, DAY, true).unwrap();
        let file = updated.join(FILE_NAME);
        let mut target = f.db("second", "Final");
        restore(&mut target, &file).unwrap();
        let path = db_path(&target).unwrap();
        drop(target);
        let mut reopened = Connection::open(path).unwrap();
        assert_eq!(
            serde_json::to_value(finance::read(&mut reopened, DAY).unwrap()).unwrap(),
            expected
        );
        assert_eq!(
            text(
                &reopened,
                "SELECT json_extract(document,'$.projects[0].status') FROM workspace"
            ),
            "En mantenimiento"
        );
        let damaged = Connection::open(&file).unwrap();
        damaged
            .execute("UPDATE finance_transfers SET paid_on='2026-02-30'", [])
            .unwrap();
        drop(damaged);
        assert!(inspect(&file).is_err());
        assert!(restore(&mut reopened, &file).is_err());
        assert_eq!(
            serde_json::to_value(finance::read(&mut reopened, DAY).unwrap()).unwrap(),
            expected
        );
    }

    #[test]
    fn old_copy_is_previewed_without_writes_and_only_its_restored_copy_is_upgraded() {
        let f = Fixture::new();
        let mut source = f.db("legacy", "Original");
        let old = json!({"version":1,"theme":"mineral","lastProject":"p1","projects":[
            {"id":"p1","name":"Original","status":"Pausado","color":"ice","group":"Clientes",
            "loose":[{"id":"n","kind":"paragraph","text":"Texto original","done":false}],
            "sections":[{"id":"s","title":"Entrega","blocks":[{"id":"t","kind":"task","text":"Listo","done":true}]}]}
        ]});
        source
            .execute("UPDATE workspace SET document=?1", [old.to_string()])
            .unwrap();
        let copies = f.folder("copies");
        configure(&mut source, &copies).unwrap();
        run(&mut source, "2026-11-07", true).unwrap();
        let file = copies.join(FILE_NAME);
        // Build the exact manifest and ledger versions written by the preceding release.
        {
            let mut db = Connection::open(&file).unwrap();
            let tx = db.transaction().unwrap();
            tx.execute("UPDATE weekora_backup_manifest SET version=1", [])
                .unwrap();
            tx.execute_batch(include_str!("finance/schema.sql"))
                .unwrap();
            tx.execute("INSERT INTO finance_meta VALUES(1,2)", [])
                .unwrap();
            tx.execute_batch(include_str!("finance/initial.sql"))
                .unwrap();
            tx.execute_batch(include_str!("finance/collection_modes.sql"))
                .unwrap();
            tx.execute("INSERT INTO finance_expenses(id,description,paid_on,amount_cents) VALUES('old','Prueba','2025-11-01',1789)",[]).unwrap();
            tx.commit().unwrap();
        }
        let bytes = fs::read(&file).unwrap();
        let preview = inspect(&file).unwrap();
        assert_eq!(
            (preview.projects, preview.checklists, preview.expenses),
            (1, 1, 1)
        );
        let mut dest = f.db("new", "Anterior");
        restore_checked(&mut dest, &file, &preview.snapshot_id).unwrap();
        assert_eq!(bytes, fs::read(&file).unwrap());
        let ws: serde_json::Value =
            serde_json::from_str(&text(&dest, "SELECT document FROM workspace")).unwrap();
        assert_eq!(ws["version"], 2);
        assert_eq!(ws["lastChecklist"], "legacy-checklist:p1");
        assert_eq!(
            ws["checklists"][0]["sections"],
            old["projects"][0]["sections"]
        );
        assert_eq!(ws["checklists"][0]["loose"], old["projects"][0]["loose"]);
        assert_eq!(dest.query_row("SELECT version,amount_cents FROM finance_meta,finance_expenses WHERE finance_expenses.id='old'",[],|r| Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?))).unwrap(),(11,1789));
    }

    #[test]
    fn restore_checks_the_same_snapshot_the_user_reviewed() {
        let fixture = Fixture::new();
        let mut source = fixture.db("source", "Proyecto de la copia");
        let copies = fixture.folder("copies");
        configure(&mut source, &copies).unwrap();
        run(&mut source, "2026-11-07", true).unwrap();
        let file = copies.join(FILE_NAME);
        let reviewed = inspect(&file).unwrap();
        let mut dest = fixture.db("destination", "Proyecto actual");
        let document = text(&dest, "SELECT document FROM workspace");
        let generation = text(&dest, "SELECT generation FROM workspace_identity");

        run(&mut source, "2026-11-08", false).unwrap();
        let newer = inspect(&file).unwrap();
        assert_eq!(reviewed.projects, newer.projects);
        assert_ne!(reviewed.snapshot_id, newer.snapshot_id);
        let message = restore_checked(&mut dest, &file, &reviewed.snapshot_id).unwrap_err();
        assert!(message.contains("La copia cambió"));
        assert_eq!(text(&dest, "SELECT document FROM workspace"), document);
        assert_eq!(
            text(&dest, "SELECT generation FROM workspace_identity"),
            generation
        );
        restore_checked(&mut dest, &file, &newer.snapshot_id).unwrap();
        assert_eq!(
            text(&dest, "SELECT document FROM workspace"),
            text(&source, "SELECT document FROM workspace")
        );
    }

    #[test]
    fn corrupt_foreign_or_incompatible_restore_leaves_destination_untouched() {
        let f = Fixture::new();
        let mut live = f.db("destination", "No perder");
        let doc = text(&live, "SELECT document FROM workspace");
        let epoch = text(&live, "SELECT generation FROM workspace_identity");
        let input = f.0.join("other.sqlite3");
        fs::write(&input, b"archivo truncado").unwrap();
        assert!(restore(&mut live, &input).is_err());
        fs::remove_file(&input).unwrap();
        Connection::open(&input)
            .unwrap()
            .execute("CREATE TABLE other(x)", [])
            .unwrap();
        assert!(inspect(&input).is_err());
        assert!(restore(&mut live, &input).is_err());
        let copies = f.folder("copies");
        configure(&mut live, &copies).unwrap();
        run(&mut live, "2026-11-07", true).unwrap();
        let future = copies.join(FILE_NAME);
        Connection::open(&future)
            .unwrap()
            .execute("UPDATE weekora_backup_manifest SET version=500", [])
            .unwrap();
        assert!(restore(&mut live, &future).is_err());
        assert_eq!(text(&live, "SELECT document FROM workspace"), doc);
        assert_eq!(
            text(&live, "SELECT generation FROM workspace_identity"),
            epoch
        );
    }

    #[cfg(windows)]
    #[test]
    fn locked_destination_does_not_unlink_last_valid_copy() {
        use std::os::windows::fs::OpenOptionsExt;
        let f = Fixture::new();
        let mut db = f.db("source", "Protegido");
        let copies = f.folder("copies");
        configure(&mut db, &copies).unwrap();
        run(&mut db, "2026-11-07", true).unwrap();
        let path = copies.join(FILE_NAME);
        let first = fs::read(&path).unwrap();
        let locked = fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&path)
            .unwrap();
        db.execute("UPDATE workspace SET revision=15", []).unwrap();
        assert!(run(&mut db, "2026-11-08", false).is_err());
        assert_eq!(fs::read(&path).unwrap(), first);
        drop(locked);
        run(&mut db, "2026-11-08", false).unwrap();
        assert_eq!(revision(&read_only(&path).unwrap()), 15);
    }
}
