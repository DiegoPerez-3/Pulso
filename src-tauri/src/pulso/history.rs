use super::{err, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

// Legacy conversations have a stable order but no timestamp. Keep those dates unknown.
pub(super) fn migrate(db: &Connection) -> Result<()> {
    let ready = |db: &Connection| {
        db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='history_search')",
            [],
            |r| r.get::<_, bool>(0),
        )
        .map_err(err)
    };
    if ready(db)? {
        return Ok(());
    }
    let tx = rusqlite::Transaction::new_unchecked(db, rusqlite::TransactionBehavior::Immediate)
        .map_err(err)?;
    if !ready(&tx)? {
        tx.execute_batch("
            ALTER TABLE messages ADD COLUMN created_at TEXT;
            CREATE INDEX history_run ON messages(owner,run,id);
            CREATE VIRTUAL TABLE history_search USING fts5(text, tokenize='unicode61 remove_diacritics 2');
            CREATE VIEW searchable_messages AS
                SELECT id, CASE WHEN role='action' THEN trim(
                    coalesce(json_extract(preview,'$.detail.title'),body) || ' ' ||
                    coalesce(json_extract(preview,'$.detail.Elemento'),'') || ' ' ||
                    coalesce(json_extract(preview,'$.detail.Cliente'),'') || ' ' ||
                    coalesce(json_extract(preview,'$.detail.Checklist'),'') || ' ' ||
                    coalesce(json_extract(preview,'$.detail.Servicio'),''))
                    WHEN role='user' THEN trim(body || ' ' || coalesce(
                        (SELECT group_concat(json_extract(file.value,'$.name'),' ') FROM json_each(preview,'$.attachments') file),''))
                    ELSE body END AS text FROM messages
                WHERE (role='user' OR (role='assistant' AND status='done') OR (role='action' AND status='saved'))
                AND (body<>'' OR (role='user' AND json_array_length(preview,'$.attachments')>0));
            INSERT INTO history_search(rowid,text) SELECT id,text FROM searchable_messages;
            CREATE TRIGGER history_search_insert AFTER INSERT ON messages BEGIN
                INSERT INTO history_search(rowid,text) SELECT id,text FROM searchable_messages WHERE id=new.id;
            END;
            CREATE TRIGGER history_search_update AFTER UPDATE OF body,status,preview ON messages BEGIN
                DELETE FROM history_search WHERE rowid=old.id;
                INSERT INTO history_search(rowid,text) SELECT id,text FROM searchable_messages WHERE id=new.id;
            END;
            CREATE TRIGGER history_search_delete AFTER DELETE ON messages BEGIN
                DELETE FROM history_search WHERE rowid=old.id;
            END;
        ").map_err(err)?;
    }
    tx.commit().map_err(err)
}

