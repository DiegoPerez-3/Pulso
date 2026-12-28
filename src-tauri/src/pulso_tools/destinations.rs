use super::{prepare_routed, state, DestinationSnapshot, Prepared, WorkspaceDb};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

pub type Selections = HashMap<String, String>;

#[derive(Clone, Debug, Serialize)]
pub struct OptionRow {
    pub id: String,
    pub label: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct Question {
    #[serde(skip)]
    pub key: String,
    pub title: String,
    pub options: Vec<OptionRow>,
}

pub enum Next {
    Prepared(Prepared),
    Choose(Question),
}

enum Resolution {
    Use(Value),
    Existing(Value),
    Choose(Question),
    NewList { args: Value, list: Value },
}

fn fold(text: &str) -> String {
    let words: String = text
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase)
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    words.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn mentions(message: &str, name: &str) -> bool {
    let term = fold(name);
    !term.is_empty() && format!(" {message} ").contains(&format!(" {term} "))
}

fn rows<'a>(data: &'a Value, collection: &str) -> &'a [Value] {
    data[collection]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
}

fn field<'a>(row: &'a Value, key: &str) -> &'a str {
    row[key].as_str().unwrap_or_default()
}

fn project_name<'a>(ws: &'a Value, item: &Value) -> &'a str {
    rows(ws, "projects")
        .iter()
        .find(|p| p["id"] == item["projectId"])
        .map(|p| field(p, "name"))
        .unwrap_or("Sin proyecto")
}

fn unique_mention<'a>(items: &'a [Value], message: &str) -> Option<&'a Value> {
    let mut matches = items
        .iter()
        .filter(|item| mentions(message, field(item, "name")));
    let matched = matches.next()?;
    matches.next().is_none().then_some(matched)
}

fn asks_for_list(message: &str) -> bool {
    const CREATION_WORDS: &[&str] = &[
        "nueva", "crear", "crea", "creame", "creale", "armar", "arma", "armame", "armale", "hace",
        "haceme", "hacele", "genera", "generame",
    ];
    let words: Vec<_> = message.split_whitespace().collect();
    words.iter().enumerate().any(|(i, word)| {
        matches!(*word, "checklist" | "lista")
            && words[..i]
                .iter()
                .rev()
                .copied()
                .find(|w| !matches!(*w, "una" | "la" | "otra" | "su"))
                .is_some_and(|verb| CREATION_WORDS.contains(&verb))
    })
}

fn list_row(ws: &Value, list: &Value) -> OptionRow {
    OptionRow {
        id: field(list, "id").into(),
        label: format!("{} › {}", project_name(ws, list), field(list, "name")),
    }
}

fn selected(question: &Question, selections: &Selections) -> Result<Option<String>, String> {
    let Some(id) = selections.get(&question.key) else {
        return Ok(None);
    };
    if question.options.iter().any(|o| &o.id == id) {
        return Ok(Some(id.clone()));
    }
    Err("El destino cambió desde que lo elegiste. Volvé a consultar las opciones.".into())
}

fn project_choice(ws: &Value, candidates: &[&Value], name: &str) -> Question {
    Question {
        key: format!("project/{}", fold(name)),
        title: format!("¿Qué proyecto «{name}» querés usar?"),
        options: candidates
            .iter()
            .map(|p| {
                let group = rows(ws, "groups")
                    .iter()
                    .find(|g| g["id"] == p["groupId"])
                    .map(|g| field(g, "name"))
                    .unwrap_or("Sin grupo");
                OptionRow {
                    id: field(p, "id").into(),
                    label: format!(
                        "{} › {} · {}{}",
                        group,
                        field(p, "name"),
                        field(p, "status"),
                        if p["archived"] == true {
                            " · Archivado"
                        } else {
                            ""
                        }
                    ),
                }
            })
            .collect(),
    }
}

