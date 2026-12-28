use super::*;
use crate::finance::professional::{check_rule, Participant, Payout, Rule};
use serde_json::{json, Value};
use std::collections::HashMap;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Management {
    pub legacy_distribution: bool,
    pub legacy_participants: Option<[&'static str; 2]>,
    pub budgets: Vec<Value>,
    pub obligations: Vec<Value>,
    pub rules: Vec<Rule>,
    pub payouts: Vec<Payout>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Share {
    person: String,
    amount_cents: i64,
    expense_id: Option<String>,
}

pub(super) fn load(
    db: &Connection,
    incomes: &mut [Income],
    expenses: &mut [Expense],
    bills: &mut [Installment],
) -> LedgerResult<Management> {
    let mut data = Management::default();
    let mut incoming: HashMap<_, _> = incomes.iter_mut().map(|i| (i.id.clone(), i)).collect();
    let mut outgoing: HashMap<_, _> = expenses.iter_mut().map(|e| (e.id.clone(), e)).collect();
    let mut by_bill: HashMap<_, _> = bills.iter_mut().map(|b| (b.id.clone(), b)).collect();
    let mut postings = db.prepare(
        "SELECT income_id,expense_id,space_id,currency,project_id FROM finance_postings",
    )?;
    let mut rows = postings.query([])?;
    while let Some(r) = rows.next()? {
        if let Some(id) = r.get::<_, Option<String>>(0)? {
            incoming.get_mut(&id).ok_or("Falta el ingreso.")?.project_id = r.get(4)?;
        } else {
            let e = outgoing
                .get_mut(&r.get::<_, String>(1)?)
                .ok_or("Falta el gasto.")?;
            e.space_id = r.get(2)?;
            e.currency = r.get(3)?;
            e.project_id = r.get(4)?;
        }
    }
    let mut applications=db.prepare("SELECT a.income_id,a.expense_id,a.installment_id,a.obligation_id,a.amount_cents,o.reimbursement_id,o.party,o.customer_id
        FROM finance_applications a LEFT JOIN finance_obligations o ON o.id=a.obligation_id ORDER BY a.rowid")?;
    let mut rows = applications.query([])?;
    let mut payments: HashMap<String, Vec<Value>> = HashMap::new();
    while let Some(r) = rows.next()? {
        let cents: i64 = r.get(4)?;
        let income: Option<String> = r.get(0)?;
        let expense: Option<String> = r.get(1)?;
        let obligation_id: Option<String> = r.get(3)?;
        if let Some(id) = &income {
            let i = incoming.get_mut(id).ok_or("Falta el ingreso vinculado.")?;
            *i.applied_cents.get_or_insert(0) += cents;
            i.obligation_id = obligation_id.clone();
            i.reimbursement_id = r.get(5)?;
            i.party = r.get(6)?;
            if obligation_id.is_some() {
                i.customer_id = r.get(7)?;
            }
            if let Some(bid) = r.get::<_, Option<String>>(2)? {
                let b = by_bill.get_mut(&bid).ok_or("Falta la cuota vinculada.")?;
                b.remaining_cents -= cents;
                if b.remaining_cents == 0 {
                    b.income_id = Some(id.clone());
                }
                b.applications
                    .push(json!({"incomeId":id,"amountCents":cents}));
            }
        }
        if let Some(id) = &expense {
            let e = outgoing.get_mut(id).ok_or("Falta el pago.")?;
            e.applied_cents = Some(cents);
            e.obligation_id = obligation_id.clone();
        }
        if let Some(id) = obligation_id {
            payments
                .entry(id)
                .or_default()
                .push(json!({"incomeId":income,"expenseId":expense,"amountCents":cents}));
        }
    }
    let mut pending: HashMap<(String, String), i64> = HashMap::new();
    data.obligations=list(db,"SELECT id,space_id,currency,project_id,payable,party,description,due_date,amount_cents,reimbursement_id,customer_id FROM finance_obligations ORDER BY due_date,rowid",|r|{
        let id:String=r.get(0)?;
        let amount:i64=r.get(8)?;
        let parts=payments.remove(&id).unwrap_or_default();
        let remaining=amount-parts.iter().map(|p|p["amountCents"].as_i64().unwrap()).sum::<i64>();
        Ok(json!({"id":id,"spaceId":r.get::<_,String>(1)?,"currency":r.get::<_,String>(2)?,"projectId":r.get::<_,Option<String>>(3)?,
            "payable":r.get::<_,bool>(4)?,"party":r.get::<_,String>(5)?,"description":r.get::<_,String>(6)?,"dueDate":r.get::<_,String>(7)?,
            "amountCents":amount,"remainingCents":remaining,"reimbursementId":r.get::<_,Option<String>>(9)?,"customerId":r.get::<_,Option<String>>(10)?,"applications":parts}))
    })?;
    for o in &data.obligations {
        let total = pending
            .entry((o["spaceId"].to_string(), o["currency"].to_string()))
            .or_default();
        *total += o["amountCents"].as_i64().unwrap();
        if *total > accounts::MAX_CENTS {
            return Err("Total de obligaciones fuera de rango.".into());
        }
    }
    for b in by_bill.values() {
        let total = pending
            .entry((json!("company").to_string(), json!("ARS").to_string()))
            .or_default();
        *total = total
            .checked_add(b.remaining_cents)
            .filter(|n| *n <= accounts::MAX_CENTS)
            .ok_or("Total de cuotas fuera de rango.")?;
    }
    data.budgets = list(
        db,
        "SELECT space_id,currency,project_id,amount_cents FROM finance_budgets",
        |r| {
            Ok(
                json!({"spaceId":r.get::<_,String>(0)?,"currency":r.get::<_,String>(1)?,"projectId":r.get::<_,String>(2)?,"amountCents":r.get::<_,i64>(3)?}),
            )
        },
    )?;
    data.rules=list(db,"SELECT space_id,currency,effective_on,recovery,participants FROM finance_rules ORDER BY effective_on",|r|Ok(Rule{
        space_id:r.get(0)?,currency:r.get(1)?,effective_on:r.get(2)?,recovery:r.get(3)?,
        participants:serde_json::from_str(&r.get::<_,String>(4)?).map_err(|_|rusqlite::Error::InvalidQuery)?
    }))?;
    for rule in &data.rules {
        check_rule(rule)?;
    }
    data.payouts=list(db,"SELECT id,space_id,currency,account_id,paid_on,person,amount_cents FROM finance_payouts ORDER BY paid_on,rowid",|r|Ok(Payout{
        id:r.get(0)?,space_id:r.get(1)?,currency:r.get(2)?,account_id:r.get(3)?,paid_on:r.get(4)?,person:r.get(5)?,amount_cents:r.get(6)?
    }))?;
    Ok(data)
}

// Opening rows use workbook order, not transaction dates. Match the frozen
// recovered amounts to actual contributors without changing the dated queue.
pub(super) fn opening_shares(db: &Connection, incomes: &mut [Income]) -> LedgerResult<()> {
    let mut incoming: HashMap<_, _> = incomes
        .iter_mut()
        .filter(|i| i.is_initial)
        .map(|i| (i.id.clone(), i))
        .collect();
    let mut advances = list(
        db,
        "SELECT o.expense_id,e.advanced_by,o.recovered_cents
        FROM finance_initial_expenses o JOIN finance_expenses e ON e.id=o.expense_id
        WHERE o.recovered_cents>0 ORDER BY o.source_row",
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        },
    )?
    .into_iter()
    .peekable();
    let invalid = "Los reintegros de la carga inicial no coinciden.";
    for id in list(
        db,
        "SELECT income_id FROM finance_initial_incomes ORDER BY source_row",
        |r| r.get::<_, String>(0),
    )? {
        let income = incoming.get_mut(&id).ok_or(invalid)?;
        let mut left = income.recovered_cents;
        while left > 0 {
            let (expense, person, rest) = advances.peek_mut().ok_or(invalid)?;
            crate::finance::professional::name(person)?;
            let applied = left.min(*rest);
            income.allocations.push(Share {
                person: person.clone(),
                amount_cents: applied,
                expense_id: Some(expense.clone()),
            });
            left -= applied;
            *rest -= applied;
            if *rest == 0 {
                advances.next();
            }
        }
    }
    if advances.next().is_some() {
        return Err(invalid.into());
    }
    Ok(())
}

// Largest remainders, rotating ties within each rule. Never multiply cents in i64.
fn divide(amount: i64, people: &[Participant], turn: &mut usize) -> Vec<Share> {
    if people.is_empty() {
        return vec![];
    }
    let mut shares = Vec::new();
    let mut ranks = Vec::new();
    let mut left = amount;
    for (idx, p) in people.iter().enumerate() {
        let product = i128::from(amount) * i128::from(p.points);
        let cents = (product / 10000) as i64;
        shares.push(Share {
            person: p.name.clone(),
            amount_cents: cents,
            expense_id: None,
        });
        ranks.push((
            -(product % 10000),
            (idx + people.len() - *turn) % people.len(),
            idx,
        ));
        left -= cents;
    }
    ranks.sort();
    for (_, _, idx) in ranks.into_iter().take(left as usize) {
        shares[idx].amount_cents += 1;
        *turn = (idx + 1) % people.len();
    }
    shares
}

pub(super) fn allocate(
    incomes: &mut [Income],
    expenses: &mut [Expense],
    data: &Management,
) -> LedgerResult<()> {
    let mut odd = incomes
        .iter()
        .filter(|i| i.is_initial && (i.amount_cents - i.recovered_cents) % 2 != 0)
        .count()
        % 2
        == 0;
    let mut turns = HashMap::new();
    let mut available: HashMap<(&str, &str, &str), i128> = HashMap::new();
    let mut events = Vec::new();
    // Inputs are ordered by effective date and seq. Each advance enters its
    // scope's queue once. Switching order never revisits already covered items.
    let mut open: HashMap<(String, String), std::collections::VecDeque<usize>> = HashMap::new();
    let mut cursor = 0;
    for i in incomes.iter_mut() {
        if i.space_id == "personal" {
            continue;
        }
        if !i.is_initial && i.reimbursement_id.is_none() {
            let rule = data.rules.iter().rev().find(|r| {
                r.space_id == i.space_id && r.currency == i.currency && r.effective_on <= i.paid_on
            });
            let mut rest = i.amount_cents;
            let recovery = rule.map_or("oldest", |r| r.recovery.as_str());
            while cursor < expenses.len() && expenses[cursor].paid_on <= i.paid_on {
                let e = &expenses[cursor];
                if e.advanced_by.is_some() && e.recovered_cents < e.amount_cents {
                    open.entry((e.space_id.clone(), e.currency.clone()))
                        .or_default()
                        .push_back(cursor);
                }
                cursor += 1;
            }
            let queue = open
                .entry((i.space_id.clone(), i.currency.clone()))
                .or_default();
            while recovery != "none" && rest > 0 && !queue.is_empty() {
                let newest = recovery == "newest";
                let idx = if newest { queue.len() - 1 } else { 0 };
                let e = &mut expenses[queue[idx]];
                let applied = rest.min(e.amount_cents - e.recovered_cents);
                e.recovered_cents += applied;
                i.recovered_cents += applied;
                rest -= applied;
                i.allocations.push(Share {
                    person: e.advanced_by.clone().ok_or("Falta el aportante.")?,
                    amount_cents: applied,
                    expense_id: Some(e.id.clone()),
                });
                if e.amount_cents == e.recovered_cents {
                    queue.remove(idx);
                }
            }
            if let Some(r) = rule {
                let turn = turns
                    .entry((&r.space_id, &r.currency, &r.effective_on))
                    .or_default();
                i.allocations.extend(divide(rest, &r.participants, turn));
                i.rule_on = Some(r.effective_on.clone());
            } else if data.legacy_distribution && i.space_id == "company" && i.currency == "ARS" {
                i.first_share_cents = split_profit(rest, &mut odd);
                i.second_share_cents = rest - i.first_share_cents;
            }
        }
        if let Some([first, second]) = data.legacy_participants {
            for (person, amount, expense_id) in [
                (first, i.first_share_cents, None),
                (second, i.second_share_cents, None),
                (
                    first,
                    if i.is_initial { i.recovered_cents } else { 0 },
                    Some("initial"),
                ),
            ] {
                if amount > 0 {
                    i.allocations.push(Share {
                        person: person.into(),
                        amount_cents: amount,
                        expense_id: expense_id.map(str::to_owned),
                    })
                }
            }
        }
        for a in &i.allocations {
            events.push((
                &i.paid_on,
                false,
                (&*i.space_id, &*i.currency, &*a.person),
                a.amount_cents,
            ));
        }
    }
    for p in &data.payouts {
        events.push((
            &p.paid_on,
            true,
            (&*p.space_id, &*p.currency, &*p.person),
            -p.amount_cents,
        ));
    }
    events.sort_by_key(|e| (e.0, e.1));
    for (_, _, key, cents) in events {
        let due = available.entry(key).or_default();
        *due += i128::from(cents);
        if *due < 0 {
            return Err(format!("La entrega a {} supera lo asignado a esa fecha. Revisá las entregas antes de corregir el movimiento.",key.2).into());
        }
    }
    Ok(())
}
