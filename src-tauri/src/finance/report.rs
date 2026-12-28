use super::{accounts, initial, initial::OpeningTotals, LedgerResult};
use rusqlite::{Connection, OptionalExtension, Row};
use serde::Serialize;
mod management;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Customer {
    id: String,
    name: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingService {
    id: String,
    customer_id: String,
    project_id: Option<String>,
    mode: String,
    amount_cents: Option<i64>,
    billing_day: Option<u32>,
    paused: bool,
    first_period: Option<String>,
    first_due_date: Option<String>,
    next_period: Option<String>,
    first_paid_on: Option<String>,
    paid_through: Option<String>,
    next_due_date: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installment {
    applications: Vec<serde_json::Value>,
    remaining_cents: i64,
    id: String,
    customer_id: String,
    service_id: String,
    period: String,
    due_date: String,
    amount_cents: i64,
    income_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Domain {
    id: String,
    name: String,
    project_name: String,
    project_id: Option<String>,
    due_date: Option<String>,
    period_months: Option<u32>,
    client_pays: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Subscription {
    id: String,
    name: String,
    currency: String,
    price_cents: i64,
    due_date: String,
    billing_day: u32,
    active: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonalPayment {
    price_cents: Option<i64>,
    price_currency: Option<String>,
    account_id: Option<String>,
    space_id: &'static str,
    currency: &'static str,
    id: String,
    subscription_id: String,
    due_date: String,
    paid_on: String,
    amount_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Income {
    rule_on: Option<String>,
    party: Option<String>,
    obligation_id: Option<String>,
    reimbursement_id: Option<String>,
    allocations: Vec<management::Share>,
    id: String,
    customer_id: Option<String>,
    service_id: Option<String>,
    space_id: String,
    currency: String,
    account_id: Option<String>,
    category_id: Option<String>,
    project_id: Option<String>,
    payment_method: Option<String>,
    activity_cents: Option<i64>,
    applied_cents: Option<i64>,
    description: String,
    paid_on: String,
    amount_cents: i64,
    recovered_cents: i64,
    first_share_cents: i64,
    second_share_cents: i64,
    first_paid_on: Option<String>,
    date_precision: String,
    first_receipt_cents: Option<i64>,
    is_initial: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Expense {
    applied_cents: Option<i64>,
    obligation_id: Option<String>,
    space_id: String,
    currency: String,
    account_id: Option<String>,
    category_id: Option<String>,
    project_id: Option<String>,
    advanced_by: Option<String>,
    provider: Option<String>,
    payment_method: Option<String>,
    id: String,
    description: String,
    paid_on: String,
    amount_cents: i64,
    recovered_cents: i64,
    is_initial: bool,
    renewal_domain_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Monthly {
    space_id: String,
    currency: String,
    month: String,
    income_cents: i64,
    expense_cents: i64,
    payment_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinanceData {
    #[serde(flatten)]
    currency_data: super::currency::CurrencyData,
    #[serde(flatten)]
    planning: super::planning::Planning,
    #[serde(flatten)]
    management: management::Management,
    as_of: String,
    available: Vec<accounts::Available>,
    monthly: Vec<Monthly>,
    spaces: Vec<accounts::Space>,
    accounts: Vec<accounts::Account>,
    categories: Vec<accounts::Category>,
    transfers: Vec<accounts::Transfer>,
    customers: Vec<Customer>,
    services: Vec<BillingService>,
    installments: Vec<Installment>,
    domains: Vec<Domain>,
    subscriptions: Vec<Subscription>,
    personal_payments: Vec<PersonalPayment>,
    incomes: Vec<Income>,
    expenses: Vec<Expense>,
    initial_import: Option<OpeningTotals>,
    can_import: bool,
}

fn list<T>(
    db: &Connection,
    sql: &str,
    map: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> rusqlite::Result<Vec<T>> {
    let mut statement = db.prepare(sql)?;
    let rows = statement.query_map([], map)?;
    rows.collect()
}

// Both lists are ordered by effective date and then insertion order. A receipt
// can cover only advances that already existed on that date, including that day.
pub(super) fn split_profit(available: i64, next_odd_to_first: &mut bool) -> i64 {
    let mut first = available / 2;
    if available % 2 != 0 {
        first += i64::from(*next_odd_to_first);
        *next_odd_to_first = !*next_odd_to_first;
    }
    first
}

pub(super) fn snapshot(db: &Connection, today: chrono::NaiveDate) -> LedgerResult<FinanceData> {
    // Backup verification also reads v6 snapshots in read-only mode.
    let has_management = db.query_row("SELECT version>=8 FROM finance_meta", [], |r| {
        r.get::<_, bool>(0)
    })?;
    let has_details = db.query_row(
        "SELECT version >= 7 FROM finance_meta WHERE id=1",
        [],
        |r| r.get::<_, bool>(0),
    )?;
    let method = if has_details {
        "i.payment_method"
    } else {
        "NULL"
    };
    let expense_method = if has_details {
        "e.payment_method"
    } else {
        "NULL"
    };
    let provider = if has_details { "e.provider" } else { "NULL" };
    let mut incomes = list(
        db,
        &format!("SELECT i.id, s.customer_id, i.description, i.paid_on, i.amount_cents,
                coalesce(o.recovered_cents,0), coalesce(o.diego_cents,0), coalesce(o.brother_cents,0),
                CASE WHEN o.income_id IS NOT NULL THEN i.paid_on END, coalesce(o.date_precision,'effective'),
                CASE WHEN o.date_precision = 'accumulated' THEN json_extract(
                    batch.source_json, '$.incomes[' || (o.source_row-1) || '].firstReceiptCents') END, i.service_id,
                o.income_id IS NOT NULL,coalesce(a.space_id,'company'),coalesce(a.currency,'ARS'),i.account_id,i.category_id,s.project_id,
                (SELECT sum(b.amount_cents) FROM finance_installments b WHERE b.income_id=i.id),
                CASE WHEN o.source_row IS NULL THEN {method} ELSE json_extract(batch.source_json,'$.incomes[' || (o.source_row-1) || '].paymentMethod') END
         FROM finance_incomes i LEFT JOIN finance_services s ON s.id=i.service_id
         LEFT JOIN finance_accounts a ON a.id=i.account_id
         LEFT JOIN finance_initial_incomes o ON o.income_id=i.id
         LEFT JOIN finance_initial_import batch ON o.income_id IS NOT NULL AND batch.id=1
         ORDER BY i.paid_on, i.seq"),
        |row| {
            Ok(Income {rule_on:None,party:None,obligation_id:None,reimbursement_id:None,allocations:vec![],
                id: row.get(0)?,
                customer_id: row.get(1)?,
                service_id: row.get(11)?,
                description: row.get(2)?,
                paid_on: row.get(3)?,
                amount_cents: row.get(4)?,
                recovered_cents: row.get(5)?,
                first_share_cents: row.get(6)?,
                second_share_cents: row.get(7)?,
                first_paid_on: row.get(8)?,
                date_precision: row.get(9)?,
                first_receipt_cents: row.get(10)?,
                is_initial: row.get(12)?,
                space_id: row.get(13)?,
                currency: row.get(14)?,
                account_id: row.get(15)?,
                category_id: row.get(16)?,
                project_id: row.get(17)?,
                activity_cents: if row.get::<_, String>(9)? == "accumulated" {
                    row.get(10)?
                } else {
                    row.get(4)?
                },
                applied_cents: row.get(18)?,
                payment_method: row.get(19)?,
            })
        },
    )?;
    let mut expenses = list(
        db,
        &format!("SELECT e.id, e.description, e.paid_on, e.amount_cents, coalesce(o.recovered_cents,0),
                o.expense_id IS NOT NULL, r.domain_id,coalesce(a.space_id,'company'),coalesce(a.currency,'ARS'),e.account_id,e.category_id,d.project_id,e.advanced_by,
                CASE WHEN o.source_row IS NULL THEN {provider} ELSE json_extract(batch.source_json,'$.expenses[' || (o.source_row-1) || '].provider') END,
                CASE WHEN o.source_row IS NULL THEN {expense_method} ELSE json_extract(batch.source_json,'$.expenses[' || (o.source_row-1) || '].paymentMethod') END
         FROM finance_expenses e LEFT JOIN finance_accounts a ON a.id=e.account_id
         LEFT JOIN finance_initial_expenses o ON o.expense_id=e.id
         LEFT JOIN finance_initial_import batch ON o.expense_id IS NOT NULL AND batch.id=1
         LEFT JOIN finance_renewals r ON r.expense_id=e.id LEFT JOIN finance_domains d ON d.id=r.domain_id
         ORDER BY e.paid_on, e.seq"),
        |row| {
            Ok(Expense {applied_cents:None,obligation_id:None,
                id: row.get(0)?,
                description: row.get(1)?,
                paid_on: row.get(2)?,
                amount_cents: row.get(3)?,
                recovered_cents: row.get(4)?,
                is_initial: row.get(5)?,
                renewal_domain_id: row.get(6)?,
                space_id: row.get(7)?,
                currency: row.get(8)?,
                account_id: row.get(9)?,
                category_id: row.get(10)?,
                project_id: row.get(11)?,
                advanced_by: row.get(12)?,
                provider: row.get(13)?,
                payment_method: row.get(14)?,
            })
        },
    )?;
    let customers = list(
        db,
        "SELECT id,name FROM finance_customers ORDER BY name,id",
        |r| {
            Ok(Customer {
                id: r.get(0)?,
                name: r.get(1)?,
            })
        },
    )?;
    let mut services = list(
        db,
        "SELECT s.id,s.customer_id,s.mode,s.amount_cents,s.billing_day,s.first_period,
                s.first_due_date,s.next_period,s.paused,s.project_id,opening.paid_on,opening.paid_through,
                (SELECT min(due_date) FROM finance_installments b WHERE b.service_id=s.id AND b.income_id IS NULL)
         FROM finance_services s LEFT JOIN (
             SELECT i.service_id, i.paid_on, o.paid_through
             FROM finance_initial_incomes o JOIN finance_incomes i ON i.id=o.income_id
         ) opening ON opening.service_id=s.id ORDER BY s.customer_id,s.id",
        |row| {
            Ok(BillingService {
                id: row.get(0)?,
                customer_id: row.get(1)?, mode:row.get(2)?,amount_cents:row.get(3)?,
                billing_day:row.get(4)?,first_period:row.get(5)?,first_due_date:row.get(6)?,
                next_period:row.get(7)?,paused:row.get(8)?,project_id:row.get(9)?,
                first_paid_on:row.get(10)?,paid_through:row.get(11)?,next_due_date:row.get(12)?,
            })
        },
    )?;
    let mut installments = list(
        db,
        "SELECT b.id,s.customer_id,b.period,b.due_date,b.amount_cents,b.income_id,b.service_id
         FROM finance_installments b JOIN finance_services s ON s.id=b.service_id ORDER BY b.due_date,s.customer_id,s.id",
        |row| {
            Ok(Installment {
                applications:vec![],remaining_cents:if row.get::<_,Option<String>>(5)?.is_none(){row.get(4)?}else{0},
                id: row.get(0)?,
                customer_id: row.get(1)?,
                period: row.get(2)?,
                due_date: row.get(3)?,
                amount_cents: row.get(4)?,
                income_id: row.get(5)?,
                service_id: row.get(6)?,
            })
        },
    )?;
    let domains = list(
        db,
        "SELECT id, name, project_name, due_date, period_months,project_id,client_pays
         FROM finance_domains ORDER BY due_date, id",
        |row| {
            Ok(Domain {
                id: row.get(0)?,
                name: row.get(1)?,
                project_name: row.get(2)?,
                due_date: row.get(3)?,
                period_months: row.get(4)?,
                project_id: row.get(5)?,
                client_pays: row.get(6)?,
            })
        },
    )?;
    let subscriptions = list(
        db,
        "SELECT id, name, currency, price_cents, due_date, billing_day, active
         FROM finance_subscriptions ORDER BY due_date, id",
        |row| {
            Ok(Subscription {
                id: row.get(0)?,
                name: row.get(1)?,
                currency: row.get(2)?,
                price_cents: row.get(3)?,
                due_date: row.get(4)?,
                billing_day: row.get(5)?,
                active: row.get(6)?,
            })
        },
    )?;
    let mut planning = super::planning::load(db, today)?;
    let prices = if db.query_row("SELECT version>=9 FROM finance_meta", [], |r| {
        r.get::<_, bool>(0)
    })? {
        "SELECT p.id,subscription_id,due_date,paid_on,amount_cents,account_id,q.price_cents,q.currency FROM finance_personal_payments p LEFT JOIN finance_payment_prices q ON q.payment_id=p.id ORDER BY paid_on,due_date,p.id"
    } else {
        "SELECT id,subscription_id,due_date,paid_on,amount_cents,account_id,NULL,NULL FROM finance_personal_payments ORDER BY paid_on,due_date,id"
    };
    let personal_payments = list(db, prices, |row| {
        Ok(PersonalPayment {
            price_cents: row.get(6)?,
            price_currency: row.get(7)?,
            account_id: row.get(5)?,
            space_id: "personal",
            currency: "ARS",
            id: row.get(0)?,
            subscription_id: row.get(1)?,
            due_date: row.get(2)?,
            paid_on: row.get(3)?,
            amount_cents: row.get(4)?,
        })
    })?;
    let mut management = if has_management {
        management::load(db, &mut incomes, &mut expenses, &mut installments)?
    } else {
        management::Management::default()
    };
    for s in &mut services {
        s.next_due_date = installments
            .iter()
            .find(|b| b.service_id == s.id && b.remaining_cents > 0)
            .map(|b| b.due_date.clone());
    }
    management.legacy_distribution = super::legacy_distribution(db)?;
    if management.legacy_distribution {
        management.legacy_participants = Some(super::legacy::participants(db)?);
    }
    if !management.legacy_distribution && incomes.iter().any(|i| i.is_initial) {
        management::opening_shares(db, &mut incomes)?;
    }
    management::allocate(&mut incomes, &mut expenses, &management)?;
    let initial_import = db
        .query_row(
            "SELECT imported_on,expense_cents,income_cents,recovered_cents,remaining_cents
        FROM finance_initial_import WHERE id=1",
            [],
            |row| {
                Ok(OpeningTotals {
                    imported_on: row.get(0)?,
                    expense_cents: row.get(1)?,
                    income_cents: row.get(2)?,
                    recovered_cents: row.get(3)?,
                    remaining_cents: row.get(4)?,
                })
            },
        )
        .optional()?;
    let can_import = initial::available(db)?;
    // Guard all aggregates that cross the JavaScript integer boundary, including unbalanced accounts.
    let mut totals = std::collections::BTreeMap::new();
    for (space, unit, cents) in incomes
        .iter()
        .map(|r| (r.space_id.as_str(), r.currency.as_str(), r.amount_cents))
        .chain(
            expenses
                .iter()
                .map(|r| (r.space_id.as_str(), r.currency.as_str(), r.amount_cents)),
        )
        .chain(
            personal_payments
                .iter()
                .map(|r| (r.space_id, r.currency, r.amount_cents)),
        )
        .chain(
            planning
                .plan_entries
                .iter()
                .map(|r| (r.space_id.as_str(), r.currency.as_str(), r.amount_cents)),
        )
    {
        let total = totals.entry((space, unit)).or_insert(0_i64);
        *total = total
            .checked_add(cents)
            .filter(|n| *n <= accounts::MAX_CENTS)
            .ok_or("Total fuera de rango.")?;
    }
    let as_of = today.to_string();
    let mut monthly = std::collections::BTreeMap::new();
    for (space, unit, date, income, expense, payment) in incomes
        .iter()
        .map(|r| {
            (
                r.space_id.as_str(),
                r.currency.as_str(),
                &r.paid_on,
                r.activity_cents.unwrap_or_default(),
                0,
                0,
            )
        })
        .chain(expenses.iter().map(|r| {
            (
                r.space_id.as_str(),
                r.currency.as_str(),
                &r.paid_on,
                0,
                r.amount_cents,
                0,
            )
        }))
        .chain(personal_payments.iter().map(|r| {
            (
                r.space_id,
                r.currency,
                &r.paid_on,
                0,
                r.amount_cents,
                r.amount_cents,
            )
        }))
        .chain(
            planning
                .plan_entries
                .iter()
                .filter(|r| r.expense_cents != 0 || r.income_cents != 0)
                .map(|r| {
                    (
                        r.space_id.as_str(),
                        r.currency.as_str(),
                        &r.paid_on,
                        r.income_cents,
                        r.expense_cents,
                        0,
                    )
                }),
        )
    {
        let month = date.get(..7).ok_or("Fecha de movimiento inválida.")?;
        let entry = monthly
            .entry((space, unit, month))
            .or_insert_with(|| Monthly {
                space_id: space.into(),
                currency: unit.into(),
                month: month.into(),
                income_cents: 0,
                expense_cents: 0,
                payment_cents: 0,
            });
        entry.income_cents += income;
        entry.expense_cents += expense;
        entry.payment_cents += payment;
    }
    let mut accounts = accounts::accounts(db, &as_of)?;
    super::planning::balances(&mut accounts, &planning.plan_entries, &as_of)?;
    let spaces = list(
        db,
        "SELECT id,name,currency,archived FROM finance_spaces ORDER BY rowid",
        |r| {
            Ok(accounts::Space {
                id: r.get(0)?,
                name: r.get(1)?,
                currency: r.get(2)?,
                archived: r.get(3)?,
            })
        },
    )?;
    let categories = list(
        db,
        "SELECT id,space_id,name,archived FROM finance_categories ORDER BY name",
        |r| {
            Ok(accounts::Category {
                id: r.get(0)?,
                space_id: r.get(1)?,
                name: r.get(2)?,
                archived: r.get(3)?,
            })
        },
    )?;
    let transfers = list(
        db,
        "SELECT id,space_id,currency,account_id,destination_account_id,
                description,paid_on,amount_cents
         FROM finance_transfers ORDER BY paid_on,rowid",
        |r| {
            Ok(accounts::Transfer {
                id: r.get(0)?,
                space_id: r.get(1)?,
                currency: r.get(2)?,
                account_id: r.get(3)?,
                destination_account_id: r.get(4)?,
                description: r.get(5)?,
                paid_on: r.get(6)?,
                amount_cents: r.get(7)?,
            })
        },
    )?;
    for item in &management.obligations {
        if item["payable"] == true && item["remainingCents"].as_i64().unwrap_or_default() > 0 {
            planning.debts.push(serde_json::json!({"spaceId":item["spaceId"],"currency":item["currency"],"kind":"obligation","id":item["id"],
                "name":format!("{} · {}",item["party"].as_str().unwrap_or_default(),item["description"].as_str().unwrap_or_default()),"amountCents":item["remainingCents"]}));
        }
    }
    let monthly = monthly.into_values().collect();
    Ok(FinanceData {
        currency_data: super::currency::load(db)?,
        planning,
        management,
        as_of,
        available: accounts::available(&accounts)?,
        monthly,
        spaces,
        accounts,
        categories,
        transfers,
        customers,
        services,
        installments,
        domains,
        subscriptions,
        personal_payments,
        incomes,
        expenses,
        initial_import,
        can_import,
    })
}
