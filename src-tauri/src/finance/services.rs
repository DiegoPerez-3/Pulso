use super::{dates::*, installed, schedule, LedgerResult};
use chrono::{Datelike, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(super) enum BillingMode {
    Monthly,
    Oneoff,
    None,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct NewService {
    id: String,
    customer_id: String,
    project_id: Option<String>,
    mode: BillingMode,
    amount_cents: Option<i64>,
    billing_day: Option<u32>,
    first_period: Option<String>,
    first_due_date: Option<String>,
}

pub(super) fn valid_id(id: &str) -> LedgerResult<()> {
    if id.trim().is_empty() || id.trim() != id || id.len() > 256 {
        return Err("El identificador no es válido.".into());
    }
    Ok(())
}

pub(super) fn project_exists(db: &Connection, id: &str) -> LedgerResult<()> {
    valid_id(id)?;
    let exists: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM workspace w, json_each(w.document,'$.projects') p
         WHERE w.id=1 AND json_extract(w.document,'$.version')=2 AND json_extract(p.value,'$.id')=?1)",
        [id],|r|r.get(0))?;
    if !exists {
        return Err("Ese proyecto ya no existe en el espacio actual.".into());
    }
    Ok(())
}

fn check_links(db: &Connection) -> LedgerResult<()> {
    if !installed(db)? {
        return Ok(());
    }
    let version: i64 = db.query_row("SELECT version FROM finance_meta WHERE id=1", [], |r| {
        r.get(0)
    })?;
    if version < 4 {
        return Ok(());
    }
    let linked: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_services WHERE project_id IS NOT NULL)
        OR EXISTS(SELECT 1 FROM finance_domains WHERE project_id IS NOT NULL)",
        [],
        |r| r.get(0),
    )?;
    if version >= 8 {
        let mut projects=db.prepare("SELECT project_id FROM finance_budgets UNION SELECT project_id FROM finance_postings WHERE project_id IS NOT NULL UNION SELECT project_id FROM finance_obligations WHERE project_id IS NOT NULL")?;
        for id in projects.query_map([], |r| r.get::<_, String>(0))? {
            project_exists(db, &id?)?;
        }
    }
    if !linked {
        return Ok(());
    }
    // Scan the document only once, even if several services share a project.
    let orphan:bool=db.query_row("WITH linked(id) AS (
        SELECT project_id FROM finance_services WHERE project_id IS NOT NULL
        UNION SELECT project_id FROM finance_domains WHERE project_id IS NOT NULL)
        SELECT EXISTS(SELECT id FROM linked EXCEPT
            SELECT json_extract(p.value,'$.id') FROM workspace w,json_each(w.document,'$.projects') p
            WHERE w.id=1 AND json_extract(w.document,'$.version')=2)",[],|r|r.get(0))?;
    if orphan {
        return Err("Hay servicios o dominios asociados a un proyecto inexistente.".into());
    }
    Ok(())
}

pub fn validate_project_links(db: &Connection) -> Result<(), String> {
    check_links(db).map_err(|e| e.to_string())
}

pub(super) fn create_customer(db: &Connection, id: &str, name: &str) -> LedgerResult<()> {
    valid_id(id)?;
    let name = name.trim();
    if name.is_empty() {
        return Err("Ingresá el nombre del cliente.".into());
    }
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_customers WHERE name=?1 COLLATE NOCASE)",
        [name],
        |r| r.get::<_, bool>(0),
    )? {
        return Err("Ya existe un cliente con ese nombre.".into());
    }
    db.execute(
        "INSERT INTO finance_customers(id,name) VALUES (?1,?2)",
        params![id, name],
    )?;
    Ok(())
}

fn check_pair(db: &Connection, customer: &str, project: &str, service: &str) -> LedgerResult<()> {
    project_exists(db, project)?;
    let duplicate: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_services
            WHERE customer_id=?1 AND project_id=?2 AND id!=?3)",
        params![customer, project, service],
        |r| r.get(0),
    )?;
    if duplicate {
        return Err("Este cliente ya tiene un servicio en el proyecto.".into());
    }
    Ok(())
}

