//! A dated activity selection, shared by the desktop, demo and assistant.
//! No transfer, principal repayment or reserve is a sale or a purchase.
use super::{
    accounts::MAX_CENTS,
    currency::convert,
    dates::{parse, period_start, shift_month},
    LedgerResult,
};
use chrono::{Datelike, Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Query {
    space_id: String,
    currency: String,
    month: Option<String>,
    range: Option<String>,
    from: Option<String>,
    to: Option<String>,
    account_id: Option<String>,
    category_id: Option<String>,
    project_id: Option<String>,
    customer_id: Option<String>,
    provider: Option<String>,
    recurrence: Option<String>,
    activity: Option<String>,
    consolidate: Option<bool>,
}
struct Window {
    start: NaiveDate,
    end: NaiveDate,
    previous: NaiveDate,
}
impl Query {
    fn window(&self, today: &str) -> LedgerResult<Window> {
        let anchor = parse(&format!(
            "{}-01",
            self.month.as_deref().unwrap_or(&today[..7])
        ))?;
        let range = self.range.as_deref().unwrap_or(if self.from.is_some() {
            "custom"
        } else {
            "month"
        });
        let (start, end, previous) = if range == "custom" {
            let start = parse(self.from.as_deref().unwrap_or_default())?;
            let end = parse(self.to.as_deref().unwrap_or_default())?;
            if start > end {
                return Err("Revisá el orden de las fechas.".into());
            }
            let previous = start
                .checked_sub_signed(end - start + Duration::days(1))
                .ok_or("Revisá el período anterior.")?;
            (start, end, previous)
        } else {
            let months = match range {
                "month" => 1,
                "quarter" => 3,
                "year" => 12,
                _ => return Err("Revisá el período.".into()),
            };
            let start = shift_month(anchor, -((anchor.month0() as i32) % months))?;
            (
                start,
                shift_month(start, months)? - Duration::days(1),
                shift_month(start, -months)?,
            )
        };
        if previous.year() < 1 || end.year() > 9998 {
            return Err("El período excede el calendario.".into());
        }
        Ok(Window {
            start,
            end,
            previous,
        })
    }
}
fn list<'a>(s: &'a Value, section: &str) -> &'a [Value] {
    s[section].as_array().map(Vec::as_slice).unwrap_or_default()
}
fn string<'a>(s: &'a Value, key: &str) -> &'a str {
    s[key].as_str().unwrap_or_default()
}
fn cents(s: &Value, key: &str) -> i64 {
    s[key].as_i64().unwrap_or_default()
}
fn checked(n: i64) -> LedgerResult<i64> {
    if !(-MAX_CENTS..=MAX_CENTS).contains(&n) {
        return Err("La selección supera el rango de importes. Acotá el período.".into());
    }
    Ok(n)
}
fn same(filter: &Option<String>, value: &str) -> bool {
    filter.as_deref().is_none_or(|s| s == value)
}
#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct Totals {
    count: usize,
    income_cents: i64,
    expense_cents: i64,
    net_cents: i64,
}
impl Totals {
    fn add(&mut self, i: i64, e: i64) -> LedgerResult<()> {
        self.count += 1;
        self.income_cents = checked(self.income_cents + i)?;
        self.expense_cents = checked(self.expense_cents + e)?;
        self.net_cents = checked(self.income_cents - self.expense_cents)?;
        Ok(())
    }
}
type Groups = BTreeMap<String, Totals>;
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Summary {
    #[serde(flatten)]
    totals: Totals,
    categories: Groups,
    customers: Groups,
    projects: Groups,
    recurring: Groups,
    series: Groups,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Fact<'a> {
    key: String,
    paid_on: &'a str,
    currency: &'a str,
    original_income_cents: i64,
    original_expense_cents: i64,
    income_cents: i64,
    expense_cents: i64,
    rate_micros: Option<i64>,
    quoted_on: Option<&'a str>,
    project_id: &'a str,
    customer_id: &'a str,
    category_id: &'a str,
    recurring: bool,
}
fn bucket(d: NaiveDate, days: i64) -> String {
    d.format(if days < 32 {
        "%Y-%m-%d"
    } else if days < 1096 {
        "%Y-%m"
    } else {
        "%Y"
    })
    .to_string()
}
fn overview(s: &Value, q: Query, details: bool) -> LedgerResult<Value> {
    let today = string(s, "asOf");
    let w = q.window(today)?;
    let mix = q.consolidate.unwrap_or(false);
    let active = |unit: &str| unit == q.currency || mix;
    if !matches!(q.currency.as_str(), "ARS" | "USD")
        || !list(s, "spaces").iter().any(|r| r["id"] == q.space_id)
    {
        return Err("Revisá el espacio y la moneda del informe.".into());
    }
    let days = (w.end - w.start).num_days();
    let mut current = Summary::default();
    let mut previous = Totals::default();
    let mut cursor = w.start;
    while cursor <= w.end {
        current
            .series
            .insert(bucket(cursor, days), Totals::default());
        cursor = if days < 32 {
            cursor + Duration::days(1)
        } else if days < 1096 {
            shift_month(period_start(cursor), 1)?
        } else {
            shift_month(period_start(cursor), 13 - cursor.month() as i32)?
        };
    }
    let mut originals = Groups::new();
    let mut previous_originals = Groups::new();
    let mut unknown = Groups::new();
    let mut facts = Vec::new();
    let mut missing = BTreeMap::new();
    let mut rates = BTreeMap::new();
    // Newest quote first within each day. Corrections leave past exchanges intact.
    for r in list(s, "rates")
        .iter()
        .filter(|r| r["spaceId"] == q.space_id)
    {
        rates
            .entry(string(r, "quotedOn"))
            .or_insert(cents(r, "rateMicros"));
    }
    let service_projects: HashMap<_, _> = list(s, "services")
        .iter()
        .map(|r| (string(r, "id"), string(r, "projectId")))
        .collect();
    let mut owners: HashMap<&str, HashSet<&str>> = HashMap::new();
    for service in list(s, "services") {
        if let (Some(project), Some(customer)) = (
            service["projectId"].as_str(),
            service["customerId"].as_str(),
        ) {
            owners.entry(project).or_default().insert(customer);
        }
    }
    let scope = |row: &&Value| row["spaceId"] == q.space_id && active(string(row, "currency"));
    let names: HashMap<_, _> = list(s, "subscriptions")
        .iter()
        .chain(list(s, "plans"))
        .map(|p| (string(p, "id"), string(p, "name")))
        .collect();
    let repeat: HashSet<_> = list(s, "plans")
        .iter()
        .filter(|p| p["frequency"] != "once")
        .map(|p| string(p, "id"))
        .collect();
    let monthly: HashSet<_> = list(s, "services")
        .iter()
        .filter(|p| p["mode"] == "monthly")
        .map(|p| string(p, "id"))
        .collect();
    for (section, kind) in [
        ("incomes", "income"),
        ("expenses", "expense"),
        ("personalPayments", "payment"),
        ("planEntries", "plan"),
    ] {
        for r in list(s, section).iter().filter(scope) {
            let category = r["categoryId"].as_str().unwrap_or("none");
            let project = r["projectId"]
                .as_str()
                .or_else(|| service_projects.get(string(r, "serviceId")).copied())
                .unwrap_or_default();
            let mut customer = string(r, "customerId");
            // Only attribute a direct cost when its project has a single client.
            if kind == "expense" && q.space_id == "company" && !project.is_empty() {
                if let Some(set) = owners.get(project).filter(|v| v.len() == 1) {
                    customer = set.iter().next().copied().unwrap();
                }
            }
            if !same(&q.category_id, category)
                || !same(&q.project_id, project)
                || !same(&q.account_id, string(r, "accountId"))
                || !same(&q.customer_id, customer)
                || !same(&q.provider, string(r, "provider"))
            {
                continue;
            }
            let amount = cents(r, "amountCents");
            let (i, e) = match kind {
                "income" => (cents(r, "activityCents"), 0),
                "plan" => (cents(r, "incomeCents"), cents(r, "expenseCents")),
                _ => (0, amount),
            };
            let recurring = kind == "payment"
                || kind == "plan" && r["op"] == "confirm" && repeat.contains(string(r, "planId"))
                || kind == "income" && monthly.contains(string(r, "serviceId"));
            let name = match kind {
                "payment" => names
                    .get(string(r, "subscriptionId"))
                    .copied()
                    .unwrap_or("Suscripción"),
                "plan" => names
                    .get(string(r, "planId"))
                    .copied()
                    .unwrap_or("Recurrencia"),
                _ => string(r, "description"),
            };
            if q.recurrence.is_some() && (!recurring || !same(&q.recurrence, name)) {
                continue;
            }
            let take = match q.activity.as_deref().unwrap_or("all") {
                "all" => true,
                "expense" => e != 0,
                "income" => kind == "income" || i != 0,
                "recurring" => recurring,
                _ => return Err("Tipo de actividad inválido.".into()),
            };
            if !take {
                continue;
            }
            let unit = string(r, "currency");
            if kind == "income" && r["datePrecision"] == "accumulated" && amount > i {
                unknown.entry(unit.into()).or_default().add(amount - i, 0)?;
            }
            if i == 0 && e == 0 {
                continue;
            }
            let on = string(r, "paidOn");
            let date = parse(on)?;
            if date < w.previous || date > w.end {
                continue;
            }
            let in_period = date >= w.start;
            let native = if in_period {
                &mut originals
            } else {
                &mut previous_originals
            };
            native.entry(unit.into()).or_default().add(i, e)?;
            let (income, expense, quoted_on, rate) = if unit != q.currency {
                let Some((&day, &rate)) = rates.range::<&str, _>(..=on).next_back() else {
                    *missing.entry(on).or_insert(0usize) += 1;
                    continue;
                };
                (
                    convert(i, unit, rate)?,
                    convert(e, unit, rate)?,
                    Some(day),
                    Some(rate),
                )
            } else {
                (i, e, None, None)
            };
            if !in_period {
                previous.add(income, expense)?;
                continue;
            }
            current.totals.add(income, expense)?;
            current
                .series
                .entry(bucket(date, days))
                .or_default()
                .add(income, expense)?;
            current
                .categories
                .entry(category.into())
                .or_default()
                .add(income, expense)?;
            if !customer.is_empty() {
                current
                    .customers
                    .entry(customer.into())
                    .or_default()
                    .add(income, expense)?;
            }
            if !project.is_empty() {
                current
                    .projects
                    .entry(project.into())
                    .or_default()
                    .add(income, expense)?;
            }
            if recurring {
                current
                    .recurring
                    .entry(name.into())
                    .or_default()
                    .add(income, expense)?;
            }
            if details {
                facts.push(Fact {
                    key: format!("{kind}:{}", string(r, "id")),
                    paid_on: on,
                    currency: unit,
                    original_income_cents: i,
                    original_expense_cents: e,
                    income_cents: income,
                    expense_cents: expense,
                    rate_micros: rate,
                    quoted_on,
                    project_id: project,
                    customer_id: customer,
                    category_id: category,
                    recurring,
                });
            }
        }
    }
    facts.sort_by(|a, b| b.paid_on.cmp(a.paid_on));
    let mut result = json!({"asOf":today,"spaceId":q.space_id,"currency":q.currency,"from":w.start.to_string(),"to":w.end.to_string(),
   "previousFrom":w.previous.to_string(),"previousTo":(w.start-Duration::days(1)).to_string(),
   "consolidated":mix,"missingRates":missing,"originals":originals,"previousOriginals":previous_originals,"undated":unknown});
    if missing.is_empty() {
        result["current"] = serde_json::to_value(current)?;
        result["previous"] = serde_json::to_value(previous)?;
        if details {
            result["rows"] = serde_json::to_value(facts)?;
        }
    }
    Ok(result)
}
pub fn analyze(data: &Value, query: Value, details: bool) -> Result<Value, String> {
    let q: Query =
        serde_json::from_value(query).map_err(|_| "Revisá los filtros del informe.".to_owned())?;
    overview(data, q, details).map_err(|e| e.to_string())
}
