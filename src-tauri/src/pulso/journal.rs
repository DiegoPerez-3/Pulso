use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::path::Path;

type Result<T> = std::result::Result<T, String>;

pub struct Journal(pub(super) Connection);

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

impl Journal {
    pub fn open(dir: &Path) -> Result<Self> {
        std::fs::create_dir_all(dir).map_err(err)?;
        let db = Connection::open(dir.join("conversation.sqlite3")).map_err(err)?;
        db.busy_timeout(std::time::Duration::from_secs(5))
            .map_err(err)?;
        db.execute_batch("PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, owner TEXT NOT NULL, run TEXT NOT NULL,
                role TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT '',
                preview TEXT NOT NULL DEFAULT 'null', private TEXT NOT NULL DEFAULT 'null');
            CREATE INDEX IF NOT EXISTS history_owner ON messages(owner,id);
            CREATE TABLE IF NOT EXISTS message_favorites(
                owner TEXT NOT NULL, message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                PRIMARY KEY(owner,message_id));
            CREATE TRIGGER IF NOT EXISTS remove_favorite AFTER DELETE ON messages BEGIN
                DELETE FROM message_favorites WHERE owner=old.owner AND message_id=old.id;
            END;
            CREATE TABLE IF NOT EXISTS message_attachments(
                id TEXT PRIMARY KEY, message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                name TEXT NOT NULL, mime TEXT, bytes BLOB NOT NULL);
            CREATE INDEX IF NOT EXISTS attachments_by_message ON message_attachments(message_id);
            CREATE TABLE IF NOT EXISTS memories(id INTEGER PRIMARY KEY, owner TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(owner,body));
            CREATE TABLE IF NOT EXISTS scope(owner TEXT PRIMARY KEY, cutoff INTEGER NOT NULL DEFAULT 0, model TEXT);
            CREATE TABLE IF NOT EXISTS usage(owner TEXT PRIMARY KEY, requests INTEGER NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS summaries(owner TEXT PRIMARY KEY, last_id INTEGER NOT NULL, body TEXT NOT NULL);
        ").map_err(err)?;
        super::history::migrate(&db)?;
        Ok(Self(db))
    }

    pub fn append(
        &self,
        owner: &str,
        run: &str,
        role: &str,
        body: &str,
        status: &str,
        preview: &Value,
        private: &Value,
    ) -> Result<i64> {
        Self::insert_message(&self.0, owner, run, role, body, status, preview, private)
    }

    pub(super) fn insert_message(
        db: &Connection,
        owner: &str,
        run: &str,
        role: &str,
        body: &str,
        status: &str,
        preview: &Value,
        private: &Value,
    ) -> Result<i64> {
        db.execute("INSERT INTO messages(owner,run,role,body,status,preview,private,created_at) VALUES(?,?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
            params![owner,run,role,body,status,preview.to_string(),private.to_string()]).map_err(err)?;
        Ok(db.last_insert_rowid())
    }

    pub fn update(&self, id: i64, status: &str, body: &str, preview: &Value) -> Result<()> {
        self.0
            .execute(
                "UPDATE messages SET status=?, body=?, preview=? WHERE id=?",
                params![status, body, preview.to_string(), id],
            )
            .map_err(err)?;
        Ok(())
    }

    pub fn finished_reply(&self, owner: &str, id: i64, run: &str) -> Result<bool> {
        self.0.query_row("SELECT EXISTS(SELECT 1 FROM messages WHERE owner=? AND id=? AND run=? AND role='assistant' AND status='done' AND trim(body)<>'')",params![owner,id,run],|r|r.get(0)).map_err(err)
    }

    pub fn history(&self, owner: &str, before: i64) -> Result<Vec<Value>> {
        let mut q = self.0.prepare(
            "SELECT id,role,body,status,preview,run ,CASE WHEN role='action' AND status='saved' THEN json_extract(private,'$.reviews') END FROM messages WHERE owner=? AND id<? ORDER BY id DESC"
        ).map_err(err)?;
        let records=q.query_map(params![owner,before],|r| {
            let preview:String=r.get(4)?;
            Ok(json!({"reviews":r.get::<_,Option<String>>(6)?.and_then(|s|serde_json::from_str::<Value>(&s).ok()),"id":r.get::<_,i64>(0)?,"role":r.get::<_,String>(1)?,"text":r.get::<_,String>(2)?,
                "status":r.get::<_,String>(3)?,"preview":serde_json::from_str::<Value>(&preview).unwrap_or(Value::Null),"run":r.get::<_,String>(5)?}))
        }).map_err(err)?;
        // Keep the original request and all its steps together, even after a long turn.
        let mut rows = Vec::new();
        for record in records {
            let row = record.map_err(err)?;
            let starts_turn = row["role"] == "user";
            rows.push(row);
            if rows.len() >= 40 && starts_turn {
                break;
            }
        }
        rows.reverse();
        Ok(rows)
    }

    pub fn action(&self, owner: &str, id: i64) -> Result<(String, String, Value, Value)> {
        let (run, status, private, preview): (String, String, String, String) = self
            .0
            .query_row(
                "SELECT run,status,private,preview FROM messages
            WHERE id=? AND owner=? AND role='action'",
                params![id, owner],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(err)?;
        Ok((
            run,
            status,
            serde_json::from_str(&private).map_err(err)?,
            serde_json::from_str(&preview).map_err(err)?,
        ))
    }

    pub fn transition(&self, owner: &str, id: i64, from: &str, to: &str) -> Result<bool> {
        Ok(self
            .0
            .execute(
                "UPDATE messages SET status=? WHERE owner=? AND id=? AND status=?",
                params![to, owner, id, from],
            )
            .map_err(err)?
            == 1)
    }
    pub fn cancel_pending(&self, owner: &str, run: &str) -> Result<()> {
        self.0.execute("UPDATE messages SET status='cancelled' WHERE owner=? AND run=? AND status='pending'",params![owner,run]).map_err(err)?;
        Ok(())
    }
    pub fn recover(&self) -> Result<()> {
        self.0.execute_batch("UPDATE messages SET status='interrupted',body=CASE WHEN body='' THEN 'Se interrumpió la respuesta.' ELSE body END WHERE role='assistant' AND status='working';").map_err(err)
    }

    pub fn count_usage(&self, owner: &str, usage: &Value) -> Result<()> {
        self.0.execute("INSERT INTO usage VALUES(?,1,?,?) ON CONFLICT(owner) DO UPDATE SET requests=requests+1,input=input+excluded.input,output=output+excluded.output",
            params![owner,usage["input_tokens"].as_i64().unwrap_or(0),usage["output_tokens"].as_i64().unwrap_or(0)]).map_err(err)?;
        Ok(())
    }
    pub fn usage(&self, owner: &str) -> Result<Value> {
        Ok(self.0.query_row("SELECT requests,input,output FROM usage WHERE owner=?",[owner],|r|Ok(json!({"requests":r.get::<_,i64>(0)?,"input":r.get::<_,i64>(1)?,"output":r.get::<_,i64>(2)?}))).optional().map_err(err)?.unwrap_or_else(||json!({"requests":0,"input":0,"output":0})))
    }

    pub fn model(&self, owner: &str) -> Result<Option<String>> {
        self.0
            .query_row("SELECT model FROM scope WHERE owner=?", [owner], |row| {
                row.get(0)
            })
            .optional()
            .map(Option::flatten)
            .map_err(err)
    }

    pub fn set_model(&self, owner: &str, model: Option<&str>) -> Result<()> {
        self.0.execute(
            "INSERT INTO scope(owner,model) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET model=excluded.model",
            params![owner, model],
        ).map_err(err)?;
        Ok(())
    }

    pub fn memories(&self, owner: &str) -> Result<Vec<Value>> {
        let mut q = self
            .0
            .prepare("SELECT id,body FROM memories WHERE owner=? ORDER BY id")
            .map_err(err)?;
        let rows = q
            .query_map([owner], |r| {
                Ok(json!({"id":r.get::<_,i64>(0)?,"text":r.get::<_,String>(1)?}))
            })
            .map_err(err)?;
        rows.collect::<rusqlite::Result<_>>().map_err(err)
    }
    pub fn remember(&self, owner: &str, body: &str) -> Result<()> {
        let body = body.trim();
        if body.is_empty() || body.chars().count() > 600 {
            return Err("Usá entre 1 y 600 caracteres.".into());
        }
        self.0
            .execute(
                "INSERT OR IGNORE INTO memories(owner,body) VALUES(?,?)",
                params![owner, body],
            )
            .map_err(err)?;
        Ok(())
    }

    // Keep the human transcript intact, but never reintroduce a corrected preference
    // from an old message, tool result or recap into future model requests.
    pub fn change_memory(&mut self, owner: &str, id: i64, text: Option<&str>) -> Result<()> {
        let tx = self.0.transaction().map_err(err)?;
        let affected = match text {
            Some(body) if !body.trim().is_empty() && body.chars().count() <= 600 => tx.execute(
                "UPDATE memories SET body=? WHERE owner=? AND id=?",
                params![body.trim(), owner, id],
            ),
            None => tx.execute(
                "DELETE FROM memories WHERE owner=? AND id=?",
                params![owner, id],
            ),
            _ => return Err("Usá entre 1 y 600 caracteres.".into()),
        }
        .map_err(err)?;
        if affected != 1 {
            return Err("El recuerdo ya no está disponible.".into());
        }
        tx.execute("DELETE FROM summaries WHERE owner=?", [owner])
            .map_err(err)?;
        tx.execute("INSERT INTO scope(owner,cutoff) VALUES(?,(SELECT COALESCE(MAX(id),0) FROM messages WHERE owner=?))
            ON CONFLICT(owner) DO UPDATE SET cutoff=excluded.cutoff",params![owner,owner]).map_err(err)?;
        tx.commit().map_err(err)
    }

    pub fn context(&self, owner: &str) -> Result<Vec<Value>> {
        let cutoff = self
            .0
            .query_row("SELECT cutoff FROM scope WHERE owner=?", [owner], |r| {
                r.get::<_, i64>(0)
            })
            .optional()
            .map_err(err)?
            .unwrap_or(0);
        let (last_id, mut recap): (i64, String) = self
            .0
            .query_row(
                "SELECT last_id,body FROM summaries WHERE owner=?",
                [owner],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(err)?
            .unwrap_or((0, String::new()));
        let mut q=self.0.prepare("SELECT id,role,body,CASE WHEN role='action' THEN preview ELSE 'null' END FROM messages WHERE owner=? AND id>? AND
            (role='user' OR (role='assistant' AND status='done') OR (role='action' AND status='saved'))
            ORDER BY id DESC").map_err(err)?;
        let rows = q
            .query_map(params![owner, cutoff.max(last_id)], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })
            .map_err(err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(err)?;
        let mut input = Vec::new();
        let mut through = last_id;
        for (i, (id, role, body, preview)) in rows.into_iter().enumerate().rev() {
            let text = if role == "action" {
                format!("{} {}", body, preview)
            } else {
                body
            };
            let text: String = text
                .chars()
                .take(if i >= 16 {
                    130
                } else if i == 0 && role == "user" {
                    12000
                } else {
                    2800
                })
                .collect();
            if i >= 16 {
                through = id;
                recap.push_str(&format!("\n#{id} {role}: {text}"));
            } else {
                input.push(
                    json!({"role":if role=="user" {"user"} else {"assistant"},"content":text}),
                );
            }
        }
        if through > last_id {
            if recap.chars().count() > 6500 {
                recap = recap
                    .chars()
                    .rev()
                    .take(6200)
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect();
            }
            self.0.execute("INSERT INTO summaries VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET last_id=excluded.last_id,body=excluded.body",
                params![owner,through,recap]).map_err(err)?;
        }
        if !recap.is_empty() {
            input.insert(0,json!({"role":"assistant","content":format!("Resumen local de conversaciones anteriores: {recap}")}));
        }
        Ok(input)
    }

    pub fn search(
        &self,
        owner: &str,
        phrase: &str,
        assistant_run: Option<&str>,
        offset: usize,
    ) -> Result<Value> {
        super::history::search(&self.0, owner, phrase, assistant_run, offset, false)
    }

    pub fn exchange(&self, owner: &str, id: i64) -> Result<Value> {
        super::history::exchange(&self.0, owner, id)
    }
    pub fn recover_links(&self, workspace: &Connection) -> Result<()> {
        super::history::recover_links(&self.0, workspace)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_reviews_only_appear_for_saved_actions_in_the_same_account() {
        let dir = std::env::temp_dir().join(format!("pulso-local-{}", uuid::Uuid::new_v4()));
        let j = Journal::open(&dir).unwrap();
        let answer = j
            .append(
                "a",
                "turn",
                "assistant",
                "Lista",
                "done",
                &Value::Null,
                &Value::Null,
            )
            .unwrap();
        assert!(j.finished_reply("a", answer, "turn").unwrap());
        assert!(!j.finished_reply("b", answer, "turn").unwrap());
        assert!(!j.finished_reply("a", answer, "different").unwrap());
        for status in ["cancelled", "saved"] {
            let action = j
                .append(
                    "a",
                    "turn",
                    "action",
                    "Cambio",
                    status,
                    &Value::Null,
                    &json!({"reviews":[{"id":"local-only"}]}),
                )
                .unwrap();
            assert!(!j.finished_reply("a", action, "turn").unwrap());
        }
        let history = j.history("a", i64::MAX).unwrap();
        assert!(history[1]["reviews"].is_null());
        assert_eq!(history[2]["reviews"][0]["id"], "local-only");
        assert_eq!(
            j.exchange("a", answer).unwrap()[2]["reviews"],
            history[2]["reviews"]
        );
        assert!(!json!(j.context("a").unwrap())
            .to_string()
            .contains("local-only"));
        drop(j);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn migrated_history_search_has_stable_links_and_separate_visibility() {
        let dir = std::env::temp_dir().join(format!("pulso-history-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        {
            let old = Connection::open(dir.join("conversation.sqlite3")).unwrap();
            old.execute_batch("CREATE TABLE messages(id INTEGER PRIMARY KEY, owner TEXT NOT NULL, run TEXT NOT NULL, role TEXT NOT NULL,
                body TEXT NOT NULL,status TEXT NOT NULL DEFAULT '', preview TEXT NOT NULL DEFAULT 'null', private TEXT NOT NULL DEFAULT 'null');
                INSERT INTO messages(owner,run,role,body) VALUES('a','one','user','Revisá la instalación del catálogo'),
                    ('b','secret','user','Instalación de catálogo privado');").unwrap();
        }
        let mut j = Journal::open(&dir).unwrap();
        let target = json!({"kind":"income","id":"cobro-1"});
        j.append(
            "a",
            "one",
            "action",
            "Guardado",
            "saved",
            &json!({"target":target,"detail":{"Cliente":"Ficticio"}}),
            &Value::Null,
        )
        .unwrap();
        let hits = j.search("a", "CATALOGO instal", None, 0).unwrap();
        assert_eq!(hits.as_array().unwrap().len(), 1);
        assert!(hits[0]["at"].is_null());
        assert_eq!(hits[0]["records"][0]["target"], target);
        assert!(j
            .search("a", "instal", Some("one"), 0)
            .unwrap()
            .as_array()
            .unwrap()
            .is_empty());
        assert!(j
            .search("a", "privado", None, 0)
            .unwrap()
            .as_array()
            .unwrap()
            .is_empty());
        assert!(j.exchange("b", 1).is_err());
        assert_eq!(j.exchange("a", 1).unwrap().as_array().unwrap().len(), 2);
        j.remember("a", "Preferencia de prueba").unwrap();
        let id = j.memories("a").unwrap()[0]["id"].as_i64().unwrap();
        j.change_memory("a", id, None).unwrap();
        assert_eq!(
            j.search("a", "CATALOGO", Some("another"), 0).unwrap(),
            json!([])
        );
        drop(j);
        let j = Journal::open(&dir).unwrap();
        assert_eq!(
            j.search("a", "instal", None, 0)
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
        let id = j
            .append(
                "a",
                "two",
                "assistant",
                "",
                "working",
                &Value::Null,
                &Value::Null,
            )
            .unwrap();
        j.update(id, "done", "Buscá el presupuesto", &Value::Null)
            .unwrap();
        assert!(j.search("a", "presupuesto", None, 0).unwrap()[0]["at"].is_string());
        j.append(
            "a",
            "photo",
            "user",
            "",
            "",
            &json!({"attachments":[{"name":"Antena Córdoba.png"}]}),
            &Value::Null,
        )
        .unwrap();
        assert_eq!(
            j.search("a", "cordoba ant", None, 0).unwrap()[0]["text"],
            "Antena Córdoba.png"
        );
        drop(j);
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn history_keeps_the_request_after_many_steps() {
        let dir = std::env::temp_dir().join(format!("pulso-steps-{}", uuid::Uuid::new_v4()));
        let j = Journal::open(&dir).unwrap();
        let add = |run, role| {
            j.append("a", run, role, "", "", &Value::Null, &Value::Null)
                .unwrap()
        };
        add("old", "user");
        let request = add("long", "user");
        for _ in 0..42 {
            add("long", "tool");
        }
        add("long", "assistant");
        let page = j.history("a", i64::MAX).unwrap();
        assert_eq!(page.len(), 44);
        assert_eq!(page[0]["id"], request);
        assert_eq!(j.history("a", request).unwrap().len(), 1);
        drop(j);
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn restart_pages_owner_isolation_and_forgetting() {
        let dir = std::env::temp_dir().join(format!("pulso-mem-{}", std::process::id()));
        let a = "jane";
        let b = "juan";
        let _ = std::fs::create_dir_all(&dir);
        {
            let mut j = Journal::open(&dir).unwrap();
            j.0.execute_batch("DELETE FROM messages; DELETE FROM memories; DELETE FROM scope;")
                .unwrap();
            for i in 0..42 {
                j.append(
                    a,
                    "r",
                    "user",
                    &format!("turno {i}"),
                    "",
                    &Value::Null,
                    &Value::Null,
                )
                .unwrap();
            }
            j.remember(a, "los lunes").unwrap();
            j.set_model(a, Some("modelo-elegido")).unwrap();
            assert!(j.context(a).unwrap().len() <= 17);
            assert!(j.history(b, i64::MAX).unwrap().is_empty());
            let id = j.memories(a).unwrap()[0]["id"].as_i64().unwrap();
            j.change_memory(a, id, Some("los martes")).unwrap();
        }
        let j = Journal::open(&dir).unwrap();
        assert_eq!(j.model(a).unwrap().as_deref(), Some("modelo-elegido"));
        assert_eq!(j.model(b).unwrap(), None);
        j.set_model(a, None).unwrap();
        assert_eq!(j.model(a).unwrap(), None);
        assert!(j.context(a).unwrap().is_empty());
        let last = j.history(a, i64::MAX).unwrap();
        assert_eq!(last.len(), 40);
        assert_eq!(
            j.history(a, last[0]["id"].as_i64().unwrap()).unwrap().len(),
            2
        );
        assert_eq!(j.memories(a).unwrap()[0]["text"], "los martes");
    }
}