pub(super) fn exchange(db: &Connection, owner: &str, id: i64) -> Result<Value> {
    let run: String = db
        .query_row(
            "SELECT run FROM messages WHERE owner=? AND id=?",
            params![owner, id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?
        .ok_or("El mensaje ya no está en esta cuenta.")?;
    let mut q = db.prepare("SELECT id,role,body,status,preview,created_at ,CASE WHEN role='action' AND status='saved' THEN json_extract(private,'$.reviews') END FROM messages WHERE owner=? AND run=? ORDER BY id").map_err(err)?;
    let rows = q.query_map(params![owner,run], |r| {
        let preview: String = r.get(4)?;
        Ok(json!({"reviews":r.get::<_,Option<String>>(6)?.and_then(|s|serde_json::from_str::<Value>(&s).ok()),"id":r.get::<_,i64>(0)?, "run":run, "role":r.get::<_,String>(1)?,"text":r.get::<_,String>(2)?,
            "status":r.get::<_,String>(3)?,"preview":serde_json::from_str::<Value>(&preview).unwrap_or_default(),"at":r.get::<_,Option<String>>(5)?}))
    }).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    Ok(json!(rows))
}

// Earlier receipts only linked the finance page or parent checklist. Join the private proposal
// and confirmation key, not a name/date match, to recover verifiable targets from that workspace.
pub(super) fn recover_links(journal: &Connection, workspace: &Connection) -> Result<()> {
    let has_operations: bool = workspace
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='pulso_operations')",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    if !has_operations {
        return Ok(());
    }
    let tx =
        rusqlite::Transaction::new_unchecked(journal, rusqlite::TransactionBehavior::Immediate)
            .map_err(err)?;
    {
        let mut old=tx.prepare("SELECT id,json_extract(private,'$.payload.id'),json_extract(private,'$.key') FROM messages
            WHERE created_at IS NULL AND role='action' AND status='saved' AND json_extract(private,'$.kind')='workspace'
            AND ((json_extract(preview,'$.target.kind')='finance' AND json_extract(preview,'$.target.id')='')
                 OR (json_extract(preview,'$.receipt.message')='Agregar bloque' AND json_extract(preview,'$.target.blockId') IS NULL))").map_err(err)?;
        let mut operation=workspace.prepare("SELECT payload FROM pulso_operations WHERE id=? AND request_id=? AND result IS NOT NULL
            AND json_extract(payload,'$.generation')=(SELECT generation FROM workspace_identity WHERE id=1)").map_err(err)?;
        for row in old
            .query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(err)?
        {
            let (id, proposal, key) = row.map_err(err)?;
            let Some(encoded) = operation
                .query_row(params![proposal, key], |r| r.get::<_, String>(0))
                .optional()
                .map_err(err)?
            else {
                continue;
            };
            let op: Value = serde_json::from_str(&encoded).map_err(err)?;
            let action = &op["finance"];
            let target = match (op["result"]["message"].as_str(), action["type"].as_str()) {
                (Some("Agregar bloque"), _) => {
                    let list = &op["result"]["target"]["id"];
                    if !list.is_string() {
                        continue;
                    }
                    json!({"kind":"checklist","id":list,"blockId":proposal})
                }
                (_, Some("collect")) => {
                    let Some(bill) = op["before_finance"]["installments"]
                        .as_array()
                        .and_then(|rows| rows.iter().find(|r| r["id"] == action["installmentId"]))
                    else {
                        continue;
                    };
                    let Some(id) = bill["id"].as_str() else {
                        continue;
                    };
                    let income = bill["incomeId"]
                        .as_str()
                        .map(str::to_owned)
                        .unwrap_or_else(|| format!("collection:{id}"));
                    json!({"kind":"income","id":income})
                }
                (_, Some("createIncome" | "createExpense" | "updateIncome" | "updateExpense")) => {
                    let kind = if action["type"]
                        .as_str()
                        .unwrap_or_default()
                        .ends_with("Income")
                    {
                        "income"
                    } else {
                        "expense"
                    };
                    let Some(id) = action["id"]
                        .as_str()
                        .or(action[format!("{kind}Id")].as_str())
                    else {
                        continue;
                    };
                    json!({"kind":kind,"id":id})
                }
                _ => continue,
            };
            tx.execute("UPDATE messages SET preview=json_set(preview,'$.target',json(?2),'$.receipt.target',json(?2)) WHERE id=?1",
                params![id,target.to_string()]).map_err(err)?;
        }
    }
    tx.commit().map_err(err)
}

pub(super) fn favorites(db: &Connection, owner: &str) -> Result<Vec<i64>> {
    let mut stmt = db
        .prepare("SELECT message_id FROM message_favorites WHERE owner=? ORDER BY message_id DESC")
        .map_err(err)?;
    let ids = stmt.query_map([owner], |r| r.get(0)).map_err(err)?;
    ids.collect::<rusqlite::Result<_>>().map_err(err)
}

pub(super) fn favorite(db: &Connection, owner: &str, id: i64, value: bool) -> Result<()> {
    if value {
        let count = db
            .execute(
                "INSERT INTO message_favorites(owner,message_id)
            SELECT owner,id FROM messages WHERE owner=?1 AND id=?2 AND
            (role='user' OR (role='assistant' AND status='done' AND body<>''))
            ON CONFLICT(owner,message_id) DO UPDATE SET owner=excluded.owner",
                params![owner, id],
            )
            .map_err(err)?;
        if count == 0 {
            return Err("El mensaje ya no está disponible en esta cuenta.".into());
        }
    } else {
        db.execute(
            "DELETE FROM message_favorites WHERE owner=? AND message_id=?",
            params![owner, id],
        )
        .map_err(err)?;
    }
    Ok(())
}

pub(super) fn search(
    db: &Connection,
    owner: &str,
    phrase: &str,
    assistant_run: Option<&str>,
    offset: usize,
    favorites_only: bool,
) -> Result<Value> {
    if phrase.chars().count() > 256 {
        return Err("Usá hasta 256 caracteres para buscar.".into());
    }
    let query = phrase
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(|word| format!("\"{word}\"*"))
        .collect::<Vec<_>>()
        .join(" AND ");
    if query.is_empty() && (!favorites_only || !phrase.trim().is_empty()) {
        return Ok(json!([]));
    }
    let cutoff = if assistant_run.is_some() {
        db.query_row("SELECT cutoff FROM scope WHERE owner=?", [owner], |r| {
            r.get::<_, i64>(0)
        })
        .optional()
        .map_err(err)?
        .unwrap_or(0)
    } else {
        0
    };
    let limit = if assistant_run.is_some() { 8 } else { 20 };
    let sql = if query.is_empty() {
        "SELECT m.id,m.run,m.role,m.created_at,substr(m.body,1,360)
        FROM message_favorites f JOIN messages m ON m.id=f.message_id AND m.owner=f.owner
        WHERE f.owner=?2 ORDER BY f.message_id DESC LIMIT ?7 OFFSET ?8"
    } else {
        "SELECT m.id,m.run,m.role,m.created_at,snippet(history_search,0,'','','…',32)
        FROM history_search JOIN messages m ON m.id=history_search.rowid
        WHERE history_search MATCH ?1 AND m.owner=?2 AND m.id>?3 AND (?4 IS NULL OR m.run<>?5)
        AND (NOT ?6 OR EXISTS (SELECT 1 FROM message_favorites f WHERE f.owner=m.owner AND f.message_id=m.id))
        ORDER BY rank,m.id DESC LIMIT ?7 OFFSET ?8"
    };
    let mut search = db.prepare(sql).map_err(err)?;
    let hits = search
        .query_map(
            params![
                query,
                owner,
                cutoff,
                assistant_run,
                assistant_run,
                favorites_only,
                limit,
                offset
            ],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, String>(4)?,
                ))
            },
        )
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    let mut linked = db
        .prepare(
            "SELECT preview FROM messages WHERE owner=? AND run=? AND id>? AND
        ((role='action' AND status='saved') OR (role='assistant' AND status='done')) ORDER BY id",
        )
        .map_err(err)?;
    let mut output = Vec::new();
    for (id, run, role, at, excerpt) in hits {
        let mut records = Vec::new();
        let previews = linked
            .query_map(params![owner, run, cutoff], |r| r.get::<_, String>(0))
            .map_err(err)?;
        for encoded in previews {
            let preview: Value = serde_json::from_str(&encoded.map_err(err)?).map_err(err)?;
            let label = preview["detail"]["Elemento"]
                .as_str()
                .or(preview["detail"]["Cliente"].as_str());
            if let Some(source) = source(&preview["target"], label) {
                push_unique(&mut records, source);
            }
            if let Some(sources) = preview["sources"].as_array() {
                for item in sources.iter().filter(|s| s["target"]["kind"] != "message") {
                    if let Some(record) = source(&item["target"], item["label"].as_str()) {
                        push_unique(&mut records, record);
                    }
                }
            }
        }
        output.push(json!({"id":id,"role":role,"at":at,"text":excerpt,"target":{"kind":"message","id":id.to_string()},"records":records}));
    }
    Ok(json!(output))
}

