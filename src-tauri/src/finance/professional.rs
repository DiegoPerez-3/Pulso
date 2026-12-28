use super::{
    accounts,
    actions::{payment_date, positive_amount},
    dates::parse,
    services::{project_exists, valid_id},
    LedgerResult,
};
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Obligation {
    pub id: String,
    pub space_id: String,
    pub currency: String,
    pub project_id: Option<String>,
    pub party: String,
    pub description: String,
    pub payable: bool,
    pub due_date: String,
    pub amount_cents: i64,
}
#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Part {
    installment_id: Option<String>,
    obligation_id: Option<String>,
    amount_cents: i64,
    expected_remaining_cents: i64,
}
#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Settlement {
    id: String,
    space_id: String,
    currency: String,
    account_id: String,
    paid_on: String,
    amount_cents: i64,
    parts: Vec<Part>,
    income_id: Option<String>,
    #[serde(default)]
    confirm_new: bool,
}
#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Participant {
    pub name: String,
    pub points: i64,
}
#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Rule {
    pub space_id: String,
    pub currency: String,
    pub effective_on: String,
    pub recovery: String,
    pub participants: Vec<Participant>,
}
#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Payout {
    pub id: String,
    pub space_id: String,
    pub currency: String,
    pub account_id: String,
    pub paid_on: String,
    pub person: String,
    pub amount_cents: i64,
}
#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Cost {
    pub project_id: Option<String>,
    pub payer: Option<String>,
    pub reimburse_by: Option<String>,
    pub due_date: Option<String>,
}

pub(super) fn scope(
    db: &Connection,
    space: &str,
    unit: &str,
    project: Option<&str>,
) -> LedgerResult<()> {
    if space == "personal"
        || !db
            .prepare(
                "SELECT 1 FROM finance_accounts a JOIN finance_spaces s ON a.space_id=s.id
        WHERE s.archived=0 AND a.archived=0 AND s.id=?1 AND a.currency=?2",
            )?
            .exists(params![space, unit])?
    {
        return Err("Elegí un espacio profesional y una moneda con cuenta activa.".into());
    }
    if let Some(id) = project {
        project_exists(db, id)?;
    }
    Ok(())
}

pub(super) fn name(value: &str) -> LedgerResult<()> {
    if value.trim().is_empty() || value.trim() != value || value.chars().count() > 100 {
        return Err("Revisá el nombre. Usá entre 1 y 100 caracteres.".into());
    }
    Ok(())
}

