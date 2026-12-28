use super::{error, state};
use crate::storage::WorkspaceDb;
use chrono::{Datelike, NaiveDate};
use pulso::finance;
use serde::Deserialize;
use serde_json::{json, Value};

fn rows<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map(Vec::as_slice).unwrap_or_default()
}
fn cents(value: &Value, key: &str) -> i64 {
    value[key].as_i64().unwrap_or(0)
}

fn checklist_summary(list: &Value) -> Value {
    json!({"id":list["id"],"name":list["name"],"projectId":list["projectId"],"target":{"kind":"checklist","id":list["id"]}})
}

pub(super) fn record_target(section: &str, row: &Value) -> Value {
    let kind = match section {
        "plans" => "plan",
        "planEntries" | "forecasts" => {
            return json!({"kind":if row["kind"]=="subscription"{"subscription"}else{"plan"},"id":row["planId"]})
        }
        "incomes" => "income",
        "expenses" => "expense",
        "transfers" => "transfer",
        "obligations" => "obligation",
        "payouts" => "payout",
        "budgets" => return json!({"kind":"project","id":row["projectId"]}),
        "accounts" => "account",
        "customers" => "customer",
        "services" => "service",
        "domains" => "domain",
        "subscriptions" => "subscription",
        "installments" => "installment",
        "personalPayments" => "personalPayment",
        _ => return Value::Null,
    };
    json!({"kind":kind,"id":row["id"]})
}

pub(super) fn financial_receipt_target(action: &Value, after: &Value) -> Value {
    let operation = action["type"].as_str().unwrap_or_default();
    if operation == "createCategoryBudget" {
        return record_target("plans", action);
    }
    if operation == "settle" {
        let id = action
            .get("incomeId")
            .filter(|v| v.is_string())
            .unwrap_or(&action["id"]);
        for section in ["incomes", "expenses"] {
            if let Some(row) = rows(after, section).iter().find(|r| r["id"] == *id) {
                return record_target(section, row);
            }
        }
    }
    if operation == "setBudget" {
        return record_target("budgets", action);
    }
    if operation == "collect" {
        if let Some(income) = rows(after, "installments")
            .iter()
            .find(|r| r["id"] == action["installmentId"])
            .and_then(|r| r["incomeId"].as_str())
        {
            return json!({"kind":"income","id":income});
        }
    }
    if operation == "renew" {
        let id = format!(
            "renewal:{}:{}",
            action["domainId"].as_str().unwrap_or_default(),
            action["dueDate"].as_str().unwrap_or_default()
        );
        if let Some(expense) = rows(after, "expenses").iter().find(|r| r["id"] == id) {
            return record_target("expenses", expense);
        }
    }
    if operation == "paySubscription" {
        if let Some(payment) = rows(after, "personalPayments").iter().find(|r| {
            r["subscriptionId"] == action["subscriptionId"] && r["dueDate"] == action["dueDate"]
        }) {
            return record_target("personalPayments", payment);
        }
    }
    for (section, key) in [
        ("obligations", "obligationId"),
        ("payouts", "payoutId"),
        ("incomes", "incomeId"),
        ("expenses", "expenseId"),
        ("transfers", "transferId"),
        ("accounts", "accountId"),
        ("domains", "domainId"),
        ("subscriptions", "subscriptionId"),
        ("personalPayments", "paymentId"),
        ("services", "serviceId"),
        ("customers", "customerId"),
    ] {
        let id = if operation.starts_with("create") {
            &action["id"]
        } else {
            &action[key]
        };
        if let Some(row) = rows(after, section)
            .iter()
            .find(|row| id.is_string() && row["id"] == *id)
        {
            return record_target(section, row);
        }
    }
    json!({"kind":"finance","id":""})
}

