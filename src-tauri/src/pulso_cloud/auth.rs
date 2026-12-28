use super::{
    vault::{self, Account, Secret, Tokens},
    *,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use sha2::{Digest, Sha256};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
};

#[derive(Clone, Deserialize)]
struct Discovery {
    issuer: String,
    authorization_endpoint: String,
    token_endpoint: String,
    jwks_uri: String,
    revocation_endpoint: String,
}
#[derive(Clone, Deserialize)]
struct Claims {
    sub: String,
    nonce: Option<String>,
    email: Option<String>,
    name: Option<String>,
}
struct Attempt {
    state: String,
    nonce: String,
    verifier: Secret,
    redirect_uri: String,
    client_id: Option<String>,
}
impl Attempt {
    fn new(port: u16, client_id: Option<String>) -> Self {
        Self {
            state: random(),
            nonce: random(),
            verifier: Secret(random()),
            redirect_uri: format!("http://127.0.0.1:{port}/auth/callback"),
            client_id,
        }
    }
    fn url(
        &self,
        discovery: &Discovery,
        host_id: &str,
        account: Option<&Account>,
        enable_plan: bool,
    ) -> Result<String> {
        let mut url =
            reqwest::Url::parse(&discovery.authorization_endpoint).map_err(CloudError::network)?;
        {
            let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(self.verifier.0.as_bytes()));
            let mut query = url.query_pairs_mut();
            query
                .append_pair(
                    "client_id",
                    self.client_id.as_deref().unwrap_or("dynamic_agent_client"),
                )
                .append_pair("ext_agent_host_id", host_id)
                .append_pair("response_type", "code")
                .append_pair("redirect_uri", &self.redirect_uri)
                .append_pair("scope", SCOPES)
                .append_pair("resource", RESOURCE)
                .append_pair("state", &self.state)
                .append_pair("nonce", &self.nonce)
                .append_pair("code_challenge_method", "S256")
                .append_pair("code_challenge", &challenge);
            if self.client_id.is_none() {
                let name = if cfg!(feature = "pulso-demo") {
                    "Pulso Pruebas"
                } else {
                    "Pulso"
                };
                query.append_pair("agent_name_hint", name);
            }
            if enable_plan {
                query.append_pair("prompt", "consent");
            }
            if let Some(account) = account {
                if let Some(token) = account.tokens.as_ref().and_then(|t| t.id_token.as_deref()) {
                    query.append_pair("id_token_hint", token);
                }
                if let Some(email) = &account.email {
                    query.append_pair("login_hint", email);
                }
            }
        }
        Ok(url.into())
    }
    fn callback(&self, target: &str) -> Result<(String, String)> {
        let url = reqwest::Url::parse(&format!("http://127.0.0.1{target}")).map_err(|_| {
            CloudError::new(
                "oauth_callback",
                "La respuesta de inicio de sesión no es válida.",
            )
        })?;
        if url.path() != "/auth/callback" {
            return Err(CloudError::new(
                "callback_path",
                "Ruta de devolución desconocida.",
            ));
        }
        let mut values = HashMap::new();
        for (key, value) in url.query_pairs() {
            if values
                .insert(key.into_owned(), value.into_owned())
                .is_some()
            {
                return Err(CloudError::new(
                    "oauth_callback",
                    "La respuesta de inicio de sesión contiene parámetros repetidos.",
                ));
            }
        }
        if values.get("state") != Some(&self.state) {
            return Err(CloudError::new(
                "oauth_state",
                "La respuesta no corresponde al inicio de sesión pendiente.",
            ));
        }
        if values.contains_key("error") {
            return Err(CloudError::new(
                "oauth_declined",
                "No se completó la autorización con ChatGPT.",
            ));
        }
        let issued = values
            .get("client_id")
            .or(self.client_id.as_ref())
            .filter(|id| {
                !id.trim().is_empty()
                    && id.as_str() != "dynamic_agent_client"
                    && id.len() <= 1024
                    && !id.chars().any(char::is_control)
            })
            .ok_or_else(|| {
                CloudError::new(
                    "registration_incomplete",
                    "ChatGPT no devolvió un registro de cliente válido.",
                )
            })?;
        if self
            .client_id
            .as_ref()
            .is_some_and(|expected| expected != issued)
        {
            return Err(CloudError::new(
                "account_mismatch",
                "La autorización pertenece a otra cuenta registrada.",
            ));
        }
        let code = values
            .get("code")
            .filter(|code| !code.is_empty())
            .ok_or_else(|| CloudError::new("oauth_callback", "Falta el código de autorización."))?;
        Ok((code.clone(), issued.clone()))
    }
}
fn random() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}