fn resolve_project(
    ws: &Value,
    name: &str,
    args: &Value,
    selections: &Selections,
) -> Result<Resolution, String> {
    let projects = rows(ws, "projects");
    let creating = name == "create_project";
    let wanted = if creating {
        field(args, "name")
    } else {
        projects
            .iter()
            .find(|p| p["id"] == args["id"])
            .map(|p| field(p, "name"))
            .unwrap_or(field(args, "id"))
    };
    let candidates: Vec<_> = projects
        .iter()
        .filter(|p| fold(field(p, "name")) == fold(wanted))
        .collect();
    let id = match candidates.as_slice() {
        [] => return Ok(Resolution::Use(args.clone())),
        [one] => field(one, "id").to_string(),
        _ => {
            let q = project_choice(ws, &candidates, wanted);
            match selected(&q, selections)? {
                Some(id) => id,
                None => return Ok(Resolution::Choose(q)),
            }
        }
    };
    if creating {
        return Ok(Resolution::Existing(
            json!({"message":"Se encontró el proyecto existente","changed":false,"id":id,"target":{"kind":"project","id":id}}),
        ));
    }
    let mut args = args.clone();
    args["id"] = json!(id);
    Ok(Resolution::Use(args))
}

// A tool argument can come from an earlier turn. Only the current message can
// name another destination. A name inside the task text isn't enough.
fn names_destination(message: &str, name: &str) -> bool {
    let name = fold(name);
    if name.is_empty() {
        return false;
    }
    let padded = format!(" {message} ");
    padded.match_indices(&format!(" {name} ")).any(|(at, _)| {
        let prefix = &padded[..at];
        [
            " en",
            " a",
            " al",
            " en la",
            " en el",
            " a la",
            " checklist",
            " lista",
            " proyecto",
        ]
        .iter()
        .any(|marker| prefix.ends_with(marker))
    })
}

fn choose_list(
    ws: &Value,
    candidates: &[&Value],
    selections: &Selections,
    mut args: Value,
) -> Result<Resolution, String> {
    if candidates.is_empty() {
        return Err("No encontré una checklist de destino. Elegí otra o pedí crear una.".into());
    }
    let question = Question {
        key: "implicit/list".into(),
        title: "¿En qué checklist querés guardar el cambio?".into(),
        options: candidates.iter().map(|l| list_row(ws, l)).collect(),
    };
    match selected(&question, selections)? {
        Some(id) => {
            args["checklistId"] = json!(id);
            Ok(Resolution::Use(args))
        }
        None => Ok(Resolution::Choose(question)),
    }
}