pub(super) fn create_service(
    db: &Connection,
    today: NaiveDate,
    s: &NewService,
) -> LedgerResult<()> {
    valid_id(&s.id)?;
    let exists: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_customers WHERE id=?1)",
        [&s.customer_id],
        |r| r.get(0),
    )?;
    if !exists {
        return Err("No se encontró el cliente.".into());
    }
    if let Some(project) = &s.project_id {
        check_pair(db, &s.customer_id, project, &s.id)?;
    }
    if s.mode == BillingMode::None {
        if s.amount_cents.is_some()
            || s.first_due_date.is_some()
            || s.first_period.is_some()
            || s.billing_day.is_some()
        {
            return Err("Un servicio sin cobro no tiene importe, fecha ni período.".into());
        }
        db.execute(
            "INSERT INTO finance_services(id,customer_id,project_id,mode) VALUES(?1,?2,?3,'none')",
            params![s.id, s.customer_id, s.project_id],
        )?;
        return Ok(());
    }
    let amount = s
        .amount_cents
        .filter(|v| (1..=9_007_199_254_740_991).contains(v))
        .ok_or("El importe debe ser positivo y válido en centavos.")?;
    let due = parse(
        s.first_due_date
            .as_deref()
            .ok_or("Falta el primer vencimiento.")?,
    )?;
    let covered = s.first_period.clone().unwrap_or_else(|| period(due));
    let month = parse(&format!("{covered}-01"))?;
    let monthly = s.mode == BillingMode::Monthly;
    let billing_day = if monthly {
        Some(s.billing_day.unwrap_or(due.day()))
            .filter(|d| (1..=31).contains(d))
            .ok_or("El día de cobro debe estar entre 1 y 31.")
            .map(Some)?
    } else {
        if s.billing_day.is_some() {
            return Err("Un cobro único no tiene día mensual.".into());
        }
        None
    };
    let offset = (due.year() - month.year()) * 12 + due.month() as i32 - month.month() as i32;
    let next_period = if monthly {
        Some(period(add_months(month, 1)?))
    } else {
        None
    };
    let mode = if monthly { "monthly" } else { "oneoff" };
    db.execute(
        "INSERT INTO finance_services(id,customer_id,project_id,mode,amount_cents,billing_day,
              first_period,first_due_date,next_period,due_month_offset)
              VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        params![
            s.id,
            s.customer_id,
            s.project_id,
            mode,
            amount,
            billing_day,
            covered,
            due.to_string(),
            next_period,
            offset
        ],
    )?;
    db.execute(
        "INSERT INTO finance_installments(id,service_id,period,due_date,amount_cents)
               VALUES (?1,?2,?3,?4,?5)",
        params![
            format!("{}:{covered}", s.id),
            s.id,
            covered,
            due.to_string(),
            amount
        ],
    )?;
    if monthly {
        schedule::generate(db, today)?;
    }
    Ok(())
}

pub(super) enum Owner {
    Service,
    Domain,
}
pub(super) fn associate(
    db: &Connection,
    owner: Owner,
    id: &str,
    project: &str,
) -> LedgerResult<()> {
    let table = match owner {
        Owner::Service => "finance_services",
        Owner::Domain => "finance_domains",
    };
    let current: Option<String> = db
        .query_row(
            &format!("SELECT project_id FROM {table} WHERE id=?1"),
            [id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or("No se encontró el registro que se quiere asociar.")?;
    if current
        .as_deref()
        .is_some_and(|existing| existing != project)
    {
        return Err("Este registro ya está asociado a otro proyecto.".into());
    }
    if matches!(owner, Owner::Service) {
        let customer: String = db.query_row(
            "SELECT customer_id FROM finance_services WHERE id=?1",
            [id],
            |r| r.get(0),
        )?;
        check_pair(db, &customer, project, id)?;
    } else {
        project_exists(db, project)?;
    }
    db.execute(
        &format!("UPDATE {table} SET project_id=?1 WHERE id=?2"),
        params![project, id],
    )?;
    Ok(())
}

pub(super) fn create_domain(
    db: &Connection,
    id: &str,
    name: &str,
    due: Option<&str>,
    months: Option<u32>,
    project: Option<&str>,
    client_pays: bool,
) -> LedgerResult<()> {
    valid_id(id)?;
    let name = validate_domain_name(name)?;
    validate_domain_schedule(due, months)?;
    if let Some(project) = project {
        project_exists(db, project)?;
    }
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_domains WHERE lower(rtrim(name,'.'))=?1)",
        [&name],
        |r| r.get::<_, bool>(0),
    )? {
        return Err("Ese dominio ya está registrado.".into());
    }
    db.execute(
        "INSERT INTO finance_domains(id,name,project_name,due_date,period_months,project_id,client_pays)
               VALUES(?1,?2,'',?3,?4,?5,?6)",
        params![id, name, due, months, project, client_pays],
    )?;
    Ok(())
}

