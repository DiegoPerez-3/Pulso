use super::{
    accounts::{self, Account, MAX_CENTS},
    actions::{payment_date, positive_amount},
    dates::{add_months, due_in_month, parse, period_start},
    services::valid_id,
    LedgerResult,
};
use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Command {
    id: String,
    space_id: String,
    currency: String,
    plan_id: Option<String>,
    revision: Option<i64>,
    category_id: Option<String>,
    account_id: Option<String>,
    change: Change,
}

#[derive(Deserialize, Serialize, PartialEq, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Share {
    name: String,
    amount_cents: i64,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(
    tag = "op",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Change {
    Budget {
        month: String,
        amount_cents: i64,
        threshold: u32,
    },
    Goal {
        name: String,
        amount_cents: i64,
        date: Option<String>,
    },
    Reserve {
        amount_cents: i64,
        release: bool,
        paid_on: String,
    },
    Recurring {
        name: String,
        incoming: bool,
        amount_cents: i64,
        date: String,
        frequency: String,
        end_on: Option<String>,
    },
    Pause {
        paused: bool,
    },
    Confirm {
        date: String,
        amount_cents: i64,
        paid_on: String,
    },
    Card {
        name: String,
        close_day: u32,
        due_day: u32,
        amount_cents: i64,
    },
    Purchase {
        name: String,
        amount_cents: i64,
        paid_on: String,
        installments: u32,
        category_id: Option<String>,
    },
    Refund {
        source_id: String,
        amount_cents: i64,
        paid_on: String,
    },
    Loan {
        name: String,
        person: String,
        incoming: bool,
        amount_cents: i64,
        paid_on: String,
        date: String,
        installments: u32,
    },
    Shared {
        name: String,
        person: String,
        amount_cents: i64,
        paid_on: String,
        date: String,
        shares: Vec<Share>,
    },
    Pay {
        amount_cents: i64,
        paid_on: String,
        party: Option<String>,
        interest_cents: Option<i64>,
    },
    Undo,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct CategoryBudget {
    id: String,
    space_id: String,
    currency: String,
    category_id: String,
    month: String,
    amount_cents: i64,
    threshold: u32,
}
impl CategoryBudget {
    pub(super) fn create(&self, db: &Connection, today: NaiveDate) -> LedgerResult<()> {
        apply(
            db,
            today,
            &Command {
                id: self.id.clone(),
                space_id: self.space_id.clone(),
                currency: self.currency.clone(),
                category_id: Some(self.category_id.clone()),
                plan_id: None,
                revision: None,
                account_id: None,
                change: Change::Budget {
                    month: self.month.clone(),
                    amount_cents: self.amount_cents,
                    threshold: self.threshold,
                },
            },
        )
    }
}

pub(super) fn apply(db: &Connection, today: NaiveDate, c: &Command) -> LedgerResult<()> {
    valid_id(&c.id)?;
    if c.space_id == "company" {
        return Err("Elegí Personal o un espacio propio para planificar.".into());
    }
    if !db
        .prepare(
            "SELECT 1 FROM finance_accounts a JOIN finance_spaces s ON s.id=a.space_id
      WHERE s.archived=0 AND a.archived=0 AND a.space_id=?1 AND a.currency=?2",
        )?
        .exists(params![c.space_id, c.currency])?
    {
        return Err("Elegí un espacio y una moneda con una cuenta activa.".into());
    }
    if let Some(account) = &c.account_id {
        accounts::check_account(db, &c.space_id, account, &c.currency)?;
    }
    accounts::check_category(db, &c.space_id, c.category_id.as_deref())?;
    if let Change::Purchase { category_id, .. } = &c.change {
        accounts::check_category(db, &c.space_id, category_id.as_deref())?;
    }
    let plan = if let Some(id) = &c.plan_id {
        if c.category_id.is_some() || db.execute("UPDATE finance_plans SET revision=revision+1 WHERE id=?1 AND space_id=?2 AND currency=?3 AND revision=?4
         AND EXISTS(SELECT 1 FROM finance_plan_changes WHERE plan_id=?1 AND reversed=0)",params![id,c.space_id,c.currency,c.revision])?!=1 {
            return Err("El registro cambió. Volvé a abrir su ficha para revisar el saldo.".into())
        }
        if matches!(c.change, Change::Undo) {
            db.execute("UPDATE finance_plan_changes SET reversed=1 WHERE seq=(SELECT max(seq) FROM finance_plan_changes WHERE plan_id=?1 AND reversed=0)",[id])?;
            return Ok(());
        }
        id
    } else {
        if c.revision.is_some()
            || !matches!(
                c.change,
                Change::Budget { .. }
                    | Change::Goal { .. }
                    | Change::Recurring { .. }
                    | Change::Card { .. }
                    | Change::Loan { .. }
                    | Change::Shared { .. }
            )
        {
            return Err("Primero elegí el registro de origen.".into());
        }
        db.execute(
            "INSERT INTO finance_plans(id,space_id,currency,category_id) VALUES(?1,?2,?3,?4)",
            params![c.id, c.space_id, c.currency, c.category_id],
        )?;
        &c.id
    };
    // The transaction builds and validates the entire snapshot before committing.
    db.execute("INSERT INTO finance_plan_changes(id,plan_id,space_id,currency,account_id,recorded_on,change) VALUES(?1,?2,?3,?4,?5,?6,?7)",
       params![c.id,plan,c.space_id,c.currency,c.account_id,today.to_string(),serde_json::to_string(&c.change)?])?;
    Ok(())
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub(super) struct Planning {
    plans: Vec<Plan>,
    pub plan_entries: Vec<Entry>,
    forecasts: Vec<Forecast>,
    pub(super) debts: Vec<serde_json::Value>,
    forecast_through: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Plan {
    id: String,
    space_id: String,
    currency: String,
    category_id: Option<String>,
    revision: i64,
    kind: &'static str,
    name: String,
    amount_cents: i64,
    remaining_cents: i64,
    month: String,
    threshold: u32,
    date: String,
    frequency: String,
    end_on: Option<String>,
    day: u32,
    close_day: u32,
    incoming: bool,
    paused: bool,
    person: String,
    shares: Vec<Share>,
    last_op: String,
    changes: usize,
    last_entry_id: Option<String>,
    #[serde(skip)]
    dues: Vec<Forecast>,
    #[serde(skip)]
    credit: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Entry {
    id: String,
    plan_id: String,
    pub space_id: String,
    pub currency: String,
    account_id: Option<String>,
    category_id: Option<String>,
    op: &'static str,
    description: String,
    pub paid_on: String,
    pub amount_cents: i64,
    cash_cents: i64,
    pub expense_cents: i64,
    pub income_cents: i64,
    due_date: Option<String>,
    source_id: Option<String>,
    price_cents: Option<i64>,
    refundable_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Forecast {
    external: bool,
    space_id: String,
    currency: String,
    kind: &'static str,
    plan_id: String,
    source_id: String,
    name: String,
    detail: String,
    due_date: String,
    close_on: Option<String>,
    party: Option<String>,
    amount_cents: i64,
    incoming: bool,
}

fn text(s: &str) -> LedgerResult<String> {
    if s.trim().is_empty() || s.chars().count() > 100 {
        return Err("Ingresá un nombre de hasta 100 caracteres.".into());
    }
    Ok(s.trim().to_owned())
}
fn exact(value: i64) -> LedgerResult<i64> {
    if !(-MAX_CENTS..=MAX_CENTS).contains(&value) {
        return Err("El total supera el rango admitido.".into());
    }
    Ok(value)
}
fn next(date: NaiveDate, day: u32, frequency: &str) -> LedgerResult<Option<NaiveDate>> {
    let months = match frequency {
        "once" => return Ok(None),
        "weekly" => return Ok(Some(date + Duration::days(7))),
        "monthly" => 1,
        "quarterly" => 3,
        "yearly" => 12,
        _ => return Err("Elegí una frecuencia válida.".into()),
    };
    Ok(Some(due_in_month(
        add_months(period_start(date), months)?,
        day,
    )?))
}
fn check_installments(amount: i64, count: u32) -> LedgerResult<()> {
    if !(1..=360).contains(&count) || amount < i64::from(count) {
        return Err("Revisá las cuotas, de 1 a 360 y al menos un centavo por cuota.".into());
    }
    Ok(())
}
fn portion(total: i64, i: u32, n: u32) -> i64 {
    total / i64::from(n) + i64::from(i64::from(i) < total % i64::from(n))
}
impl Plan {
    fn due(&self, source: &str, day: NaiveDate, amount: i64, detail: String) -> Forecast {
        Forecast {
            external: false,
            space_id: self.space_id.clone(),
            currency: self.currency.clone(),
            kind: self.kind,
            plan_id: self.id.clone(),
            source_id: source.into(),
            name: self.name.clone(),
            detail,
            due_date: day.to_string(),
            close_on: None,
            party: None,
            amount_cents: amount,
            incoming: self.incoming,
        }
    }
    fn require(&self, kind: &str) -> LedgerResult<()> {
        if self.kind != kind {
            return Err("La operación no corresponde al registro.".into());
        }
        Ok(())
    }
    fn start(&mut self, kind: &'static str, name: &str, amount: i64) -> LedgerResult<()> {
        self.require("")?;
        positive_amount(amount)?;
        self.name = text(name)?;
        self.kind = kind;
        self.amount_cents = amount;
        Ok(())
    }
    // Payments cover the nearest installments first. A refund first removes the
    // last installments of its purchase, then leaves a credit on the same card.
    fn offset(
        &mut self,
        mut cents: i64,
        source: Option<&str>,
        party: Option<&str>,
    ) -> LedgerResult<()> {
        self.dues.sort_by(|a, b| a.due_date.cmp(&b.due_date));
        let consume = |d: &mut Forecast, amount: &mut i64| {
            let part = (*amount).min(d.amount_cents);
            d.amount_cents -= part;
            *amount -= part;
        };
        if let Some(id) = source {
            for d in self.dues.iter_mut().rev().filter(|d| d.source_id == id) {
                consume(d, &mut cents);
            }
        }
        for d in self.dues.iter_mut().filter(|d| d.party.as_deref() == party) {
            consume(d, &mut cents);
        }
        if cents > 0 && source.is_none() {
            return Err("El importe supera el saldo pendiente.".into());
        }
        self.credit = exact(self.credit + cents)?;
        self.dues.retain(|d| d.amount_cents > 0);
        Ok(())
    }
    fn repeat(&self, until: NaiveDate, out: &mut Vec<Forecast>) -> LedgerResult<()> {
        if self.paused || self.date.is_empty() {
            return Ok(());
        }
        let mut date = parse(&self.date)?;
        for index in 0.. {
            if index > 0 && date > until {
                break;
            }
            if index > 5200 {
                return Err("Revisá la fecha de inicio de la recurrencia.".into());
            }
            if self
                .end_on
                .as_ref()
                .is_some_and(|end| date.to_string() > *end)
            {
                break;
            }
            out.push(
                self.due(
                    &self.id,
                    date,
                    self.amount_cents,
                    if self.incoming {
                        "Ingreso previsto"
                    } else {
                        "Pago previsto"
                    }
                    .into(),
                ),
            );
            let Some(new) = next(date, self.day, &self.frequency)? else {
                break;
            };
            date = new;
        }
        Ok(())
    }
}

// Cash, activity and earmarked savings are independent. In particular, a
// purchase has no cash effect and settling its statement has no expense.
impl Plan {
    fn change(
        &mut self,
        id: String,
        account: Option<String>,
        recorded: NaiveDate,
        change: Change,
        entries: &mut Vec<Entry>,
    ) -> LedgerResult<()> {
        let mut e = Entry {
            id,
            plan_id: self.id.clone(),
            space_id: self.space_id.clone(),
            currency: self.currency.clone(),
            account_id: account,
            category_id: self.category_id.clone(),
            op: "",
            description: String::new(),
            paid_on: String::new(),
            amount_cents: 0,
            cash_cents: 0,
            expense_cents: 0,
            income_cents: 0,
            due_date: None,
            source_id: None,
            price_cents: None,
            refundable_cents: 0,
        };
        let op = match change {
            Change::Budget {
                month,
                amount_cents,
                threshold,
            } => {
                if self.category_id.is_none() || !(1..=100).contains(&threshold) {
                    return Err("Elegí categoría y aviso del 1 al 100 %.".into());
                }
                parse(&format!("{month}-01"))?;
                if self.kind.is_empty() {
                    self.start("budget", "Presupuesto", amount_cents)?;
                } else {
                    self.require("budget")?;
                    positive_amount(amount_cents)?;
                }
                self.month = month;
                self.amount_cents = amount_cents;
                self.threshold = threshold;
                "presupuesto"
            }
            Change::Goal {
                name,
                amount_cents,
                date,
            } => {
                if self.kind.is_empty() {
                    self.start("goal", &name, amount_cents)?;
                    self.remaining_cents = amount_cents;
                } else {
                    self.require("goal")?;
                    positive_amount(amount_cents)?;
                    self.name = text(&name)?;
                    self.remaining_cents += amount_cents - self.amount_cents;
                    if self.remaining_cents < 0 {
                        return Err("La meta ya tiene más dinero reservado.".into());
                    }
                    self.amount_cents = amount_cents;
                }
                if let Some(d) = &date {
                    parse(d)?;
                }
                self.date = date.unwrap_or_default();
                "objetivo"
            }
            Change::Reserve {
                amount_cents,
                release,
                paid_on,
            } => {
                self.require("goal")?;
                positive_amount(amount_cents)?;
                self.remaining_cents += if release { amount_cents } else { -amount_cents };
                if !(0..=self.amount_cents).contains(&self.remaining_cents) {
                    return Err("Revisá cuánto queda por reservar o liberar.".into());
                }
                e.amount_cents = amount_cents;
                e.paid_on = paid_on;
                e.op = "reserve";
                e.description = format!(
                    "{} · {}",
                    if release { "Liberación" } else { "Reserva" },
                    self.name
                );
                if release {
                    "liberación"
                } else {
                    "reserva"
                }
            }
            Change::Recurring {
                name,
                amount_cents,
                incoming,
                date,
                frequency,
                end_on,
            } => {
                if self.kind.is_empty() {
                    self.start("recurring", &name, amount_cents)?;
                    self.incoming = incoming;
                } else {
                    self.require("recurring")?;
                    if incoming != self.incoming {
                        return Err("El sentido de la recurrencia cambió.".into());
                    }
                    self.name = text(&name)?;
                    positive_amount(amount_cents)?;
                    self.amount_cents = amount_cents;
                }
                let first = parse(&date)?;
                if let Some(end) = &end_on {
                    if parse(end)? < first {
                        return Err("La finalización es anterior a la próxima fecha.".into());
                    }
                }
                if entries.iter().any(|r| {
                    r.plan_id == self.id && r.due_date.as_ref().is_some_and(|d| *d >= date)
                }) {
                    return Err("Ese período ya se confirmó.".into());
                }
                if self.date != date || self.frequency != frequency {
                    self.day = first.day();
                }
                self.date = date;
                next(first, self.day, &frequency)?;
                self.frequency = frequency;
                self.end_on = end_on;
                "recurrencia"
            }
            Change::Pause { paused } => {
                self.require("recurring")?;
                self.paused = paused;
                if paused {
                    "pausa"
                } else {
                    "reanudación"
                }
            }
            Change::Confirm {
                amount_cents,
                date,
                paid_on,
            } => {
                self.require("recurring")?;
                if self.paused || self.date != date {
                    return Err("Revisá la próxima fecha y el estado de la recurrencia.".into());
                }
                self.date = next(parse(&date)?, self.day, &self.frequency)?
                    .map(|d| d.to_string())
                    .filter(|d| self.end_on.as_ref().is_none_or(|end| d <= end))
                    .unwrap_or_default();
                e.op = "confirm";
                e.description = self.name.clone();
                e.paid_on = paid_on;
                e.due_date = Some(date);
                e.amount_cents = positive(amount_cents)?;
                e.price_cents = Some(self.amount_cents);
                if self.incoming {
                    e.cash_cents = amount_cents;
                    e.income_cents = amount_cents;
                } else {
                    e.cash_cents = -amount_cents;
                    e.expense_cents = amount_cents;
                }
                "confirmación"
            }
            Change::Card {
                name,
                close_day,
                due_day,
                amount_cents,
            } => {
                self.start("card", &name, amount_cents)?;
                if !(1..=31).contains(&close_day) || !(1..=31).contains(&due_day) {
                    return Err("Revisá los días de cierre y vencimiento.".into());
                }
                self.day = due_day;
                self.close_day = close_day;
                "tarjeta"
            }
            Change::Purchase {
                name,
                amount_cents,
                paid_on,
                installments,
                category_id,
            } => {
                self.require("card")?;
                let purchase = parse(&paid_on)?;
                check_installments(amount_cents, installments)?;
                let month = period_start(purchase);
                let offset = u32::from(purchase > due_in_month(month, self.close_day)?);
                let title = text(&name)?;
                for i in 0..installments {
                    let cycle = add_months(month, offset + i)?;
                    let close = due_in_month(cycle, self.close_day)?;
                    let mut due = due_in_month(cycle, self.day)?;
                    // A short month can clamp two different contractual days to
                    // its last date. Keep the original month offset in that case.
                    if self.day <= self.close_day {
                        due = due_in_month(add_months(cycle, 1)?, self.day)?;
                    }
                    let mut d = self.due(
                        &e.id,
                        due,
                        portion(amount_cents, i, installments),
                        format!("{title} · Cuota {} de {installments}", i + 1),
                    );
                    d.close_on = Some(close.to_string());
                    self.dues.push(d);
                }
                if self.credit > 0 {
                    let used = self.credit.min(amount_cents);
                    self.credit -= used;
                    self.offset(used, None, None)?;
                }
                e.op = "purchase";
                e.description = format!("{title} · {}", self.name);
                e.category_id = category_id;
                e.paid_on = paid_on;
                e.amount_cents = amount_cents;
                e.expense_cents = amount_cents;
                e.refundable_cents = amount_cents;
                "compra"
            }
            Change::Refund {
                source_id,
                amount_cents,
                paid_on,
            } => {
                self.require("card")?;
                let original = entries
                    .iter_mut()
                    .find(|r| r.id == source_id && r.plan_id == self.id && r.op == "purchase")
                    .ok_or("Elegí una compra de esta tarjeta.")?;
                if paid_on < original.paid_on || positive(amount_cents)? > original.refundable_cents
                {
                    return Err("Revisá la fecha y el importe pendiente de devolución.".into());
                }
                original.refundable_cents -= amount_cents;
                self.offset(amount_cents, Some(&source_id), None)?;
                e.op = "refund";
                e.source_id = Some(source_id);
                e.description = format!("Devolución · {}", original.description);
                e.paid_on = paid_on;
                e.amount_cents = amount_cents;
                e.expense_cents = -amount_cents;
                e.category_id = original.category_id.clone();
                "devolución"
            }
            Change::Loan {
                name,
                person,
                amount_cents,
                paid_on,
                incoming,
                date,
                installments,
            } => {
                self.start("loan", &name, amount_cents)?;
                self.person = text(&person)?;
                self.incoming = !incoming; // Direction of future principal repayments.
                check_installments(amount_cents, installments)?;
                let first = parse(&date)?;
                if date < paid_on {
                    return Err("La primera cuota es anterior al préstamo.".into());
                }
                for i in 0..installments {
                    let due = due_in_month(add_months(period_start(first), i)?, first.day())?;
                    self.dues.push(self.due(
                        &e.id,
                        due,
                        portion(amount_cents, i, installments),
                        format!("{} · Cuota {} de {installments}", self.person, i + 1),
                    ));
                }
                e.op = "loan";
                e.description = format!("{} · {}", self.name, self.person);
                e.amount_cents = amount_cents;
                e.paid_on = paid_on;
                e.cash_cents = if incoming {
                    amount_cents
                } else {
                    -amount_cents
                };
                "préstamo"
            }
            Change::Shared {
                name,
                person,
                amount_cents,
                paid_on,
                date,
                shares,
            } => {
                self.start("shared", &name, amount_cents)?;
                let due = parse(&date)?;
                if date < paid_on || !(2..=50).contains(&shares.len()) {
                    return Err("Revisá la fecha y los participantes del gasto.".into());
                }
                let mut names = HashSet::new();
                let mut total = 0;
                self.person = text(&person)?;
                self.incoming = self.person == "Yo";
                for part in &shares {
                    total = exact(total + positive(part.amount_cents)?)?;
                    if text(&part.name)? != part.name || !names.insert(part.name.to_lowercase()) {
                        return Err("Cada persona necesita un nombre distinto.".into());
                    }
                    if part.name == "Yo" {
                        e.expense_cents = part.amount_cents;
                    }
                    if part.name != self.person {
                        let mut d = self.due(
                            &e.id,
                            due,
                            part.amount_cents,
                            if self.incoming {
                                format!("{} te debe", part.name)
                            } else if part.name == "Yo" {
                                format!("Le debés a {}", self.person)
                            } else {
                                format!("{} le debe a {}", part.name, self.person)
                            },
                        );
                        d.external = !self.incoming && part.name != "Yo";
                        d.party = Some(part.name.clone());
                        self.dues.push(d);
                    }
                }
                if total != amount_cents
                    || e.expense_cents == 0
                    || !shares.iter().any(|p| p.name == self.person)
                {
                    return Err(
                        "Incluí a quien pagó y tu parte. Las partes deben sumar el total.".into(),
                    );
                }
                self.shares = shares;
                e.op = "shared";
                e.description = if self.incoming {
                    format!("{} · Pagaste el total", self.name)
                } else {
                    format!("{} · Pagó {}", self.name, self.person)
                };
                e.amount_cents = amount_cents;
                e.paid_on = paid_on;
                if self.incoming {
                    e.cash_cents = -amount_cents;
                }
                "gasto compartido"
            }
            Change::Pay {
                amount_cents,
                paid_on,
                party,
                interest_cents,
            } => {
                if !matches!(self.kind, "card" | "loan" | "shared")
                    || !self.dues.iter().any(|d| d.party == party)
                {
                    return Err("No hay un saldo pendiente para esa selección.".into());
                }
                let interest = interest_cents.unwrap_or_default();
                if !(0..=MAX_CENTS).contains(&interest) || (interest > 0 && self.kind != "loan") {
                    return Err("Revisá los intereses o cargos.".into());
                }
                self.offset(positive(amount_cents)?, None, party.as_deref())?;
                e.op = "pay";
                e.description = format!(
                    "{} · {}",
                    if self.kind == "shared" {
                        "Compensación"
                    } else if self.incoming {
                        "Cobro"
                    } else {
                        "Pago"
                    },
                    self.name
                );
                if let Some(p) = &party {
                    let detail = if self.incoming {
                        format!(" · Te pagó {p}")
                    } else if p == "Yo" {
                        format!(" · Le pagaste a {}", self.person)
                    } else {
                        format!(" · {p} le pagó a {}", self.person)
                    };
                    e.description.push_str(&detail);
                }
                e.paid_on = paid_on;
                e.amount_cents = exact(amount_cents + interest)?;
                if self.incoming {
                    e.cash_cents = e.amount_cents;
                    e.income_cents = interest;
                } else if party.as_deref().is_none_or(|p| p == "Yo") {
                    e.cash_cents = -e.amount_cents;
                    e.expense_cents = interest;
                }
                "pago"
            }
            Change::Undo => return Err("Anulación inválida.".into()),
        };
        self.changes += 1;
        self.last_entry_id = (!e.op.is_empty()).then(|| e.id.clone());
        self.last_op = op.into();
        if e.account_id.is_some() != (e.cash_cents != 0) {
            return Err("Elegí una cuenta solo si entra o sale dinero.".into());
        }
        if !e.op.is_empty() {
            positive_amount(e.amount_cents)?;
            payment_date(&e.paid_on, recorded)?;
            if matches!(self.kind, "shared" | "loan" | "card")
                && entries
                    .iter()
                    .rev()
                    .find(|r| r.plan_id == self.id)
                    .is_some_and(|r| r.paid_on > e.paid_on)
            {
                return Err(
                    "La fecha es anterior al último movimiento. Revisá el historial.".into(),
                );
            }
            entries.push(e);
        }
        Ok(())
    }
}
fn positive(value: i64) -> LedgerResult<i64> {
    positive_amount(value)?;
    Ok(value)
}

pub(super) fn load(db: &Connection, today: NaiveDate) -> LedgerResult<Planning> {
    let mut out = Planning::default();
    if !db.query_row("SELECT version>=9 FROM finance_meta", [], |r| {
        r.get::<_, bool>(0)
    })? {
        return Ok(out);
    }
    // Backup validation uses a sentinel date, never generate millennia of forecasts.
    let validation = today.year() >= 9997;
    let until = if validation {
        today
    } else {
        add_months(period_start(today), 13)? - Duration::days(1)
    };
    out.forecast_through = until.to_string();
    let mut plans=db.prepare("SELECT p.id,p.space_id,p.currency,p.category_id,p.revision,c.name,c.space_id FROM finance_plans p LEFT JOIN finance_categories c ON c.id=p.category_id ORDER BY p.rowid")?;
    let mut changes=db.prepare("SELECT id,account_id,recorded_on,change FROM finance_plan_changes WHERE plan_id=?1 AND reversed=0 ORDER BY seq")?;
    let mut budgets = HashSet::new();
    let mut rows = plans.query([])?;
    while let Some(row) = rows.next()? {
        let mut p = Plan {
            id: row.get(0)?,
            space_id: row.get(1)?,
            currency: row.get(2)?,
            category_id: row.get(3)?,
            revision: row.get(4)?,
            ..Default::default()
        };
        if p.category_id.is_some() && row.get::<_, String>(6)? != p.space_id {
            return Err("La categoría no corresponde a este espacio.".into());
        }
        let mut stream = changes.query([&p.id])?;
        let mut entries = Vec::new();
        while let Some(event) = stream.next()? {
            let change: Change = serde_json::from_str(&event.get::<_, String>(3)?)?;
            if let Change::Purchase {
                category_id: Some(ref id),
                ..
            } = change
            {
                if !db
                    .prepare("SELECT 1 FROM finance_categories WHERE id=?1 AND space_id=?2")?
                    .exists(params![id, p.space_id])?
                {
                    return Err("Revisá la categoría de la compra.".into());
                }
            }
            p.change(
                event.get(0)?,
                event.get(1)?,
                parse(&event.get::<_, String>(2)?)?,
                change,
                &mut entries,
            )?;
        }
        out.plan_entries.extend(entries);
        if p.kind.is_empty() {
            continue;
        }
        if p.kind == "budget" {
            if !budgets.insert((
                p.space_id.clone(),
                p.currency.clone(),
                p.month.clone(),
                p.category_id.clone(),
            )) {
                return Err("Ya hay un presupuesto para ese mes y categoría. Abrilo para ajustar el límite.".into());
            }
            p.name = row.get(5)?;
        }
        if p.kind == "recurring" && !validation {
            p.repeat(until, &mut out.forecasts)?;
        }
        if matches!(p.kind, "loan" | "card" | "shared") {
            p.remaining_cents = -p.credit;
            for d in p.dues.drain(..) {
                if p.kind != "shared" || p.incoming || d.party.as_deref() == Some("Yo") {
                    p.remaining_cents = exact(p.remaining_cents + d.amount_cents)?;
                }
                out.forecasts.push(d);
            }
        }
        // A loan we granted and a shared bill paid by us are receivables.
        // Card credits reduce that card's balance, never other liabilities.
        if (p.kind == "card" || matches!(p.kind, "loan" | "shared") && !p.incoming)
            && p.remaining_cents > 0
        {
            out.debts.push(serde_json::json!({"spaceId":p.space_id,"currency":p.currency,"kind":"plan","id":p.id,"name":p.name,"amountCents":p.remaining_cents}));
        }
        out.plans.push(p);
    }
    if !validation {
        let mut subs=db.prepare("SELECT id,name,currency,price_cents,due_date,billing_day FROM finance_subscriptions WHERE active=1")?;
        let mut rows = subs.query([])?;
        while let Some(row) = rows.next()? {
            let sub = Plan {
                id: row.get(0)?,
                name: row.get(1)?,
                currency: row.get(2)?,
                amount_cents: row.get(3)?,
                date: row.get(4)?,
                day: row.get(5)?,
                space_id: "personal".into(),
                kind: "subscription",
                frequency: "monthly".into(),
                ..Default::default()
            };
            sub.repeat(until, &mut out.forecasts)?;
        }
    }
    out.forecasts.sort_by(|a, b| a.due_date.cmp(&b.due_date));
    // Forecasts overlap in time and may extend beyond the selected horizon.
    // Check individual amounts here, and the requested totals at query time.
    for d in &out.forecasts {
        positive_amount(d.amount_cents)?;
    }
    Ok(out)
}

pub(super) fn balances(
    accounts: &mut [Account],
    entries: &[Entry],
    as_of: &str,
) -> LedgerResult<()> {
    for a in accounts {
        if let (Some(balance), Some(opening)) = (a.balance_cents, a.opening_on.as_deref()) {
            let delta = entries
                .iter()
                .filter(|e| {
                    e.account_id.as_ref() == Some(&a.id)
                        && e.paid_on.as_str() > opening
                        && e.paid_on.as_str() <= as_of
                })
                .map(|e| i128::from(e.cash_cents))
                .sum::<i128>();
            a.balance_cents = Some(exact(i64::try_from(i128::from(balance) + delta)?)?);
        }
    }
    Ok(())
}
