use super::{err, Journal, Result, TurnContext};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize, Serialize)]
pub struct Mention {
    kind: String,
    id: String,
    name: String,
    start: usize,
}

#[derive(Deserialize, Serialize)]
pub struct Quote {
    id: i64,
    role: String,
    text: String,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct References {
    mentions: Vec<Mention>,
    quotes: Vec<Quote>,
    #[serde(default)]
    screens: Vec<TurnContext>,
    opened_from: Option<TurnContext>,
    sent_from: Option<TurnContext>,
}

pub(super) fn check_screen(view: &TurnContext, index: &Value) -> Result<()> {
    let find = |key: &str, id: Option<&str>| {
        index[key]
            .as_array()?
            .iter()
            .find(|row| row["id"].as_str() == id)
    };
    let valid = match view.page.as_str() {
        "Proyecto" => {
            view.project_id.is_some() && find("projects", view.project_id.as_deref()).is_some()
        }
        "Editor" => {
            view.checklist_id.is_some()
                && find("checklists", view.checklist_id.as_deref()).is_some_and(|row| {
                    view.block_id.as_ref().is_none_or(|block| {
                        row["blockIds"]
                            .as_array()
                            .is_some_and(|ids| ids.iter().any(|id| id == block))
                    })
                })
        }
        "Finanzas" => view.space_id.as_ref().is_none_or(|id| {
            index["financeScopes"].as_array().is_some_and(|scopes| {
                scopes.iter().any(|s| {
                    s["spaceId"] == *id && s["currency"].as_str() == view.currency.as_deref()
                })
            })
        }),
        "Vencimientos" | "Proyectos" | "Checklists" => true,
        _ => false,
    };
    if !valid {
        return Err(
            "Una referencia ya no está disponible. Revisá las referencias del pedido.".into(),
        );
    }
    Ok(())
}

impl References {
    pub(super) fn check_visibility(&self, options: &pulso::profile::Preferences) -> Result<()> {
        for screen in self
            .screens
            .iter()
            .chain(self.opened_from.iter())
            .chain(self.sent_from.iter())
        {
            crate::pulso_tools::availability::screen(
                options,
                &serde_json::to_value(screen).map_err(err)?,
            )?;
        }
        Ok(())
    }

    pub(super) fn needs_index(&self) -> bool {
        !self.mentions.is_empty()
            || self
                .screens
                .iter()
                .any(|s| matches!(s.page.as_str(), "Editor" | "Proyecto" | "Finanzas"))
    }

