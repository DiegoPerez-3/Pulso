//! The project document stays portable. Read v1 without changing its source;
//! persist v2 only inside the caller's transaction with the financial migration.
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Workspace {
    version: u8,
    projects: Vec<Project>,
    checklists: Vec<Checklist>,
    groups: Vec<Group>,
    ungrouped_collapsed: bool,
    last_project: String,
    last_checklist: String,
    theme: Theme,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    reminders: Vec<Reminder>,
}

#[derive(Serialize, Deserialize)]
struct Reminder {
    id: String,
    title: String,
    date: String,
    note: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    time: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    duration: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    repeat: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    until: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    skipped: Vec<String>,
}

impl Reminder {
    fn valid_schedule(&self) -> bool {
        let valid_day = |s: &str| {
            s.len() == 10
                && NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok_and(|date| date.to_string() == s)
        };
        if let Some(time) = &self.time {
            if !matches!(
                time.as_bytes(),
                [b'0'..=b'1', b'0'..=b'9', b':', b'0'..=b'5', b'0'..=b'9']
                    | [b'2', b'0'..=b'3', b':', b'0'..=b'5', b'0'..=b'9']
            ) {
                return false;
            }
        }
        let mut seen = HashSet::new();
        valid_day(&self.date)
            && self
                .duration
                .is_none_or(|d| self.time.is_some() && (1..=1440).contains(&d))
            && match self.repeat.as_deref() {
                None => self.until.is_none() && self.skipped.is_empty(),
                Some("daily" | "weekly" | "monthly" | "yearly") => {
                    self.until
                        .as_ref()
                        .is_none_or(|d| valid_day(d) && d >= &self.date)
                        && self.skipped.iter().all(|d| valid_day(d) && seen.insert(d))
                }
                _ => false,
            }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Theme {
    Orbital,
    Mineral,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Project {
    id: String,
    name: String,
    status: Status,
    color: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    group_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    start_on: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    due_on: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    delivered_on: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    archived: Option<bool>,
}

#[derive(Serialize, Deserialize)]
enum Status {
    #[serde(rename = "Planificado")]
    Planned,
    #[serde(rename = "En curso")]
    InProgress,
    #[serde(rename = "En pausa")]
    OnHold,
    #[serde(rename = "Finalizado")]
    Completed,
    #[serde(rename = "En desarrollo")]
    Development,
    #[serde(rename = "En mantenimiento")]
    Maintenance,
    #[serde(rename = "Pausado")]
    Paused,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Checklist {
    id: String,
    name: String,
    color: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    project_id: Option<String>,
    sections: Vec<Section>,
    loose: Vec<Block>,
}

#[derive(Serialize, Deserialize)]
struct Group {
    id: String,
    name: String,
    collapsed: bool,
}
#[derive(Serialize, Deserialize)]
struct Section {
    id: String,
    title: String,
    blocks: Vec<Block>,
}
#[derive(Serialize, Deserialize)]
struct Block {
    id: String,
    kind: Kind,
    text: String,
    done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    reminder: Option<Reminder>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Task,
    Paragraph,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviousWorkspace {
    projects: Vec<PreviousProject>,
    last_project: String,
    theme: Theme,
}
#[derive(Deserialize)]
struct PreviousProject {
    #[serde(flatten)]
    project: Project,
    group: Option<String>,
    sections: Vec<Section>,
    loose: Vec<Block>,
}

// Match ECMAScript whitespace used by the browser's trim() and /\s+/.
fn blank(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

fn normalized_name(value: &str) -> String {
    value
        .split(blank)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

impl From<PreviousWorkspace> for Workspace {
    fn from(previous: PreviousWorkspace) -> Self {
        let mut ws = Self {
            theme: previous.theme,
            ..Self::empty()
        };
        let mut group_ids = HashMap::new();
        for PreviousProject {
            mut project,
            group,
            sections,
            loose,
        } in previous.projects
        {
            let name = normalized_name(group.as_deref().unwrap_or_default());
            project.group_id = if name.is_empty() {
                None
            } else {
                let group_id = group_ids.entry(name.to_lowercase()).or_insert_with(|| {
                    let id = format!("legacy-group:{}", project.id);
                    ws.groups.push(Group {
                        id: id.clone(),
                        name,
                        collapsed: false,
                    });
                    id
                });
                Some(group_id.clone())
            };
            let checklist_id = format!("legacy-checklist:{}", project.id);
            if project.id == previous.last_project {
                ws.last_project = project.id.clone();
                ws.last_checklist = checklist_id.clone();
            }
            ws.checklists.push(Checklist {
                id: checklist_id,
                name: "Checklist".into(),
                project_id: Some(project.id.clone()),
                color: project.color.clone(),
                sections,
                loose,
            });
            ws.projects.push(project);
        }
        ws
    }
}

fn ids<'a>(list: impl Iterator<Item = &'a str>) -> Result<HashSet<&'a str>, String> {
    let mut seen = HashSet::new();
    for id in list {
        if id.trim_matches(blank).is_empty() || !seen.insert(id) {
            return Err("Hay identificadores vacíos o repetidos en el espacio.".into());
        }
    }
    Ok(seen)
}

impl Workspace {
    fn empty() -> Self {
        Self {
            version: 2,
            projects: vec![],
            groups: vec![],
            checklists: vec![],
            ungrouped_collapsed: false,
            last_project: String::new(),
            last_checklist: String::new(),
            theme: Theme::Orbital,
            reminders: vec![],
        }
    }
    fn validate(&self) -> Result<(), String> {
        let projects = ids(self.projects.iter().map(|p| p.id.as_str()))?;
        let groups = ids(self.groups.iter().map(|g| g.id.as_str()))?;
        let lists = ids(self.checklists.iter().map(|c| c.id.as_str()))?;
        let linked = self
            .checklists
            .iter()
            .flat_map(|list| {
                list.loose
                    .iter()
                    .chain(list.sections.iter().flat_map(|s| &s.blocks))
            })
            .filter_map(|b| b.reminder.as_ref());
        // Both kinds of reminders share one agenda and one identifier namespace.
        let reminders = self.reminders.iter().chain(linked);
        ids(reminders.clone().map(|r| r.id.as_str()))?;
        for reminder in reminders {
            if reminder.title.trim_matches(blank).is_empty()
                || reminder.title.encode_utf16().count() > 120
                || reminder.note.encode_utf16().count() > 2000
                || !reminder.valid_schedule()
            {
                return Err(
                    "Revisá el título, la nota, la fecha, el horario y la repetición del aviso."
                        .into(),
                );
            }
        }
        if self.version != 2
            || (!self.last_project.is_empty() && !projects.contains(self.last_project.as_str()))
            || (!self.last_checklist.is_empty() && !lists.contains(self.last_checklist.as_str()))
        {
            return Err("La versión o el último elemento del espacio no es válido.".into());
        }
        for project in &self.projects {
            if project.name.trim_matches(blank).is_empty()
                || project
                    .group_id
                    .as_deref()
                    .is_some_and(|id| !groups.contains(id))
            {
                return Err(
                    "Un proyecto tiene un nombre vacío o hace referencia a un grupo inexistente."
                        .into(),
                );
            }
            for date in [&project.start_on, &project.due_on, &project.delivered_on]
                .into_iter()
                .flatten()
            {
                if date.len() != 10
                    || NaiveDate::parse_from_str(date, "%Y-%m-%d")
                        .ok()
                        .is_none_or(|d| d.to_string() != *date)
                {
                    return Err("Una fecha del proyecto no es válida.".into());
                }
            }
            if let (Some(start), Some(due)) = (&project.start_on, &project.due_on) {
                if due < start {
                    return Err("La entrega prevista es anterior al inicio del proyecto.".into());
                }
            }
        }
        let mut group_names = HashSet::new();
        for group in &self.groups {
            let name = normalized_name(&group.name).to_lowercase();
            if name.is_empty() || !group_names.insert(name) {
                return Err("Hay nombres de grupo repetidos o vacíos.".into());
            }
        }
        for list in &self.checklists {
            if list.name.trim_matches(blank).is_empty()
                || list
                    .project_id
                    .as_deref()
                    .is_some_and(|id| !projects.contains(id))
            {
                return Err("Una checklist tiene un nombre vacío o hace referencia a un proyecto inexistente.".into());
            }
            ids(list.sections.iter().map(|s| s.id.as_str()))?;
            ids(list
                .loose
                .iter()
                .chain(list.sections.iter().flat_map(|s| s.blocks.iter()))
                .map(|b| b.id.as_str()))?;
        }
        Ok(())
    }
}

fn decode(document: &str) -> Result<(Workspace, bool), String> {
    #[derive(Deserialize)]
    struct Header {
        version: u8,
    }
    let malformed =
        |_| "El documento de proyectos y checklists tiene un formato incompatible.".to_owned();
    let Header { version } = serde_json::from_str(document).map_err(malformed)?;
    let workspace: Workspace = match version {
        1 => serde_json::from_str::<PreviousWorkspace>(document)
            .map_err(malformed)?
            .into(),
        2 => serde_json::from_str(document).map_err(malformed)?,
        _ => return Err("Esta versión de Pulso no reconoce el formato del espacio.".into()),
    };
    workspace.validate()?;
    Ok((workspace, version == 1))
}

pub fn validate_current(document: &str) -> Result<(), String> {
    let (_, legacy) = decode(document)?;
    if legacy {
        Err("El formato de esta ventana cambió. Volvé a abrir el espacio.".into())
    } else {
        Ok(())
    }
}

pub fn counts(document: &str) -> Result<(usize, usize), String> {
    let (ws, _) = decode(document)?;
    Ok((ws.projects.len(), ws.checklists.len()))
}

/// Only the fictitious web preview uses browser storage for the editor. Sync the
/// validated document under the same writer lock as the project association.
pub fn sync_preview(tx: &Transaction<'_>, document: &str) -> Result<(), String> {
    validate_current(document)?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS workspace (
        id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL,
        document TEXT NOT NULL CHECK(json_valid(document) AND json_type(document)='object'))",
    )
    .map_err(sql_error)?;
    tx.execute(
        "INSERT INTO workspace(id,revision,document) VALUES(1,1,?1)
        ON CONFLICT(id) DO UPDATE SET revision=revision+1, document=excluded.document
        WHERE workspace.document != excluded.document",
        [document],
    )
    .map_err(sql_error)?;
    crate::finance::validate_project_links(tx)
}

fn sql_error(e: rusqlite::Error) -> String {
    e.to_string()
}

fn migrate_document(tx: &Transaction<'_>, initialize_empty: bool) -> Result<(), String> {
    let document: Option<(i64, String)> = tx
        .query_row(
            "SELECT revision,document FROM workspace WHERE id=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(sql_error)?;
    if let Some((revision, document)) = document {
        if revision < 1 {
            return Err("La revisión del espacio guardado es inválida.".into());
        }
        let (ws, legacy) = decode(&document)?;
        if legacy {
            let next = revision
                .checked_add(1)
                .ok_or("Se agotaron las revisiones del espacio.")?;
            tx.execute(
                "UPDATE workspace SET document=?1,revision=?2 WHERE id=1",
                params![serde_json::to_string(&ws).map_err(|e| e.to_string())?, next],
            )
            .map_err(sql_error)?;
        }
    } else if initialize_empty {
        tx.execute(
            "INSERT INTO workspace(id,revision,document) VALUES(1,1,?1)",
            [serde_json::to_string(&Workspace::empty()).map_err(|e| e.to_string())?],
        )
        .map_err(sql_error)?;
    }
    Ok(())
}

/// Finance-only preview databases do not have an editor table.
pub fn migrate_if_present(tx: &Transaction<'_>) -> Result<(), String> {
    let exists: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspace')",
            [],
            |r| r.get(0),
        )
        .map_err(sql_error)?;
    if exists {
        migrate_document(tx, false)?;
    }
    Ok(())
}

/// A missing personal workspace is initialized empty; a demo may instead seed its
/// first document on the frontend. A caller rolls back both migrations on error.
pub fn migrate_profile(tx: &Transaction<'_>, empty_on: Option<&str>) -> Result<(), String> {
    crate::profile::initialize(tx, empty_on.is_none())?;
    migrate_document(tx, empty_on.is_some())?;
    match empty_on {
        Some(day) => crate::finance::initialize_empty_in_transaction(tx, day)?,
        None => crate::finance::migrate_existing(tx)?,
    }
    crate::finance::validate_project_links(tx)
}

pub fn local_day(db: &Connection) -> rusqlite::Result<String> {
    db.query_row("SELECT date('now','localtime')", [], |r| r.get(0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn legacy() -> Value {
        let project = |id: &str, group: Option<&str>| {
            json!({
              "id":id,"name":id,"color":"lavanda","status":"En desarrollo","group":group,
              "sections":[{"id":"s","title":"","blocks":[
                  {"id":"p","kind":"paragraph","text":"Nota","done":false},
                  {"id":"t","kind":"task","text":"Pedir muestras","done":true}]}],
              "loose":[{"id":"l","kind":"task","text":"","done":false}]
            })
        };
        json!({"version":1,"lastProject":"b","theme":"mineral","projects":[
            project("a",Some("  Mesa  Uno ")), project("b",Some("MESA uno")), project("c",None)
        ]})
    }

    #[test]
    fn project_lifecycle_preserves_history_and_archive_independently() {
        let (ws, _) = decode(&legacy().to_string()).unwrap();
        let mut doc = serde_json::to_value(ws).unwrap();
        assert!(doc["projects"][0].get("archived").is_none());
        for status in [
            "Planificado",
            "En curso",
            "En pausa",
            "Finalizado",
            "En desarrollo",
            "En mantenimiento",
            "Pausado",
        ] {
            let p = &mut doc["projects"][0];
            p["status"] = json!(status);
            p["archived"] = json!(true);
            p["deliveredOn"] = json!("2026-10-21");
            let (loaded, migrated) = decode(&doc.to_string()).unwrap();
            assert!(!migrated);
            assert_eq!(serde_json::to_value(loaded).unwrap(), doc);
        }
        doc["projects"][0]["archived"] = json!("false");
        assert!(validate_current(&doc.to_string()).is_err());
        doc["projects"][0]["archived"] = json!(false);
        doc["projects"][0]["status"] = json!("desconocido");
        assert!(validate_current(&doc.to_string()).is_err());
    }

    #[test]
    fn reminder_schedule_round_trip_and_invalid_combinations() {
        let (ws, _) = decode(&legacy().to_string()).unwrap();
        let mut doc = serde_json::to_value(ws).unwrap();
        let timed = json!({"id":"r","title":"Turno","date":"2028-01-31","time":"23:45","duration":30,"note":"","repeat":"monthly","until":"2028-03-31","skipped":["2028-02-29"]});
        doc["reminders"] = json!([timed]);
        let (ws, _) = decode(&doc.to_string()).unwrap();
        assert_eq!(serde_json::to_value(ws).unwrap(), doc);
        for (field, bad) in [
            ("time", json!("24:00")),
            ("time", json!("12:60")),
            ("time", Value::Null),
            ("duration", json!(1441)),
            ("duration", json!(0)),
            ("duration", json!(0.5)),
            ("repeat", json!("sometimes")),
            ("repeat", Value::Null),
            ("until", json!("2028-01-30")),
            ("skipped", json!(["2028-02-30"])),
            ("skipped", json!(["2028-02-29", "2028-02-29"])),
        ] {
            doc["reminders"][0] = timed.clone();
            doc["reminders"][0][field] = bad;
            assert!(validate_current(&doc.to_string()).is_err(), "{field}");
        }
    }
    #[test]
    fn task_reminders_round_trip_and_share_validation_with_standalone_reminders() {
        let (ws, _) = decode(&legacy().to_string()).unwrap();
        let mut doc = serde_json::to_value(ws).unwrap();
        let r = json!({"id":"linked","title":"Leer","date":"2026-12-29","note":"Capítulo 2"});
        doc["checklists"][0]["sections"][0]["blocks"][1]["reminder"] = r.clone();
        let (ws, _) = decode(&doc.to_string()).unwrap();
        assert_eq!(serde_json::to_value(ws).unwrap(), doc);
        doc["reminders"] = json!([r]);
        assert!(validate_current(&doc.to_string()).is_err());
        doc["reminders"] = json!([]);
        doc["checklists"][0]["sections"][0]["blocks"][1]["reminder"]["date"] = json!("2026-02-30");
        assert!(validate_current(&doc.to_string()).is_err());
    }

    fn v3_profile() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;
            CREATE TABLE workspace(id INTEGER PRIMARY KEY,revision INTEGER,document TEXT);",
        )
        .unwrap();
        db.execute(
            "INSERT INTO workspace VALUES (1,9,?1)",
            [legacy().to_string()],
        )
        .unwrap();
        db.execute_batch(include_str!("finance/schema.sql"))
            .unwrap();
        db.execute_batch("INSERT INTO finance_meta VALUES(1,2)")
            .unwrap();
        db.execute_batch(include_str!("finance/initial.sql"))
            .unwrap();
        db.execute_batch(include_str!("finance/collection_modes.sql"))
            .unwrap();
        db.execute_batch("INSERT INTO finance_expenses(id,description,paid_on,amount_cents) VALUES('g','Ficticio','2026-09-01',1321); COMMIT;").unwrap();
        db
    }

    fn state(db: &Connection) -> (String, i64, i64) {
        db.query_row(
            "SELECT w.document,w.revision,f.version FROM workspace w,finance_meta f",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap()
    }

    #[test]
    fn one_transaction_migrates_both_formats_and_preserves_content_on_reopen() {
        let mut db = v3_profile();
        let upgrade = |db: &mut Connection| {
            let tx = db.transaction().unwrap();
            migrate_profile(&tx, Some("2026-11-07")).unwrap();
            tx.commit().unwrap();
        };
        upgrade(&mut db);
        let first = state(&db);
        let ws: Value = serde_json::from_str(&first.0).unwrap();
        assert_eq!((first.1, first.2), (10, 11));
        assert_eq!(ws["theme"], "mineral");
        assert_eq!(
            ws["groups"],
            json!([{"id":"legacy-group:a","name":"Mesa Uno","collapsed":false}])
        );
        assert_eq!(ws["projects"][1]["groupId"], "legacy-group:a");
        assert!(ws["projects"][2].get("groupId").is_none());
        assert_eq!(ws["lastChecklist"], "legacy-checklist:b");
        for (i, id) in ["a", "b", "c"].iter().enumerate() {
            assert_eq!(ws["projects"][i]["id"], *id);
            assert!(ws["projects"][i].get("sections").is_none());
            assert_eq!(ws["checklists"][i]["id"], format!("legacy-checklist:{id}"));
            assert_eq!(ws["checklists"][i]["projectId"], *id);
            assert_eq!(ws["checklists"][i]["color"], "lavanda");
            assert_eq!(
                ws["checklists"][i]["sections"],
                legacy()["projects"][i]["sections"]
            );
            assert_eq!(
                ws["checklists"][i]["loose"],
                legacy()["projects"][i]["loose"]
            );
        }
        upgrade(&mut db);
        assert_eq!(state(&db), first);
        assert_eq!(
            db.query_row(
                "SELECT amount_cents FROM finance_expenses WHERE id='g'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1321
        );
    }

    #[test]
    fn failed_ledger_upgrade_rolls_back_the_workspace_revision_too() {
        let mut db = v3_profile();
        let original = state(&db);
        db.execute("CREATE TABLE finance_services(unexpected INTEGER)", [])
            .unwrap();
        {
            let tx = db.transaction().unwrap();
            assert!(migrate_profile(&tx, Some("2026-11-07")).is_err());
        }
        assert_eq!(state(&db), original);
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name='finance_customers_v3'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0
        );
    }

    #[test]
    fn invalid_references_and_duplicate_blocks_are_rejected() {
        let (valid, _) = decode(&legacy().to_string()).unwrap();
        let valid = serde_json::to_value(valid).unwrap();
        for (pointer, invalid) in [
            ("/projects/0/groupId", "unknown"),
            ("/checklists/0/projectId", "unknown"),
            ("/lastProject", "unknown"),
            ("/lastChecklist", "unknown"),
            ("/checklists/0/sections/0/blocks/1/id", "l"),
        ] {
            let mut ws = valid.clone();
            *ws.pointer_mut(pointer).unwrap() = json!(invalid);
            assert!(validate_current(&ws.to_string()).is_err(), "{pointer}");
        }
        let mut duplicate = valid.clone();
        duplicate["groups"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":"otro","name":"\u{feff}MESA   uno","collapsed":true}));
        assert!(validate_current(&duplicate.to_string()).is_err());
        let mut bad_dates = valid;
        bad_dates["projects"][0]["startOn"] = json!("2026-11-07");
        bad_dates["projects"][0]["dueOn"] = json!("2026-11-06");
        assert!(validate_current(&bad_dates.to_string()).is_err());
        let mut stale = legacy();
        stale["lastProject"] = json!("deleted");
        let (upgraded, _) = decode(&stale.to_string()).unwrap();
        assert!(upgraded.last_project.is_empty() && upgraded.last_checklist.is_empty());
    }
}