impl CloudClient {
    async fn discovery(&self) -> Result<Discovery> {
        let value = read_json(
            self.http
                .get(&self.endpoints.discovery)
                .timeout(Duration::from_secs(20))
                .send()
                .await
                .map_err(CloudError::network)?,
        )
        .await?;
        let discovery: Discovery = serde_json::from_value(value).map_err(CloudError::network)?;
        if discovery.issuer != self.endpoints.issuer {
            return Err(CloudError::new(
                "issuer_mismatch",
                "El proveedor de identidad no coincide.",
            ));
        }
        let issuer = reqwest::Url::parse(&self.endpoints.issuer).map_err(CloudError::network)?;
        for endpoint in [
            &discovery.authorization_endpoint,
            &discovery.token_endpoint,
            &discovery.jwks_uri,
            &discovery.revocation_endpoint,
        ] {
            let url = reqwest::Url::parse(endpoint).map_err(CloudError::network)?;
            if url.origin() != issuer.origin()
                || !url.username().is_empty()
                || url.password().is_some()
            {
                return Err(CloudError::new(
                    "oauth_endpoint",
                    "El proveedor devolvió un endpoint no autorizado.",
                ));
            }
        }
        Ok(discovery)
    }
    async fn identity(
        &self,
        discovery: &Discovery,
        token: &str,
        client_id: &str,
        nonce: Option<&str>,
    ) -> Result<Claims> {
        let header = decode_header(token).map_err(|_| {
            CloudError::new(
                "id_token_invalid",
                "No se pudo validar la identidad de ChatGPT.",
            )
        })?;
        if header.alg != Algorithm::RS256 {
            return Err(CloudError::new(
                "id_token_invalid",
                "La firma de identidad no usa el algoritmo esperado.",
            ));
        }
        let kid = header.kid.ok_or_else(|| {
            CloudError::new(
                "id_token_invalid",
                "La firma de identidad no identifica su clave.",
            )
        })?;
        let keys: JwkSet = serde_json::from_value(
            read_json(
                self.http
                    .get(&discovery.jwks_uri)
                    .timeout(Duration::from_secs(20))
                    .send()
                    .await
                    .map_err(CloudError::network)?,
            )
            .await?,
        )
        .map_err(CloudError::network)?;
        let key = keys.find(&kid).ok_or_else(|| {
            CloudError::new(
                "id_token_invalid",
                "La clave de la identidad no está publicada por OpenAI.",
            )
        })?;
        let mut validation = Validation::new(Algorithm::RS256);
        validation.set_issuer(&[&discovery.issuer]);
        validation.set_audience(&[client_id]);
        validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        validation.leeway = 30;
        validation.validate_nbf = true;
        let claims = decode::<Claims>(
            token,
            &DecodingKey::from_jwk(key).map_err(CloudError::network)?,
            &validation,
        )
        .map_err(|_| {
            CloudError::new(
                "id_token_invalid",
                "La identidad de ChatGPT no superó la verificación.",
            )
        })?
        .claims;
        if claims.sub.is_empty()
            || nonce.is_some_and(|expected| claims.nonce.as_deref() != Some(expected))
        {
            return Err(CloudError::new(
                "id_token_invalid",
                "La identidad no corresponde al inicio de sesión solicitado.",
            ));
        }
        Ok(claims)
    }