    pub(super) fn validate(
        &self,
        j: &Journal,
        owner: &str,
        message: &str,
        index: &Value,
    ) -> Result<Value> {
        // Offsets come from textarea.selectionStart, in UTF-16 code units.
        let utf16: Vec<_> = message.encode_utf16().collect();
        let mut end = 0;
        let mut mentions = Vec::new();
        for entry in &self.mentions {
            let collection = match entry.kind.as_str() {
                "project" => "projects",
                "checklist" => "checklists",
                _ => return Err("Tipo de mención desconocido.".into()),
            };
            let item = index[collection]
                .as_array()
                .and_then(|v| {
                    v.iter()
                        .find(|x| x["id"] == entry.id && x["name"] == entry.name)
                })
                .ok_or_else(|| format!("Revisá la mención @{} antes de enviar.", entry.name))?;
            let name: Vec<_> = format!("@{}", entry.name).encode_utf16().collect();
            if entry.start < end
                || !utf16
                    .get(entry.start..)
                    .is_some_and(|tail| tail.starts_with(&name))
            {
                return Err("El texto de la mención cambió. Revisá el pedido.".into());
            }
            end = entry.start + name.len();
            let mut value = serde_json::to_value(entry).map_err(err)?;
            if item["projectId"].is_string() {
                value["projectId"] = item["projectId"].clone();
            }
            mentions.push(value);
        }
        for q in &self.quotes {
            if q.text.trim().is_empty() {
                return Err("La cita no tiene contenido.".into());
            }
            let allowed:bool=j.0.query_row("SELECT EXISTS(SELECT 1 FROM messages WHERE owner=?1 AND id=?2 AND role=?3 AND (role='user' OR (role='assistant' AND status='done')))",params![owner,q.id,q.role],|r|r.get(0)).map_err(err)?;
            if !allowed {
                return Err(
                    "Una cita ya no pertenece a esta cuenta. Quitala antes de enviar.".into(),
                );
            }
        }
        for view in &self.screens {
            check_screen(view, index)?;
        }
        Ok(
            json!({"mentions":mentions,"quotes":self.quotes,"screens":self.screens,
            "openedFrom":self.opened_from,"sentFrom":self.sent_from}),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hidden_sections_cannot_be_attached_as_context_or_origins() {
        let opts = pulso::profile::Preferences {
            name: String::new(),
            finance: false,
            clients: false,
            billing: false,
            domains: false,
        };
        for view in [
            json!({"page":"Finanzas"}),
            json!({"page":"Proyecto","spaceId":"work"}),
            json!({"page":"Vencimientos","section":"Dominios"}),
        ] {
            for slot in ["screens", "openedFrom", "sentFrom"] {
                let mut data = json!({"mentions":[],"quotes":[]});
                data[slot] = if slot == "screens" {
                    json!([view])
                } else {
                    view.clone()
                };
                let refs: References = serde_json::from_value(data).unwrap();
                assert!(refs.check_visibility(&opts).is_err());
            }
        }
        let refs:References = serde_json::from_value(json!({"mentions":[],"quotes":[],"screens":[{"page":"Vencimientos"},{"page":"Proyecto","projectId":"p"}]})).unwrap();
        refs.check_visibility(&opts).unwrap();
    }

    #[test]
    fn added_screens_keep_period_and_origin_and_reject_removed_blocks() {
        let dir = std::env::temp_dir().join(format!("pulso-views-{}", uuid::Uuid::new_v4()));
        let journal = Journal::open(&dir).unwrap();
        let refs: References = serde_json::from_value(json!({
            "mentions":[], "quotes":[],
            "openedFrom":{"page":"Checklists"},
            "sentFrom":{"page":"Inicio"},
            "screens":[
                {"page":"Finanzas","section":"Personal","period":"2026-12"},
                {"page":"Editor","checklistId":"c","blockId":"b"}
            ]
        }))
        .unwrap();
        assert!(refs.needs_index());
        let mut index = json!({"checklists":[{"id":"c","blockIds":["b"]}]});
        let data = refs.validate(&journal, "one", "Compará", &index).unwrap();
        assert_eq!(data["openedFrom"]["page"], "Checklists");
        assert_eq!(data["sentFrom"]["page"], "Inicio");
        assert_eq!(data["screens"][0]["period"], "2026-12");
        assert_eq!(data["screens"][1]["blockId"], "b");
        index["checklists"][0]["blockIds"] = json!([]);
        assert!(refs.validate(&journal, "one", "Compará", &index).is_err());
        drop(journal);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn references_check_unicode_offsets_workspace_and_quote_owner() {
        let dir = std::env::temp_dir().join(format!("pulso-refs-{}", uuid::Uuid::new_v4()));
        let j = Journal::open(&dir).unwrap();
        let id = j
            .append(
                "one",
                "request",
                "user",
                "Material de referencia",
                "done",
                &Value::Null,
                &Value::Null,
            )
            .unwrap();
        let index = json!({"projects":[{"id":"a","name":"Diseño"}]});
        let refs:References=serde_json::from_value(json!({"mentions":[{"kind":"project","id":"a","name":"Diseño","start":3}],"quotes":[{"id":id,"role":"user","text":"Material"}]})).unwrap();
        let text = "📝 @Diseño";
        assert!(refs.validate(&j, "one", text, &index).is_ok());
        assert!(refs.validate(&j, "two", text, &index).is_err());
        assert!(refs.validate(&j, "one", text, &Value::Null).is_err());
        assert!(refs.validate(&j, "one", "a @Diseño", &index).is_err());
        drop(j);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