pub(super) fn scope_totals(data: &Value, day: &str, space: &str, unit: &str) -> Value {
    FinanceQuery::default().summarize(data, &day[..7], space, unit)
}
pub(super) fn totals(data: &Value, day: &str) -> Value {
    let mut summary = scope_totals(data, day, "company", "ARS");
    summary["personalPaidCents"] = rows(data, "monthly")
        .iter()
        .find(|r| r["spaceId"] == "personal" && r["currency"] == "ARS" && r["month"] == day[..7])
        .map_or(json!(0), |r| r["paymentCents"].clone());
    summary
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WorkspaceQuery {
    project_id: Option<String>,
    checklist_id: Option<String>,
}
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FinanceQuery {
    to: Option<String>,
    party: Option<String>,
    pending_kind: Option<String>,
    space_id: Option<String>,
    account_id: Option<String>,
    category_id: Option<String>,
    currency: Option<String>,
    section: String,
    month: Option<String>,
    customer_id: Option<String>,
    service_id: Option<String>,
    project_id: Option<String>,
}
impl FinanceQuery {
    fn matches(&self, data: &Value, section: &str, r: &Value, space: &str, unit: &str) -> bool {
        let scoped = match section {
            "spaces" => self.space_id.as_ref().is_none_or(|id| r["id"] == *id),
            "accounts" | "categories" => {
                r["spaceId"] == space
                    && (section == "categories" || self.currency.is_none() || r["currency"] == unit)
            }
            "planEntries" | "obligations" | "budgets" | "rules" | "payouts"
            | "personalPayments" | "incomes" | "expenses" | "transfers" => {
                r["spaceId"] == space && r["currency"] == unit
            }
            "subscriptions" => {
                space == "personal"
                    && self
                        .currency
                        .as_ref()
                        .is_none_or(|currency| r["currency"] == *currency)
            }
            _ => space == "company" && unit == "ARS",
        };
        if !scoped {
            return false;
        }
        if let Some(name) = self.party.as_ref() {
            let customer = rows(data, "customers")
                .iter()
                .any(|c| c["id"] == r["customerId"] && c["name"] == *name);
            if !customer
                && r["provider"] != *name
                && r["party"] != *name
                && !(section == "customers" && r["name"] == *name)
            {
                return false;
            }
        }
        if let Some(kind) = self.pending_kind.as_deref().filter(|s| *s != "all") {
            if !matches!(section, "installments" | "obligations") || cents(r, "remainingCents") == 0
            {
                return false;
            }
            let payable = r["payable"] == true;
            if !match kind {
                "late" => r["dueDate"].as_str() < data["asOf"].as_str(),
                "Pago" => payable,
                "Cobro" => !payable,
                _ => false,
            } {
                return false;
            }
        }
        if let Some(month) = &self.month {
            if section == "obligations"
                && !r["dueDate"].as_str().is_some_and(|s| s.starts_with(month))
            {
                return false;
            }
            if section == "installments" && r["period"] != *month {
                return false;
            }
            if let Some(day) = r["paidOn"].as_str() {
                if !day.starts_with(month) || (section == "incomes" && r["activityCents"].is_null())
                {
                    return false;
                }
            }
        }
        self.account_id.as_ref().is_none_or(|id| {
            r["accountId"] == *id
                || r["destinationAccountId"] == *id
                || (section == "accounts" && r["id"] == *id)
        }) && self
            .category_id
            .as_ref()
            .is_none_or(|id| r["categoryId"] == *id || (section == "categories" && r["id"] == *id))
            && self.customer_id.as_ref().is_none_or(|id| {
                r["customerId"] == *id || (section == "customers" && r["id"] == *id)
            })
            && self
                .service_id
                .as_ref()
                .is_none_or(|id| r["serviceId"] == *id || (section == "services" && r["id"] == *id))
            && self.project_id.as_ref().is_none_or(|id| {
                r["projectId"] == *id
                    || (section == "installments"
                        && rows(data, "services")
                            .iter()
                            .any(|s| s["id"] == r["serviceId"] && s["projectId"] == *id))
            })
    }

    fn summarize(&self, data: &Value, month: &str, space: &str, unit: &str) -> Value {
        let selected = |section: &str| {
            rows(data, section)
                .iter()
                .filter(|r| self.matches(data, section, r, space, unit))
                .collect::<Vec<_>>()
        };
        let planned = selected("planEntries");
        let income = selected("incomes");
        let expenses = selected("expenses");
        let current = |r: &&&Value| r["paidOn"].as_str().is_some_and(|d| d.starts_with(month));
        let filtered = self.party.is_some()
            || self.pending_kind.is_some()
            || self.customer_id.is_some()
            || self.service_id.is_some()
            || self.project_id.is_some()
            || self.account_id.is_some()
            || self.category_id.is_some();
        let effect = |field: &str| {
            planned
                .iter()
                .filter(current)
                .map(|r| cents(r, field))
                .sum::<i64>()
        };
        let (monthly_income, monthly_expense, paid) = if filtered {
            let paid = selected("personalPayments")
                .iter()
                .filter(current)
                .map(|r| cents(r, "amountCents"))
                .sum::<i64>();
            (
                income
                    .iter()
                    .filter(current)
                    .map(|r| cents(r, "activityCents"))
                    .sum::<i64>()
                    + effect("incomeCents"),
                expenses
                    .iter()
                    .filter(current)
                    .map(|r| cents(r, "amountCents"))
                    .sum::<i64>()
                    + paid
                    + effect("expenseCents"),
                paid,
            )
        } else {
            let summary = rows(data, "monthly")
                .iter()
                .find(|r| r["month"] == month && r["spaceId"] == space && r["currency"] == unit);
            let get = |key| summary.map_or(0, |r| cents(r, key));
            (get("incomeCents"), get("expenseCents"), get("paymentCents"))
        };
        let balance = match &self.account_id {
            Some(id) => rows(data, "accounts").iter().find(|a| a["id"] == *id),
            None => rows(data, "available")
                .iter()
                .find(|r| r["spaceId"] == space && r["currency"] == unit),
        }
        .map(|row| &row["balanceCents"]);
        let obligations = selected("obligations");
        let receivable = obligations
            .iter()
            .filter(|r| r["payable"] == false)
            .copied()
            .chain(
                selected("installments")
                    .into_iter()
                    .filter(|i| i["dueDate"].as_str() <= data["asOf"].as_str()),
            )
            .collect::<Vec<_>>();
        let total = |rows: &[&Value]| rows.iter().map(|r| cents(r, "amountCents")).sum::<i64>();
        let budget = self
            .project_id
            .as_ref()
            .and_then(|_| selected("budgets").first().map(|r| cents(r, "amountCents")));
        let spent = total(&expenses)
            + total(&selected("personalPayments"))
            + planned
                .iter()
                .map(|r| cents(r, "expenseCents"))
                .sum::<i64>();
        let received =
            total(&income) + planned.iter().map(|r| cents(r, "incomeCents")).sum::<i64>();
        let mut shares = std::collections::BTreeMap::new();
        for i in &income {
            for a in rows(i, "allocations") {
                let person = a["person"].as_str().unwrap_or_default();
                let entry = shares.entry(person).or_insert([0_i64; 3]);
                entry[usize::from(a["expenseId"].is_null())] += cents(a, "amountCents");
            }
        }
        for p in selected("payouts") {
            shares
                .entry(p["person"].as_str().unwrap_or_default())
                .or_insert([0; 3])[2] += cents(p, "amountCents");
        }
        let debt_today = rows(data, "debts")
            .iter()
            .filter(|r| r["spaceId"] == space && r["currency"] == unit)
            .map(|r| cents(r, "amountCents"))
            .try_fold(0_i64, |sum, n| {
                sum.checked_add(n).filter(|v| *v <= 9_007_199_254_740_991)
            });
        let distribution:Vec<Value>=shares.into_iter().map(|(person,[recovered,profit,paid])|json!({"person":person,"recoveredCents":recovered,"profitCents":profit,"deliveredCents":paid})).collect();
        let mut totals = json!({"spaceId":space,"currency":unit,"month":month,
            "distribution":distribution,"budgetCents":budget,"collectedCents":received,"paidCostsCents":spent,"cashResultCents":received-spent,
            "agreementRemainingCents":budget.filter(|_|self.month.is_none()).map(|v|(v-income.iter().filter(|i|i["reimbursementId"].is_null()).map(|i|cents(i,"amountCents")).sum::<i64>()).max(0)),
            "receivableCents":receivable.iter().map(|r|cents(r,"remainingCents")).sum::<i64>(),
            "overdueCents":receivable.iter().filter(|r|r["dueDate"].as_str()<data["asOf"].as_str()).map(|r|cents(r,"remainingCents")).sum::<i64>(),
            "payableCents":obligations.iter().filter(|r|r["payable"]==true).map(|r|cents(r,"remainingCents")).sum::<i64>(),"asOf":data["asOf"],"availableTodayCents":balance,"spaceDebtTodayCents":debt_today,
            "remainingCents":expenses.iter().filter(|r|r["advancedBy"].is_string()).map(|r|cents(r,"amountCents")-cents(r,"recoveredCents")).sum::<i64>(),
            "monthlyIncomeCents":monthly_income,"monthlyExpenseCents":monthly_expense,
            "personalPaidCents":paid});
        if data["legacyDistribution"] == true && space == "company" && unit == "ARS" {
            totals["firstProfitCents"] = json!(income
                .iter()
                .map(|r| cents(r, "firstShareCents"))
                .sum::<i64>());
            totals["secondProfitCents"] = json!(income
                .iter()
                .map(|r| cents(r, "secondShareCents"))
                .sum::<i64>());
        }
        totals
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AgendaQuery {
    from: Option<String>,
    to: Option<String>,
    include_overdue: Option<bool>,
}

fn planning(
    data: &Value,
    space: &str,
    unit: &str,
    month: &str,
    to: Option<&str>,
) -> Result<Value, String> {
    if space == "company" {
        return Err("Planificación está disponible en Personal y en espacios propios.".into());
    }
    let today = data["asOf"].as_str().unwrap_or_default();
    let horizon = data["forecastThrough"].as_str().unwrap_or_default();
    let end = if let Some(day) = to {
        super::valid_day(day)?;
        if !day.starts_with(month) {
            return Err("Elegí una fecha dentro del mes de consulta.".into());
        }
        day.to_owned()
    } else {
        let date = NaiveDate::parse_from_str(&format!("{month}-01"), "%Y-%m-%d").map_err(error)?;
        (date + chrono::Months::new(1) - chrono::Duration::days(1)).to_string()
    };
    let valid = today <= end.as_str() && end.as_str() <= horizon;
    let scoped = |v: &&Value| v["spaceId"] == space && v["currency"] == unit;
    let mut plans = Vec::new();
    for p in rows(data, "plans").iter().filter(scoped) {
        let mut record = p.clone();
        record["target"] = record_target("plans", p);
        if p["kind"] == "budget" {
            if p["month"] != month {
                continue;
            }
            let by_category = |r: &&Value| {
                scoped(r)
                    && r["categoryId"] == p["categoryId"]
                    && r["paidOn"].as_str().is_some_and(|d| d.starts_with(month))
            };
            let spent = rows(data, "expenses")
                .iter()
                .filter(by_category)
                .map(|r| cents(r, "amountCents"))
                .sum::<i64>()
                + rows(data, "planEntries")
                    .iter()
                    .filter(by_category)
                    .map(|r| cents(r, "expenseCents"))
                    .sum::<i64>();
            record["spentCents"] = json!(spent);
            record["thresholdReached"] = json!(
                i128::from(spent) * 100
                    >= i128::from(cents(p, "amountCents")) * i128::from(cents(p, "threshold"))
            );
        }
        if p["kind"] == "goal" {
            record["reservedCents"] = json!(cents(p, "amountCents") - cents(p, "remainingCents"));
        }
        plans.push(record);
    }
    let balance = rows(data, "available")
        .iter()
        .find(scoped)
        .and_then(|a| a["balanceCents"].as_i64());
    let mut included = vec![];
    let mut excluded = vec![];
    for d in rows(data, "forecasts").iter().filter(|r| {
        r["spaceId"] == space
            && r["external"] != true
            && r["dueDate"].as_str().is_some_and(|s| s <= end.as_str())
    }) {
        let mut item = d.clone();
        item["target"] = record_target("forecasts", d);
        if d["kind"] == "subscription" && d["currency"] != "ARS" {
            if unit == "ARS" {
                excluded.push(item);
            }
        } else if d["currency"] == unit {
            included.push(item);
        }
    }
    for o in rows(data, "obligations").iter().filter(scoped).filter(|o| {
        cents(o, "remainingCents") > 0 && o["dueDate"].as_str().is_some_and(|s| s <= end.as_str())
    }) {
        included.push(json!({"kind":"obligation","name":o["party"],"detail":o["description"],"dueDate":o["dueDate"],"currency":unit,
            "amountCents":o["remainingCents"],"incoming":o["payable"]==false,"target":record_target("obligations",o)}));
    }
    included.sort_by(|a, b| a["dueDate"].as_str().cmp(&b["dueDate"].as_str()));
    let total = |incoming: bool| {
        included
            .iter()
            .filter(|r| r["incoming"] == incoming)
            .map(|r| i128::from(cents(r, "amountCents")))
            .sum::<i128>()
    };
    let forecast = if valid {
        const MAX: i128 = 9_007_199_254_740_991;
        let (income, expense) = (total(true), total(false));
        let delta = income - expense;
        if income > MAX
            || expense > MAX
            || balance.is_some_and(|b| (i128::from(b) + delta).abs() > MAX)
        {
            return Err(
                "La proyección supera el rango admitido. Elegí un período más corto.".into(),
            );
        }
        let delta = delta as i64;
        json!({"incomeCents":income,"expenseCents":expense,"changeCents":delta,"projectedCents":balance.map(|b|b+delta),"included":included,"awaitingArsDebit":excluded})
    } else {
        Value::Null
    };
    Ok(
        json!({"section":"planning","today":today,"spaceId":space,"currency":unit,"month":month,"through":end,"forecastThrough":horizon,
              "availableTodayCents":balance,"records":plans,"projection":forecast}),
    )
}

pub(super) fn read(
    db: &mut WorkspaceDb,
    name: &str,
    args: &Value,
    today: &str,
) -> Result<Value, String> {
    match name {
        "get_workspace" => {
            let q: WorkspaceQuery = serde_json::from_value(args.clone())
                .map_err(|_| "Los filtros del espacio no son válidos.")?;
            let (_, _, ws) = state(db.connection())?;
            if let Some(id) = q.checklist_id {
                let list=rows(&ws,"checklists").iter().find(|l|l["id"]==id).ok_or("Aclarar: no se encontró esa checklist; consultá los identificadores del espacio.")?;
                let mut list = list.clone();
                let link_blocks = |blocks: &mut Value| {
                    if let Some(blocks) = blocks.as_array_mut() {
                        for block in blocks {
                            block["target"] =
                                json!({"kind":"checklist","id":id,"blockId":block["id"]});
                        }
                    }
                };
                link_blocks(&mut list["loose"]);
                if let Some(sections) = list["sections"].as_array_mut() {
                    for section in sections {
                        link_blocks(&mut section["blocks"]);
                    }
                }
                return Ok(
                    json!({"today":today,"checklist":list,"name":list["name"],"target":{"kind":"checklist","id":id}}),
                );
            }
            if let Some(id) = q.project_id {
                let project=rows(&ws,"projects").iter().find(|p|p["id"]==id).ok_or("Aclarar: no se encontró ese proyecto; consultá los identificadores del espacio.")?;
                return Ok(
                    json!({"today":today,"project":project,"checklists":rows(&ws,"checklists").iter().filter(|l|l["projectId"]==id).map(checklist_summary).collect::<Vec<_>>(),
                    "target":{"kind":"project","id":id}}),
                );
            }
            let projects: Vec<_> = rows(&ws, "projects").iter().map(|p| {
                json!({"id":p["id"],"name":p["name"],"status":p["status"],"archived":p["archived"].as_bool().unwrap_or(false),"groupId":p["groupId"],"target":{"kind":"project","id":p["id"]}})
            }).collect();
            let checklists: Vec<_> = rows(&ws, "checklists")
                .iter()
                .map(checklist_summary)
                .collect();
            Ok(json!({"today":today,"workspace":{
                "projects":projects,"checklists":checklists,"groups":ws["groups"],
                "lastChecklist":ws["lastChecklist"],"lastProject":ws["lastProject"]
            }}))
        }
        "get_finances" => {
            if args["section"] == "reports" {
                let mut query = args.clone();
                query.as_object_mut().unwrap().remove("section");
                let data =
                    serde_json::to_value(finance::read(db.connection(), today)?).map_err(error)?;
                return finance::analyze(&data, query, false);
            }
            let q: FinanceQuery = serde_json::from_value(args.clone())
                .map_err(|_| "Los filtros de cuentas no son válidos.")?;
            if ![
                "planning",
                "planEntries",
                "summary",
                "spaces",
                "accounts",
                "categories",
                "transfers",
                "budgets",
                "obligations",
                "rules",
                "payouts",
                "customers",
                "services",
                "installments",
                "domains",
                "subscriptions",
                "personalPayments",
                "incomes",
                "expenses",
            ]
            .contains(&q.section.as_str())
            {
                return Err("Elegí una sección válida de cuentas.".into());
            }
            let month = q
                .month
                .as_deref()
                .or_else(|| q.to.as_deref().and_then(|day| day.get(..7)))
                .unwrap_or(&today[..7]);
            let date = format!("{month}-01");
            super::valid_day(&date)?;
            let data =
                serde_json::to_value(finance::read(db.connection(), today)?).map_err(error)?;
            let account = q
                .account_id
                .as_ref()
                .map(|id| {
                    rows(&data, "accounts")
                        .iter()
                        .find(|a| a["id"] == *id)
                        .ok_or("No se encontró la cuenta.")
                })
                .transpose()?;
            let category = q
                .category_id
                .as_ref()
                .map(|id| {
                    rows(&data, "categories")
                        .iter()
                        .find(|a| a["id"] == *id)
                        .ok_or("No se encontró la categoría.")
                })
                .transpose()?;
            let space = q
                .space_id
                .as_deref()
                .or_else(|| account.or(category).and_then(|r| r["spaceId"].as_str()))
                .unwrap_or(
                    if matches!(
                        q.section.as_str(),
                        "subscriptions" | "personalPayments" | "planning" | "planEntries"
                    ) {
                        "personal"
                    } else {
                        "company"
                    },
                );
            let origin = rows(&data, "spaces")
                .iter()
                .find(|r| r["id"] == space)
                .ok_or("No se encontró el espacio.")?;
            let unit = q
                .currency
                .as_deref()
                .or_else(|| account.unwrap_or(origin)["currency"].as_str())
                .unwrap_or("ARS");
            if !matches!(unit, "ARS" | "USD")
                || account.is_some_and(|a| a["spaceId"] != space || a["currency"] != unit)
                || category.is_some_and(|c| c["spaceId"] != space)
            {
                return Err(
                    "Los filtros de espacio, cuenta, categoría y moneda no coinciden.".into(),
                );
            }
            if q.section == "planning" {
                if account.is_some()
                    || category.is_some()
                    || q.party.is_some()
                    || q.project_id.is_some()
                    || q.pending_kind.is_some()
                    || q.customer_id.is_some()
                    || q.service_id.is_some()
                {
                    return Err("La proyección utiliza el espacio y la moneda completos. Quitá los filtros de movimiento.".into());
                }
                return planning(&data, space, unit, month, q.to.as_deref());
            }
            if q.to.is_some() {
                return Err("La fecha final se usa en Planificación.".into());
            }
            let mut result: Vec<_> = rows(&data, &q.section)
                .iter()
                .filter(|r| q.matches(&data, &q.section, r, space, unit))
                .map(|record| {
                    let mut record = record.clone();
                    record["target"] = record_target(&q.section, &record);
                    record
                })
                .collect();
            if matches!(q.section.as_str(), "incomes" | "expenses") {
                let field = if q.section == "incomes" {
                    "incomeCents"
                } else {
                    "expenseCents"
                };
                for r in rows(&data, "planEntries").iter().filter(|r| {
                    cents(r, field) != 0 && q.matches(&data, "planEntries", r, space, unit)
                }) {
                    let mut item = r.clone();
                    item["target"] = record_target("planEntries", r);
                    item["amountCents"] = r[field].clone();
                    item["activityCents"] = r[field].clone();
                    result.push(item);
                }
            }
            if q.section == "expenses" && space == "personal" {
                for p in rows(&data, "personalPayments")
                    .iter()
                    .filter(|p| q.matches(&data, "personalPayments", p, space, unit))
                {
                    let mut record = p.clone();
                    record["target"] = record_target("personalPayments", p);
                    record["description"] = rows(&data, "subscriptions")
                        .iter()
                        .find(|s| s["id"] == p["subscriptionId"])
                        .map_or(json!("Débito"), |s| s["name"].clone());
                    result.push(record)
                }
                result.sort_by(|a, b| a["paidOn"].as_str().cmp(&b["paidOn"].as_str()));
            }
            // Contacts and domains may be used independently from the ledger.
            if !pulso::profile::options(db.connection())?.finance {
                return Ok(json!({"today":today,"section":q.section,"records":result}));
            }
            Ok(
                json!({"today":today,"totals":q.summarize(&data,month,space,unit),"section":q.section,"records":result,"target":{"kind":"finance","id":""}}),
            )
        }
        "get_agenda" => {
            let q: AgendaQuery = serde_json::from_value(args.clone())
                .map_err(|_| "El período de agenda no es válido.")?;
            let from = q.from.unwrap_or_else(|| today.into());
            let to = q.to.unwrap_or_else(|| {
                (NaiveDate::parse_from_str(today, "%Y-%m-%d").unwrap() + chrono::Duration::days(30))
                    .to_string()
            });
            super::valid_day(&from)?;
            super::valid_day(&to)?;
            if to < from {
                return Err("El fin del período es anterior al inicio.".into());
            }
            let data =
                serde_json::to_value(finance::read(db.connection(), today)?).map_err(error)?;
            let (_, _, ws) = state(db.connection())?;
            let mut events = agenda(&ws, &data, &from, &to)?;
            events.retain(|e| {
                e["date"].as_str().is_some_and(|d| {
                    d <= to.as_str() && (q.include_overdue.unwrap_or(false) || d >= from.as_str())
                })
            });
            events.sort_by_key(|e| {
                (
                    e["date"].as_str().unwrap_or_default().to_owned(),
                    e["time"].as_str().unwrap_or("24:00").to_owned(),
                    e["name"].as_str().unwrap_or_default().to_owned(),
                )
            });
            Ok(json!({"today":today,"from":from,"to":to,"events":events}))
        }
        _ => Err("La consulta solicitada no existe.".into()),
    }
}

#[test]
fn task_reminder_follows_the_block_and_can_be_edited_without_touching_the_task() {
    let mut ws = json!({"version":2,"theme":"orbital","projects":[],"lastProject":"","lastChecklist":"a",
    "groups":[], "ungroupedCollapsed":false, "checklists":[
      {"id":"a","name":"Lectura","color":"ice","loose":[{"id":"t","text":"Leer","kind":"task","done":false,"reminder":{"id":"r","title":"Leer","note":"","date":"2026-12-27"}}],"sections":[]},
      {"id":"b","name":"Lectura","color":"ice","loose":[],"sections":[{"id":"s","title":"Libros","blocks":[]}]}
    ]});
    let edit = |ws: &Value, name: &str, args: Value| {
        super::workspace::change(name, &args, ws, "generated", "2026-12-26")
            .unwrap()
            .document
    };
    ws = edit(
        &ws,
        "move_block",
        json!({"checklistId":"a","id":"t","destinationChecklistId":"b","sectionId":"s"}),
    );
    ws = edit(
        &ws,
        "update_reminder",
        json!({"id":"r","date":"2026-12-30"}),
    );
    let events = agenda(&ws, &json!({}), "2026-12-26", "2026-12-31").unwrap();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0]["checklistId"], "b");
    assert_eq!(events[0]["date"], "2026-12-30");
    ws = edit(
        &ws,
        "set_task_done",
        json!({"checklistId":"b","id":"t","done":true}),
    );
    assert!(agenda(&ws, &json!({}), "2026-12-26", "2026-12-31")
        .unwrap()
        .is_empty());
    ws = edit(
        &ws,
        "set_task_done",
        json!({"checklistId":"b","id":"t","done":false}),
    );
    assert_eq!(
        agenda(&ws, &json!({}), "2026-12-26", "2026-12-31").unwrap(),
        events
    );
    ws = edit(&ws, "delete_reminder", json!({"id":"r"}));
    assert!(agenda(&ws, &json!({}), "2026-12-26", "2026-12-31")
        .unwrap()
        .is_empty());
    assert_eq!(
        ws["checklists"][1]["sections"][0]["blocks"][0]["text"],
        "Leer"
    );
}

// Keep one local calendar date per occurrence, independent of time zones.
// Use the original day for each month, even after a shorter month.
fn append_reminder(
    events: &mut Vec<Value>,
    r: &Value,
    list: Option<(&Value, &Value)>,
    from: &str,
    to: &str,
) -> Result<(), String> {
    let base = r["id"].as_str().ok_or("Aviso sin identificador.")?;
    let recurring = r["repeat"].is_string();
    let mut add = |day: &str| -> Result<(), String> {
        if recurring && events.len() >= 4096 {
            return Err("Hay demasiados avisos. Consultá un período más corto.".into());
        }
        let id = if recurring {
            format!("occurrence:{day}:{base}")
        } else {
            format!("reminder:{base}")
        };
        let mut item = json!({"id":id, "kind":"Aviso","reminderId":base,"name":r["title"],"note":r["note"],"date":day,"target":{"kind":"event","id":id}});
        if let Some((checklist, block)) = list {
            item["checklistId"] = checklist.clone();
            item["blockId"] = block.clone();
        }
        if recurring {
            item["startsOn"] = r["date"].clone();
        }
        for key in ["time", "duration", "repeat", "until"] {
            if let Some(v) = r.get(key) {
                item[key] = v.clone();
            }
        }
        events.push(item);
        Ok(())
    };
    let start = r["date"].as_str().ok_or("Aviso sin fecha.")?;
    if !recurring {
        return add(start);
    }
    let end = r["until"].as_str().unwrap_or(to).min(to);
    if start > end || from > end {
        return Ok(());
    }
    let day =
        |s: &str| NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|_| "Fecha de agenda inválida.");
    let (anchor, first, last) = (day(start)?, day(from.max(start))?, day(end)?);
    let skipped: std::collections::HashSet<_> = rows(r, "skipped")
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let mut emit = |d: NaiveDate| {
        let key = d.to_string();
        if d >= first && !skipped.contains(key.as_str()) {
            add(&key)
        } else {
            Ok(())
        }
    };
    match r["repeat"].as_str() {
        Some("weekly" | "daily") => {
            let step = if r["repeat"] == "weekly" { 7i64 } else { 1 };
            let mut n = ((first - anchor).num_days() + step - 1) / step * step;
            while n <= (last - anchor).num_days() {
                emit(anchor + chrono::Duration::days(n))?;
                n += step;
            }
        }
        Some("monthly" | "yearly") => {
            let step = if r["repeat"] == "yearly" { 12 } else { 1 };
            let index = |d: NaiveDate| d.year() * 12 + d.month() as i32;
            let mut n = (index(first) - index(anchor)) / step * step;
            while n <= index(last) - index(anchor) {
                let current = anchor
                    .checked_add_months(chrono::Months::new(n as u32))
                    .ok_or("Mes inválido.")?;
                if current <= last {
                    emit(current)?;
                }
                n += step;
            }
        }
        _ => return Err("Repetición inválida.".into()),
    }
    Ok(())
}

