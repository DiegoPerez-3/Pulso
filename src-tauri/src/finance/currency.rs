use super::{
    accounts::{self, MAX_CENTS},
    actions::{payment_date, positive_amount},
    dates::parse,
    services::valid_id,
    LedgerResult,
};
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Rate {
    id: String,
    space_id: String,
    quoted_on: String,
    rate_micros: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    previous_id: Option<String>,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Exchange {
    id: String,
    space_id: String,
    account_id: String,
    currency: String,
    destination_account_id: String,
    destination_currency: String,
    paid_on: String,
    amount_cents: i64,
    received_cents: i64,
    rate_micros: i64,
}

#[derive(Default, Serialize)]
pub(super) struct CurrencyData {
    rates: Vec<Rate>,
    exchanges: Vec<Exchange>,
}

// One rounding per posting, nearest cent, half away from zero.
pub(super) fn convert(amount: i64, source: &str, rate: i64) -> LedgerResult<i64> {
    positive_amount(rate)?;
    let (factor, denom) = match source {
        "USD" => (rate, 1_000_000),
        "ARS" => (1_000_000, rate),
        _ => return Err("Moneda inválida.".into()),
    };
    let denom = i128::from(denom);
    let value = (i128::from(amount).abs() * i128::from(factor) + denom / 2) / denom;
    if value > i128::from(MAX_CENTS) {
        return Err("La conversión excede el importe admitido.".into());
    }
    Ok(value as i64 * amount.signum())
}
fn latest(db: &Connection, space: &str, day: &str) -> LedgerResult<Option<String>> {
    Ok(db.query_row("SELECT id FROM finance_rates WHERE space_id=?1 AND quoted_on=?2 ORDER BY seq DESC LIMIT 1",params![space,day],|r|r.get(0)).optional()?)
}
pub(super) fn rate(db: &Connection, today: NaiveDate, r: &Rate) -> LedgerResult<()> {
    valid_id(&r.id)?;
    payment_date(&r.quoted_on, today)?;
    positive_amount(r.rate_micros)?;
    if !db
        .prepare("SELECT 1 FROM finance_spaces WHERE id=?1 AND archived=0")?
        .exists([&r.space_id])?
    {
        return Err("Revisá el espacio de la cotización.".into());
    }
    if latest(db, &r.space_id, &r.quoted_on)?.as_deref() != r.previous_id.as_deref() {
        return Err("La cotización cambió. Volvé a revisar el día.".into());
    }
    db.execute(
        "INSERT INTO finance_rates(id,space_id,quoted_on,rate_micros) VALUES(?1,?2,?3,?4)",
        params![r.id, r.space_id, r.quoted_on, r.rate_micros],
    )?;
    Ok(())
}
impl Exchange {
    fn validate(&self) -> LedgerResult<()> {
        valid_id(&self.id)?;
        parse(&self.paid_on)?;
        positive_amount(self.amount_cents)?;
        positive_amount(self.received_cents)?;
        if self.currency == self.destination_currency
            || self.account_id == self.destination_account_id
            || convert(self.amount_cents, &self.currency, self.rate_micros)? != self.received_cents
        {
            return Err("Revisá las monedas, la cotización y el importe a recibir.".into());
        }
        Ok(())
    }
    pub(super) fn create(&self, db: &Connection, today: NaiveDate) -> LedgerResult<()> {
        self.validate()?;
        payment_date(&self.paid_on, today)?;
        accounts::check_account(db, &self.space_id, &self.account_id, &self.currency)?;
        accounts::check_account(
            db,
            &self.space_id,
            &self.destination_account_id,
            &self.destination_currency,
        )?;
        db.execute(
            "INSERT INTO finance_exchanges VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![
                self.id,
                self.space_id,
                self.account_id,
                self.currency,
                self.destination_account_id,
                self.destination_currency,
                self.paid_on,
                self.amount_cents,
                self.received_cents,
                self.rate_micros
            ],
        )?;
        Ok(())
    }
}
pub(super) fn load(db: &Connection) -> LedgerResult<CurrencyData> {
    let mut data = CurrencyData::default();
    if !db.query_row("SELECT version>=10 FROM finance_meta", [], |r| {
        r.get::<_, bool>(0)
    })? {
        return Ok(data);
    }
    let mut stmt=db.prepare("SELECT id,space_id,quoted_on,rate_micros FROM finance_rates ORDER BY quoted_on DESC,seq DESC")?;
    let mut rows = stmt.query([])?;
    while let Some(r) = rows.next()? {
        let rate = Rate {
            previous_id: None,
            id: r.get(0)?,
            space_id: r.get(1)?,
            quoted_on: r.get(2)?,
            rate_micros: r.get(3)?,
        };
        parse(&rate.quoted_on)?;
        positive_amount(rate.rate_micros)?;
        data.rates.push(rate);
    }
    let mut stmt=db.prepare("SELECT id,space_id,account_id,currency,destination_account_id,destination_currency,paid_on,amount_cents,received_cents,rate_micros FROM finance_exchanges ORDER BY paid_on DESC,rowid DESC")?;
    let mut rows = stmt.query([])?;
    while let Some(r) = rows.next()? {
        let exchange = Exchange {
            id: r.get(0)?,
            space_id: r.get(1)?,
            account_id: r.get(2)?,
            currency: r.get(3)?,
            destination_account_id: r.get(4)?,
            destination_currency: r.get(5)?,
            paid_on: r.get(6)?,
            amount_cents: r.get(7)?,
            received_cents: r.get(8)?,
            rate_micros: r.get(9)?,
        };
        exchange.validate()?;
        data.exchanges.push(exchange);
    }
    Ok(data)
}
