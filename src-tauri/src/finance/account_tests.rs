use super::*;

#[test]
fn builtin_spaces_keep_their_services_and_cannot_be_archived_after_renaming() {
    let mut db = Connection::open_in_memory().unwrap();
    let before = serde_json::to_value(read(&mut db, "2026-05-11").unwrap()).unwrap();
    let mut op = serde_json::json!({"type":"editFinanceEntity","entity":"space","entityId":"company","name":"Estudio Sur","archived":false});
    let after =
        serde_json::to_value(apply(&mut db, "2026-05-11", op.clone(), "rename").unwrap()).unwrap();
    assert!(after["spaces"]
        .as_array()
        .unwrap()
        .iter()
        .any(|r| r["id"] == "company" && r["name"] == "Estudio Sur"));
    for section in [
        "services",
        "accounts",
        "installments",
        "incomes",
        "expenses",
        "monthly",
    ] {
        assert_eq!(before[section], after[section])
    }
    op["archived"] = serde_json::json!(true);
    assert!(apply(&mut db, "2026-05-11", op, "archive").is_err());
    validate_snapshot(&db).unwrap();
}
use serde_json::json;

const DAY: &str = "2026-05-11";
fn state(db: &mut Connection) -> Value {
    serde_json::to_value(read(db, DAY).unwrap()).unwrap()
}
fn submit(db: &mut Connection, request: &str, action: Value) -> Value {
    serde_json::to_value(apply(db, DAY, action, request).unwrap()).unwrap()
}
fn get<'a>(v: &'a Value, list: &str, id: &str) -> &'a Value {
    v[list]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == id)
        .unwrap()
}
fn balance(v: &Value, id: &str) -> Value {
    get(v, "accounts", id)["balanceCents"].clone()
}
fn opening(id: &str, cents: i64) -> Value {
    json!({"type":"setOpening","spaceId":"personal","currency":"ARS","accountId":id,"openingOn":"2026-04-30","openingCents":cents})
}
fn transfer() -> Value {
    json!({"type":"createTransfer","id":"move","spaceId":"personal","accountId":"personal:general","destinationAccountId":"bank","amountCents":5000000,"currency":"ARS","paidOn":DAY,"description":"Entre cuentas"})
}
fn bank(db: &mut Connection) {
    submit(
        db,
        "bank",
        json!({"type":"createAccount","spaceId":"personal","id":"bank","currency":"ARS","kind":"bank","name":"Banco"}),
    );
    submit(db, "open", opening("personal:general", 33602000));
    submit(db, "open-bank", opening("bank", 0));
}
#[test]
fn balances_use_end_of_day_without_mixing_currency_activity_or_profit() {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, DAY).unwrap();
    assert!(balance(&state(&mut db), "personal:general").is_null());
    bank(&mut db);
    for (id, kind, paid, amount) in [
        ("salary", "createIncome", DAY, 85000000),
        ("rent", "createExpense", DAY, 34070000),
        ("past", "createIncome", "2026-04-30", 37000),
    ] {
        submit(
            &mut db,
            id,
            json!({"type":kind,"id":id,"description":id,"paidOn":paid,"amountCents":amount,"spaceId":"personal","accountId":"personal:general","currency":"ARS","categoryId":"personal:work"}),
        );
    }
    let data = state(&mut db);
    assert_eq!(balance(&data, "personal:general"), 84532000);
    assert_eq!(balance(&data, "bank"), 0);
    assert_eq!(data["monthly"][0]["incomeCents"], 37000);
    assert_eq!(data["monthly"][1]["incomeCents"], 85000000);
    assert_eq!(data["monthly"][1]["expenseCents"], 34070000);
    assert!(data["incomes"][1]["customerId"].is_null());
    assert_eq!(data["incomes"][1]["firstShareCents"], 0);
    let past = serde_json::to_value(read(&mut db, "2026-04-29").unwrap()).unwrap();
    assert!(balance(&past, "personal:general").is_null());
    let mut moved = submit(&mut db, "move", transfer());
    assert_eq!(balance(&moved, "personal:general"), 79532000);
    assert_eq!(balance(&moved, "bank"), 5000000);
    assert_eq!(moved["monthly"], data["monthly"]);
    assert_eq!(submit(&mut db, "move", transfer()), moved);
    assert_eq!(submit(&mut db, "same", transfer()), moved);
    for (key, value) in [
        ("currency", "USD"),
        ("destinationAccountId", "company:general"),
        ("destinationAccountId", "personal:general"),
    ] {
        let mut bad = transfer();
        bad["id"] = json!("other");
        bad[key] = json!(value);
        assert!(apply(&mut db, DAY, bad, "bad").is_err());
    }
    assert!(apply(&mut db, DAY, opening("bank", 90), "replace").is_err());
    assert_eq!(state(&mut db), moved);
    moved = submit(
        &mut db,
        "undo",
        json!({"type":"deleteTransfer","transferId":"move"}),
    );
    assert_eq!(moved["accounts"], data["accounts"]);
    assert_eq!(moved["transfers"], json!([]));
    let mut revise = opening("bank", -1000);
    revise["previous"] = json!({"on":"2026-04-30","cents":0});
    let corrected = submit(&mut db, "correct", revise.clone());
    assert_eq!(balance(&corrected, "bank"), -1000);
    assert_eq!(corrected["monthly"], data["monthly"]);
    assert!(apply(&mut db, DAY, revise, "stale-opening").is_err());
    let reviewed = json!({"paidOn":DAY,"amountCents":34070000,"description":"rent"});
    let edit = json!({"type":"updateExpense","expenseId":"rent","paidOn":DAY,"amountCents":35000000,"description":"rent","reviewed":reviewed});
    let edited = submit(&mut db, "edit", edit.clone());
    assert_eq!(submit(&mut db, "edit", edit), edited);
    assert!(apply(
        &mut db,
        DAY,
        json!({"type":"deleteExpense","expenseId":"rent","reviewed":reviewed}),
        "stale-delete"
    )
    .is_err());
    assert_eq!(state(&mut db), edited);
}