#[test]
fn agenda_tools_keep_schedules_and_make_series_changes_explicit() {
    let doc = json!({"version":2,"theme":"orbital","projects":[],"lastProject":"","lastChecklist":"","groups":[],"ungroupedCollapsed":false,"checklists":[]});
    let apply = |name: &str, args: Value, source: &Value| {
        let change = super::workspace::change(name, &args, source, "new", "2028-01-01").unwrap();
        pulso::workspace::validate_current(&change.document.to_string()).unwrap();
        change
    };
    let created = apply(
        "create_reminder",
        json!({"title":"Turno","date":"2028-01-31","time":"09:15","duration":45,"repeat":"monthly","until":"2028-02-29"}),
        &doc,
    );
    let edited = apply(
        "update_reminder",
        json!({"id":"new","title":"Control"}),
        &created.document,
    );
    assert!(edited.confirm);
    assert!(edited.preview.to_string().contains("Toda la serie"));
    let events = agenda(&edited.document, &json!({}), "2028-02-01", "2028-04-30").unwrap();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0]["name"], "Control");
    assert_eq!(events[0]["date"], "2028-02-29");
    assert_eq!(events[0]["time"], "09:15");
    let cleared = apply(
        "update_reminder",
        json!({"id":"new","time":null,"repeat":null}),
        &edited.document,
    );
    assert_eq!(
        cleared.document["reminders"],
        json!([{"id":"new","title":"Control","date":"2028-01-31","note":""}])
    );
    let deleted = apply("delete_reminder", json!({"id":"new"}), &edited.document);
    assert!(deleted.confirm);
    assert_eq!(deleted.document["reminders"], json!([]));
}

