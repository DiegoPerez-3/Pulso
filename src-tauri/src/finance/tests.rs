use super::*;
use serde_json::json;

const TODAY: &str = "2026-11-07";

fn view(db: &mut Connection, today: &str) -> Value {
    serde_json::to_value(read(db, today).unwrap()).unwrap()
}

fn send(db: &mut Connection, today: &str, action: Value, key: &str) -> Value {
    serde_json::to_value(apply(db, today, action, key).unwrap()).unwrap()
}

fn rows<'a>(data: &'a Value, key: &str) -> &'a [Value] {
    data[key].as_array().unwrap()
}

fn record<'a>(data: &'a Value, key: &str, id: &str) -> &'a Value {
    rows(data, key).iter().find(|r| r["id"] == id).unwrap()
}

fn april() -> Value {
    json!({"type":"collect", "installmentId":"meridiano:2026-04", "paidOn":"2026-05-03"})
}

#[test]
fn demo_april_can_always_be_settled_on_may_third() {
    for (today, year) in [
        ("2026-04-15", 2025),
        ("2026-05-02", 2025),
        ("2026-05-03", 2026),
    ] {
        let mut db = Connection::open_in_memory().unwrap();
        let id = format!("meridiano:{year}-04");
        let data = send(
            &mut db,
            today,
            json!({"type":"collect","installmentId":id,"paidOn":format!("{year}-05-03")}),
            "collect",
        );
        assert!(!record(&data, "installments", &id)["incomeId"].is_null());
    }
}

#[test]
fn delayed_receipt_recovers_outstanding_expenses_then_splits_profit_once() {
    let mut db = Connection::open_in_memory().unwrap();
    let before = view(&mut db, TODAY);
    assert_eq!(rows(&before, "incomes").len(), 1);
    assert_eq!(
        record(&before, "expenses", "initial-investment")["recoveredCents"],
        0
    );
    for month in ["02", "03"] {
        assert_eq!(
            record(&before, "installments", &format!("norte:2026-{month}"))["incomeId"],
            "norte-advance"
        );
    }
    let after = send(&mut db, TODAY, april(), "first");
    let receipt = record(&after, "incomes", "collection:meridiano:2026-04");
    assert_eq!(receipt["paidOn"], "2026-05-03");
    assert_eq!(receipt["amountCents"], 10000);
    assert_eq!(
        (
            &receipt["recoveredCents"],
            &receipt["firstShareCents"],
            &receipt["secondShareCents"]
        ),
        (&json!(6000), &json!(2000), &json!(2000))
    );
    assert_eq!(
        record(&after, "installments", "meridiano:2026-04")["period"],
        "2026-04"
    );
    assert_eq!(
        record(&after, "installments", "meridiano:2026-05")["dueDate"],
        "2026-05-10"
    );
    assert_eq!(
        record(&after, "expenses", "initial-investment")["recoveredCents"],
        6000
    );
    assert_eq!(send(&mut db, TODAY, april(), "first"), after);
    assert_eq!(send(&mut db, TODAY, april(), "second-window"), after);
    let mut wrong_date = april();
    wrong_date["paidOn"] = json!("2026-05-04");
    assert!(apply(&mut db, TODAY, wrong_date.clone(), "first").is_err());
    assert!(apply(&mut db, TODAY, wrong_date, "different").is_err());
    assert_eq!(view(&mut db, TODAY), after);
}

#[test]
fn real_advance_covers_exactly_two_consecutive_unpaid_months() {
    let mut db = Connection::open_in_memory().unwrap();
    let before = view(&mut db, TODAY);
    let mut advance = april();
    for invalid in ["meridiano:2026-04", "meridiano:2026-06", "norte:2026-05"] {
        advance["additionalInstallmentId"] = json!(invalid);
        assert!(apply(&mut db, TODAY, advance.clone(), "advance").is_err());
    }
    assert_eq!(view(&mut db, TODAY), before);
    advance["additionalInstallmentId"] = json!("meridiano:2026-05");
    let data = send(&mut db, TODAY, advance.clone(), "advance");
    assert_eq!(send(&mut db, TODAY, advance, "retry"), data);
    assert_eq!(rows(&data, "incomes").len(), 2);
    for month in ["04", "05"] {
        assert_eq!(
            record(&data, "installments", &format!("meridiano:2026-{month}"))["incomeId"],
            "collection:meridiano:2026-04"
        );
    }
    assert_eq!(
        record(&data, "incomes", "collection:meridiano:2026-04")["amountCents"],
        20000
    );
    // One of the two months was already paid as part of a different receipt.
    let invalid = json!({"type":"collect","installmentId":"meridiano:2026-05","additionalInstallmentId":"meridiano:2026-06","paidOn":"2026-07-03"});
    assert!(apply(&mut db, TODAY, invalid, "overlap").is_err());
    assert!(apply(&mut db, TODAY, april(), "partial-repeat").is_err());
    assert_eq!(view(&mut db, TODAY), data);
}

