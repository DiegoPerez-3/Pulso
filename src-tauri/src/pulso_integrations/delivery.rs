use super::*;
// Each approved message owns a durable reservation before contacting Gmail.
// If the response disappears, only reconciliation is allowed for the identical mail.
impl Google {
    pub fn needs_verification(&self, proposal: &Value) -> Result<bool> {
        self.db()?
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM deliveries WHERE id=? AND status='uncertain')",
                [field(proposal, "key")?],
                |r| r.get(0),
            )
            .map_err(err)
    }
    /// Recheck a previous attempt after reconnecting. This path can only read from Gmail.
    pub async fn verify_mail(&self, proposal: &Value) -> Result<Value> {
        let key = field(proposal, "key")?;
        let name = field(proposal, "name")?;
        if !actions::is_write(name) {
            return Err("Este registro no corresponde a Gmail.".into());
        }
        let grant = self.grant("gmail")?;
        self.active("gmail", grant.epoch)?;
        if proposal["email"] != grant.email {
            return Err("Conectá la cuenta de Gmail del envío original.".into());
        }
        let row = self
            .db()?
            .query_row(
                "SELECT status, started, receipt FROM deliveries WHERE id=? AND email=?",
                params![key, grant.email],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, Option<String>>(2)?,
                    ))
                },
            )
            .optional()
            .map_err(err)?;
        match row {
            Some((status, _, Some(receipt))) if status == "saved" => {
                serde_json::from_str(&receipt).map_err(err)
            }
            Some((status, since, baseline)) if status == "uncertain" => {
                self.reconcile(
                    &grant,
                    name,
                    &proposal["args"],
                    key,
                    since,
                    baseline.as_deref(),
                )
                .await
            }
            _ => Err("No hay una operación enviada pendiente de comprobación.".into()),
        }
    }
    pub async fn confirm_mail(&self, proposal: &Value) -> Result<Value> {
        let key = field(proposal, "key")?;
        let name = field(proposal, "name")?;
        if !actions::is_write(name) {
            return Err("Operación de correo desconocida.".into());
        }
        let epoch = proposal["epoch"]
            .as_i64()
            .ok_or("Falta la versión del permiso.")?;
        let g = self.active("gmail", epoch)?;
        if g.mode != "send" || proposal["email"] != g.email {
            return Err("El permiso de Gmail cambió desde la vista previa.".into());
        }
        let mail = actions::mail_input(&proposal["args"])?;
        let fingerprint = format!(
            "{:x}",
            Sha256::digest(json!([name, &g.email, &mail]).to_string().as_bytes())
        );
        let prior = self
            .db()?
            .query_row(
                "SELECT id,status,receipt,started FROM deliveries
             WHERE id=? OR (fingerprint=? AND status='uncertain') ORDER BY id=? DESC LIMIT 1",
                params![key, &fingerprint, key],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<String>>(2)?,
                        r.get::<_, i64>(3)?,
                    ))
                },
            )
            .optional()
            .map_err(err)?;
        if let Some((original, status, receipt, since)) = prior {
            return match status.as_str() {
                "saved" => {
                    serde_json::from_str(receipt.as_deref().ok_or("Falta comprobante de Gmail.")?)
                        .map_err(err)
                }
                "uncertain" => {
                    self.reconcile(&g, name, &mail, &original, since, receipt.as_deref())
                        .await
                }
                _ => Err("Esta operación fue descartada.".into()),
            };
        }
        let started = now() - 10;
        // Baseline prevents an old identical send/draft being treated as this operation.
        let prior = self.recent_messages(&g, name, started).await?;
        let baseline = prior
            .iter()
            .filter_map(|v| v["id"].as_str())
            .collect::<Vec<_>>();
        let baseline = serde_json::to_string(&baseline).map_err(err)?;
        self.active("gmail", epoch)?;
        self.db()?.execute(
            "INSERT INTO deliveries(id,fingerprint,email,started,status,receipt) VALUES(?,?,?,?,'uncertain',?)",
            params![key,fingerprint,&g.email,started,baseline]
        ).map_err(|_|"Ya hay un intento de este correo. Revisá el resultado antes de reenviar.")?;
        let tool = if name == "google_gmail_send" {
            "send_message"
        } else {
            "create_draft"
        };
        match self.call("gmail", epoch, tool, mail.clone()).await {
            Ok(v) => self.save_receipt(key, &v, false),
            Err(reason) if mcp::definitely_rejected(&reason) => {
                self.db()?
                    .execute(
                        "UPDATE deliveries SET status='declined',receipt=NULL WHERE id=?",
                        [key],
                    )
                    .map_err(err)?;
                Err(reason)
            }
            Err(_) => {
                self.reconcile(&g, name, &mail, key, started, Some(&baseline))
                    .await
            }
        }
    }
    fn save_receipt(&self, key: &str, v: &Value, reconciled: bool) -> Result<Value> {
        let id = field(v, "id")?;
        let urls = actions::links(v);
        let receipt = json!({"id":id,"links":urls,"externalUrl":urls.first().map(|v|v["url"].clone()),"verificadoEnGmail":reconciled});
        self.db()?
            .execute(
                "UPDATE deliveries SET status='saved',receipt=? WHERE id=?",
                params![receipt.to_string(), key],
            )
            .map_err(err)?;
        Ok(receipt)
    }
    async fn recent_messages(&self, g: &Grant, name: &str, since: i64) -> Result<Vec<Value>> {
        let draft = name == "google_gmail_draft";
        let list = if draft {
            "list_drafts"
        } else {
            "search_threads"
        };
        let result=self.call("gmail",g.epoch,list,json!({"query":format!("in:{} after:{}",if draft{"drafts"}else{"sent"},since),"pageSize":50})).await?;
        if result["nextPageToken"]
            .as_str()
            .is_some_and(|v| !v.is_empty())
        {
            return Err(
                "Hay demasiados mensajes recientes para comprobar el envío con certeza.".into(),
            );
        }
        if draft {
            return Ok(result["drafts"].as_array().cloned().unwrap_or_default());
        }
        let mut messages = vec![];
        for thread in result["threads"].as_array().into_iter().flatten() {
            let full = self
                .call(
                    "gmail",
                    g.epoch,
                    "get_thread",
                    json!({"threadId":field(thread,"id")?,"messageFormat":"PLAIN_TEXT"}),
                )
                .await?;
            for m in full["messages"].as_array().into_iter().flatten() {
                if m["labelIds"]
                    .as_array()
                    .is_some_and(|a| a.contains(&json!("SENT")))
                {
                    messages.push(m.clone())
                }
            }
        }
        Ok(messages)
    }
    async fn reconcile(
        &self,
        g: &Grant,
        name: &str,
        mail: &Value,
        key: &str,
        since: i64,
        baseline: Option<&str>,
    ) -> Result<Value> {
        let prior: Vec<String> = serde_json::from_str(baseline.unwrap_or("[]")).map_err(err)?;
        let candidates=self.recent_messages(g,name,since).await.map_err(|_|"Gmail no pudo confirmar el resultado. El intento quedó registrado y no se volverá a enviar automáticamente.")?;
        let mut matches = vec![];
        for candidate in candidates {
            let id = field(&candidate, "id")?;
            if prior.iter().any(|v| v == id) {
                continue;
            }
            let full = if name == "google_gmail_draft" {
                self.call("gmail", g.epoch, "get_draft", json!({"draftId":id}))
                    .await?
            } else {
                candidate
            };
            let clean = |r: &Value| {
                let mut items = r
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(|v| v.to_lowercase())
                    .collect::<Vec<_>>();
                items.sort();
                items
            };
            let equal = [
                ("to", "toRecipients"),
                ("cc", "ccRecipients"),
                ("bcc", "bccRecipients"),
            ]
            .iter()
            .all(|(a, b)| clean(&mail[a]) == clean(&full[b]));
            if equal
                && full["subject"] == mail["subject"]
                && field(&full, "plaintextBody")
                    .ok()
                    .map(|v| v.replace("\r\n", "\n").trim_end().to_owned())
                    == mail["body"]
                        .as_str()
                        .map(|v| v.replace("\r\n", "\n").trim_end().to_owned())
            {
                matches.push(full)
            }
        }
        if matches.len() == 1 {
            return self.save_receipt(key, &matches[0], true);
        }
        Err("Todavía no se pudo identificar el correo en Gmail. El nuevo intento queda bloqueado para evitar un envío duplicado. Revisá Gmail y volvé a solicitar la comprobación.".into())
    }
}
