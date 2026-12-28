use super::*;
use serde_json::json;

const TODAY: &str = "2026-05-11";
fn empty() -> Connection {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, TODAY).unwrap();
    db
}
fn submit(db: &mut Connection, id: &str, action: Value) -> Value {
    serde_json::to_value(apply(db, TODAY, action, id).unwrap()).unwrap()
}
fn income(id: &str, paid: &str, amount: i64) -> Value {
    json!({"type":"createIncome","spaceId":"company","currency":"ARS","accountId":"company:general","id":id,"description":id,"paidOn":paid,"amountCents":amount})
}
fn settle(id: &str, amount: i64, parts: Value) -> Value {
    json!({"type":"settle","spaceId":"company","currency":"ARS","accountId":"company:general","id":id,"paidOn":TODAY,"amountCents":amount,"parts":parts})
}
fn rule(day: &str, shares: Value) -> Value {
    json!({"type":"createRule","spaceId":"company","currency":"ARS","recovery":"oldest","effectiveOn":day,"participants":shares})
}
fn row<'a>(data: &'a Value, section: &str, id: &str) -> &'a Value {
    data[section]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["id"] == id)
        .unwrap()
}

#[test]
fn revising_old_coverage_conserves_the_payment_id_and_exposes_both_balances() {
    let mut db = Connection::open_in_memory().unwrap();
    let old = serde_json::to_value(read(&mut db, TODAY).unwrap()).unwrap();
    let previous = row(&old, "incomes", "norte-advance");
    let action = json!({"type":"updateIncome","incomeId":"norte-advance","amountCents":10000,"description":"Cobro corregido","paidOn":"2026-02-03",
 "reviewed":{"amountCents":5000000,"appliedCents":5000000,"paidOn":"2026-02-03","description":previous["description"]},
 "applications":[{"installmentId":"norte:2026-02","amountCents":10000,"expectedRemainingCents":0},{"installmentId":"norte:2026-03","amountCents":0,"expectedRemainingCents":0}]});
    let result = submit(&mut db, "revised", action.clone());
    assert!(apply(&mut db, TODAY, action, "race").is_err());
    assert_eq!(
        row(&result, "incomes", "norte-advance")["appliedCents"],
        10000
    );
    assert_eq!(
        row(&result, "installments", "norte:2026-02")["remainingCents"],
        2490000
    );
    assert_eq!(
        row(&result, "installments", "norte:2026-03")["remainingCents"],
        2500000
    );
    validate_snapshot(&db).unwrap();
}

#[test]
fn scope_recovery_order_direct_projects_and_stale_links() {
    let mut db = empty();
    service_tests::add_projects(&db, 1);
    submit(
        &mut db,
        "space",
        json!({"type":"createSpace","id":"studio","name":"Estudio","currency":"USD"}),
    );
    for (id, person) in [("first", "A"), ("second", "B")] {
        submit(
            &mut db,
            id,
            json!({"type":"createExpense","spaceId":"studio","id":id,"currency":"USD","description":"Servicio","cost":{"payer":person},"treatment":"advance","paidOn":"2026-05-03","amountCents":1000}),
        );
    }
    let change = json!({"type":"updateExpense","expenseId":"first","description":"Servicio","paidOn":"2026-05-03","amountCents":1000,"assignment":{"previous":null,"projectId":"p"}});
    let after = submit(&mut db, "assign", change.clone());
    assert_eq!(row(&after, "expenses", "first")["projectId"], "p");
    assert!(apply(&mut db, TODAY, change, "stale").is_err());
    for (id, day, order) in [("r1", "2026-05-02", "newest"), ("r2", "2026-05-04", "none")] {
        submit(
            &mut db,
            id,
            json!({"type":"createRule","spaceId":"studio","currency":"USD","effectiveOn":day,"recovery":order,"participants":[]}),
        );
    }
    submit(&mut db, "different", income("different", TODAY, 101));
    for (id, day) in [
        ("too-early", "2026-05-02"),
        ("right", "2026-05-03"),
        ("disabled", "2026-05-04"),
    ] {
        submit(
            &mut db,
            id,
            json!({"type":"createIncome","spaceId":"studio","id":id,"accountId":"studio:general","currency":"USD","paidOn":day,"description":id,"amountCents":701,"projectId":"p"}),
        );
    }
    let d = serde_json::to_value(read(&mut db, TODAY).unwrap()).unwrap();
    assert_eq!(row(&d, "expenses", "first")["recoveredCents"], 0);
    assert_eq!(row(&d, "expenses", "second")["recoveredCents"], 701);
    assert_eq!(row(&d, "incomes", "right")["projectId"], "p");
    assert_eq!(row(&d, "incomes", "right")["allocations"][0]["person"], "B");
    assert_eq!(row(&d, "incomes", "disabled")["allocations"], json!([]));
    assert_eq!(row(&d, "incomes", "different")["recoveredCents"], 0);
    validate_snapshot(&db).unwrap();
}