fn validate_domain_schedule(due: Option<&str>, months: Option<u32>) -> LedgerResult<()> {
    if months.is_some_and(|value| !(1..=1200).contains(&value)) {
        return Err("Ingresá un período válido en meses.".into());
    }
    if let Some(due) = due {
        let date = parse(due)?;
        if let Some(months) = months {
            add_months(date, months)?;
        }
    }
    Ok(())
}

pub(super) fn update_domain_tracking(
    db: &Connection,
    id: &str,
    expected_due: Option<&str>,
    due: Option<&str>,
    months: Option<u32>,
    client_pays: bool,
) -> LedgerResult<()> {
    validate_domain_schedule(due, months)?;
    if let Some(previous) = expected_due {
        if client_pays || due.is_none_or(|d| d <= previous) {
            return Err("Revisá el responsable y el próximo vencimiento.".into());
        }
    }
    if db.execute(
        "UPDATE finance_domains SET due_date=?1,period_months=?2,client_pays=?3 WHERE id=?4
        AND (?5 IS NULL OR (due_date=?5 AND client_pays=0))",
        params![due, months, client_pays, id, expected_due],
    )? == 0
    {
        return Err(
            "El dominio ya no está disponible o cambió su seguimiento. Volvé a abrir la ficha."
                .into(),
        );
    }
    Ok(())
}

fn validate_domain_name(name: &str) -> LedgerResult<String> {
    let clean = name.trim().trim_end_matches('.').to_lowercase();
    if !clean.contains('.')
        || clean.len() > 253
        || clean.split('.').any(|label| {
            label.is_empty()
                || label.len() > 63
                || label.starts_with('-')
                || label.ends_with('-')
                || !label.chars().all(|c| c.is_alphanumeric() || c == '-')
        })
    {
        return Err("Ingresá un nombre de dominio válido.".into());
    }
    Ok(clean)
}

pub(super) fn update_customer(db: &Connection, id: &str, name: &str) -> LedgerResult<()> {
    let clean = name.trim();
    if clean.is_empty() {
        return Err("Ingresá el nombre del cliente.".into());
    }
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_customers WHERE name=?1 COLLATE NOCASE AND id!=?2)",
        params![clean, id],
        |r| r.get::<_, bool>(0),
    )? {
        return Err("Ya existe otro cliente con ese nombre.".into());
    }
    if db.execute(
        "UPDATE finance_customers SET name=?1 WHERE id=?2",
        params![clean, id],
    )? == 0
    {
        return Err("No se encontró el cliente.".into());
    }
    db.execute(
        "UPDATE finance_obligations SET party=?1 WHERE customer_id=?2",
        params![clean, id],
    )?;
    Ok(())
}

