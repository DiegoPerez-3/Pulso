use super::{
    actions::{payment_date, positive_amount},
    services::valid_id,
    LedgerResult,
};
use chrono::NaiveDate;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

pub(super) const MAX_CENTS: i64 = 9_007_199_254_740_991;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Space {
    pub id: String,
    pub name: String,
    pub currency: String,
    pub archived: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Account {
    pub id: String,
    pub space_id: String,
    pub name: String,
    pub kind: String,
    pub currency: String,
    pub opening_on: Option<String>,
    pub opening_cents: Option<i64>,
    pub balance_cents: Option<i64>,
    pub archived: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Category {
    pub id: String,
    pub space_id: String,
    pub name: String,
    pub archived: bool,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Transfer {
    pub id: String,
    pub space_id: String,
    pub currency: String,
    pub account_id: String,
    pub destination_account_id: String,
    pub description: String,
    pub paid_on: String,
    pub amount_cents: i64,
}

#[derive(Serialize, Deserialize, PartialEq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub(super) enum Entity {
    Space,
    Account,
    Category,
}

impl Entity {
    fn table(self) -> &'static str {
        match self {
            Self::Space => "finance_spaces",
            Self::Account => "finance_accounts",
            Self::Category => "finance_categories",
        }
    }
}

fn unique_name<'a>(
    db: &Connection,
    entity: Entity,
    space: Option<&str>,
    id: &str,
    name: &'a str,
) -> LedgerResult<&'a str> {
    valid_id(id)?;
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err("Ingresá un nombre de hasta 80 caracteres.".into());
    }
    let condition = if space.is_some() {
        "space_id=?1"
    } else {
        "?1 IS NULL"
    };
    let mut stmt = db.prepare(&format!(
        "SELECT name FROM {} WHERE {condition} AND id<>?2 AND archived=0",
        entity.table()
    ))?;
    let names = stmt.query_map(params![space, id], |r| r.get::<_, String>(0))?;
    let key = name.to_lowercase();
    for other in names {
        if other?.to_lowercase() == key {
            return Err("Ese nombre ya está en uso.".into());
        }
    }
    Ok(name)
}

fn active_space(db: &Connection, id: &str) -> LedgerResult<()> {
    if !db
        .prepare("SELECT 1 FROM finance_spaces WHERE id=?1 AND archived=0")?
        .exists([id])?
    {
        return Err("El espacio financiero no existe o está archivado.".into());
    }
    Ok(())
}

pub(super) fn create_space(
    db: &Connection,
    id: &str,
    name: &str,
    currency: &str,
) -> LedgerResult<()> {
    let name = unique_name(db, Entity::Space, None, id, name)?;
    db.execute(
        "INSERT INTO finance_spaces(id,name,currency) VALUES(?1,?2,?3)",
        params![id, name, currency],
    )?;
    create_account(
        db,
        &format!("{id}:general"),
        id,
        "General",
        "general",
        currency,
    )
}

pub(super) fn create_account(
    db: &Connection,
    id: &str,
    space: &str,
    name: &str,
    kind: &str,
    currency: &str,
) -> LedgerResult<()> {
    active_space(db, space)?;
    let name = unique_name(db, Entity::Account, Some(space), id, name)?;
    db.execute(
        "INSERT INTO finance_accounts(id,space_id,name,kind,currency) VALUES(?1,?2,?3,?4,?5)",
        params![id, space, name, kind, currency],
    )?;
    Ok(())
}

pub(super) fn create_category(
    db: &Connection,
    id: &str,
    space: &str,
    name: &str,
) -> LedgerResult<()> {
    active_space(db, space)?;
    let name = unique_name(db, Entity::Category, Some(space), id, name)?;
    db.execute(
        "INSERT INTO finance_categories(id,space_id,name) VALUES(?1,?2,?3)",
        params![id, space, name],
    )?;
    Ok(())
}

pub(super) fn edit(
    db: &Connection,
    entity: Entity,
    id: &str,
    name: &str,
    archived: bool,
) -> LedgerResult<()> {
    let table = entity.table();
    let space: Option<String> = if matches!(entity, Entity::Space) {
        None
    } else {
        Some(db.query_row(
            &format!("SELECT space_id FROM {table} WHERE id=?1"),
            [id],
            |r| r.get(0),
        )?)
    };
    // Built-in spaces are referenced by their IDs. Renaming preserves links.
    if matches!(
        (entity, id),
        (Entity::Account, "company:general" | "personal:general")
    ) || (archived && matches!((entity, id), (Entity::Space, "company" | "personal")))
    {
        return Err("Este registro está reservado para los servicios y pagos existentes.".into());
    }
    let name = unique_name(db, entity, space.as_deref(), id, name)?;
    if db.execute(
        &format!("UPDATE {table} SET name=?1,archived=?2 WHERE id=?3"),
        params![name, archived, id],
    )? != 1
    {
        return Err("El registro ya no existe.".into());
    }
    Ok(())
}

pub(super) fn check_account(
    db: &Connection,
    space: &str,
    id: &str,
    currency: &str,
) -> LedgerResult<()> {
    active_space(db, space)?;
    let mut query = db.prepare(
        "SELECT 1 FROM finance_accounts
         WHERE id=?1 AND space_id=?2 AND currency=?3 AND archived=0",
    )?;
    if !query.exists(params![id, space, currency])? {
        return Err("Revisá la cuenta, su espacio y la moneda.".into());
    }
    Ok(())
}