#[test]
fn new_renewals_require_a_name_and_do_not_duplicate_on_retry() {
    let mut db = empty();
    submit(
        &mut db,
        "domain",
        json!({"type":"createDomain","id":"site","name":"sitio.example","dueDate":TODAY,"periodMonths":12,"clientPays":false}),
    );
    let mut renew = json!({"type":"renew","domainId":"site","dueDate":TODAY,"nextDate":"2027-05-11","periodMonths":12,"paidOn":TODAY,"amountCents":3000});
    assert!(apply(&mut db, TODAY, renew.clone(), "missing").is_err());
    renew["payer"] = json!("Luz");
    let posted = submit(&mut db, "renew", renew.clone());
    assert_eq!(submit(&mut db, "retry", renew.clone()), posted);
    renew["payer"] = json!("Otra");
    assert!(apply(&mut db, TODAY, renew, "changed").is_err());
    assert_eq!(posted["expenses"][0]["advancedBy"], "Luz");
    assert_eq!(posted["expenses"].as_array().unwrap().len(), 1);
    validate_snapshot(&db).unwrap();
}

#[test]
fn fresh_and_personal_only_ledgers_reimburse_in_order_without_implied_partners() {
    for migrate_personal in [false, true] {
        let mut db = empty();
        if migrate_personal {
            let mut payment = income("personal", "2026-05-01", 321);
            payment["spaceId"] = json!("personal");
            payment["accountId"] = json!("personal:general");
            submit(&mut db, "personal", payment);
            db.execute_batch(
                "ALTER TABLE finance_meta DROP COLUMN legacy_distribution;
                ALTER TABLE finance_initial_incomes DROP COLUMN unassigned_cents;
                UPDATE finance_meta SET version=10;",
            )
            .unwrap();
        }
        let mut cost = json!({"type":"createExpense","id":"a","description":"Viaje","paidOn":"2026-05-02","amountCents":4000,"spaceId":"company","currency":"ARS","treatment":"advance"});
        assert!(apply(&mut db, TODAY, cost.clone(), "missing").is_err());
        cost["cost"] = json!({"payer":"Vera"});
        submit(&mut db, "a", cost.clone());
        cost["id"] = json!("b");
        cost["amountCents"] = json!(2000);
        cost["paidOn"] = json!("2026-05-03");
        cost["cost"]["payer"] = json!("Leo");
        submit(&mut db, "b", cost);
        let d = submit(&mut db, "sale", income("sale", "2026-05-04", 10001));
        assert_eq!(d["legacyDistribution"], false);
        let sale = row(&d, "incomes", "sale");
        assert_eq!(
            sale["allocations"],
            json!([
                {"person":"Vera","amountCents":4000,"expenseId":"a"},
                {"person":"Leo","amountCents":2000,"expenseId":"b"}
            ])
        );
        assert_eq!(sale["recoveredCents"], 6000);
        assert_eq!(sale["firstShareCents"], 0);
        assert_eq!(sale["secondShareCents"], 0);
        submit(
            &mut db,
            "rule",
            rule(
                "2026-05-05",
                json!([{"name":"Luz","points":5000},{"name":"Sol","points":5000}]),
            ),
        );
        submit(&mut db, "x", income("x", "2026-05-06", 101));
        let data = submit(&mut db, "y", income("y", "2026-05-07", 101));
        assert_eq!(row(&data, "incomes", "sale"), sale);
        assert_eq!(
            row(&data, "incomes", "x")["allocations"][0]["amountCents"],
            51
        );
        assert_eq!(
            row(&data, "incomes", "y")["allocations"][0]["amountCents"],
            50
        );
        validate_snapshot(&db).unwrap();
        assert_eq!(
            serde_json::to_value(read(&mut db, TODAY).unwrap()).unwrap(),
            data
        );
    }
}