// Verify links in read-only backups as well as when migrating older databases.
pub(super) fn validate(db: &Connection) -> LedgerResult<()> {
    let invalid = db.prepare("SELECT 1 FROM finance_applications a
        LEFT JOIN finance_obligations o ON o.id=a.obligation_id
        LEFT JOIN finance_installments b ON b.id=a.installment_id
        LEFT JOIN finance_incomes i ON i.id=a.income_id
        LEFT JOIN finance_expenses e ON e.id=a.expense_id
        LEFT JOIN finance_accounts c ON c.id=coalesce(i.account_id,e.account_id)
        LEFT JOIN finance_postings p ON (p.expense_id=e.id OR p.income_id=i.id)
        WHERE (c.id IS NULL AND (b.id IS NULL OR i.id IS NULL)) OR EXISTS(SELECT 1 FROM finance_initial_incomes WHERE income_id=i.id) OR b.income_id IS NOT NULL OR i.service_id IS NOT b.service_id
        OR (o.id IS NOT NULL AND (c.space_id<>o.space_id OR c.currency<>o.currency OR o.payable<>(e.id IS NOT NULL) OR o.project_id IS NOT p.project_id))
        OR EXISTS(SELECT 1 FROM finance_installments WHERE income_id=i.id)
        UNION ALL SELECT 1 FROM finance_applications a JOIN finance_incomes i ON a.income_id=i.id GROUP BY i.id HAVING sum(a.amount_cents)<>i.amount_cents
        UNION ALL SELECT 1 FROM finance_applications a JOIN finance_expenses e ON a.expense_id=e.id GROUP BY e.id HAVING sum(a.amount_cents)<>e.amount_cents
        UNION ALL SELECT 1 FROM finance_applications a JOIN finance_obligations o ON a.obligation_id=o.id GROUP BY o.id HAVING sum(a.amount_cents)>o.amount_cents
        UNION ALL SELECT 1 FROM finance_applications a JOIN finance_installments b ON a.installment_id=b.id GROUP BY b.id HAVING sum(a.amount_cents)>b.amount_cents
        UNION ALL SELECT 1 FROM finance_postings p LEFT JOIN finance_incomes i ON i.id=p.income_id LEFT JOIN finance_expenses e ON e.id=p.expense_id
            LEFT JOIN finance_accounts c ON c.id=coalesce(i.account_id,e.account_id)
            WHERE c.space_id<>p.space_id OR c.currency<>p.currency OR i.service_id IS NOT NULL OR p.space_id='personal'
        UNION ALL SELECT 1 FROM finance_obligations o JOIN finance_expenses e ON e.id=o.reimbursement_id JOIN finance_postings p ON p.expense_id=e.id
            WHERE e.amount_cents<>o.amount_cents OR p.space_id<>o.space_id OR p.currency<>o.currency OR p.project_id IS NOT o.project_id OR e.account_id IS NULL")?.exists([])?;
    if invalid {
        return Err("Hay abonos, gastos o vínculos incompatibles.".into());
    }
    if db.prepare("SELECT 1 FROM finance_obligations o WHERE (o.customer_id IS NOT NULL)<>(o.payable=0 AND o.space_id='company' AND o.currency='ARS')
        UNION ALL SELECT 1 FROM finance_postings p JOIN finance_initial_expenses e ON p.expense_id=e.expense_id
        UNION ALL SELECT 1 FROM finance_postings p JOIN finance_initial_incomes i ON p.income_id=i.income_id
        UNION ALL SELECT 1 FROM finance_expenses e LEFT JOIN finance_postings p ON p.expense_id=e.id WHERE p.expense_id IS NULL AND e.advanced_by<>?2
            AND NOT ((SELECT version FROM finance_meta)>=11 AND
                (EXISTS (SELECT 1 FROM finance_renewals WHERE expense_id=e.id) OR
                 (?1 AND EXISTS (SELECT 1 FROM finance_initial_expenses WHERE expense_id=e.id))))")?.exists(params![!super::legacy_distribution(db)?,super::legacy::participants(db)?[0]])?{
        return Err("Revisá los clientes y aportantes de la copia.".into())
    }
    let mut days = db.prepare(
        "SELECT due_date FROM finance_obligations UNION SELECT paid_on FROM finance_payouts",
    )?;
    for d in days.query_map([], |r| r.get::<_, String>(0))? {
        parse(&d?)?;
    }
    Ok(())
}

pub(super) fn obligation(
    db: &Connection,
    o: &Obligation,
    reimbursement: Option<&str>,
) -> LedgerResult<()> {
    scope(db, &o.space_id, &o.currency, o.project_id.as_deref())?;
    name(&o.party)?;
    valid_id(&o.id)?;
    positive_amount(o.amount_cents)?;
    parse(&o.due_date)?;
    if o.description.trim().is_empty() || o.description.chars().count() > 200 {
        return Err("Revisá la descripción.".into());
    }
    // The historical customer register belongs to Empresa ARS. Other scopes
    // keep their own parties and never mutate that register.
    let mut customer = None;
    if !o.payable && o.space_id == "company" && o.currency == "ARS" {
        customer = db
            .query_row(
                "SELECT id FROM finance_customers WHERE name=?1 COLLATE NOCASE",
                [&o.party],
                |r| r.get::<_, String>(0),
            )
            .optional()?;
        if customer.is_none() {
            let id = format!("customer:{}", o.id);
            super::services::create_customer(db, &id, &o.party)?;
            customer = Some(id);
        }
    }
    db.execute("INSERT INTO finance_obligations(id,space_id,currency,project_id,party,description,payable,due_date,amount_cents,reimbursement_id,customer_id)
        VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",params![o.id,o.space_id,o.currency,o.project_id,o.party,o.description.trim(),o.payable,o.due_date,o.amount_cents,reimbursement,customer])?;
    Ok(())
}

pub(super) fn posting(
    db: &Connection,
    income: bool,
    id: &str,
    space: &str,
    unit: &str,
    project: Option<&str>,
) -> LedgerResult<()> {
    scope(db, space, unit, project)?;
    db.execute("INSERT INTO finance_postings(income_id,expense_id,space_id,currency,project_id) VALUES(?1,?2,?3,?4,?5)",
        params![income.then_some(id),(!income).then_some(id),space,unit,project])?;
    Ok(())
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Assignment {
    project_id: Option<String>,
    previous: Option<String>,
}

pub(super) fn assign(
    db: &Connection,
    income: bool,
    id: &str,
    assignment: &Assignment,
) -> LedgerResult<()> {
    let sql = if income {
        "SELECT a.space_id,a.currency,p.project_id FROM finance_incomes i JOIN finance_accounts a ON i.account_id=a.id
         LEFT JOIN finance_postings p ON i.id=p.income_id WHERE i.id=?1 AND i.service_id IS NULL AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE income_id=?1)"
    } else {
        "SELECT coalesce(p.space_id,a.space_id,'company'),coalesce(p.currency,a.currency,'ARS'),p.project_id FROM finance_expenses e LEFT JOIN finance_accounts a ON e.account_id=a.id
         LEFT JOIN finance_postings p ON p.expense_id=e.id WHERE e.id=?1
         AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE expense_id=?1)
         AND NOT EXISTS(SELECT 1 FROM finance_obligations WHERE reimbursement_id=?1)
         AND NOT EXISTS(SELECT 1 FROM finance_renewals WHERE expense_id=?1)
         AND NOT EXISTS(SELECT 1 FROM finance_initial_expenses WHERE expense_id=?1)"
    };
    let (space, unit, old): (String, String, Option<String>) = db
        .query_row(sql, [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .optional()?
        .ok_or("El proyecto depende del registro de origen.")?;
    if assignment.previous != old {
        return Err("Cambió el proyecto del movimiento. Volvé a revisar su ficha.".into());
    }
    db.execute(
        "DELETE FROM finance_postings WHERE (?1 AND income_id=?2) OR (NOT ?1 AND expense_id=?2)",
        params![income, id],
    )?;
    if !income || assignment.project_id.is_some() {
        posting(
            db,
            income,
            id,
            &space,
            &unit,
            assignment.project_id.as_deref(),
        )?;
    }
    Ok(())
}

pub(super) fn budget(
    db: &Connection,
    space: &str,
    unit: &str,
    project: &str,
    amount: Option<i64>,
    expected: Option<i64>,
) -> LedgerResult<()> {
    scope(db, space, unit, Some(project))?;
    let current:Option<i64>=db.query_row("SELECT amount_cents FROM finance_budgets WHERE space_id=?1 AND currency=?2 AND project_id=?3",params![space,unit,project],|r|r.get(0)).optional()?;
    if current != expected {
        return Err("El acuerdo cambió. Volvé a abrir el presupuesto.".into());
    }
    db.execute(
        "DELETE FROM finance_budgets WHERE space_id=?1 AND currency=?2 AND project_id=?3",
        params![space, unit, project],
    )?;
    if let Some(cents) = amount {
        positive_amount(cents)?;
        db.execute(
            "INSERT INTO finance_budgets VALUES(?1,?2,?3,?4)",
            params![space, unit, project, cents],
        )?;
    }
    Ok(())
}

pub(super) fn check_rule(rule: &Rule) -> LedgerResult<()> {
    parse(&rule.effective_on)?;
    let mut names = std::collections::HashSet::new();
    let mut total = 0;
    for p in &rule.participants {
        name(&p.name)?;
        if !(1..=10000).contains(&p.points) || !names.insert(p.name.to_lowercase()) {
            return Err("Usá nombres distintos y porcentajes positivos.".into());
        }
        total += p.points;
    }
    if !rule.participants.is_empty() && total != 10000 {
        return Err("Los porcentajes deben sumar 100 %.".into());
    }
    if !matches!(rule.recovery.as_str(), "oldest" | "newest" | "none") {
        return Err("Revisá la regla de recuperación.".into());
    }
    Ok(())
}

pub(super) fn rule(db: &Connection, r: &Rule) -> LedgerResult<()> {
    scope(db, &r.space_id, &r.currency, None)?;
    check_rule(r)?;
    if db.prepare("SELECT 1 FROM finance_rules WHERE space_id=?1 AND currency=?2 AND effective_on>=?3
        UNION ALL SELECT 1 FROM finance_incomes i LEFT JOIN finance_accounts a ON a.id=i.account_id
        WHERE coalesce(a.space_id,'company')=?1 AND coalesce(a.currency,'ARS')=?2 AND i.paid_on>=?3")?.exists(params![r.space_id,r.currency,r.effective_on])?{
        return Err("Elegí una vigencia posterior a la última regla y al último ingreso registrado.".into())
    }
    db.execute(
        "INSERT INTO finance_rules VALUES(?1,?2,?3,?4,?5)",
        params![
            r.space_id,
            r.currency,
            r.effective_on,
            r.recovery,
            serde_json::to_string(&r.participants)?
        ],
    )?;
    Ok(())
}

pub(super) fn payout(db: &Connection, today: NaiveDate, p: &Payout) -> LedgerResult<()> {
    valid_id(&p.id)?;
    name(&p.person)?;
    scope(db, &p.space_id, &p.currency, None)?;
    accounts::check_account(db, &p.space_id, &p.account_id, &p.currency)?;
    positive_amount(p.amount_cents)?;
    payment_date(&p.paid_on, today)?;
    db.execute(
        "INSERT INTO finance_payouts VALUES(?1,?2,?3,?4,?5,?6,?7)",
        params![
            p.id,
            p.space_id,
            p.currency,
            p.account_id,
            p.paid_on,
            p.person,
            p.amount_cents
        ],
    )?;
    Ok(())
}

// Rebuild only the applications of the reviewed receipt. Older whole bills
// become partial links on the first explicit correction. Keep the actual
// movement, its account (possibly unknown), date and identifiers.
pub(super) fn revise(
    db: &Connection,
    income: bool,
    id: &str,
    total: i64,
    parts: &[Part],
) -> LedgerResult<()> {
    positive_amount(total)?;
    let mut current=db.prepare("SELECT b.id,NULL,0,b.amount_cents FROM finance_installments b WHERE ?1 AND income_id=?2
        UNION ALL SELECT a.installment_id,a.obligation_id,
        CASE WHEN b.id IS NOT NULL THEN b.amount_cents-(SELECT sum(amount_cents) FROM finance_applications WHERE installment_id=b.id)
             ELSE o.amount_cents-(SELECT sum(amount_cents) FROM finance_applications WHERE obligation_id=o.id) END,
        a.amount_cents FROM finance_applications a LEFT JOIN finance_installments b ON b.id=a.installment_id
        LEFT JOIN finance_obligations o ON o.id=a.obligation_id WHERE (?1 AND a.income_id=?2) OR (NOT ?1 AND a.expense_id=?2)")?;
    let mut original = std::collections::HashMap::new();
    let mut rows = current.query(params![income, id])?;
    while let Some(r) = rows.next()? {
        original.insert(
            (
                r.get::<_, Option<String>>(0)?,
                r.get::<_, Option<String>>(1)?,
            ),
            (r.get::<_, i64>(2)?, r.get::<_, i64>(3)?),
        );
    }
    let mut rest = total;
    for part in parts {
        let (pending, prior) = original
            .remove(&(part.installment_id.clone(), part.obligation_id.clone()))
            .ok_or("Cambió la aplicación del abono.")?;
        if pending != part.expected_remaining_cents
            || part.amount_cents < 0
            || part.amount_cents > pending + prior
            || part.amount_cents > rest
        {
            return Err("Revisá el importe aplicado y los saldos actuales.".into());
        }
        rest -= part.amount_cents;
    }
    if rest != 0 || !original.is_empty() {
        return Err("Revisá todas las cuotas antes de confirmar.".into());
    }
    if income {
        db.execute(
            "UPDATE finance_installments SET income_id=NULL WHERE income_id=?1",
            [id],
        )?;
    }
    db.execute("DELETE FROM finance_applications WHERE (?1 AND income_id=?2) OR (NOT ?1 AND expense_id=?2)",params![income,id])?;
    for part in parts.iter().filter(|p| p.amount_cents > 0) {
        db.execute(
            "INSERT INTO finance_applications VALUES(?1,?2,?3,?4,?5)",
            params![
                income.then_some(id),
                (!income).then_some(id),
                part.installment_id,
                part.obligation_id,
                part.amount_cents
            ],
        )?;
    }
    Ok(())
}

pub(super) fn settle(db: &Connection, today: NaiveDate, s: &Settlement) -> LedgerResult<()> {
    valid_id(&s.id)?;
    positive_amount(s.amount_cents)?;
    payment_date(&s.paid_on, today)?;
    accounts::check_account(db, &s.space_id, &s.account_id, &s.currency)?;
    let mut total = 0_i64;
    let mut seen = std::collections::HashSet::new();
    let mut service: Option<String> = None;
    let mut project: Option<String> = None;
    let mut supplier = None;
    let mut description = String::new();
    for part in &s.parts {
        positive_amount(part.amount_cents)?;
        if !seen.insert((&part.installment_id, &part.obligation_id)) {
            return Err("Cada cuota se elige una sola vez.".into());
        }
        total = total
            .checked_add(part.amount_cents)
            .ok_or("Importe fuera de rango.")?;
        let remaining = match (&part.obligation_id, &part.installment_id) {
            (Some(id), None) if s.parts.len() == 1 => {
                let (payable,party,concept,project_id,balance):(bool,String,String,Option<String>,i64)=db.query_row(
                    "SELECT payable,party,description,project_id,amount_cents-coalesce((SELECT sum(amount_cents) FROM finance_applications WHERE obligation_id=o.id),0)
                    FROM finance_obligations o WHERE id=?1 AND space_id=?2 AND currency=?3",params![id,s.space_id,s.currency],
                    |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).optional()?.ok_or("La obligación ya no está en este espacio.")?;
                description = format!("{concept} · {party}");
                supplier = payable.then_some(party);
                project = project_id;
                balance
            }
            (None, Some(id)) if s.space_id == "company" && s.currency == "ARS" => {
                let (sid,period,balance):(String,String,i64)=db.query_row("SELECT service_id,period,amount_cents-coalesce((SELECT sum(amount_cents) FROM finance_applications WHERE installment_id=b.id),0)
                    FROM finance_installments b WHERE id=?1 AND income_id IS NULL",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?.ok_or("La cuota ya se cobró o cambió.")?;
                if service.as_ref().is_some_and(|v| *v != sid) {
                    return Err("Las cuotas deben ser del mismo servicio.".into());
                }
                service = Some(sid);
                if description.is_empty() {
                    description = format!("Abono · {period}")
                } else {
                    description.push_str(&format!(", {period}"))
                }
                balance
            }
            _ => return Err("Elegí una obligación o cuotas de un mismo servicio.".into()),
        };
        if remaining != part.expected_remaining_cents || part.amount_cents > remaining {
            return Err(
                "Cambió el saldo o el abono supera el pendiente. Revisá el detalle.".into(),
            );
        }
    }
    if total != s.amount_cents {
        return Err("Distribuí el importe completo entre las cuotas elegidas.".into());
    }
    let payable = supplier.is_some();
    let id = s.income_id.as_ref().unwrap_or(&s.id);
    if payable {
        if s.income_id.is_some() {
            return Err("No se puede pagar con un ingreso vinculado.".into());
        }
        db.execute("INSERT INTO finance_expenses(id,description,provider,paid_on,amount_cents,account_id,advanced_by)
            VALUES(?1,?2,?3,?4,?5,?6,NULL)",params![id,description,supplier,s.paid_on,total,s.account_id])?;
    } else {
        let compatible = db
            .prepare(
                "SELECT 1 FROM finance_incomes i LEFT JOIN finance_postings p ON p.income_id=i.id
            WHERE i.paid_on=?1 AND i.amount_cents=?2 AND i.account_id=?3 AND i.service_id IS ?4
            AND (p.project_id IS NULL OR p.project_id IS ?5) AND (?6 IS NULL OR i.id=?6)
            AND NOT EXISTS(SELECT 1 FROM finance_installments WHERE income_id=i.id)
            AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE income_id=i.id)
            AND NOT EXISTS(SELECT 1 FROM finance_initial_incomes WHERE income_id=i.id)",
            )?
            .exists(params![
                s.paid_on,
                total,
                s.account_id,
                service,
                project,
                s.income_id
            ])?;
        if s.income_id.is_some() {
            if !compatible || s.confirm_new {
                return Err("El ingreso cambió, ya está aplicado o no coincide.".into());
            }
        } else {
            if compatible && !s.confirm_new {
                return Err("Hay un ingreso compatible. Vinculalo o confirmá otro cobro.".into());
            }
            db.execute("INSERT INTO finance_incomes(id,service_id,description,paid_on,amount_cents,account_id) VALUES(?1,?2,?3,?4,?5,?6)",params![id,service,description,s.paid_on,total,s.account_id])?;
        }
    }
    if project.is_some()
        && !db
            .prepare("SELECT 1 FROM finance_postings WHERE income_id=?1 AND ?2=0")?
            .exists(params![id, payable])?
    {
        posting(
            db,
            !payable,
            id,
            &s.space_id,
            &s.currency,
            project.as_deref(),
        )?;
    }
    for part in &s.parts {
        db.execute(
            "INSERT INTO finance_applications VALUES(?1,?2,?3,?4,?5)",
            params![
                (!payable).then_some(id),
                payable.then_some(id),
                part.installment_id,
                part.obligation_id,
                part.amount_cents
            ],
        )?;
    }
    Ok(())
}
