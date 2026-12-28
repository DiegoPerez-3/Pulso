//! The mock identity provider signs tokens with a fresh key for each test.
use super::*;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rsa::{pkcs1::EncodeRsaPrivateKey, rand_core::OsRng, traits::PublicKeyParts, RsaPrivateKey};
use serde_json::json;
use std::{collections::HashMap, path::PathBuf};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

struct Folder(PathBuf);
impl Folder {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("weekora-siwc-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&path).unwrap();
        Self(path)
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
#[derive(Clone)]
struct Request {
    path: String,
    body: String,
}
#[derive(Clone)]
struct Reply {
    status: u16,
    body: String,
    content_type: &'static str,
    delay: Duration,
}
impl Reply {
    fn json(value: Value) -> Self {
        Self {
            status: 200,
            body: value.to_string(),
            content_type: "application/json",
            delay: Duration::ZERO,
        }
    }
}
struct Server {
    base: String,
    requests: Arc<Mutex<Vec<Request>>>,
    task: tokio::task::JoinHandle<()>,
}
impl Drop for Server {
    fn drop(&mut self) {
        self.task.abort();
    }
}
impl Server {
    async fn new(handler: impl Fn(Request, &str) -> Reply + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let captured = Arc::clone(&requests);
        let origin = base.clone();
        let handler = Arc::new(handler);
        let task = tokio::spawn(async move {
            loop {
                let Ok((mut stream, _)) = listener.accept().await else {
                    break;
                };
                let handler = Arc::clone(&handler);
                let origin = origin.clone();
                let captured = Arc::clone(&captured);
                tokio::spawn(async move {
                    let mut bytes = Vec::new();
                    let mut chunk = [0u8; 4096];
                    let header = loop {
                        let count = stream.read(&mut chunk).await.unwrap();
                        if count == 0 {
                            return;
                        }
                        bytes.extend_from_slice(&chunk[..count]);
                        if let Some(at) = bytes.windows(4).position(|s| s == b"\r\n\r\n") {
                            break at + 4;
                        }
                    };
                    let headers = String::from_utf8_lossy(&bytes[..header]).into_owned();
                    let length = headers
                        .lines()
                        .find_map(|line| {
                            line.to_lowercase()
                                .strip_prefix("content-length:")
                                .and_then(|s| s.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    while bytes.len() < header + length {
                        let count = stream.read(&mut chunk).await.unwrap();
                        if count == 0 {
                            return;
                        }
                        bytes.extend_from_slice(&chunk[..count]);
                    }
                    let request = Request {
                        path: headers.split_whitespace().nth(1).unwrap().into(),
                        body: String::from_utf8_lossy(&bytes[header..]).into_owned(),
                    };
                    captured.lock().unwrap().push(request.clone());
                    let reply = handler(request, &origin);
                    tokio::time::sleep(reply.delay).await;
                    let media = if reply.content_type.is_empty() {
                        String::new()
                    } else {
                        format!("Content-Type: {}\r\n", reply.content_type)
                    };
                    let text=format!("HTTP/1.1 {} OK\r\n{media}X-Request-Id: req_fixture_123\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        reply.status,reply.body.len(),reply.body);
                    let _ = stream.write_all(text.as_bytes()).await;
                });
            }
        });
        Self {
            base,
            requests,
            task,
        }
    }
    fn client(&self, folder: &Folder) -> CloudClient {
        let mut client = CloudClient::new(folder.0.clone()).unwrap();
        client.endpoints = Endpoints {
            issuer: self.base.clone(),
            discovery: format!("{}/discovery", self.base),
            api: format!("{}/v1", self.base),
        };
        client
    }
}
fn discovery(base: &str) -> Value {
    json!({"issuer":base,"authorization_endpoint":format!("{base}/authorize"),
    "token_endpoint":format!("{base}/token"),"jwks_uri":format!("{base}/jwks"),"revocation_endpoint":format!("{base}/revoke")})
}
fn token(
    key: &jsonwebtoken::EncodingKey,
    issuer: &str,
    nonce: &str,
    subject: &str,
    audience: &str,
) -> String {
    let mut header = jsonwebtoken::Header::new(jsonwebtoken::Algorithm::RS256);
    header.kid = Some("weekora-test-only".into());
    jsonwebtoken::encode(
        &header,
        &json!({"iss":issuer,"aud":audience,"sub":subject,"exp":now()+600,
        "nonce":nonce,"email":"fixture@example.test","name":"Ficticio"}),
        key,
    )
    .unwrap()
}
fn seed(client: &CloudClient, expiry: u64) {
    let state = vault::Vault {
        host_id: format!("urn:uuid:{}", uuid::Uuid::new_v4()),
        active_account_id: Some("oaiapp_test".into()),
        accounts: vec![vault::Account {
            id: "oaiapp_test".into(),
            issuer: client.endpoints.issuer.clone(),
            subject: "test-subject".into(),
            email: Some("fixture@example.test".into()),
            name: Some("Ficticio".into()),
            tokens: Some(vault::Tokens {
                access_token: "artificial-access".into(),
                refresh_token: Some("artificial-refresh".into()),
                id_token: None,
                expires_at: expiry,
                earliest_refresh_at: None,
                scopes: vec![PLAN_SCOPE.into()],
            }),
        }],
    };
    let _lock = vault::try_lock(&client.directory).unwrap();
    vault::save(&client.directory, &state).unwrap();
}

#[tokio::test]
async fn oauth_registration_validates_identity_reuses_host_and_rejects_changed_identity() {
    let key = RsaPrivateKey::new(&mut OsRng, 2048).unwrap();
    let signing_key =
        jsonwebtoken::EncodingKey::from_rsa_der(key.to_pkcs1_der().unwrap().as_bytes());
    let jwks = json!({"keys": [{
        "kty": "RSA", "alg": "RS256", "use": "sig", "kid": "weekora-test-only",
        "n": URL_SAFE_NO_PAD.encode(key.n().to_bytes_be()),
        "e": URL_SAFE_NO_PAD.encode(key.e().to_bytes_be())
    }]});
    let nonce = Arc::new(Mutex::new(String::new()));
    let subject = Arc::new(Mutex::new("first-subject".to_owned()));
    let handler_nonce = nonce.clone();
    let handler_subject = subject.clone();
    let invalid_identity = Arc::new(AtomicU64::new(0));
    let invalid_identity_handler = invalid_identity.clone();
    let server = Server::new(move |request, base| match request.path.as_str() {
        "/discovery" => Reply::json(discovery(base)),
        "/jwks" => Reply::json(jwks.clone()),
        "/token" => {
            let invalid = invalid_identity_handler.load(Ordering::SeqCst);
            let nonce = handler_nonce.lock().unwrap().clone();
            let mut id_token = token(
                &signing_key,
                base,
                if invalid == 1 { "wrong-nonce" } else { &nonce },
                &handler_subject.lock().unwrap(),
                if invalid == 2 {
                    "wrong-audience"
                } else {
                    "oaiapp_created"
                },
            );
            if invalid == 3 {
                let at = id_token.rfind('.').unwrap() + 8;
                let replacement = if &id_token[at..at + 1] == "A" {
                    "B"
                } else {
                    "A"
                };
                id_token.replace_range(at..at + 1, replacement);
            }
            Reply::json(json!({
                "token_type": "Bearer",
                "access_token": "artificial-access",
                "refresh_token": "artificial-refresh",
                "expires_in": 3600,
                "scope": SCOPES,
                "id_token": id_token,
            }))
        }
        _ => panic!("Unexpected request {}", request.path),
    })
    .await;
    let folder = Folder::new();
    let client = server.client(&folder);
    let authorize = Arc::new(Mutex::new(Vec::new()));
    let authorize_capture = authorize.clone();
    let browser = move |url: &str| {
        let url = reqwest::Url::parse(url).unwrap();
        let params: HashMap<String, String> = url
            .query_pairs()
            .map(|(k, v)| (k.into(), v.into()))
            .collect();
        *nonce.lock().unwrap() = params["nonce"].clone();
        let mut callback = reqwest::Url::parse(&params["redirect_uri"]).unwrap();
        callback
            .query_pairs_mut()
            .append_pair("code", "test-code")
            .append_pair("state", &params["state"])
            .append_pair("client_id", "oaiapp_created");
        authorize_capture.lock().unwrap().push(params);
        tokio::spawn(async move {
            reqwest::get(callback).await.unwrap();
        });
        Ok(())
    };
    let cancel = Arc::new(AtomicBool::new(false));
    let first = client
        .sign_in_using(None, false, cancel.clone(), browser.clone())
        .await
        .unwrap();
    assert_eq!(first.active_account_id.as_deref(), Some("oaiapp_created"));
    assert!(first.accounts[0].signed_in && first.accounts[0].plan_enabled);
    let file = std::fs::read(folder.0.join("siwc.dpapi")).unwrap();
    assert!(!file.windows(18).any(|s| s == b"artificial-refresh"));
    let second = client
        .sign_in_using(
            Some("oaiapp_created"),
            false,
            cancel.clone(),
            browser.clone(),
        )
        .await
        .unwrap();
    assert_eq!(second.accounts.len(), 1);
    {
        let params = authorize.lock().unwrap();
        assert_eq!(params[0]["client_id"], "dynamic_agent_client");
        let expected_name = if cfg!(feature = "pulso-demo") {
            "Pulso Pruebas"
        } else {
            "Pulso"
        };
        assert_eq!(params[0]["agent_name_hint"], expected_name);
        assert_eq!(params[1]["client_id"], "oaiapp_created");
        assert!(!params[1].contains_key("agent_name_hint"));
        assert_eq!(
            params[0]["ext_agent_host_id"],
            params[1]["ext_agent_host_id"]
        );
        assert_ne!(params[0]["state"], params[1]["state"]);
        assert_ne!(params[0]["nonce"], params[1]["nonce"]);
        assert!(params[1].contains_key("id_token_hint"));
        let requests = server.requests.lock().unwrap();
        let token_requests: Vec<_> = requests.iter().filter(|r| r.path == "/token").collect();
        let form: HashMap<String, String> =
            reqwest::Url::parse(&format!("http://local/?{}", token_requests[0].body))
                .unwrap()
                .query_pairs()
                .map(|(k, v)| (k.into(), v.into()))
                .collect();
        use base64::Engine;
        use sha2::{Digest, Sha256};
        assert_eq!(
            params[0]["code_challenge"],
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .encode(Sha256::digest(form["code_verifier"].as_bytes()))
        );
        assert_eq!(form["client_id"], "oaiapp_created");
        assert_eq!(form["redirect_uri"], params[0]["redirect_uri"]);
    }
    for invalid in 1..=3 {
        invalid_identity.store(invalid, Ordering::SeqCst);
        let error = client
            .sign_in_using(
                Some("oaiapp_created"),
                false,
                cancel.clone(),
                browser.clone(),
            )
            .await
            .err()
            .unwrap();
        assert_eq!(error.code, "id_token_invalid");
    }
    invalid_identity.store(0, Ordering::SeqCst);
    *subject.lock().unwrap() = "different-subject".into();
    let error = client
        .sign_in_using(Some("oaiapp_created"), false, cancel, browser)
        .await
        .err()
        .unwrap();
    assert_eq!(error.code, "account_mismatch");
    assert_eq!(
        client.status().unwrap().active_account_id.as_deref(),
        Some("oaiapp_created")
    );
}

#[tokio::test]
async fn rotating_refresh_is_serialized_and_sign_out_removes_only_local_tokens() {
    let server=Server::new(|request,base|match request.path.as_str(){
        "/discovery"=>Reply::json(discovery(base)),
        "/token"=>Reply::json(json!({"token_type":"Bearer","access_token":"renewed-test-access","refresh_token":"rotated-test-refresh","expires_in":3600})),
        "/v1/models"=>Reply::json(json!({"models":[{"slug":"first-model","display_name":"Primero","visibility":"list"},
            {"slug":"hidden","display_name":"Oculto","visibility":"hide"}]})),
        "/revoke"=>Reply{status:200,body:String::new(),content_type:"text/plain",delay:Duration::ZERO},
        _=>panic!("Unexpected request {}",request.path),
    }).await;
    let folder = Folder::new();
    let first = server.client(&folder);
    let second = server.client(&folder);
    seed(&first, now() - 1);
    let (one, two) = tokio::join!(first.models(), second.models());
    assert_eq!(one.unwrap()[0].id, "first-model");
    assert_eq!(two.unwrap().len(), 1);
    assert_eq!(
        server
            .requests
            .lock()
            .unwrap()
            .iter()
            .filter(|r| r.path == "/token")
            .count(),
        1
    );
    let result = first.sign_out("oaiapp_test").await.unwrap();
    assert!(result.remote_revocation_confirmed);
    assert!(result.status.active_account_id.is_none());
    assert!(!result.status.accounts[0].signed_in);
    let vault = vault::load(&folder.0).unwrap();
    assert!(vault.accounts[0].tokens.is_none());
    assert!(vault.host_id.starts_with("urn:uuid:"));
    let request = server
        .requests
        .lock()
        .unwrap()
        .iter()
        .find(|r| r.path == "/revoke")
        .unwrap()
        .clone();
    assert!(request.body.contains("rotated-test-refresh"));
}

#[tokio::test]
async fn transient_refresh_preserves_credentials_and_terminal_refresh_requires_reauthorization() {
    let status = Arc::new(AtomicU64::new(503));
    let handler_status = status.clone();
    let server = Server::new(move |request, base| {
        if request.path == "/discovery" {
            Reply::json(discovery(base))
        } else {
            Reply {
                status: handler_status.load(Ordering::SeqCst) as u16,
                body: if handler_status.load(Ordering::SeqCst) == 503 {
                    json!({"detail":"temporary"})
                } else {
                    json!({"error":"invalid_grant"})
                }
                .to_string(),
                content_type: "application/json",
                delay: Duration::ZERO,
            }
        }
    })
    .await;
    let folder = Folder::new();
    let client = server.client(&folder);
    seed(&client, now() - 1);
    assert_eq!(client.models().await.err().unwrap().http_status, Some(503));
    assert!(client.status().unwrap().accounts[0].signed_in);
    status.store(400, Ordering::SeqCst);
    assert_eq!(client.models().await.err().unwrap().code, "invalid_grant");
    assert!(!client.status().unwrap().accounts[0].signed_in);
}

#[tokio::test]
async fn responses_stream_is_stateless_cancellable_and_only_completes_tools_after_terminal_event() {
    let completed = json!({"type":"response.completed","response":{"status":"completed","output":[
        {"type":"message","content":[{"type":"output_text","text":"Sí"}]},
        {"type":"function_call","id":"fc1","call_id":"call1","namespace":"pulso","name":"read_project","arguments":"{\"id\":\"p\"}"}],"usage":{"total_tokens":9}}});
    let stream = format!(
        "data: {}\r\n\r\ndata: {}\r\n\r\n",
        json!({"type":"response.output_text.delta","delta":"Sí"}),
        completed
    );
    let mode = Arc::new(AtomicU64::new(0));
    let server_mode = mode.clone();
    let server = Server::new(move |request, _| {
        assert_eq!(request.path, "/v1/responses");
        Reply {
            status: 200,
            body: if server_mode.load(Ordering::SeqCst)==1 {format!("data: {}\n\ndata: {}\n\n",
                json!({"type":"response.output_text.delta","delta":"Parcial"}),
                json!({"type":"response.output_item.done","item":{"type":"function_call","call_id":"pending","name":"read_project","arguments":"{}"}}))}
                else {stream.clone()},
            content_type: "text/event-stream",
            delay: if server_mode.load(Ordering::SeqCst)==2 {Duration::from_secs(10)}else{Duration::ZERO},
        }
    })
    .await;
    let folder = Folder::new();
    let client = server.client(&folder);
    seed(&client, now() + 300);
    let request = ResponseRequest {
        model: "test-model".into(),
        instructions: "Ayudá".into(),
        input: vec![json!({"role":"user","content":"Hola"})],
        tools: vec![
            json!({"type":"function","name":"read_project","parameters":{"type":"object","properties":{"id":{"type":"string"}},"required":["id"],"additionalProperties":false},"strict":true}),
        ],
    };
    let mut events = Vec::new();
    let result = client
        .respond(request.clone(), Arc::new(AtomicBool::new(false)), |e| {
            events.push(e)
        })
        .await
        .unwrap();
    assert_eq!(result.text, "Sí");
    assert_eq!(result.tool_calls[0].call_id, "call1");
    assert!(matches!(&events[0],StreamEvent::TextDelta{delta} if delta=="Sí"));
    assert!(matches!(events.last(), Some(StreamEvent::Completed)));
    let body: Value = serde_json::from_str(&server.requests.lock().unwrap()[0].body).unwrap();
    assert_eq!(body["store"], false);
    assert_eq!(body["stream"], true);
    assert_eq!(body["tools"][0]["type"], "namespace");
    for key in [
        "previous_response_id",
        "max_output_tokens",
        "temperature",
        "background",
    ] {
        assert!(body.get(key).is_none());
    }
    mode.store(1, Ordering::SeqCst);
    let mut partial = Vec::new();
    let interrupted = client
        .respond(request.clone(), Arc::new(AtomicBool::new(false)), |event| {
            partial.push(event)
        })
        .await
        .err()
        .unwrap();
    assert_eq!(interrupted.code, "stream_interrupted");
    assert!(partial
        .iter()
        .all(|event| matches!(event, StreamEvent::TextDelta { .. })));
    mode.store(2, Ordering::SeqCst);
    let stop = Arc::new(AtomicBool::new(false));
    let trigger = stop.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(100)).await;
        trigger.store(true, Ordering::SeqCst);
    });
    let started = tokio::time::Instant::now();
    let interrupted = client
        .respond(request.clone(), stop, |_| {})
        .await
        .err()
        .unwrap();
    assert_eq!(interrupted.code, "cancelled");
    assert!(started.elapsed() < Duration::from_secs(2));
    let cancelled = client
        .respond(request, Arc::new(AtomicBool::new(true)), |_| {
            panic!("cancelled")
        })
        .await
        .err()
        .unwrap();
    assert_eq!(cancelled.code, "cancelled");
}

#[test]
fn sse_handles_split_utf8_crlf_multiline_and_failure_after_partial_text() {
    let data="event: response.output_text.delta\r\ndata: {\"type\":\"response.output_text.delta\",\r\ndata: \"delta\":\"Sí\"}\r\n\r\n";
    let mut decoder = stream::SseDecoder::default();
    let mut values = Vec::new();
    for byte in data.as_bytes() {
        values.extend(decoder.push(&[*byte]).unwrap());
    }
    assert_eq!(values.len(), 1);
    let mut emitted = Vec::new();
    assert!(
        stream::consume_event(values.remove(0), &mut |e| emitted.push(e))
            .unwrap()
            .is_none()
    );
    let failure = json!({"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}});
    let error = stream::consume_event(failure, &mut |e| emitted.push(e))
        .err()
        .unwrap();
    assert_eq!(error.http_status, Some(429));
    assert_eq!(emitted.len(), 1);
    let incomplete = json!({"type":"response.incomplete"});
    assert!(stream::consume_event(incomplete, &mut |_| {}).is_err());
}

#[tokio::test]
async fn responses_detect_wire_framing_and_accept_only_explicit_terminal_results() {
    let response = json!({"object":"response","id":"resp_fixture","status":"completed","error":null,
        "output":[{"type":"message","content":[{"type":"output_text","text":"Sí"}]},
        {"type":"function_call","call_id":"call_fixture","name":"read_project","arguments":"{}"}]});
    let completed = json!({"type":"response.completed","response":response});
    let reply = Arc::new(Mutex::new(Reply::json(Value::Null)));
    let server_reply = reply.clone();
    let server = Server::new(move |request, _| {
        assert_eq!(request.path, "/v1/responses");
        server_reply.lock().unwrap().clone()
    })
    .await;
    let folder = Folder::new();
    let client = server.client(&folder);
    seed(&client, now() + 300);
    let request = ResponseRequest {
        model: "test-model".into(),
        instructions: String::new(),
        input: vec![json!({"role":"user","content":"Ficticio"})],
        tools: vec![],
    };
    for media in [
        "application/octet-stream",
        "application/json",
        "",
        "Text/Event-Stream; charset=UTF-8",
    ] {
        *reply.lock().unwrap() = Reply {
            status: 200,
            body: format!("\u{feff}: keepalive\r\n\r\ndata: {completed}\r\n\r\n"),
            content_type: media,
            delay: Duration::ZERO,
        };
        let mut events = Vec::new();
        let result = client
            .respond(request.clone(), Arc::new(AtomicBool::new(false)), |e| {
                events.push(e)
            })
            .await
            .unwrap();
        assert_eq!(result.text, "Sí");
        assert_eq!(result.tool_calls.len(), 1);
        assert!(matches!(
            events.as_slice(),
            [StreamEvent::ToolCall { .. }, StreamEvent::Completed]
        ));
    }
    for document in [response.clone(), completed.clone()] {
        *reply.lock().unwrap() = Reply::json(document);
        let result = client
            .respond(request.clone(), Arc::new(AtomicBool::new(false)), |_| {})
            .await
            .unwrap();
        assert_eq!(result.text, "Sí");
        assert_eq!(result.tool_calls[0].call_id, "call_fixture");
    }
    for document in [
        json!({"status":"completed","output":response["output"]}),
        json!({"object":"response","id":"resp_fixture","status":"incomplete","output":response["output"]}),
        json!({"object":"response","id":"resp_fixture","status":"completed"}),
        json!({"object":"response","id":"wrong_id","status":"completed","output":response["output"]}),
        json!({"type":"response.output_item.done","item":response["output"][1]}),
        json!({"type":"response.completed","response":{"status":"incomplete","output":response["output"]}}),
    ] {
        *reply.lock().unwrap() = Reply::json(document);
        let mut events = Vec::new();
        let failure = client
            .respond(request.clone(), Arc::new(AtomicBool::new(false)), |e| {
                events.push(e)
            })
            .await
            .unwrap_err();
        assert_eq!(failure.code, "stream_incomplete");
        assert!(events
            .iter()
            .all(|e| !matches!(e, StreamEvent::ToolCall { .. } | StreamEvent::Completed)));
    }
    *reply.lock().unwrap() = Reply {
        status: 200,
        body: format!(
            "data: {}\n\n",
            json!({"type":"response.output_item.done","item":response["output"][1]})
        ),
        content_type: "application/octet-stream",
        delay: Duration::ZERO,
    };
    assert_eq!(
        client
            .respond(
                request.clone(),
                Arc::new(AtomicBool::new(false)),
                |_| panic!("No terminal event")
            )
            .await
            .unwrap_err()
            .code,
        "stream_interrupted"
    );
}

#[tokio::test]
async fn responses_json_errors_even_with_http_200_have_only_safe_diagnostics() {
    let reply = Arc::new(Mutex::new(Reply::json(Value::Null)));
    let server_reply = reply.clone();
    let server = Server::new(move |_, _| server_reply.lock().unwrap().clone()).await;
    let folder = Folder::new();
    let client = server.client(&folder);
    seed(&client, now() + 300);
    let request = ResponseRequest {
        model: "test-model".into(),
        instructions: String::new(),
        input: vec![json!({"role":"user","content":"Ficticio"})],
        tools: vec![],
    };
    let error = json!({"error":{"code":"subscription_sharing_unsupported_capability","param":"tools[0].type","type":"invalid_request_error","message":"private-request-text"},"private-key-name":"private-token"});
    for document in [
        error.clone(),
        json!({"detail":"private-request-text"}),
        json!({"object":"response","id":"resp_fixture","status":"completed","output":[],"error":error["error"]}),
    ] {
        *reply.lock().unwrap() = Reply::json(document);
        let failure = client
            .respond(request.clone(), Arc::new(AtomicBool::new(false)), |_| {
                panic!("Error must not complete")
            })
            .await
            .unwrap_err();
        assert_eq!(failure.http_status, Some(200));
        let displayed = failure.to_string();
        let serialized = serde_json::to_string(&failure).unwrap();
        for secret in [
            "private-request-text",
            "private-key-name",
            "private-token",
            "artificial-access",
        ] {
            assert!(!displayed.contains(secret));
            assert!(!serialized.contains(secret));
        }
        assert!(displayed.contains("HTTP 200"));
        assert!(displayed.contains("application/json"));
        assert!(displayed.contains("req_fixture_123"));
        if failure.code == "subscription_sharing_unsupported_capability" {
            assert!(displayed.contains("tools[0].type"));
        }
    }
    *reply.lock().unwrap() = Reply {
        status: 200,
        body: "<html>private-body</html>".into(),
        content_type: "text/html",
        delay: Duration::ZERO,
    };
    let failure = client
        .respond(request, Arc::new(AtomicBool::new(false)), |_| {
            panic!("HTML must not complete")
        })
        .await
        .unwrap_err();
    assert_eq!(failure.code, "invalid_stream");
    assert!(failure.to_string().contains("text/html"));
    assert!(!failure.to_string().contains("private-body"));
}

#[test]
fn response_sniffing_handles_split_bom_and_framing_without_losing_utf8() {
    let bytes = "\u{feff}event: response.output_text.delta\r\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"Sí\"}\r\n\r\n".as_bytes();
    let mut decoder = stream::ResponseDecoder::default();
    let mut events = Vec::new();
    for byte in bytes {
        events.extend(decoder.push(&[*byte]).unwrap());
    }
    assert_eq!(events.len(), 1);
    assert_eq!(events[0]["delta"], "Sí");
    assert!(decoder.finish().unwrap().is_none());
    let mut json = stream::ResponseDecoder::default();
    json.push(b"{\"object\":").unwrap();
    assert!(json.finish().is_err());
}