fn push_unique(items: &mut Vec<Value>, item: Value) {
    if !items.iter().any(|s| s["target"] == item["target"]) {
        items.push(item);
    }
}

fn source(target: &Value, label: Option<&str>) -> Option<Value> {
    let kind = target["kind"].as_str()?;
    let action = match kind {
        "message" => "Ver conversación",
        "project" => "Abrir proyecto",
        "checklist" if target["blockId"].is_string() => "Abrir bloque",
        "checklist" => "Abrir checklist",
        "event" => "Abrir vencimiento",
        "income" => "Abrir cobro",
        "expense" => "Abrir gasto",
        "transfer" => "Abrir transferencia",
        "plan" => "Abrir planificación",
        "obligation" => "Abrir obligación",
        "payout" => "Abrir entrega",
        "account" => "Abrir cuenta",
        "customer" => "Abrir cliente",
        "service" => "Abrir servicio",
        "installment" => "Abrir cuota",
        "domain" => "Abrir dominio",
        "subscription" => "Abrir suscripción",
        "personalPayment" => "Abrir débito",
        _ => return None,
    };
    if target["id"].as_str()?.is_empty() {
        return None;
    }
    let label = label
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(100).collect::<String>())
        .unwrap_or_else(|| action.to_owned());
    Some(json!({"target":target,"label":label}))
}