#[test]
fn historical_payout_keys_survive_upgrade_retries_and_reopening() {
    let mut db = Connection::open_in_memory().unwrap();
    let [first, second] = legacy::ORIGINAL_KEYS;
    db.execute_batch(include_str!("schema.sql")).unwrap();
    db.execute_batch(
        "INSERT INTO finance_meta VALUES (1,1);
        INSERT INTO finance_expenses(id,description,paid_on,amount_cents)
        VALUES ('advance','Materiales','2026-05-01',6000)",
    )
    .unwrap();
    for sql in [
        include_str!("initial.sql"),
        include_str!("collection_modes.sql"),
        include_str!("services.sql"),
        include_str!("domain_tracking.sql"),
    ] {
        db.execute_batch(sql).unwrap();
    }
    db.execute_batch(&include_str!("accounts.sql").replace("Participante A", first))
        .unwrap();
    db.execute(
        "UPDATE finance_accounts SET opening_on='2026-04-30', opening_cents=0
         WHERE id='company:general'",
        [],
    )
    .unwrap();
    let changes = db.total_changes();
    validate_snapshot(&db).unwrap();
    assert_eq!(db.total_changes(), changes);
    let state = submit(&mut db, "sale", income("sale", "2026-05-02", 10001));
    assert_eq!(state["legacyParticipants"], json!([first, second]));
    assert_eq!(state["expenses"][0]["advancedBy"], first);
    let allocations = &state["incomes"][0]["allocations"];
    assert_eq!(allocations[0]["person"], first);
    assert_eq!(allocations[0]["amountCents"], 6000);
    assert_eq!(allocations[1]["person"], first);
    assert_eq!(allocations[1]["amountCents"], 2001);
    assert_eq!(allocations[2]["person"], second);
    assert_eq!(allocations[2]["amountCents"], 2000);
    for (id, person, amount) in [("one", first, 8001), ("two", second, 2000)] {
        let payout = json!({"type":"createPayout","id":id,"person":person,
            "spaceId":"company","currency":"ARS","accountId":"company:general",
            "amountCents":amount,"paidOn":TODAY});
        let paid = submit(&mut db, id, payout.clone());
        assert_eq!(paid, submit(&mut db, id, payout));
    }
    let final_state = submit(&mut db, "next", income("next", TODAY, 101));
    assert_eq!(final_state["payouts"].as_array().unwrap().len(), 2);
    assert_eq!(row(&final_state, "incomes", "next")["firstShareCents"], 50);
    assert_eq!(row(&final_state, "incomes", "next")["secondShareCents"], 51);
    assert_eq!(
        row(&final_state, "accounts", "company:general")["balanceCents"],
        101
    );
    validate_snapshot(&db).unwrap();
    assert_eq!(
        serde_json::to_value(read(&mut db, TODAY).unwrap()).unwrap(),
        final_state
    );
}

