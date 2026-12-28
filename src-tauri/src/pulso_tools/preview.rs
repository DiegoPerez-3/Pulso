use serde_json::{json, Value};

fn find(data: &Value, collection: &str, id: &Value) -> Value {
    if !id.is_string() {
        return Value::Null;
    }
    data[collection]
        .as_array()
        .and_then(|all| all.iter().find(|row| row["id"] == *id))
        .cloned()
        .unwrap_or(Value::Null)
}
fn row(before: &Value, after: &Value, collection: &str, id: &Value) -> Value {
    let old = find(before, collection, id);
    if old.is_null() {
        find(after, collection, id)
    } else {
        old
    }
}
fn label(value: &Value) -> Option<&str> {
    value["name"]
        .as_str()
        .or_else(|| value["description"].as_str())
}
pub(super) fn pesos(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let digits = (cents.unsigned_abs() / 100).to_string();
    let fraction = cents.unsigned_abs() % 100;
    let mut grouped = String::new();
    for (index, c) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index) % 3 == 0 {
            grouped.push('.');
        }
        grouped.push(c);
    }
    format!("{sign}$ {grouped},{fraction:02} ARS")
}
fn date(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(|day| day.split('-').rev().collect::<Vec<_>>().join("/"))
}
fn mode(value: &Value) -> &str {
    match value.as_str() {
        Some("monthly") => "Mensual",
        Some("oneoff") => "Pago único",
        Some("none") => "Sin cobro",
        _ => "Servicio",
    }
}
fn add(out: &mut Value, key: &str, value: Option<Value>) {
    if let Some(value) = value {
        out[key] = value;
    }
}

