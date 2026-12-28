use encoding_rs::{UTF_16BE, UTF_16LE, WINDOWS_1252};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read, Write},
};
use xmltree::{Element, XMLNode};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

pub(super) type Result<T> = std::result::Result<T, String>;
pub(super) const MAX_FILE: usize = 16 * 1024 * 1024;
const MAX_PACKAGE: usize = 64 * 1024 * 1024;
const MAX_TEXT: usize = 400_000;
const W_NS: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const S_NS: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
type Package = BTreeMap<String, Vec<u8>>;

pub(super) fn string<'a>(args: &'a Value, name: &str) -> Result<&'a str> {
    args.get(name)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("Falta el campo de texto «{name}»."))
}
fn array<'a>(args: &'a Value, name: &str) -> Result<&'a Vec<Value>> {
    args.get(name)
        .and_then(Value::as_array)
        .ok_or_else(|| format!("Falta la lista «{name}»."))
}
fn number(args: &Value, name: &str) -> Result<usize> {
    args.get(name)
        .and_then(Value::as_u64)
        .and_then(|n| usize::try_from(n).ok())
        .ok_or_else(|| format!("El índice «{name}» no es válido."))
}
pub(super) fn extension(path: &str) -> Result<String> {
    let extension = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match extension.as_str() {
        "txt" | "md" | "markdown" | "csv" | "docx" | "xlsx" | "pdf" => Ok(extension),
        _ => Err("El formato no está disponible. Usá TXT, Markdown, CSV, DOCX, XLSX o PDF.".into()),
    }
}

struct TextFile {
    text: String,
    encoding: &'static str,
    bom: bool,
}
fn decode(bytes: &[u8]) -> Result<TextFile> {
    let (encoding, content, bom) = if bytes.starts_with(&[0xff, 0xfe]) {
        ("utf-16le", &bytes[2..], true)
    } else if bytes.starts_with(&[0xfe, 0xff]) {
        ("utf-16be", &bytes[2..], true)
    } else if bytes.starts_with(&[0xef, 0xbb, 0xbf]) {
        ("utf-8", &bytes[3..], true)
    } else if std::str::from_utf8(bytes).is_ok() {
        ("utf-8", bytes, false)
    } else {
        ("windows-1252", bytes, false)
    };
    let text = match encoding {
        "utf-8" => std::str::from_utf8(content)
            .map_err(|_| "El texto UTF-8 está dañado.")?
            .to_string(),
        _ => {
            let decoder = match encoding {
                "utf-16le" => UTF_16LE,
                "utf-16be" => UTF_16BE,
                _ => WINDOWS_1252,
            };
            let (text, had_errors) = decoder.decode_without_bom_handling(content);
            if had_errors {
                return Err("No se pudo leer la codificación del texto.".into());
            }
            text.into_owned()
        }
    };
    if text.contains('\0') {
        return Err("El archivo contiene datos binarios.".into());
    }
    Ok(TextFile {
        text,
        encoding,
        bom,
    })
}
fn encode(text: &str, original: Option<&TextFile>, encoding: Option<&str>) -> Result<Vec<u8>> {
    let encoding = original.map(|o| o.encoding).or(encoding).unwrap_or("utf-8");
    let bom = original.is_some_and(|o| o.bom) || matches!(encoding, "utf-16le" | "utf-16be");
    let mut bytes = Vec::new();
    match encoding {
        "utf-8" => {
            if bom {
                bytes.extend([0xef, 0xbb, 0xbf]);
            }
            bytes.extend(text.as_bytes());
        }
        "utf-16le" | "utf-16be" => {
            let little = encoding == "utf-16le";
            if bom {
                bytes.extend(if little { [0xff, 0xfe] } else { [0xfe, 0xff] });
            }
            for unit in text.encode_utf16() {
                bytes.extend(if little {
                    unit.to_le_bytes()
                } else {
                    unit.to_be_bytes()
                });
            }
        }
        "windows-1252" => {
            let (value, _, errors) = WINDOWS_1252.encode(text);
            if errors {
                return Err(
                    "El texto nuevo incluye caracteres incompatibles con Windows-1252.".into(),
                );
            }
            bytes.extend(value.iter());
        }
        _ => return Err("Codificación no admitida.".into()),
    }
    Ok(bytes)
}
fn csv_rows(text: &str, delimiter: u8) -> Result<Vec<Vec<String>>> {
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .has_headers(false)
        .flexible(true)
        .from_reader(text.as_bytes());
    let mut rows = Vec::new();
    for record in reader.records() {
        if rows.len() >= 20000 {
            return Err("La planilla supera 20.000 filas por operación.".into());
        }
        let row = record.map_err(|e| format!("CSV inválido: {e}"))?;
        if row.len() > 256 {
            return Err("La planilla supera 256 columnas.".into());
        }
        rows.push(row.iter().map(str::to_string).collect());
    }
    Ok(rows)
}
fn delimiter(text: &str) -> u8 {
    let mut best = (b',', 0);
    for &candidate in b",;\t|" {
        let rows = csv_rows(text, candidate).unwrap_or_default();
        let columns = rows.first().map_or(0, Vec::len);
        if columns > 1 && columns > best.1 && rows.iter().take(20).all(|r| r.len() == columns) {
            best = (candidate, columns);
        }
    }
    best.0
}
fn rows_value(value: &Value) -> Result<Vec<Vec<String>>> {
    let rows = value.as_array().ok_or("Se esperaba una tabla de filas.")?;
    if rows.len() > 20000 {
        return Err("La tabla supera 20.000 filas.".into());
    }
    rows.iter()
        .map(|row| {
            let cells = row.as_array().ok_or("Cada fila debe ser una lista.")?;
            if cells.len() > 256 {
                return Err("La tabla supera 256 columnas.".into());
            }
            cells
                .iter()
                .map(|v| match v {
                    Value::String(s) => Ok(s.clone()),
                    Value::Number(n) => Ok(n.to_string()),
                    Value::Bool(b) => Ok(b.to_string()),
                    Value::Null => Ok(String::new()),
                    _ => Err("Una celda debe ser texto, número o booleano.".into()),
                })
                .collect()
        })
        .collect()
}

