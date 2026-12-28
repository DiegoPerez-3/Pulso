use super::{
    accounts,
    actions::{self, Action},
    report, services, LedgerResult,
};
use chrono::NaiveDate;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Batch {
    id: String,
    space_id: String,
    currency: String,
    account_id: String,
    rows: Vec<Row>,
}
#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Row {
    line: u32,
    kind: String,
    paid_on: String,
    amount_cents: i64,
    description: String,
    category: Option<String>,
    payment_method: Option<String>,
    provider: Option<String>,
    payer: Option<String>,
    customer: Option<String>,
    project_id: Option<String>,
    expected_ids: Vec<String>,
    allow_duplicate: bool,
}

fn named(db: &Connection, category: bool, scope: &str) -> LedgerResult<HashMap<String, String>> {
    let sql = if category {
        "SELECT id,name FROM finance_categories WHERE space_id=?1 AND archived=0"
    } else {
        "SELECT id,name FROM finance_customers WHERE ?1='company'"
    };
    let mut q = db.prepare(sql)?;
    let mut names = HashMap::new();
    let mut rows = q.query([scope])?;
    while let Some(r) = rows.next()? {
        let name = r.get::<_, String>(1)?.trim().to_lowercase();
        if names.insert(name.clone(), r.get(0)?).is_some() {
            names.insert(name, String::new());
        }
    }
    Ok(names)
}
impl Batch {
    pub(super) fn apply(&self, db: &Connection, today: NaiveDate) -> LedgerResult<()> {
        services::valid_id(&self.id)?;
        accounts::check_account(db, &self.space_id, &self.account_id, &self.currency)?;
        if self.rows.is_empty() || self.rows.len() > 2000 {
            return Err("Seleccioná entre 1 y 2.000 movimientos.".into());
        }
        let snapshot = serde_json::to_value(report::snapshot(db, today)?)?;
        let mut matches: HashMap<(bool, String, i64), Vec<String>> = HashMap::new();
        for (table, kind) in [
            ("expenses", "expense"),
            ("incomes", "income"),
            ("personalPayments", "payment"),
            ("planEntries", "plan"),
            ("payouts", "payout"),
            ("transfers", "transfer"),
            ("exchanges", "exchange"),
        ] {
            for item in snapshot[table].as_array().unwrap() {
                let received = kind == "exchange" && item["destinationCurrency"] == self.currency;
                if item["spaceId"] != self.space_id
                    || (!received && item["currency"] != self.currency)
                {
                    continue;
                }
                let cash = item["cashCents"].as_i64().unwrap_or(0);
                if kind == "plan" && (item["op"] == "reserve" || (item["op"] == "pay" && cash == 0))
                {
                    continue;
                }
                let incoming = received
                    || kind == "income"
                    || kind == "plan"
                        && (cash > 0 || item["expenseCents"].as_i64().unwrap_or(0) < 0);
                let mut record = |credit: bool, amount: i64| {
                    let key = (
                        credit,
                        item["paidOn"].as_str().unwrap_or_default().into(),
                        amount,
                    );
                    matches.entry(key).or_default().push(format!(
                        "{}:{}",
                        kind,
                        item["id"].as_str().unwrap_or_default()
                    ));
                };
                let amount = item[if received {
                    "receivedCents"
                } else {
                    "amountCents"
                }]
                .as_i64()
                .unwrap_or_default();
                record(incoming, amount);
                if kind == "transfer" {
                    record(true, amount);
                }
                if kind == "income" {
                    if let Some(first) = item["activityCents"]
                        .as_i64()
                        .filter(|n| *n > 0 && *n != amount)
                    {
                        record(true, first);
                    }
                }
            }
        }
        let mut seen = HashSet::new();
        let mut categories = named(db, true, &self.space_id)?;
        let mut customers = named(db, false, &self.space_id)?;
        for row in &self.rows {
            let income = row.kind == "income";
            if (!income && row.kind != "expense")
                || row.description.trim().is_empty()
                || row.line == 0
                || (income && (row.payer.is_some() || row.provider.is_some()))
                || (!income && row.customer.is_some())
            {
                return Err(format!("Revisá el tipo y los datos de la fila {}.", row.line).into());
            }
            let key = (income, row.paid_on.clone(), row.amount_cents);
            let mut expected = row.expected_ids.clone();
            expected.sort();
            let mut found = matches.get(&key).cloned().unwrap_or_default();
            found.sort();
            let repeated = !seen.insert(key);
            if expected != found || ((repeated || !found.is_empty()) && !row.allow_duplicate) {
                return Err(format!("Fila {} · Cambiaron las coincidencias. Volvé a revisar los posibles duplicados.",row.line).into());
            }
            let id = format!("load:{}:{}", self.id, row.line);
            let mut resolve =
                |name: &Option<String>, category: bool| -> LedgerResult<Option<String>> {
                    let Some(name) = name else { return Ok(None) };
                    let name = name.trim();
                    if name.is_empty() || name.chars().count() > 80 {
                        return Err("Revisá el nombre de cliente o categoría.".into());
                    }
                    let key = name.to_lowercase();
                    let names = if category {
                        &mut categories
                    } else {
                        &mut customers
                    };
                    if let Some(found) = names.get(&key) {
                        if found.is_empty() {
                            return Err(format!(
                                "Hay más de una coincidencia para {name}. Revisá sus fichas."
                            )
                            .into());
                        }
                        return Ok(Some(found.clone()));
                    }
                    let created = format!("{id}:{}", if category { "cat" } else { "customer" });
                    if category {
                        accounts::create_category(db, &created, &self.space_id, name)?
                    } else {
                        services::create_customer(db, &created, name)?
                    }
                    names.insert(key, created.clone());
                    Ok(Some(created))
                };
            if row.customer.is_some() && (self.space_id != "company" || self.currency != "ARS") {
                return Err("La ficha de cliente requiere Empresa en ARS.".into());
            }
            let cat = resolve(&row.category, true)?;
            let customer = resolve(&row.customer, false)?;
            let mut op = json!({"type":if income{"createIncome"}else{"createExpense"},"id":id,"spaceId":self.space_id,
     "currency":self.currency,"accountId":self.account_id,"categoryId":cat,"amountCents":row.amount_cents,
     "description":row.description,"paidOn":row.paid_on,"classification":{"categoryId":cat,"provider":row.provider,"paymentMethod":row.payment_method}});
            if income {
                op["customerId"] = json!(customer);
                op["projectId"] = json!(row.project_id);
            } else {
                op["treatment"] = json!(if row.payer.is_some() {
                    "advance"
                } else {
                    "operating"
                });
                if row.payer.is_some() {
                    op["accountId"] = Value::Null;
                }
                if row.project_id.is_some() || row.payer.is_some() {
                    op["cost"] = json!({"payer":row.payer,"projectId":row.project_id});
                }
            }
            // Only ordinary movements are allowed. Never infer a settlement, opening
            // balance or service renewal from the contents of a spreadsheet.
            let effect: Action = serde_json::from_value(op)?;
            actions::execute(db, today, &effect).map_err(|e| format!("Fila {} · {e}", row.line))?;
        }
        Ok(())
    }
}
