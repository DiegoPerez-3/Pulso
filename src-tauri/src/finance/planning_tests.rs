use super::*;
use serde_json::json;
const DAY: &str = "2026-05-11";
fn start() -> Connection {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, DAY).unwrap();
    apply(&mut db,DAY,json!({"type":"setOpening","spaceId":"personal","currency":"ARS","accountId":"personal:general","openingOn":"2026-01-01","openingCents":100000}),"open").unwrap();
    db
}
fn command(id: &str, plan: &str, rev: i64, cash: bool, change: Value) -> Value {
    let mut cmd =
        json!({"type":"plan","spaceId":"personal","currency":"ARS","id":id,"change":change});
    if rev != 0 {
        cmd["planId"] = json!(plan);
        cmd["revision"] = json!(rev);
    }
    if cash {
        cmd["accountId"] = json!("personal:general");
    }
    cmd
}
fn step(db: &mut Connection, id: &str, plan: &str, rev: i64, cash: bool, change: Value) -> Value {
    serde_json::to_value(apply(db, DAY, command(id, plan, rev, cash, change), id).unwrap()).unwrap()
}
fn cash(state: &Value) -> i64 {
    state["accounts"][0]["balanceCents"].as_i64().unwrap()
}

#[test]
fn migrate_v8_and_reopen_across_a_real_month_boundary() {
    let mut db = start();
    apply(&mut db,DAY,json!({"type":"createSubscription","id":"cloud","name":"Nube","currency":"USD","priceCents":800,"dueDate":"2026-05-31","billingDay":31}),"cloud").unwrap();
    db.execute_batch("DROP TABLE finance_plan_changes; DROP TABLE finance_plans; DROP TABLE finance_payment_prices; ALTER TABLE finance_meta DROP COLUMN legacy_distribution;
        ALTER TABLE finance_initial_incomes DROP COLUMN unassigned_cents;
        UPDATE finance_meta SET version=8;").unwrap();
    validate_snapshot(&db).unwrap();
    let may = serde_json::to_value(read(&mut db, DAY).unwrap()).unwrap();
    assert_eq!(may["forecasts"][0]["dueDate"], "2026-05-31");
    assert_eq!(may["forecasts"][1]["dueDate"], "2026-06-30");
    assert_eq!(may["forecasts"][2]["dueDate"], "2026-07-31");
    step(
        &mut db,
        "rent",
        "",
        0,
        false,
        json!({"op":"recurring","name":"Alquiler","date":"2026-06-01","frequency":"monthly","incoming":false,"amountCents":25000,"endOn":"2026-06-30"}),
    );
    let june = "2026-06-01";
    apply(&mut db,june,json!({"type":"paySubscription","subscriptionId":"cloud","accountId":"personal:general","paidOn":june,"dueDate":"2026-05-31","amountCents":10500}),"debit").unwrap();
    let cmd = command(
        "pay",
        "rent",
        1,
        true,
        json!({"op":"confirm","date":june,"amountCents":25000,"paidOn":june}),
    );
    apply(&mut db, june, cmd, "pay").unwrap();
    apply(&mut db,june,json!({"type":"updateSubscription","subscriptionId":"cloud","name":"Nube","priceCents":1200,"currency":"USD","billingDay":31,"dueDate":"2026-06-30","active":true}),"price").unwrap();
    let s = serde_json::to_value(read(&mut db, june).unwrap()).unwrap();
    assert_eq!(s["forecasts"][0]["amountCents"], 1200);
    assert_eq!(s["forecasts"][0]["dueDate"], "2026-06-30");
    assert_eq!(s["personalPayments"][0]["priceCents"], 800);
    assert_eq!(s["personalPayments"][0]["priceCurrency"], "USD");
    assert_eq!(s["monthly"][0]["expenseCents"], 35500);
    assert_eq!(cash(&s), 64500);
    let mut copy = Connection::open_in_memory().unwrap();
    rusqlite::backup::Backup::new(&db, &mut copy)
        .unwrap()
        .step(-1)
        .unwrap();
    validate_snapshot(&copy).unwrap();
    assert_eq!(
        serde_json::to_value(read(&mut copy, june).unwrap()).unwrap(),
        s
    );
}

#[test]
fn a_short_february_keeps_each_statement_in_its_own_billing_month() {
    let mut db = start();
    step(
        &mut db,
        "card",
        "",
        0,
        false,
        json!({"op":"card","name":"Banco","closeDay":29,"dueDay":31,"amountCents":10000}),
    );
    let state = step(
        &mut db,
        "item",
        "card",
        1,
        false,
        json!({"op":"purchase","paidOn":"2026-02-10","name":"Mesa","amountCents":2500,"installments":2}),
    );
    assert_eq!(state["forecasts"][0]["dueDate"], "2026-02-28");
    assert_eq!(state["forecasts"][1]["dueDate"], "2026-03-31");
}

#[test]
fn currency_and_space_checks_rollback_the_whole_change() {
    let mut db = start();
    step(
        &mut db,
        "rent",
        "",
        0,
        false,
        json!({"op":"recurring","name":"Alquiler","date":DAY,"frequency":"monthly","incoming":false,"amountCents":50000}),
    );
    let confirm = command(
        "pay",
        "rent",
        1,
        true,
        json!({"op":"confirm","paidOn":DAY,"amountCents":50000,"date":DAY}),
    );
    for (field, value) in [
        ("currency", "USD"),
        ("spaceId", "company"),
        ("accountId", "company:general"),
    ] {
        let mut invalid = confirm.clone();
        invalid[field] = json!(value);
        assert!(apply(&mut db, DAY, invalid, "fail").is_err());
    }
    let s = serde_json::to_value(apply(&mut db, DAY, confirm, "ok").unwrap()).unwrap();
    assert_eq!(cash(&s), 50000);
    assert_eq!(s["plans"][0]["revision"], 2);
    assert_eq!(s["planEntries"].as_array().unwrap().len(), 1);
}

#[test]
fn salary_short_month_price_and_reservations() {
    let mut db = start();
    let state = step(
        &mut db,
        "salary",
        "",
        0,
        false,
        json!({"op":"recurring","name":"Sueldo","incoming":true,"date":"2026-01-31","frequency":"monthly","amountCents":20000}),
    );
    assert_eq!(state["forecasts"][1]["dueDate"], "2026-02-28");
    assert_eq!(state["forecasts"][2]["dueDate"], "2026-03-31");
    let confirm =
        json!({"op":"confirm","date":"2026-01-31","paidOn":"2026-02-01","amountCents":19000});
    let s = step(&mut db, "ok", "salary", 1, true, confirm.clone());
    assert_eq!(cash(&s), 119000);
    assert_eq!(s["planEntries"][0]["priceCents"], 20000);
    assert_eq!(s["forecasts"][0]["dueDate"], "2026-02-28");
    assert_eq!(step(&mut db, "ok", "salary", 1, true, confirm.clone()), s);
    assert!(apply(
        &mut db,
        DAY,
        command("race", "salary", 1, true, confirm),
        "race"
    )
    .is_err());
    let pause = step(
        &mut db,
        "p",
        "salary",
        2,
        false,
        json!({"op":"pause","paused":true}),
    );
    assert_eq!(pause["forecasts"], json!([]));
    step(
        &mut db,
        "goal",
        "",
        0,
        false,
        json!({"op":"goal","name":"Viaje","amountCents":80000}),
    );
    let s = step(
        &mut db,
        "add",
        "goal",
        1,
        false,
        json!({"op":"reserve","paidOn":DAY,"amountCents":50000,"release":false}),
    );
    assert_eq!(cash(&s), 119000);
    assert_eq!(s["plans"][1]["remainingCents"], 30000);
    assert_eq!(s["monthly"][0]["incomeCents"], 19000);
    validate_snapshot(&db).unwrap();
}
#[test]
fn purchase_then_partial_payment_then_refund_and_undo() {
    let mut db = start();
    step(
        &mut db,
        "card",
        "",
        0,
        false,
        json!({"op":"card","name":"Banco","closeDay":25,"dueDay":3,"amountCents":50000}),
    );
    let s = step(
        &mut db,
        "book",
        "card",
        1,
        false,
        json!({"op":"purchase","name":"Libro","installments":3,"paidOn":"2026-03-26","amountCents":10001,"categoryId":"personal:work"}),
    );
    assert_eq!(cash(&s), 100000);
    assert_eq!(s["monthly"][0]["expenseCents"], 10001);
    assert_eq!(s["forecasts"][0]["closeOn"], "2026-04-25");
    assert_eq!(s["forecasts"][0]["dueDate"], "2026-05-03");
    assert_eq!(s["forecasts"][2]["amountCents"], 3333);
    let s = step(
        &mut db,
        "pay",
        "card",
        2,
        true,
        json!({"op":"pay","amountCents":2000,"paidOn":DAY}),
    );
    assert_eq!(s["forecasts"][0]["amountCents"], 1334);
    assert_eq!(cash(&s), 98000);
    assert_eq!(s["monthly"].as_array().unwrap().len(), 1);
    let refund = json!({"op":"refund","sourceId":"book","paidOn":DAY,"amountCents":10001});
    let reversed = step(&mut db, "refund", "card", 3, false, refund.clone());
    assert_eq!(reversed["plans"][0]["remainingCents"], -2000);
    assert_eq!(reversed["monthly"][1]["expenseCents"], -10001);
    assert!(apply(
        &mut db,
        DAY,
        command("again", "card", 4, false, refund),
        "again"
    )
    .is_err());
    let undone = step(&mut db, "undo", "card", 4, false, json!({"op":"undo"}));
    assert_eq!(undone["forecasts"], s["forecasts"]);
    assert_eq!(undone["monthly"], s["monthly"]);
    validate_snapshot(&db).unwrap();
}
#[test]
fn principal_is_separate_from_interest_and_other_participants() {
    let mut db = start();
    step(
        &mut db,
        "loan",
        "",
        0,
        true,
        json!({"op":"loan","name":"Equipo","person":"Ana","incoming":true,"amountCents":30000,"paidOn":"2026-04-01","date":DAY,"installments":3}),
    );
    let s = step(
        &mut db,
        "part",
        "loan",
        1,
        true,
        json!({"op":"pay","paidOn":DAY,"amountCents":5000,"interestCents":500}),
    );
    assert_eq!(cash(&s), 124500);
    assert_eq!(s["monthly"][0]["expenseCents"], 500);
    let shared = json!({"op":"shared","person":"Leo","name":"Cena","amountCents":3000,"paidOn":DAY,"date":DAY,
      "shares":[{"name":"Yo","amountCents":1200},{"name":"Leo","amountCents":800},{"name":"Luz","amountCents":1000}]});
    let s = step(&mut db, "dinner", "", 0, false, shared);
    assert_eq!(s["plans"][1]["remainingCents"], 1200);
    assert_eq!(cash(&s), 124500);
    let s = step(
        &mut db,
        "luz",
        "dinner",
        1,
        false,
        json!({"op":"pay","party":"Luz","paidOn":DAY,"amountCents":1000}),
    );
    assert_eq!(cash(&s), 124500);
    let s = step(
        &mut db,
        "mine",
        "dinner",
        2,
        true,
        json!({"op":"pay","party":"Yo","paidOn":DAY,"amountCents":1000}),
    );
    assert_eq!(cash(&s), 123500);
    assert_eq!(s["plans"][1]["remainingCents"], 200);
    assert_eq!(s["monthly"][0]["expenseCents"], 1700);
    assert!(apply(
        &mut db,
        DAY,
        command(
            "over",
            "dinner",
            3,
            true,
            json!({"op":"pay","party":"Yo","paidOn":DAY,"amountCents":201})
        ),
        "over"
    )
    .is_err());
}