fn resolve_list(
    ws: &Value,
    name: &str,
    args: &Value,
    screen: &Value,
    message: &str,
    selections: &Selections,
) -> Result<Resolution, String> {
    let lists = rows(ws, "checklists");
    let projects = rows(ws, "projects");
    let creating = name == "create_checklist";
    let mut args = args.clone();
    let hint = args
        .as_object_mut()
        .and_then(|a| a.remove("destinationName"))
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default();
    let parent_hint = args
        .as_object_mut()
        .and_then(|a| a.remove("destinationProjectName"))
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default();
    let editing_list = matches!(name, "update_checklist" | "delete_checklist");
    let key = if editing_list { "id" } else { "checklistId" };
    if !creating && screen["requestedList"].is_string() {
        if editing_list && args[key] != screen["requestedList"] {
            return Err(
                "La checklist indicada no coincide con la del cambio. Revisá el pedido.".into(),
            );
        }
        args[key] = screen["requestedList"].clone();
        return Ok(Resolution::Use(args));
    }
    let adding = matches!(name, "add_block" | "create_section");
    let active_id = screen["checklistId"].as_str();
    let check_destination = !creating && (adding || active_id.is_some());
    let content = if adding {
        fold(field(
            &args,
            if name == "add_block" { "text" } else { "title" },
        ))
    } else {
        String::new()
    };
    let request = message
        .strip_suffix(&format!(" {content}"))
        .unwrap_or(message);
    let named_list = |name: &str| {
        if check_destination {
            names_destination(request, name)
        } else {
            mentions(message, name)
        }
    };
    let explicit_list = named_list(&hint) || lists.iter().any(|l| named_list(field(l, "name")));
    let named_project = |name: &str| {
        named_list(name)
            || (explicit_list && !name.is_empty() && mentions(request, &format!("de {name}")))
    };
    let hint = if !check_destination || named_list(&hint) {
        hint
    } else {
        String::new()
    };
    let parent_hint = if !check_destination || named_project(&parent_hint) {
        parent_hint
    } else {
        String::new()
    };
    let explicit_project =
        !parent_hint.is_empty() || projects.iter().any(|p| named_project(field(p, "name")));
    if check_destination {
        let ambiguous = [
            "otra checklist",
            "otra lista",
            "la anterior",
            "la checklist anterior",
            "la lista anterior",
            "el proyecto anterior",
            "la misma de antes",
        ]
        .iter()
        .any(|term| mentions(request, term));
        if ambiguous {
            if adding {
                return choose_list(ws, &lists.iter().collect::<Vec<_>>(), selections, args);
            }
            return Err("Indicá la checklist del elemento que querés cambiar.".into());
        }
    }
    if check_destination && !explicit_list && !explicit_project {
        if let Some(id) = active_id {
            let active = lists
                .iter()
                .find(|l| l["id"] == id)
                .ok_or("La checklist del pedido ya no está disponible. Elegí otra.")?;
            if screen["projectId"].is_string() && active["projectId"] != screen["projectId"] {
                return Err("La checklist cambió de proyecto. Revisá el destino.".into());
            }
            if !adding && args[key] != id {
                return Err("El cambio apunta a otra checklist. Verificá el elemento en la checklist del pedido.".into());
            }
            args[key] = active["id"].clone();
            return Ok(Resolution::Use(args));
        }
    }
    let supplied = field(&args, key);
    let proposed = lists.iter().find(|l| l["id"] == supplied);
    let reassociating = editing_list && args.get("projectId").is_some();
    let project_hint = if let Some(id) = screen["requestedProject"].as_str() {
        Some(id.to_owned())
    } else if parent_hint.trim().is_empty() {
        None
    } else {
        let candidates: Vec<_> = projects
            .iter()
            .filter(|p| fold(field(p, "name")) == fold(&parent_hint))
            .collect();
        Some(match candidates.as_slice(){
            []=>return Err(format!("No encontré el proyecto «{parent_hint}». Pedí que elija un proyecto existente o confirme el alta.")),
            [p]=>field(p,"id").to_owned(),
            _=>{let q=project_choice(ws,&candidates,&parent_hint);match selected(&q,selections)?{Some(id)=>id,None=>return Ok(Resolution::Choose(q))}}
        })
    };
    let project = project_hint.as_deref().or_else(|| {
        if reassociating {
            None
        } else {
            unique_mention(projects, request)
                .filter(|p| named_project(field(p, "name")))
                .map(|p| field(p, "id"))
                .or_else(|| {
                    if creating {
                        args["projectId"].as_str()
                    } else {
                        None
                    }
                })
                .or_else(|| {
                    if screen["page"] == "Proyecto" {
                        screen["projectId"].as_str()
                    } else {
                        None
                    }
                })
        }
    });
    let scoped: Vec<_> = lists
        .iter()
        .filter(|l| project.is_none_or(|id| l["projectId"] == id))
        .collect();
    if adding && !explicit_list {
        if project.is_some() && scoped.len() == 1 {
            args[key] = scoped[0]["id"].clone();
            return Ok(Resolution::Use(args));
        }
        return choose_list(ws, &scoped, selections, args);
    }
    let named: Vec<_> = scoped
        .iter()
        .copied()
        .filter(|l| named_list(field(l, "name")))
        .collect();
    let named_once = named
        .first()
        .map(|l| field(l, "name"))
        .filter(|first| named.iter().all(|l| fold(field(l, "name")) == fold(first)));
    if adding && hint.is_empty() && !named.is_empty() && named_once.is_none() {
        return choose_list(ws, &named, selections, args);
    }
    let wanted = if creating {
        field(&args, "name")
    } else if !hint.is_empty() {
        &hint
    } else if let Some(name) = named_once {
        name
    } else {
        proposed.map(|l| field(l, "name")).unwrap_or(supplied)
    }
    .to_owned();
    let matches: Vec<_> = scoped
        .iter()
        .copied()
        .filter(|l| fold(field(l, "name")) == fold(&wanted))
        .collect();
    let mut new_list = json!({"name":wanted});
    if let Some(id) = project {
        new_list["projectId"] = json!(id);
    }
    if creating && matches.is_empty() && asks_for_list(message) {
        if let Some(id) = project {
            args["projectId"] = json!(id);
        }
        return Ok(Resolution::Use(args));
    }
    let mut options = matches.iter().map(|l| list_row(ws, l)).collect::<Vec<_>>();
    let missing = options.is_empty();
    if missing {
        options.extend(scoped.iter().map(|l| list_row(ws, l)));
        if (creating || matches!(name, "add_block" | "create_section"))
            && !wanted.trim().is_empty()
            && (creating || !hint.is_empty() || mentions(message, &wanted))
        {
            options.push(OptionRow {
                id: "/create".into(),
                label: format!(
                    "Crear «{wanted}» en {}",
                    project
                        .and_then(|id| projects.iter().find(|p| p["id"] == id))
                        .map(|p| field(p, "name"))
                        .unwrap_or("Sin proyecto")
                ),
            });
        }
    }
    let question = Question {
        key: format!("list/{}/{}", project.unwrap_or(""), fold(&wanted)),
        title: if missing {
            format!("No encontré «{wanted}». Elegí la checklist de destino.")
        } else {
            format!("¿Qué checklist «{wanted}» querés usar?")
        },
        options,
    };
    let id = if question.options.is_empty() {
        return Err(
            "No encontré la checklist. Pedí el nombre de la checklist o permiso para crearla."
                .into(),
        );
    } else if let Some(id) = selected(&question, selections)? {
        id
    } else if !missing && question.options.len() == 1 {
        question.options[0].id.clone()
    } else {
        return Ok(Resolution::Choose(question));
    };
    if id == "/create" {
        return Ok(if creating {
            Resolution::Use(new_list)
        } else {
            Resolution::NewList {
                args,
                list: new_list,
            }
        });
    }
    if creating {
        return Ok(Resolution::Existing(
            json!({"message":"Se encontró la checklist existente","changed":false,
            "target":{"kind":"checklist","id":id},"id":id}),
        ));
    }
    args[key] = json!(id);
    Ok(Resolution::Use(args))
}

