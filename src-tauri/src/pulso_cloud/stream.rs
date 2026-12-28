use super::*;
use futures_util::StreamExt;
use serde_json::json;

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResponseRequest {
    pub model: String,
    pub instructions: String,
    pub input: Vec<Value>,
    pub tools: Vec<Value>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionCall {
    pub id: String,
    pub call_id: String,
    pub name: String,
    pub namespace: Option<String>,
    pub arguments: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum StreamEvent {
    TextDelta { delta: String },
    ToolCall { call: FunctionCall },
    Completed,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseResult {
    pub output: Vec<Value>,
    pub tool_calls: Vec<FunctionCall>,
    pub text: String,
    pub usage: Option<Value>,
}
impl ResponseRequest {
    pub(super) fn body(&self) -> Result<Value> {
        if self.model.trim().is_empty() || self.input.is_empty() {
            return Err(CloudError::new(
                "invalid_request",
                "Elegí un modelo y escribí una consulta.",
            ));
        }
        if self.input.iter().any(|item| item["role"] == "system") {
            return Err(CloudError::new(
                "invalid_request",
                "Usá instrucciones de desarrollador para la solicitud.",
            ));
        }
        let mut namespaced = Vec::new();
        let mut functions = Vec::new();
        for tool in &self.tools {
            match tool["type"].as_str() {
                Some("function") => functions.push(tool.clone()),
                Some("namespace")
                    if tool["tools"].as_array().is_some_and(|items| {
                        !items.is_empty() && items.iter().all(|tool| tool["type"] == "function")
                    }) =>
                {
                    namespaced.push(tool.clone())
                }
                _ => return Err(CloudError::new(
                    "unsupported_tool",
                    "Esta integración admite funciones locales dentro de un espacio de nombres.",
                )),
            }
        }
        if !functions.is_empty() {
            namespaced.push(json!({"type":"namespace","name":"pulso","description":"Funciones locales de Pulso, sujetas a autorización de la app.","tools":functions}));
        }
        let mut body = json!({"model":self.model,"instructions":self.instructions,"input":self.input,
            "tools":namespaced,"store":false,"stream":true,"include":["reasoning.encrypted_content"]});
        if namespaced.is_empty() {
            body.as_object_mut().unwrap().remove("tools");
        }
        Ok(body)
    }
}

impl CloudClient {
    pub async fn respond(
        &self,
        request: ResponseRequest,
        cancel: Arc<AtomicBool>,
        mut on_event: impl FnMut(StreamEvent),
    ) -> Result<ResponseResult> {
        let generation = self.epoch.load(Ordering::SeqCst);
        let body = request.body()?;
        let bearer = self.bearer(&cancel, generation).await?;
        let response = self
            .controlled(
                &cancel,
                generation,
                self.http
                    .post(format!("{}/responses", self.endpoints.api))
                    .bearer_auth(&bearer.0)
                    .header("Accept", "text/event-stream")
                    .json(&body)
                    .send(),
            )
            .await?
            .map_err(CloudError::network)?;
        let status = response.status().as_u16();
        let media_type = response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .map(|v| {
                v.split(';')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_ascii_lowercase()
            })
            .filter(|v| {
                v.len() <= 96
                    && v.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"/.-_+".contains(&b))
            })
            .unwrap_or_else(|| "ausente".into());
        let request_id = response
            .headers()
            .get("x-request-id")
            .and_then(|v| v.to_str().ok())
            .and_then(diagnostic_atom);
        let diagnose = |error, kind: &str, value: Option<&Value>| {
            transport_error(error, status, &media_type, request_id.clone(), kind, value)
        };
        if !(200..300).contains(&status) {
            let (_, _, bytes) = self
                .controlled(&cancel, generation, read_bytes(response, MAX_BODY))
                .await?
                .map_err(|error| diagnose(error, "desconocido", None))?;
            let value = serde_json::from_slice::<Value>(&bytes).ok();
            return Err(diagnose(
                remote_error(
                    status,
                    request_id.clone(),
                    value.as_ref().unwrap_or(&Value::Null),
                ),
                if value.is_some() { "json" } else { "otro" },
                value.as_ref(),
            ));
        }
        let mut chunks = response.bytes_stream();
        let mut decoder = ResponseDecoder::default();
        loop {
            let item = self
                .controlled(
                    &cancel,
                    generation,
                    tokio::time::timeout(Duration::from_secs(120), chunks.next()),
                )
                .await?
                .map_err(|_| {
                    CloudError::new(
                        "stream_timeout",
                        "La respuesta dejó de avanzar. Podés volver a intentar.",
                    )
                })?;
            let Some(item) = item else { break };
            let events = decoder
                .push(&item.map_err(CloudError::network)?)
                .map_err(|error| diagnose(error, decoder.kind(), None))?;
            for event in events {
                match consume_event(event.clone(), &mut on_event) {
                    Ok(Some(result)) => {
                        for call in &result.tool_calls {
                            on_event(StreamEvent::ToolCall { call: call.clone() });
                        }
                        on_event(StreamEvent::Completed);
                        return Ok(result);
                    }
                    Ok(None) => {}
                    Err(error) => return Err(diagnose(error, decoder.kind(), Some(&event))),
                }
            }
        }
        if let Some(value) = decoder
            .finish()
            .map_err(|e| diagnose(e, decoder.kind(), None))?
        {
            let result = consume_json_response(value.clone(), &mut on_event)
                .map_err(|error| diagnose(error, "json", Some(&value)))?;
            for call in &result.tool_calls {
                on_event(StreamEvent::ToolCall { call: call.clone() });
            }
            on_event(StreamEvent::Completed);
            return Ok(result);
        }
        Err(diagnose(CloudError::new("stream_interrupted",
            "La conexión terminó antes de completar la respuesta. El texto recibido quedó incompleto."), decoder.kind(), None))
    }
}

// Some Responses gateways return event data with a generic or missing media type.
// Identify the wire framing, then require the same terminal response contract.
#[derive(Default)]
pub(super) struct ResponseDecoder {
    framing: Option<bool>, // true: SSE; false: JSON document
    buffered: Vec<u8>,
    sse: SseDecoder,
}
impl ResponseDecoder {
    fn kind(&self) -> &'static str {
        match self.framing {
            Some(true) => "sse",
            Some(false) => "json",
            None => "desconocido",
        }
    }
    pub(super) fn push(&mut self, bytes: &[u8]) -> Result<Vec<Value>> {
        if self.framing == Some(true) {
            return self.sse.push(bytes);
        }
        self.buffered.extend_from_slice(bytes);
        if self.buffered.len() > 8 * 1024 * 1024 {
            return Err(CloudError::new(
                "response_too_large",
                "La respuesta de OpenAI excede el tamaño admitido.",
            ));
        }
        if self.framing == Some(false) {
            return Ok(Vec::new());
        }
        let mut prefix = self.buffered.as_slice();
        if prefix.len() < 3 && b"\xef\xbb\xbf".starts_with(prefix) {
            return Ok(Vec::new());
        }
        if let Some(rest) = prefix.strip_prefix(b"\xef\xbb\xbf") {
            prefix = rest;
        }
        let offset = prefix
            .iter()
            .position(|b| !b.is_ascii_whitespace())
            .unwrap_or(prefix.len());
        prefix = &prefix[offset..];
        if prefix.is_empty() {
            return Ok(Vec::new());
        }
        if matches!(prefix[0], b'{' | b'[') {
            self.buffered = prefix.to_vec();
            self.framing = Some(false);
            return Ok(Vec::new());
        }
        let markers: &[&[u8]] = &[b"data:", b"event:", b":", b"id:", b"retry:"];
        if markers.iter().any(|marker| prefix.starts_with(marker)) {
            let initial = prefix.to_vec();
            self.buffered.clear();
            self.framing = Some(true);
            return self.sse.push(&initial);
        }
        if markers.iter().any(|marker| marker.starts_with(prefix)) {
            return Ok(Vec::new());
        }
        Err(CloudError::new(
            "invalid_stream",
            "OpenAI devolvió un formato de respuesta inesperado.",
        ))
    }
    pub(super) fn finish(&self) -> Result<Option<Value>> {
        if self.framing != Some(false) {
            return Ok(None);
        }
        serde_json::from_slice(&self.buffered)
            .map(Some)
            .map_err(|_| {
                CloudError::new(
                    "stream_json",
                    "La respuesta contiene un documento JSON incompleto.",
                )
            })
    }
}

fn consume_json_response(
    value: Value,
    emit: &mut impl FnMut(StreamEvent),
) -> Result<ResponseResult> {
    if value.get("error").is_some_and(|v| !v.is_null()) || value.get("detail").is_some() {
        return Err(remote_error(200, None, &value));
    }
    if value["type"]
        .as_str()
        .is_some_and(|v| v.starts_with("response.") || v == "error")
    {
        return consume_event(value, emit)?.ok_or_else(|| {
            CloudError::new("stream_incomplete", "La respuesta no llegó a completarse.")
        });
    }
    // A complete non-stream Responses object is accepted only with its explicit
    // object, ID, status and output. Never manufacture completion from fragments.
    if value["object"] == "response"
        && value["status"] == "completed"
        && value["id"].as_str().is_some_and(|id| {
            id.starts_with("resp_") && id.len() > 5 && diagnostic_atom(id).is_some()
        })
        && value["output"].is_array()
    {
        return consume_event(json!({"type":"response.completed","response":value}), emit)?
            .ok_or_else(|| {
                CloudError::new("stream_incomplete", "La respuesta no llegó a completarse.")
            });
    }
    Err(CloudError::new(
        "stream_incomplete",
        "OpenAI no devolvió una respuesta terminada válida.",
    ))
}

fn transport_error(
    mut error: CloudError,
    status: u16,
    media_type: &str,
    request_id: Option<String>,
    kind: &str,
    value: Option<&Value>,
) -> CloudError {
    error.http_status.get_or_insert(status);
    if error.request_id.is_none() {
        error.request_id = request_id;
    }
    let mut detail = error
        .detail
        .take()
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}));
    detail["transport"] = json!({"httpStatus":status,"mediaType":media_type,"bodyKind":kind,"keys":diagnostic_keys(value.unwrap_or(&Value::Null))});
    error.detail = Some(detail);
    error
}

