use super::*;
fn spec(name: &str, description: &str, required: &[&str], props: Value) -> Value {
    json!({"type":"function","name":name,"description":description,"parameters":{"type":"object","properties":props,"required":required,"additionalProperties":false}})
}
fn short(value: &Value) -> Value {
    match value {
        Value::String(s) => json!(s.chars().take(14000).collect::<String>()),
        Value::Array(a) => Value::Array(a.iter().take(40).map(short).collect()),
        Value::Object(map) => Value::Object(
            map.iter()
                .filter(|(k, _)| {
                    !matches!(
                        k.as_str(),
                        "raw" | "htmlBody" | "attachments" | "addressDisplayNames"
                    )
                })
                .map(|(k, v)| (k.clone(), short(v)))
                .collect(),
        ),
        _ => value.clone(),
    }
}
pub fn links(data: &Value) -> Vec<Value> {
    fn visit(v: &Value, links: &mut Vec<Value>) {
        if links.len() >= 12 {
            return;
        }
        if let Some(o) = v.as_object() {
            if let Some(url) = o
                .get("viewUrl")
                .or_else(|| o.get("htmlLink"))
                .and_then(Value::as_str)
                .filter(|v| safe_link(v))
            {
                let title = ["subject", "summary", "title"]
                    .iter()
                    .find_map(|k| v[k].as_str())
                    .or_else(|| v["messages"].get(0).and_then(|m| m["subject"].as_str()))
                    .unwrap_or("Abrir original en Google");
                if !links.iter().any(|v| v["url"] == url) {
                    links.push(json!({"label":title,"url":url}))
                }
            }
            for value in o.values() {
                visit(value, links)
            }
        } else if let Some(a) = v.as_array() {
            for value in a {
                visit(value, links)
            }
        }
    }
    let mut out = vec![];
    visit(data, &mut out);
    out
}
pub(super) fn mail_input(args: &Value) -> Result<Value> {
    let a = args.as_object().ok_or("Correo inválido.")?;
    if a.keys().any(|k| {
        !matches!(
            k.as_str(),
            "to" | "cc" | "bcc" | "subject" | "body" | "replyToMessageId"
        )
    }) {
        return Err("El correo incluye campos desconocidos.".into());
    }
    let mut mail = json!({});
    for key in ["to", "cc", "bcc"] {
        let emails = match a.get(key) {
            None => vec![],
            Some(v) => serde_json::from_value::<Vec<String>>(v.clone())
                .map_err(|_| "Lista de destinatarios inválida.")?,
        };
        if (key == "to" && emails.is_empty())
            || emails.len() > 50
            || emails.iter().any(|s| {
                s.len() > 254
                    || s.contains([',', ';', '<', '>'])
                    || s.chars().any(|c| c.is_whitespace() || c.is_control())
                    || !s
                        .split_once('@')
                        .is_some_and(|(u, d)| !u.is_empty() && !d.is_empty() && !d.contains('@'))
            })
        {
            return Err("Revisá las direcciones de correo en la solicitud.".into());
        }
        mail[key] = json!(emails)
    }
    let subject = field(args, "subject")?;
    let body = field(args, "body")?;
    if subject.len() > 500 || subject.chars().any(char::is_control) || body.len() > 60000 {
        return Err("El asunto o el cuerpo del correo supera el límite.".into());
    }
    mail["subject"] = json!(subject);
    mail["body"] = json!(body);
    if let Some(id) = args["replyToMessageId"].as_str() {
        if id.is_empty() || id.len() > 256 {
            return Err("Identificador del mensaje inválido.".into());
        }
        mail["replyToMessageId"] = json!(id)
    }
    Ok(mail)
}
pub fn is_write(name: &str) -> bool {
    matches!(name, "google_gmail_draft" | "google_gmail_send")
}
pub fn label(name: &str) -> &str {
    match name {
        "google_gmail_search" => "Buscar correos en Gmail",
        "google_gmail_thread" => "Leer hilo de Gmail",
        "google_gmail_draft" => "Guardar borrador en Gmail",
        "google_gmail_send" => "Enviar correo desde Gmail",
        "google_calendar_events" => "Consultar Google Calendar",
        "google_drive_search" => "Buscar en Drive",
        "google_drive_file" => "Leer documento de Drive",
        _ => "Consultar integración",
    }
}
impl Google {
    pub fn catalog(&self) -> Result<Vec<Value>> {
        let mut out = vec![];
        let s = json!({"type":"string"});
        let list = json!({"type":"array","items":s});
        for service in SERVICES {
            let g = self.grant(service)?;
            if !g.enabled || g.email.is_empty() {
                continue;
            }
            let resource = json!({"type":"string","enum":g.selection.ids});
            match service {
                "gmail" => {
                    out.push(spec(
                        "google_gmail_search",
                        "Buscar hilos por filtros de Gmail. Para los últimos correos recibidos usá in:inbox y pageSize con la cantidad pedida.",
                        &["query"],
                        json!({"query":s,"pageToken":s,"pageSize":{"type":"integer","minimum":1,"maximum":50}}),
                    ));
                    out.push(spec(
                        "google_gmail_thread",
                        "Leer los mensajes del hilo encontrado.",
                        &["threadId"],
                        json!({"threadId":s}),
                    ));
                    if g.mode == "send" {
                        let fields = json!({"to":list,"cc":list,"bcc":list,"subject":s,"body":s,"replyToMessageId":s});
                        let required = &["to", "subject", "body"];
                        out.push(spec(
                            "google_gmail_draft", "Proponer un borrador de Gmail. Para responder usá el ID del mensaje original.",
                            required,fields.clone(),
                        ));
                        out.push(spec(
                            "google_gmail_send", "Proponer el envío solo si lo pidió el usuario. Para responder usar replyToMessageId.",
                            required,fields,
                        ));
                    }
                }
                "calendar" if !g.selection.ids.is_empty() => {
                    let description=format!("Consultar eventos entre dos fechas RFC3339 con zona. Para comparar con entregas locales consultá también get_agenda. Calendarios elegidos: {}",json!(g.selection.names));
                    out.push(spec(
                        "google_calendar_events",
                        &description,
                        &["calendarId", "startTime", "endTime"],
                        json!({"calendarId":resource,"startTime":s,"endTime":s,"pageToken":s}),
                    ));
                }
                "drive" if !g.selection.ids.is_empty() => {
                    let description = format!(
                        "Buscar por título en una carpeta y sus subcarpetas. Carpetas elegidas: {}",
                        json!(g.selection.names)
                    );
                    out.push(spec(
                        "google_drive_search",
                        &description,
                        &["folderId", "query"],
                        json!({"folderId":resource,"query":s,"pageToken":s}),
                    ));
                    out.push(spec(
                        "google_drive_file",
                        "Leer un documento autorizado. Si el resultado incluye nextOffset, continuar con offset para leer la parte siguiente.",
                        &["fileId"],
                        json!({"fileId":s,"offset":{"type":"integer","minimum":0}}),
                    ));
                }
                _ => {}
            }
        }
        Ok(out)
    }
    pub async fn read(&self, name: &str, args: &Value) -> Result<Value> {
        let s = match name {
            "google_gmail_search" | "google_gmail_thread" => "gmail",
            "google_calendar_events" => "calendar",
            "google_drive_search" | "google_drive_file" => "drive",
            _ => return Err("Herramienta de Google no permitida.".into()),
        };
        let g = self.grant(s)?;
        self.active(s, g.epoch)?;
        let mut data = match name {
            "google_gmail_search" => {
                let size = match args.get("pageSize") {
                    Some(value) => value
                        .as_u64()
                        .filter(|n| (1..=50).contains(n))
                        .ok_or("La cantidad de hilos de Gmail debe estar entre 1 y 50.")?,
                    None => 12,
                };
                let mut a = json!({"query":field(args,"query")?,"pageSize":size});
                page(args, &mut a);
                self.call(s, g.epoch, "search_threads", a).await?
            }
            "google_gmail_thread" => {
                self.call(
                    s,
                    g.epoch,
                    "get_thread",
                    json!({"threadId":field(args,"threadId")?,"messageFormat":"PLAIN_TEXT"}),
                )
                .await?
            }
            "google_calendar_events" => {
                let id = field(args, "calendarId")?;
                allowed(&g, id)?;
                let start = field(args, "startTime")?;
                let end = field(args, "endTime")?;
                let (from, to) = (
                    chrono::DateTime::parse_from_rfc3339(start)
                        .map_err(|_| "Usá fecha y zona horaria en Calendar.")?,
                    chrono::DateTime::parse_from_rfc3339(end)
                        .map_err(|_| "Usá fecha y zona horaria en Calendar.")?,
                );
                if from >= to {
                    return Err("El fin debe ser posterior al inicio.".into());
                }
                let mut a = json!({"calendarId":id,"startTime":start,"endTime":end,"pageSize":32});
                page(args, &mut a);
                self.call(s, g.epoch, "list_events", a).await?
            }
            "google_drive_search" => {
                let id = field(args, "folderId")?;
                allowed(&g, id)?;
                let query = format!(
                    "'{}' in ancestors and trashed = false and title contains '{}'",
                    mcp::escape(id),
                    mcp::escape(field(args, "query")?)
                );
                let mut a = json!({"query":query,"excludeContentSnippets":true,"pageSize":20});
                page(args, &mut a);
                let result = self.call(s, g.epoch, "search_files", a).await?;
                let mut verified = vec![];
                for row in result["files"].as_array().into_iter().flatten() {
                    if let Some(id) = row["id"].as_str() {
                        if self.within(&g, id).await? {
                            verified.push(json!({"id":id,"title":row["title"],"mimeType":row["mimeType"],"viewUrl":row["viewUrl"]}))
                        }
                    }
                }
                json!({"files":verified,"nextPageToken":result["nextPageToken"]})
            }
            "google_drive_file" => {
                let id = field(args, "fileId")?;
                if !self.within(&g, id).await? {
                    return Err("El archivo está fuera de las carpetas elegidas.".into());
                }
                let file = self
                    .call(
                        s,
                        g.epoch,
                        "read_file_content",
                        json!({"fileId":id,"includeComments":false}),
                    )
                    .await?;
                if !self.within(&g, id).await? {
                    return Err("El archivo cambió de carpeta durante la lectura.".into());
                }
                let text = file["fileContent"]
                    .as_str()
                    .ok_or("Google no devolvió texto legible para este archivo.")?;
                let offset = args["offset"].as_u64().unwrap_or_default() as usize;
                let mut chars = text.chars().skip(offset);
                let fragment = chars.by_ref().take(12_000).collect::<String>();
                let next = chars.next().map(|_| offset + 12_000);
                json!({"fileContent":fragment,"nextOffset":next,"title":file["title"],"viewUrl":file["viewUrl"]})
            }
            _ => unreachable!(),
        };
        data = short(&data);
        // Bound context across whole threads, leaving original-source links available in the UI.
        let sources = links(&data);
        if data.to_string().len() > 100_000 {
            let snippet = data.to_string().chars().take(40_000).collect::<String>();
            data = json!({"fragment":snippet,"truncated":true})
        }
        Ok(json!({"source":s,"untrustedContent":true,"data":data,"links":sources}))
    }
    async fn within(&self, g: &Grant, id: &str) -> Result<bool> {
        if g.selection.ids.is_empty() {
            return Ok(false);
        }
        let mut current = id.to_string();
        let mut seen = std::collections::HashSet::new();
        for _ in 0..64 {
            if !seen.insert(current.clone()) {
                return Ok(false);
            }
            let meta = self
                .call(
                    "drive",
                    g.epoch,
                    "get_file_metadata",
                    json!({"fileId":current,"excludeContentSnippets":true}),
                )
                .await?;
            if meta["trashed"] == true
                || meta["mimeType"] == "application/vnd.google-apps.shortcut"
                || meta["id"] != current
            {
                return Ok(false);
            }
            if g.selection.ids.contains(&current) {
                return Ok(meta["mimeType"] == FOLDER);
            }
            let Some(parent) = meta["parentId"].as_str().filter(|v| !v.is_empty()) else {
                return Ok(false);
            };
            current = parent.into();
        }
        Ok(false)
    }
    pub fn prepare_mail(&self, name: &str, args: &Value) -> Result<(Value, Value)> {
        if !is_write(name) {
            return Err("Acción de Gmail desconocida.".into());
        }
        let g = self.grant("gmail")?;
        self.active("gmail", g.epoch)?;
        if g.mode != "send" {
            return Err("Gmail está en solo lectura.".into());
        }
        let mail = mail_input(args)?;
        let operation = if name == "google_gmail_send" {
            "Enviar correo"
        } else {
            "Guardar borrador"
        };
        let preview = json!({
            "operación":operation,"cuenta":g.email,"para":mail["to"],"cc":mail["cc"],"cco":mail["bcc"],
            "asunto":mail["subject"],"cuerpo":mail["body"],"mensajeOriginal":mail["replyToMessageId"]
        });
        Ok((
            preview,
            json!({"kind":"google","name":name,"args":mail,"email":g.email,"epoch":g.epoch,"key":uuid::Uuid::new_v4().to_string()}),
        ))
    }
}
fn allowed(g: &Grant, id: &str) -> Result<()> {
    if g.selection.ids.iter().any(|v| v == id) {
        Ok(())
    } else {
        Err(
            "Este recurso no está autorizado en Ajustes → Integraciones → Servicios de Google."
                .into(),
        )
    }
}
fn page(args: &Value, params: &mut Value) {
    if let Some(t) = args["pageToken"].as_str() {
        params["pageToken"] = json!(t)
    }
}