pub(super) fn delete_customer(db: &Connection, id: &str) -> LedgerResult<()> {
    if db
        .prepare("SELECT 1 FROM finance_obligations WHERE customer_id=?1")?
        .exists([id])?
    {
        return Err(
            "Este cliente tiene cuentas registradas. Conservá su ficha para mantener el historial."
                .into(),
        );
    }
    let exists: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_customers WHERE id=?1)",
        [id],
        |r| r.get(0),
    )?;
    if !exists {
        return Err("No se encontró el cliente.".into());
    }
    let has_incomes: bool = db.query_row(
        "SELECT EXISTS(
            SELECT 1 FROM finance_incomes i
            JOIN finance_services s ON s.id = i.service_id
            WHERE s.customer_id = ?1
        )",
        [id],
        |r| r.get(0),
    )?;
    if has_incomes {
        return Err(
            "No se puede eliminar un cliente con cobros registrados. Anulá sus cobros primero."
                .into(),
        );
    }
    db.execute(
        "DELETE FROM finance_installments WHERE service_id IN (SELECT id FROM finance_services WHERE customer_id=?1)",
        [id],
    )?;
    db.execute("DELETE FROM finance_services WHERE customer_id=?1", [id])?;
    db.execute("DELETE FROM finance_customers WHERE id=?1", [id])?;
    Ok(())
}