#[test]
fn one_receipt_recovery_profit_real_payment_and_corrections() {
    let mut db = empty();
    db.execute("UPDATE finance_meta SET legacy_distribution=1", [])
        .unwrap();
    submit(
        &mut db,
        "opening",
        json!({"type":"setOpening","spaceId":"company","currency":"ARS","accountId":"company:general","openingOn":"2026-04-30","openingCents":0}),
    );
    submit(
        &mut db,
        "cost",
        json!({"type":"createExpense","id":"cost","paidOn":"2026-05-02","amountCents":6000,"description":"Adelanto"}),
    );
    let d = submit(&mut db, "in", income("sale", "2026-05-03", 10000));
    let i = &d["incomes"][0];
    assert_eq!(i["recoveredCents"], 6000);
    assert_eq!(i["firstShareCents"], 2000);
    assert_eq!(i["secondShareCents"], 2000);
    assert_eq!(d["incomes"].as_array().unwrap().len(), 1);
    assert_eq!(
        row(&d, "accounts", "company:general")["balanceCents"],
        10000
    );
    let payment = json!({"type":"createPayout","id":"paid","person":"Participante A","spaceId":"company","currency":"ARS","accountId":"company:general","amountCents":8000,"paidOn":TODAY});
    let paid = submit(&mut db, "pay", payment.clone());
    assert_eq!(paid, submit(&mut db, "pay-again", payment));
    assert_eq!(
        row(&paid, "accounts", "company:general")["balanceCents"],
        2000
    );
    assert_eq!(paid["monthly"], d["monthly"]);
    let correction = json!({"type":"updateIncome","incomeId":"sale","description":"Rectificación","paidOn":"2026-05-01","amountCents":9001});
    assert!(apply(&mut db, TODAY, correction.clone(), "fail").is_err());
    submit(
        &mut db,
        "undo",
        json!({"type":"deletePayout","payoutId":"paid"}),
    );
    let fixed = submit(&mut db, "correct", correction);
    assert_eq!(fixed["expenses"][0]["recoveredCents"], 0);
    assert_eq!(fixed["incomes"][0]["firstShareCents"], 4501);
    let next = submit(
        &mut db,
        "correct-cost",
        json!({"type":"updateExpense","expenseId":"cost","description":"Adelanto","amountCents":5501,"paidOn":"2026-05-01"}),
    );
    assert_eq!(next["incomes"][0]["recoveredCents"], 5501);
    assert_eq!(next["incomes"][0]["firstShareCents"], 1750);
    validate_snapshot(&db).unwrap();
}

#[test]
fn partial_payments_preserve_old_links_and_pause_then_reopen_after_void() {
    let mut db = Connection::open_in_memory().unwrap();
    let mut old = income("prior", TODAY, 12500);
    old["serviceId"] = json!("meridiano");
    let original = submit(&mut db, "manual", old);
    let mut s = settle(
        "applied",
        12500,
        json!([
 {"installmentId":"meridiano:2026-04","amountCents":4000,"expectedRemainingCents":10000},
 {"installmentId":"meridiano:2026-05","amountCents":8000,"expectedRemainingCents":10000},
 {"installmentId":"meridiano:2026-06","amountCents":500,"expectedRemainingCents":10000}]),
    );
    assert!(apply(&mut db, TODAY, s.clone(), "duplicate").is_err());
    s["incomeId"] = json!("prior");
    let linked = submit(&mut db, "apply", s.clone());
    assert_eq!(linked, submit(&mut db, "apply", s.clone()));
    assert_eq!(linked["monthly"], original["monthly"]);
    assert_eq!(row(&linked, "incomes", "prior")["appliedCents"], 12500);
    s["id"] = json!("stale");
    assert!(apply(&mut db, TODAY, s, "old").is_err());
    assert!(apply(
        &mut db,
        TODAY,
        json!({"type":"collect","installmentId":"meridiano:2026-04","paidOn":TODAY}),
        "full"
    )
    .is_err());
    let paused = submit(
        &mut db,
        "pause",
        json!({"type":"setPaused","serviceId":"meridiano","paused":true}),
    );
    assert_eq!(
        row(&paused, "installments", "meridiano:2026-06")["remainingCents"],
        9500
    );
    let end = submit(
        &mut db,
        "rest",
        settle(
            "finish",
            6000,
            json!([{"installmentId":"meridiano:2026-04","amountCents":6000,"expectedRemainingCents":6000}]),
        ),
    );
    assert_eq!(
        row(&end, "installments", "meridiano:2026-04")["incomeId"],
        "finish"
    );
    let undo = submit(
        &mut db,
        "cancel",
        json!({"type":"deleteIncome","incomeId":"prior"}),
    );
    assert_eq!(
        row(&undo, "installments", "meridiano:2026-04")["remainingCents"],
        4000
    );
    assert_eq!(
        row(&undo, "installments", "meridiano:2026-05")["remainingCents"],
        10000
    );
    assert_eq!(
        row(&undo, "incomes", "norte-advance"),
        row(&original, "incomes", "norte-advance")
    );
    validate_snapshot(&db).unwrap();
}