pub(super) fn inspect(path: &str, bytes: &[u8]) -> Result<Value> {
    if bytes.len() > MAX_FILE {
        return Err("El archivo supera 16 MB.".into());
    }
    let kind = extension(path)?;
    match kind.as_str() {
        "txt" | "md" | "markdown" => {
            let file = decode(bytes)?;
            let truncated = file.text.chars().count() > MAX_TEXT;
            Ok(
                json!({"format":kind,"encoding":file.encoding,"text":file.text.chars().take(MAX_TEXT).collect::<String>(),"truncated":truncated}),
            )
        }
        "csv" => {
            let file = decode(bytes)?;
            let sep = delimiter(&file.text);
            let rows = csv_rows(&file.text, sep)?;
            let total = rows.len();
            Ok(
                json!({"format":"csv","encoding":file.encoding,"delimiter":char::from(sep).to_string(),"rows":rows.into_iter().take(1000).collect::<Vec<_>>(),"rowCount":total,"truncated":total>1000}),
            )
        }
        "docx" => inspect_docx(&unpack(bytes)?),
        "xlsx" => inspect_xlsx(&unpack(bytes)?),
        "pdf" => inspect_pdf(bytes),
        _ => unreachable!(),
    }
}

pub(super) fn transform(
    tool: &str,
    path: &str,
    original: Option<&[u8]>,
    args: &Value,
) -> Result<Vec<u8>> {
    if serde_json::to_vec(args).map_err(|e| e.to_string())?.len() > MAX_FILE {
        return Err("El contenido propuesto supera 16 MB.".into());
    }
    if args
        .get("operations")
        .and_then(Value::as_array)
        .is_some_and(|ops| ops.is_empty() || ops.len() > 100)
    {
        return Err("Prepará entre 1 y 100 operaciones por archivo.".into());
    }
    let kind = extension(path)?;
    let result = match tool {
        "files_write_text" if matches!(kind.as_str(), "txt" | "md" | "markdown") => {
            let old = original.map(decode).transpose()?;
            let mut text = string(args, "text")?.to_string();
            if old.as_ref().is_some_and(|t| t.text.contains("\r\n")) {
                text = text.replace("\r\n", "\n").replace('\n', "\r\n");
            }
            encode(
                &text,
                old.as_ref(),
                args.get("encoding").and_then(Value::as_str),
            )?
        }
        "files_edit_text" if matches!(kind.as_str(), "txt" | "md" | "markdown") => {
            let old = decode(original.ok_or("El archivo que querés editar no existe.")?)?;
            let from = string(args, "find")?;
            let to = string(args, "replace")?;
            if from.is_empty() || old.text.matches(from).count() != 1 {
                return Err("El texto a reemplazar debe aparecer exactamente una vez. Leé el archivo actualizado.".into());
            }
            encode(&old.text.replacen(from, to, 1), Some(&old), None)?
        }
        "files_write_csv" if kind == "csv" => {
            let old = original.map(decode).transpose()?;
            let sep = match &old {
                Some(o) => delimiter(&o.text),
                None => match args.get("delimiter").and_then(Value::as_str).unwrap_or(",") {
                    ";" => b';',
                    "," => b',',
                    "\t" => b'\t',
                    "|" => b'|',
                    _ => return Err("Delimitador CSV no admitido.".into()),
                },
            };
            let rows = rows_value(args.get("rows").ok_or("Faltan las filas.")?)?;
            let crlf = old.as_ref().is_none_or(|o| o.text.contains("\r\n"));
            let mut writer = csv::WriterBuilder::new()
                .delimiter(sep)
                .terminator(if crlf {
                    csv::Terminator::CRLF
                } else {
                    csv::Terminator::Any(b'\n')
                })
                .from_writer(Vec::new());
            for row in rows {
                writer.write_record(row).map_err(|e| e.to_string())?;
            }
            let raw = writer.into_inner().map_err(|e| e.to_string())?;
            encode(
                std::str::from_utf8(&raw).map_err(|e| e.to_string())?,
                old.as_ref(),
                args.get("encoding").and_then(Value::as_str),
            )?
        }
        "files_write_docx" if kind == "docx" => edit_docx(original, args)?,
        "files_write_xlsx" if kind == "xlsx" => edit_xlsx(original, args)?,
        _ => {
            return Err(
                "La herramienta no coincide con el formato. Los PDF se abren sólo para lectura."
                    .into(),
            )
        }
    };
    if result.len() > MAX_FILE {
        return Err("El resultado supera 16 MB.".into());
    }
    inspect(path, &result)?;
    Ok(result)
}

