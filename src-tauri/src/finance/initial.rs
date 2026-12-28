use super::{dates, initialize, report, schedule, FinanceData, LedgerResult};
use chrono::{Datelike, Months, NaiveDate};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashSet;

const MAX_CENTS: i64 = 9_007_199_254_740_991;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Workbook {
    expenses: Vec<OpeningExpense>,
    incomes: Vec<OpeningIncome>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OpeningExpense {
    description: String,
    paid_on: String,
    amount_cents: i64,
    #[serde(rename = "provider")]
    _provider: Option<String>,
    #[serde(rename = "paymentMethod")]
    _payment_method: Option<String>,
    #[serde(rename = "category")]
    _category: Option<String>,
    advanced_by: Option<String>,
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Precision {
    Effective,
    Accumulated,
}

impl Precision {
    fn as_str(&self) -> &'static str {
        match self {
            Self::Effective => "effective",
            Self::Accumulated => "accumulated",
        }
    }
}

#[derive(Clone, Copy, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
enum CollectionMode {
    #[default]
    Recurring,
    Once,
    Paused,
}

impl CollectionMode {
    fn as_str(self) -> &'static str {
        match self {
            Self::Recurring => "recurring",
            Self::Once => "once",
            Self::Paused => "paused",
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OpeningIncome {
    customer_name: String,
    first_paid_on: String,
    first_receipt_cents: Option<i64>,
    amount_cents: i64,
    monthly_cents: Option<i64>,
    paid_through: Option<String>,
    next_due_date: Option<String>,
    #[serde(default)]
    collection_mode: CollectionMode,
    date_precision: Option<Precision>,
    description: Option<String>,
    #[serde(rename = "paymentMethod")]
    _payment_method: Option<String>,
    #[serde(rename = "category")]
    _category: Option<String>,
}

struct BillingTerms {
    monthly_cents: i64,
    through: NaiveDate,
    next: NaiveDate,
}

impl OpeningIncome {
    fn precision(&self) -> Precision {
        self.date_precision
            .unwrap_or(if self.collection_mode == CollectionMode::Once {
                Precision::Effective
            } else {
                Precision::Accumulated
            })
    }

    fn billing_terms(&self) -> LedgerResult<Option<BillingTerms>> {
        let through = self.paid_through.as_deref().unwrap_or("");
        let next = self.next_due_date.as_deref().unwrap_or("");
        if self.collection_mode == CollectionMode::Once {
            if !through.is_empty() || !next.is_empty() || self.monthly_cents.unwrap_or(0) != 0 {
                return Err(format!("{}: un cobro sin continuidad no lleva cuota, mes cubierto ni próximo vencimiento.", self.customer_name).into());
            }
            if self.precision() != Precision::Effective {
                return Err(format!(
                    "{}: el pago único necesita una fecha efectiva.",
                    self.customer_name
                )
                .into());
            }
            return Ok(None);
        }
        let monthly_cents = self.monthly_cents.ok_or("Falta la cuota mensual.")?;
        positive(monthly_cents)?;
        let through = dates::parse(&format!("{through}-01"))?;
        let next = dates::parse(next)?;
        if dates::period_start(next) <= through {
            return Err(format!(
                "{}: el próximo cobro debe ser posterior al último mes cubierto.",
                self.customer_name
            )
            .into());
        }
        Ok(Some(BillingTerms {
            monthly_cents,
            through,
            next,
        }))
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpeningTotals {
    pub(super) imported_on: String,
    pub(super) expense_cents: i64,
    pub(super) income_cents: i64,
    pub(super) recovered_cents: i64,
    pub(super) remaining_cents: i64,
}

fn positive(cents: i64) -> LedgerResult<()> {
    if !(1..=MAX_CENTS).contains(&cents) {
        return Err("El importe debe ser positivo y representable en centavos.".into());
    }
    Ok(())
}

fn add(total: i64, cents: i64) -> LedgerResult<i64> {
    positive(cents)?;
    total
        .checked_add(cents)
        .filter(|v| *v <= MAX_CENTS)
        .ok_or_else(|| "El total excede los importes admitidos.".into())
}

fn sum_and_validate(book: &Workbook, today: NaiveDate) -> LedgerResult<OpeningTotals> {
    if book.expenses.is_empty() && book.incomes.is_empty() {
        return Err("La planilla no contiene filas para importar.".into());
    }
    let mut expenses = 0;
    for (i, row) in book.expenses.iter().enumerate() {
        if row.description.trim().is_empty() || dates::parse(&row.paid_on)? > today {
            return Err(format!(
                "Gasto {}: revisá la descripción y la fecha efectiva.",
                i + 1
            )
            .into());
        }
        if row
            .advanced_by
            .as_deref()
            .is_none_or(|who| super::professional::name(who.trim()).is_err())
        {
            return Err(format!(
                "Gasto {}: indicá quién adelantó el importe (hasta 100 caracteres).",
                i + 1
            )
            .into());
        }
        expenses = add(expenses, row.amount_cents)?;
    }
    let mut incomes = 0;
    let mut names = HashSet::new();
    for (i, row) in book.incomes.iter().enumerate() {
        if let Some(first) = row.first_receipt_cents {
            positive(first)?;
            if first > row.amount_cents || row.precision() == Precision::Effective {
                return Err(format!("Ingreso {}: el primer cobro sólo se detalla dentro de su acumulado y no puede superar el total.", i + 1).into());
            }
        }
        let name = row.customer_name.trim();
        if name.is_empty() || !names.insert(name.to_lowercase()) {
            return Err(format!("Ingreso {}: el cliente está vacío o repetido.", i + 1).into());
        }
        if dates::parse(&row.first_paid_on)? > today {
            return Err(format!(
                "Ingreso {}: la primera fecha de pago está en el futuro.",
                i + 1
            )
            .into());
        }
        incomes = add(incomes, row.amount_cents)?;
    }
    let recovered = expenses.min(incomes);
    Ok(OpeningTotals {
        imported_on: today.to_string(),
        expense_cents: expenses,
        income_cents: incomes,
        recovered_cents: recovered,
        remaining_cents: expenses - recovered,
    })
}

// Every supported financial mutation writes a receipt, including pauses and
// cancellations. Also check seed identities before clearing any sample rows.
pub(super) fn available(db: &Connection) -> LedgerResult<bool> {
    let used: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM finance_initial_import)
        OR EXISTS(SELECT 1 FROM finance_requests) OR EXISTS(SELECT 1 FROM finance_renewals)",
        [],
        |r| r.get(0),
    )?;
    if used {
        return Ok(false);
    }
    let mut empty = true;
    let mut demo = true;
    for (table, ids) in [
        ("finance_customers", &["meridiano", "norte"][..]),
        ("finance_services", &["meridiano", "norte"][..]),
        ("finance_incomes", &["norte-advance"][..]),
        (
            "finance_expenses",
            &["initial-hosting", "initial-investment"][..],
        ),
        (
            "finance_domains",
            &["domain-atlas", "domain-meridiano", "domain-norte"][..],
        ),
        ("finance_subscriptions", &["sub-lectura", "sub-nube"][..]),
        ("finance_personal_payments", &["lectura-first"][..]),
    ] {
        let mut stmt = db.prepare(&format!("SELECT id FROM {table} ORDER BY id"))?;
        let stored: Vec<String> = stmt
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        empty &= stored.is_empty();
        demo &= stored == ids;
        if !empty && !demo {
            return Ok(false);
        }
    }
    if empty {
        return Ok(db.query_row(
            "SELECT NOT EXISTS(SELECT 1 FROM finance_installments)",
            [],
            |r| r.get(0),
        )?);
    }
    Ok(demo)
}

fn rows_in_id_order(
    db: &Connection,
    table: &str,
) -> rusqlite::Result<Vec<Vec<rusqlite::types::Value>>> {
    // The table argument is chosen exclusively from the static list below.
    let mut statement = db.prepare(&format!("SELECT * FROM {table} ORDER BY id"))?;
    let columns = statement.column_count();
    let rows = statement.query_map([], |row| (0..columns).map(|col| row.get(col)).collect())?;
    rows.collect()
}

fn verify_before_replacing_demo(db: &Connection) -> LedgerResult<()> {
    let seed_day: Option<String> = db.query_row(
        "SELECT (SELECT due_date FROM finance_subscriptions WHERE id='sub-nube')",
        [],
        |r| r.get(0),
    )?;
    let Some(seed_day) = seed_day else {
        return Ok(());
    }; // Empty profile.
       // Compare the actual rows with the original demo before deleting anything.
       // Reads can extend the billing horizon even when the user made no edits.
    let expected = Connection::open_in_memory()?;
    initialize(&expected, dates::parse(&seed_day)?, true)?;
    let next: String = db.query_row("SELECT max(next_period) FROM finance_services", [], |r| {
        r.get(0)
    })?;
    let generated_as_of = dates::parse(&format!("{next}-01"))?
        .checked_sub_months(Months::new(13))
        .ok_or("Calendario no reconocido.")?;
    schedule::generate(&expected, generated_as_of)?;
    for table in [
        "finance_customers",
        "finance_services",
        "finance_domains",
        "finance_incomes",
        "finance_expenses",
        "finance_subscriptions",
        "finance_installments",
        "finance_personal_payments",
    ] {
        if rows_in_id_order(db, table)? != rows_in_id_order(&expected, table)? {
            return Err("Las cuentas existentes difieren de la demo original. No se reemplazaron tus datos.".into());
        }
    }
    Ok(())
}

fn record_covered(
    db: &Connection,
    customer: &str,
    income: &str,
    amount_cents: i64,
    terms: &BillingTerms,
) -> LedgerResult<()> {
    // A confirmed boundary can be preserved without manufacturing partial
    // installments when the original plan prices or covered amounts are unknown.
    if amount_cents % terms.monthly_cents == 0 {
        let count = u32::try_from(amount_cents / terms.monthly_cents)
            .map_err(|_| "La cantidad de meses cubiertos no es válida.")?;
        let last = terms.through;
        let mut month = last
            .checked_sub_months(Months::new(count - 1))
            .filter(|d| d.year() > 0)
            .ok_or("Los meses cubiertos quedan fuera del calendario.")?;
        while month <= last {
            let period = dates::period(month);
            let due = dates::due_in_month(month, terms.next.day())?;
            db.execute("INSERT INTO finance_installments (id,service_id,period,due_date,amount_cents,income_id)
                        VALUES (?1,?2,?3,?4,?5,?6)",params![format!("{customer}:{period}"),customer,period,due.to_string(),terms.monthly_cents,income])?;
            month = dates::add_months(month, 1)?;
        }
    }
    let first_due = dates::period(terms.next);
    db.execute(
        "INSERT INTO finance_installments (id,service_id,period,due_date,amount_cents)
                VALUES (?1,?2,?3,?4,?5)",
        params![
            format!("{customer}:{first_due}"),
            customer,
            first_due,
            terms.next.to_string(),
            terms.monthly_cents
        ],
    )?;
    Ok(())
}

// Older versions kept this information only in the immutable source document.
// Attach labels by original row number, never by the order of effective dates.
pub(super) fn recover_categories(db: &Connection) -> LedgerResult<()> {
    let source: Option<String> = db.query_row(
        "SELECT (SELECT source_json FROM finance_initial_import WHERE id=1)",
        [],
        |r| r.get(0),
    )?;
    let Some(source) = source else { return Ok(()) };
    let source: Value = serde_json::from_str(&source)?;
    let mut labels = db
        .prepare("SELECT name,id FROM finance_categories WHERE space_id='company'")?
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?.to_lowercase(),
                r.get::<_, String>(1)?,
            ))
        })?
        .collect::<rusqlite::Result<std::collections::HashMap<_, _>>>()?;
    for (key,sql) in [
        ("incomes","UPDATE finance_incomes SET category_id=?1 WHERE id=(SELECT income_id FROM finance_initial_incomes WHERE source_row=?2)"),
        ("expenses","UPDATE finance_expenses SET category_id=?1 WHERE id=(SELECT expense_id FROM finance_initial_expenses WHERE source_row=?2)")
    ]{
        for (i,row) in source[key].as_array().into_iter().flatten().enumerate(){
            let Some(name)=row["category"].as_str().map(str::trim).filter(|n|!n.is_empty()) else {continue};
            let id=match labels.entry(name.to_lowercase()){
                std::collections::hash_map::Entry::Occupied(entry)=>entry.into_mut(),
                std::collections::hash_map::Entry::Vacant(entry)=>{
                    let id=format!("company:initial:{key}:{i}");
                    db.execute("INSERT INTO finance_categories(id,space_id,name) VALUES(?1,'company',?2)",params![id,name])?;
                    entry.insert(id)
                }
            };
            db.execute(sql,params![id.as_str(),i+1])?;
        }
    }
    Ok(())
}