    /// The browser URL remains in native memory. No tokens or login hints cross IPC.
    pub async fn sign_in(
        &self,
        account_id: Option<&str>,
        enable_plan: bool,
        cancel: Arc<AtomicBool>,
    ) -> Result<CloudStatus> {
        #[cfg(debug_assertions)]
        if self.endpoints.issuer != ISSUER {
            let http = self.http.clone();
            let cancelled = cancel.clone();
            return self
                .sign_in_using(account_id, enable_plan, cancel, move |url| {
                    let url = url.to_owned();
                    let http = http.clone();
                    let cancelled = cancelled.clone();
                    tokio::spawn(async move {
                        let response = http.get(url).timeout(Duration::from_secs(10)).send().await;
                        let callback = response.ok().and_then(|response| {
                            response
                                .headers()
                                .get("location")
                                .and_then(|v| v.to_str().ok())
                                .and_then(|s| reqwest::Url::parse(s).ok())
                        });
                        if let Some(callback) = callback.filter(|url| {
                            url.scheme() == "http"
                                && url.host_str() == Some("127.0.0.1")
                                && url.path() == "/auth/callback"
                        }) {
                            if http
                                .get(callback)
                                .timeout(Duration::from_secs(10))
                                .send()
                                .await
                                .is_ok()
                            {
                                return;
                            }
                        }
                        cancelled.store(true, Ordering::SeqCst);
                    });
                    Ok(())
                })
                .await;
        }
        self.sign_in_using(account_id, enable_plan, cancel, open_browser)
            .await
    }

