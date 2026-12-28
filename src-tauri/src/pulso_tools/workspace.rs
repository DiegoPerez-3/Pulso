use serde_json::{json, Value};

pub(super) struct Change {
    pub document: Value,
    pub finance: Option<Value>,
    pub confirm: bool,
    pub result: Value,
    pub preview: Value,
}

fn text<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args[key].as_str().filter(|s|!s.trim().is_empty())
        .ok_or_else(||format!("Aclarar: falta {key} o no es válido. Consultá el espacio para obtener el identificador exacto."))
}
fn items<'a>(value: &'a mut Value, key: &str) -> Result<&'a mut Vec<Value>, String> {
    value
        .get_mut(key)
        .and_then(Value::as_array_mut)
        .ok_or_else(|| format!("No se pudo leer la colección {key}."))
}
fn item<'a>(ws: &'a mut Value, collection: &str, id: &str) -> Result<&'a mut Value, String> {
    items(ws, collection)?
        .iter_mut()
        .find(|p| p["id"] == id)
        .ok_or_else(|| format!("Aclarar: no existe {id} en {collection}."))
}
fn reminder_owner<'a>(ws: &'a mut Value, id: &str) -> Option<&'a mut Value> {
    for list in ws.get_mut("checklists")?.as_array_mut()? {
        let list = list.as_object_mut()?;
        for (key, value) in list {
            let blocks = match key.as_str() {
                "loose" => value
                    .as_array_mut()?
                    .iter_mut()
                    .find(|b| b["reminder"]["id"] == id),
                "sections" => value.as_array_mut()?.iter_mut().find_map(|s| {
                    s.get_mut("blocks")?
                        .as_array_mut()?
                        .iter_mut()
                        .find(|b| b["reminder"]["id"] == id)
                }),
                _ => None,
            };
            if blocks.is_some() {
                return blocks;
            }
        }
    }
    None
}
fn patch(target: &mut Value, args: &Value, fields: &[&str]) {
    for key in fields {
        if let Some(value) = args.get(*key) {
            if value.is_null() {
                target.as_object_mut().unwrap().remove(*key);
            } else {
                target[*key] = value.clone();
            }
        }
    }
}
fn patch_schedule(r: &mut Value, args: &Value) {
    if args.get("time") == Some(&Value::Null) {
        r.as_object_mut().unwrap().remove("duration");
    }
    if args.get("repeat") == Some(&Value::Null) {
        for key in ["until", "skipped"] {
            r.as_object_mut().unwrap().remove(key);
        }
    }
    patch(r, args, &["time", "duration", "repeat", "until"]);
}

fn remove(ws: &mut Value, collection: &str, id: &str) -> Result<Value, String> {
    let all = items(ws, collection)?;
    let index = all
        .iter()
        .position(|p| p["id"] == id)
        .ok_or("Aclarar: no se encontró el elemento a eliminar.")?;
    Ok(all.remove(index))
}
fn list_blocks<'a>(
    list: &'a mut Value,
    section: Option<&str>,
) -> Result<&'a mut Vec<Value>, String> {
    match section.filter(|id| *id != "loose") {
        Some(id) => items(item(list, "sections", id)?, "blocks"),
        None => items(list, "loose"),
    }
}
fn block_location(list: &Value, id: &str) -> Result<(Option<String>, usize), String> {
    if let Some(index) = list["loose"]
        .as_array()
        .and_then(|all| all.iter().position(|b| b["id"] == id))
    {
        return Ok((None, index));
    }
    for section in list["sections"]
        .as_array()
        .ok_or("No se pudo leer la checklist.")?
    {
        if let Some(index) = section["blocks"]
            .as_array()
            .and_then(|all| all.iter().position(|b| b["id"] == id))
        {
            return Ok((
                Some(section["id"].as_str().ok_or("Sección inválida.")?.into()),
                index,
            ));
        }
    }
    Err("Aclarar: no se encontró ese bloque en la checklist.".into())
}
fn insert(list: &mut Vec<Value>, block: Value, before: Option<&str>) -> Result<(), String> {
    let at = match before {
        Some(id) => list
            .iter()
            .position(|b| b["id"] == id)
            .ok_or("El bloque de destino ya no está en esa sección.")?,
        None => list.len(),
    };
    list.insert(at, block);
    Ok(())
}
fn optional_id<'a>(args: &'a Value, key: &str) -> Result<Option<&'a str>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(id)) if !id.is_empty() => Ok(Some(id)),
        _ => Err(format!("Aclarar: {key} debe ser un identificador o null.")),
    }
}