fn resolve_service(
    ws: &Value,
    data: &Value,
    args: &Value,
    message: &str,
    selections: &Selections,
) -> Result<Resolution, String> {
    let mut args = args.clone();
    let action = &mut args["action"];
    let installments = rows(data, "installments");
    let collect = action["type"] == "collect";
    let first = installments
        .iter()
        .find(|i| i["id"] == action["installmentId"]);
    let service_id = if collect {
        first.and_then(|i| i["serviceId"].as_str())
    } else {
        action["serviceId"].as_str()
    };
    let Some(proposed) =
        service_id.and_then(|id| rows(data, "services").iter().find(|s| s["id"] == id))
    else {
        return Ok(Resolution::Use(args));
    };
    let customer_id = unique_mention(rows(data, "customers"), message)
        .map(|c| &c["id"])
        .unwrap_or(&proposed["customerId"]);
    let project = if matches!(
        action["type"].as_str(),
        Some("associateService" | "setServiceProject")
    ) {
        None
    } else {
        unique_mention(rows(ws, "projects"), message)
    };
    let services: Vec<_> = rows(data, "services")
        .iter()
        .filter(|s| {
            s["customerId"] == *customer_id
                && (!collect || s["mode"] != "none")
                && project.is_none_or(|p| s["projectId"] == p["id"])
        })
        .collect();
    let customer = rows(data, "customers")
        .iter()
        .find(|c| c["id"] == *customer_id)
        .map(|c| field(c, "name"))
        .unwrap_or("el cliente");
    let question = Question {
        key: format!(
            "service/{}/{}",
            customer_id,
            project.map(|p| field(p, "id")).unwrap_or("")
        ),
        title: format!("¿Qué servicio de {customer} querés usar?"),
        options: services
            .iter()
            .map(|s| OptionRow {
                id: field(s, "id").into(),
                label: format!(
                    "{} › {} · {}",
                    customer,
                    project_name(ws, s),
                    match field(s, "mode") {
                        "monthly" => "Mensual",
                        "oneoff" => "Pago único",
                        _ => "Sin cobro",
                    }
                ),
            })
            .collect(),
    };
    let id = if let Some(id) = selected(&question, selections)? {
        id
    } else {
        match services.as_slice() {
            [] => {
                return Err(format!(
                "No encontré un servicio de {customer} en el proyecto indicado. Revisá el destino."
            ))
            }
            [only] => field(only, "id").to_owned(),
            _ => return Ok(Resolution::Choose(question)),
        }
    };
    if collect {
        for key in ["installmentId", "additionalInstallmentId"] {
            if action[key].is_null() {
                continue;
            }
            let original = installments
                .iter()
                .find(|i| i["id"] == action[key])
                .ok_or("No encontré la cuota indicada.")?;
            let relocated = installments
                .iter()
                .find(|i| i["serviceId"] == id && i["period"] == original["period"])
                .ok_or("El servicio elegido no tiene una cuota para ese período.")?;
            if !relocated["incomeId"].is_null() {
                return Err("Esa cuota ya tiene un cobro registrado.".into());
            }
            action[key] = relocated["id"].clone();
        }
    } else {
        action["serviceId"] = json!(id);
    }
    Ok(Resolution::Use(args))
}