pub(super) fn set_service_project(
    db: &Connection,
    service_id: &str,
    project_id: Option<&str>,
) -> LedgerResult<()> {
    let customer: String = db
        .query_row(
            "SELECT customer_id FROM finance_services WHERE id=?1",
            [service_id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or("No se encontró el servicio.")?;
    if let Some(pid) = project_id {
        check_pair(db, &customer, pid, service_id)?;
    }
    db.execute(
        "UPDATE finance_services SET project_id=?1 WHERE id=?2",
        params![project_id, service_id],
    )?;
    Ok(())
}

pub(super) fn update_service(
    db: &Connection,
    today: NaiveDate,
    service_id: &str,
    mode: &BillingMode,
    amount_cents: Option<i64>,
    billing_day: Option<u32>,
    from_period: Option<&str>,
    first_due_date: Option<&str>,
) -> LedgerResult<()> {
    let (current_mode, paused, current_day, first_period): (
        String,
        bool,
        Option<u32>,
        Option<String>,
    ) = db
        .query_row(
            "SELECT mode, paused, billing_day, first_period FROM finance_services WHERE id=?1",
            [service_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?
        .ok_or("No se encontró el servicio.")?;

    if !(current_mode=="monthly"&&matches!(mode,BillingMode::Monthly)) &&
        db.prepare("SELECT 1 FROM finance_applications a JOIN finance_installments b ON a.installment_id=b.id WHERE b.service_id=?1 GROUP BY b.id HAVING sum(a.amount_cents)<b.amount_cents")?.exists([service_id])? {
        return Err("Hay cuotas con abonos parciales. Saldalas o anulá sus abonos antes de cambiar la modalidad.".into())
    }
    match mode {
        BillingMode::Monthly => {
            let amount = amount_cents
                .filter(|v| (1..=9_007_199_254_740_991).contains(v))
                .ok_or("El importe debe ser positivo y válido en centavos.")?;
            let day = billing_day
                .filter(|d| (1..=31).contains(d))
                .ok_or("El día de cobro debe estar entre 1 y 31.")?;

            if current_mode == "monthly" {
                let effective_from = from_period.unwrap_or(&period(today)).to_string();
                let start = parse(&format!("{effective_from}-01"))?;
                if period(start) != effective_from || start < period_start(today) {
                    return Err(
                        "Elegí el mes actual o uno posterior para aplicar el cambio.".into(),
                    );
                }
                if current_day != Some(day) {
                    if !paused {
                        schedule::change_billing_day(db, today, service_id, day, &effective_from)?;
                    } else {
                        let mut query = db.prepare(
                            "SELECT id, period, due_date FROM finance_installments
                             WHERE service_id=?1 AND period>=?2 AND income_id IS NULL AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE installment_id=finance_installments.id)",
                        )?;
                        let bills = query
                            .query_map(params![service_id, &effective_from], |r| {
                                Ok((
                                    r.get::<_, String>(0)?,
                                    r.get::<_, String>(1)?,
                                    r.get::<_, String>(2)?,
                                ))
                            })?
                            .collect::<rusqlite::Result<Vec<_>>>()?;
                        for (id, covered, previous) in bills {
                            let due = due_in_month(parse(&previous)?, day)?.to_string();
                            db.execute(
                                "UPDATE finance_installments SET due_date=?1 WHERE id=?2",
                                params![due, id],
                            )?;
                            if first_period.as_deref() == Some(covered.as_str()) {
                                db.execute(
                                    "UPDATE finance_services SET first_due_date=?1 WHERE id=?2",
                                    params![due, service_id],
                                )?;
                            }
                        }
                        db.execute(
                            "UPDATE finance_services SET billing_day=?1 WHERE id=?2",
                            params![day, service_id],
                        )?;
                    }
                }
                db.execute(
                    "UPDATE finance_services SET amount_cents=?1 WHERE id=?2",
                    params![amount, service_id],
                )?;
                db.execute(
                    "UPDATE finance_installments SET amount_cents=?1
                     WHERE service_id=?2 AND income_id IS NULL AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE installment_id=finance_installments.id) AND period>=?3",
                    params![amount, service_id, &effective_from],
                )?;
            } else {
                let due = parse(first_due_date.ok_or("Falta el próximo vencimiento.")?)?;
                let covered = from_period
                    .map(str::to_string)
                    .unwrap_or_else(|| period(due));
                let month = parse(&format!("{covered}-01"))?;
                if period(month) != covered {
                    return Err("El período inicial no es válido.".into());
                }
                let paid_collision: Option<Option<String>> = db
                    .query_row(
                        "SELECT coalesce(income_id,(SELECT income_id FROM finance_applications WHERE installment_id=finance_installments.id LIMIT 1)) FROM finance_installments WHERE service_id=?1 AND period=?2",
                        params![service_id, &covered],
                        |r| r.get(0),
                    )
                    .optional()?;
                if matches!(paid_collision, Some(Some(_))) {
                    return Err(
                        "Ese período ya tiene una cuota cobrada; elegí otro período.".into(),
                    );
                }
                db.execute(
                    "DELETE FROM finance_installments WHERE service_id=?1 AND income_id IS NULL AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE installment_id=finance_installments.id)",
                    [service_id],
                )?;
                let offset =
                    (due.year() - month.year()) * 12 + due.month() as i32 - month.month() as i32;
                let next_period = period(add_months(month, 1)?);
                db.execute(
                    "UPDATE finance_services
                     SET mode='monthly', amount_cents=?1, billing_day=?2,
                         first_period=?3, first_due_date=?4, next_period=?5,
                         due_month_offset=?6, paused=0
                     WHERE id=?7",
                    params![
                        amount,
                        day,
                        &covered,
                        due.to_string(),
                        &next_period,
                        offset,
                        service_id
                    ],
                )?;
                db.execute(
                    "INSERT INTO finance_installments(id,service_id,period,due_date,amount_cents)
                     VALUES (?1,?2,?3,?4,?5)",
                    params![
                        format!("{service_id}:{covered}"),
                        service_id,
                        &covered,
                        due.to_string(),
                        amount
                    ],
                )?;
                schedule::generate(db, today)?;
            }
        }
        BillingMode::Oneoff => {
            if billing_day.is_some() {
                return Err("Un cobro único no tiene día mensual.".into());
            }
            let has_paid: bool = db.query_row(
                "SELECT EXISTS(SELECT 1 FROM finance_installments WHERE service_id=?1 AND (income_id IS NOT NULL OR EXISTS(SELECT 1 FROM finance_applications WHERE installment_id=finance_installments.id)))",
                [service_id],
                |r| r.get(0),
            )?;
            if current_mode == "monthly" && has_paid {
                return Err("Este servicio mensual ya tiene cuotas cobradas. Podés pasarlo a Sin cobro para conservar su historial.".into());
            }
            if current_mode == "oneoff" && has_paid {
                return Err("Este pago único ya fue cobrado.".into());
            }
            let amount = amount_cents
                .filter(|v| (1..=9_007_199_254_740_991).contains(v))
                .ok_or("El importe debe ser positivo y válido en centavos.")?;
            let due = parse(first_due_date.ok_or("Falta la fecha de vencimiento.")?)?;
            let covered = period(due);
            let paid_collision: Option<Option<String>> = db
                .query_row(
                    "SELECT coalesce(income_id,(SELECT income_id FROM finance_applications WHERE installment_id=finance_installments.id LIMIT 1)) FROM finance_installments WHERE service_id=?1 AND period=?2",
                    params![service_id, &covered],
                    |r| r.get(0),
                )
                .optional()?;
            if matches!(paid_collision, Some(Some(_))) {
                return Err("Ese período ya tiene una cuota cobrada.".into());
            }
            db.execute(
                "DELETE FROM finance_installments WHERE service_id=?1 AND income_id IS NULL AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE installment_id=finance_installments.id)",
                [service_id],
            )?;
            db.execute(
                "UPDATE finance_services
                 SET mode='oneoff', amount_cents=?1, billing_day=NULL,
                     first_period=?2, first_due_date=?3, next_period=NULL,
                     due_month_offset=0, paused=0
                 WHERE id=?4",
                params![amount, &covered, due.to_string(), service_id],
            )?;
            db.execute(
                "INSERT INTO finance_installments(id,service_id,period,due_date,amount_cents)
                 VALUES (?1,?2,?3,?4,?5)",
                params![
                    format!("{service_id}:{covered}"),
                    service_id,
                    &covered,
                    due.to_string(),
                    amount
                ],
            )?;
        }
        BillingMode::None => {
            if amount_cents.is_some() || billing_day.is_some() || first_due_date.is_some() {
                return Err("Un servicio sin cobro no tiene importe, fecha ni período.".into());
            }
            db.execute(
                "DELETE FROM finance_installments WHERE service_id=?1 AND income_id IS NULL AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE installment_id=finance_installments.id)",
                [service_id],
            )?;
            db.execute(
                "UPDATE finance_services
                 SET mode='none', amount_cents=NULL, billing_day=NULL,
                     first_period=NULL, first_due_date=NULL, next_period=NULL,
                     due_month_offset=0, paused=0
                 WHERE id=?1",
                [service_id],
            )?;
        }
    }
    Ok(())
}

pub(super) fn delete_service(db: &Connection, service_id: &str) -> LedgerResult<()> {
    let exists: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_services WHERE id=?1)",
        [service_id],
        |r| r.get(0),
    )?;
    if !exists {
        return Err("No se encontró el servicio.".into());
    }
    let has_incomes: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_incomes WHERE service_id=?1)",
        [service_id],
        |r| r.get(0),
    )?;
    if has_incomes {
        return Err(
            "No se puede eliminar un servicio con cobros registrados. Anulá sus cobros primero."
                .into(),
        );
    }
    db.execute(
        "DELETE FROM finance_installments WHERE service_id=?1",
        [service_id],
    )?;
    db.execute("DELETE FROM finance_services WHERE id=?1", [service_id])?;
    Ok(())
}

