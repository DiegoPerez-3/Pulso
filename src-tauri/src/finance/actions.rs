use super::professional as pro;
use super::{accounts, dates::*, schedule::set_paused, services, LedgerResult};
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Classification {
    category_id: Option<String>,
    payment_method: Option<String>,
    provider: Option<String>,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct ReviewedMovement {
    #[serde(skip_serializing_if = "Option::is_none")]
    classification: Option<Classification>,
    paid_on: String,
    amount_cents: i64,
    description: Option<String>,
    applied_cents: Option<i64>,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(super) enum Action {
    CreateRate(super::currency::Rate),
    CreateExchange(super::currency::Exchange),
    DeleteExchange {
        exchange_id: String,
    },
    ImportMovements(super::movements::Batch),
    Plan(super::planning::Command),
    CreateCategoryBudget(super::planning::CategoryBudget),
    CreateObligation(pro::Obligation),
    CancelObligation {
        obligation_id: String,
    },
    Settle(pro::Settlement),
    SetBudget {
        space_id: String,
        currency: String,
        project_id: String,
        amount_cents: Option<i64>,
        expected_amount_cents: Option<i64>,
    },
    CreateRule(pro::Rule),
    CreatePayout(pro::Payout),
    DeletePayout {
        payout_id: String,
    },
    CreateSpace {
        id: String,
        name: String,
        currency: String,
    },
    CreateAccount {
        id: String,
        space_id: String,
        name: String,
        kind: String,
        currency: String,
    },
    CreateCategory {
        id: String,
        space_id: String,
        name: String,
    },
    EditFinanceEntity {
        entity: accounts::Entity,
        entity_id: String,
        name: String,
        archived: bool,
    },
    SetOpening {
        space_id: String,
        account_id: String,
        currency: String,
        opening_on: String,
        opening_cents: i64,
        previous: Option<accounts::Opening>,
    },
    CreateTransfer(accounts::Transfer),
    DeleteTransfer {
        transfer_id: String,
    },
    UnlinkIncome {
        income_id: String,
        installment_ids: Vec<String>,
    },
    Collect {
        expected_amount_cents: Option<i64>,
        income_id: Option<String>,
        account_id: Option<String>,
        #[serde(default)]
        confirm_new: bool,
        installment_id: String,
        additional_installment_id: Option<String>,
        paid_on: String,
    },
    SetPaused {
        #[serde(alias = "customerId")]
        service_id: String,
        paused: bool,
    },
    CreateCustomer {
        id: String,
        name: String,
    },
    UpdateCustomer {
        customer_id: String,
        name: String,
    },
    DeleteCustomer {
        customer_id: String,
    },
    SetBillingDay {
        service_id: String,
        billing_day: u32,
        from_period: String,
    },
    CreateService(services::NewService),
    SetServiceProject {
        service_id: String,
        project_id: Option<String>,
    },
    UpdateService {
        service_id: String,
        mode: services::BillingMode,
        amount_cents: Option<i64>,
        billing_day: Option<u32>,
        from_period: Option<String>,
        first_due_date: Option<String>,
    },
    DeleteService {
        service_id: String,
    },
    AssociateService {
        service_id: String,
        project_id: String,
    },
    CreateDomain {
        id: String,
        name: String,
        due_date: Option<String>,
        period_months: Option<u32>,
        project_id: Option<String>,
        #[serde(default)]
        client_pays: bool,
    },
    UpdateDomainTracking {
        domain_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        expected_due_date: Option<String>,
        due_date: Option<String>,
        period_months: Option<u32>,
        client_pays: bool,
    },
    UpdateDomain {
        domain_id: String,
        name: String,
        project_id: Option<String>,
        due_date: Option<String>,
        period_months: Option<u32>,
        client_pays: bool,
    },
    DeleteDomain {
        domain_id: String,
    },
    AssociateDomain {
        domain_id: String,
        project_id: String,
    },
    UnlinkProjectRelations {
        project_id: String,
    },
    Renew {
        #[serde(skip_serializing_if = "Option::is_none")]
        payer: Option<String>,
        domain_id: String,
        due_date: String,
        next_date: String,
        period_months: u32,
        paid_on: String,
        amount_cents: i64,
    },
    CreateSubscription {
        id: String,
        name: String,
        currency: String,
        price_cents: i64,
        due_date: String,
        billing_day: u32,
    },
    UpdateSubscription {
        subscription_id: String,
        name: String,
        currency: String,
        price_cents: i64,
        due_date: String,
        billing_day: u32,
        active: bool,
    },
    DeleteSubscription {
        subscription_id: String,
    },
    PaySubscription {
        account_id: Option<String>,
        subscription_id: String,
        due_date: String,
        paid_on: String,
        amount_cents: i64,
    },
    StopSubscription {
        subscription_id: String,
        due_date: String,
    },
    UpdatePersonalPayment {
        reviewed: Option<ReviewedMovement>,
        payment_id: String,
        paid_on: String,
        amount_cents: i64,
    },
    DeletePersonalPayment {
        reviewed: Option<ReviewedMovement>,
        payment_id: String,
    },
    CreateExpense {
        #[serde(skip_serializing_if = "Option::is_none")]
        cost: Option<pro::Cost>,
        #[serde(skip_serializing_if = "Option::is_none")]
        classification: Option<Classification>,
        space_id: Option<String>,
        account_id: Option<String>,
        currency: Option<String>,
        category_id: Option<String>,
        treatment: Option<String>,
        id: String,
        description: String,
        paid_on: String,
        amount_cents: i64,
    },
    UpdateExpense {
        #[serde(skip_serializing_if = "Option::is_none")]
        assignment: Option<pro::Assignment>,
        #[serde(skip_serializing_if = "Option::is_none")]
        applications: Option<Vec<pro::Part>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        classification: Option<Classification>,
        reviewed: Option<ReviewedMovement>,
        expense_id: String,
        description: String,
        paid_on: String,
        amount_cents: i64,
    },
    DeleteExpense {
        reviewed: Option<ReviewedMovement>,
        expense_id: String,
    },
    CreateIncome {
        #[serde(skip_serializing_if = "Option::is_none")]
        classification: Option<Classification>,
        space_id: Option<String>,
        account_id: Option<String>,
        currency: Option<String>,
        category_id: Option<String>,
        id: String,
        customer_id: Option<String>,
        new_customer_id: Option<String>,
        new_customer_name: Option<String>,
        service_id: Option<String>,
        project_id: Option<String>,
        description: String,
        paid_on: String,
        amount_cents: i64,
    },
    UpdateIncome {
        #[serde(skip_serializing_if = "Option::is_none")]
        assignment: Option<pro::Assignment>,
        #[serde(skip_serializing_if = "Option::is_none")]
        applications: Option<Vec<pro::Part>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        classification: Option<Classification>,
        reviewed: Option<ReviewedMovement>,
        income_id: String,
        description: String,
        paid_on: String,
        amount_cents: i64,
    },
    DeleteIncome {
        reviewed: Option<ReviewedMovement>,
        income_id: String,
    },
}

pub(super) fn payment_date(value: &str, today: NaiveDate) -> LedgerResult<NaiveDate> {
    let date = parse(value)?;
    if date > today {
        return Err("La fecha efectiva no puede estar en el futuro.".into());
    }
    Ok(date)
}

pub(super) fn positive_amount(cents: i64) -> LedgerResult<()> {
    if !(1..=9_007_199_254_740_991).contains(&cents) {
        return Err("Ingresá un importe positivo y válido en centavos.".into());
    }
    Ok(())
}

struct Bill {
    service: String,
    month: String,
    amount: i64,
    income: Option<String>,
}

fn bill(db: &Connection, id: &str) -> LedgerResult<Bill> {
    if db
        .prepare("SELECT 1 FROM finance_applications WHERE installment_id=?1")?
        .exists([id])?
    {
        return Err("La cuota ya tiene abonos. Revisá el saldo en su ficha.".into());
    }
    Ok(db
        .query_row(
            "SELECT service_id, period, amount_cents, income_id
             FROM finance_installments
             WHERE id = ?1",
            [id],
            |row| {
                Ok(Bill {
                    service: row.get(0)?,
                    month: row.get(1)?,
                    amount: row.get(2)?,
                    income: row.get(3)?,
                })
            },
        )
        .optional()?
        .ok_or("No se encontró la cuota.")?)
}

fn unlink(db: &Connection, id: &str, expected: &[String]) -> LedgerResult<()> {
    let actual = db
        .prepare("SELECT id FROM finance_installments WHERE income_id=?1 UNION ALL SELECT coalesce(installment_id,obligation_id) FROM finance_applications WHERE income_id=?1 ORDER BY 1")?
        .query_map([id], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    let mut ids = expected.to_vec();
    ids.sort();
    if actual.is_empty()
        || ids != actual
        || db
            .prepare("SELECT 1 FROM finance_initial_incomes WHERE income_id=?1")?
            .exists([id])?
    {
        return Err("El vínculo cambió o pertenece a la conciliación inicial.".into());
    }
    db.execute("DELETE FROM finance_applications WHERE income_id=?1", [id])?;
    db.execute(
        "UPDATE finance_installments SET income_id=NULL WHERE income_id=?1",
        [id],
    )?;
    Ok(())
}

struct Receipt<'a> {
    expected: Option<i64>,
    income: Option<&'a str>,
    account: Option<&'a str>,
    confirm_new: bool,
}

fn collect(
    db: &Connection,
    today: NaiveDate,
    first_id: &str,
    second_id: Option<&str>,
    receipt: Receipt<'_>,
    paid_on: &str,
) -> LedgerResult<()> {
    payment_date(paid_on, today)?;
    let first = bill(db, first_id)?;
    let second = second_id.map(|id| bill(db, id)).transpose()?;
    let (amount, description) = if let Some(other) = &second {
        let first_month = parse(&format!("{}-01", first.month))?;
        if other.service != first.service || other.month != period(add_months(first_month, 1)?) {
            return Err(
                "El adelanto debe cubrir dos meses consecutivos del mismo servicio.".into(),
            );
        }
        if other.income != first.income {
            return Err("Una de las cuotas ya fue cobrada.".into());
        }
        let amount = first
            .amount
            .checked_add(other.amount)
            .ok_or("Importe fuera de rango.")?;
        (
            amount,
            format!("Adelanto · {} y {}", first.month, other.month),
        )
    } else {
        (
            first.amount,
            format!("Cuota de mantenimiento · {}", first.month),
        )
    };
    positive_amount(amount)?;
    if receipt.expected.is_some_and(|cents| cents != amount) {
        return Err("El importe de la cuota cambió. Revisá el cobro antes de continuar.".into());
    }
    if let Some(previous) = &first.income {
        // A retry with a fresh request ID must refer to the same entire receipt.
        let (date, cents, account, count): (String, i64, Option<String>, usize) = db.query_row(
            "SELECT paid_on, amount_cents, account_id,
                    (SELECT count(*) FROM finance_installments WHERE income_id=?1)
             FROM finance_incomes WHERE id=?1",
            [previous],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )?;
        if date != paid_on
            || cents != amount
            || count != 1 + usize::from(second_id.is_some())
            || receipt.income.is_some_and(|id| id != previous)
            || receipt
                .account
                .is_some_and(|id| Some(id) != account.as_deref())
        {
            return Err("La cuota ya está vinculada a otro cobro.".into());
        }
        return Ok(());
    }
    let mut compatible = db.prepare(
        "SELECT 1 FROM finance_incomes i WHERE service_id=?1 AND paid_on=?2 AND amount_cents=?3
        AND NOT EXISTS(SELECT 1 FROM finance_initial_incomes WHERE income_id=i.id)
        AND NOT EXISTS(SELECT 1 FROM finance_installments WHERE income_id=i.id)
        AND NOT EXISTS(SELECT 1 FROM finance_applications WHERE income_id=i.id)
        AND (?4 IS NULL OR i.id=?4) AND (?5 IS NULL OR account_id=?5)",
    )?;
    let found = compatible.exists(params![
        first.service,
        paid_on,
        amount,
        receipt.income,
        receipt.income.and(receipt.account)
    ])?;
    let id = if let Some(id) = receipt.income {
        if !found || receipt.confirm_new {
            return Err(
                "El ingreso ya está aplicado o no coincide con el servicio, la fecha y el importe."
                    .into(),
            );
        }
        id.to_owned()
    } else {
        if found && !receipt.confirm_new {
            return Err(
                "Ya hay un ingreso compatible. Vinculalo o confirmá que es otro cobro.".into(),
            );
        }
        let account = receipt.account.unwrap_or("company:general");
        accounts::check_account(db, "company", account, "ARS")?;
        let base = format!("collection:{first_id}");
        let mut id = base.clone();
        let mut n = 1;
        while db
            .prepare("SELECT 1 FROM finance_incomes WHERE id=?1")?
            .exists([&id])?
        {
            n += 1;
            id = format!("{base}:{n}");
        }
        db.execute(
            "INSERT INTO finance_incomes(id,service_id,description,paid_on,amount_cents,account_id)
            VALUES(?1,?2,?3,?4,?5,?6)",
            params![id, first.service, description, paid_on, amount, account],
        )?;
        id
    };
    db.execute(
        "UPDATE finance_installments SET income_id=?1 WHERE id=?2 OR id=?3",
        params![id, first_id, second_id],
    )?;
    Ok(())
}

fn scope<'a>(
    space: Option<&'a str>,
    currency: Option<&'a str>,
    legacy: bool,
) -> LedgerResult<(&'a str, &'a str)> {
    if legacy {
        return Ok(("company", "ARS"));
    }
    Ok((
        space.ok_or("Elegí un espacio.")?,
        currency.ok_or("Elegí la moneda de la cuenta.")?,
    ))
}

// Native assistant proposals compare the full snapshot. Editor drafts compare
// just the posting the user actually reviewed, inside the same writer lock.
fn verify_review(db: &Connection, action: &Action) -> LedgerResult<()> {
    let (id, expected, sql) = match action {
        Action::UpdateIncome {
            income_id,
            reviewed: Some(r),
            ..
        }
        | Action::DeleteIncome {
            income_id,
            reviewed: Some(r),
        } => (
            income_id,
            r,
            "SELECT paid_on,amount_cents,description,
                    coalesce((SELECT sum(amount_cents) FROM finance_installments WHERE income_id=?1),(SELECT sum(amount_cents) FROM finance_applications WHERE income_id=?1)),category_id,payment_method,NULL
             FROM finance_incomes WHERE id=?1",
        ),
        Action::UpdateExpense {
            expense_id,
            reviewed: Some(r),
            ..
        }
        | Action::DeleteExpense {
            expense_id,
            reviewed: Some(r),
        } => (
            expense_id,
            r,
            "SELECT paid_on,amount_cents,description,(SELECT sum(amount_cents) FROM finance_applications WHERE expense_id=?1),category_id,payment_method,provider FROM finance_expenses WHERE id=?1",
        ),
        Action::UpdatePersonalPayment {
            payment_id,
            reviewed: Some(r),
            ..
        }
        | Action::DeletePersonalPayment {
            payment_id,
            reviewed: Some(r),
        } => (
            payment_id,
            r,
            "SELECT paid_on,amount_cents,NULL,NULL,NULL,NULL,NULL FROM finance_personal_payments WHERE id=?1",
        ),
        _ => return Ok(()),
    };
    let current = db
        .query_row(sql, [id], |r| {
            Ok(ReviewedMovement {
                paid_on: r.get(0)?,
                amount_cents: r.get(1)?,
                description: r.get(2)?,
                applied_cents: r.get(3)?,
                classification: if expected.classification.is_some() {
                    Some(Classification {
                        category_id: r.get(4)?,
                        payment_method: r.get(5)?,
                        provider: r.get(6)?,
                    })
                } else {
                    None
                },
            })
        })
        .optional()?;
    if current.as_ref() != Some(expected) {
        return Err(
            "El movimiento cambió en otra ventana. Volvé a abrirlo para revisar los datos.".into(),
        );
    }
    Ok(())
}

fn classify(
    db: &Connection,
    income: bool,
    id: &str,
    details: Option<&Classification>,
) -> LedgerResult<()> {
    let Some(c) = details else { return Ok(()) };
    let table = if income {
        "finance_incomes"
    } else {
        "finance_expenses"
    };
    let (space, old_category): (String, Option<String>) = db.query_row(
        &format!(
            "SELECT coalesce(a.space_id,(SELECT space_id FROM finance_postings WHERE expense_id=m.id),'company'),m.category_id
          FROM {table} m LEFT JOIN finance_accounts a ON a.id=m.account_id WHERE m.id=?1"
        ),
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    // Older postings may keep an archived category, but cannot select a new archived one.
    if old_category != c.category_id {
        accounts::check_category(db, &space, c.category_id.as_deref())?;
    }
    for value in [&c.payment_method, &c.provider].into_iter().flatten() {
        if value.trim().is_empty() || value.chars().count() > 100 {
            return Err("Revisá el medio de pago y el proveedor.".into());
        }
    }
    if income {
        if c.provider.is_some() {
            return Err("El proveedor corresponde a un gasto.".into());
        }
        db.execute(
            "UPDATE finance_incomes SET category_id=?1,payment_method=?2 WHERE id=?3",
            params![c.category_id, c.payment_method, id],
        )?;
    } else {
        db.execute(
            "UPDATE finance_expenses SET category_id=?1,payment_method=?2,provider=?3 WHERE id=?4",
            params![c.category_id, c.payment_method, c.provider, id],
        )?;
    }
    Ok(())
}

fn advance_payer(db: &Connection, payer: Option<&str>) -> LedgerResult<String> {
    let person = match payer {
        Some(person) => person.to_owned(),
        None if super::legacy_distribution(db)? => super::legacy::participants(db)?[0].to_owned(),
        None => return Err("Indicá quién adelantó el importe.".into()),
    };
    pro::name(&person)?;
    Ok(person)
}

pub(super) fn execute(db: &Connection, today: NaiveDate, action: &Action) -> LedgerResult<()> {
    verify_review(db, action)?;
    match action {
        Action::CreateRate(r)=>super::currency::rate(db,today,r)?,
        Action::CreateExchange(e)=>e.create(db,today)?,
        Action::DeleteExchange{exchange_id}=>{
            if db.execute("DELETE FROM finance_exchanges WHERE id=?1",[exchange_id])?!=1{return Err("La conversión ya no existe.".into())}
        }
        Action::ImportMovements(batch)=>batch.apply(db,today)?,
        Action::CreateCategoryBudget(budget)=>budget.create(db,today)?,
        Action::Plan(command) => super::planning::apply(db,today,command)?,
        Action::CreateObligation(o)=>pro::obligation(db,o,None)?,
        Action::CancelObligation{obligation_id}=>{
            if db.execute("DELETE FROM finance_obligations WHERE id=?1 AND reimbursement_id IS NULL AND NOT EXISTS (SELECT 1 FROM finance_applications WHERE obligation_id=?1)",[obligation_id])?!=1{
                return Err("Revisá los abonos o el gasto de origen antes de anular.".into())
            }
        }
        Action::Settle(s)=>pro::settle(db,today,s)?,
        Action::SetBudget{space_id,currency,project_id,amount_cents,expected_amount_cents}=>pro::budget(db,space_id,currency,project_id,*amount_cents,*expected_amount_cents)?,
        Action::CreateRule(r)=>pro::rule(db,r)?,
        Action::CreatePayout(p)=>pro::payout(db,today,p)?,
        Action::DeletePayout{payout_id}=>{
            if db.execute("DELETE FROM finance_payouts WHERE id=?1",[payout_id])?!=1 {return Err("La entrega ya no existe.".into())}
        }
        Action::CreateSpace { id, name, currency } => {
            accounts::create_space(db, id, name, currency)?
        }
        Action::CreateAccount {
            id,
            space_id,
            name,
            kind,
            currency,
        } => accounts::create_account(db, id, space_id, name, kind, currency)?,
        Action::CreateCategory { id, space_id, name } => {
            accounts::create_category(db, id, space_id, name)?
        }
        Action::EditFinanceEntity {
            entity,
            entity_id,
            name,
            archived,
        } => accounts::edit(db, *entity, entity_id, name, *archived)?,
        Action::SetOpening {
            space_id,
            account_id,
            currency,
            opening_on,
            opening_cents,
            previous,
        } => accounts::opening(
            db,
            today,
            space_id,
            account_id,
            currency,
            accounts::Opening {
                on: opening_on.clone(),
                cents: *opening_cents,
            },
            previous.as_ref(),
        )?,
        Action::CreateTransfer(t) => accounts::transfer(db, today, t)?,
        Action::DeleteTransfer { transfer_id } => {
            if db.execute("DELETE FROM finance_transfers WHERE id=?1", [transfer_id])? != 1 {
                return Err("La transferencia ya no existe.".into());
            }
        }
        Action::UnlinkIncome {
            income_id,
            installment_ids,
        } => unlink(db, income_id, installment_ids)?,
        Action::SetBillingDay {
            service_id,
            billing_day,
            from_period,
        } => super::schedule::change_billing_day(db, today, service_id, *billing_day, from_period)?,
        Action::Collect {
            expected_amount_cents,
            income_id,
            account_id,
            confirm_new,
            installment_id,
            additional_installment_id,
            paid_on,
        } => collect(
            db,
            today,
            installment_id,
            additional_installment_id.as_deref(),
            Receipt {
                expected: *expected_amount_cents,
                income: income_id.as_deref(),
                account: account_id.as_deref(),
                confirm_new: *confirm_new,
            },
            paid_on,
        )?,
        Action::SetPaused { service_id, paused } => set_paused(db, service_id, *paused, today)?,
        Action::CreateCustomer { id, name } => services::create_customer(db, id, name)?,
        Action::UpdateCustomer { customer_id, name } => {
            services::update_customer(db, customer_id, name)?
        }
        Action::DeleteCustomer { customer_id } => services::delete_customer(db, customer_id)?,
        Action::CreateService(terms) => services::create_service(db, today, terms)?,
        Action::SetServiceProject {
            service_id,
            project_id,
        } => services::set_service_project(db, service_id, project_id.as_deref())?,
        Action::UpdateService {
            service_id,
            mode,
            amount_cents,
            billing_day,
            from_period,
            first_due_date,
        } => services::update_service(
            db,
            today,
            service_id,
            mode,
            *amount_cents,
            *billing_day,
            from_period.as_deref(),
            first_due_date.as_deref(),
        )?,
        Action::DeleteService { service_id } => services::delete_service(db, service_id)?,
        Action::AssociateService {
            service_id,
            project_id,
        } => services::associate(db, services::Owner::Service, service_id, project_id)?,
        Action::CreateDomain {
            id,
            name,
            due_date,
            period_months,
            project_id,
            client_pays,
        } => services::create_domain(
            db,
            id,
            name,
            due_date.as_deref(),
            *period_months,
            project_id.as_deref(),
            *client_pays,
        )?,
        Action::UpdateDomainTracking {
            domain_id,
            expected_due_date,
            due_date,
            period_months,
            client_pays,
        } => services::update_domain_tracking(
            db,
            domain_id,
            expected_due_date.as_deref(),
            due_date.as_deref(),
            *period_months,
            *client_pays,
        )?,
        Action::UpdateDomain {
            domain_id,
            name,
            project_id,
            due_date,
            period_months,
            client_pays,
        } => services::update_domain(
            db,
            domain_id,
            name,
            project_id.as_deref(),
            due_date.as_deref(),
            *period_months,
            *client_pays,
        )?,
        Action::DeleteDomain { domain_id } => services::delete_domain(db, domain_id)?,
        Action::AssociateDomain {
            domain_id,
            project_id,
        } => services::associate(db, services::Owner::Domain, domain_id, project_id)?,
        Action::UnlinkProjectRelations { project_id } => {
            services::unlink_project_relations(db, project_id)?
        }
        Action::Renew {
            payer,
            domain_id,
            due_date,
            next_date,
            period_months,
            paid_on,
            amount_cents,
        } => {
            let original = parse(due_date)?;
            if parse(next_date)? <= original {
                return Err("La nueva fecha debe ser posterior al vencimiento anterior.".into());
            }
            if *period_months == 0 {
                return Err("El período debe tener al menos un mes.".into());
            }
            add_months(original, *period_months)?;
            payment_date(paid_on, today)?;
            positive_amount(*amount_cents)?;

            let person = advance_payer(db, payer.as_deref())?;
            let recorded: Option<(String, u32, String, i64, String)> = db
                .query_row(
                    "SELECT r.next_date, r.period_months, e.paid_on, e.amount_cents, e.advanced_by
                     FROM finance_renewals r
                     JOIN finance_expenses e ON e.id=r.expense_id
                     WHERE r.domain_id=?1
                     AND r.due_date=?2",
                    params![domain_id, due_date],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                )
                .optional()?;
            if let Some((next, months, paid, cents, previous)) = recorded {
                if previous != person || next != *next_date
                    || months != *period_months
                    || paid != *paid_on
                    || cents != *amount_cents
                {
                    return Err("Este vencimiento ya se renovó con otros datos.".into());
                }
                return Ok(());
            }
            let (name, current, client_pays): (String, Option<String>, bool) = db
                .query_row(
                    "SELECT name,due_date,client_pays FROM finance_domains WHERE id=?1",
                    [domain_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?
                .ok_or("No se encontró el dominio.")?;
            if client_pays {
                return Err("La renovación está a cargo del cliente.".into());
            }
            if current.as_deref() != Some(due_date.as_str()) {
                return Err("El vencimiento del dominio cambió. Volvé a abrir su ficha.".into());
            }
            let expense = format!("renewal:{domain_id}:{due_date}");
            db.execute(
                "INSERT INTO finance_expenses
                   (id,description,paid_on,amount_cents,advanced_by)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    expense,
                    format!("Renovación de {name}"),
                    paid_on,
                    amount_cents,
                    person
                ],
            )?;
            db.execute(
                "INSERT INTO finance_renewals
                   (domain_id,due_date,next_date,period_months,expense_id)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![domain_id, due_date, next_date, period_months, expense],
            )?;
            db.execute(
                "UPDATE finance_domains
                 SET due_date=?1,period_months=?2
                 WHERE id=?3",
                params![next_date, period_months, domain_id],
            )?;
        }
        Action::CreateSubscription {
            id,
            name,
            currency,
            price_cents,
            due_date,
            billing_day,
        } => {
            services::valid_id(id)?;
            let clean = name.trim();
            if clean.is_empty() {
                return Err("Ingresá el nombre de la suscripción.".into());
            }
            if currency != "ARS" && currency != "USD" {
                return Err("Elegí ARS o USD como moneda.".into());
            }
            positive_amount(*price_cents)?;
            parse(due_date)?;
            if !(1..=31).contains(billing_day) {
                return Err("El día de renovación debe estar entre 1 y 31.".into());
            }
            db.execute(
                "INSERT INTO finance_subscriptions
                   (id, name, currency, price_cents, due_date, billing_day, active)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
                params![id, clean, currency, price_cents, due_date, billing_day],
            )?;
        }
        Action::UpdateSubscription {
            subscription_id,
            name,
            currency,
            price_cents,
            due_date,
            billing_day,
            active,
        } => {
            let clean = name.trim();
            if clean.is_empty() {
                return Err("Ingresá el nombre de la suscripción.".into());
            }
            if currency != "ARS" && currency != "USD" {
                return Err("Elegí ARS o USD como moneda.".into());
            }
            positive_amount(*price_cents)?;
            parse(due_date)?;
            if !(1..=31).contains(billing_day) {
                return Err("El día de renovación debe estar entre 1 y 31.".into());
            }
            let changed = db.execute(
                "UPDATE finance_subscriptions
                 SET name=?1, currency=?2, price_cents=?3, due_date=?4, billing_day=?5, active=?6
                 WHERE id=?7",
                params![
                    clean,
                    currency,
                    price_cents,
                    due_date,
                    billing_day,
                    active,
                    subscription_id
                ],
            )?;
            if changed == 0 {
                return Err("No se encontró la suscripción.".into());
            }
        }
        Action::DeleteSubscription { subscription_id } => {
            let exists: bool = db.query_row(
                "SELECT EXISTS(SELECT 1 FROM finance_subscriptions WHERE id=?1)",
                [subscription_id],
                |r| r.get(0),
            )?;
            if !exists {
                return Err("No se encontró la suscripción.".into());
            }
            if db
                .prepare("SELECT 1 FROM finance_personal_payments WHERE subscription_id=?1")?
                .exists([subscription_id])?
            {
                return Err("La suscripción tiene débitos registrados. Detené el seguimiento para conservarlos.".into());
            }
            db.execute(
                "DELETE FROM finance_subscriptions WHERE id=?1",
                [subscription_id],
            )?;
        }
        Action::PaySubscription {
            account_id,
            subscription_id,
            due_date,
            paid_on,
            amount_cents,
        } => {
            let due = parse(due_date)?;
            payment_date(paid_on, today)?;
            positive_amount(*amount_cents)?;
            let existing: Option<(String, i64, Option<String>)> = db
                .query_row(
                    "SELECT paid_on, amount_cents, account_id
                     FROM finance_personal_payments
                     WHERE subscription_id=?1
                     AND due_date=?2",
                    params![subscription_id, due_date],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            if let Some((paid, cents, account)) = existing {
                if paid != *paid_on
                    || cents != *amount_cents
                    || (account_id.is_some() && account != *account_id)
                {
                    return Err("Este débito ya se confirmó con otros datos.".into());
                }
                return Ok(());
            }
            let (current, day, active): (String, u32, bool) = db
                .query_row(
                    "SELECT due_date, billing_day, active
                     FROM finance_subscriptions
                     WHERE id=?1",
                    [subscription_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?
                .ok_or("No se encontró la suscripción.")?;
            if !active || current != *due_date {
                return Err("La suscripción cambió. Volvé a abrir su ficha.".into());
            }
            let account = account_id.as_deref().unwrap_or("personal:general");
            accounts::check_account(db, "personal", account, "ARS")?;
            let next = due_in_month(add_months(period_start(due), 1)?, day)?;
            db.execute(
                "INSERT INTO finance_personal_payments
                   (id,subscription_id,due_date,paid_on,amount_cents,account_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    format!("debit:{subscription_id}:{due_date}"),
                    subscription_id,
                    due_date,
                    paid_on,
                    amount_cents,
                    account
                ],
            )?;
            db.execute("INSERT INTO finance_payment_prices SELECT ?1,price_cents,currency FROM finance_subscriptions WHERE id=?2",
               params![format!("debit:{subscription_id}:{due_date}"),subscription_id])?;
            db.execute(
                "UPDATE finance_subscriptions SET due_date=?1 WHERE id=?2",
                params![next.to_string(), subscription_id],
            )?;
        }
        Action::StopSubscription {
            subscription_id,
            due_date,
        } => {
            parse(due_date)?;
            let changed = db.execute(
                "UPDATE finance_subscriptions
                 SET active=0
                 WHERE id=?1
                 AND due_date=?2",
                params![subscription_id, due_date],
            )?;
            if changed == 0 {
                return Err("La suscripción cambió. Volvé a abrir su ficha.".into());
            }
        }
        Action::UpdatePersonalPayment {
            reviewed: _,
            payment_id,
            paid_on,
            amount_cents,
        } => {
            payment_date(paid_on, today)?;
            positive_amount(*amount_cents)?;
            let changed = db.execute(
                "UPDATE finance_personal_payments SET paid_on=?1, amount_cents=?2 WHERE id=?3",
                params![paid_on, amount_cents, payment_id],
            )?;
            if changed == 0 {
                return Err("No se encontró el débito.".into());
            }
        }
        Action::DeletePersonalPayment { payment_id, .. } => {
            let row: Option<(String, String)> = db
                .query_row(
                    "SELECT subscription_id, due_date FROM finance_personal_payments WHERE id=?1",
                    [payment_id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            let (subscription_id, payment_due) = row.ok_or("No se encontró el débito.")?;
            let (current_due, day): (String, u32) = db.query_row(
                "SELECT due_date, billing_day FROM finance_subscriptions WHERE id=?1",
                [&subscription_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            let next = due_in_month(add_months(period_start(parse(&payment_due)?), 1)?, day)?;
            let later=db.prepare(
                "SELECT 1 FROM finance_personal_payments WHERE subscription_id=?1 AND due_date>?2"
            )?.exists(params![subscription_id,payment_due])?;
            if current_due != next.to_string() || later {
                return Err(
                    "Hay un débito posterior o cambió el vencimiento. Revisá la suscripción."
                        .into(),
                );
            }
            db.execute(
                "DELETE FROM finance_personal_payments WHERE id=?1",
                [payment_id],
            )?;
            db.execute(
                "UPDATE finance_subscriptions SET due_date=?1 WHERE id=?2",
                params![payment_due, subscription_id],
            )?;
        }
        Action::CreateExpense {
            cost,classification,
            space_id,
            account_id,
            currency,
            category_id,
            treatment,
            id,
            description,
            paid_on,
            amount_cents,
        } => {
            services::valid_id(id)?;
            let clean = description.trim();
            if clean.is_empty() {
                return Err("Ingresá una descripción para el gasto.".into());
            }
            payment_date(paid_on, today)?;
            positive_amount(*amount_cents)?;
            // Only pre-v6 callers omitted the entire scope.
            let legacy = space_id.is_none()
                && account_id.is_none()
                && currency.is_none()
                && category_id.is_none()
                && treatment.is_none();
            let (space, unit) = scope(space_id.as_deref(), currency.as_deref(), legacy)?;
            let advance =
                match treatment
                    .as_deref()
                    .unwrap_or(if legacy { "advance" } else { "operating" })
                {
                    "advance" if account_id.is_none() && (space=="company" && unit=="ARS" || cost.as_ref().and_then(|v|v.payer.as_ref()).is_some()) => {
                        Some(advance_payer(db, cost.as_ref().and_then(|v|v.payer.as_deref()))?)
                    }
                    "operating" => {
                        accounts::check_account(
                            db,
                            space,
                            account_id.as_deref().ok_or("Elegí una cuenta.")?,
                            unit,
                        )?;
                        None
                    }
                    _ => return Err(
                        "El adelanto requiere un aportante y no debita una cuenta."
                            .into(),
                    ),
                };
            accounts::check_category(db, space, category_id.as_deref())?;
            db.execute("INSERT INTO finance_expenses(id,description,paid_on,amount_cents,account_id,category_id,advanced_by)
            VALUES(?1,?2,?3,?4,?5,?6,?7)",params![id,clean,paid_on,amount_cents,account_id,category_id,advance])?;
            if let Some(c)=cost {
                if c.payer.is_some() && advance.is_none() || c.reimburse_by.is_some()!=c.due_date.is_some() {return Err("Revisá el aportante y el reintegro.".into())}
                pro::posting(db,false,id,space,unit,c.project_id.as_deref())?;
                if let (Some(party),Some(due))=(&c.reimburse_by,&c.due_date) {
                    if advance.is_some(){return Err("El reintegro del cliente requiere una cuenta de origen.".into())}
                    pro::obligation(db,&pro::Obligation{id:format!("refund:{id}"),space_id:space.into(),currency:unit.into(),project_id:c.project_id.clone(),party:party.clone(),description:format!("Reintegro · {clean}"),payable:false,due_date:due.clone(),amount_cents:*amount_cents},Some(id))?;
                }
            }
            if let Some(c) = classification {
                if c.category_id != *category_id {
                    return Err("Revisá la categoría del movimiento.".into());
                }
                classify(db, false, id, Some(c))?;
            }
        }
        Action::UpdateExpense {
            applications,assignment,classification,
            reviewed,
            expense_id,
            description,
            paid_on,
            amount_cents,
        } => {
            let clean = description.trim();
            if clean.is_empty() {
                return Err("Ingresá una descripción para el gasto.".into());
            }
            let current: Option<(String, i64, bool)> = db
                .query_row(
                    "SELECT e.paid_on, e.amount_cents, o.expense_id IS NOT NULL
                     FROM finance_expenses e
                     LEFT JOIN finance_initial_expenses o ON o.expense_id = e.id
                     WHERE e.id=?1",
                    [expense_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let (old_paid_on, old_amount, is_initial) =
                current.ok_or("No se encontró el gasto.")?;
            if is_initial && assignment.is_some(){return Err("El proyecto histórico está protegido.".into())}
            if classification.is_some()
                && (is_initial
                    || reviewed
                        .as_ref()
                        .and_then(|r| r.classification.as_ref())
                        .is_none())
            {
                return Err("Volvé a revisar la clasificación del movimiento.".into());
            }
            if is_initial {
                if old_paid_on != *paid_on || old_amount != *amount_cents {
                    return Err(
                        "Los gastos de la carga inicial sólo permiten editar su descripción."
                            .into(),
                    );
                }
                db.execute(
                    "UPDATE finance_expenses SET description=?1 WHERE id=?2",
                    params![clean, expense_id],
                )?;
            } else {
                payment_date(paid_on, today)?;
                positive_amount(*amount_cents)?;
                db.execute(
                    "UPDATE finance_expenses SET description=?1, paid_on=?2, amount_cents=?3 WHERE id=?4",
                    params![clean, paid_on, amount_cents, expense_id],
                )?;
                if let Some(parts)=applications{
                    if reviewed.is_none() {return Err("Volvé a revisar el abono.".into())}
                    pro::revise(db,false,expense_id,*amount_cents,parts)?;
                }else if old_amount!=*amount_cents && db.prepare("SELECT 1 FROM finance_applications WHERE expense_id=?1 OR obligation_id IN (SELECT id FROM finance_obligations WHERE reimbursement_id=?1)")?.exists([expense_id])? {
                    return Err("Anulá el abono antes de cambiar el importe.".into())
                }
                db.execute("UPDATE finance_obligations SET amount_cents=?1,description=?2 WHERE reimbursement_id=?3",params![amount_cents,format!("Reintegro · {clean}"),expense_id])?;
                if let Some(change)=assignment{pro::assign(db,false,expense_id,change)?;}
                classify(db, false, expense_id, classification.as_ref())?;
            }
        }
        Action::DeleteExpense { expense_id, .. } => {
            let current: Option<bool> = db
                .query_row(
                    "SELECT o.expense_id IS NOT NULL
                     FROM finance_expenses e
                     LEFT JOIN finance_initial_expenses o ON o.expense_id = e.id
                     WHERE e.id=?1",
                    [expense_id],
                    |r| r.get(0),
                )
                .optional()?;
            let is_initial = current.ok_or("No se encontró el gasto.")?;
            if is_initial {
                return Err(
                    "No se puede eliminar un gasto perteneciente a la conciliación inicial.".into(),
                );
            }
            let renewal: Option<(String, String, String)> = db
                .query_row(
                    "SELECT domain_id, due_date, next_date FROM finance_renewals WHERE expense_id=?1",
                    [expense_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            if let Some((domain_id, prev_due, next_due)) = renewal {
                if !db.prepare("SELECT 1 FROM finance_domains WHERE id=?1 AND due_date=?2 AND NOT EXISTS(SELECT 1 FROM finance_renewals WHERE domain_id=?1 AND due_date>?3)")?.exists(params![domain_id,next_due,prev_due])? {
                    return Err("Hay una renovación posterior o cambió el vencimiento. Revisá el dominio.".into())
                }
                db.execute(
                    "DELETE FROM finance_renewals WHERE expense_id=?1",
                    [expense_id],
                )?;
                db.execute(
                    "UPDATE finance_domains SET due_date=?1 WHERE id=?2 AND due_date=?3",
                    params![prev_due, domain_id, next_due],
                )?;
            }
            db.execute("DELETE FROM finance_expenses WHERE id=?1", [expense_id])?;
        }
        Action::CreateIncome {
            classification,
            space_id,
            account_id,
            currency,
            category_id,
            id,
            customer_id,
            new_customer_id,
            new_customer_name,
            service_id,
            project_id,
            description,
            paid_on,
            amount_cents,
        } => {
            services::valid_id(id)?;
            let clean = description.trim();
            if clean.is_empty() {
                return Err("Ingresá una descripción para el ingreso.".into());
            }
            payment_date(paid_on, today)?;
            positive_amount(*amount_cents)?;
            let legacy = space_id.is_none()
                && account_id.is_none()
                && currency.is_none()
                && category_id.is_none();
            let (space, unit) = scope(space_id.as_deref(), currency.as_deref(), legacy)?;
            let account = if legacy {
                "company:general"
            } else {
                account_id.as_deref().ok_or("Elegí una cuenta.")?
            };
            accounts::check_account(db, space, account, unit)?;
            accounts::check_category(db, space, category_id.as_deref())?;
            let resolved_service = if [
                customer_id,
                new_customer_id,
                new_customer_name,
                service_id,
            ]
            .iter()
            .all(|v| v.is_none())
            {
                None
            } else {
                if space != "company" || unit != "ARS" {
                    return Err("Los servicios existentes corresponden a Empresa en ARS.".into());
                }
                Some(services::resolve_income_service(
                    db,
                    customer_id.as_deref(),
                    new_customer_id.as_deref(),
                    new_customer_name.as_deref(),
                    service_id.as_deref(),
                    project_id.as_deref(),
                )?)
            };
            db.execute(
                "INSERT INTO finance_incomes (id, service_id, description, paid_on, amount_cents,account_id,category_id)
                 VALUES (?1, ?2, ?3, ?4, ?5,?6,?7)",
                params![id, resolved_service, clean, paid_on, amount_cents,account,category_id],
            )?;
            if resolved_service.is_none() && project_id.is_some(){pro::posting(db,true,id,space,unit,project_id.as_deref())?;}
            if let Some(c) = classification {
                if c.category_id != *category_id {
                    return Err("Revisá la categoría del movimiento.".into());
                }
                classify(db, true, id, Some(c))?;
            }
        }
        Action::UpdateIncome {
            applications,assignment,classification,
            reviewed,
            income_id,
            description,
            paid_on,
            amount_cents,
        } => {
            let clean = description.trim();
            if clean.is_empty() {
                return Err("Ingresá una descripción para el ingreso.".into());
            }
            let current: Option<(String, i64, bool)> = db
                .query_row(
                    "SELECT i.paid_on, i.amount_cents, o.income_id IS NOT NULL
                     FROM finance_incomes i
                     LEFT JOIN finance_initial_incomes o ON o.income_id = i.id
                     WHERE i.id=?1",
                    [income_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let (old_paid_on, old_amount, is_initial) =
                current.ok_or("No se encontró el ingreso.")?;
            if let Some(parts)=applications{
                if is_initial || reviewed.is_none() {return Err("El cobro está protegido o falta revisar el abono.".into())}
                pro::revise(db,true,income_id,*amount_cents,parts)?;
            }else if old_amount != *amount_cents
                && db
                    .prepare("SELECT 1 FROM finance_installments WHERE income_id=?1 UNION ALL SELECT 1 FROM finance_applications WHERE income_id=?1")?
                    .exists([income_id])?
            {
                return Err(
                    "Desvinculá primero las cuotas para cambiar el importe del cobro.".into(),
                );
            }
            if is_initial && assignment.is_some(){return Err("El proyecto histórico está protegido.".into())}
            if classification.is_some()
                && (is_initial
                    || reviewed
                        .as_ref()
                        .and_then(|r| r.classification.as_ref())
                        .is_none())
            {
                return Err("Volvé a revisar la clasificación del movimiento.".into());
            }
            if is_initial {
                if old_paid_on != *paid_on || old_amount != *amount_cents {
                    return Err(
                        "Los ingresos de la carga inicial sólo permiten editar su descripción."
                            .into(),
                    );
                }
                db.execute(
                    "UPDATE finance_incomes SET description=?1 WHERE id=?2",
                    params![clean, income_id],
                )?;
            } else {
                payment_date(paid_on, today)?;
                positive_amount(*amount_cents)?;
                db.execute(
                    "UPDATE finance_incomes SET description=?1, paid_on=?2, amount_cents=?3 WHERE id=?4",
                    params![clean, paid_on, amount_cents, income_id],
                )?;
                if let Some(change)=assignment{pro::assign(db,true,income_id,change)?;}
                classify(db, true, income_id, classification.as_ref())?;
            }
        }
        Action::DeleteIncome { income_id, .. } => {
            let current: Option<bool> = db
                .query_row(
                    "SELECT o.income_id IS NOT NULL
                     FROM finance_incomes i
                     LEFT JOIN finance_initial_incomes o ON o.income_id = i.id
                     WHERE i.id=?1",
                    [income_id],
                    |r| r.get(0),
                )
                .optional()?;
            let is_initial = current.ok_or("No se encontró el ingreso.")?;
            if is_initial {
                return Err(
                    "No se puede eliminar un ingreso perteneciente a la conciliación inicial."
                        .into(),
                );
            }
            db.execute(
                "UPDATE finance_installments SET income_id=NULL WHERE income_id=?1",
                [income_id],
            )?;
            db.execute("DELETE FROM finance_incomes WHERE id=?1", [income_id])?;
        }
    }
    Ok(())
}
