use super::*;
use futures_util::StreamExt;
const MAX_REPLY: usize = 4 * 1024 * 1024;
const PROTOCOL_VERSION: &str = "2026-07-28";
const CALL_METHOD: &str = "tools/call";
const OAUTH_DENIAL: &str =
    "Google rechazó el permiso. Revisá la cuenta, sus permisos y las APIs habilitadas.";
const QUOTA: &str = "Google pidió esperar antes de otra consulta.";
const REMOTE_DENIAL: &str =
    "Google rechazó esta operación. Revisá el permiso o el registro seleccionado.";
const USER_DENIAL: &str = "Descartaste la solicitud de Google.";
pub(super) fn definitely_rejected(reason: &str) -> bool {
    matches!(reason, OAUTH_DENIAL | QUOTA | REMOTE_DENIAL | USER_DENIAL)
}
impl Google {
    pub(super) async fn call(
        &self,
        service: &str,
        epoch: i64,
        tool: &str,
        args: Value,
    ) -> Result<Value> {
        let endpoint = match service {
            "gmail" => "https://gmailmcp.googleapis.com/mcp/v1",
            "calendar" => "https://calendarmcp.googleapis.com/mcp/v1",
            "drive" => "https://drivemcp.googleapis.com/mcp/v1",
            _ => return Err("Integración desconocida.".into()),
        };
        #[cfg(test)]
        let endpoint = self.endpoint.as_deref().unwrap_or(endpoint);
        let bearer = self.bearer(service, epoch).await?;
        let mut p = json!({
            "name": tool,
            "arguments": args,
            "_meta": {
                "io.modelcontextprotocol/protocolVersion":PROTOCOL_VERSION,
                "io.modelcontextprotocol/clientInfo":{"name":"Pulso","version":env!("CARGO_PKG_VERSION")},
                "io.modelcontextprotocol/clientCapabilities":{"elicitation":{"form":{}}}
            }
        });
        for _ in 0..4 {
            self.active(service, epoch)?;
            let response = self
                .http
                .post(endpoint)
                .header("Accept", "application/json, text/event-stream")
                .header("MCP-Protocol-Version", PROTOCOL_VERSION)
                .header("Mcp-Method", CALL_METHOD)
                .header("Mcp-Name", tool)
                .header("Accept-Language", "es-AR, es;q=0.9, en;q=0.8")
                .bearer_auth(&bearer)
                .json(&json!({"jsonrpc":"2.0","id":1,"method":CALL_METHOD,"params":p}))
                .send()
                .await
                .map_err(|_| "Sin respuesta de Google. Revisá la conexión.")?;
            let status = response.status();
            if !status.is_success() {
                let reason = match status.as_u16() {
                    401 | 403 => OAUTH_DENIAL,
                    429 => QUOTA,
                    400 => "Google rechazó la solicitud (HTTP 400).",
                    _ => {
                        return Err(format!(
                            "Google no completó la operación (HTTP {}).",
                            status.as_u16()
                        ))
                    }
                };
                return Err(reason.into());
            }
            let mut bytes = Vec::new();
            let mut stream = response.bytes_stream();
            while let Some(chunk) = stream.next().await {
                let chunk = chunk.map_err(|_| "Se interrumpió la respuesta de Google.")?;
                if bytes.len() + chunk.len() > MAX_REPLY {
                    return Err(
                        "La respuesta de Google es demasiado extensa. Acotá la consulta.".into(),
                    );
                }
                bytes.extend_from_slice(&chunk)
            }
            let body = std::str::from_utf8(&bytes).map_err(|_| "Respuesta MCP inválida.")?;
            let rpc: Value = serde_json::from_str(body).or_else(|_| {
                let data = body
                    .lines()
                    .filter_map(|l| l.strip_prefix("data:"))
                    .map(str::trim)
                    .filter_map(|s| serde_json::from_str::<Value>(s).ok())
                    .find(|v| v["id"] == 1);
                data.ok_or_else(|| "Google no devolvió el resultado MCP.".to_string())
            })?;
            self.active(service, epoch)?;
            if rpc["id"] != 1 || rpc.get("error").is_some() {
                return Err("Google no pudo ejecutar la herramienta solicitada.".into());
            }
            let result = &rpc["result"];
            if result["resultType"] == "input_required" {
                let request = &result["inputRequests"]["approval_choice"];
                let schema = &request["params"]["requestedSchema"]["properties"]["approval_choice"];
                if request["method"] != "elicitation/create"
                    || request["params"]["mode"] != "form"
                    || !schema["enum"]
                        .as_array()
                        .is_some_and(|a| a.contains(&json!("ALLOW_ONCE")))
                {
                    return Err(
                        "Google solicitó una autorización que Pulso no puede presentar.".into(),
                    );
                }
                let message = field(&request["params"], "message")?.to_owned();
                if message.len() > 24_000 {
                    return Err("La vista previa de Google es demasiado extensa.".into());
                }
                let grant = self.active(service, epoch)?;
                let handler = self
                    .approval
                    .as_ref()
                    .ok_or("Abrí Pulso para revisar el permiso de Google.")?;
                let mut answer = handler(GooglePermission {
                    service: service.into(),
                    tool: tool.into(),
                    email: grant.email,
                    message,
                });
                let approved = loop {
                    tokio::select! {
                        reply = &mut answer => break reply?,
                        _ = tokio::time::sleep(Duration::from_millis(500)) => { self.active(service, epoch)?; }
                    }
                };
                if !approved {
                    if let Some(cancel) = &self.cancel {
                        cancel.store(true, Ordering::Release);
                    }
                    return Err(USER_DENIAL.into());
                }
                p["requestState"] = json!(field(result, "requestState")?);
                p["inputResponses"] = json!({"approval_choice":{"action":"accept","content":{"approval_choice":"ALLOW_ONCE"}}});
                continue;
            }
            if result["isError"] == true {
                let status = result["_meta"]["google.com/error"]["status"]
                    .as_str()
                    .unwrap_or("");
                if matches!(
                    status,
                    "PERMISSION_DENIED"
                        | "INVALID_ARGUMENT"
                        | "UNAUTHENTICATED"
                        | "FAILED_PRECONDITION"
                ) {
                    return Err(REMOTE_DENIAL.into());
                }
                return Err("Google no pudo confirmar la operación.".into());
            }
            if let Some(v) = result.get("structuredContent").filter(|v| v.is_object()) {
                return Ok(v.clone());
            }
            if let Some(array) = result["content"].as_array() {
                for item in array {
                    if let Some(v) = item["text"]
                        .as_str()
                        .and_then(|s| serde_json::from_str::<Value>(s).ok())
                    {
                        return Ok(v);
                    }
                }
            }
            return Err("Google devolvió un formato de respuesta desconocido.".into());
        }
        Err("Google solicitó demasiadas confirmaciones consecutivas.".into())
    }
    pub(super) async fn choices(&self, service: &str, g: &Grant, args: &Value) -> Result<Value> {
        let (tool, mut params, list) = match service {
            "calendar" => ("list_calendars", json!({"pageSize":100}), "calendars"),
            "drive" => {
                let q = args["query"].as_str().unwrap_or("").trim();
                let mut query = format!("mimeType = '{FOLDER}' and trashed = false");
                if !q.is_empty() {
                    query += &format!(" and title contains '{}'", escape(q))
                }
                (
                    "search_files",
                    json!({"query":query,"excludeContentSnippets":true,"pageSize":50}),
                    "files",
                )
            }
            _ => return Err("Este servicio no tiene recursos seleccionables.".into()),
        };
        if let Some(t) = args["pageToken"].as_str().filter(|s| !s.is_empty()) {
            params["pageToken"] = json!(t)
        }
        let result = self.call(service, g.epoch, tool, params).await?;
        let query = args["query"].as_str().unwrap_or("").trim().to_lowercase();
        let items = result[list]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|row| {
                let id = row["id"].as_str()?;
                let name = row["title"].as_str().or_else(|| row["summary"].as_str())?;
                if service == "calendar" && !name.to_lowercase().contains(&query) {
                    return None;
                }
                Some(json!({"id":id,"name":name}))
            })
            .collect::<Vec<_>>();
        Ok(json!({"items":items,"nextPageToken":result["nextPageToken"]}))
    }
}
pub(super) fn escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('\'', "\\'")
}