    pub(super) async fn sign_in_using(
        &self,
        account_id: Option<&str>,
        enable_plan: bool,
        cancel: Arc<AtomicBool>,
        mut browser: impl FnMut(&str) -> Result<()>,
    ) -> Result<CloudStatus> {
        let generation = self.epoch.fetch_add(1, Ordering::SeqCst) + 1;
        let (host_id, account) = {
            let _lock = self
                .controlled(&cancel, generation, vault::lock(&self.directory))
                .await??;
            let mut state = vault::load(&self.directory)?;
            if state.host_id.is_empty() {
                state.host_id = format!("urn:uuid:{}", uuid::Uuid::new_v4());
                vault::save(&self.directory, &state)?;
            }
            let account = account_id
                .map(|id| {
                    state
                        .accounts
                        .iter()
                        .find(|a| a.id == id)
                        .cloned()
                        .ok_or_else(|| {
                            CloudError::new(
                                "account_missing",
                                "No se encontró esa cuenta de ChatGPT.",
                            )
                        })
                })
                .transpose()?;
            if account
                .as_ref()
                .is_some_and(|account| account.issuer != self.endpoints.issuer)
            {
                return Err(CloudError::new(
                    "issuer_mismatch",
                    "Esta cuenta pertenece a otro proveedor de identidad.",
                ));
            }
            (state.host_id.clone(), account)
        };
        let discovery = self
            .controlled(&cancel, generation, self.discovery())
            .await??;
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.map_err(|_| {
            CloudError::new(
                "callback_listener",
                "No se pudo abrir el callback local para iniciar sesión.",
            )
        })?;
        let port = listener.local_addr().map_err(CloudError::network)?.port();
        let mut client_id = account.as_ref().map(|a| a.id.clone());
        // A code is one-use. A rejected new code gets one fresh browser attempt,
        // retaining its issued registration instead of registering a second client.
        for retry in 0..2 {
            let attempt = Attempt::new(port, client_id.clone());
            browser(&attempt.url(&discovery, &host_id, account.as_ref(), enable_plan)?)?;
            let (code, issued) = self
                .controlled(
                    &cancel,
                    generation,
                    tokio::time::timeout(
                        Duration::from_secs(300),
                        receive_callback(&listener, &attempt),
                    ),
                )
                .await?
                .map_err(|_| {
                    CloudError::new(
                        "oauth_timeout",
                        "El inicio de sesión venció. Podés volver a intentarlo.",
                    )
                })??;
            client_id = Some(issued.clone());
            let response = self
                .controlled(
                    &cancel,
                    generation,
                    self.http
                        .post(&discovery.token_endpoint)
                        .timeout(Duration::from_secs(25))
                        .form(&[
                            ("grant_type", "authorization_code"),
                            ("client_id", &issued),
                            ("code", &code),
                            ("code_verifier", &attempt.verifier.0),
                            ("redirect_uri", &attempt.redirect_uri),
                            ("resource", RESOURCE),
                        ])
                        .send(),
                )
                .await?
                .map_err(CloudError::network)?;
            let value = match read_json(response).await {
                Err(error) if error.code == "invalid_grant" && retry == 0 => continue,
                result => result?,
            };
            let id_token = value["id_token"].as_str().ok_or_else(|| {
                CloudError::new(
                    "id_token_missing",
                    "ChatGPT no devolvió una identidad verificable.",
                )
            })?;
            let claims = self
                .controlled(
                    &cancel,
                    generation,
                    self.identity(&discovery, id_token, &issued, Some(&attempt.nonce)),
                )
                .await??;
            if account.as_ref().is_some_and(|account| {
                account.subject != claims.sub || account.issuer != discovery.issuer
            }) {
                return Err(CloudError::new(
                    "account_mismatch",
                    "La cuenta elegida no coincide con la cuenta que autorizó el acceso.",
                ));
            }
            let tokens = token_set(&value, None)?;
            let _lock = self
                .controlled(&cancel, generation, vault::lock(&self.directory))
                .await??;
            let mut state = vault::load(&self.directory)?;
            let record = Account {
                id: issued.clone(),
                issuer: discovery.issuer.clone(),
                subject: claims.sub,
                email: claims.email,
                name: claims.name,
                tokens: Some(tokens),
            };
            if let Some(existing) = state.accounts.iter_mut().find(|a| a.id == issued) {
                if existing.subject != record.subject || existing.issuer != record.issuer {
                    return Err(CloudError::new(
                        "account_mismatch",
                        "Ese registro ya pertenece a otra identidad.",
                    ));
                }
                *existing = record;
            } else {
                state.accounts.push(record);
            }
            state.active_account_id = Some(issued);
            vault::save(&self.directory, &state)?;
            return Ok(state.status());
        }
        Err(CloudError::new(
            "oauth_retry",
            "No se pudo completar el inicio de sesión. Volvé a continuar con ChatGPT.",
        ))
    }

