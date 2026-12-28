//! Import reads values only. Exports never evaluate user data as formulas.
use serde::Deserialize;
use serde_json::Value;
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, ZipWriter};

pub fn parse_csv(text: &str, delimiter: &str) -> Result<Vec<Vec<String>>, String> {
    if text.len() > 5_242_880 || !matches!(delimiter, "," | ";" | "\t") {
        return Err("Revisá el separador y el tamaño del archivo (5 MB).".into());
    }
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter.as_bytes()[0])
        .flexible(true)
        .has_headers(false)
        .from_reader(text.trim_start_matches('\u{feff}').as_bytes());
    let mut rows = Vec::new();
    for row in reader.records() {
        let r = row.map_err(|e| e.to_string())?;
        if rows.len() >= 2001 || r.len() > 128 {
            return Err("Máximo 2.000 movimientos y 128 columnas por archivo.".into());
        }
        rows.push(r.iter().map(str::to_owned).collect());
    }
    Ok(rows)
}
#[derive(Deserialize)]
pub struct Export {
    pub format: String,
    headers: Vec<String>,
    rows: Vec<Vec<Value>>,
}
type ResultBytes = Result<Vec<u8>, Box<dyn std::error::Error>>;
fn decimal(n: i64, point: char) -> String {
    let u = n.unsigned_abs();
    format!(
        "{}{}{point}{:02}",
        if n < 0 { "-" } else { "" },
        u / 100,
        u % 100
    )
}
fn csv_cell(v: &Value) -> String {
    if let Some(n) = v.as_i64() {
        return decimal(n, ',');
    }
    let s = v.as_str().unwrap_or_default();
    if s.trim_start().starts_with(['=', '+', '-', '@']) || s.starts_with(['\t', '\n', '\r']) {
        format!("'{s}")
    } else {
        s.into()
    }
}
fn xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('\r', "&#13;")
}
fn workbook(data: &Export) -> ResultBytes {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, body) in [
        (
            "[Content_Types].xml",
            r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>"#,
        ),
        (
            "_rels/.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#,
        ),
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Movimientos" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"#,
        ),
        (
            "xl/styles.xml",
            r#"<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"#,
        ),
    ] {
        zip.start_file(name, options)?;
        zip.write_all(body.as_bytes())?;
    }
    zip.start_file("xl/worksheets/sheet1.xml", options)?;
    write!(
        zip,
        r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="{}" width="22" customWidth="1"/></cols><sheetData>"#,
        data.headers.len()
    )?;
    let headers = data
        .headers
        .iter()
        .cloned()
        .map(Value::String)
        .collect::<Vec<_>>();
    for (i, row) in std::iter::once(&headers).chain(&data.rows).enumerate() {
        write!(zip, "<row r=\"{}\">", i + 1)?;
        for (j, cell) in row.iter().enumerate() {
            let pos = format!("{}{}", char::from(b'A' + j as u8), i + 1);
            if let Some(n) = cell
                .as_i64()
                .filter(|n| n.unsigned_abs() < 1_000_000_000_000_000)
            {
                write!(
                    zip,
                    r#"<c r="{pos}" s="1" t="n"><v>{}</v></c>"#,
                    decimal(n, '.')
                )?;
            } else {
                let text = if let Some(n) = cell.as_i64() {
                    decimal(n, ',')
                } else {
                    xml(cell.as_str().unwrap_or(""))
                };
                write!(
                    zip,
                    r#"<c r="{pos}" t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>"#
                )?;
            }
        }
        write!(zip, "</row>")?;
    }
    write!(
        zip,
        r#"</sheetData><autoFilter ref="A1:{}{}"/></worksheet>"#,
        char::from(b'A' + data.headers.len() as u8 - 1),
        data.rows.len() + 1
    )?;
    Ok(zip.finish()?.into_inner())
}
pub fn export(data: &Export) -> Result<Vec<u8>, String> {
    if data.headers.is_empty()
        || data.headers.len() > 26
        || data.rows.len() > 1_048_575
        || data.rows.iter().any(|r| {
            r.len() != data.headers.len()
                || r.iter()
                    .any(|v| !v.is_null() && !v.is_i64() && !v.is_string())
        })
        || data
            .headers
            .iter()
            .map(String::as_str)
            .chain(data.rows.iter().flatten().filter_map(Value::as_str))
            .any(|s| {
                s.encode_utf16().count() > 32767
                    || s.chars()
                        .any(|c| c < ' ' && !matches!(c, '\n' | '\r' | '\t'))
            })
    {
        return Err("La selección contiene valores que no se pueden exportar.".into());
    }
    match data.format.as_str() {
        "csv" => {
            let mut w = csv::WriterBuilder::new()
                .delimiter(b';')
                .terminator(csv::Terminator::CRLF)
                .from_writer(vec![239, 187, 191]);
            w.write_record(
                data.headers
                    .iter()
                    .map(|s| csv_cell(&Value::String(s.clone()))),
            )
            .map_err(|e| e.to_string())?;
            for r in &data.rows {
                w.write_record(r.iter().map(csv_cell))
                    .map_err(|e| e.to_string())?;
            }
            w.into_inner().map_err(|e| e.to_string())
        }
        "xlsx" => workbook(data).map_err(|e| e.to_string()),
        _ => Err("Elegí CSV o Excel.".into()),
    }
}
