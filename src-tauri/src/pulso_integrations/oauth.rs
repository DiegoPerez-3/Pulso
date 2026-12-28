use super::*;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};
fn nonce() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}
fn scopes(service: &str, mode: &str) -> Result<Vec<String>> {
    let names = match (service, mode) {
        ("gmail", "read") => vec!["gmail.readonly"],
        ("gmail", "send") => vec!["gmail.readonly", "gmail.compose"],
        ("drive", "read") => vec!["drive.readonly"],
        ("calendar", "read") => vec!["calendar.calendarlist.readonly", "calendar.events.readonly"],
        _ => return Err("Permiso de Google desconocido.".into()),
    };
    let mut scopes = vec![
        "openid".into(),
        "https://www.googleapis.com/auth/userinfo.email".into(),
    ];
    scopes.extend(
        names
            .into_iter()
            .map(|s| format!("https://www.googleapis.com/auth/{s}")),
    );
    Ok(scopes)
}
async fn code(listener: TcpListener, state: &str) -> Result<String> {
    let port = listener.local_addr().map_err(err)?.port();
    loop {
        let (mut io, _) = listener.accept().await.map_err(err)?;
        let mut raw = vec![];
        let read = tokio::time::timeout(Duration::from_secs(3), async {
            while raw.len() < 8192 && !raw.windows(4).any(|b| b == b"\r\n\r\n") {
                let mut part = [0; 1024];
                let n = io.read(&mut part).await?;
                if n == 0 {
                    break;
                }
                raw.extend_from_slice(&part[..n]);
            }
            Ok::<_, std::io::Error>(())
        })
        .await;
        if !matches!(read, Ok(Ok(()))) {
            continue;
        }
        let head = String::from_utf8_lossy(&raw);
        let mut lines = head.lines();
        let request = lines
            .next()
            .unwrap_or("")
            .split_ascii_whitespace()
            .collect::<Vec<_>>();
        let host = format!("127.0.0.1:{port}");
        let valid_host = lines.any(|l| {
            l.split_once(':')
                .is_some_and(|(k, v)| k.eq_ignore_ascii_case("host") && v.trim() == host)
        });
        let url = request
            .get(1)
            .filter(|p| p.starts_with("/callback?"))
            .and_then(|p| Url::parse(&format!("http://{host}{p}")).ok());
        let mut values = url
            .as_ref()
            .map(|u| {
                u.query_pairs()
                    .into_owned()
                    .collect::<std::collections::HashMap<_, _>>()
            })
            .unwrap_or_default();
        if !valid_host
            || request.first() != Some(&"GET")
            || values.get("state").map(String::as_str) != Some(state)
        {
            let _ = io
                .write_all(
                    b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
                )
                .await;
            continue;
        }
        let _=io.write_all(b"HTTP/1.1 200 OK\r\nCache-Control: no-store\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\n\r\nYa pod\xc3\xa9s volver a Pulso y cerrar esta ventana.").await;
        return values
            .remove("code")
            .filter(|v| !v.is_empty())
            .ok_or_else(|| "Google no autorizó la conexión.".into());
    }
}
#[cfg(test)]
#[tokio::test]
async fn callback_accepts_only_its_own_state_and_loopback_host() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let addr = listener.local_addr().unwrap();
    let result = tokio::spawn(async move { code(listener, "expected").await });
    for (host, state, expected) in [
        ("example.test".to_string(), "expected", "400"),
        (addr.to_string(), "other-account", "400"),
        (addr.to_string(), "expected", "200"),
    ] {
        let mut io = tokio::net::TcpStream::connect(addr).await.unwrap();
        let request=format!("GET /callback?code=fake-one-use-code&state={state} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n");
        io.write_all(request.as_bytes()).await.unwrap();
        let mut response = String::new();
        io.read_to_string(&mut response).await.unwrap();
        assert!(response.starts_with(&format!("HTTP/1.1 {expected}")));
    }
    assert_eq!(result.await.unwrap().unwrap(), "fake-one-use-code");
    assert!(!scopes("gmail", "read")
        .unwrap()
        .iter()
        .any(|s| s.contains("compose")));
    assert!(scopes("calendar", "send").is_err());
}
pub(super) const REAUTHORIZE: &str =
    "Google rechazó la renovación del permiso. Volvé a autorizar desde Ajustes → Integraciones.";
