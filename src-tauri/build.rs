use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.png");
    // The first installer can add Dependencias.txt after a build without a bundle.
    println!("cargo:rerun-if-changed=notices");

    stage_google_client();
    tauri_build::build();
}

// Desktop OAuth clients identify the application. Google issues each user's
// tokens separately after consent. Only the desktop client goes in the binary.
fn stage_google_client() {
    let output = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("google-client.json");
    if env::var_os("CARGO_FEATURE_PULSO_DEMO_EMPTY").is_some() {
        fs::write(output, "").expect("No se pudo preparar la compilación sin Google.");
        return;
    }
    println!("cargo:rerun-if-env-changed=PULSO_GOOGLE_DESKTOP_FILE");
    let override_path = env::var_os("PULSO_GOOGLE_DESKTOP_FILE").map(PathBuf::from);
    let source = override_path.clone().unwrap_or_else(|| {
        PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap())
            .join("../.local/google-desktop.json")
    });
    println!("cargo:rerun-if-changed={}", source.display());
    let raw = match fs::read(&source) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound && override_path.is_none() => {
            fs::write(output, "").expect("No se pudo preparar la compilación sin Google.");
            return;
        }
        Err(_) => panic!("No se pudo leer .local/google-desktop.json."),
    };
    let json: serde_json::Value = serde_json::from_slice(
        raw.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&raw),
    )
    .expect("JSON de Google inválido. Usá el archivo descargado del cliente de escritorio.");
    let desktop = json["installed"]
        .as_object()
        .expect("El cliente de Google debe ser de tipo Aplicación de escritorio (installed).");
    let id = desktop
        .get("client_id")
        .and_then(|v| v.as_str())
        .filter(|id| {
            id.len() <= 255
                && id.len() > ".apps.googleusercontent.com".len()
                && id.ends_with(".apps.googleusercontent.com")
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
        })
        .expect("Falta un client_id de escritorio válido en .local/google-desktop.json.");
    let secret = desktop
        .get("client_secret")
        .map(|v| {
            v.as_str()
                .expect("client_secret inválido en .local/google-desktop.json.")
        })
        .unwrap_or("");
    let client = serde_json::json!({ "id": id, "secret": secret });
    fs::write(output, client.to_string()).expect("No se pudo preparar el cliente de escritorio.");
}