    pub(super) async fn bearer(&self, cancel: &AtomicBool, generation: u64) -> Result<Secret> {
        let _lock = self
            .controlled(cancel, generation, vault::lock(&self.directory))
            .await??;
        let mut state = vault::load(&self.directory)?;
        let id = state.active_account_id.clone().ok_or_else(|| {
            CloudError::new("sign_in_required", "Continuá con ChatGPT para usar Pulso.")
        })?;
        let index = state
            .accounts
            .iter()
            .position(|a| a.id == id)
            .ok_or_else(|| {
                CloudError::new("account_missing", "No se encontró la cuenta activa.")
            })?;
        if state.accounts[index].issuer != self.endpoints.issuer {
            return Err(CloudError::new(
                "issuer_mismatch",
                "La cuenta activa pertenece a otro proveedor de identidad.",
            ));
        }
        let tokens = state.accounts[index]
            .tokens
            .as_ref()
            .ok_or_else(|| CloudError::new("sign_in_required", "Volvé a continuar con ChatGPT."))?;
        if !tokens.scopes.iter().any(|s| s == PLAN_SCOPE) {
            return Err(CloudError::new(
                "plan_permission_required",
                "Habilitá el uso de tu plan de ChatGPT para usar Pulso.",
            ));
        }
        if tokens.expires_at > now() + 90 || tokens.earliest_refresh_at.is_some_and(|at| at > now())
        {
            if tokens.expires_at <= now() {
                return Err(CloudError::new("refresh_not_ready","ChatGPT todavía no permite renovar esta sesión. Volvé a intentar en un momento."));
            }
            return Ok(Secret(tokens.access_token.clone()));
        }
        let refresh = tokens.refresh_token.as_ref().ok_or_else(|| {
            CloudError::new(
                "sign_in_required",
                "Volvé a continuar con ChatGPT para renovar la sesión.",
            )
        })?;
        let discovery = self
            .controlled(cancel, generation, self.discovery())
            .await??;
        // Once sent, complete and persist a rotating refresh under the same lock
        // even if the caller cancels. Dropping the request could lose the sole
        // replacement token after the server has consumed the old one.
        let response = self
            .http
            .post(&discovery.token_endpoint)
            .timeout(Duration::from_secs(25))
            .form(&[
                ("grant_type", "refresh_token"),
                ("client_id", &id),
                ("refresh_token", refresh),
                ("resource", RESOURCE),
            ])
            .send()
            .await
            .map_err(CloudError::network)?;
        let value = match read_json(response).await {
            Err(error) => {
                if [
                    "invalid_grant",
                    "invalid_refresh_token",
                    "token_expired",
                    "refresh_token_expired",
                    "refresh_token_invalidated",
                    "refresh_token_reused",
                ]
                .contains(&error.code.as_str())
                {
                    state.accounts[index].tokens = None;
                    vault::save(&self.directory, &state)?;
                }
                return Err(error);
            }
            Ok(value) => value,
        };
        let renewed = token_set(&value, Some(tokens))?;
        if let Some(id_token) = value["id_token"].as_str() {
            let claims = self.identity(&discovery, id_token, &id, None).await?;
            if claims.sub != state.accounts[index].subject {
                return Err(CloudError::new(
                    "account_mismatch",
                    "La renovación devolvió una identidad distinta.",
                ));
            }
        }
        let permitted = renewed.scopes.iter().any(|s| s == PLAN_SCOPE);
        let bearer = Secret(renewed.access_token.clone());
        state.accounts[index].tokens = Some(renewed);
        vault::save(&self.directory, &state)?;
        if cancel.load(Ordering::SeqCst) || self.epoch.load(Ordering::SeqCst) != generation {
            return Err(CloudError::cancelled());
        }
        if !permitted {
            return Err(CloudError::new(
                "plan_permission_required",
                "La cuenta ya no autoriza el uso de su plan.",
            ));
        }
        Ok(bearer)
    }

    pub async fn sign_out(&self, id: &str) -> Result<SignOutResult> {
        self.epoch.fetch_add(1, Ordering::SeqCst);
        let _lock = vault::lock(&self.directory).await?;
        let mut state = vault::load(&self.directory)?;
        let index = state
            .accounts
            .iter()
            .position(|a| a.id == id)
            .ok_or_else(|| CloudError::new("account_missing", "No se encontró la cuenta."))?;
        if state.accounts[index].issuer != self.endpoints.issuer {
            return Err(CloudError::new(
                "issuer_mismatch",
                "La cuenta pertenece a otro proveedor de identidad.",
            ));
        }
        let refresh = state.accounts[index]
            .tokens
            .as_ref()
            .and_then(|t| t.refresh_token.as_deref());
        let mut confirmed = state.accounts[index].tokens.is_none();
        if let Some(refresh) = refresh {
            if let Ok(discovery) = self.discovery().await {
                for retry in 0..3 {
                    let result = self
                        .http
                        .post(&discovery.revocation_endpoint)
                        .timeout(Duration::from_secs(15))
                        .form(&[
                            ("token", refresh),
                            ("token_type_hint", "refresh_token"),
                            ("client_id", id),
                        ])
                        .send()
                        .await;
                    match result {
                        Ok(response) if response.status().as_u16() == 200 => {
                            confirmed = true;
                            break;
                        }
                        Ok(response) if !response.status().is_server_error() => break,
                        _ if retry < 2 => {
                            tokio::time::sleep(Duration::from_millis(250 * (1 << retry))).await
                        }
                        _ => {}
                    }
                }
            }
        }
        state.accounts[index].tokens = None;
        if state.active_account_id.as_deref() == Some(id) {
            state.active_account_id = None;
        }
        vault::save(&self.directory, &state)?;
        Ok(SignOutResult {
            status: state.status(),
            remote_revocation_confirmed: confirmed,
        })
    }
}

