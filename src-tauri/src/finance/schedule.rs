use super::{dates::*, LedgerResult};
use chrono::{Datelike, Duration, Months, NaiveDate};
use rusqlite::{params, Connection};

pub(super) fn change_billing_day(
    db: &Connection,
    today: NaiveDate,
    service: &str,
    day: u32,
    from: &str,
) -> LedgerResult<()> {
    let start = parse(&format!("{from}-01"))?;
    if !(1..=31).contains(&day) || period(start) != from || start < period_start(today) {
        return Err("Elegí un día válido y el mes actual o uno posterior.".into());
    }
    let (mode, first, next): (String, Option<String>, Option<String>) = db.query_row(
        "SELECT mode,first_period,next_period FROM finance_services WHERE id=?1",
        [service],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    if mode != "monthly" {
        return Err("Sólo un servicio mensual tiene día de cobro.".into());
    }
    if start
        > parse(&format!(
            "{}-01",
            next.ok_or("El servicio no tiene un calendario válido.")?
        ))?
    {
        return Err("El cambio queda fuera del calendario generado del servicio.".into());
    }
    let mut query = db.prepare(
        "SELECT id,period,due_date FROM finance_installments
        WHERE service_id=?1 AND period>=?2 AND income_id IS NULL AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE installment_id=finance_installments.id)",
    )?;
    let bills = query
        .query_map(params![service, from], |r| {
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
        if first.as_deref() == Some(covered.as_str()) {
            db.execute(
                "UPDATE finance_services SET first_due_date=?1 WHERE id=?2",
                params![due, service],
            )?;
        }
    }
    db.execute(
        "UPDATE finance_services SET billing_day=?1 WHERE id=?2",
        params![day, service],
    )?;
    Ok(())
}

pub(super) fn generate(db: &Connection, today: NaiveDate) -> LedgerResult<()> {
    let end = add_months(period_start(today), 12)?;
    let mut query = db.prepare(
        "SELECT id, amount_cents, billing_day, next_period, due_month_offset
         FROM finance_services
         WHERE mode = 'monthly' AND paused = 0
         AND next_period <= ?1",
    )?;
    let rows = query.query_map([period(end)], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, u32>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i32>(4)?,
        ))
    })?;
    for row in rows.collect::<rusqlite::Result<Vec<_>>>()? {
        let (service, amount, day, next, offset) = row;
        let mut month = parse(&format!("{next}-01"))?;
        while month <= end {
            let covered = period(month);
            let due = due_in_month(shift_month(month, offset)?, day)?;
            db.execute(
                "INSERT INTO finance_installments
                   (id, service_id, period, due_date, amount_cents)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(service_id, period) DO NOTHING",
                params![
                    format!("{service}:{covered}"),
                    service,
                    covered,
                    due.to_string(),
                    amount
                ],
            )?;
            month = add_months(month, 1)?;
        }
        db.execute(
            "UPDATE finance_services SET next_period = ?1 WHERE id = ?2",
            params![period(month), service],
        )?;
    }
    Ok(())
}

