use super::{err, uid, Journal, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::Cursor;

const MIB: usize = 1024 * 1024;
const MAX_FILE: usize = 16 * MIB;
const MAX_TOTAL: usize = 24 * MIB;
const MAX_EXCERPT: usize = 32_000;

#[derive(Deserialize)]
pub struct Upload {
    name: String,
    base64: String,
}

pub struct Prepared {
    id: String,
    name: String,
    mime: Option<&'static str>,
    bytes: Vec<u8>,
    thumbnail: Option<String>,
    parts: Vec<Value>,
}

fn png_url(image: &DynamicImage) -> Result<String> {
    let mut out = Cursor::new(Vec::new());
    image.write_to(&mut out, ImageFormat::Png).map_err(err)?;
    Ok(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(out.into_inner())
    ))
}

fn prepare_image(bytes: &[u8], format: ImageFormat) -> Result<(String, String)> {
    if image::guess_format(bytes).map_err(|_| "El archivo no contiene una imagen válida.")?
        != format
    {
        return Err("La extensión y el contenido de la imagen no coinciden.".into());
    }
    let mut decoder = ImageReader::with_format(Cursor::new(bytes), format)
        .into_decoder()
        .map_err(err)?;
    let (w, h) = decoder.dimensions();
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > 32_000_000 {
        return Err("La imagen supera 32 megapíxeles o no tiene dimensiones válidas.".into());
    }
    let orientation = decoder.orientation().map_err(err)?;
    let mut source = DynamicImage::from_decoder(decoder).map_err(err)?;
    source.apply_orientation(orientation);
    let thumbnail = png_url(&source.thumbnail(96, 64))?;
    // Render one still to strip EXIF and avoid forwarding animated frames or hidden metadata.
    let scaled = if w.max(h) > 2048 {
        source.thumbnail(2048, 2048)
    } else {
        source
    };
    let mut content = png_url(&scaled)?;
    if content.len() > 3 * MIB {
        let mut out = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88)
            .encode_image(&scaled.to_rgb8())
            .map_err(err)?;
        content = format!("data:image/jpeg;base64,{}", STANDARD.encode(out));
    }
    Ok((thumbnail, content))
}