fn resolve_move(
    ws: &Value,
    args: &Value,
    screen: &Value,
    message: &str,
    selections: &Selections,
) -> Result<Resolution, String> {
    let mut updated = args.clone();
    let owns_block = |l: &&Value| {
        rows(l, "loose")
            .iter()
            .chain(rows(l, "sections").iter().flat_map(|s| rows(s, "blocks")))
            .any(|b| b["id"] == args["id"])
    };
    let mut lists = rows(ws, "checklists").iter().filter(owns_block);
    let source = lists
        .next()
        .ok_or("El bloque que querés mover ya no existe.")?;
    if lists.next().is_some() {
        return Err("Más de una checklist contiene el identificador de ese bloque.".into());
    }
    if screen["checklistId"].is_string()
        && source["id"] != screen["checklistId"]
        && !mentions(message, field(source, "name"))
        && !rows(screen, "mentions")
            .iter()
            .any(|item| item["id"] == source["id"])
    {
        return Err(
            "El bloque a mover pertenece a otra checklist. Revisá el origen del pedido.".into(),
        );
    }
    updated["checklistId"] = source["id"].clone();
    let name = updated
        .as_object_mut()
        .and_then(|a| a.remove("destinationName"));
    let parent = updated
        .as_object_mut()
        .and_then(|a| a.remove("destinationProjectName"));
    if updated["destinationChecklistId"].is_string() || name.is_some() {
        let mut to = json!({"checklistId":updated["destinationChecklistId"]});
        if let Some(value) = name {
            to["destinationName"] = value;
        }
        if let Some(value) = parent {
            to["destinationProjectName"] = value;
        }
        match resolve_list(ws, "move_block", &to, screen, message, selections)? {
            Resolution::Use(to) => updated["destinationChecklistId"] = to["checklistId"].clone(),
            Resolution::Choose(question) => return Ok(Resolution::Choose(question)),
            _ => return Err("Elegí una checklist existente para mover el bloque.".into()),
        }
    }
    Ok(Resolution::Use(updated))
}

enum MentionTarget {
    Id(Value),
    Choose(Question),
}