pub(super) fn seed(db: &Connection, today: NaiveDate) -> LedgerResult<()> {
    // Use an April for which the example's actual receipt (May 3) can be entered.
    let year = today.year() - i32::from((today.month(), today.day()) < (5, 3));
    if year < 1 {
        return Err("La fecha elegida es demasiado antigua.".into());
    }
    let april = format!("{year:04}-04");
    let february = format!("{year:04}-02");
    db.execute(
        "INSERT INTO finance_customers VALUES ('meridiano','Meridiano'),('norte','Casa Norte')",
        [],
    )?;
    db.execute(
        "INSERT INTO finance_services
           (id,customer_id,mode,amount_cents,billing_day,first_period,next_period,first_due_date)
         VALUES ('meridiano','meridiano','monthly',10000,10,?1,?1,?1||'-10'),
                ('norte','norte','monthly',2500000,10,?2,?2,?2||'-10')",
        params![april, february],
    )?;
    db.execute(
        "INSERT INTO finance_expenses (id, description, paid_on, amount_cents)
         VALUES ('initial-hosting', 'Infraestructura · Casa Norte', ?1, 5000000),
                ('initial-investment', 'Puesta en marcha · Meridiano', ?2, 6000)",
        params![format!("{year:04}-01-15"), format!("{year:04}-03-20")],
    )?;
    db.execute(
        "INSERT INTO finance_incomes
           (id, service_id, description, paid_on, amount_cents)
         VALUES ('norte-advance','norte','Adelanto · febrero y marzo', ?1,5000000)",
        [format!("{year:04}-02-03")],
    )?;
    generate(db, today)?;
    db.execute(
        "UPDATE finance_installments
         SET income_id = 'norte-advance'
         WHERE service_id = 'norte'
         AND period IN (?1, ?2)",
        params![february, format!("{year:04}-03")],
    )?;

    for (id, domain, customer, days) in [
        ("domain-norte", "casanorte.com.ar", "Casa Norte", 1),
        ("domain-atlas", "estudioatlas.com", "Estudio Atlas", 6),
        ("domain-meridiano", "meridiano.studio", "Meridiano", 25),
    ] {
        db.execute(
            "INSERT INTO finance_domains
               (id, name, project_name, due_date, period_months)
             VALUES (?1, ?2, ?3, ?4,12)",
            params![
                id,
                domain,
                customer,
                (today + Duration::days(days)).to_string()
            ],
        )?;
    }
    let lectura = today + Duration::days(3);
    db.execute(
        "INSERT INTO finance_subscriptions
                  (id, name, currency, price_cents, due_date, billing_day)
                VALUES ('sub-nube', 'Nube personal', 'USD', 800, ?1, ?2),
                       ('sub-lectura', 'Lectura digital', 'ARS', 1250000, ?3, ?4)",
        params![
            today.to_string(),
            today.day(),
            lectura.to_string(),
            lectura.day()
        ],
    )?;
    let previous = lectura
        .checked_sub_months(Months::new(1))
        .ok_or("Fecha fuera de rango")?;
    db.execute(
        "INSERT INTO finance_personal_payments
           (id,subscription_id,due_date,paid_on,amount_cents)
         VALUES ('lectura-first','sub-lectura', ?1, ?1,1250000)",
        [previous.to_string()],
    )?;
    Ok(())
}

pub(super) fn set_paused(
    db: &Connection,
    service: &str,
    paused: bool,
    today: NaiveDate,
) -> LedgerResult<()> {
    let (day, old, first, offset): (Option<u32>, bool, Option<String>, i32) = db.query_row(
        "SELECT billing_day, paused, first_period, due_month_offset FROM finance_services WHERE id=?1",
        [service],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let day = day.ok_or("Este cliente recibió un pago sin continuidad y no tiene cuotas.")?;
    if old == paused {
        return Ok(());
    }
    if paused {
        db.execute(
            "DELETE
         FROM finance_installments
         WHERE service_id = ?1
         AND due_date > ?2
         AND period IS NOT ?3
         AND income_id IS NULL AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE installment_id=finance_installments.id)",
            params![service, today.to_string(), first],
        )?;
        db.execute(
            "UPDATE finance_services SET paused = 1 WHERE id = ?1",
            [service],
        )?;
    } else {
        let month = period_start(today);
        let next = if due_in_month(month, day)? < today {
            add_months(month, 1)?
        } else {
            month
        };
        // An early resumption must respect the agreed first due date. A late
        // resumption keeps that unpaid installment and skips intervening months.
        let next_covered = shift_month(next, -offset)?;
        let first_month = first
            .as_deref()
            .map(|p| parse(&format!("{p}-01")))
            .transpose()?
            .map_or(next_covered, |month| month.max(next_covered));
        db.execute(
            "UPDATE finance_services
             SET paused = 0, next_period = ?1
             WHERE id = ?2",
            params![period(first_month), service],
        )?;
        generate(db, today)?;
    }
    Ok(())
}