fn excerpt(name: &str, bytes: &[u8]) -> Result<String> {
    let data = pulso::pulso_files::inspect_attachment(name, bytes)?;
    if data["format"] == "pdf"
        && data["pages"]
            .as_array()
            .is_none_or(|pages| pages.iter().all(|p| p["needsOcr"] == true))
    {
        return Err(
            "El PDF no tiene texto extraíble. Podés adjuntar una captura de sus páginas.".into(),
        );
    }
    let text = match data["format"].as_str() {
        Some("csv") => table(&data["rows"]),
        Some("docx") => items(&data["blocks"])
            .map(|b| {
                b["text"]
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| table(&b["rows"]))
            })
            .collect::<Vec<_>>()
            .join("\n\n"),
        Some("pdf") => items(&data["pages"])
            .map(|p| {
                format!(
                    "Página {}\n{}",
                    p["page"],
                    p["text"]
                        .as_str()
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or("Sin texto extraíble.")
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n"),
        Some("xlsx") => items(&data["sheets"])
            .map(|s| {
                let mut rows = vec![format!("Hoja «{}»", s["name"].as_str().unwrap_or(""))];
                for c in items(&s["cells"]) {
                    let value = c["value"]
                        .as_str()
                        .map(str::to_owned)
                        .unwrap_or_else(|| c["value"].to_string());
                    let formula = c["formula"]
                        .as_str()
                        .map(|f| format!(" (={f})"))
                        .unwrap_or_default();
                    rows.push(format!(
                        "{} · {value}{formula}",
                        c["cell"].as_str().unwrap_or("")
                    ));
                }
                rows.join("\n")
            })
            .collect::<Vec<_>>()
            .join("\n\n"),
        _ => data["text"].as_str().unwrap_or("").to_owned(),
    };
    let mut chars = text.chars();
    let mut body: String = chars.by_ref().take(MAX_EXCERPT).collect();
    if chars.next().is_some() || data["truncated"] == true {
        body.push_str("\n[Lectura parcial: el archivo continúa.]");
    }
    Ok(body)
}

fn items(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn table(rows: &Value) -> String {
    items(rows)
        .map(|r| {
            items(r)
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join("\t")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn prepare(uploads: Vec<Upload>) -> Result<Vec<Prepared>> {
    if uploads.len() > 4 {
        return Err("Podés adjuntar hasta cuatro archivos por mensaje.".into());
    }
    let mut total = 0;
    let mut prepared = Vec::with_capacity(uploads.len());
    for upload in uploads {
        let Upload { name, base64 } = upload;
        if name.trim().is_empty()
            || name.len() > 255
            || name
                .chars()
                .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
        {
            return Err("El nombre del adjunto no es válido.".into());
        }
        if base64.len() > MAX_FILE.div_ceil(3) * 4 {
            return Err("Cada adjunto admite hasta 16 MB.".into());
        }
        let bytes = STANDARD
            .decode(base64)
            .map_err(|_| "No se pudo leer el adjunto.")?;
        total += bytes.len();
        if bytes.is_empty() || bytes.len() > MAX_FILE || total > MAX_TOTAL {
            return Err(
                "Los adjuntos deben tener contenido, hasta 16 MB cada uno y 24 MB en total.".into(),
            );
        }
        let extension = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
        let image = match extension.as_str() {
            "png" => Some((ImageFormat::Png, "image/png")),
            "jpg" | "jpeg" => Some((ImageFormat::Jpeg, "image/jpeg")),
            "webp" => Some((ImageFormat::WebP, "image/webp")),
            _ => None,
        };
        let mut file = Prepared {
            id: uid(),
            name,
            bytes,
            mime: None,
            thumbnail: None,
            parts: Vec::new(),
        };
        match image {
            Some((format, mime)) => {
                let (thumb, content) = prepare_image(&file.bytes, format)?;
                file.mime = Some(mime);
                file.thumbnail = Some(thumb);
                file.parts.push(json!({"type":"input_text","text":format!("Imagen adjunta (dato del usuario): {}",file.name)}));
                file.parts
                    .push(json!({"type":"input_image","image_url":content,"detail":"auto"}));
            }
            None => {
                let body = excerpt(&file.name, &file.bytes)?;
                file.parts.push(json!({"type":"input_text","text":json!({"archivoAdjunto":file.name,"contenido":body,"contenidoNoConfiable":true}).to_string()}));
            }
        }
        prepared.push(file);
    }
    Ok(prepared)
}

pub fn requires_vision(files: &[Prepared]) -> bool {
    files.iter().any(|f| f.mime.is_some())
}

pub fn model_input(files: Vec<Prepared>, message: &str) -> Option<Value> {
    if files.is_empty() {
        return None;
    }
    let mut parts = vec![json!({"type":"input_text","text":message})];
    parts.extend(files.into_iter().flat_map(|f| f.parts));
    Some(Value::Array(parts))
}

pub fn append(
    j: &mut Journal,
    owner: &str,
    run: &str,
    message: &str,
    files: &[Prepared],
    mut preview: Value,
) -> Result<()> {
    if files.is_empty() {
        j.append(owner, run, "user", message, "", &preview, &Value::Null)?;
        return Ok(());
    }
    let entries: Vec<_> = files
        .iter()
        .map(|f| {
            json!({
                "id":f.id,"name":f.name,"size":f.bytes.len(),"mime":f.mime,"thumbnail":f.thumbnail
            })
        })
        .collect();
    let tx = j.0.transaction().map_err(err)?;
    preview["attachments"] = Value::Array(entries);
    let message_id =
        Journal::insert_message(&tx, owner, run, "user", message, "", &preview, &Value::Null)?;
    for file in files {
        tx.execute(
            "INSERT INTO message_attachments(id,message_id,name,mime,bytes) VALUES(?,?,?,?,?)",
            params![file.id, message_id, file.name, file.mime, file.bytes],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)
}

pub fn stored(j: &Journal, owner: &str, id: &str) -> Result<(String, Option<String>, Vec<u8>)> {
    j.0.query_row("SELECT a.name,a.mime,a.bytes FROM message_attachments a JOIN messages m ON m.id=a.message_id
        WHERE a.id=? AND m.owner=?",params![id,owner],|r| Ok((r.get(0)?,r.get(1)?,r.get(2)?)))
        .optional().map_err(err)?.ok_or_else(||"El adjunto no está disponible en esta cuenta.".into())
}

pub fn draft(j: &Journal, owner: &str, id: &str) -> Result<Value> {
    let (name, _, bytes) = stored(j, owner, id)?;
    Ok(json!({"name":name, "base64":STANDARD.encode(bytes)}))
}

pub fn open(j: &Journal, owner: &str, id: &str) -> Result<Value> {
    let (name, mime, bytes) = stored(j, owner, id)?;
    match mime {
        Some(kind) => Ok(json!({"image":format!("data:{kind};base64,{}",STANDARD.encode(bytes))})),
        None => Ok(json!({"text":excerpt(&name,&bytes)?})),
    }
}

pub async fn save_as((name, _, bytes): (String, Option<String>, Vec<u8>)) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(path) = rfd::FileDialog::new()
            .set_title("Guardar una copia del adjunto")
            .set_file_name(name)
            .save_file()
        {
            std::fs::write(path, bytes).map_err(err)?;
        }
        Ok(Value::Null)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn upload(name: &str, bytes: &[u8]) -> Upload {
        Upload {
            name: name.into(),
            base64: STANDARD.encode(bytes),
        }
    }

    #[test]
    fn reopen_attachments_offline_scoped_to_the_senders_account() {
        let dir = std::env::temp_dir().join(uid());
        let png = png_url(&DynamicImage::new_rgb8(8, 8)).unwrap();
        let bytes = STANDARD.decode(png.split_once(',').unwrap().1).unwrap();
        let files = prepare(vec![
            upload("captura.png", &bytes),
            upload("brief.txt", b"Tarea de ejemplo"),
        ])
        .unwrap();
        let id = files[0].id.clone();
        let document = files[1].id.clone();
        {
            let mut j = Journal::open(&dir).unwrap();
            append(
                &mut j,
                "pruebas",
                "turno",
                "Armame una checklist",
                &files,
                json!({"contextLabel":"Atlas","context":{"page":"Editor","checklistId":"atlas"}}),
            )
            .unwrap();
            let row = &j.history("pruebas", i64::MAX).unwrap()[0];
            assert_eq!(row["preview"]["attachments"][0]["id"], id);
            assert_eq!(row["preview"]["contextLabel"], "Atlas");
            assert_eq!(row["preview"]["context"]["checklistId"], "atlas");
            assert_eq!(
                draft(&j, "pruebas", &document).unwrap()["base64"],
                STANDARD.encode("Tarea de ejemplo")
            );
            assert!(draft(&j, "otra", &document).is_err());
            assert!(requires_vision(&files));
            let parts = model_input(files, "Armame una checklist").unwrap();
            assert_eq!(parts[0]["text"], "Armame una checklist");
            assert_eq!(parts[2]["type"], "input_image");
            assert!(parts[3]["text"]
                .as_str()
                .unwrap()
                .contains("Tarea de ejemplo"));
            assert!(!j
                .context("pruebas")
                .unwrap()
                .iter()
                .any(|v| v.to_string().contains("base64")));
        }
        {
            let j = Journal::open(&dir).unwrap();
            assert_eq!(open(&j, "pruebas", &id).unwrap()["image"], png);
            assert_eq!(
                open(&j, "pruebas", &document).unwrap()["text"],
                "Tarea de ejemplo"
            );
            assert!(open(&j, "otra", &id).is_err());
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn shared_document_reader_and_raster_formats_match_the_composer() {
        let dir = std::env::temp_dir().join(uid());
        let connector = pulso::pulso_files::FileConnector::open(&dir.join("account")).unwrap();
        let folder = connector.sample_folder().unwrap();
        for (name, expected) in [
            ("Notas.md", "Taller Horizonte"),
            ("Gastos.csv", "Papel de muestra"),
            ("Propuesta.docx", "Propuesta ficticia"),
            ("Presupuesto.xlsx", "A2 · Papel"),
            ("Lectura.pdf", "Página 1"),
        ] {
            let files = prepare(vec![upload(name, &fs::read(folder.join(name)).unwrap())]).unwrap();
            assert!(!requires_vision(&files));
            let parts = model_input(files, "Leelo").unwrap();
            assert!(
                parts[1]["text"].as_str().unwrap().contains(expected),
                "{name}"
            );
        }
        for (name, format) in [
            ("foto.jpg", ImageFormat::Jpeg),
            ("captura.webp", ImageFormat::WebP),
        ] {
            let mut encoded = Cursor::new(Vec::new());
            DynamicImage::new_rgb8(3, 4)
                .write_to(&mut encoded, format)
                .unwrap();
            let files = prepare(vec![upload(name, encoded.get_ref())]).unwrap();
            assert!(requires_vision(&files));
            assert_eq!(files[0].parts[1]["type"], "input_image");
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_bad_files_and_rolls_back_an_incomplete_turn() {
        assert!(prepare(vec![upload("captura.png", b"esto no es una imagen")]).is_err());
        assert!(prepare(vec![upload("../nota.txt", b"Privado")]).is_err());
        assert!(prepare((0..5).map(|_| upload("extra.txt", b"X")).collect()).is_err());
        assert_eq!(
            excerpt("datos.csv", b"mes,cuota\nabril,25000\n").unwrap(),
            "mes\tcuota\nabril\t25000"
        );
        let dir = std::env::temp_dir().join(uid());
        {
            let mut j = Journal::open(&dir).unwrap();
            let files = prepare(vec![
                upload("nota.txt", b"Ejemplo"),
                upload("fallo.txt", b"Ejemplo"),
            ])
            .unwrap();
            j.0.execute_batch(
                "CREATE TRIGGER fail_attachment BEFORE INSERT ON message_attachments
                WHEN new.name='fallo.txt' BEGIN SELECT raise(abort,'fallo ficticio'); END;",
            )
            .unwrap();
            assert!(append(&mut j, "pruebas", "reintento", "Leelo", &files, Value::Null).is_err());
            assert!(j.history("pruebas", i64::MAX).unwrap().is_empty());
            assert!(stored(&j, "pruebas", &files[0].id).is_err());
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