pub(super) fn finance(
    action: &Value,
    before: &Value,
    after: &Value,
    ws: &Value,
    today: &str,
) -> Value {
    let kind = action["type"].as_str().unwrap_or_default();
    let mut out =
        json!({"title":super::catalog::finance_label(kind),"target":{"kind":"finance","id":""}});
    let first = &action["parts"][0];
    let installment = row(
        before,
        after,
        "installments",
        action
            .get("installmentId")
            .unwrap_or(&first["installmentId"]),
    );
    let obligation = row(before, after, "obligations", &first["obligationId"]);
    let income = row(
        before,
        after,
        "incomes",
        action.get("incomeId").unwrap_or(&action["id"]),
    );
    let service_id = action
        .get("serviceId")
        .or_else(|| installment.get("serviceId"))
        .or_else(|| income.get("serviceId"))
        .unwrap_or(&action["id"]);
    let service = row(before, after, "services", service_id);
    let customer_id = action
        .get("customerId")
        .or_else(|| service.get("customerId"))
        .unwrap_or(&action["id"]);
    let customer = row(before, after, "customers", customer_id);
    add(&mut out, "Cliente", label(&customer).map(|s| json!(s)));
    let project_id = action
        .get("projectId")
        .filter(|v| v.is_string())
        .or_else(|| action["cost"].get("projectId"))
        .or_else(|| obligation.get("projectId"))
        .or_else(|| service.get("projectId"))
        .unwrap_or(&Value::Null);
    let project = find(ws, "projects", project_id);
    add(&mut out, "Proyecto", label(&project).map(|s| json!(s)));
    if !service.is_null() || kind == "createService" {
        let service_mode = action.get("mode").unwrap_or(&service["mode"]);
        out["Servicio"] = json!(format!(
            "{} · {}",
            label(&project).unwrap_or("Sin proyecto"),
            mode(service_mode)
        ));
    } else {
        add(&mut out, "Proyecto", label(&project).map(|s| json!(s)));
    }
    let payment = row(before, after, "personalPayments", &action["paymentId"]);
    let subscription_id = action
        .get("subscriptionId")
        .or_else(|| payment.get("subscriptionId"))
        .unwrap_or(&action["id"]);
    let subscription = row(before, after, "subscriptions", subscription_id);
    add(
        &mut out,
        "Suscripción",
        label(&subscription).map(|s| json!(s)),
    );
    for (collection, id_key, title) in [
        ("domains", "domainId", "Dominio"),
        ("subscriptions", "subscriptionId", "Suscripción"),
        ("expenses", "expenseId", "Gasto"),
        ("incomes", "incomeId", "Ingreso"),
    ] {
        let item = row(
            before,
            after,
            collection,
            action.get(id_key).unwrap_or(&action["id"]),
        );
        add(&mut out, title, label(&item).map(|s| json!(s)));
    }
    if kind.starts_with("update") {
        add(&mut out, "Nuevo nombre", action.get("name").cloned());
        add(
            &mut out,
            "Nuevo concepto",
            action.get("description").cloned(),
        );
    }
    let mut installments = Vec::new();
    for key in ["installmentId", "additionalInstallmentId"] {
        let i = find(before, "installments", &action[key]);
        if !i.is_null() {
            installments.push(i);
        }
    }
    let amount = if kind == "collect" {
        Some(
            installments
                .iter()
                .filter_map(|i| i["amountCents"].as_i64())
                .sum(),
        )
    } else {
        action["amountCents"].as_i64()
    };
    let movement = if kind.contains("Expense") {
        row(before, after, "expenses", &action["expenseId"])
    } else {
        row(before, after, "incomes", &action["incomeId"])
    };
    let fallback = match kind {
        "collect" if action["incomeId"].is_null() => json!("company:general"),
        "paySubscription" => json!("personal:general"),
        _ => Value::Null,
    };
    let account_id = action
        .get("accountId")
        .or_else(|| movement.get("accountId"))
        .or_else(|| payment.get("accountId"))
        .unwrap_or(&fallback);
    let account = find(after, "accounts", account_id);
    let space = find(
        after,
        "spaces",
        action.get("spaceId").unwrap_or(&account["spaceId"]),
    );
    add(&mut out, "Espacio", label(&space).map(|s| json!(s)));
    add(&mut out, "Cuenta", label(&account).map(|s| json!(s)));
    let destination = find(after, "accounts", &action["destinationAccountId"]);
    add(&mut out, "Destino", label(&destination).map(|s| json!(s)));
    let category = find(after, "categories", &action["categoryId"]);
    add(&mut out, "Categoría", label(&category).map(|s| json!(s)));
    if action["treatment"] == "advance" || kind == "renew" {
        out["Tratamiento"] = json!(format!(
            "Adelanto de {} sin débito de cuenta",
            action["cost"]["payer"]
                .as_str()
                .or_else(|| action["payer"].as_str())
                .or_else(|| after["legacyParticipants"][0].as_str())
                .unwrap_or("aportante sin indicar")
        ));
    }
    if matches!(kind, "collect" | "settle") && action["incomeId"].is_string() {
        out["Aplicación"] = json!("Vincular ingreso existente · sin otro ingreso en caja");
    }
    let usd = account["currency"] == "USD" || action["currency"] == "USD";
    let money = |cents: i64| {
        if usd {
            json!(format!(
                "{}USD {}.{:02}",
                if cents < 0 { "-" } else { "" },
                cents.unsigned_abs() / 100,
                cents.unsigned_abs() % 100
            ))
        } else {
            json!(pesos(cents))
        }
    };
    add(&mut out, "Importe", amount.map(money));
    if kind == "createObligation" || !obligation.is_null() {
        let o = if kind == "createObligation" {
            action
        } else {
            &obligation
        };
        out[if o["payable"] == true {
            "Por pagar"
        } else {
            "Por cobrar"
        }] = o["party"].clone();
        out["Concepto"] = o["description"].clone();
        out["Vence"] = json!(date(&o["dueDate"]));
    }
    if kind == "settle" {
        for (idx, part) in action["parts"].as_array().into_iter().flatten().enumerate() {
            let b = find(before, "installments", &part["installmentId"]);
            let label = b["period"].as_str().unwrap_or("Cuenta");
            let n = part["amountCents"].as_i64().unwrap_or_default();
            let old = part["expectedRemainingCents"].as_i64().unwrap_or_default();
            out[format!("{} · {label}", idx + 1)] =
                json!({"Antes":money(old),"Después":money(old-n)});
        }
    }
    if action["cost"]["reimburseBy"].is_string() {
        out["Reintegra"] = action["cost"]["reimburseBy"].clone();
        out["Vence"] = json!(date(&action["cost"]["dueDate"]));
    }
    if kind == "createPayout" {
        out["Recibe"] = action["person"].clone();
    }
    if kind == "createCategoryBudget" {
        out["Mes"] = action["month"].clone();
        out["Categoría"] = find(before, "categories", &action["categoryId"])["name"].clone();
        out["Aviso"] = json!(format!("{} %", action["threshold"]));
    }
    if kind == "setBudget" {
        out["Acuerdo anterior"] = action["expectedAmountCents"]
            .as_i64()
            .map(money)
            .unwrap_or(json!("Sin definir"));
    }
    if kind == "createRule" {
        out["Vigente desde"] = json!(date(&action["effectiveOn"]));
        out["Recuperación"] = json!(match action["recovery"].as_str() {
            Some("oldest") => "Más antiguos primero",
            Some("newest") => "Más recientes primero",
            _ => "Sin recuperación automática",
        });
        let people = action["participants"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|p| {
                format!(
                    "{} {} %",
                    p["name"].as_str().unwrap_or_default(),
                    p["points"].as_i64().unwrap_or_default() as f64 / 100.
                )
            })
            .collect::<Vec<_>>();
        out["Reparto"] = if people.is_empty() {
            json!("Sin socios")
        } else {
            json!(people.join(" · "))
        };
    }
    for (item, key) in [
        (&account, "Saldo de la cuenta"),
        (&destination, "Saldo de destino"),
    ] {
        if item.is_null() {
            continue;
        }
        let prior = find(before, "accounts", &item["id"]);
        if let (Some(old), Some(new)) = (
            prior["balanceCents"].as_i64(),
            item["balanceCents"].as_i64(),
        ) {
            out[key] = json!({"Antes":money(old),"Después":money(new)});
        } else {
            out[key] = json!("Sin saldo inicial")
        }
    }
    if kind == "collect" {
        out["Pendiente de las cuotas"] = json!({"Antes":money(installments.iter().filter(|i|i["incomeId"].is_null()).map(|i|i["amountCents"].as_i64().unwrap_or(0)).sum()),"Después":money(0)});
    }
    if matches!(kind, "deleteIncome" | "deleteExpense") && movement["appliedCents"].is_number() {
        out["Saldo que vuelve a quedar pendiente"] =
            money(movement["appliedCents"].as_i64().unwrap());
    }
    if let Some(price) = action["priceCents"].as_i64() {
        out["Precio del plan"] = if action["currency"] == "USD" {
            json!(format!("USD {}.{:02}", price / 100, price % 100))
        } else {
            json!(pesos(price))
        };
    }
    let periods: Vec<_> = installments
        .iter()
        .filter_map(|i| i["period"].as_str())
        .collect();
    if !periods.is_empty() {
        out["Períodos cubiertos"] = json!(periods);
    }
    for (key, title) in [
        ("paidOn", "Fecha efectiva"),
        ("dueDate", "Vencimiento"),
        ("nextDate", "Próximo vencimiento"),
        ("firstDueDate", "Primer vencimiento"),
    ] {
        add(&mut out, title, date(&action[key]).map(|s| json!(s)));
    }
    for (key, title) in [
        ("fromPeriod", "Desde el período"),
        ("firstPeriod", "Primer período"),
        ("billingDay", "Día de cobro"),
        ("periodMonths", "Período de renovación en meses"),
    ] {
        add(
            &mut out,
            title,
            action.get(key).filter(|v| !v.is_null()).cloned(),
        );
    }
    add(&mut out, "Cobros pausados", action.get("paused").cloned());
    add(
        &mut out,
        "Paga el cliente",
        action.get("clientPays").cloned(),
    );
    if kind.starts_with("delete") {
        let (collection, key) = match kind {
            "deleteCustomer" => ("customers", "customerId"),
            "deleteService" => ("services", "serviceId"),
            "deleteDomain" => ("domains", "domainId"),
            "deleteSubscription" => ("subscriptions", "subscriptionId"),
            "deletePersonalPayment" => ("personalPayments", "paymentId"),
            "deleteExpense" => ("expenses", "expenseId"),
            _ => ("incomes", "incomeId"),
        };
        let old = find(before, collection, &action[key]);
        add(
            &mut out,
            "Importe eliminado",
            old["amountCents"].as_i64().map(money),
        );
        add(
            &mut out,
            "Fecha del registro",
            date(&old["paidOn"]).map(|s| json!(s)),
        );
        let mut effects = Vec::new();
        for (collection, title) in [
            ("customers", "clientes"),
            ("services", "servicios"),
            ("installments", "cuotas"),
            ("domains", "dominios"),
            ("subscriptions", "suscripciones"),
            ("personalPayments", "pagos personales"),
            ("expenses", "gastos"),
            ("incomes", "ingresos"),
        ] {
            let old = before[collection]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default();
            let next = after[collection]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default();
            let removed = old
                .iter()
                .filter(|r| !next.iter().any(|n| r["id"] == n["id"]))
                .count();
            if removed > 0 {
                effects.push(format!("{removed} {title} eliminados"));
            }
        }
        out["Efectos"] = json!(effects);
    }
    let space_id = action["spaceId"]
        .as_str()
        .or_else(|| account["spaceId"].as_str())
        .or_else(|| movement["spaceId"].as_str())
        .unwrap_or("company");
    let unit = if usd { "USD" } else { "ARS" };
    let prior = super::queries::scope_totals(before, today, space_id, unit);
    let next = super::queries::scope_totals(after, today, space_id, unit);
    for (key, title) in [
        ("receivableCents", "Por cobrar"),
        ("payableCents", "Por pagar"),
    ] {
        if prior[key] != next[key] {
            out[title.to_owned() + " en el espacio"] = json!({"Antes":money(prior[key].as_i64().unwrap_or_default()),"Después":money(next[key].as_i64().unwrap_or_default())});
        }
    }
    if prior["distribution"] != next["distribution"] {
        let mut names = std::collections::BTreeSet::new();
        for v in [&prior, &next] {
            for r in v["distribution"].as_array().into_iter().flatten() {
                if let Some(person) = r["person"].as_str() {
                    names.insert(person);
                }
            }
        }
        for person in names {
            let due = |v: &Value| {
                v["distribution"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|r| r["person"] == person)
                    .map_or(0, |r| {
                        r["profitCents"].as_i64().unwrap_or_default()
                            + r["recoveredCents"].as_i64().unwrap_or_default()
                            - r["deliveredCents"].as_i64().unwrap_or_default()
                    })
            };
            if due(&prior) != due(&next) {
                out[format!("Por entregar a {person}")] =
                    json!({"Antes":money(due(&prior)),"Después":money(due(&next))});
            }
        }
    }
    let old = super::queries::totals(before, today);
    let new = super::queries::totals(after, today);
    for (index, key) in ["firstProfitCents", "secondProfitCents"].iter().enumerate() {
        if let Some(person) = after["legacyParticipants"][index].as_str() {
            if old[*key] != new[*key] {
                out[format!("Ganancia de {person}")] = json!({
                    "Antes": pesos(old[*key].as_i64().unwrap_or(0)),
                    "Después": pesos(new[*key].as_i64().unwrap_or(0))
                });
            }
        }
    }
    for (key, title) in [
        ("remainingCents", "Saldo por recuperar"),
        ("personalPaidCents", "Pagado personal este mes"),
    ] {
        if old[key] != new[key] {
            out[title] = json!({"Antes":pesos(old[key].as_i64().unwrap_or(0)),"Después":pesos(new[key].as_i64().unwrap_or(0))});
        }
    }
    out
}

