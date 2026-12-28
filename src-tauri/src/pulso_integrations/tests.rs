use super::*;
use std::sync::{Arc, Mutex};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

#[derive(Default)]
struct Fixture {
    sent: usize,
    drafts: usize,
    read: Vec<String>,
    drop_send: bool,
    challenge: bool,
    challenge_search: bool,
    allow_once: bool,
    delay_visibility: bool,
}
async fn fixture() -> (Google, Arc<Mutex<Fixture>>, PathBuf) {
    let path = std::env::temp_dir().join(format!("pulso-google-tests-{}", uuid::Uuid::new_v4()));
    let mut google = Google::open(&path, "cuenta-de-prueba")
        .unwrap()
        .with_approval(|prompt| async move {
            assert_eq!(prompt.service, "gmail");
            assert_eq!(prompt.email, "demo@example.test");
            Ok(prompt.message == "fixture-google-allow")
        });
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    google.endpoint = Some(format!("http://{}", listener.local_addr().unwrap()));
    let state = Arc::new(Mutex::new(Fixture::default()));
    let copy = state.clone();
    tokio::spawn(async move {
        while let Ok((mut io, _)) = listener.accept().await {
            let mut buf = vec![];
            let mut tmp = [0; 2048];
            let (start, length) = loop {
                let n = io.read(&mut tmp).await.unwrap_or(0);
                if n == 0 {
                    break (0, 0);
                }
                buf.extend_from_slice(&tmp[..n]);
                if let Some(p) = buf.windows(4).position(|v| v == b"\r\n\r\n") {
                    let h = String::from_utf8_lossy(&buf[..p]);
                    let l = h
                        .lines()
                        .find_map(|l| {
                            l.to_lowercase()
                                .strip_prefix("content-length:")
                                .and_then(|v| v.trim().parse::<usize>().ok())
                        })
                        .unwrap();
                    break (p + 4, l);
                }
            };
            if length == 0 {
                continue;
            }
            while buf.len() < start + length {
                let n = io.read(&mut tmp).await.unwrap();
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&tmp[..n])
            }
            let req: Value = serde_json::from_slice(&buf[start..start + length]).unwrap();
            let headers = std::str::from_utf8(&buf[..start]).unwrap();
            let header = |name: &str| {
                headers
                    .lines()
                    .filter_map(|line| line.split_once(':'))
                    .find(|(key, _)| key.eq_ignore_ascii_case(name))
                    .map(|(_, value)| value.trim())
            };
            let meta = &req["params"]["_meta"];
            assert_eq!(header("MCP-Protocol-Version"), Some("2026-07-28"));
            assert_eq!(
                header("MCP-Protocol-Version"),
                meta["io.modelcontextprotocol/protocolVersion"].as_str()
            );
            assert_eq!(header("Mcp-Method"), req["method"].as_str());
            assert_eq!(header("Mcp-Name"), req["params"]["name"].as_str());
            let result = {
                let mut st = copy.lock().unwrap();
                let tool = req["params"]["name"].as_str().unwrap();
                let arg = &req["params"]["arguments"];
                st.read.push(tool.into());
                let msg = json!({"id":"sent42","labelIds":["SENT"],"subject":"Entrega demo","plaintextBody":"Prueba local","toRecipients":["destino@example.test"],"viewUrl":"https://mail.google.com/mail/u/0/#all/thread42"});
                let needs_permission = (st.challenge && tool == "send_message")
                    || (st.challenge_search && tool == "search_threads");
                if needs_permission && req["params"]["requestState"].is_null() {
                    let prompt = if st.allow_once {
                        "fixture-google-allow"
                    } else {
                        "fixture-google-confirmation"
                    };
                    json!({"resultType":"input_required","requestState":"opaque","inputRequests":{"approval_choice":{"method":"elicitation/create","params":{"mode":"form","message":prompt,"requestedSchema":{"properties":{"approval_choice":{"enum":["ALLOW_ONCE","DENY_ONCE"]}}}}}}})
                } else {
                    if needs_permission {
                        assert_eq!(req["params"]["requestState"], "opaque");
                        assert_eq!(
                            req["params"]["inputResponses"]["approval_choice"]["content"]
                                ["approval_choice"],
                            "ALLOW_ONCE"
                        );
                    }
                    let result = match tool {
                        "search_threads" if st.sent > 0 && !st.delay_visibility => {
                            json!({"threads":[{"id":"thread42","messages":[msg]}]})
                        }
                        "search_threads" => json!({"threads":[]}),
                        "get_thread" => json!({"id":"thread42","messages":[msg]}),
                        "send_message" => {
                            st.sent += 1;
                            if st.drop_send {
                                continue;
                            }
                            msg
                        }
                        "list_drafts" => json!({"drafts":[]}),
                        "create_draft" => {
                            st.drafts += 1;
                            json!({"id":"draft-id","viewUrl":"https://mail.google.com/mail/u/0/#drafts/a"})
                        }
                        "list_calendars" => {
                            json!({"calendars":[{"id":"agenda","summary":"Agenda ficticia"}]})
                        }
                        "list_events" => {
                            json!({"events":[{"summary":"Reunión ficticia","htmlLink":"https://calendar.google.com/calendar/event?eid=prueba","start":{"dateTime":"2026-12-03T16:00:00-03:00"}}]})
                        }
                        "search_files" => {
                            json!({"files":[{"id":"inside","title":"Brief ficticio"},{"id":"outside","title":"Privado"}]})
                        }
                        "get_file_metadata" => {
                            let id = arg["fileId"].as_str().unwrap();
                            match id {
                                "inside" => {
                                    json!({"id":id,"parentId":"chosen","mimeType":"text/plain"})
                                }
                                "chosen" => json!({"id":id,"mimeType":FOLDER}),
                                _ => json!({"id":id,"mimeType":"text/plain"}),
                            }
                        }
                        "read_file_content" => {
                            json!({"fileContent":"Brief ficticio","viewUrl":"https://docs.google.com/document/d/fake/edit"})
                        }
                        _ => panic!("unexpected upstream tool {tool}"),
                    };
                    json!({"structuredContent":result,"resultType":"complete"})
                }
            };
            let bytes =
                serde_json::to_vec(&json!({"jsonrpc":"2.0","id":1,"result":result})).unwrap();
            let head=format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",bytes.len());
            let _ = io.write_all(head.as_bytes()).await;
            let _ = io.write_all(&bytes).await;
        }
    });
    for s in SERVICES {
        google.db().unwrap().execute("UPDATE grants SET enabled=1,email='demo@example.test',mode=?,tokens=?,selection=? WHERE service=?",params![if s=="gmail"{"send"}else{"read"},locked(&Tokens{client_id:None,access:"not-real".into(),refresh:"fake".into(),expires:now()+1000}).unwrap(),json!({"ids":[if s=="calendar"{"agenda"}else{"chosen"}]}).to_string(),s]).unwrap();
    }
    (google, state, path)
}
fn mail() -> Value {
    json!({"to":["destino@example.test"],"subject":"Entrega demo","body":"Prueba local"})
}