#[derive(Default)]
pub(super) struct SseDecoder {
    pending: Vec<u8>,
    data: String,
}
impl SseDecoder {
    pub(super) fn push(&mut self, bytes: &[u8]) -> Result<Vec<Value>> {
        self.pending.extend_from_slice(bytes);
        if self.pending.len() + self.data.len() > 8 * 1024 * 1024 {
            return Err(CloudError::new(
                "stream_size",
                "Un evento de la respuesta supera el tamaño admitido.",
            ));
        }
        let mut events = Vec::new();
        while let Some(end) = self.pending.iter().position(|byte| *byte == b'\n') {
            let bytes: Vec<_> = self.pending.drain(..=end).collect();
            let line = std::str::from_utf8(&bytes[..end])
                .map_err(|_| {
                    CloudError::new("stream_encoding", "La respuesta contiene texto inválido.")
                })?
                .trim_end_matches('\r');
            if line.is_empty() {
                if !self.data.is_empty() {
                    let data = self.data.trim_end_matches('\n');
                    if data != "[DONE]" {
                        events.push(serde_json::from_str(data).map_err(|_| {
                            CloudError::new(
                                "stream_json",
                                "La respuesta contiene un evento incompleto.",
                            )
                        })?);
                    }
                    self.data.clear();
                }
            } else if let Some(data) = line.strip_prefix("data:") {
                self.data.push_str(data.strip_prefix(' ').unwrap_or(data));
                self.data.push('\n');
            }
        }
        Ok(events)
    }
}

