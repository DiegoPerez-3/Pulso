use super::*;
use serde_json::json;

const DAY: &str = "2026-11-07";

fn fixture() -> Value {
    let expenses:Vec<_>=[6_000_000,3_000_000,5_000_000,1_000_000,3_000_000,2_000_000]
        .iter().enumerate().map(|(i,amount)|json!({"paidOn":format!("2026-09-{:02}",20-i),"description":format!("Gasto {}",i+1),"amountCents":amount,
            "provider":"Proveedor de prueba","category":"Servicios","paymentMethod":"Transferencia","advancedBy":"Participante A"})).collect();
    let incomes:Vec<_>=[5_000_000,5_000_000,2_500_000,2_500_000,1_000_001,1_500_000]
        .iter().enumerate().map(|(i,amount)| {
            let mut row=json!({"customerName":format!("Cliente {}",i+1),"firstPaidOn":"2026-05-03", "amountCents":amount,"monthlyCents":2_500_000,
                "paidThrough":"2026-08","nextDueDate":"2026-10-10","category":"Mantenimiento","description":"Saldo de planilla"});
            if i<2 { row["datePrecision"]=json!("effective"); }
            row
        }).collect();
    json!({"expenses":expenses,"incomes":incomes})
}

fn snapshot(db: &mut Connection) -> Value {
    serde_json::to_value(read(db, DAY).unwrap()).unwrap()
}
fn imported(db: &mut Connection, payload: Value) -> Value {
    serde_json::to_value(import_initial(db, DAY, payload).unwrap()).unwrap()
}
fn record<'a>(data: &'a Value, list: &str, id: &str) -> &'a Value {
    data[list]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["id"] == id)
        .unwrap()
}

#[test]
fn opening_is_frozen_when_rules_and_new_cash_change() {
    let mut db = Connection::open_in_memory().unwrap();
    let before = imported(&mut db, fixture());
    apply(&mut db,DAY,json!({"type":"createRule","effectiveOn":"2026-11-01","spaceId":"company","currency":"ARS","participants":[{"name":"Ana","points":10000}],"recovery":"oldest"}),"rule").unwrap();
    apply(&mut db,DAY,json!({"type":"createIncome","id":"sale","description":"Venta","accountId":"company:general","currency":"ARS","spaceId":"company","amountCents":2500100,"paidOn":DAY}),"sale").unwrap();
    let after = snapshot(&mut db);
    assert_eq!(before["initialImport"], after["initialImport"]);
    for i in before["incomes"].as_array().unwrap() {
        assert_eq!(i, record(&after, "incomes", i["id"].as_str().unwrap()));
    }
    let sale = record(&after, "incomes", "sale");
    assert_eq!(sale["recoveredCents"], 2499999);
    assert_eq!(
        sale["allocations"].as_array().unwrap().last().unwrap()["person"],
        "Ana"
    );
    apply(
        &mut db,
        DAY,
        json!({"type":"deleteIncome","incomeId":"sale"}),
        "void",
    )
    .unwrap();
    let reverted = snapshot(&mut db);
    assert_eq!(before["expenses"], reverted["expenses"]);
    assert_eq!(before["incomes"], reverted["incomes"]);
    validate_snapshot(&db).unwrap();
}

#[test]
fn known_first_receipt_is_part_of_the_opening_income_not_another_payment() {
    let mut db = Connection::open_in_memory().unwrap();
    let mut source = fixture();
    source["incomes"][4]["firstReceiptCents"] = json!(400_000);
    let mut bad = source.clone();
    bad["incomes"][4]["firstReceiptCents"] = json!(1_000_002);
    assert!(import_initial(&mut db, DAY, bad).is_err());
    let result = imported(&mut db, source);
    let row = record(&result, "incomes", "initial-income-5");
    assert_eq!(row["firstReceiptCents"], 400_000);
    assert_eq!(
        record(&result, "categories", row["categoryId"].as_str().unwrap())["name"],
        "Mantenimiento"
    );
    let expense = record(&result, "expenses", "initial-expense-1");
    assert_eq!(expense["provider"], "Proveedor de prueba");
    assert_eq!(expense["paymentMethod"], "Transferencia");
    assert_eq!(expense["categoryId"], "company:services");
    assert_eq!(result["monthly"][0]["incomeCents"], 10_400_000);
    validate_snapshot(&db).unwrap();
    assert_eq!(row["amountCents"], 1_000_001);
    assert_eq!(result["incomes"].as_array().unwrap().len(), 6);
    assert_eq!(result["initialImport"]["incomeCents"], 17_500_001);
    assert!(record(&result, "incomes", "initial-income-4")["firstReceiptCents"].is_null());
}

