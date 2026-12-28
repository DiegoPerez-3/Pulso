use rusqlite::{params, Connection, TransactionBehavior};
use std::path::Path;

pub struct WorkspaceDb {
    connection: Connection,
    revision: i64,
}

impl WorkspaceDb {
    /// The caller committed a validated workspace update using this connection.
    pub(crate) fn accept_committed_revision(&mut self, revision: i64) {
        self.revision = revision;
    }

    pub fn connection(&mut self) -> &mut Connection {
        &mut self.connection
    }

    pub fn check_identity(&self) -> Result<(), String> {
        pulso::backup::check_session(&self.connection)
    }

    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch(
            "PRAGMA synchronous = FULL; PRAGMA foreign_keys=ON;
             CREATE TABLE IF NOT EXISTS workspace (
                 id INTEGER PRIMARY KEY CHECK (id = 1),
                 revision INTEGER NOT NULL,
                 document TEXT NOT NULL CHECK (json_valid(document) AND json_type(document) = 'object')
             );",
        )?;
        pulso::backup::ensure_workspace_identity(&db)?;
        db.execute_batch(
            "CREATE TEMP TABLE weekora_session (id INTEGER PRIMARY KEY, generation TEXT NOT NULL) STRICT;
             INSERT INTO temp.weekora_session SELECT id,generation FROM main.workspace_identity WHERE id=1;",
        )?;
        Ok(Self {
            connection: db,
            revision: 0,
        })
    }

    pub fn load(
        &mut self,
        empty_on: Option<&str>,
    ) -> Result<Option<String>, Box<dyn std::error::Error>> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        pulso::workspace::migrate_profile(&tx, empty_on)?;
        let (generation, revision, document): (String, Option<i64>, Option<String>) = tx
            .query_row(
                "SELECT i.generation,w.revision,w.document FROM workspace_identity i
                 LEFT JOIN workspace w ON w.id=i.id WHERE i.id=1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )?;
        tx.execute(
            "UPDATE temp.weekora_session SET generation=?1 WHERE id=1",
            [generation],
        )?;
        tx.commit()?;
        self.revision = revision.unwrap_or(0);
        Ok(document)
    }

    pub fn finish_welcome(
        &mut self,
        request: &pulso::profile::WelcomeCommit,
    ) -> Result<(), String> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;
        let fresh = pulso::profile::finish_welcome(&tx, request)?;
        if let Some(document) = &request.document {
            pulso::workspace::validate_current(document)?;
            let (revision, stored): (i64, String) = tx
                .query_row(
                    "SELECT revision,document FROM workspace WHERE id=1",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .map_err(|e| e.to_string())?;
            let unchanged = if fresh {
                let base: serde_json::Value =
                    serde_json::from_str(&stored).map_err(|e| e.to_string())?;
                Some(&base) == request.original.as_ref()
            } else {
                stored == *document
            };
            if revision != self.revision || !unchanged {
                return Err("El espacio cambió. Volvé a abrirlo antes de guardar la tarea.".into());
            }
            if fresh {
                tx.execute(
                    "UPDATE workspace SET revision=revision+1,document=?1 WHERE id=1",
                    [document],
                )
                .map_err(|e| e.to_string())?;
                pulso::finance::validate_project_links(&tx)?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        if fresh && request.document.is_some() {
            self.revision += 1;
        }
        Ok(())
    }

    pub fn save(&mut self, document: &str) -> Result<(), Box<dyn std::error::Error>> {
        pulso::workspace::validate_current(document)?;
        let tx = self
            .connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        pulso::backup::check_session(&tx)?;
        let changed = tx.execute(
            "INSERT INTO workspace (id, revision, document) VALUES (1, 1, ?1)
             ON CONFLICT(id) DO UPDATE SET revision = revision + 1, document = excluded.document
             WHERE revision = ?2",
            params![document, self.revision],
        )?;
        if changed == 0 {
            return Err(
                "Otra ventana guardó cambios. Volvé a abrir el espacio antes de editarlo.".into(),
            );
        }
        pulso::finance::validate_project_links(&tx)?;
        tx.commit()?;
        self.revision += 1;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn welcome_rolls_back_retries_and_protects_the_editor() {
        use pulso::profile::{read, Welcome, WelcomeCommit};
        let mut db = WorkspaceDb::open(Path::new(":memory:")).unwrap();
        let original = db.load(Some("2026-12-26")).unwrap().unwrap();
        let p = read(db.connection()).unwrap();
        let mut req = WelcomeCommit {
            generation: p.generation,
            revision: p.revision,
            id: "one".into(),
            options: p.options,
            skip: false,
            document: Some("{}".into()),
            original: Some(serde_json::from_str(&original).unwrap()),
        };
        req.options.name = "Sofía".into();
        assert!(db.finish_welcome(&req).is_err());
        assert_eq!(read(db.connection()).unwrap().welcome, Welcome::Pending);
        assert_eq!(db.load(Some("2026-12-26")).unwrap(), Some(original));
        req.document = Some(checklist("Primera"));
        req.revision += 1;
        assert!(db.finish_welcome(&req).is_err());
        req.revision -= 1;
        db.finish_welcome(&req).unwrap();
        db.finish_welcome(&req).unwrap();
        let p = read(db.connection()).unwrap();
        assert_eq!(p.welcome, Welcome::Completed);
        assert_eq!(p.options.name, "Sofía");
        assert_eq!(p.revision, 2);
        assert_eq!(db.revision, 2);
        req.id = "another".into();
        assert!(db.finish_welcome(&req).is_err());
        db.save(&checklist("Continuar")).unwrap();
        assert_eq!(
            db.load(Some("2026-12-26")).unwrap(),
            Some(checklist("Continuar"))
        );
    }

    #[test]
    fn welcome_rejects_a_stale_workspace_and_skip_never_updates_its_contents() {
        use pulso::profile::{read, Welcome, WelcomeCommit};
        let mut db = WorkspaceDb::open(Path::new(":memory:")).unwrap();
        let original = db.load(Some("2026-12-26")).unwrap().unwrap();
        let p = read(db.connection()).unwrap();
        let mut req = WelcomeCommit {
            generation: p.generation,
            revision: p.revision,
            id: "one".into(),
            options: p.options,
            skip: false,
            document: Some(checklist("Primera")),
            original: Some(serde_json::from_str(&original).unwrap()),
        };
        db.save(&checklist("Otra ventana")).unwrap();
        assert!(db.finish_welcome(&req).is_err());
        req.skip = true;
        req.document = None;
        db.finish_welcome(&req).unwrap();
        assert_eq!(
            db.load(Some("2026-12-26")).unwrap(),
            Some(checklist("Otra ventana"))
        );
        assert_eq!(read(db.connection()).unwrap().welcome, Welcome::Skipped);
    }

    fn checklist(name: &str) -> String {
        serde_json::json!({"version":2,"projects":[],"groups":[],"lastProject":"","theme":"orbital",
            "lastChecklist":"list","ungroupedCollapsed":false,"checklists":[{"id":"list","name":name,
            "color":"ice","sections":[],"loose":[{"id":"b2","kind":"task","text":"Segunda","done":true},
            {"id":"b1","kind":"paragraph","text":"Primera","done":false}]}]}).to_string()
    }

    #[test]
    fn stale_window_and_failed_write_preserve_the_committed_order() {
        // Shared in-memory database, two independent SQLite connections.
        let path = Path::new("file:workspace-test?mode=memory&cache=shared");
        let mut first = WorkspaceDb::open(path).unwrap();
        let mut second = WorkspaceDb::open(path).unwrap();
        assert!(first.load(None).unwrap().is_none());
        assert!(second.load(None).unwrap().is_none());

        let document = checklist("Orden guardado");
        first.save(&document).unwrap();
        assert!(second.save(&checklist("Orden obsoleto")).is_err());
        assert!(first.save("invalid json").is_err());
        assert_eq!(second.load(None).unwrap(), Some(document));
    }

    #[test]
    fn restore_generation_invalidates_equal_revision_in_an_existing_window() {
        let path = Path::new("file:workspace-identity-test?mode=memory&cache=shared");
        let mut first = WorkspaceDb::open(path).unwrap();
        let mut second = WorkspaceDb::open(path).unwrap();
        first.save(&checklist("Inicial")).unwrap();
        second.load(None).unwrap();
        let restored = checklist("Restaurada");
        let tx = first.connection().transaction().unwrap();
        tx.execute("UPDATE workspace SET document=?1", [&restored])
            .unwrap();
        tx.execute(
            "UPDATE workspace_identity SET generation=lower(hex(randomblob(16)))",
            [],
        )
        .unwrap();
        tx.commit().unwrap();
        assert!(second.check_identity().is_err());
        assert!(second.save(&checklist("Edición obsoleta")).is_err());
        assert_eq!(second.load(None).unwrap(), Some(restored));
        second.check_identity().unwrap();
    }

    #[test]
    fn a_workspace_save_cannot_remove_a_project_with_linked_services_or_domains() {
        let mut db = WorkspaceDb::open(Path::new(":memory:")).unwrap();
        db.load(Some("2026-11-07")).unwrap();
        let standalone = checklist("Lista");
        let mut ws: serde_json::Value = serde_json::from_str(&standalone).unwrap();
        ws["projects"] = serde_json::json!([{"id":"p","name":"Taller ficticio","color":"ice","status":"Pausado"}]);
        let stored = ws.to_string();
        db.save(&stored).unwrap();
        db.connection()
            .execute_batch(
                "INSERT INTO finance_customers VALUES('c','Prueba');
          INSERT INTO finance_services(id,customer_id,project_id,mode) VALUES('s','c','p','none');",
            )
            .unwrap();
        assert!(db.save(&standalone).is_err());
        assert_eq!(db.load(None).unwrap(), Some(stored.clone()));
        db.connection()
            .execute_batch(
                "DELETE FROM finance_services;
          INSERT INTO finance_domains(id,name,project_name,project_id,due_date,period_months)
          VALUES('d','ficticio.example','','p','2026-12-11',12);",
            )
            .unwrap();
        assert!(db.save(&standalone).is_err());
        assert_eq!(db.load(None).unwrap(), Some(stored));
        db.connection()
            .execute("UPDATE finance_domains SET project_id=NULL", [])
            .unwrap();
        db.save(&standalone).unwrap();
    }
}