pub(super) fn workspace(
    title: &str,
    name: &str,
    before: &Value,
    after: &Value,
    document: &Value,
    target: &Value,
) -> Value {
    let current = if after.is_null() { before } else { after };
    let entity = label(current)
        .or_else(|| current["title"].as_str())
        .or_else(|| current["text"].as_str());
    let mut out = json!({"title":title,"target":target});
    add(&mut out, "Elemento", entity.map(|s| json!(s)));
    if target["kind"] == "checklist" {
        let list = find(document, "checklists", &target["id"]);
        add(
            &mut out,
            "Proyecto",
            label(&find(document, "projects", &list["projectId"])).map(|s| json!(s)),
        );
        add(&mut out, "Checklist", label(&list).map(|s| json!(s)));
    }
    if name == "move_block" {
        out["Texto"] = before["block"]["text"].clone();
        let describe = |record: &Value| {
            let list = find(document, "checklists", &record["checklistId"]);
            let section = find(&list, "sections", &record["sectionId"]);
            format!(
                "{} · {}",
                label(&list).unwrap_or("Checklist"),
                section["title"].as_str().unwrap_or("Bloques sueltos")
            )
        };
        out["Desde"] = json!(describe(before));
        out["Hasta"] = json!(describe(after));
        out["Ubicación"] = json!(if after["beforeId"].is_string() {
            "Antes del bloque seleccionado"
        } else {
            "Al final de la sección"
        });
        return out;
    }
    if name.starts_with("delete_") {
        let sections = before["sections"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        let blocks = before["loose"].as_array().map_or(0, Vec::len)
            + before["blocks"].as_array().map_or(0, Vec::len)
            + sections
                .iter()
                .map(|s| s["blocks"].as_array().map_or(0, Vec::len))
                .sum::<usize>();
        out["Efecto"] = json!(match name {
            "delete_project" =>
                "Se elimina el proyecto y se desvinculan sus checklists, servicios y dominios.",
            "delete_group" => "Los proyectos del grupo pasan a Sin grupo.",
            "delete_checklist" =>
                "Se elimina la checklist con todas sus secciones, tareas y párrafos.",
            "delete_section" => "Se elimina la sección con todas sus tareas y párrafos.",
            "delete_reminder" if before["repeat"].is_string() =>
                "Se eliminan todas las fechas de esta serie.",
            "delete_reminder" => "El aviso deja de aparecer en la agenda.",
            _ => "Se elimina el bloque seleccionado.",
        });
        if blocks > 0 {
            out["Bloques incluidos"] = json!(blocks);
        }
        return out;
    }
    let mut changes = Vec::new();
    for (key, title) in [
        ("name", "Nombre"),
        ("title", "Título"),
        ("text", "Texto"),
        ("status", "Estado"),
        ("color", "Color"),
        ("description", "Descripción"),
        ("groupId", "Grupo"),
        ("projectId", "Proyecto"),
        ("startOn", "Inicio"),
        ("dueOn", "Entrega prevista"),
        ("deliveredOn", "Entrega efectiva"),
        ("done", "Completada"),
        ("collapsed", "Plegado"),
        ("date", "Fecha"),
        ("time", "Hora local"),
        ("duration", "Duración en minutos"),
        ("repeat", "Repetición"),
        ("until", "Repetir hasta"),
        ("note", "Nota"),
    ] {
        if before[key] == after[key] {
            continue;
        }
        let display = |value: &Value| -> Value {
            if value.is_null() {
                return json!("Sin asignar");
            }
            if key == "projectId" || key == "groupId" {
                let record = find(
                    document,
                    if key == "projectId" {
                        "projects"
                    } else {
                        "groups"
                    },
                    value,
                );
                return json!(label(&record).unwrap_or("Sin asignar"));
            }
            if key == "repeat" {
                return json!(match value.as_str() {
                    Some("daily") => "Todos los días",
                    Some("weekly") => "Cada semana",
                    Some("monthly") => "Cada mes",
                    _ => "Cada año",
                });
            }
            if ["startOn", "dueOn", "deliveredOn", "date", "until"].contains(&key) {
                return json!(date(value));
            }
            value.clone()
        };
        let mut change = json!({"Campo":title,"Después":display(&after[key])});
        if !before.is_null() {
            change["Antes"] = display(&before[key]);
        }
        changes.push(change);
    }
    if name == "update_reminder" && before["repeat"].is_string() {
        out["Alcance"] = json!("Toda la serie, incluidas las fechas anteriores.");
    }
    out["Cambios"] = json!(changes);
    out
}