fn unpack(bytes: &[u8]) -> Result<Package> {
    let mut zip = ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| "El documento no es un paquete Office válido.")?;
    if zip.len() > 2048 {
        return Err("El documento contiene demasiadas partes.".into());
    }
    let mut package = BTreeMap::new();
    let mut total = 0;
    for i in 0..zip.len() {
        let mut file = zip.by_index(i).map_err(|e| e.to_string())?;
        if file.is_dir() {
            continue;
        }
        let name = file.name().to_string();
        if name.contains("..")
            || name.starts_with('/')
            || name.contains('\\')
            || file.enclosed_name().is_none()
        {
            return Err("El documento contiene rutas internas no admitidas.".into());
        }
        if file.size() > MAX_PACKAGE as u64 || file.size() > file.compressed_size().max(1024) * 500
        {
            return Err("Una parte comprimida supera el límite de tamaño.".into());
        }
        let mut value = Vec::new();
        file.by_ref()
            .take(MAX_PACKAGE as u64 + 1)
            .read_to_end(&mut value)
            .map_err(|e| e.to_string())?;
        total += value.len();
        if total > MAX_PACKAGE {
            return Err("El documento expandido supera 64 MB.".into());
        }
        if package.insert(name, value).is_some() {
            return Err("El documento repite una parte interna.".into());
        }
    }
    Ok(package)
}
fn pack(package: Package) -> Result<Vec<u8>> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in package {
        zip.start_file(
            name,
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated),
        )
        .map_err(|e| e.to_string())?;
        zip.write_all(&bytes).map_err(|e| e.to_string())?;
    }
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}
fn xml(bytes: &[u8]) -> Result<Element> {
    let content = std::str::from_utf8(bytes).map_err(|_| "La parte XML no está en UTF-8.")?;
    if content.contains("<!DOCTYPE") || content.contains("<!ENTITY") {
        return Err("El documento declara entidades XML externas.".into());
    }
    // xmltree's default reader discards attribute prefixes. Preserve qualified
    // names here so r:id relationships, w:val styles and xml:space round-trip.
    use xml::reader::{ParserConfig, XmlEvent};
    let parser = ParserConfig::new()
        .trim_whitespace(false)
        .whitespace_to_characters(true)
        .create_reader(bytes);
    let mut stack: Vec<Element> = Vec::new();
    let mut root = None;
    for event in parser {
        match event.map_err(|e| format!("XML inválido: {e}"))? {
            XmlEvent::StartElement {
                name,
                attributes,
                namespace,
            } => {
                if stack.len() > 128 {
                    return Err("El XML supera 128 niveles.".into());
                }
                let mut el = element(&name.local_name);
                el.prefix = name.prefix;
                el.namespace = name.namespace;
                el.namespaces = Some(namespace);
                for attr in attributes {
                    let key = attr
                        .name
                        .prefix
                        .map(|p| format!("{p}:{}", attr.name.local_name))
                        .unwrap_or(attr.name.local_name);
                    el.attributes.insert(key, attr.value);
                }
                stack.push(el);
            }
            XmlEvent::EndElement { .. } => {
                let el = stack.pop().ok_or("XML desequilibrado.")?;
                if let Some(parent) = stack.last_mut() {
                    parent.children.push(XMLNode::Element(el));
                } else if root.replace(el).is_some() {
                    return Err("XML con más de una raíz.".into());
                }
            }
            XmlEvent::Characters(value) | XmlEvent::Whitespace(value) => {
                if let Some(el) = stack.last_mut() {
                    el.children.push(XMLNode::Text(value));
                }
            }
            XmlEvent::CData(value) => {
                if let Some(el) = stack.last_mut() {
                    el.children.push(XMLNode::CData(value));
                }
            }
            XmlEvent::Comment(value) => {
                if let Some(el) = stack.last_mut() {
                    el.children.push(XMLNode::Comment(value));
                }
            }
            XmlEvent::ProcessingInstruction { name, data } => {
                if let Some(el) = stack.last_mut() {
                    el.children.push(XMLNode::ProcessingInstruction(name, data));
                }
            }
            _ => (),
        }
    }
    root.ok_or_else(|| "El XML está vacío.".into())
}
fn part(package: &Package, name: &str) -> Result<Element> {
    xml(package
        .get(name)
        .ok_or_else(|| format!("Falta la parte {name}."))?)
}
fn set_part(package: &mut Package, name: &str, value: &Element) -> Result<()> {
    let mut bytes = Vec::new();
    value.write(&mut bytes).map_err(|e| e.to_string())?;
    package.insert(name.into(), bytes);
    Ok(())
}
fn element(name: &str) -> Element {
    Element::new(name)
}
fn child<'a>(parent: &'a mut Element, name: &str) -> &'a mut Element {
    if parent.get_child(name).is_none() {
        parent.children.push(XMLNode::Element(element(name)));
    }
    parent.get_mut_child(name).unwrap()
}
fn text(el: &Element) -> String {
    let mut output = String::new();
    for node in &el.children {
        match node {
            XMLNode::Text(t) | XMLNode::CData(t) => output.push_str(t),
            XMLNode::Element(e) if e.name == "tab" => output.push('\t'),
            XMLNode::Element(e) if e.name == "br" => output.push('\n'),
            XMLNode::Element(e) => output.push_str(&text(e)),
            _ => (),
        }
    }
    output
}
fn children<'a>(el: &'a Element, name: &'a str) -> impl Iterator<Item = &'a Element> {
    el.children
        .iter()
        .filter_map(XMLNode::as_element)
        .filter(move |e| e.name == name)
}
fn safe_edit_package(package: &Package) -> Result<()> {
    if package
        .keys()
        .any(|k| k.starts_with("_xmlsignatures/") || k.to_ascii_lowercase().contains("vbaproject"))
    {
        return Err(
            "La edición de documentos firmados o con macros requiere otra aplicación.".into(),
        );
    }
    Ok(())
}