pub(super) fn check_category(db: &Connection, space: &str, id: Option<&str>) -> LedgerResult<()> {
    if let Some(id) = id {
        if !db
            .prepare("SELECT 1 FROM finance_categories WHERE id=?1 AND space_id=?2 AND archived=0")?
            .exists(params![id, space])?
        {
            return Err("La categoría no pertenece al espacio activo.".into());
        }
    }
    Ok(())
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Opening {
    pub on: String,
    pub cents: i64,
}

pub(super) fn opening(
    db: &Connection,
    today: NaiveDate,
    space: &str,
    id: &str,
    currency: &str,
    next: Opening,
    previous: Option<&Opening>,
) -> LedgerResult<()> {
    check_account(db, space, id, currency)?;
    payment_date(&next.on, today)?;
    if !(-MAX_CENTS..=MAX_CENTS).contains(&next.cents) {
        return Err("Saldo fuera de rango.".into());
    }
    // Compare both original values so a stale correction cannot replace a newer opening.
    let changed = db.execute(
        "UPDATE finance_accounts SET opening_on=?1,opening_cents=?2
         WHERE id=?3 AND opening_on IS ?4 AND opening_cents IS ?5",
        params![
            next.on,
            next.cents,
            id,
            previous.map(|v| v.on.as_str()),
            previous.map(|v| v.cents)
        ],
    )?;
    if changed != 1 {
        return Err("El saldo inicial cambió. Volvé a abrir la cuenta.".into());
    }
    Ok(())
}

pub(super) fn transfer(db: &Connection, today: NaiveDate, t: &Transfer) -> LedgerResult<()> {
    valid_id(&t.id)?;
    payment_date(&t.paid_on, today)?;
    positive_amount(t.amount_cents)?;
    if t.account_id == t.destination_account_id || t.description.trim().is_empty() {
        return Err("Indicá una descripción y dos cuentas distintas.".into());
    }
    for id in [&t.account_id, &t.destination_account_id] {
        check_account(db, &t.space_id, id, &t.currency)?;
    }
    db.execute("INSERT INTO finance_transfers(id,space_id,currency,account_id,destination_account_id,paid_on,description,amount_cents)
        VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",params![t.id,t.space_id,t.currency,t.account_id,t.destination_account_id,t.paid_on,t.description.trim(),t.amount_cents])?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Available {
    space_id: String,
    currency: String,
    balance_cents: Option<i64>,
    missing: usize,
}

pub(super) fn available(accounts: &[Account]) -> LedgerResult<Vec<Available>> {
    let mut groups = std::collections::BTreeMap::new();
    for account in accounts.iter().filter(|a| !a.archived) {
        let (sum, missing) = groups
            .entry((&account.space_id, &account.currency))
            .or_insert((0_i128, 0));
        if let Some(cents) = account.balance_cents {
            *sum += i128::from(cents)
        } else {
            *missing += 1
        }
    }
    groups
        .into_iter()
        .map(|((space, unit), (sum, missing))| {
            let balance_cents = if missing != 0 {
                None
            } else {
                Some(
                    i64::try_from(sum)
                        .ok()
                        .filter(|v| (-MAX_CENTS..=MAX_CENTS).contains(v))
                        .ok_or("El saldo total excede el rango admitido.")?,
                )
            };
            Ok(Available {
                space_id: space.clone(),
                currency: unit.clone(),
                balance_cents,
                missing,
            })
        })
        .collect()
}

pub(super) fn accounts(db: &Connection, as_of: &str) -> LedgerResult<Vec<Account>> {
    let version = db.query_row("SELECT version FROM finance_meta", [], |r| {
        r.get::<_, i64>(0)
    })?;
    let mut extra = String::new();
    if version >= 8 {
        extra.push_str(" UNION ALL SELECT account_id,paid_on,-amount_cents FROM finance_payouts");
    }
    if version >= 10 {
        extra.push_str(
            " UNION ALL SELECT account_id,paid_on,-amount_cents FROM finance_exchanges
        UNION ALL SELECT destination_account_id,paid_on,received_cents FROM finance_exchanges",
        );
    }
    let mut stmt = db.prepare(&format!(
        "WITH effects(account_id,day,cents) AS (
        SELECT account_id,paid_on,amount_cents FROM finance_incomes
        UNION ALL SELECT account_id,paid_on,-amount_cents FROM finance_expenses
        UNION ALL SELECT account_id,paid_on,-amount_cents FROM finance_personal_payments
        UNION ALL SELECT account_id,paid_on,-amount_cents FROM finance_transfers
        UNION ALL SELECT destination_account_id,paid_on,amount_cents FROM finance_transfers {extra})
        SELECT a.id,a.space_id,a.name,a.kind,a.currency,a.opening_on,a.opening_cents,a.archived,
               coalesce(sum(e.cents),0) FROM finance_accounts a
        LEFT JOIN effects e ON e.account_id=a.id AND e.day>a.opening_on AND e.day<=?1
        GROUP BY a.id ORDER BY a.rowid"
    ))?;
    let mut rows = stmt.query([as_of])?;
    let mut results = Vec::new();
    while let Some(r) = rows.next()? {
        let opening_cents: Option<i64> = r.get(6)?;
        let delta: i64 = r.get(8)?;
        let opening_on: Option<String> = r.get(5)?;
        let balance_cents = opening_cents
            .filter(|_| opening_on.as_deref().is_some_and(|date| date <= as_of))
            .map(|base| {
                base.checked_add(delta)
                    .filter(|v| (-MAX_CENTS..=MAX_CENTS).contains(v))
                    .ok_or("El saldo excede el rango admitido.")
            })
            .transpose()?;
        results.push(Account {
            id: r.get(0)?,
            space_id: r.get(1)?,
            name: r.get(2)?,
            kind: r.get(3)?,
            currency: r.get(4)?,
            opening_on,
            opening_cents,
            balance_cents,
            archived: r.get(7)?,
        });
    }
    Ok(results)
}