impl Google {
    pub(super) async fn connect(&self, s: &str, mode: &str, epoch: i64) -> Result<()> {
        let cfg = ClientConfig::bundled()?;
        let scopes = scopes(s, mode)?;
        let state = nonce();
        let verifier = nonce();
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.map_err(err)?;
        let redirect = format!(
            "http://127.0.0.1:{}/callback",
            listener.local_addr().map_err(err)?.port()
        );
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").map_err(err)?;
        url.query_pairs_mut().extend_pairs([
            ("client_id", cfg.id.as_str()),
            ("redirect_uri", redirect.as_str()),
            ("response_type", "code"),
            ("scope", &scopes.join(" ")),
            ("state", &state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
            ("access_type", "offline"),
            ("prompt", "consent select_account"),
        ]);
        open_browser(url.as_str()).map_err(err)?;
        let callback = tokio::time::timeout(Duration::from_secs(240), code(listener, &state));
        tokio::pin!(callback);
        let auth = loop {
            tokio::select! {
                result=&mut callback=>break result.map_err(|_|"Venció el inicio de sesión con Google.".to_string())??,
                _=tokio::time::sleep(Duration::from_millis(250))=>self.check_cancel()?,
            }
        };
        let mut form = vec![
            ("grant_type", "authorization_code"),
            ("code", &auth),
            ("client_id", &cfg.id),
            ("code_verifier", &verifier),
            ("redirect_uri", &redirect),
        ];
        if !cfg.secret.is_empty() {
            form.push(("client_secret", &cfg.secret))
        }
        let tokens = self.exchange(form).await?;
        let granted = tokens["scope"]
            .as_str()
            .unwrap_or("")
            .split_whitespace()
            .collect::<Vec<_>>();
        if scopes
            .iter()
            .filter(|v| {
                !matches!(
                    v.as_str(),
                    "openid" | "https://www.googleapis.com/auth/userinfo.email"
                )
            })
            .any(|v| !granted.contains(&v.as_str()))
        {
            return Err("Google no concedió todos los permisos seleccionados.".into());
        }
        let token = Tokens {
            client_id: Some(cfg.id),
            access: field(&tokens, "access_token")?.into(),
            refresh: field(&tokens, "refresh_token")?.into(),
            expires: now() + tokens["expires_in"].as_i64().unwrap_or(3600),
        };
        let response = self
            .http
            .get("https://openidconnect.googleapis.com/v1/userinfo")
            .bearer_auth(&token.access)
            .send()
            .await
            .map_err(|_| "No se pudo comprobar la cuenta Google.")?;
        if !response.status().is_success() {
            return Err("Google no devolvió la identidad de la cuenta.".into());
        }
        let identity: Value = response
            .json()
            .await
            .map_err(|_| "Respuesta de identidad inválida.")?;
        if identity["email_verified"] != true {
            return Err("Google no confirmó el correo de esta cuenta.".into());
        }
        let email = field(&identity, "email")?;
        self.check_cancel()?;
        let n=self.db()?.execute(
            "UPDATE grants SET epoch=epoch+1,selection=CASE WHEN email=? THEN selection ELSE '{}' END,
             email=?,enabled=1,mode=?,tokens=? WHERE service=? AND epoch=?",
            params![email,email,mode,locked(&token)?,s,epoch]
        ).map_err(err)?;
        if n != 1 {
            return Err(
                "La configuración cambió durante la autorización. Volvé a conectar.".into(),
            );
        }
        Ok(())
    }
    async fn exchange(&self, form: Vec<(&str, &str)>) -> Result<Value> {
        let response = self
            .http
            .post("https://oauth2.googleapis.com/token")
            .form(&form)
            .send()
            .await
            .map_err(|_| "No se pudo conectar con Google.")?;
        if !response.status().is_success() {
            let refresh = form.contains(&("grant_type", "refresh_token"));
            if refresh
                && response
                    .json::<Value>()
                    .await
                    .is_ok_and(|v| v["error"] == "invalid_grant")
            {
                return Err(REAUTHORIZE.into());
            }
            return Err(
                "No se pudo completar la autorización con Google. Volvé a intentarlo.".into(),
            );
        }
        response
            .json()
            .await
            .map_err(|_| "Google devolvió una credencial ilegible.".into())
    }
    pub(super) async fn bearer(&self, s: &str, epoch: i64) -> Result<String> {
        self.active(s, epoch)?;
        let data: Vec<u8> = self
            .db()?
            .query_row(
                "SELECT tokens FROM grants WHERE service=? AND epoch=?",
                params![s, epoch],
                |r| r.get(0),
            )
            .map_err(|_| "La cuenta no está conectada.")?;
        let mut tokens: Tokens = unlocked(&data)?;
        if tokens.expires > now() + 60 {
            return Ok(tokens.access);
        }
        let cfg = self.refresh_client(tokens.client_id.as_deref())?;
        let mut form = vec![
            ("grant_type", "refresh_token"),
            ("refresh_token", &tokens.refresh),
            ("client_id", &cfg.id),
        ];
        if !cfg.secret.is_empty() {
            form.push(("client_secret", &cfg.secret))
        }
        let result = self.exchange(form).await?;
        tokens.access = field(&result, "access_token")?.into();
        tokens.expires = now() + result["expires_in"].as_i64().unwrap_or(3600);
        if let Some(r) = result["refresh_token"].as_str() {
            tokens.refresh = r.into()
        }
        if self
            .db()?
            .execute(
                "UPDATE grants SET tokens=? WHERE service=? AND epoch=?",
                params![locked(&tokens)?, s, epoch],
            )
            .map_err(err)?
            != 1
        {
            return Err("El permiso de la cuenta cambió.".into());
        }
        Ok(tokens.access)
    }
}