fn word_el(name: &str) -> Element {
    let mut el = element(name);
    el.prefix = Some("w".into());
    el.namespace = Some(W_NS.into());
    el
}
fn paragraph(value: &str, heading: Option<u64>) -> Element {
    let mut p = word_el("p");
    if let Some(level) = heading {
        let mut prop = word_el("pPr");
        let mut style = word_el("pStyle");
        style
            .attributes
            .insert("w:val".into(), format!("Heading{level}"));
        prop.children.push(XMLNode::Element(style));
        p.children.push(XMLNode::Element(prop));
    }
    let mut run = word_el("r");
    let normalized = value.replace("\r\n", "\n").replace('\r', "\n");
    for (line_index, line) in normalized.split('\n').enumerate() {
        if line_index > 0 {
            run.children.push(XMLNode::Element(word_el("br")));
        }
        for (part_index, part) in line.split('\t').enumerate() {
            if part_index > 0 {
                run.children.push(XMLNode::Element(word_el("tab")));
            }
            let mut t = word_el("t");
            t.attributes.insert("xml:space".into(), "preserve".into());
            t.children.push(XMLNode::Text(part.into()));
            run.children.push(XMLNode::Element(t));
        }
    }
    p.children.push(XMLNode::Element(run));
    p
}
fn table(rows: Vec<Vec<String>>) -> Element {
    let mut tbl = word_el("tbl");
    let mut props = word_el("tblPr");
    let mut borders = word_el("tblBorders");
    for side in ["top", "left", "bottom", "right", "insideH", "insideV"] {
        let mut edge = word_el(side);
        edge.attributes.insert("w:val".into(), "single".into());
        edge.attributes.insert("w:sz".into(), "4".into());
        borders.children.push(XMLNode::Element(edge));
    }
    props.children.push(XMLNode::Element(borders));
    tbl.children.push(XMLNode::Element(props));
    let mut grid = word_el("tblGrid");
    for _ in 0..rows.iter().map(Vec::len).max().unwrap_or(0) {
        let mut col = word_el("gridCol");
        col.attributes.insert("w:w".into(), "2400".into());
        grid.children.push(XMLNode::Element(col));
    }
    tbl.children.push(XMLNode::Element(grid));
    for row in rows {
        let mut tr = word_el("tr");
        for value in row {
            let mut tc = word_el("tc");
            tc.children.push(XMLNode::Element(paragraph(&value, None)));
            tr.children.push(XMLNode::Element(tc));
        }
        tbl.children.push(XMLNode::Element(tr));
    }
    tbl
}
fn inspect_docx(package: &Package) -> Result<Value> {
    let doc = part(package, "word/document.xml")?;
    let body = doc
        .get_child("body")
        .ok_or("No se encontró el contenido del documento.")?;
    let mut blocks = Vec::new();
    for el in body
        .children
        .iter()
        .filter_map(XMLNode::as_element)
        .filter(|e| e.name != "sectPr")
    {
        let index = blocks.len();
        let value = if el.name == "tbl" {
            let rows: Vec<Vec<String>> = children(el, "tr")
                .map(|r| children(r, "tc").map(text).collect())
                .collect();
            json!({"index":index,"kind":"table","rows":rows})
        } else {
            json!({"index":index,"kind":if el.name=="p" {"paragraph"}else{"other"},"text":text(el)})
        };
        blocks.push(value);
        if blocks.len() > 10000 {
            return Err("El documento supera 10.000 bloques.".into());
        }
    }
    Ok(
        json!({"format":"docx","blocks":blocks,"notice":"La vista previa muestra el contenido de texto y las tablas del cuerpo."}),
    )
}
fn base_package(main: &str, content_type: &str, root: &str, namespace: &str) -> Package {
    BTreeMap::from([
        ("[Content_Types].xml".into(),format!(r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/{main}" ContentType="{content_type}"/></Types>"#).into_bytes()),
        ("_rels/.rels".into(),format!(r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="{main}"/></Relationships>"#).into_bytes()),
        (main.into(),format!(r#"<{root} xmlns="{namespace}" xmlns:w="{W_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>"#).into_bytes()),
    ])
}
fn edit_docx(original: Option<&[u8]>, args: &Value) -> Result<Vec<u8>> {
    let mut package = match original {
        Some(b) => unpack(b)?,
        None => base_package(
            "word/document.xml",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
            "w:document",
            W_NS,
        ),
    };
    if original.is_none() {
        let mut styles = format!(
            r#"<w:styles xmlns:w="{W_NS}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>"#
        );
        for level in 1..=6 {
            styles.push_str(&format!(r#"<w:style w:type="paragraph" w:styleId="Heading{level}"><w:name w:val="heading {level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="{}"/></w:pPr><w:rPr><w:b/><w:sz w:val="{}"/></w:rPr></w:style>"#, level - 1, 36 - level * 2));
        }
        styles.push_str("</w:styles>");
        package.insert("word/styles.xml".into(), styles.into_bytes());
        package.insert("word/_rels/document.xml.rels".into(),br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="pulsoStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"#.to_vec());
        let mut types = part(&package, "[Content_Types].xml")?;
        let mut entry = element("Override");
        entry.attributes.extend([
            ("PartName".into(), "/word/styles.xml".into()),
            (
                "ContentType".into(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml".into(),
            ),
        ]);
        types.children.push(XMLNode::Element(entry));
        set_part(&mut package, "[Content_Types].xml", &types)?;
    }
    safe_edit_package(&package)?;
    let mut doc = part(&package, "word/document.xml")?;
    let mut namespaces = doc
        .namespaces
        .take()
        .unwrap_or_else(xmltree::Namespace::empty);
    namespaces.put("w", W_NS);
    doc.namespaces = Some(namespaces);
    let body = child(&mut doc, "body");
    for op in array(args, "operations")? {
        let indexes: Vec<usize> = body
            .children
            .iter()
            .enumerate()
            .filter(|(_, n)| n.as_element().is_some_and(|e| e.name != "sectPr"))
            .map(|(i, _)| i)
            .collect();
        let index = op
            .get("index")
            .and_then(Value::as_u64)
            .unwrap_or(indexes.len() as u64) as usize;
        let actual = if index == indexes.len() {
            body.children
                .iter()
                .position(|n| n.as_element().is_some_and(|e| e.name == "sectPr"))
                .unwrap_or(body.children.len())
        } else {
            *indexes
                .get(index)
                .ok_or("El bloque de Word ya no existe.")?
        };
        match string(op, "op")? {
            "insert_paragraph" => {
                let level = op.get("heading").and_then(Value::as_u64);
                if level.is_some_and(|n| !(1..=6).contains(&n)) {
                    return Err("El nivel de título debe estar entre 1 y 6.".into());
                }
                body.children.insert(
                    actual,
                    XMLNode::Element(paragraph(string(op, "text")?, level)),
                );
            }
            "replace_paragraph" => {
                let target = body
                    .children
                    .get_mut(actual)
                    .and_then(XMLNode::as_mut_element)
                    .filter(|e| e.name == "p")
                    .ok_or("El bloque elegido no es un párrafo.")?;
                let replacement = paragraph(string(op, "text")?, None);
                target
                    .children
                    .retain(|n| n.as_element().is_some_and(|e| e.name == "pPr"));
                target.children.extend(replacement.children);
            }
            "insert_table" => {
                let rows = rows_value(op.get("rows").ok_or("Faltan filas de la tabla.")?)?;
                if rows.is_empty()
                    || rows[0].is_empty()
                    || rows.iter().any(|row| row.len() != rows[0].len())
                {
                    return Err(
                        "La tabla necesita filas no vacías con la misma cantidad de columnas."
                            .into(),
                    );
                }
                body.children.insert(actual, XMLNode::Element(table(rows)));
            }
            "set_table_cell" => {
                let tbl = body
                    .children
                    .get_mut(actual)
                    .and_then(XMLNode::as_mut_element)
                    .filter(|e| e.name == "tbl")
                    .ok_or("El bloque elegido no es una tabla.")?;
                let row = tbl
                    .children
                    .iter_mut()
                    .filter_map(XMLNode::as_mut_element)
                    .filter(|e| e.name == "tr")
                    .nth(number(op, "row")?)
                    .ok_or("La fila de Word no existe.")?;
                let cell = row
                    .children
                    .iter_mut()
                    .filter_map(XMLNode::as_mut_element)
                    .filter(|e| e.name == "tc")
                    .nth(number(op, "column")?)
                    .ok_or("La celda de Word no existe.")?;
                cell.children
                    .retain(|n| n.as_element().is_some_and(|e| e.name == "tcPr"));
                cell.children
                    .push(XMLNode::Element(paragraph(string(op, "text")?, None)));
            }
            "move_blocks" => {
                let count = number(op, "count")?;
                let to = number(op, "to")?;
                if count == 0
                    || count > indexes.len().saturating_sub(index)
                    || to > indexes.len()
                    || (to > index && to < index + count)
                {
                    return Err("El rango a mover no es válido.".into());
                }
                let mut nodes = Vec::new();
                for i in indexes[index..index + count].iter().rev() {
                    nodes.push(body.children.remove(*i));
                }
                nodes.reverse();
                let remaining: Vec<usize> = body
                    .children
                    .iter()
                    .enumerate()
                    .filter(|(_, n)| n.as_element().is_some_and(|e| e.name != "sectPr"))
                    .map(|(i, _)| i)
                    .collect();
                let target = if to >= index + count { to - count } else { to };
                let offset = remaining.get(target).copied().unwrap_or_else(|| {
                    body.children
                        .iter()
                        .position(|n| n.as_element().is_some_and(|e| e.name == "sectPr"))
                        .unwrap_or(body.children.len())
                });
                body.children.splice(offset..offset, nodes);
            }
            _ => return Err("Operación de Word no admitida.".into()),
        }
    }
    set_part(&mut package, "word/document.xml", &doc)?;
    pack(package)
}

fn inspect_pdf(bytes: &[u8]) -> Result<Value> {
    let doc =
        lopdf::Document::load_mem(bytes).map_err(|e| format!("No se pudo abrir el PDF: {e}"))?;
    if doc.is_encrypted() {
        return Err("El PDF está protegido por contraseña.".into());
    }
    let all = doc.get_pages();
    if all.len() > 500 {
        return Err("El PDF supera 500 páginas.".into());
    }
    let mut pages = Vec::new();
    let mut size = 0;
    for number in all.keys() {
        let content = doc
            .extract_text(&[*number])
            .map_err(|e| format!("No se pudo leer la página {number}: {e}"))?;
        size += content.len();
        if size > MAX_TEXT {
            return Err("El texto del PDF supera el límite de lectura.".into());
        }
        pages.push(json!({"page":number,"text":content,"needsOcr":content.trim().is_empty()}));
    }
    Ok(
        json!({"format":"pdf","pages":pages,"readOnly":true,"notice":"Las páginas sin texto extraíble necesitan OCR. Pulso no ejecuta OCR ni modifica PDF."}),
    )
}

fn col_number(value: &str) -> Result<u32> {
    let mut result = 0u32;
    for c in value.bytes() {
        if !c.is_ascii_uppercase() {
            return Err("Referencia de celda no válida.".into());
        }
        result = result
            .checked_mul(26)
            .and_then(|n| n.checked_add((c - b'A' + 1) as u32))
            .ok_or("Columna fuera de rango.")?;
    }
    if result == 0 || result > 16384 {
        return Err("Columna fuera de rango.".into());
    }
    Ok(result)
}
fn cell_ref(value: &str) -> Result<(u32, u32)> {
    let split = value
        .bytes()
        .position(|c| c.is_ascii_digit())
        .ok_or("Referencia de celda no válida.")?;
    let col = col_number(&value[..split])?;
    let row = value[split..]
        .parse::<u32>()
        .map_err(|_| "Fila fuera de rango.")?;
    if row == 0 || row > 1_048_576 {
        return Err("Fila fuera de rango.".into());
    }
    Ok((col, row))
}
fn col_name(mut col: u32) -> String {
    let mut result = String::new();
    while col > 0 {
        col -= 1;
        result.insert(0, (b'A' + (col % 26) as u8) as char);
        col /= 26;
    }
    result
}
fn sheets(package: &Package) -> Result<Vec<(String, String)>> {
    let workbook = part(package, "xl/workbook.xml")?;
    let relationships = part(package, "xl/_rels/workbook.xml.rels")?;
    let mut result = Vec::new();
    for sheet in children(
        workbook
            .get_child("sheets")
            .ok_or("El libro no tiene hojas.")?,
        "sheet",
    ) {
        let id = sheet
            .attributes
            .get("r:id")
            .or_else(|| sheet.attributes.get("id"))
            .ok_or("La hoja no tiene relación.")?;
        let relation = children(&relationships, "Relationship")
            .find(|r| r.attributes.get("Id") == Some(id))
            .ok_or("Falta el vínculo de la hoja.")?;
        if relation
            .attributes
            .get("TargetMode")
            .is_some_and(|s| s == "External")
        {
            return Err("La hoja referencia contenido externo.".into());
        }
        let target = relation
            .attributes
            .get("Target")
            .ok_or("Falta la ubicación de la hoja.")?;
        if target.contains("..") || target.contains('\\') {
            return Err("Ruta de hoja no admitida.".into());
        }
        let path = if target.starts_with('/') {
            target.trim_start_matches('/').into()
        } else {
            format!("xl/{target}")
        };
        result.push((
            sheet
                .attributes
                .get("name")
                .cloned()
                .ok_or("La hoja no tiene nombre.")?,
            path,
        ));
    }
    Ok(result)
}
fn inspect_xlsx(package: &Package) -> Result<Value> {
    let strings = package
        .get("xl/sharedStrings.xml")
        .map(|b| xml(b).map(|el| children(&el, "si").map(text).collect::<Vec<_>>()))
        .transpose()?
        .unwrap_or_default();
    let mut result = Vec::new();
    for (name, path) in sheets(package)? {
        let sheet = part(package, &path)?;
        let mut cells = Vec::new();
        if let Some(data) = sheet.get_child("sheetData") {
            for row in children(data, "row") {
                for cell in children(row, "c") {
                    let reference = cell
                        .attributes
                        .get("r")
                        .ok_or("Hay una celda sin referencia.")?;
                    cell_ref(reference)?;
                    let raw = cell.get_child("v").map(text).unwrap_or_default();
                    let value = match cell.attributes.get("t").map(String::as_str) {
                        Some("s") => json!(strings
                            .get(
                                raw.parse::<usize>()
                                    .map_err(|_| "Índice de texto inválido.")?
                            )
                            .ok_or("Falta el texto de una celda.")?),
                        Some("inlineStr") => {
                            json!(cell.get_child("is").map(text).unwrap_or_default())
                        }
                        Some("b") => json!(raw == "1"),
                        _ => raw
                            .parse::<f64>()
                            .ok()
                            .filter(|v| v.is_finite())
                            .map(|n| json!(n))
                            .unwrap_or(json!(raw)),
                    };
                    cells.push(json!({"cell":reference,"value":value,"formula":cell.get_child("f").map(text)}));
                    if cells.len() > 20000 {
                        return Err("La hoja supera 20.000 celdas por lectura.".into());
                    }
                }
            }
        }
        result.push(json!({"name":name,"cells":cells}));
    }
    Ok(
        json!({"format":"xlsx","sheets":result,"notice":"Las fórmulas se conservan. Excel recalcula los resultados al abrir el archivo."}),
    )
}
fn namespace_el(name: &str) -> Element {
    let mut el = element(name);
    el.namespace = Some(S_NS.into());
    el
}
fn sheet_name(name: &str) -> bool {
    !name.trim().is_empty()
        && name.chars().count() <= 31
        && !name.starts_with('\'')
        && !name.ends_with('\'')
        && !name.chars().any(|c| "[]:*?/\\".contains(c))
}
fn put_cell(sheet: &mut Element, reference: &str, value: &Value) -> Result<()> {
    let (col, row_num) = cell_ref(reference)?;
    let data = child(sheet, "sheetData");
    let row_index = data.children.iter().position(|n| {
        n.as_element()
            .is_some_and(|r| r.name == "row" && r.attributes.get("r") == Some(&row_num.to_string()))
    });
    let index = match row_index {
        Some(i) => i,
        None => {
            let mut row = namespace_el("row");
            row.attributes.insert("r".into(), row_num.to_string());
            let at = data
                .children
                .iter()
                .position(|n| {
                    n.as_element()
                        .and_then(|e| e.attributes.get("r"))
                        .and_then(|v| v.parse::<u32>().ok())
                        .is_some_and(|n| n > row_num)
                })
                .unwrap_or(data.children.len());
            data.children.insert(at, XMLNode::Element(row));
            at
        }
    };
    let row = data.children[index].as_mut_element().unwrap();
    let at = row.children.iter().position(|n| {
        n.as_element()
            .is_some_and(|c| c.attributes.get("r").is_some_and(|r| r == reference))
    });
    let style = at
        .and_then(|i| row.children[i].as_element())
        .and_then(|c| c.attributes.get("s"))
        .cloned();
    let mut cell = namespace_el("c");
    cell.attributes.insert("r".into(), reference.into());
    if let Some(style) = style {
        cell.attributes.insert("s".into(), style);
    }
    if let Some(formula) = value.get("formula").and_then(Value::as_str) {
        let formula = formula.trim_start_matches('=');
        let upper = formula.to_uppercase();
        if formula.is_empty()
            || formula.len() > 8192
            || formula.contains(['[', ']', '|'])
            || ["WEBSERVICE", "HYPERLINK", "RTD(", "DDE("]
                .iter()
                .any(|s| upper.contains(s))
        {
            return Err("Usá una fórmula local sin vínculos externos ni llamadas de red.".into());
        }
        let mut f = namespace_el("f");
        f.children.push(XMLNode::Text(formula.into()));
        cell.children.push(XMLNode::Element(f));
    } else {
        let value = value.get("value").unwrap_or(value);
        match value {
            Value::Null => (),
            Value::Number(_) | Value::Bool(_) => {
                let raw = if let Some(b) = value.as_bool() {
                    cell.attributes.insert("t".into(), "b".into());
                    if b {
                        "1".into()
                    } else {
                        "0".into()
                    }
                } else {
                    value.to_string()
                };
                let mut v = namespace_el("v");
                v.children.push(XMLNode::Text(raw));
                cell.children.push(XMLNode::Element(v));
            }
            Value::String(s) => {
                cell.attributes.insert("t".into(), "inlineStr".into());
                let mut inline = namespace_el("is");
                let mut t = namespace_el("t");
                t.attributes.insert("xml:space".into(), "preserve".into());
                t.children.push(XMLNode::Text(s.clone()));
                inline.children.push(XMLNode::Element(t));
                cell.children.push(XMLNode::Element(inline));
            }
            _ => return Err("Valor de celda no admitido.".into()),
        }
    }
    if let Some(at) = at {
        row.children[at] = XMLNode::Element(cell);
    } else {
        let insert = row
            .children
            .iter()
            .position(|n| {
                n.as_element()
                    .and_then(|e| e.attributes.get("r"))
                    .and_then(|r| cell_ref(r).ok())
                    .is_some_and(|(c, _)| c > col)
            })
            .unwrap_or(row.children.len());
        row.children.insert(insert, XMLNode::Element(cell));
    }
    sheet
        .children
        .retain(|n| !n.as_element().is_some_and(|e| e.name == "dimension"));
    Ok(())
}
fn edit_xlsx(original: Option<&[u8]>, args: &Value) -> Result<Vec<u8>> {
    let mut package = match original {
        Some(b) => unpack(b)?,
        None => {
            let mut p = base_package(
                "xl/workbook.xml",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
                "workbook",
                S_NS,
            );
            p.insert("xl/_rels/workbook.xml.rels".into(),br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>"#.to_vec());
            p
        }
    };
    safe_edit_package(&package)?;
    for op in array(args, "operations")? {
        let name = string(op, "sheet")?;
        if !sheet_name(name) {
            return Err("El nombre de hoja no es válido.".into());
        }
        let mut workbook = part(&package, "xl/workbook.xml")?;
        child(&mut workbook, "sheets");
        set_part(&mut package, "xl/workbook.xml", &workbook)?;
        let existing = sheets(&package)?;
        match string(op, "op")? {
            "add_sheet" => {
                if existing.iter().any(|(n, _)| n.eq_ignore_ascii_case(name)) {
                    return Err("Ya existe una hoja con ese nombre.".into());
                }
                let mut rels = part(&package, "xl/_rels/workbook.xml.rels")?;
                let mut n = 1;
                while package.contains_key(&format!("xl/worksheets/pulso{n}.xml"))
                    || children(&rels, "Relationship")
                        .any(|r| r.attributes.get("Id") == Some(&format!("pulso{n}")))
                {
                    n += 1;
                }
                let target = format!("worksheets/pulso{n}.xml");
                let id = format!("pulso{n}");
                let mut rel = element("Relationship");
                rel.attributes.extend([("Id".into(),id.clone()),("Type".into(),"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet".into()),("Target".into(),target.clone())]);
                rels.children.push(XMLNode::Element(rel));
                let mut entry = namespace_el("sheet");
                let mut namespaces = xmltree::Namespace::empty();
                namespaces.put(
                    "r",
                    "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
                );
                entry.namespaces = Some(namespaces);
                let max = children(workbook.get_child("sheets").unwrap(), "sheet")
                    .filter_map(|s| s.attributes.get("sheetId")?.parse::<u32>().ok())
                    .max()
                    .unwrap_or(0);
                entry.attributes.extend([
                    ("name".into(), name.into()),
                    (
                        "sheetId".into(),
                        max.checked_add(1)
                            .ok_or("Demasiadas hojas en el libro.")?
                            .to_string(),
                    ),
                    ("r:id".into(), id),
                ]);
                child(&mut workbook, "sheets")
                    .children
                    .push(XMLNode::Element(entry));
                let mut types = part(&package, "[Content_Types].xml")?;
                let mut ty = element("Override");
                ty.attributes.extend([
                    ("PartName".into(), format!("/xl/{target}")),
                    (
                        "ContentType".into(),
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"
                            .into(),
                    ),
                ]);
                types.children.push(XMLNode::Element(ty));
                set_part(&mut package, "[Content_Types].xml", &types)?;
                set_part(&mut package, "xl/_rels/workbook.xml.rels", &rels)?;
                package.insert(
                    format!("xl/{target}"),
                    format!(r#"<worksheet xmlns="{S_NS}"><sheetData/></worksheet>"#).into_bytes(),
                );
            }
            "set_cells" | "set_rows" => {
                let (_, path) = existing
                    .iter()
                    .find(|(n, _)| n == name)
                    .ok_or("La hoja no existe. Agregala primero.")?;
                let mut sheet = part(&package, path)?;
                if string(op, "op")? == "set_cells" {
                    for cell in array(op, "cells")? {
                        put_cell(&mut sheet, string(cell, "cell")?, cell)?;
                    }
                } else {
                    let start = op.get("startRow").and_then(Value::as_u64).unwrap_or(1);
                    let rows = array(op, "rows")?;
                    if start == 0
                        || start > 1_048_576
                        || rows.len() > 20000
                        || start + rows.len() as u64 > 1_048_577
                    {
                        return Err("El rango de filas está fuera de la hoja.".into());
                    }
                    for (i, row) in rows.iter().enumerate() {
                        for (j, value) in row
                            .as_array()
                            .ok_or("Cada fila debe ser una lista.")?
                            .iter()
                            .enumerate()
                        {
                            if j >= 256 || i >= 20000 {
                                return Err("El rango de filas supera el límite.".into());
                            }
                            put_cell(
                                &mut sheet,
                                &format!("{}{}", col_name(j as u32 + 1), start + i as u64),
                                value,
                            )?;
                        }
                    }
                }
                set_part(&mut package, path, &sheet)?;
            }
            "add_table" => add_table(&mut package, &existing, name, op)?,
            _ => return Err("Operación de Excel no admitida.".into()),
        }
        let calc = child(&mut workbook, "calcPr");
        calc.attributes.insert("fullCalcOnLoad".into(), "1".into());
        calc.attributes.insert("forceFullCalc".into(), "1".into());
        set_part(&mut package, "xl/workbook.xml", &workbook)?;
    }
    if sheets(&package)?.is_empty() {
        return Err("El libro necesita al menos una hoja.".into());
    }
    pack(package)
}
fn add_table(
    package: &mut Package,
    existing: &[(String, String)],
    name: &str,
    op: &Value,
) -> Result<()> {
    let (_, path) = existing
        .iter()
        .find(|(n, _)| n == name)
        .ok_or("La hoja no existe.")?;
    let reference = string(op, "range")?;
    let (first, last) = reference
        .split_once(':')
        .ok_or("La tabla necesita un rango A1:B4.")?;
    let (c1, r1) = cell_ref(first)?;
    let (c2, r2) = cell_ref(last)?;
    if c2 < c1 || r2 <= r1 || c2 - c1 >= 256 {
        return Err("El rango de la tabla no es válido.".into());
    }
    let columns = array(op, "columns")?;
    if columns.len() as u32 != c2 - c1 + 1 {
        return Err("La cantidad de títulos no coincide con las columnas.".into());
    }
    let mut names = std::collections::HashSet::new();
    for title in columns {
        let name = title.as_str().ok_or("Los títulos deben ser textos.")?;
        if name.trim().is_empty() || !names.insert(name.to_lowercase()) {
            return Err("La tabla necesita títulos distintos y no vacíos.".into());
        }
    }
    let table_name = string(op, "name")?;
    if table_name.len() > 255
        || matches!(table_name.to_ascii_uppercase().as_str(), "R" | "C")
        || !table_name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        || !table_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
        || cell_ref(table_name).is_ok()
    {
        return Err("Nombre de tabla no válido.".into());
    }
    let mut id = 1u32;
    for (key, bytes) in package
        .iter()
        .filter(|(k, _)| k.starts_with("xl/tables/") && k.ends_with(".xml"))
    {
        let t = xml(bytes)?;
        if t.attributes
            .get("name")
            .is_some_and(|n| n.eq_ignore_ascii_case(table_name))
        {
            return Err("Ya existe una tabla con ese nombre.".into());
        }
        id = id.max(
            t.attributes
                .get("id")
                .and_then(|n| n.parse::<u32>().ok())
                .unwrap_or(0)
                .checked_add(1)
                .ok_or("Demasiadas tablas en el libro.")?,
        );
        let _ = key;
    }
    let target = format!("xl/tables/pulso{id}.xml");
    if package.contains_key(&target) {
        return Err("La tabla nueva ya existe.".into());
    }
    let mut tbl = namespace_el("table");
    let mut namespaces = xmltree::Namespace::empty();
    namespaces.put("", S_NS);
    tbl.namespaces = Some(namespaces);
    tbl.attributes.extend([
        ("id".into(), id.to_string()),
        ("name".into(), table_name.into()),
        ("displayName".into(), table_name.into()),
        ("ref".into(), reference.into()),
        ("totalsRowShown".into(), "0".into()),
    ]);
    let mut autofilter = namespace_el("autoFilter");
    autofilter.attributes.insert("ref".into(), reference.into());
    tbl.children.push(XMLNode::Element(autofilter));
    let mut cols = namespace_el("tableColumns");
    cols.attributes
        .insert("count".into(), columns.len().to_string());
    for (i, title) in columns.iter().enumerate() {
        let mut col = namespace_el("tableColumn");
        col.attributes.extend([
            ("id".into(), (i + 1).to_string()),
            ("name".into(), title.as_str().unwrap().into()),
        ]);
        cols.children.push(XMLNode::Element(col));
    }
    tbl.children.push(XMLNode::Element(cols));
    set_part(package, &target, &tbl)?;
    let filename = path.rsplit('/').next().unwrap();
    let relpath = format!("xl/worksheets/_rels/{filename}.rels");
    let mut rels=match package.get(&relpath){Some(bytes)=>xml(bytes)?,None=>xml(br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>"#)?};
    let rel_id = format!("pulsoTable{id}");
    if children(&rels, "Relationship").any(|r| r.attributes.get("Id") == Some(&rel_id)) {
        return Err("Identificador de tabla duplicado.".into());
    }
    let mut rel = element("Relationship");
    rel.attributes.extend([
        ("Id".into(), rel_id.clone()),
        (
            "Type".into(),
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships/table".into(),
        ),
        ("Target".into(), format!("../tables/pulso{id}.xml")),
    ]);
    rels.children.push(XMLNode::Element(rel));
    set_part(package, &relpath, &rels)?;
    let mut sheet = part(package, path)?;
    let mut namespaces = sheet
        .namespaces
        .take()
        .unwrap_or_else(xmltree::Namespace::empty);
    namespaces.put(
        "r",
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    );
    sheet.namespaces = Some(namespaces);
    for (i, title) in columns.iter().enumerate() {
        put_cell(
            &mut sheet,
            &format!("{}{}", col_name(c1 + i as u32), r1),
            title,
        )?;
    }
    let parts = child(&mut sheet, "tableParts");
    let mut entry = namespace_el("tablePart");
    entry.attributes.insert("r:id".into(), rel_id);
    parts.children.push(XMLNode::Element(entry));
    parts
        .attributes
        .insert("count".into(), parts.children.len().to_string());
    set_part(package, path, &sheet)?;
    let mut types = part(package, "[Content_Types].xml")?;
    let mut ty = element("Override");
    ty.attributes.extend([
        ("PartName".into(), format!("/{target}")),
        (
            "ContentType".into(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml".into(),
        ),
    ]);
    types.children.push(XMLNode::Element(ty));
    set_part(package, "[Content_Types].xml", &types)?;
    Ok(())
}

pub(super) fn preview(path: &str, before: Option<&[u8]>, after: &[u8]) -> Result<Value> {
    let left = before.map(|b| inspect(path, b)).transpose()?;
    let right = inspect(path, after)?;
    let diff = if let Some(new) = right.get("text").and_then(Value::as_str) {
        let old = left
            .as_ref()
            .and_then(|v| v.get("text"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let old_lines: Vec<_> = old.lines().collect();
        let new_lines: Vec<_> = new.lines().collect();
        let prefix = old_lines
            .iter()
            .zip(&new_lines)
            .take_while(|(a, b)| a == b)
            .count();
        let suffix = old_lines[prefix..]
            .iter()
            .rev()
            .zip(new_lines[prefix..].iter().rev())
            .take_while(|(a, b)| a == b)
            .count();
        Some(
            json!({"startLine":prefix+1,"removed":old_lines[prefix..old_lines.len()-suffix].iter().take(500).collect::<Vec<_>>(),"added":new_lines[prefix..new_lines.len()-suffix].iter().take(500).collect::<Vec<_>>(),"truncated":old_lines.len()+new_lines.len()>1000}),
        )
    } else {
        None
    };
    Ok(json!({"before":left,"after":right,"lineDiff":diff}))
}