pub(super) fn update_domain(
    db: &Connection,
    id: &str,
    name: &str,
    project_id: Option<&str>,
    due: Option<&str>,
    months: Option<u32>,
    client_pays: bool,
) -> LedgerResult<()> {
    let clean = validate_domain_name(name)?;
    validate_domain_schedule(due, months)?;
    if let Some(pid) = project_id {
        project_exists(db, pid)?;
    }
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_domains WHERE lower(rtrim(name,'.'))=?1 AND id!=?2)",
        params![&clean, id],
        |r| r.get::<_, bool>(0),
    )? {
        return Err("Ya existe otro dominio con ese nombre.".into());
    }
    let changed = db.execute(
        "UPDATE finance_domains
         SET name=?1, project_id=?2, due_date=?3, period_months=?4, client_pays=?5
         WHERE id=?6",
        params![clean, project_id, due, months, client_pays, id],
    )?;
    if changed == 0 {
        return Err("No se encontró el dominio.".into());
    }
    Ok(())
}

pub(super) fn delete_domain(db: &Connection, id: &str) -> LedgerResult<()> {
    let exists: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_domains WHERE id=?1)",
        [id],
        |r| r.get(0),
    )?;
    if !exists {
        return Err("No se encontró el dominio.".into());
    }
    let has_renewals: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_renewals WHERE domain_id=?1)",
        [id],
        |r| r.get(0),
    )?;
    if has_renewals {
        return Err("Este dominio tiene gastos de renovación registrados. Eliminá primero la renovación en Finanzas si fue cargada por error.".into());
    }
    db.execute("DELETE FROM finance_domains WHERE id=?1", [id])?;
    Ok(())
}