#[test]
fn twelve_rows_match_the_excel_opening_in_original_row_order_without_monthly_invention() {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, DAY).unwrap();
    assert!(snapshot(&mut db)["customers"]
        .as_array()
        .unwrap()
        .is_empty());
    super::service_tests::add_projects(&db, 4);
    let source = fixture();
    let first = imported(&mut db, source.clone());
    assert_eq!(
        first["initialImport"],
        json!({"importedOn":DAY,"expenseCents":20_000_000,"incomeCents":17_500_001,"recoveredCents":17_500_001,"remainingCents":2_499_999})
    );
    assert_eq!(first["incomes"].as_array().unwrap().len(), 6);
    assert_eq!(first["expenses"].as_array().unwrap().len(), 6);
    assert_eq!(first["canImport"], false);
    for (i, amount) in [6_000_000, 3_000_000, 5_000_000, 1_000_000, 2_500_001, 0]
        .into_iter()
        .enumerate()
    {
        let expense = record(&first, "expenses", &format!("initial-expense-{}", i + 1));
        assert_eq!(expense["recoveredCents"], amount);
    }
    let effective: i64 = first["incomes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["datePrecision"] == "effective" && r["paidOn"] == "2026-05-03")
        .map(|r| r["amountCents"].as_i64().unwrap())
        .sum();
    assert_eq!(effective, 10_000_000); // Only the two known single receipts belong to May.
    let unknown = record(&first, "incomes", "initial-income-5");
    assert_eq!(unknown["datePrecision"], "accumulated");
    assert_eq!(unknown["firstPaidOn"], "2026-05-03");
    for m in ["07", "08"] {
        assert_eq!(
            record(
                &first,
                "installments",
                &format!("initial-customer-1:2026-{m}")
            )["incomeId"],
            "initial-income-1"
        );
    }
    assert!(first["installments"]
        .as_array()
        .unwrap()
        .iter()
        .all(|r| r["id"] != "initial-customer-1:2026-09"));
    assert_eq!(
        record(&first, "installments", "initial-customer-1:2026-10")["dueDate"],
        "2026-10-10"
    );
    assert_eq!(
        record(&first, "services", "initial-customer-5")["paidThrough"],
        "2026-08"
    );
    assert!(first["installments"]
        .as_array()
        .unwrap()
        .iter()
        .all(|r| r["incomeId"] != "initial-income-5"));
    let stored: String = db
        .query_row(
            "SELECT source_json FROM finance_initial_import WHERE id=1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(serde_json::from_str::<Value>(&stored).unwrap(), source);
    let original: String = db
        .query_row(
            "SELECT document FROM workspace WHERE id=1 AND revision=4",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(original, super::service_tests::PROJECTS);
    assert!(import_initial(&mut db, DAY, source).is_err());
    initialize_empty(&mut db, DAY).unwrap();
    assert_eq!(first, snapshot(&mut db));
    validate_snapshot(&db).unwrap();

    let next = serde_json::to_value(
        apply(
            &mut db,
            DAY,
            json!({"type":"collect","installmentId":"initial-customer-1:2026-10","paidOn":DAY}),
            "next",
        )
        .unwrap(),
    )
    .unwrap();
    let receipt = record(&next, "incomes", "collection:initial-customer-1:2026-10");
    assert_eq!(receipt["datePrecision"], "effective");
    assert_eq!(receipt["recoveredCents"], 2_499_999);
    assert_eq!(receipt["firstShareCents"], 0);
    assert_eq!(receipt["secondShareCents"], 0);
    assert_eq!(next["initialImport"], first["initialImport"]);
    assert_eq!(record(&next, "incomes", "initial-income-5"), unknown);
}

#[test]
fn failure_after_several_rows_rolls_back_and_future_retry_does_not_duplicate() {
    let mut db = Connection::open_in_memory().unwrap();
    let prior = snapshot(&mut db); // Demo loaded on this profile.
    read(&mut db, "2027-01-02").unwrap(); // Normal use may already have extended future dates.
    let prior_extended = snapshot(&mut db);
    assert_eq!(prior["canImport"], true);
    db.execute_batch(
        "CREATE TRIGGER test_abort BEFORE INSERT ON finance_initial_incomes WHEN NEW.source_row=4
                      BEGIN SELECT RAISE(ABORT,'interrupción simulada'); END;",
    )
    .unwrap();
    assert!(import_initial(&mut db, DAY, fixture())
        .err()
        .unwrap()
        .contains("interrupción"));
    assert_eq!(snapshot(&mut db), prior_extended);
    db.execute_batch("DROP TRIGGER test_abort").unwrap();
    let after = imported(&mut db, fixture());
    assert!(after["domains"].as_array().unwrap().is_empty());
    assert!(after["subscriptions"].as_array().unwrap().is_empty());
    assert!(import_initial(&mut db, DAY, fixture()).is_err());
}

#[test]
fn preserves_user_operations_and_rejects_unsupported_advances_and_bad_confirmations() {
    let mut db = Connection::open_in_memory().unwrap();
    let pristine = snapshot(&mut db);
    for (field, value) in [
        ("paidThrough", "2026-10"),
        ("firstPaidOn", "2026-12-10"),
        ("customerName", "Cliente 2"),
    ] {
        let mut bad = fixture();
        bad["incomes"][0][field] = json!(value);
        assert!(import_initial(&mut db, DAY, bad).is_err());
        assert_eq!(snapshot(&mut db), pristine);
    }
    let mut wrong_owner = fixture();
    wrong_owner["expenses"][0]["advancedBy"] = json!("   ");
    assert!(import_initial(&mut db, DAY, wrong_owner).is_err());
    db.execute(
        "UPDATE finance_incomes SET description='Historia externa' WHERE id='norte-advance'",
        [],
    )
    .unwrap();
    assert!(import_initial(&mut db, DAY, fixture()).is_err());
    let changed = serde_json::to_value(
        apply(
            &mut db,
            DAY,
            json!({"type":"collect","installmentId":"meridiano:2026-04","paidOn":"2026-05-03"}),
            "active",
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(changed["canImport"], false);
    assert!(import_initial(&mut db, DAY, fixture()).is_err());
    assert_eq!(snapshot(&mut db), changed);
}

#[test]
fn backup_validation_recognizes_empty_legacy_and_new_but_rejects_missing_columns() {
    let mut db = Connection::open_in_memory().unwrap();
    validate_snapshot(&db).unwrap();
    db.execute_batch(include_str!("schema.sql")).unwrap();
    db.execute("INSERT INTO finance_meta VALUES(1,1)", [])
        .unwrap();
    validate_snapshot(&db).unwrap();
    let old: i64 = db
        .query_row("SELECT version FROM finance_meta", [], |r| r.get(0))
        .unwrap();
    assert_eq!(old, 1);
    initialize_empty(&mut db, DAY).unwrap();
    validate_snapshot(&db).unwrap();
    db.execute_batch("ALTER TABLE finance_initial_incomes DROP COLUMN brother_cents")
        .unwrap();
    assert!(validate_snapshot(&db).is_err());
}

#[test]
fn one_time_work_has_a_dated_receipt_and_no_schedule_on_import_reopen_or_restore() {
    let mut data = fixture();
    data["incomes"][0] = json!({"customerName":"Trabajo puntual","firstPaidOn":"2026-06-15",
        "amountCents":5_000_000,"collectionMode":"once"});
    let mut db = Connection::open_in_memory().unwrap();
    for (field, value) in [
        ("paidThrough", json!("2026-10")),
        ("nextDueDate", json!("2026-12-10")),
        ("monthlyCents", json!(2_500_000)),
        ("datePrecision", json!("accumulated")),
    ] {
        let mut ambiguous = data.clone();
        ambiguous["incomes"][0][field] = value;
        assert!(import_initial(&mut db, DAY, ambiguous).is_err());
    }
    let first = imported(&mut db, data);
    let customer = record(&first, "services", "initial-customer-1");
    assert_eq!(customer["mode"], "oneoff");
    assert_eq!(customer["paused"], false);
    assert_eq!(customer["amountCents"], 5_000_000);
    for field in ["billingDay", "firstPeriod", "paidThrough", "nextDueDate"] {
        assert_eq!(customer.get(field), Some(&Value::Null));
    }
    let receipt = record(&first, "incomes", "initial-income-1");
    assert_eq!(receipt["paidOn"], "2026-06-15");
    assert_eq!(receipt["amountCents"], 5_000_000);
    assert_eq!(receipt["datePrecision"], "effective");
    for paused in [false, true] {
        assert!(apply(
            &mut db,
            DAY,
            json!({"type":"setPaused","customerId":"initial-customer-1","paused":paused}),
            "pause-one"
        )
        .is_err());
    }
    validate_snapshot(&db).unwrap();
    let mut restored = Connection::open_in_memory().unwrap();
    rusqlite::backup::Backup::new(&db, &mut restored)
        .unwrap()
        .step(-1)
        .unwrap();
    let later = serde_json::to_value(read(&mut restored, "2029-03-01").unwrap()).unwrap();
    assert!(later["installments"]
        .as_array()
        .unwrap()
        .iter()
        .all(|r| r["customerId"] != customer["id"]));
    assert_eq!(record(&later, "services", "initial-customer-1"), customer);
    assert_eq!(record(&later, "incomes", "initial-income-1"), receipt);
    assert_eq!(later["initialImport"], first["initialImport"]);
}

#[test]
fn opening_pause_retains_one_agreed_due_until_resumed_early_or_late() {
    let mut data = fixture();
    data["incomes"][0]["collectionMode"] = json!("paused");
    data["incomes"][0]["nextDueDate"] = json!("2027-01-31");
    let customer = "initial-customer-1";
    let agreed = "initial-customer-1:2027-01";
    for (resume, next, omitted) in [
        ("2026-11-09", "2027-02-28", "2026-12"),
        ("2027-04-02", "2027-04-30", "2027-03"),
    ] {
        let mut db = Connection::open_in_memory().unwrap();
        let initial = imported(&mut db, data.clone());
        assert_eq!(record(&initial, "services", customer)["paused"], true);
        assert_eq!(
            record(&initial, "services", customer)["paidThrough"],
            "2026-08"
        );
        let snapshot = serde_json::to_value(read(&mut db, resume).unwrap()).unwrap();
        let pending: Vec<_> = snapshot["installments"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| r["customerId"] == customer && r["incomeId"].is_null())
            .collect();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0]["id"], agreed);
        assert_eq!(pending[0]["dueDate"], "2027-01-31");
        let resumed = serde_json::to_value(
            apply(
                &mut db,
                resume,
                json!({"type":"setPaused","customerId":customer,"paused":false}),
                "resume",
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(record(&resumed, "services", customer)["paused"], false);
        assert!(record(&resumed, "installments", agreed)["incomeId"].is_null());
        assert!(resumed["installments"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["customerId"] == customer && r["dueDate"] == next));
        assert!(!resumed["installments"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["customerId"] == customer && r["period"] == omitted));
        let paused = serde_json::to_value(
            apply(
                &mut db,
                resume,
                json!({"type":"setPaused","customerId":customer,"paused":true}),
                "pause-again",
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            record(&paused, "installments", agreed)["dueDate"],
            "2027-01-31"
        );
        let paid = serde_json::to_value(
            apply(
                &mut db,
                resume,
                json!({"type":"collect","installmentId":agreed,"paidOn":resume}),
                "receive-in-pause",
            )
            .unwrap(),
        )
        .unwrap();
        let id = &record(&paid, "installments", agreed)["incomeId"];
        assert_eq!(
            record(&paid, "incomes", id.as_str().unwrap())["paidOn"],
            resume
        );
        assert_eq!(record(&paid, "services", customer)["paused"], true);
    }
}

#[test]
fn v2_receipt_dates_allocations_and_collected_installment_survive_service_migration() {
    let mut db = Connection::open_in_memory().unwrap();
    db.pragma_update(None, "foreign_keys", true).unwrap();
    db.execute_batch(include_str!("schema.sql")).unwrap();
    db.execute_batch(include_str!("initial.sql")).unwrap();
    db.execute_batch("
        INSERT INTO finance_meta VALUES (1,2);
        INSERT INTO finance_customers VALUES ('c','Cliente anterior',10000,9,'2026-12',1);
        INSERT INTO finance_incomes VALUES (17,'r','c','Adelanto histórico','2026-07-04',20000);
        INSERT INTO finance_installments VALUES ('i','c','2026-06','2026-06-09',10000,'r');
        INSERT INTO finance_initial_import VALUES (1,'2026-11-01',0,20000,0,0,'{}');
        INSERT INTO finance_initial_incomes VALUES ('r',1,'effective','2026-07','2026-08-09',0,10000,10000);
    ").unwrap();
    validate_snapshot(&db).unwrap();
    let state = snapshot(&mut db);
    let c = record(&state, "services", "c");
    assert_eq!(c["paused"], true);
    assert_eq!(c["firstDueDate"], "2026-08-09");
    assert_eq!(record(&state, "installments", "i")["incomeId"], "r");
    let r = record(&state, "incomes", "r");
    assert_eq!(r["paidOn"], "2026-07-04");
    assert_eq!(r["firstShareCents"], 10000);
    assert_eq!(
        db.query_row("SELECT seq FROM finance_incomes WHERE id='r'", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        17
    );
    validate_snapshot(&db).unwrap();
    assert!(!db
        .prepare("PRAGMA foreign_key_check")
        .unwrap()
        .exists([])
        .unwrap());
    assert_eq!(snapshot(&mut db), state);
}