// References are minted from native results for this turn. Reply text never supplies a route or URL.
#[derive(Default)]
pub(super) struct Sources {
    references: Vec<Value>,
    // Offer a way back even if the model omits the optional inline marker.
    consulted: Vec<Value>,
}
impl Sources {
    fn mark(&mut self, row: &mut Value) -> Option<Value> {
        let label = ["label", "name", "description", "title", "period", "text"]
            .iter()
            .find_map(|key| row[*key].as_str())
            .or_else(|| row["project"]["name"].as_str());
        let record = source(&row["target"], label)?;
        let index = self
            .references
            .iter()
            .position(|s| s["target"] == record["target"])
            .unwrap_or_else(|| {
                self.references.push(record.clone());
                self.references.len() - 1
            });
        row["citation"] = json!(format!("[[P{}]]", index + 1));
        Some(record)
    }
    fn mark_rows(&mut self, rows: &mut Value) {
        if let Some(items) = rows.as_array_mut() {
            for row in items {
                self.mark(row);
            }
        }
    }
    pub fn annotate(&mut self, name: &str, value: &mut Value) {
        if value.get("error").is_some() {
            return;
        }
        match name {
            "buscar_conversacion" => {
                if let Some(hits) = value.as_array_mut() {
                    for (idx, row) in hits.iter_mut().enumerate() {
                        let hit = self.mark(row);
                        self.mark_rows(&mut row["records"]);
                        if idx < 3 {
                            if let Some(hit) = hit {
                                push_unique(&mut self.consulted, hit);
                            }
                            if let Some(records) = row["records"].as_array() {
                                for record in records.iter().take(3) {
                                    if let Some(record) =
                                        source(&record["target"], record["label"].as_str())
                                    {
                                        push_unique(&mut self.consulted, record);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            "get_workspace" => {
                self.mark(value);
                for key in ["projects", "checklists"] {
                    if let Some(rows) = value.pointer_mut(&format!("/workspace/{key}")) {
                        self.mark_rows(rows);
                    }
                }
                if let Some(rows) = value.get_mut("checklists") {
                    self.mark_rows(rows);
                }
                if let Some(list) = value.get_mut("checklist") {
                    self.mark_rows(&mut list["loose"]);
                    if let Some(sections) = list["sections"].as_array_mut() {
                        for section in sections {
                            self.mark_rows(&mut section["blocks"]);
                        }
                    }
                }
            }
            "get_finances" => self.mark_rows(&mut value["records"]),
            "get_agenda" => self.mark_rows(&mut value["events"]),
            _ if value.get("changed").is_some() && crate::pulso_tools::writes_records(name) => {
                self.mark(value);
            }
            _ => {}
        }
    }

    pub fn resolve(&self, text: &str) -> (String, Value) {
        let mut body = String::new();
        // Markdown positions in the webview count UTF-16 code units, not UTF-8 bytes.
        let mut offset = 0;
        let mut rest = text;
        let mut sources = Vec::new();
        while let Some(start) = rest.find("[[P") {
            let segment = &rest[..start];
            body.push_str(segment);
            offset += segment.encode_utf16().count();
            let marker = &rest[start + 3..];
            if let Some(end) = marker
                .find("]]")
                .filter(|n| *n > 0 && *n <= 12 && marker[..*n].bytes().all(|b| b.is_ascii_digit()))
            {
                if let Ok(n) = marker[..end].parse::<usize>() {
                    if let Some(item) = n.checked_sub(1).and_then(|i| self.references.get(i)) {
                        let mut cited = item.clone();
                        cited["offset"] = json!(offset);
                        push_unique(&mut sources, cited);
                    }
                }
                rest = &marker[end + 2..];
            } else {
                body.push_str("[[P");
                offset += 3;
                rest = marker;
            }
        }
        body.push_str(rest);
        let body = body.trim_end();
        let length = body.encode_utf16().count();
        for item in &mut sources {
            if item["offset"]
                .as_u64()
                .is_some_and(|pos| pos > length as u64)
            {
                item["offset"] = json!(length);
            }
        }
        if sources.is_empty() && !body.trim().is_empty() {
            sources.clone_from(&self.consulted);
        }
        (
            body.into(),
            if sources.is_empty() {
                Value::Null
            } else {
                json!({"sources":sources})
            },
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stars_are_private_searchable_and_independent_of_recent_history() {
        let dir = std::env::temp_dir().join(format!("pulso-stars-{}", uuid::Uuid::new_v4()));
        let j = crate::pulso_agent::Journal::open(&dir).unwrap();
        for i in 0..45 {
            let id = j
                .append(
                    "one",
                    &i.to_string(),
                    if i % 2 == 0 { "user" } else { "assistant" },
                    &format!("Revisión del catálogo {i}"),
                    "done",
                    &Value::Null,
                    &Value::Null,
                )
                .unwrap();
            if i < 21 {
                favorite(&j.0, "one", id, true).unwrap();
            }
        }
        assert!(favorite(&j.0, "two", 1, true).is_err());
        assert!(favorites(&j.0, "two").unwrap().is_empty());
        assert!(search(&j.0, "two", "", None, 0, true)
            .unwrap()
            .as_array()
            .unwrap()
            .is_empty());
        drop(j);
        let j = crate::pulso_agent::Journal::open(&dir).unwrap();
        assert_eq!(favorites(&j.0, "one").unwrap().len(), 21);
        assert_eq!(search(&j.0, "one", "", None, 20, true).unwrap()[0]["id"], 1);
        assert_eq!(
            search(&j.0, "one", "catalogo", None, 20, true).unwrap()[0]["id"],
            1
        );
        favorite(&j.0, "one", 1, false).unwrap();
        assert_eq!(favorites(&j.0, "one").unwrap().len(), 20);
        assert_eq!(j.exchange("one", 1).unwrap()[0]["id"], 1);
        drop(j);
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn recover_legacy_receipt_only_for_confirmed_operation_and_matching_workspace() {
        let dir = std::env::temp_dir().join(format!("pulso-old-links-{}", uuid::Uuid::new_v4()));
        let j = crate::pulso_agent::Journal::open(&dir).unwrap();
        let ws = Connection::open_in_memory().unwrap();
        ws.execute_batch("CREATE TABLE workspace_identity(id INTEGER PRIMARY KEY,generation TEXT);
            INSERT INTO workspace_identity VALUES(1,'workspace');
            CREATE TABLE pulso_operations(id TEXT PRIMARY KEY, request_id TEXT,payload TEXT,result TEXT);").unwrap();
        let op = json!({"generation":"workspace","finance":{"type":"collect","installmentId":"bill"},"before_finance":{"installments":[{"id":"bill","incomeId":null}]}});
        ws.execute(
            "INSERT INTO pulso_operations VALUES('first','ok',?,'{}')",
            [op.to_string()],
        )
        .unwrap();
        let mut ids = Vec::new();
        for key in ["ok", "wrong"] {
            ids.push(
                j.append(
                    "owner",
                    "run",
                    "action",
                    "Guardado",
                    "saved",
                    &json!({"receipt":{"message":"Cobrar"},"target":{"kind":"finance","id":""}}),
                    &json!({"kind":"workspace","payload":{"id":"first"},"key":key}),
                )
                .unwrap(),
            );
        }
        j.0.execute("UPDATE messages SET created_at=NULL", [])
            .unwrap();
        j.recover_links(&ws).unwrap();
        j.recover_links(&ws).unwrap();
        let rows = j.exchange("owner", ids[0]).unwrap();
        assert_eq!(
            rows[0]["preview"]["target"],
            json!({"kind":"income","id":"collection:bill"})
        );
        assert_eq!(rows[1]["preview"]["target"]["kind"], "finance");
        drop(j);
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn citations_only_open_returned_local_targets_and_are_deduplicated() {
        let mut list = Sources::default();
        let mut result = json!({"records":[{"name":"Catálogo","target":{"kind":"checklist","id":"1"}},
            {"name":"Abono","target":{"kind":"income","id":"2"}},{"target":{"kind":"shell","id":"ignored"}}]});
        list.annotate("get_finances", &mut result);
        assert!(result["records"][2]["citation"].is_null());
        let mut foreign = json!({"target":{"kind":"income","id":"not-native"},"changed":true});
        list.annotate("files_read", &mut foreign);
        assert!(foreign["citation"].is_null());
        let (body, refs) = list.resolve("Cobro [[P2]][[P2]][[P70]]");
        assert_eq!(body, "Cobro");
        assert_eq!(refs["sources"].as_array().unwrap().len(), 1);
        assert_eq!(refs["sources"][0]["target"], result["records"][1]["target"]);
        assert_eq!(refs["sources"][0]["offset"], 5);
        let (body, refs) = list.resolve("📆 **Catálogo**[[P1]]\nAbono [[P2]] ");
        assert_eq!(body, "📆 **Catálogo**\nAbono");
        assert_eq!(
            refs["sources"][0]["offset"],
            "📆 **Catálogo**".encode_utf16().count()
        );
        assert_eq!(refs["sources"][1]["offset"], body.encode_utf16().count());
    }
}