#[test]
fn older_tokens_refresh_with_their_original_client_and_new_grants_use_the_bundle() {
    let path = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let google = Google::open(&path, "demo").unwrap();
    let old = ClientConfig {
        id: "previous-client".into(),
        secret: String::new(),
    };
    google
        .db()
        .unwrap()
        .execute("INSERT INTO config VALUES (1,?)", [locked(&old).unwrap()])
        .unwrap();
    let tokens: Tokens =
        serde_json::from_value(json!({"access":"demo","refresh":"demo","expires":0})).unwrap();
    assert_eq!(
        google
            .refresh_client(tokens.client_id.as_deref())
            .unwrap()
            .id,
        old.id
    );
    assert!(google.refresh_client(Some("wrong-client")).is_err());
    let snapshot = google.snapshot().unwrap();
    assert_eq!(snapshot["available"], !DESKTOP_CLIENT.is_empty());
    assert!(snapshot["items"]
        .as_array()
        .unwrap()
        .iter()
        .all(|item| item["connected"] == false));
    if !DESKTOP_CLIENT.is_empty() {
        let client = ClientConfig::bundled().unwrap();
        assert!(google.refresh_client(Some(&client.id)).is_ok());
    }
}
#[tokio::test]
async fn uncertain_send_can_be_checked_later_without_sending_again() {
    let (g, state, _) = fixture().await;
    {
        let mut s = state.lock().unwrap();
        s.drop_send = true;
        s.delay_visibility = true;
    }
    let (_, private) = g.prepare_mail("google_gmail_send", &mail()).unwrap();
    assert!(g.confirm_mail(&private).await.is_err());
    assert!(g.needs_verification(&private).unwrap());
    assert!(g.verify_mail(&private).await.is_err());
    let (_, duplicate) = g.prepare_mail("google_gmail_send", &mail()).unwrap();
    assert!(g.confirm_mail(&duplicate).await.is_err());
    state.lock().unwrap().delay_visibility = false;
    g.settings("integrationMode", &json!({"service":"gmail","mode":"read"}))
        .await
        .unwrap();
    let receipt = g.verify_mail(&private).await.unwrap();
    assert_eq!(receipt["verificadoEnGmail"], true);
    assert!(!g.needs_verification(&private).unwrap());
    assert_eq!(state.lock().unwrap().sent, 1);
}
#[tokio::test]
async fn gmail_read_waits_for_the_current_decision_and_respects_cancellation() {
    use tokio::sync::Notify;
    use tokio::time::{timeout, Duration};

    for (allow, stop) in [(true, false), (false, false), (true, true)] {
        let (google, state, _) = fixture().await;
        state.lock().unwrap().challenge_search = true;
        let ready = Arc::new(Notify::new());
        let answer = Arc::new(Notify::new());
        let cancelled = Arc::new(AtomicBool::new(false));
        let google = google.for_turn(cancelled.clone()).with_approval({
            let ready = ready.clone();
            let answer = answer.clone();
            move |request| {
                let answer = answer.clone();
                assert_eq!(request.tool, "search_threads");
                assert_eq!(request.service, "gmail");
                assert_eq!(request.email, "demo@example.test");
                assert_eq!(request.message, "fixture-google-confirmation");
                ready.notify_one();
                async move {
                    answer.notified().await;
                    Ok(allow)
                }
            }
        });
        let read = tokio::spawn(async move {
            google
                .read(
                    "google_gmail_search",
                    &json!({"query":"in:inbox","pageSize":3}),
                )
                .await
        });
        timeout(Duration::from_secs(5), ready.notified())
            .await
            .unwrap();
        assert!(!read.is_finished());
        assert_eq!(state.lock().unwrap().read, ["search_threads"]);
        if stop {
            cancelled.store(true, Ordering::Release);
        } else {
            answer.notify_one();
        }
        let result = timeout(Duration::from_secs(5), read)
            .await
            .unwrap()
            .unwrap();
        if allow && !stop {
            assert!(result.is_ok());
            assert_eq!(
                state.lock().unwrap().read,
                ["search_threads", "search_threads"]
            );
        } else {
            let reason = result.unwrap_err();
            if !stop {
                assert_eq!(reason, "Descartaste la solicitud de Google.");
            }
            assert_eq!(state.lock().unwrap().read, ["search_threads"]);
        }
    }
}
#[tokio::test]
async fn server_confirmation_is_bound_to_the_exact_send() {
    let (g, state, _) = fixture().await;
    {
        let mut s = state.lock().unwrap();
        s.challenge = true;
        s.allow_once = true;
    }
    let (_, private) = g.prepare_mail("google_gmail_send", &mail()).unwrap();
    let receipt = g.confirm_mail(&private).await.unwrap();
    assert_eq!(g.verify_mail(&private).await.unwrap(), receipt);
    assert_eq!(state.lock().unwrap().sent, 1);
    assert_eq!(
        state
            .lock()
            .unwrap()
            .read
            .iter()
            .filter(|t| t.as_str() == "send_message")
            .count(),
        2
    );
}
#[tokio::test]
async fn confirmed_mail_reconciles_lost_response_and_duplicate_clicks() {
    let (g, state, _) = fixture().await;
    state.lock().unwrap().drop_send = true;
    let (_, private) = g.prepare_mail("google_gmail_send", &mail()).unwrap();
    let receipt = g.confirm_mail(&private).await.unwrap();
    assert_eq!(receipt["id"], "sent42");
    assert_eq!(receipt["verificadoEnGmail"], true);
    assert_eq!(g.confirm_mail(&private).await.unwrap(), receipt);
    assert_eq!(state.lock().unwrap().sent, 1);
}
#[tokio::test]
async fn drafts_declines_and_live_permissions() {
    let (g, state, path) = fixture().await;
    let (_, d) = g.prepare_mail("google_gmail_draft", &mail()).unwrap();
    assert_eq!(state.lock().unwrap().drafts, 0);
    g.confirm_mail(&d).await.unwrap();
    assert_eq!(state.lock().unwrap().drafts, 1);
    let (p, e) = g.prepare_mail("google_gmail_send", &mail()).unwrap();
    assert_eq!(p["cuenta"], "demo@example.test");
    state.lock().unwrap().challenge = true;
    assert!(g.confirm_mail(&e).await.is_err());
    assert_eq!(state.lock().unwrap().sent, 0);
    g.settings("integrationMode", &json!({"service":"gmail","mode":"read"}))
        .await
        .unwrap();
    assert!(g.confirm_mail(&e).await.is_err());
    assert!(g.prepare_mail("google_gmail_send", &mail()).is_err());
    assert!(Google::open(&path, "otra")
        .unwrap()
        .catalog()
        .unwrap()
        .is_empty());
    g.settings("integrationDisconnect", &json!({"service":"gmail"}))
        .await
        .unwrap();
    assert!(g
        .read("google_gmail_thread", &json!({"threadId":"t"}))
        .await
        .is_err());
}
#[tokio::test]
async fn scoped_drive_and_calendar_reads() {
    let (g, state, _) = fixture().await;
    let found = g
        .read(
            "google_drive_search",
            &json!({"folderId":"chosen","query":"Brief"}),
        )
        .await
        .unwrap();
    assert_eq!(found["data"]["files"].as_array().unwrap().len(), 1);
    assert!(g
        .read("google_drive_file", &json!({"fileId":"outside"}))
        .await
        .is_err());
    assert!(!state
        .lock()
        .unwrap()
        .read
        .iter()
        .any(|v| v == "read_file_content"));
    let v = g
        .read("google_drive_file", &json!({"fileId":"inside"}))
        .await
        .unwrap();
    assert_eq!(v["data"]["fileContent"], "Brief ficticio");
    assert_eq!(v["links"].as_array().unwrap().len(), 1);
    let a = json!({"calendarId":"agenda","startTime":"2026-12-03T00:00:00-03:00","endTime":"2026-12-04T00:00:00-03:00"});
    assert!(g.read("google_calendar_events", &a).await.is_ok());
    let mut altered = a;
    altered["calendarId"] = json!("otros");
    assert!(g.read("google_calendar_events", &altered).await.is_err());
    g.settings(
        "integrationToggle",
        &json!({"service":"drive","enabled":false}),
    )
    .await
    .unwrap();
    assert!(g
        .read("google_drive_file", &json!({"fileId":"inside"}))
        .await
        .is_err());
    assert!(!safe_link("https://drive.google.com.evil.test/a"));
    assert!(!safe_link("https://secret:password@drive.google.com/"));
}