// A source in "de @A en @B" must never win because its name matches the open project.
fn mentioned_destination(
    ws: &Value,
    screen: &Value,
    text: &str,
    selections: &Selections,
    project: bool,
) -> Result<MentionTarget, String> {
    let lists = rows(ws, "checklists");
    let refs = rows(screen, "mentions");
    let utf16: Vec<_> = text.encode_utf16().collect();
    let mut end = 0;
    let mut plain = String::new();
    let mut targets = Vec::new();
    let mut destinations = Vec::new();
    let mut source = false;
    let mut destination = false;
    for item in refs {
        let collection = if item["kind"] == "project" {
            "projects"
        } else {
            "checklists"
        };
        if !rows(ws, collection)
            .iter()
            .any(|row| row["id"] == item["id"] && row["name"] == item["name"])
        {
            return Err("Una mención cambió. Revisá el pedido antes de continuar.".into());
        }
        let start = item["start"].as_u64().unwrap_or(0) as usize;
        let before = fold(&String::from_utf16_lossy(
            utf16.get(end..start).ok_or("Revisá las menciones.")?,
        ));
        end = start + 1 + field(item, "name").encode_utf16().count();
        let last = before.split_whitespace().last().unwrap_or("");
        plain.push_str(&format!(" {before} "));
        if !matches!(before.as_str(), "" | "y" | "e" | "o" | "u") {
            source = matches!(last, "de" | "desde" | "del");
            destination = matches!(last, "en" | "a" | "hacia" | "para" | "al");
        }
        if destination {
            destinations.push(item);
        }
        if !source {
            targets.push(item);
        }
    }
    plain.push_str(&fold(&String::from_utf16_lossy(
        utf16.get(end..).ok_or("Revisá las menciones.")?,
    )));
    let here = [
        "aca",
        "aqui",
        "esta checklist",
        "esta lista",
        "este proyecto",
    ]
    .iter()
    .any(|word| {
        mentions(&plain, word)
            && !["de", "desde"]
                .iter()
                .any(|from| mentions(&plain, &format!("{from} {word}")))
    });
    let explicit = if destinations.is_empty() {
        &targets
    } else {
        &destinations
    };
    if project {
        let projects: Vec<_> = rows(ws, "projects")
            .iter()
            .filter(|p| {
                if here {
                    return !screen["projectId"].is_string() || p["id"] == screen["projectId"];
                }
                explicit.is_empty()
                    || explicit.iter().any(|item| {
                        if item["kind"] == "project" {
                            p["id"] == item["id"]
                        } else {
                            p["id"] == item["projectId"]
                        }
                    })
            })
            .collect();
        if projects.is_empty() {
            return Err("Elegí un proyecto disponible para este cambio.".into());
        }
        if projects.len() == 1
            && (if here {
                screen["projectId"].is_string()
            } else {
                !explicit.is_empty()
            })
        {
            return Ok(MentionTarget::Id(projects[0]["id"].clone()));
        }
        let mut q = project_choice(ws, &projects, "");
        q.key = "mentions/project".into();
        q.title = "¿En qué proyecto querés guardar el cambio?".into();
        return Ok(match selected(&q, selections)? {
            Some(id) => MentionTarget::Id(json!(id)),
            None => MentionTarget::Choose(q),
        });
    }
    let mut candidates: Vec<&Value> = lists
        .iter()
        .filter(|l| {
            if here {
                return if screen["checklistId"].is_string() {
                    l["id"] == screen["checklistId"]
                } else if screen["projectId"].is_string() {
                    l["projectId"] == screen["projectId"]
                } else {
                    true
                };
            }
            explicit.is_empty()
                || explicit.iter().any(|item| {
                    if item["kind"] == "project" {
                        item["id"] == l["projectId"]
                    } else {
                        item["id"] == l["id"]
                    }
                })
        })
        .collect();
    if candidates.is_empty() {
        return Err("No encontré una checklist de destino. Elegí otra o pedí crear una.".into());
    }
    let unambiguous = if here {
        screen["checklistId"].is_string() || screen["projectId"].is_string()
    } else {
        !explicit.is_empty()
    };
    if unambiguous && candidates.len() == 1 {
        return Ok(MentionTarget::Id(candidates[0]["id"].clone()));
    }
    candidates.sort_by_key(|l| list_row(ws, l).label);
    let question = Question {
        key: "mentions/list".into(),
        title: "¿En qué checklist querés guardar el cambio?".into(),
        options: candidates.iter().map(|l| list_row(ws, l)).collect(),
    };
    Ok(match selected(&question, selections)? {
        Some(id) => MentionTarget::Id(json!(id)),
        None => MentionTarget::Choose(question),
    })
}