pub(super) fn add_block(list: &mut Value, args: &Value, id: &str) -> Result<Value, String> {
    let value = json!({"id":id,"kind":text(args,"kind")?,"text":args["text"],"done":false});
    insert(
        list_blocks(list, optional_id(args, "sectionId")?)?,
        value.clone(),
        optional_id(args, "beforeId")?,
    )?;
    Ok(value)
}

pub(super) fn change(
    name: &str,
    args: &Value,
    document: &Value,
    generated: &str,
    today: &str,
) -> Result<Change, String> {
    super::catalog::validate_workspace_args(name, args)?;
    let mut ws = document.clone();
    let mut finance = None;
    let confirm = name.starts_with("delete_");
    let id = if name.starts_with("create_") || name == "add_block" {
        generated
    } else {
        text(args, "id")?
    };
    let (title, target, before, after) = match name {
        "create_project" => {
            let mut value =
                json!({"id":id,"name":text(args,"name")?,"status":"En curso","color":"ice"});
            patch(
                &mut value,
                args,
                &[
                    "status",
                    "color",
                    "groupId",
                    "description",
                    "startOn",
                    "dueOn",
                    "deliveredOn",
                ],
            );
            if value["deliveredOn"].as_str().is_some_and(|d| d > today) {
                return Err("La fecha de entrega efectiva está en el futuro.".into());
            }
            items(&mut ws, "projects")?.push(value.clone());
            (
                "Crear proyecto",
                json!({"kind":"project","id":id}),
                Value::Null,
                value,
            )
        }
        "update_project" => {
            let p = item(&mut ws, "projects", id)?;
            let old = p.clone();
            patch(
                p,
                args,
                &[
                    "name",
                    "status",
                    "color",
                    "groupId",
                    "description",
                    "startOn",
                    "dueOn",
                    "deliveredOn",
                ],
            );
            if p["deliveredOn"].as_str().is_some_and(|d| d > today) {
                return Err("La fecha de entrega efectiva está en el futuro.".into());
            }
            (
                "Actualizar proyecto",
                json!({"kind":"project","id":id}),
                old,
                p.clone(),
            )
        }
        "delete_project" => {
            let old = remove(&mut ws, "projects", id)?;
            for list in items(&mut ws, "checklists")? {
                if list["projectId"] == id {
                    list.as_object_mut().unwrap().remove("projectId");
                }
            }
            if ws["lastProject"] == id {
                ws["lastProject"] = json!("");
            }
            finance = Some(json!({"type":"unlinkProjectRelations","projectId":id}));
            (
                "Eliminar proyecto y desvincular sus checklists, servicios y dominios",
                json!({"kind":"project","id":""}),
                old,
                Value::Null,
            )
        }
        "create_checklist" => {
            let mut value =
                json!({"id":id,"name":text(args,"name")?,"color":"ice","sections":[],"loose":[]});
            patch(&mut value, args, &["color", "projectId"]);
            items(&mut ws, "checklists")?.push(value.clone());
            (
                "Crear checklist",
                json!({"kind":"checklist","id":id}),
                Value::Null,
                value,
            )
        }
        "update_checklist" => {
            let l = item(&mut ws, "checklists", id)?;
            let old = l.clone();
            patch(l, args, &["name", "color", "projectId"]);
            (
                "Actualizar checklist",
                json!({"kind":"checklist","id":id}),
                old,
                l.clone(),
            )
        }
        "delete_checklist" => {
            let old = remove(&mut ws, "checklists", id)?;
            if ws["lastChecklist"] == id {
                ws["lastChecklist"] = json!("");
            }
            (
                "Eliminar checklist y sus bloques",
                json!({"kind":"checklist","id":""}),
                old,
                Value::Null,
            )
        }
        "create_group" => {
            let value = json!({"id":id,"name":text(args,"name")?,"collapsed":false});
            items(&mut ws, "groups")?.push(value.clone());
            (
                "Crear grupo",
                json!({"kind":"project","id":""}),
                Value::Null,
                value,
            )
        }
        "update_group" => {
            let g = item(&mut ws, "groups", id)?;
            let old = g.clone();
            patch(g, args, &["name", "collapsed"]);
            (
                "Actualizar grupo",
                json!({"kind":"project","id":""}),
                old,
                g.clone(),
            )
        }
        "delete_group" => {
            let old = remove(&mut ws, "groups", id)?;
            for p in items(&mut ws, "projects")? {
                if p["groupId"] == id {
                    p.as_object_mut().unwrap().remove("groupId");
                }
            }
            (
                "Eliminar grupo y dejar sus proyectos sin grupo",
                json!({"kind":"project","id":""}),
                old,
                Value::Null,
            )
        }
        "create_reminder" => {
            let mut value = json!({"id":id,"title":text(args,"title")?,"date":text(args,"date")?,"note":args.get("note").cloned().unwrap_or(json!(""))});
            patch_schedule(&mut value, args);
            if ws.get("reminders").is_none() {
                ws["reminders"] = json!([]);
            }
            items(&mut ws, "reminders")?.push(value.clone());
            (
                "Crear aviso",
                json!({"kind":"event","id":format!("reminder:{id}")}),
                Value::Null,
                value,
            )
        }
        "update_reminder" => {
            let r = if let Some(block) = reminder_owner(&mut ws, id) {
                &mut block["reminder"]
            } else {
                item(&mut ws, "reminders", id)?
            };
            let old = r.clone();
            patch(r, args, &["title", "date", "note"]);
            patch_schedule(r, args);
            (
                "Actualizar aviso",
                json!({"kind":"event","id":format!("reminder:{id}")}),
                old,
                r.clone(),
            )
        }
        "delete_reminder" => {
            let old = if let Some(block) = reminder_owner(&mut ws, id) {
                block
                    .as_object_mut()
                    .and_then(|b| b.remove("reminder"))
                    .ok_or("No se encontró el aviso de la tarea.")?
            } else {
                remove(&mut ws, "reminders", id)?
            };
            (
                "Eliminar aviso",
                json!({"kind":"event","id":""}),
                old,
                Value::Null,
            )
        }
        "create_section" | "update_section" | "delete_section" => {
            let list_id = text(args, "checklistId")?;
            let list = item(&mut ws, "checklists", list_id)?;
            let (title, old, value) = match name {
                "create_section" => {
                    let value = json!({"id":id,"title":text(args,"title")?,"blocks":[]});
                    items(list, "sections")?.push(value.clone());
                    ("Crear sección", Value::Null, value)
                }
                "update_section" => {
                    let s = item(list, "sections", id)?;
                    let old = s.clone();
                    patch(s, args, &["title"]);
                    ("Renombrar sección", old, s.clone())
                }
                _ => (
                    "Eliminar sección y sus bloques",
                    remove(list, "sections", id)?,
                    Value::Null,
                ),
            };
            (title, json!({"kind":"checklist","id":list_id}), old, value)
        }
        "add_block" | "edit_block" | "move_block" | "set_task_done" | "delete_block" => {
            let list_id = text(args, "checklistId")?;
            let list = item(&mut ws, "checklists", list_id)?;
            let (title, old, value) = if name == "add_block" {
                let value = add_block(list, args, id)?;
                ("Agregar bloque", Value::Null, value)
            } else {
                let (section, index) = block_location(list, id)?;
                let block = &mut list_blocks(list, section.as_deref())?[index];
                let old = block.clone();
                match name {
                    "edit_block" => {
                        patch(block, args, &["text"]);
                        ("Editar bloque", old, block.clone())
                    }
                    "set_task_done" => {
                        if block["kind"] != "task" {
                            return Err("Ese bloque es un párrafo; elegí una tarea.".into());
                        }
                        block["done"] = json!(args["done"]
                            .as_bool()
                            .ok_or("Indicá si la tarea queda completa o pendiente.")?);
                        ("Cambiar estado de la tarea", old, block.clone())
                    }
                    "delete_block" => {
                        list_blocks(list, section.as_deref())?.remove(index);
                        ("Eliminar bloque", old, Value::Null)
                    }
                    _ => {
                        if optional_id(args, "beforeId")? == Some(id) {
                            return Err("Elegí otro bloque como destino.".into());
                        }
                        let removed = list_blocks(list, section.as_deref())?.remove(index);
                        let destination =
                            optional_id(args, "destinationChecklistId")?.unwrap_or(list_id);
                        let target = item(&mut ws, "checklists", destination)?;
                        insert(
                            list_blocks(target, optional_id(args, "sectionId")?)?,
                            removed.clone(),
                            optional_id(args, "beforeId")?,
                        )?;
                        (
                            "Mover bloque",
                            json!({"checklistId":list_id,"sectionId":section,"block":old}),
                            json!({"checklistId":destination,"sectionId":args["sectionId"],"beforeId":args["beforeId"],"block":removed}),
                        )
                    }
                }
            };
            let target = optional_id(args, "destinationChecklistId")?.unwrap_or(list_id);
            let mut destination = json!({"kind":"checklist","id":target});
            if name != "delete_block" {
                destination["blockId"] = json!(id);
            }
            (title, destination, old, value)
        }
        _ => return Err("Esa modificación del espacio no está disponible.".into()),
    };
    let confirm = confirm
        || (name == "update_reminder"
            && (before["repeat"].is_string() || after["repeat"].is_string()));
    let preview = super::preview::workspace(title, name, &before, &after, &ws, &target);
    Ok(Change {
        document: ws,
        finance,
        confirm,
        result: json!({"message":title,"target":target,"changed":before!=after}),
        preview,
    })
}