#[tokio::test]
async fn initial_summary_excludes_identity_and_stale_windows_cannot_change_a_grant() {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let empty = Google::summary(&root, "example").unwrap();
    assert_eq!(empty["items"], json!([]));
    assert!(!root.exists());
    let g = Google::open(&root, "example").unwrap();
    assert_eq!(Google::summary(&root, "example").unwrap(), empty);
    g.db().unwrap().execute("UPDATE grants SET email='private@example.test',enabled=1,selection=? WHERE service='drive'",[json!({"ids":["private-id"],"names":{"private-id":"Documents"}}).to_string()]).unwrap();
    let info = Google::summary(&root, "example").unwrap();
    let drive = info["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["id"] == "drive")
        .unwrap();
    assert_eq!(
        drive,
        &json!({"id":"drive","connected":true,"enabled":true,"count":1})
    );
    assert!(!info.to_string().contains("private"));
    g.settings(
        "integrationToggle",
        &json!({"service":"drive","enabled":false,"epoch":0}),
    )
    .await
    .unwrap();
    assert!(g
        .settings(
            "integrationDisconnect",
            &json!({"service":"drive","epoch":0})
        )
        .await
        .is_err());
    let grant = g.grant("drive").unwrap();
    assert!(!grant.enabled);
    assert_eq!(grant.selection.ids, vec!["private-id"]);
    assert!(!grant.email.is_empty());
    std::fs::remove_dir_all(&root).unwrap();
}