fn token_set(value: &Value, prior: Option<&Tokens>) -> Result<Tokens> {
    if !value["token_type"]
        .as_str()
        .is_some_and(|t| t.eq_ignore_ascii_case("Bearer"))
    {
        return Err(CloudError::new(
            "token_type",
            "ChatGPT devolvió un tipo de credencial incompatible.",
        ));
    }
    let access = value["access_token"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            CloudError::new(
                "access_token_missing",
                "ChatGPT no devolvió la credencial de acceso.",
            )
        })?;
    let expires = value["expires_in"]
        .as_u64()
        .filter(|v| *v > 0 && *v <= 86400)
        .ok_or_else(|| {
            CloudError::new(
                "token_expiry",
                "ChatGPT no devolvió un vencimiento válido para la sesión.",
            )
        })?;
    let scopes = value["scope"]
        .as_str()
        .map(|s| s.split_whitespace().map(str::to_owned).collect())
        .or_else(|| prior.map(|t| t.scopes.clone()))
        .unwrap_or_default();
    Ok(Tokens {
        access_token: access.into(),
        refresh_token: value["refresh_token"]
            .as_str()
            .map(str::to_owned)
            .or_else(|| prior.and_then(|t| t.refresh_token.clone())),
        id_token: value["id_token"]
            .as_str()
            .map(str::to_owned)
            .or_else(|| prior.and_then(|t| t.id_token.clone())),
        expires_at: now() + expires,
        earliest_refresh_at: value["earliest_refresh_at"].as_u64(),
        scopes,
    })
}

async fn receive_callback(listener: &TcpListener, attempt: &Attempt) -> Result<(String, String)> {
    loop {
        let (mut stream, _) = listener.accept().await.map_err(CloudError::network)?;
        let target =
            match tokio::time::timeout(Duration::from_secs(5), request_target(&mut stream)).await {
                Ok(Ok(target)) => target,
                _ => continue,
            };
        let result = attempt.callback(&target);
        let wrong_attempt = result
            .as_ref()
            .err()
            .is_some_and(|e| ["callback_path", "oauth_state"].contains(&e.code.as_str()));
        let text = if result.is_ok() {
            "La autorización llegó a Pulso. Volvé a la app para ver el resultado."
        } else {
            "No se pudo aceptar esta autorización. Volvé a Pulso."
        };
        let body =
            format!("<!doctype html><meta charset=utf-8><title>Pulso Pruebas</title><p>{text}</p>");
        let response=format!("HTTP/1.1 {}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'\r\nConnection: close\r\n\r\n{body}",if result.is_ok() {"200 OK"} else {"400 Bad Request"},body.len());
        let _ = stream.write_all(response.as_bytes()).await;
        if wrong_attempt {
            continue;
        }
        return result;
    }
}
async fn request_target(stream: &mut TcpStream) -> Result<String> {
    let mut bytes = Vec::new();
    let mut chunk = [0u8; 1024];
    while bytes.len() < 16 * 1024 {
        let read = stream.read(&mut chunk).await.map_err(CloudError::network)?;
        if read == 0 {
            break;
        }
        bytes.extend_from_slice(&chunk[..read]);
        if bytes.windows(4).any(|s| s == b"\r\n\r\n") {
            break;
        }
    }
    let text = std::str::from_utf8(&bytes).map_err(CloudError::network)?;
    let mut parts = text.lines().next().unwrap_or("").split_whitespace();
    if parts.next() != Some("GET") {
        return Err(CloudError::new(
            "oauth_callback",
            "Método de callback inválido.",
        ));
    }
    let target = parts
        .next()
        .filter(|s| s.starts_with('/') && !s.starts_with("//"))
        .ok_or_else(|| CloudError::new("oauth_callback", "Callback inválido."))?;
    Ok(target.into())
}