#[test]
fn transfer_receipt_and_balances_rollback_and_two_writers_post_only_once() {
    use std::{
        sync::Barrier,
        time::{SystemTime, UNIX_EPOCH},
    };
    let file = std::env::temp_dir().join(format!(
        "pulso-transfer-{}-{}.sqlite3",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let mut db = Connection::open(&file).unwrap();
    bank(&mut db);
    let before = state(&mut db);
    db.execute_batch("CREATE TEMP TRIGGER fail_after_transfer BEFORE INSERT ON finance_requests BEGIN SELECT RAISE(ABORT,'simulated interruption'); END;").unwrap();
    assert!(apply(&mut db, DAY, transfer(), "a")
        .err()
        .unwrap()
        .contains("simulated interruption"));
    assert_eq!(state(&mut db), before);
    db.execute_batch("DROP TRIGGER fail_after_transfer")
        .unwrap();
    drop(db);
    let gate = Barrier::new(2);
    std::thread::scope(|scope| {
        for id in ["a", "b"] {
            let path = &file;
            let gate = &gate;
            scope.spawn(move || {
                let mut db = Connection::open(path).unwrap();
                gate.wait();
                submit(&mut db, id, transfer());
            });
        }
    });
    let mut db = Connection::open(&file).unwrap();
    let after = state(&mut db);
    assert_eq!(after["transfers"].as_array().unwrap().len(), 1);
    assert_eq!(balance(&after, "bank"), 5000000);
    assert_eq!(balance(&after, "personal:general"), 28602000);
    let mut changed = transfer();
    changed["amountCents"] = json!(10);
    assert!(apply(&mut db, DAY, changed.clone(), "a").is_err());
    assert!(apply(&mut db, DAY, changed, "c").is_err());
    assert_eq!(state(&mut db), after);
    drop(db);
    std::fs::remove_file(file).unwrap();
}

#[test]
fn meridiano_links_once_and_protects_full_applications() {
    let mut db = Connection::open_in_memory().unwrap();
    let before = submit(
        &mut db,
        "receipt",
        json!({"type":"createIncome","id":"paid","spaceId":"company","currency":"ARS","accountId":"company:general","customerId":"meridiano","serviceId":"meridiano","description":"Transferencia recibida","amountCents":10000,"paidOn":"2026-05-03"}),
    );
    let mut action =
        json!({"type":"collect","installmentId":"meridiano:2026-04","paidOn":"2026-05-03"});
    assert!(apply(&mut db, DAY, action.clone(), "duplicate").is_err());
    action["incomeId"] = json!("paid");
    let after = submit(&mut db, "link", action.clone());
    assert_eq!(submit(&mut db, "repeat", action.clone()), after);
    assert_eq!(after["monthly"], before["monthly"]);
    assert_eq!(after["incomes"].as_array().unwrap().len(), 2);
    let receipt = get(&after, "incomes", "paid");
    assert_eq!(receipt["appliedCents"], 10000);
    assert_eq!(receipt["recoveredCents"], 6000);
    assert_eq!(receipt["firstShareCents"], 2000);
    assert_eq!(receipt["secondShareCents"], 2000);
    action["installmentId"] = json!("meridiano:2026-05");
    assert!(apply(&mut db, DAY, action, "again").is_err());
    assert!(apply(&mut db,DAY,json!({"type":"collect","installmentId":"meridiano:2026-05","expectedAmountCents":9900,"paidOn":DAY}),"stale").is_err());
    assert!(apply(&mut db,DAY,json!({"type":"updateIncome","incomeId":"norte-advance","amountCents":10000,"description":"Adelanto","paidOn":"2026-02-03"}),"edit").is_err());
    assert_eq!(state(&mut db), after);
    let unlinked = submit(
        &mut db,
        "unlink",
        json!({"type":"unlinkIncome","incomeId":"paid","installmentIds":["meridiano:2026-04"]}),
    );
    assert_eq!(unlinked, before);
}

#[test]
fn cross_space_and_archived_destinations_are_rejected_and_operating_costs_never_become_advances() {
    let mut db = Connection::open_in_memory().unwrap();
    bank(&mut db);
    submit(
        &mut db,
        "other",
        json!({"type":"createSpace","id":"other","name":"Estudio","currency":"USD"}),
    );
    submit(
        &mut db,
        "other-bank",
        json!({"type":"createAccount","spaceId":"other","kind":"bank","currency":"USD","id":"other-bank","name":"Banco"}),
    );
    submit(
        &mut db,
        "usd",
        json!({"type":"createIncome","spaceId":"other","currency":"USD","accountId":"other-bank","id":"usd","description":"Trabajo","paidOn":DAY,"amountCents":9999999}),
    );
    let mut op = json!({"type":"createExpense","id":"op","description":"Operativo","paidOn":"2026-04-01","spaceId":"company","currency":"ARS","treatment":"operating","accountId":"company:general","amountCents":99999});
    submit(&mut db, "op", op.clone());
    let paid = submit(
        &mut db,
        "paid",
        json!({"type":"collect","installmentId":"meridiano:2026-04","paidOn":"2026-05-03"}),
    );
    assert_eq!(get(&paid, "expenses", "op")["recoveredCents"], 0);
    assert_eq!(get(&paid, "incomes", "usd")["secondShareCents"], 0);
    assert_eq!(
        get(&paid, "incomes", "collection:meridiano:2026-04")["secondShareCents"],
        2000
    );
    op["id"] = json!("bad");
    op["categoryId"] = json!("personal:food");
    assert!(apply(&mut db, DAY, op.clone(), "bad").is_err());
    op["spaceId"] = json!("personal");
    op["accountId"] = json!("bank");
    let archived = submit(
        &mut db,
        "archive",
        json!({"type":"editFinanceEntity","entity":"account","entityId":"bank","name":"Banco","archived":true}),
    );
    assert!(apply(&mut db, DAY, op, "bad").is_err());
    assert_eq!(state(&mut db), archived);
    db.execute(
        "UPDATE finance_expenses SET category_id='personal:food' WHERE id='op'",
        [],
    )
    .unwrap();
    assert!(validate_snapshot(&db).is_err());
}

#[test]
fn failed_upgrade_rolls_back_all_schema_changes_and_legacy_discrepancies_remain_visible() {
    let mut db = Connection::open_in_memory().unwrap();
    db.execute_batch(include_str!("schema.sql")).unwrap();
    db.execute("INSERT INTO finance_meta VALUES(1,1)", [])
        .unwrap();
    for ddl in [
        include_str!("initial.sql"),
        include_str!("collection_modes.sql"),
        include_str!("services.sql"),
        include_str!("domain_tracking.sql"),
    ] {
        db.execute_batch(ddl).unwrap();
    }
    schedule::seed(&db, dates::parse(DAY).unwrap()).unwrap();
    db.execute("UPDATE finance_incomes SET amount_cents=10000,paid_on='2026-02-30' WHERE id='norte-advance'",[]).unwrap();
    assert!(read(&mut db, DAY).is_err());
    assert_eq!(
        db.query_row("SELECT version FROM finance_meta", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        5
    );
    assert!(!db
        .prepare("SELECT 1 FROM sqlite_schema WHERE name='finance_accounts'")
        .unwrap()
        .exists([])
        .unwrap());
    db.execute(
        "UPDATE finance_incomes SET paid_on='2026-02-03' WHERE id='norte-advance'",
        [],
    )
    .unwrap();
    let migrated = state(&mut db);
    let receipt = get(&migrated, "incomes", "norte-advance");
    assert_eq!(receipt["amountCents"], 10000);
    assert_eq!(receipt["appliedCents"], 5000000);
    assert_eq!(state(&mut db), migrated);
}

#[test]
fn later_debits_and_renewals_prevent_rewinding_existing_cycles() {
    let mut db = Connection::open_in_memory().unwrap();
    for (n, due) in ["2026-05-11", "2026-06-11"].iter().enumerate() {
        submit(
            &mut db,
            &format!("sub-{n}"),
            json!({"type":"paySubscription","subscriptionId":"sub-nube","dueDate":due,"paidOn":DAY,"amountCents":1050000}),
        );
    }
    for (n, (due, next)) in [("2026-05-12", "2027-05-12"), ("2027-05-12", "2028-05-12")]
        .iter()
        .enumerate()
    {
        submit(
            &mut db,
            &format!("renew-{n}"),
            json!({"type":"renew","domainId":"domain-norte","dueDate":due,"nextDate":next,"periodMonths":12,"paidOn":DAY,"amountCents":1000}),
        );
    }
    let before = state(&mut db);
    for action in [
        json!({"type":"deleteSubscription","subscriptionId":"sub-nube"}),
        json!({"type":"deletePersonalPayment","paymentId":"debit:sub-nube:2026-05-11"}),
        json!({"type":"deleteExpense","expenseId":"renewal:domain-norte:2026-05-12"}),
    ] {
        assert!(apply(&mut db, DAY, action, "earlier").is_err());
        assert_eq!(before, state(&mut db));
    }
}

#[test]
fn v6_snapshot_and_classification_edits_preserve_money_and_detect_races() {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, DAY).unwrap();
    bank(&mut db);
    let expense = json!({"type":"createExpense","id":"food","accountId":"bank","description":"Compra","paidOn":DAY,"amountCents":1105,"spaceId":"personal","currency":"ARS","treatment":"operating"});
    submit(&mut db, "food", expense);
    db.execute_batch(
        "ALTER TABLE finance_expenses DROP COLUMN provider;
        ALTER TABLE finance_expenses DROP COLUMN payment_method;
        ALTER TABLE finance_incomes DROP COLUMN payment_method;
        ALTER TABLE finance_meta DROP COLUMN legacy_distribution;
        ALTER TABLE finance_initial_incomes DROP COLUMN unassigned_cents;
        UPDATE finance_meta SET version=6",
    )
    .unwrap();
    validate_snapshot(&db).unwrap();
    initialize_empty(&mut db, DAY).unwrap();
    let before = state(&mut db);
    let action = json!({"type":"updateExpense","expenseId":"food","description":"Compra","paidOn":DAY,"amountCents":1105,
        "reviewed":{"description":"Compra","paidOn":DAY,"amountCents":1105,"classification":{}},
        "classification":{"paymentMethod":"Débito","provider":"Mercado"}});
    let after = submit(&mut db, "details", action.clone());
    assert_eq!(get(&after, "expenses", "food")["provider"], "Mercado");
    assert_eq!(before["available"], after["available"]);
    assert_eq!(before["monthly"], after["monthly"]);
    assert!(apply(&mut db, DAY, action, "stale").is_err());
    validate_snapshot(&db).unwrap();
}

#[test]
fn income_method_is_reviewed_and_does_not_change_a_link_or_silently_overwrite() {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, DAY).unwrap();
    let before = submit(
        &mut db,
        "salary",
        json!({"type":"createIncome","id":"salary","accountId":"personal:general","description":"Sueldo","paidOn":DAY,"amountCents":10005,"spaceId":"personal","currency":"ARS","classification":{"paymentMethod":"Depósito"}}),
    );
    let edit = json!({"type":"updateIncome","incomeId":"salary","description":"Sueldo","paidOn":DAY,"amountCents":10005,"reviewed":{"description":"Sueldo","paidOn":DAY,"amountCents":10005,"classification":{"paymentMethod":"Depósito"}},"classification":{"categoryId":"personal:work","paymentMethod":"Banco"}});
    let after = submit(&mut db, "correct", edit.clone());
    assert_eq!(before["monthly"], after["monthly"]);
    assert_eq!(get(&after, "incomes", "salary")["paymentMethod"], "Banco");
    assert!(apply(&mut db, DAY, edit, "outdated").is_err());
    let invalid = json!({"type":"createExpense","id":"bad","accountId":"personal:general","description":"Compra","paidOn":DAY,"amountCents":10005,"spaceId":"personal","currency":"ARS","classification":{"categoryId":"company:services","provider":"Comercio"}});
    assert!(apply(&mut db, DAY, invalid, "invalid").is_err());
    assert_eq!(state(&mut db)["expenses"], after["expenses"]);
}