#[test]
fn recurring_schedule_projects_only_requested_days_and_preserves_series_identity() {
    let mut r = json!({"id":"series","title":"Reunión","date":"2028-01-31","time":"23:45","duration":45,"repeat":"monthly","until":"2028-05-30","skipped":["2028-04-30"]});
    let mut events = vec![];
    append_reminder(&mut events, &r, None, "2028-02-01", "2028-08-31").unwrap();
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["date"], "2028-02-29");
    assert_eq!(events[1]["date"], "2028-03-31");
    assert_eq!(events[0]["duration"], 45);
    assert_eq!(events[0]["target"]["id"], "occurrence:2028-02-29:series");
    assert_eq!(events[0]["reminderId"], events[1]["reminderId"]);
    for (freq, start, from, to, expected) in [
        (
            "yearly",
            "2024-02-29",
            "2027-01-01",
            "2028-03-01",
            vec!["2027-02-28", "2028-02-29"],
        ),
        (
            "weekly",
            "2026-12-25",
            "2026-12-31",
            "2027-01-08",
            vec!["2027-01-01", "2027-01-08"],
        ),
        (
            "daily",
            "2000-01-01",
            "2026-12-31",
            "2027-01-01",
            vec!["2026-12-31", "2027-01-01"],
        ),
    ] {
        events.clear();
        r["date"] = json!(start);
        r["repeat"] = json!(freq);
        r["until"] = json!(to);
        append_reminder(&mut events, &r, None, from, to).unwrap();
        assert_eq!(
            events
                .iter()
                .map(|e| e["date"].as_str().unwrap())
                .collect::<Vec<_>>(),
            expected
        );
    }
}