pub fn prepare_turn(
    db: &mut WorkspaceDb,
    name: &str,
    args: &Value,
    today: &str,
    screen: &Value,
    message: &str,
    selections: &Selections,
) -> Result<Next, String> {
    if name == "finance_action" {
        super::availability::action(&pulso::profile::options(db.connection())?, &args["action"])?;
    }
    if name.starts_with("get_") {
        return super::prepare(db, name, args, today).map(Next::Prepared);
    }
    let (generation, revision, ws) = state(db.connection())?;
    let mut snapshot = DestinationSnapshot {
        generation,
        revision,
        finances: None,
    };
    let mut screen = screen.clone();
    let project_target = matches!(
        name,
        "create_checklist" | "update_project" | "delete_project"
    );
    let list_target = matches!(
        name,
        "create_checklist"
            | "delete_checklist"
            | "update_checklist"
            | "add_block"
            | "create_section"
            | "update_section"
            | "delete_section"
            | "edit_block"
            | "delete_block"
            | "set_task_done"
    );
    if !rows(&screen, "mentions").is_empty()
        && (project_target || list_target || name == "move_block")
    {
        match mentioned_destination(&ws, &screen, message, selections, project_target)? {
            MentionTarget::Choose(q) => return Ok(Next::Choose(q)),
            MentionTarget::Id(id) if project_target => screen["requestedProject"] = id,
            MentionTarget::Id(id) => screen["requestedList"] = id,
        }
    }
    let screen = &screen;
    let message = fold(message);
    let resolved = if matches!(name, "update_project" | "delete_project")
        && screen["requestedProject"].is_string()
    {
        if args["id"] != screen["requestedProject"] {
            return Err(
                "El proyecto indicado no coincide con el del cambio. Revisá el pedido.".into(),
            );
        }
        Resolution::Use(args.clone())
    } else if matches!(name, "create_project" | "update_project" | "delete_project") {
        resolve_project(&ws, name, args, selections)?
    } else if name == "move_block" {
        let mut args = args.clone();
        if screen["requestedList"].is_string() {
            args["destinationChecklistId"] = screen["requestedList"].clone();
        }
        resolve_move(&ws, &args, screen, &message, selections)?
    } else if list_target {
        resolve_list(&ws, name, args, screen, &message, selections)?
    } else if name == "finance_action"
        && (args["action"]["type"] == "collect" || args["action"]["serviceId"].is_string())
    {
        let data = serde_json::to_value(pulso::finance::read(db.connection(), today)?)
            .map_err(super::error)?;
        let resolved = resolve_service(&ws, &data, args, &message, selections)?;
        snapshot.finances = Some(data);
        resolved
    } else {
        Resolution::Use(args.clone())
    };
    Ok(match resolved {
        Resolution::Use(args) => Next::Prepared(prepare_routed(
            db,
            name,
            &args,
            today,
            None,
            Some(&snapshot),
        )?),
        Resolution::NewList { args, list } => Next::Prepared(prepare_routed(
            db,
            name,
            &args,
            today,
            Some(&list),
            Some(&snapshot),
        )?),
        Resolution::Choose(question) => Next::Choose(question),
        Resolution::Existing(preview) => Next::Prepared(Prepared {
            mode: "read".into(),
            preview,
            payload: Value::Null,
            reviews: vec![],
        }),
    })
}