#[test]
fn pause_keeps_overdue_and_paid_future_then_resumes_on_the_agreed_day() {
    let mut db = Connection::open_in_memory().unwrap();
    let day = "2026-05-10";
    send(
        &mut db,
        day,
        json!({"type":"collect","installmentId":"meridiano:2026-06","paidOn":day}),
        "prepay",
    );
    let paused = json!({"type":"setPaused","customerId":"meridiano","paused":true});
    let data = send(&mut db, day, paused.clone(), "pause");
    let months = |data: &Value| {
        rows(data, "installments")
            .iter()
            .filter(|r| r["customerId"] == "meridiano")
            .map(|r| r["period"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(months(&data), ["2026-04", "2026-05", "2026-06"]);
    assert_eq!(months(&view(&mut db, "2026-08-12")), months(&data));
    send(&mut db, "2026-08-12", april(), "collect-while-paused");
    let data = send(
        &mut db,
        "2026-08-12",
        json!({"type":"setPaused","customerId":"meridiano","paused":false}),
        "resume",
    );
    let active = months(&data);
    assert_eq!(active[3], "2026-09");
    assert_eq!(
        record(&data, "installments", "meridiano:2026-09")["dueDate"],
        "2026-09-10"
    );
    assert_eq!(send(&mut db, "2026-08-12", paused, "pause"), data);
}

#[test]
fn renewal_and_expense_commit_together_and_never_consume_earlier_profit() {
    let mut db = Connection::open_in_memory().unwrap();
    let before = send(&mut db, TODAY, april(), "collect");
    let renewal = json!({"type":"renew","domainId":"domain-norte","dueDate":"2026-11-08","nextDate":"2028-01-15","periodMonths":12,"paidOn":TODAY,"amountCents":3501});
    db.execute_batch("CREATE TRIGGER interrupt_renewal BEFORE UPDATE ON finance_domains BEGIN SELECT RAISE(ABORT,'prueba de interrupción'); END;").unwrap();
    assert!(apply(&mut db, TODAY, renewal.clone(), "renew").is_err());
    assert_eq!(view(&mut db, TODAY), before);
    db.execute_batch("DROP TRIGGER interrupt_renewal").unwrap();
    let data = send(&mut db, TODAY, renewal.clone(), "renew");
    assert_eq!(
        send(&mut db, TODAY, renewal.clone(), "second-request"),
        data
    );
    assert_eq!(data["installments"], before["installments"]);
    assert_eq!(data["incomes"], before["incomes"]);
    assert_eq!(
        record(&data, "domains", "domain-norte")["dueDate"],
        "2028-01-15"
    );
    assert_eq!(
        record(&data, "expenses", "renewal:domain-norte:2026-11-08")["recoveredCents"],
        0
    );
    let mut stale = renewal;
    stale["amountCents"] = json!(4500);
    assert!(apply(&mut db, TODAY, stale, "stale").is_err());
    let receipt = json!({"type":"collect","installmentId":"meridiano:2026-05","paidOn":TODAY});
    let data = send(&mut db, TODAY, receipt, "later");
    let income = record(&data, "incomes", "collection:meridiano:2026-05");
    assert_eq!(
        (
            &income["recoveredCents"],
            &income["firstShareCents"],
            &income["secondShareCents"]
        ),
        (&json!(3501), &json!(3250), &json!(3249))
    );
}

#[test]
fn personal_debits_keep_original_plan_and_anchor_after_a_leap_february() {
    let mut db = Connection::open_in_memory().unwrap();
    let before = view(&mut db, "2024-01-31");
    assert!(rows(&before, "personalPayments")
        .iter()
        .all(|r| r["subscriptionId"] != "sub-nube"));
    let pay = json!({"type":"paySubscription","subscriptionId":"sub-nube","dueDate":"2024-01-31","paidOn":"2024-01-31","amountCents":1154743});
    let jan = send(&mut db, "2024-01-31", pay.clone(), "debit");
    assert_eq!(send(&mut db, "2024-01-31", pay, "again"), jan);
    let sub = record(&jan, "subscriptions", "sub-nube");
    assert_eq!(
        (&sub["currency"], &sub["priceCents"], &sub["dueDate"]),
        (&json!("USD"), &json!(800), &json!("2024-02-29"))
    );
    let feb = json!({"type":"paySubscription","subscriptionId":"sub-nube","dueDate":"2024-02-29","paidOn":"2024-03-02","amountCents":1230000});
    assert!(apply(&mut db, "2024-02-29", feb.clone(), "feb").is_err());
    let data = send(&mut db, "2024-03-02", feb, "feb");
    assert_eq!(
        record(&data, "subscriptions", "sub-nube")["dueDate"],
        "2024-03-31"
    );
    assert_eq!(
        record(&data, "personalPayments", "debit:sub-nube:2024-02-29")["paidOn"],
        "2024-03-02"
    );
    let stopped = send(
        &mut db,
        "2024-03-02",
        json!({"type":"stopSubscription","subscriptionId":"sub-nube","dueDate":"2024-03-31"}),
        "stop",
    );
    assert_eq!(
        record(&stopped, "subscriptions", "sub-nube")["active"],
        false
    );
    assert_eq!(stopped["personalPayments"], data["personalPayments"]);
    assert_eq!(stopped["incomes"], before["incomes"]);
    assert_eq!(stopped["expenses"], before["expenses"]);
}

#[test]
fn early_personal_debit_belongs_to_statement_month_and_keeps_planned_cycle() {
    let mut db = Connection::open_in_memory().unwrap();
    let before = view(&mut db, "2026-04-28"); // Lectura vence el 1 de mayo.
    let due = &record(&before, "subscriptions", "sub-lectura")["dueDate"];
    assert_eq!(due, "2026-05-01");
    let pay = json!({"type":"paySubscription", "subscriptionId":"sub-lectura",
        "dueDate":due, "paidOn":"2026-04-30", "amountCents":1275050});
    let after = send(&mut db, "2026-04-30", pay, "early-debit");
    let receipt = record(&after, "personalPayments", "debit:sub-lectura:2026-05-01");
    assert_eq!(receipt["paidOn"], "2026-04-30");
    assert_eq!(receipt["dueDate"], "2026-05-01");
    assert_eq!(receipt["amountCents"], 1275050);
    assert_eq!(
        record(&after, "subscriptions", "sub-lectura")["dueDate"],
        "2026-06-01"
    );
    assert_eq!(before["incomes"], after["incomes"]);
    assert_eq!(before["expenses"], after["expenses"]);
}

#[test]
fn two_connections_collect_once_and_preserve_the_existing_workspace_on_reopen() {
    use std::sync::{Arc, Barrier};
    use std::time::{SystemTime, UNIX_EPOCH};

    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let file = std::env::temp_dir().join(format!(
        "weekora-finance-{}-{nonce}.sqlite3",
        std::process::id()
    ));
    let mut first = Connection::open(&file).unwrap();
    super::service_tests::add_projects(&first, 17);
    view(&mut first, TODAY);
    drop(first);
    let gate = Arc::new(Barrier::new(2));
    std::thread::scope(|scope| {
        for key in ["window-a", "window-b"] {
            let gate = Arc::clone(&gate);
            let path = &file;
            scope.spawn(move || {
                let mut db = Connection::open(path).unwrap();
                gate.wait();
                send(&mut db, TODAY, april(), key);
            });
        }
    });
    let mut reopened = Connection::open(&file).unwrap();
    let ledger = view(&mut reopened, TODAY);
    assert_eq!(rows(&ledger, "incomes").len(), 2);
    let old: (i64, String) = reopened
        .query_row(
            "SELECT revision, document FROM workspace WHERE id=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(old, (17, super::service_tests::PROJECTS.to_owned()));
    drop(reopened);
    std::fs::remove_file(file).unwrap();
}

#[test]
fn pending_expenses_are_recovered_fifo_and_backdated_same_day_uses_actual_date() {
    let mut db = Connection::open_in_memory().unwrap();
    send(&mut db, TODAY, april(), "first");
    // Enter the receipt before the two same-day expenses. Effective dates and
    // the stable insertion order of those expenses determine their recovery.
    send(
        &mut db,
        TODAY,
        json!({"type":"collect","installmentId":"meridiano:2026-05","paidOn":TODAY}),
        "cash",
    );
    for (domain, due, amount) in [
        ("domain-norte", "2026-11-08", 7001),
        ("domain-atlas", "2026-11-13", 5000),
    ] {
        send(
            &mut db,
            TODAY,
            json!({"type":"renew","domainId":domain,"dueDate":due,"nextDate":"2028-01-01","periodMonths":12,"paidOn":TODAY,"amountCents":amount}),
            domain,
        );
    }
    let after = view(&mut db, TODAY);
    assert_eq!(
        record(&after, "expenses", "renewal:domain-norte:2026-11-08")["recoveredCents"],
        7001
    );
    assert_eq!(
        record(&after, "expenses", "renewal:domain-atlas:2026-11-13")["recoveredCents"],
        2999
    );
    assert_eq!(
        record(&after, "incomes", "collection:meridiano:2026-05")["recoveredCents"],
        10000
    );
    assert_eq!(
        record(&after, "incomes", "collection:meridiano:2026-04")["firstShareCents"],
        2000
    );
}

#[test]
fn manual_subscriptions_expenses_and_incomes_crud_preserves_accounting_and_initial_guards() {
    let mut db = Connection::open_in_memory().unwrap();
    // 1. Personal subscription lifecycle: create, pay, edit payment, delete payment (rollback due_date), stop, reactivate, delete.
    send(
        &mut db,
        TODAY,
        json!({
            "type":"createSubscription",
            "id":"sub-custom",
            "name":"Hosting Dev",
            "currency":"USD",
            "priceCents":1200,
            "dueDate":"2026-11-10",
            "billingDay":10
        }),
        "sub-create",
    );
    let paid = send(
        &mut db,
        TODAY,
        json!({
            "type":"paySubscription",
            "subscriptionId":"sub-custom",
            "dueDate":"2026-11-10",
            "paidOn":"2026-11-07",
            "amountCents":1560000
        }),
        "sub-pay",
    );
    assert_eq!(
        record(&paid, "subscriptions", "sub-custom")["dueDate"],
        "2026-12-10"
    );
    let edited_pay = send(
        &mut db,
        TODAY,
        json!({
            "type":"updatePersonalPayment",
            "paymentId":"debit:sub-custom:2026-11-10",
            "paidOn":"2026-11-06",
            "amountCents":1600000
        }),
        "sub-pay-edit",
    );
    assert_eq!(
        record(
            &edited_pay,
            "personalPayments",
            "debit:sub-custom:2026-11-10"
        )["amountCents"],
        1600000
    );
    let rolled_back = send(
        &mut db,
        TODAY,
        json!({"type":"deletePersonalPayment","paymentId":"debit:sub-custom:2026-11-10"}),
        "sub-pay-del",
    );
    assert_eq!(
        record(&rolled_back, "subscriptions", "sub-custom")["dueDate"],
        "2026-11-10"
    );
    send(
        &mut db,
        TODAY,
        json!({"type":"stopSubscription","subscriptionId":"sub-custom","dueDate":"2026-11-10"}),
        "sub-stop",
    );
    let reactivated = send(
        &mut db,
        TODAY,
        json!({
            "type":"updateSubscription",
            "subscriptionId":"sub-custom",
            "name":"Hosting Dev Pro",
            "currency":"ARS",
            "priceCents":1800000,
            "dueDate":"2026-11-15",
            "billingDay":15,
            "active":true
        }),
        "sub-reactivate",
    );
    assert_eq!(
        record(&reactivated, "subscriptions", "sub-custom")["active"],
        true
    );
    assert_eq!(
        record(&reactivated, "subscriptions", "sub-custom")["currency"],
        "ARS"
    );
    let sub_deleted = send(
        &mut db,
        TODAY,
        json!({"type":"deleteSubscription","subscriptionId":"sub-custom"}),
        "sub-del",
    );
    assert!(sub_deleted["subscriptions"]
        .as_array()
        .unwrap()
        .iter()
        .all(|s| s["id"] != "sub-custom"));

    // 2. Manual expense create, edit, delete + renewal delete rolls back domain due_date.
    send(
        &mut db,
        TODAY,
        json!({"type":"createExpense","id":"exp-1","description":"Licencia","paidOn":"2026-11-01","amountCents":20000}),
        "exp-create",
    );
    let exp_edited = send(
        &mut db,
        TODAY,
        json!({"type":"updateExpense","expenseId":"exp-1","description":"Licencia anual","paidOn":"2026-11-02","amountCents":25000}),
        "exp-edit",
    );
    assert_eq!(
        record(&exp_edited, "expenses", "exp-1")["amountCents"],
        25000
    );
    send(
        &mut db,
        TODAY,
        json!({"type":"deleteExpense","expenseId":"exp-1"}),
        "exp-del",
    );
    send(
        &mut db,
        TODAY,
        json!({"type":"renew","domainId":"domain-norte","dueDate":"2026-11-08","nextDate":"2027-11-08","periodMonths":12,"paidOn":"2026-11-07","amountCents":10000}),
        "ren-1",
    );
    let ren_deleted = send(
        &mut db,
        TODAY,
        json!({"type":"deleteExpense","expenseId":"renewal:domain-norte:2026-11-08"}),
        "ren-del",
    );
    assert_eq!(
        record(&ren_deleted, "domains", "domain-norte")["dueDate"],
        "2026-11-08"
    );

    // 3. Manual income create (inline new customer), edit, delete + FIFO recalculation.
    let inc_created = send(
        &mut db,
        TODAY,
        json!({
            "type":"createIncome",
            "id":"inc-manual",
            "newCustomerId":"cli-manual",
            "newCustomerName":"Cliente Manual",
            "description":"Asesoría puntual",
            "paidOn":"2026-11-05",
            "amountCents":16000
        }),
        "inc-create",
    );
    assert_eq!(
        record(&inc_created, "incomes", "inc-manual")["recoveredCents"],
        6000
    );
    assert_eq!(
        record(&inc_created, "incomes", "inc-manual")["firstShareCents"],
        5000
    );
    let inc_edited = send(
        &mut db,
        TODAY,
        json!({"type":"updateIncome","incomeId":"inc-manual","description":"Asesoría editada","paidOn":"2026-11-05","amountCents":10000}),
        "inc-edit",
    );
    assert_eq!(
        record(&inc_edited, "incomes", "inc-manual")["firstShareCents"],
        2000
    );
    let inc_deleted = send(
        &mut db,
        TODAY,
        json!({"type":"deleteIncome","incomeId":"inc-manual"}),
        "inc-del",
    );
    assert!(inc_deleted["incomes"]
        .as_array()
        .unwrap()
        .iter()
        .all(|i| i["id"] != "inc-manual"));

    // 4. Initial import rows protect amount/date/delete while allowing description edit.
    let mut initial_db = Connection::open_in_memory().unwrap();
    super::initialize_empty(&mut initial_db, TODAY).unwrap();
    initial_db
        .execute_batch(
            "INSERT INTO finance_customers VALUES ('c-init','Inicial');
             INSERT INTO finance_services(id,customer_id,mode) VALUES ('s-init','c-init','none');
             INSERT INTO finance_expenses(seq,id,description,paid_on,amount_cents) VALUES (1,'e-init','Gasto inicial','2026-01-10',50000);
             INSERT INTO finance_incomes(seq,id,service_id,description,paid_on,amount_cents) VALUES (1,'i-init','s-init','Ingreso inicial','2026-02-10',30000);
             INSERT INTO finance_initial_import VALUES (1,'2026-11-07',50000,30000,30000,20000,'{\"incomes\":[{}]}');
             INSERT INTO finance_initial_expenses VALUES ('e-init',1,30000);
             INSERT INTO finance_initial_incomes VALUES ('i-init',1,'effective',NULL,NULL,30000,0,0,'once',0);",
        )
        .unwrap();
    assert!(apply(
        &mut initial_db,
        TODAY,
        json!({"type":"deleteExpense","expenseId":"e-init"}),
        "init-del-e"
    )
    .is_err());
    assert!(apply(&mut initial_db, TODAY, json!({"type":"updateExpense","expenseId":"e-init","description":"Otro","paidOn":"2026-01-10","amountCents":60000}), "init-amt-e").is_err());
    send(
        &mut initial_db,
        TODAY,
        json!({"type":"updateExpense","expenseId":"e-init","description":"Gasto inicial corregido","paidOn":"2026-01-10","amountCents":50000}),
        "init-desc-e",
    );
    assert!(apply(
        &mut initial_db,
        TODAY,
        json!({"type":"deleteIncome","incomeId":"i-init"}),
        "init-del-i"
    )
    .is_err());
    assert!(apply(&mut initial_db, TODAY, json!({"type":"updateIncome","incomeId":"i-init","description":"Otro","paidOn":"2026-02-11","amountCents":30000}), "init-date-i").is_err());
    let init_after = send(
        &mut initial_db,
        TODAY,
        json!({"type":"updateIncome","incomeId":"i-init","description":"Ingreso inicial corregido","paidOn":"2026-02-10","amountCents":30000}),
        "init-desc-i",
    );
    assert_eq!(record(&init_after, "expenses", "e-init")["isInitial"], true);
    assert_eq!(record(&init_after, "incomes", "i-init")["isInitial"], true);
}