fn agenda(ws: &Value, data: &Value, from: &str, to: &str) -> Result<Vec<Value>, String> {
    let mut events = Vec::new();
    for p in rows(ws, "projects")
        .iter()
        .filter(|p| p["dueOn"].is_string() && !p["deliveredOn"].is_string())
    {
        events.push(json!({"id":format!("delivery:{}",p["id"].as_str().unwrap_or_default()),"kind":"Entrega","name":p["name"],"date":p["dueOn"],"target":{"kind":"project","id":p["id"]}}));
    }
    for r in rows(ws, "reminders") {
        append_reminder(&mut events, r, None, from, to)?;
    }
    for list in rows(ws, "checklists") {
        let sections = rows(list, "sections")
            .iter()
            .flat_map(|s| rows(s, "blocks"));
        for block in rows(list, "loose").iter().chain(sections) {
            let r = &block["reminder"];
            if block["kind"] != "task" || block["done"] != false || !r["id"].is_string() {
                continue;
            }
            append_reminder(&mut events, r, Some((&list["id"], &block["id"])), from, to)?;
        }
    }
    for d in rows(data, "domains")
        .iter()
        .filter(|d| d["dueDate"].is_string() && d["clientPays"] == false)
    {
        events.push(json!({"id":format!("domain:{}",d["id"].as_str().unwrap_or_default()),"kind":"Dominio","name":d["name"],"date":d["dueDate"],"domainId":d["id"],"target":record_target("domains",d)}));
    }
    for d in rows(data, "forecasts").iter().filter(|r| {
        r["external"] != true
            && r["kind"] != "subscription"
            && !rows(data, "spaces")
                .iter()
                .any(|s| s["id"] == r["spaceId"] && s["archived"] == true)
    }) {
        let key = json!([d["planId"], d["sourceId"], d["dueDate"], d["party"]]);
        events.push(json!({"id":format!("plan:{key}"),"kind":if d["incoming"]==true{"Cobro"}else{"Pago"},"name":d["name"],"description":d["detail"],
            "date":d["dueDate"],"spaceId":d["spaceId"],"currency":d["currency"],"amountCents":d["amountCents"],"target":record_target("forecasts",d)}));
    }
    for o in rows(data, "obligations").iter().filter(|o| {
        cents(o, "remainingCents") > 0
            && !rows(data, "spaces")
                .iter()
                .any(|s| s["id"] == o["spaceId"] && s["archived"] == true)
    }) {
        events.push(json!({"id":format!("obligation:{}",o["id"].as_str().unwrap_or_default()),"kind":if o["payable"]==true{"Pago"}else{"Cobro"},"name":o["party"],"description":o["description"],"date":o["dueDate"],"projectId":o["projectId"],"spaceId":o["spaceId"],"currency":o["currency"],"amountCents":o["remainingCents"],"target":record_target("obligations",o)}));
    }
    for i in rows(data, "installments")
        .iter()
        .filter(|i| i["incomeId"].is_null())
    {
        let Some(s) = rows(data, "services").iter().find(|s| {
            s["id"] == i["serviceId"]
                && (s["paused"] == false
                    || i["dueDate"].as_str() <= data["asOf"].as_str()
                    || !rows(i, "applications").is_empty())
                && s["mode"] != "none"
        }) else {
            continue;
        };
        let customer = rows(data, "customers")
            .iter()
            .find(|c| c["id"] == s["customerId"]);
        events.push(json!({"id":format!("charge:{}",i["id"].as_str().unwrap_or_default()),"kind":"Cobro","name":customer.map(|c|&c["name"]),
            "date":i["dueDate"],"period":i["period"],"installmentId":i["id"],"serviceId":s["id"],"customerId":s["customerId"],"projectId":s["projectId"],"amountCents":i["remainingCents"],"currency":"ARS","target":record_target("installments",i)}));
    }
    for s in rows(data, "subscriptions")
        .iter()
        .filter(|s| s["active"] == true)
    {
        events.push(json!({"id":format!("subscription:{}",s["id"].as_str().unwrap_or_default()),"kind":"Suscripción","name":s["name"],"date":s["dueDate"],
            "subscriptionId":s["id"],"priceCents":s["priceCents"],"currency":s["currency"],"target":record_target("subscriptions",s)}));
    }
    for event in &mut events {
        if event.get("target").is_none() {
            event["target"] = json!({"kind":"event","id":event["id"]});
        }
    }
    Ok(events)
}