pub(super) fn consume_event(
    event: Value,
    emit: &mut impl FnMut(StreamEvent),
) -> Result<Option<ResponseResult>> {
    if event.get("error").is_some_and(|v| !v.is_null()) || event.get("detail").is_some() {
        return Err(remote_error(200, None, &event));
    }
    match event["type"].as_str() {
        Some("response.output_text.delta") => {
            if let Some(delta) = event["delta"].as_str() {
                emit(StreamEvent::TextDelta {
                    delta: delta.into(),
                });
            }
        }
        Some("response.completed") => {
            let response = &event["response"];
            if response.get("error").is_some_and(|v| !v.is_null()) {
                return Err(remote_error(200, None, response));
            }
            if response["status"] != "completed" {
                return Err(CloudError::new(
                    "stream_incomplete",
                    "La respuesta no llegó a completarse.",
                ));
            }
            let output = response["output"]
                .as_array()
                .ok_or_else(|| {
                    CloudError::new(
                        "stream_incomplete",
                        "La respuesta terminada no incluye su contenido.",
                    )
                })?
                .clone();
            let mut tool_calls = Vec::new();
            let mut text = String::new();
            let mut ids = std::collections::HashSet::new();
            for item in &output {
                if item["type"] == "function_call" {
                    let required = |name: &str| {
                        item[name]
                            .as_str()
                            .filter(|s| !s.is_empty())
                            .map(str::to_owned)
                            .ok_or_else(|| {
                                CloudError::new(
                                    "tool_call_invalid",
                                    "La respuesta contiene una llamada incompleta.",
                                )
                            })
                    };
                    let call_id = required("call_id")?;
                    if !ids.insert(call_id.clone()) {
                        return Err(CloudError::new(
                            "tool_call_invalid",
                            "La respuesta repitió una llamada.",
                        ));
                    }
                    let arguments = required("arguments")?;
                    let _: Value = serde_json::from_str(&arguments).map_err(|_| {
                        CloudError::new(
                            "tool_call_invalid",
                            "Los argumentos de la función están incompletos.",
                        )
                    })?;
                    tool_calls.push(FunctionCall {
                        id: item["id"].as_str().unwrap_or(&call_id).into(),
                        call_id,
                        name: required("name")?,
                        namespace: item["namespace"].as_str().map(str::to_owned),
                        arguments,
                    });
                } else if item["type"] == "message" {
                    if let Some(parts) = item["content"].as_array() {
                        for part in parts {
                            if let Some(value) =
                                part["text"].as_str().or_else(|| part["refusal"].as_str())
                            {
                                text.push_str(value);
                            }
                        }
                    }
                }
            }
            return Ok(Some(ResponseResult {
                output,
                tool_calls,
                text,
                usage: response.get("usage").cloned().filter(|v| !v.is_null()),
            }));
        }
        Some("response.failed") => {
            let status = match event["response"]["error"]["code"].as_str() {
                Some("subscription_sharing_usage_limit_exceeded") => 429,
                Some("subscription_sharing_usage_unavailable") => 503,
                _ => 502,
            };
            return Err(remote_error(status, None, &event["response"]));
        }
        Some("response.incomplete") => {
            return Err(CloudError::new(
                "stream_incomplete",
                "OpenAI devolvió una respuesta incompleta.",
            ))
        }
        Some("error") => return Err(remote_error(502, None, &json!({"error":event}))),
        _ => {}
    }
    Ok(None)
}
