use super::*;
use std::time::{SystemTime, UNIX_EPOCH};

struct Fixture {
    root: PathBuf,
    folder: PathBuf,
    connector: FileConnector,
    grant: FolderGrant,
}
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!(
            "weekora-pulso-files-test-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&root).unwrap();
        let folder = root.join("Documentos ficticios");
        fs::create_dir(&folder).unwrap();
        let connector = FileConnector::open(&root.join("profile")).unwrap();
        let grant = connector.register_folder(&folder).unwrap();
        Self {
            root,
            folder,
            connector,
            grant,
        }
    }
    fn args(&self, path: &str) -> Value {
        json!({"folderId":self.grant.id,"path":path})
    }
    fn read(&self, path: &str) -> Value {
        self.connector
            .call_read("files_read", self.args(path))
            .unwrap()
    }
    fn edit(&self, path: &str, text: &str) -> PreparedAction {
        let mut args = self.args(path);
        args["expectedHash"] = self.read(path)["hash"].clone();
        args["text"] = json!(text);
        self.connector.prepare("files_write_text", args).unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

#[test]
fn proposal_is_durable_and_confirmed_once_with_verified_recovery_copy() {
    let f = Fixture::new();
    let original = b"# Prueba\r\n\r\nBoceto original\r\n";
    fs::write(f.folder.join("Plan.md"), original).unwrap();
    let action = f.edit("Plan.md", "# Prueba\n\nBoceto revisado\n");
    assert_eq!(fs::read(f.folder.join("Plan.md")).unwrap(), original);
    assert_eq!(action.preview["lineDiff"]["removed"][0], "Boceto original");
    assert_eq!(action.preview["lineDiff"]["added"][0], "Boceto revisado");
    let reopened = FileConnector::open(&f.root.join("profile")).unwrap();
    assert_eq!(reopened.proposals().unwrap()[0].id, action.id);
    let receipt = reopened.confirm(&action.id).unwrap();
    assert_eq!(
        fs::read(receipt.backup_path.as_ref().unwrap()).unwrap(),
        original
    );
    assert_eq!(
        fs::read(f.folder.join("Plan.md")).unwrap(),
        b"# Prueba\r\n\r\nBoceto revisado\r\n"
    );
    assert_eq!(
        reopened.confirm(&action.id).unwrap().after_hash,
        receipt.after_hash
    );
    let restore = reopened.prepare_restore(&action.id).unwrap();
    assert_ne!(restore.id, action.id);
    assert_ne!(fs::read(f.folder.join("Plan.md")).unwrap(), original);
    reopened.confirm(&restore.id).unwrap();
    assert_eq!(fs::read(f.folder.join("Plan.md")).unwrap(), original);
}

#[test]
fn changed_file_revoked_grant_and_cancelled_proposal_never_overwrite() {
    let f = Fixture::new();
    fs::write(f.folder.join("Nota.txt"), "Original").unwrap();
    let action = f.edit("Nota.txt", "Propuesta");
    fs::write(f.folder.join("Nota.txt"), "Edición ajena").unwrap();
    assert!(f
        .connector
        .confirm(&action.id)
        .unwrap_err()
        .contains("cambió"));
    assert_eq!(
        fs::read_to_string(f.folder.join("Nota.txt")).unwrap(),
        "Edición ajena"
    );
    let action = f.edit("Nota.txt", "Otra propuesta");
    f.connector.cancel(&action.id).unwrap();
    assert!(f.connector.confirm(&action.id).is_err());
    let action = f.edit("Nota.txt", "Propuesta nueva");
    f.connector.revoke_folder(&f.grant.id).unwrap();
    assert!(f
        .connector
        .call_read("files_read", f.args("Nota.txt"))
        .is_err());
    assert!(f.connector.confirm(&action.id).is_err());
    let reopened = f.connector.register_folder(&f.folder).unwrap();
    assert_eq!(reopened.id, f.grant.id);
    assert!(f.connector.confirm(&action.id).is_err());
}

#[test]
fn traversal_streams_reserved_names_and_internal_paths_are_rejected() {
    let f = Fixture::new();
    for path in [
        "../secreto.txt",
        "a/../../secreto.txt",
        "D:/secreto.txt",
        r"\servidor\secreto.txt",
        "Nota.txt:stream",
        "NUL.txt",
        "a/CON.md",
        "a./b.txt",
        "a/../b.txt",
        "a\\..\\b.txt",
        ".weekora-pulso-other.tmp",
    ] {
        let mut args = f.args(path);
        args["text"] = json!("No escribir");
        assert!(
            f.connector.prepare("files_write_text", args).is_err(),
            "{path}"
        );
    }
    assert!(f.connector.register_folder(&f.root).is_err());
    assert_eq!(fs::read_dir(&f.folder).unwrap().count(), 0);
    let mut args = f.args("Nuevo.txt");
    args["text"] = json!("Nuevo");
    let action = f.connector.prepare("files_write_text", args).unwrap();
    fs::write(f.folder.join("Nuevo.txt"), "Creado por otra persona").unwrap();
    assert!(f.connector.confirm(&action.id).is_err());
}

#[cfg(windows)]
#[test]
fn junction_escape_and_locked_destination_are_rejected() {
    use std::{os::windows::fs::OpenOptionsExt, process::Command};
    let f = Fixture::new();
    let outside = f.root.join("Outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("Privado.txt"), "Privado ficticio").unwrap();
    let link = f.folder.join("Enlace");
    let status = Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(&link)
        .arg(&outside)
        .status()
        .unwrap();
    assert!(status.success());
    assert!(f
        .connector
        .call_read("files_read", f.args("Enlace/Privado.txt"))
        .is_err());
    fs::remove_dir(&link).unwrap();
    fs::write(f.folder.join("Bloqueado.txt"), "Original").unwrap();
    let action = f.edit("Bloqueado.txt", "Cambio");
    let lock = OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(f.folder.join("Bloqueado.txt"))
        .unwrap();
    assert!(f.connector.confirm(&action.id).is_err());
    drop(lock);
    assert_eq!(
        fs::read_to_string(f.folder.join("Bloqueado.txt")).unwrap(),
        "Original"
    );
    f.connector.confirm(&action.id).unwrap();
}

#[test]
fn recovery_after_publish_before_receipt_never_reapplies() {
    let f = Fixture::new();
    fs::write(f.folder.join("Nota.txt"), "Antes").unwrap();
    let action = f.edit("Nota.txt", "Después");
    let first = f.connector.confirm(&action.id).unwrap();
    // Simulates process exit after the atomic filesystem publish but before
    // committing the journal receipt. The durable confirmation token remains.
    let db = f.connector.db().unwrap();
    db.execute(
        "UPDATE proposals SET document=?1,state='prepared' WHERE id=?2",
        params![serde_json::to_string(&action).unwrap(), action.id],
    )
    .unwrap();
    drop(db);
    let reopened = FileConnector::open(&f.root.join("profile")).unwrap();
    assert_eq!(reopened.proposals().unwrap()[0].status, "confirmed");
    let second = reopened.confirm(&action.id).unwrap();
    assert_eq!(first.after_hash, second.after_hash);
    assert_eq!(
        fs::read_to_string(second.backup_path.unwrap()).unwrap(),
        "Antes"
    );
    assert_eq!(reopened.proposals().unwrap()[0].status, "confirmed");
}

#[test]
fn fixtures_create_read_and_edit_all_five_formats_without_external_runtime() {
    let f = Fixture::new();
    let examples = f.connector.sample_folder().unwrap();
    assert_eq!(fs::read_dir(&examples).unwrap().count(), 5);
    assert_eq!(f.connector.folders().unwrap().len(), 1);
    let grant = f.connector.register_folder(&examples).unwrap();
    for file in [
        "Notas.md",
        "Gastos.csv",
        "Propuesta.docx",
        "Presupuesto.xlsx",
        "Lectura.pdf",
    ] {
        let read = f
            .connector
            .call_read("files_read", json!({"folderId":grant.id,"path":file}))
            .unwrap();
        assert!(read["hash"].as_str().unwrap().len() == 64);
    }
    let pdf = f
        .connector
        .call_read(
            "files_read",
            json!({"folderId":grant.id,"path":"Lectura.pdf"}),
        )
        .unwrap();
    assert!(pdf["content"]["pages"][0]["text"]
        .as_str()
        .unwrap()
        .contains("Documento ficticio"));
    assert_eq!(pdf["content"]["pages"][0]["needsOcr"], false);
    let source = f
        .connector
        .call_read(
            "files_read",
            json!({"folderId":grant.id,"path":"Propuesta.docx"}),
        )
        .unwrap();
    let action=f.connector.prepare("files_write_docx",json!({"folderId":grant.id,"path":"Propuesta.docx","expectedHash":source["hash"],"operations":[
        {"op":"replace_paragraph","index":1,"text":"Propuesta revisada de muestra."},
        {"op":"set_table_cell","index":2,"row":1,"column":1,"text":"En revisión"},
        {"op":"move_blocks","index":0,"count":2,"to":3}
    ]})).unwrap();
    f.connector.confirm(&action.id).unwrap();
    let read = f
        .connector
        .call_read(
            "files_read",
            json!({"folderId":grant.id,"path":"Propuesta.docx"}),
        )
        .unwrap();
    assert_eq!(read["content"]["blocks"][0]["rows"][1][1], "En revisión");
    assert_eq!(
        read["content"]["blocks"][2]["text"],
        "Propuesta revisada de muestra."
    );
    let source = f
        .connector
        .call_read(
            "files_read",
            json!({"folderId":grant.id,"path":"Presupuesto.xlsx"}),
        )
        .unwrap();
    let action=f.connector.prepare("files_write_xlsx",json!({"folderId":grant.id,"path":"Presupuesto.xlsx","expectedHash":source["hash"],"operations":[
        {"op":"set_cells","sheet":"Presupuesto","cells":[{"cell":"B2","value":3},{"cell":"D2","formula":"SUM(B2:C2)"}]},
        {"op":"add_table","sheet":"Presupuesto","name":"Insumos","range":"A1:C3","columns":["Concepto","Cantidad","Precio"]},
        {"op":"add_sheet","sheet":"Resumen"},
        {"op":"set_rows","sheet":"Resumen","rows":[["Detalle","Importe"],["Muestra",33]]}
    ]})).unwrap();
    f.connector.confirm(&action.id).unwrap();
    let read = f
        .connector
        .call_read(
            "files_read",
            json!({"folderId":grant.id,"path":"Presupuesto.xlsx"}),
        )
        .unwrap();
    assert_eq!(read["content"]["sheets"].as_array().unwrap().len(), 2);
    let cells = read["content"]["sheets"][0]["cells"].as_array().unwrap();
    assert_eq!(
        cells.iter().find(|c| c["cell"] == "D2").unwrap()["formula"],
        "SUM(B2:C2)"
    );
    assert_eq!(
        cells.iter().find(|c| c["cell"] == "D3").unwrap()["formula"],
        "B3*C3"
    );
}

#[test]
fn csv_and_text_preserve_bom_encoding_delimiter_and_crlf() {
    let f = Fixture::new();
    let old = "Concepto;Importe\r\nCafé;1200\r\n";
    let (bytes, _, _) = encoding_rs::WINDOWS_1252.encode(old);
    fs::write(f.folder.join("Gastos.csv"), bytes).unwrap();
    let read = f.read("Gastos.csv");
    assert_eq!(read["content"]["delimiter"], ";");
    assert_eq!(read["content"]["encoding"], "windows-1252");
    let action=f.connector.prepare("files_write_csv",json!({"folderId":f.grant.id,"path":"Gastos.csv","expectedHash":read["hash"],"delimiter":",","rows":[["Concepto","Importe"],["Café",1400]]})).unwrap();
    f.connector.confirm(&action.id).unwrap();
    let bytes = fs::read(f.folder.join("Gastos.csv")).unwrap();
    assert!(bytes.windows(2).any(|w| w == b"\r\n"));
    assert_eq!(f.read("Gastos.csv")["content"]["rows"][1][1], "1400");
    let utf16: Vec<_> = [0xff, 0xfe]
        .into_iter()
        .chain("Texto original".encode_utf16().flat_map(u16::to_le_bytes))
        .collect();
    fs::write(f.folder.join("Unicode.txt"), utf16).unwrap();
    let action = f.edit("Unicode.txt", "Nueva versión");
    f.connector.confirm(&action.id).unwrap();
    assert!(fs::read(f.folder.join("Unicode.txt"))
        .unwrap()
        .starts_with(&[0xff, 0xfe]));
    assert_eq!(f.read("Unicode.txt")["content"]["text"], "Nueva versión");
}

#[test]
fn office_xml_preserves_qualified_attributes_and_rejects_zip_traversal() {
    use std::io::Cursor;
    use zip::{write::SimpleFileOptions, ZipWriter};
    let f = Fixture::new();
    let examples = f.connector.sample_folder().unwrap();
    let bytes = fs::read(examples.join("Propuesta.docx")).unwrap();
    let mut archive = zip::ZipArchive::new(Cursor::new(&bytes)).unwrap();
    let mut doc = String::new();
    archive
        .by_name("word/document.xml")
        .unwrap()
        .read_to_string(&mut doc)
        .unwrap();
    assert!(doc.contains("w:val=\"Heading1\""), "{doc}");
    assert!(doc.contains("xml:space=\"preserve\""));
    assert!(formats::inspect("x.docx", &bytes).is_ok());
    let mut bad = ZipWriter::new(Cursor::new(Vec::new()));
    bad.start_file("../escape", SimpleFileOptions::default())
        .unwrap();
    bad.write_all(b"bad").unwrap();
    let bytes = bad.finish().unwrap().into_inner();
    assert!(formats::inspect("x.xlsx", &bytes)
        .unwrap_err()
        .contains("rutas"));
    assert!(formats::transform("files_write_xlsx","x.xlsx",None,&json!({"operations":[{"op":"add_sheet","sheet":"Hoja"},{"op":"set_cells","sheet":"Hoja","cells":[{"cell":"A1","formula":"WEBSERVICE(\"https://example.test\")"}]}]})).is_err());
}

#[test]
fn external_workbook_local_relationship_namespace_survives_adding_a_sheet() {
    use std::io::Cursor;
    use zip::{write::SimpleFileOptions, ZipWriter};
    let original=formats::transform("files_write_xlsx","x.xlsx",None,&json!({"operations":[{"op":"add_sheet","sheet":"Conservada"},{"op":"set_cells","sheet":"Conservada","cells":[{"cell":"B2","formula":"2*3"}]}]})).unwrap();
    let mut archive = zip::ZipArchive::new(Cursor::new(original)).unwrap();
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).unwrap();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        if entry.name() == "xl/workbook.xml" {
            bytes=br#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" name="Conservada" sheetId="1" r:id="pulso1"/></sheets></workbook>"#.to_vec();
        }
        writer
            .start_file(entry.name(), SimpleFileOptions::default())
            .unwrap();
        writer.write_all(&bytes).unwrap();
    }
    let original = writer.finish().unwrap().into_inner();
    let changed = formats::transform(
        "files_write_xlsx",
        "x.xlsx",
        Some(&original),
        &json!({"operations":[{"op":"add_sheet","sheet":"Nueva"}]}),
    )
    .unwrap();
    let view = formats::inspect("x.xlsx", &changed).unwrap();
    assert_eq!(view["sheets"].as_array().unwrap().len(), 2);
    assert_eq!(view["sheets"][0]["cells"][0]["formula"], "2*3");
}