fn import(db: &mut Connection, today: &str, payload: Value) -> LedgerResult<FinanceData> {
    let day = dates::parse(today)?;
    let source_json = serde_json::to_string(&payload)?;
    let rows: Workbook = serde_json::from_value(payload)
        .map_err(|e| format!("La planilla contiene datos inválidos: {e}"))?;
    let totals = sum_and_validate(&rows, day)?;
    db.pragma_update(None, "foreign_keys", true)?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    crate::backup::check_session(&tx)?;
    crate::workspace::migrate_if_present(&tx)?;
    initialize(&tx, day, false)?;
    if !available(&tx)? {
        return Err("La carga inicial ya se realizó o el espacio contiene operaciones. No se modificaron las cuentas.".into());
    }
    verify_before_replacing_demo(&tx)?;
    tx.execute(
        "UPDATE finance_meta SET legacy_distribution=0 WHERE id=1",
        [],
    )?;
    tx.execute_batch("DELETE FROM finance_installments; DELETE FROM finance_personal_payments;
                      DELETE FROM finance_incomes; DELETE FROM finance_expenses; DELETE FROM finance_domains;
                      DELETE FROM finance_subscriptions; DELETE FROM finance_services; DELETE FROM finance_customers;")?;
    tx.execute("INSERT INTO finance_initial_import(id,imported_on,expense_cents,income_cents,recovered_cents,remaining_cents,source_json)
                VALUES (1,?1,?2,?3,?4,?5,?6)",params![today,totals.expense_cents,totals.income_cents,totals.recovered_cents,totals.remaining_cents,source_json])?;

    // The original spreadsheet applies its entire income pool in expense-row
    // order. These opening allocations are frozen before normal dated entries.
    let mut credit = totals.income_cents;
    for (index, expense) in rows.expenses.iter().enumerate() {
        let n = index + 1;
        let id = format!("initial-expense-{n}");
        let recovered = expense.amount_cents.min(credit);
        credit -= recovered;
        tx.execute("INSERT INTO finance_expenses(id,description,paid_on,amount_cents,advanced_by) VALUES (?1,?2,?3,?4,?5)",params![id,expense.description.trim(),expense.paid_on,expense.amount_cents,expense.advanced_by.as_deref().map(str::trim)])?;
        tx.execute("INSERT INTO finance_initial_expenses(expense_id,source_row,recovered_cents) VALUES (?1,?2,?3)",params![id,n,recovered])?;
    }
    let mut debt = totals.expense_cents;
    for (index, row) in rows.incomes.iter().enumerate() {
        let n = index + 1;
        let customer = format!("initial-customer-{n}");
        let income = format!("initial-income-{n}");
        let terms = row.billing_terms()?;
        let next = terms.as_ref().map(|terms| terms.next);
        let next_period = next
            .map(|day| dates::add_months(dates::period_start(day), 1))
            .transpose()?
            .map(dates::period);
        let recovered = row.amount_cents.min(debt);
        debt -= recovered;
        let profit = row.amount_cents - recovered;
        tx.execute(
            "INSERT INTO finance_customers(id,name) VALUES(?1,?2)",
            params![customer, row.customer_name.trim()],
        )?;
        tx.execute("INSERT INTO finance_services (id,customer_id,mode,amount_cents,billing_day,first_period,
                   first_due_date,next_period,paused) VALUES(?1,?1,?2,?3,?4,?5,?6,?7,?8)",
            params![customer,if terms.is_some() {"monthly"} else {"oneoff"},
                terms.as_ref().map_or(row.amount_cents,|terms| terms.monthly_cents),
                next.map(|day| day.day()),next.map(dates::period),next.map(|day|day.to_string()),next_period,
                row.collection_mode==CollectionMode::Paused])?;
        tx.execute("INSERT INTO finance_incomes (id,service_id,description,paid_on,amount_cents) VALUES (?1,?2,?3,?4,?5)",
            params![income,customer,row.description.as_deref().unwrap_or("Carga inicial"),row.first_paid_on,row.amount_cents])?;
        tx.execute(
            "INSERT INTO finance_initial_incomes (income_id,source_row,date_precision,paid_through,
               next_due_date,recovered_cents,diego_cents,brother_cents,unassigned_cents,collection_mode)
             VALUES (?1,?2,?3,?4,?5,?6,0,0,?7,?8)",
            params![
                income,
                n,
                row.precision().as_str(),
                terms.as_ref().map(|terms| dates::period(terms.through)),
                next.map(|day| day.to_string()),
                recovered,
                profit,
                row.collection_mode.as_str()
            ],
        )?;
        if let Some(terms) = terms {
            record_covered(&tx, &customer, &income, row.amount_cents, &terms)?;
        }
    }
    schedule::generate(&tx, day)?;
    recover_categories(&tx)?;
    let data = report::snapshot(&tx, day)?;
    tx.commit()?;
    Ok(data)
}

pub fn import_initial(
    db: &mut Connection,
    today: &str,
    payload: Value,
) -> Result<FinanceData, String> {
    import(db, today, payload).map_err(|e| e.to_string())
}