#[cfg(windows)]
pub(crate) fn open_browser(url: &str) -> Result<()> {
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let url: Vec<u16> = url.encode_utf16().chain(Some(0)).collect();
    let open: Vec<u16> = "open".encode_utf16().chain(Some(0)).collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            open.as_ptr(),
            url.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result as usize <= 32 {
        return Err(CloudError::new(
            "browser_open",
            "No se pudo abrir el navegador para continuar.",
        ));
    }
    Ok(())
}
#[cfg(not(windows))]
pub(crate) fn open_browser(_: &str) -> Result<()> {
    Err(CloudError::new(
        "unsupported_platform",
        "Este inicio de sesión está disponible en Windows.",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "Public OpenID discovery smoke test; requires network, never account credentials."]
    async fn official_discovery_without_credentials() {
        let folder =
            std::env::temp_dir().join(format!("weekora-siwc-discovery-{}", uuid::Uuid::new_v4()));
        let client = CloudClient::new(folder.clone()).unwrap();
        let result = client.discovery().await;
        std::fs::remove_dir_all(folder).unwrap();
        let configuration = result.unwrap();
        assert_eq!(configuration.issuer, ISSUER);
        assert_eq!(
            configuration.revocation_endpoint,
            "https://auth.openai.com/api/accounts/oauth/revoke"
        );
    }

    #[test]
    fn callbacks_require_one_matching_state_and_stable_issued_client() {
        let pending = Attempt::new(12345, None);
        let url = |state: &str, tail: &str| format!("/auth/callback?state={state}&code=test{tail}");
        assert_eq!(
            pending
                .callback(&url("wrong", "&client_id=oaiapp_test"))
                .err()
                .unwrap()
                .code,
            "oauth_state"
        );
        assert_eq!(
            pending
                .callback(&url(&pending.state, ""))
                .err()
                .unwrap()
                .code,
            "registration_incomplete"
        );
        assert!(pending
            .callback(&url(&pending.state, "&client_id=dynamic_agent_client"))
            .is_err());
        assert!(pending
            .callback(&url(
                &pending.state,
                "&client_id=oaiapp_test&state=duplicate"
            ))
            .is_err());
        assert_eq!(
            pending
                .callback(&format!(
                    "/auth/callback?state={}&error=access_denied",
                    pending.state
                ))
                .err()
                .unwrap()
                .code,
            "oauth_declined"
        );
        assert_eq!(
            pending
                .callback(&url(&pending.state, "&client_id=oaiapp_test"))
                .unwrap()
                .1,
            "oaiapp_test"
        );
        let returning = Attempt::new(12346, Some("oaiapp_original".into()));
        assert_eq!(
            returning
                .callback(&url(&returning.state, "&client_id=oaiapp_other"))
                .err()
                .unwrap()
                .code,
            "account_mismatch"
        );
        assert_eq!(
            returning.callback(&url(&returning.state, "")).unwrap().1,
            "oaiapp_original"
        );
    }

    #[test]
    fn missing_plan_permission_is_not_inferred_from_requested_scopes() {
        let response = serde_json::json!({"token_type":"Bearer","access_token":"test","expires_in":3600,"scope":"openid profile email"});
        let tokens = token_set(&response, None).unwrap();
        assert!(!tokens.scopes.iter().any(|scope| scope == PLAN_SCOPE));
        let refreshed = token_set(
            &serde_json::json!({"token_type":"Bearer","access_token":"test2","expires_in":3600}),
            Some(&tokens),
        )
        .unwrap();
        assert_eq!(tokens.scopes, refreshed.scopes);
        assert!(token_set(
            &serde_json::json!({"token_type":"Bearer","access_token":"test","expires_in":0}),
            None
        )
        .is_err());
    }
}
