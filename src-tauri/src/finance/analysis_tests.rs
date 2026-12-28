use super::*;
use serde_json::json;

const DAY: &str = "2026-05-11";
fn empty() -> Connection {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, DAY).unwrap();
    db
}
fn commit(db: &mut Connection, action: Value, id: &str) -> Value {
    serde_json::to_value(apply(db, DAY, action, id).unwrap()).unwrap()
}
fn balance(d: &Value, id: &str) -> i64 {
    d["accounts"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == id)
        .unwrap()["balanceCents"]
        .as_i64()
        .unwrap()
}
#[test]
fn exchange_is_atomic_and_independent_of_reporting_quotes() {
    let mut db = empty();
    // Older backups have no currency tables.
    db.execute_batch("DROP TABLE finance_rates; DROP TABLE finance_exchanges; ALTER TABLE finance_meta DROP COLUMN legacy_distribution;
        ALTER TABLE finance_initial_incomes DROP COLUMN unassigned_cents;
        UPDATE finance_meta SET version=9;").unwrap();
    validate_snapshot(&db).unwrap();
    commit(
        &mut db,
        json!({"type":"createAccount","spaceId":"personal","currency":"USD","name":"USD","id":"usd","kind":"cash"}),
        "account",
    );
    for (currency, account) in [("USD", "usd"), ("ARS", "personal:general")] {
        commit(
            &mut db,
            json!({"type":"setOpening","spaceId":"personal","currency":currency,"accountId":account,"openingOn":"2026-04-30","openingCents":10000}),
            account,
        );
    }
    let mut op = json!({"type":"createExchange","spaceId":"personal","accountId":"usd","currency":"USD","destinationAccountId":"personal:general","destinationCurrency":"ARS","amountCents":1,"receivedCents":1200,"rateMicros":1200500000,"paidOn":DAY,"id":"trade"});
    assert!(apply(&mut db, DAY, op.clone(), "trade").is_err());
    op["receivedCents"] = json!(1201);
    let data = commit(&mut db, op.clone(), "trade");
    assert_eq!(balance(&data, "usd"), 9999);
    assert_eq!(balance(&data, "personal:general"), 11201);
    assert_eq!(commit(&mut db, op, "retry")["exchanges"], data["exchanges"]);
    let mut q = json!({"type":"createRate","id":"r1","spaceId":"personal","quotedOn":"2026-05-01","rateMicros":1500000000});
    commit(&mut db, q.clone(), "r1");
    q["id"] = json!("r2");
    q["rateMicros"] = json!(1250000000);
    assert!(apply(&mut db, DAY, q.clone(), "r2").is_err());
    q["previousId"] = json!("r1");
    let after = commit(&mut db, q, "r2");
    assert_eq!(after["exchanges"], data["exchanges"]);
    assert_eq!(after["rates"][0]["id"], "r2");
    let report = analyze(
        &after,
        json!({"spaceId":"personal","currency":"ARS","consolidate":true}),
        true,
    )
    .unwrap();
    assert_eq!(report["current"]["count"], 0);
    validate_snapshot(&db).unwrap();
    let undo = commit(
        &mut db,
        json!({"type":"deleteExchange","exchangeId":"trade"}),
        "undo",
    );
    assert_eq!(balance(&undo, "usd"), 10000);
    assert_eq!(balance(&undo, "personal:general"), 10000);
    assert_eq!(currency::convert(-1, "USD", 1500000).unwrap(), -2);
    assert_eq!(currency::convert(1201, "ARS", 1200500000).unwrap(), 1);
    assert!(currency::convert(accounts::MAX_CENTS, "USD", 1200500000).is_err());
}
#[test]
fn batch_is_reviewed_idempotent_and_rolls_back_partial_imports() {
    let mut db = empty();
    let mut batch = json!({"type":"importMovements","id":"load","spaceId":"company","currency":"ARS","accountId":"company:general","rows":[
    {"line":2,"kind":"income","description":"Primero","customer":"Marea","category":"Fotos","amountCents":107,"paidOn":DAY,"expectedIds":[],"allowDuplicate":false},
    {"line":3,"kind":"income","description":"Segundo","customer":"MAREA","category":"Fotos","amountCents":107,"paidOn":DAY,"expectedIds":[],"allowDuplicate":false},
    {"line":4,"kind":"expense","description":"Comida","payer":"Ana","paymentMethod":"Efectivo","provider":"Local","category":"Otra","amountCents":100,"paidOn":DAY,"expectedIds":[],"allowDuplicate":false}
    ]});
    assert!(apply(&mut db, DAY, batch.clone(), "load").is_err());
    let snapshot = serde_json::to_value(read(&mut db, DAY).unwrap()).unwrap();
    assert_eq!(snapshot["incomes"], json!([]));
    assert_eq!(snapshot["customers"], json!([]));
    assert_eq!(snapshot["categories"].as_array().unwrap().len(), 6);
    batch["rows"][1]["allowDuplicate"] = json!(true);
    let data = commit(&mut db, batch.clone(), "load");
    assert_eq!(data["customers"].as_array().unwrap().len(), 1);
    assert_eq!(data["incomes"].as_array().unwrap().len(), 2);
    assert_eq!(data["expenses"][0]["advancedBy"], "Ana");
    assert_eq!(data["expenses"][0]["accountId"], Value::Null);
    assert_eq!(data["expenses"][0]["paymentMethod"], "Efectivo");
    assert_eq!(data["canImport"], false);
    assert_eq!(
        commit(&mut db, batch.clone(), "load")["incomes"],
        data["incomes"]
    );
    batch["id"] = json!("other");
    batch["rows"][0]["allowDuplicate"] = json!(true);
    assert!(apply(&mut db, DAY, batch, "stale").is_err());
    let query =
        json!({"spaceId":"company","currency":"ARS","provider":"Local","activity":"expense"});
    assert_eq!(
        analyze(&data, query, true).unwrap()["current"]["expenseCents"],
        100
    );
    validate_snapshot(&db).unwrap();
}
#[test]
fn unknown_coverage_missing_rates_and_leap_year_ranges() {
    let mut data = json!({"asOf":DAY,"spaces":[{"id":"personal"}],"incomes":[
 {"id":"partial","paidOn":"2024-02-29","currency":"ARS","spaceId":"personal","amountCents":200,"activityCents":101,"datePrecision":"accumulated"},
 {"id":"unknown","paidOn":"2024-02-29","currency":"ARS","spaceId":"personal","amountCents":800,"activityCents":null,"datePrecision":"accumulated"},
 {"id":"usd","paidOn":"2024-02-28","currency":"USD","spaceId":"personal","amountCents":101,"activityCents":101}],
 "expenses":[{"id":"last","spaceId":"personal","paidOn":"2024-02-26","amountCents":40,"currency":"USD"}],
 "rates":[{"spaceId":"personal","quotedOn":"2024-02-27","rateMicros":1500000}]});
    let q = json!({"spaceId":"personal","currency":"ARS","range":"custom","from":"2024-02-28","to":"2024-02-29","consolidate":true});
    let missing = analyze(&data, q.clone(), true).unwrap();
    assert_eq!(missing["current"], Value::Null);
    assert_eq!(missing["missingRates"]["2024-02-26"], 1);
    assert_eq!(missing["originals"]["ARS"]["incomeCents"], 101);
    assert_eq!(missing["undated"]["ARS"]["incomeCents"], 899);
    data["rates"]
        .as_array_mut()
        .unwrap()
        .push(json!({"spaceId":"personal","quotedOn":"2024-02-26","rateMicros":1200000}));
    let s = analyze(&data, q, true).unwrap();
    assert_eq!(s["previousFrom"], "2024-02-26");
    assert_eq!(s["previous"]["expenseCents"], 48);
    assert_eq!(s["current"]["netCents"], 253);
    assert_eq!(s["rows"][1]["originalIncomeCents"], 101);
    assert_eq!(s["rows"][1]["quotedOn"], "2024-02-27");
    assert_eq!(s["rows"][1]["incomeCents"], 152);
    let quarter = analyze(
        &data,
        json!({"spaceId":"personal","currency":"ARS","range":"quarter","month":"2024-02"}),
        false,
    )
    .unwrap();
    assert_eq!(quarter["previousFrom"], "2023-10-01");
    assert_eq!(quarter["to"], "2024-03-31");
    assert_eq!(quarter["current"]["series"]["2024-02"]["count"], 1);
    assert_eq!(quarter["previous"]["count"], 0);
}
#[test]
fn portable_files_retain_cents_and_text() {
    let mut payload:interchange::Export=serde_json::from_value(json!({"format":"csv","headers":["Texto","Importe"],"rows":[["=A1;\n& > <",-101],["normal",9007199254740991i64]]})).unwrap();
    let csv = String::from_utf8(interchange::export(&payload).unwrap()).unwrap();
    let records = interchange::parse_csv(&csv, ";").unwrap();
    assert_eq!(records[1], ["'=A1;\n& > <", "-1,01"]);
    assert_eq!(records[2][1], "90071992547409,91");
    payload.format = "xlsx".to_owned();
    let mut book =
        zip::ZipArchive::new(std::io::Cursor::new(interchange::export(&payload).unwrap())).unwrap();
    use std::io::Read;
    let mut xml = String::new();
    book.by_name("xl/worksheets/sheet1.xml")
        .unwrap()
        .read_to_string(&mut xml)
        .unwrap();
    assert!(
        xml.contains("<v>-1.01</v>")
            && xml.contains("90071992547409,91")
            && xml.contains("&amp; &gt; &lt;")
            && !xml.contains("<f>")
    );
}