#[test]
fn word_line_breaks_grid_headings_and_invalid_operations_are_explicit() {
    let bytes=formats::transform("files_write_docx","x.docx",None,&json!({"operations":[{"op":"insert_paragraph","text":"Línea uno\nLínea dos\tcolumna","heading":2},{"op":"insert_table","rows":[["Uno","Dos"],["Tres","Cuatro"]]}]})).unwrap();
    assert_eq!(
        formats::inspect("x.docx", &bytes).unwrap()["blocks"][0]["text"],
        "Línea uno\nLínea dos\tcolumna"
    );
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&bytes)).unwrap();
    let mut styles = String::new();
    archive
        .by_name("word/styles.xml")
        .unwrap()
        .read_to_string(&mut styles)
        .unwrap();
    assert!(styles.contains("Heading2"));
    let mut doc = String::new();
    archive
        .by_name("word/document.xml")
        .unwrap()
        .read_to_string(&mut doc)
        .unwrap();
    assert!(doc.contains("tblGrid") && doc.contains("gridCol"));
    assert!(formats::transform(
        "files_write_docx",
        "x.docx",
        Some(&bytes),
        &json!({"operations":[{"op":"move_blocks","index":1,"count":u64::MAX,"to":0}]})
    )
    .is_err());
    assert!(formats::transform(
        "files_write_docx",
        "x.docx",
        None,
        &json!({"operations":[{"op":"insert_table","rows":[["Uno"],[]]}]})
    )
    .is_err());
    assert!(formats::transform(
        "files_write_text",
        "x.pdf",
        None,
        &json!({"text":"No cambiar"})
    )
    .is_err());
}

#[test]
fn summary_counts_only_active_grants_without_creating_a_new_connector() {
    let f = Fixture::new();
    let other = f.root.join("another-user");
    let current = f.root.join("profile");
    assert_eq!(FileConnector::folder_count(&other).unwrap(), 0);
    assert!(!other.exists());
    assert_eq!(FileConnector::folder_count(&current).unwrap(), 1);
    f.connector.revoke_folder(&f.grant.id).unwrap();
    assert_eq!(FileConnector::folder_count(&current).unwrap(), 0);
    assert!(f.folder.exists());
}