#[test]
fn rules_preserve_old_receipts_alternate_ties_and_allow_no_partners() {
    let mut db = empty();
    let original = submit(&mut db, "first", income("first", "2026-05-01", 101));
    let both = json!([{"name":"Ana","points":5000},{"name":"Luis","points":5000}]);
    assert!(apply(&mut db, TODAY, rule("2026-05-01", both.clone()), "past").is_err());
    assert!(apply(
        &mut db,
        TODAY,
        rule("2026-05-02", json!([{"name":"Ana","points":4999}])),
        "invalid"
    )
    .is_err());
    submit(&mut db, "rule", rule("2026-05-02", both));
    submit(
        &mut db,
        "ana",
        json!({"type":"createExpense","id":"ana","paidOn":"2026-05-02","amountCents":400,"description":"Servidor","spaceId":"company","currency":"ARS","treatment":"advance","cost":{"payer":"Ana"}}),
    );
    submit(&mut db, "two", income("second", "2026-05-02", 501));
    submit(&mut db, "three", income("third", "2026-05-02", 101));
    submit(
        &mut db,
        "thirds",
        rule(
            "2026-05-03",
            json!([{"name":"Ana","points":3333},{"name":"Luis","points":3333},{"name":"Noa","points":3334}]),
        ),
    );
    submit(&mut db, "four", income("fourth", "2026-05-03", 100));
    submit(&mut db, "alone", rule("2026-05-04", json!([])));
    let d = submit(&mut db, "five", income("solo", "2026-05-04", 100));
    assert_eq!(d["incomes"][0], original["incomes"][0]);
    let split = &d["incomes"][1]["allocations"];
    assert_eq!(split[0]["amountCents"], 400);
    assert_eq!(split[0]["person"], "Ana");
    assert_eq!(split[1]["amountCents"], 51);
    assert_eq!(d["incomes"][2]["allocations"][1]["amountCents"], 51);
    assert_eq!(d["incomes"][3]["allocations"][2]["amountCents"], 34);
    assert_eq!(d["incomes"][4]["allocations"], json!([]));
    validate_snapshot(&db).unwrap();
}

#[test]
fn reimbursement_and_supplier_balance_do_not_duplicate_or_cross_accounts() {
    let mut db = empty();
    service_tests::add_projects(&db, 1);
    let original = submit(
        &mut db,
        "client",
        json!({"type":"createExpense","id":"shipping","description":"Envío","paidOn":TODAY,"amountCents":3500,"spaceId":"company","currency":"ARS","accountId":"company:general","treatment":"operating","cost":{"projectId":"p","reimburseBy":"Cliente","dueDate":TODAY}}),
    );
    let part = settle(
        "refund",
        3000,
        json!([{"obligationId":"refund:shipping","amountCents":3000,"expectedRemainingCents":3500}]),
    );
    let mut invalid = part.clone();
    invalid["accountId"] = json!("personal:general");
    assert!(apply(&mut db, TODAY, invalid, "bad").is_err());
    let d = submit(&mut db, "apply", part);
    assert_eq!(d["obligations"][0]["remainingCents"], 500);
    assert_eq!(d["incomes"][0]["allocations"], json!([]));
    assert_eq!(d["incomes"][0]["projectId"], "p");
    assert_eq!(
        d["incomes"][0]["customerId"],
        original["customers"][0]["id"]
    );
    assert!(apply(
        &mut db,
        TODAY,
        json!({"type":"deleteExpense","expenseId":"shipping"}),
        "remove"
    )
    .is_err());
    submit(
        &mut db,
        "supplier",
        json!({"type":"createObligation","id":"design","payable":true,"party":"Estudio","projectId":"p","description":"Diseño","dueDate":TODAY,"amountCents":900,"spaceId":"company","currency":"ARS"}),
    );
    let d = submit(
        &mut db,
        "paid",
        settle(
            "paid",
            600,
            json!([{"obligationId":"design","amountCents":600,"expectedRemainingCents":900}]),
        ),
    );
    assert_eq!(row(&d, "obligations", "design")["remainingCents"], 300);
    assert_eq!(row(&d, "expenses", "paid")["provider"], "Estudio");
    let d = submit(
        &mut db,
        "undo",
        json!({"type":"deleteExpense","expenseId":"paid"}),
    );
    assert_eq!(row(&d, "obligations", "design")["remainingCents"], 900);
    validate_snapshot(&db).unwrap();
    db.execute("UPDATE finance_applications SET amount_cents=1000000", [])
        .unwrap();
    assert!(validate_snapshot(&db).is_err());
}
