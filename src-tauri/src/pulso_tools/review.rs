use super::*;

// Small projections for the local activity log. Never pass these to the model.
fn rows<'a>(v: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    v[key].as_array().into_iter().flatten()
}

fn element(list: &Value, ws: &Value, kind: &str, id: &str) -> Value {
    let mut dest = json!({"kind":"checklist","id":list["id"]});
    if kind == "checklist" && list["id"] == id {
        let project = rows(ws, "projects").find(|p| p["id"] == list["projectId"]);
        let blocks = rows(list, "loose").count()
            + rows(list, "sections")
                .map(|s| rows(s, "blocks").count())
                .sum::<usize>();
        return json!({"target":dest, "projectId":list["projectId"],"fields":{
                "Nombre":list["name"],"Color":list["color"],"Proyecto":project.map_or("Sin proyecto",|p|p["name"].as_str().unwrap_or_default()),
                "Secciones":rows(list,"sections").count(),"Bloques":blocks}});
    }
    if kind == "checklist" {
        return Value::Null;
    }
    for section in std::iter::once(&Value::Null).chain(rows(list, "sections")) {
        if kind == "section" && section["id"] == id {
            dest["sectionId"] = json!(id);
            return json!({"target":dest,"fields":{"Título":section["title"],"Checklist":list["name"],"Bloques":rows(section,"blocks").count()}});
        }
        if kind != "block" {
            continue;
        }
        let blocks = if section.is_null() {
            rows(list, "loose")
        } else {
            rows(section, "blocks")
        };
        if let Some((pos, b)) = blocks.enumerate().find(|(_, b)| b["id"] == id) {
            dest["blockId"] = json!(id);
            let mut fields = json!({"Texto":b["text"],"Checklist":list["name"],"Sección":section["title"].as_str().unwrap_or("Sin sección"),"Posición":pos+1});
            if b["kind"] == "task" {
                fields["Estado"] = json!(if b["done"] == true {
                    "Completada"
                } else {
                    "Pendiente"
                });
            }
            return json!({"target":dest,"sectionId":section["id"],"fields":fields});
        }
    }
    Value::Null
}

pub(super) fn capture(
    generation: &str,
    name: &str,
    id: &str,
    args: &Value,
    old: &Value,
    new: &Value,
) -> Option<Value> {
    let kind = match name {
        "set_task_done" | "add_block" | "edit_block" | "move_block" | "delete_block" => "block",
        "create_section" | "update_section" | "delete_section" => "section",
        "create_checklist" | "update_checklist" | "delete_checklist" => "checklist",
        _ => return None,
    };
    let source = if kind == "checklist" {
        id
    } else {
        args["checklistId"].as_str()?
    };
    let destination = args["destinationChecklistId"].as_str().unwrap_or(source);
    let project = |ws: &Value, list_id: &str| {
        rows(ws, "checklists")
            .find(|l| l["id"] == list_id)
            .map(|l| element(l, ws, kind, id))
            .unwrap_or_default()
    };
    let before = project(old, source);
    let after = project(new, destination);
    (before != after)
        .then(|| json!({"generation":generation,"kind":kind,"id":id,"before":before,"after":after}))
}

pub(crate) fn current(
    db: &Connection,
    generation: &str,
    kind: &str,
    id: &str,
) -> Result<Value, String> {
    let (live, _, ws) = state(db)?;
    if live != generation {
        return Err("El espacio fue restaurado. No se puede comparar con esta versión.".into());
    }
    let mut matches = rows(&ws, "checklists")
        .map(|l| element(l, &ws, kind, id))
        .filter(|e| !e.is_null());
    let found = matches.next().unwrap_or_default();
    if matches.next().is_some() {
        return Err("Hay más de un elemento con ese identificador.".into());
    }
    Ok(found)
}