pub(super) fn unlink_project_relations(db: &Connection, project_id: &str) -> LedgerResult<()> {
    valid_id(project_id)?;
    if db
        .prepare("SELECT 1 FROM finance_budgets WHERE project_id=?1")?
        .exists([project_id])?
    {
        return Err("Quitá el presupuesto acordado antes de desvincular este proyecto.".into());
    }
    db.execute(
        "UPDATE finance_postings SET project_id=NULL WHERE project_id=?1",
        [project_id],
    )?;
    db.execute(
        "UPDATE finance_obligations SET project_id=NULL WHERE project_id=?1",
        [project_id],
    )?;
    db.execute(
        "UPDATE finance_services SET project_id=NULL WHERE project_id=?1",
        [project_id],
    )?;
    db.execute(
        "UPDATE finance_domains SET project_id=NULL, project_name='Sin proyecto' WHERE project_id=?1",
        [project_id],
    )?;
    Ok(())
}

pub(super) fn resolve_income_service(
    db: &Connection,
    customer_id: Option<&str>,
    new_customer_id: Option<&str>,
    new_customer_name: Option<&str>,
    service_id: Option<&str>,
    project_id: Option<&str>,
) -> LedgerResult<String> {
    if let Some(pid) = project_id {
        project_exists(db, pid)?;
    }
    if (new_customer_id.is_some() || new_customer_name.is_some())
        && (customer_id.is_some() || service_id.is_some())
    {
        return Err("Elegí un cliente existente o creá uno nuevo.".into());
    }
    if let Some(sid) = service_id {
        let exists: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM finance_services WHERE id=?1 AND (?2 IS NULL OR customer_id=?2) AND (?3 IS NULL OR project_id=?3))",
            params![sid,customer_id,project_id],
            |r| r.get(0),
        )?;
        if !exists {
            return Err("No se encontró el servicio seleccionado.".into());
        }
        return Ok(sid.to_string());
    }
    let cid = if let Some(cid) = customer_id {
        let exists: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM finance_customers WHERE id=?1)",
            [cid],
            |r| r.get(0),
        )?;
        if !exists {
            return Err("No se encontró el cliente seleccionado.".into());
        }
        cid.to_string()
    } else {
        let new_id = new_customer_id.ok_or("Elegí o creá un cliente para registrar el ingreso.")?;
        let new_name = new_customer_name.ok_or("Ingresá el nombre del cliente.")?;
        create_customer(db, new_id, new_name)?;
        new_id.to_string()
    };
    let existing: Option<String> = if let Some(pid) = project_id {
        db.query_row(
            "SELECT id FROM finance_services WHERE customer_id=?1 AND project_id=?2 LIMIT 1",
            params![&cid, pid],
            |r| r.get(0),
        )
        .optional()?
    } else {
        db.query_row(
            "SELECT id FROM finance_services WHERE customer_id=?1 AND project_id IS NULL ORDER BY id LIMIT 1",
            [&cid],
            |r| r.get(0),
        )
        .optional()?
    };
    if let Some(found) = existing {
        return Ok(found);
    }
    let created_service_id = format!("svc:{}:{}", cid, project_id.unwrap_or("none"));
    let unique_service_id = if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_services WHERE id=?1)",
        [&created_service_id],
        |r| r.get::<_, bool>(0),
    )? {
        format!(
            "{created_service_id}:{}",
            db.query_row(
                "SELECT coalesce(max(rowid),0)+1 FROM finance_services",
                [],
                |r| r.get::<_, i64>(0)
            )?
        )
    } else {
        created_service_id
    };
    db.execute(
        "INSERT INTO finance_services(id,customer_id,project_id,mode) VALUES(?1,?2,?3,'none')",
        params![&unique_service_id, &cid, project_id],
    )?;
    Ok(unique_service_id)
}
