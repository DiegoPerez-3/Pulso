use super::*;
use serde_json::json;

const TODAY: &str = "2026-11-07";

#[test]
fn domain_tracking_migrates_renewals_and_keeps_client_payments_out_of_expenses() {
    let mut db = Connection::open_in_memory().unwrap();
    db.pragma_update(None, "foreign_keys", true).unwrap();
    add_projects(&db, 1);
    db.execute_batch(include_str!("schema.sql")).unwrap();
    db.execute_batch(include_str!("initial.sql")).unwrap();
    db.execute("INSERT INTO finance_meta VALUES(1,2)", [])
        .unwrap();
    db.execute_batch(include_str!("collection_modes.sql"))
        .unwrap();
    db.execute_batch(include_str!("services.sql")).unwrap();
    db.execute_batch(
        "
        INSERT INTO finance_domains VALUES('older','previo.example','','2027-11-07',12,'q');
        INSERT INTO finance_expenses(id,description,paid_on,amount_cents)
            VALUES('old-payment','Renovación','2026-11-06',12345);
        INSERT INTO finance_renewals VALUES('older','2026-11-07','2027-11-07',12,'old-payment');
    ",
    )
    .unwrap();
    validate_snapshot(&db).unwrap();
    let state = execute(
        &mut db,
        json!({
            "type":"createDomain","id":"external","name":"cliente.example","projectId":"p",
            "dueDate":null,"periodMonths":null,"clientPays":true
        }),
        "create-external",
    );
    let domain = record(&state, "domains", "external");
    assert_eq!(domain["projectId"], "p");
    assert!(domain["dueDate"].is_null());
    assert!(domain["periodMonths"].is_null());
    assert_eq!(domain["clientPays"], true);
    assert_eq!(record(&state, "domains", "older")["clientPays"], false);
    assert_eq!(record(&state, "domains", "older")["dueDate"], "2027-11-07");
    assert_eq!(
        db.query_row(
            "SELECT expense_id FROM finance_renewals WHERE domain_id='older'",
            [],
            |r| r.get::<_, String>(0)
        )
        .unwrap(),
        "old-payment"
    );
    let edited = execute(
        &mut db,
        json!({
            "type":"updateDomainTracking","domainId":"external","dueDate":TODAY,
            "periodMonths":12,"clientPays":true
        }),
        "learn-date",
    );
    assert_eq!(record(&edited, "domains", "external")["dueDate"], TODAY);
    assert!(apply(
        &mut db,
        TODAY,
        json!({
            "type":"renew","domainId":"external","dueDate":TODAY,"nextDate":"2027-11-07",
            "periodMonths":12,"paidOn":TODAY,"amountCents":5000
        }),
        "must-not-charge"
    )
    .is_err());
    let after = serde_json::to_value(read(&mut db, TODAY).unwrap()).unwrap();
    assert_eq!(after["expenses"], state["expenses"]);
    let advance = json!({"type":"updateDomainTracking","domainId":"older","dueDate":"2028-11-07",
        "expectedDueDate":"2027-11-07","periodMonths":12,"clientPays":false});
    let moved = execute(&mut db, advance.clone(), "date-only");
    assert_eq!(record(&moved, "domains", "older")["dueDate"], "2028-11-07");
    assert_eq!(moved["expenses"], state["expenses"]);
    assert!(apply(&mut db, TODAY, advance, "stale-date").is_err());
    assert!(!db
        .prepare("PRAGMA foreign_key_check")
        .unwrap()
        .exists([])
        .unwrap());
    validate_snapshot(&db).unwrap();
}

#[test]
fn changing_billing_day_preserves_receipts_older_debts_and_short_months() {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, TODAY).unwrap();
    execute(
        &mut db,
        json!({"type":"createCustomer","id":"date-client","name":"Cliente de calendario"}),
        "date-client",
    );
    execute(
        &mut db,
        json!({"type":"createService","id":"date-service","customerId":"date-client",
        "mode":"monthly","amountCents":12345,"firstPeriod":"2026-09","firstDueDate":"2026-09-13"}),
        "date-service",
    );
    execute(
        &mut db,
        json!({"type":"collect","installmentId":"date-service:2026-10","paidOn":"2026-10-16"}),
        "paid-october",
    );
    let before = serde_json::to_value(read(&mut db, TODAY).unwrap()).unwrap();
    let change = json!({"type":"setBillingDay","serviceId":"date-service","billingDay":29,"fromPeriod":"2026-11"});
    let after = execute(&mut db, change.clone(), "change-day");
    assert_eq!(before["incomes"], after["incomes"]);
    assert_eq!(
        record(&after, "installments", "date-service:2026-09")["dueDate"],
        "2026-09-13"
    );
    assert_eq!(
        record(&after, "installments", "date-service:2026-10")["dueDate"],
        "2026-10-13"
    );
    assert_eq!(
        record(&after, "installments", "date-service:2026-11")["dueDate"],
        "2026-11-29"
    );
    assert_eq!(
        record(&after, "installments", "date-service:2027-02")["dueDate"],
        "2027-02-28"
    );
    assert_eq!(
        record(&after, "installments", "date-service:2027-03")["dueDate"],
        "2027-03-29"
    );
    assert_eq!(execute(&mut db, change, "change-day"), after);
    assert!(apply(&mut db,TODAY,json!({"type":"setBillingDay","serviceId":"date-service","billingDay":0,"fromPeriod":"2026-11"}),"invalid-day").is_err());
    let future = serde_json::to_value(read(&mut db, "2027-03-01").unwrap()).unwrap();
    assert_eq!(
        record(&future, "installments", "date-service:2028-02")["dueDate"],
        "2028-02-29"
    );
    assert_eq!(
        record(&future, "services", "date-service")["billingDay"],
        29
    );
}
pub(super) const PROJECTS: &str = r#"{"version":2,"projects":[
    {"id":"p","name":"Sitio","status":"Pausado","color":"blue"},
    {"id":"q","name":"Tienda","status":"En desarrollo","color":"green"}],
    "checklists":[],"groups":[],"ungroupedCollapsed":false,"lastProject":"","lastChecklist":"","theme":"orbital"}"#;

pub(super) fn add_projects(db: &Connection, revision: i64) {
    db.execute_batch(
        "CREATE TABLE workspace(id INTEGER PRIMARY KEY,revision INTEGER, document TEXT)",
    )
    .unwrap();
    db.execute(
        "INSERT INTO workspace VALUES(1,?1,?2)",
        params![revision, PROJECTS],
    )
    .unwrap();
}
fn execute(db: &mut Connection, action: Value, id: &str) -> Value {
    serde_json::to_value(apply(db, TODAY, action, id).unwrap()).unwrap()
}
fn record<'a>(state: &'a Value, list: &str, id: &str) -> &'a Value {
    state[list]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == id)
        .unwrap()
}

#[test]
fn independent_monthly_services_have_own_anchor_pause_and_single_receipts() {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, TODAY).unwrap();
    add_projects(&db, 1);
    let customer = json!({"type":"createCustomer","id":"c","name":"Cliente de prueba"});
    execute(&mut db, customer.clone(), "create");
    execute(&mut db, customer, "retry-with-new-key");
    let site = json!({"type":"createService","id":"site","customerId":"c","projectId":"p","mode":"monthly",
        "amountCents":10000,"firstPeriod":"2026-04","firstDueDate":"2026-05-03","billingDay":31});
    let shop = json!({"type":"createService","id":"shop","customerId":"c","projectId":"q","mode":"monthly",
        "amountCents":30000,"firstDueDate":"2026-04-20"});
    execute(&mut db, site.clone(), "site");
    execute(&mut db, site.clone(), "same-site");
    let state = execute(&mut db, shop, "shop");
    assert_eq!(
        state["customers"],
        json!([{"id":"c","name":"Cliente de prueba"}])
    );
    assert_eq!(state["services"].as_array().unwrap().len(), 2);
    assert_eq!(
        record(&state, "installments", "site:2026-04")["dueDate"],
        "2026-05-03"
    );
    assert_eq!(
        record(&state, "installments", "site:2026-05")["dueDate"],
        "2026-06-30"
    );
    assert_eq!(
        record(&state, "installments", "shop:2026-04")["dueDate"],
        "2026-04-20"
    );
    assert!(state["installments"]
        .as_array()
        .unwrap()
        .iter()
        .all(|r| r["period"].as_str().unwrap() >= "2026-04"));
    let mut duplicate = site;
    duplicate["id"] = json!("site-bis");
    assert!(apply(&mut db, TODAY, duplicate, "duplicate").is_err());
    let mut advance = json!({"type":"collect","installmentId":"site:2026-04",
        "additionalInstallmentId":"shop:2026-05","paidOn":"2026-05-03"});
    assert!(apply(&mut db, TODAY, advance.clone(), "mix").is_err());
    advance["additionalInstallmentId"] = json!("site:2026-05");
    execute(&mut db, advance.clone(), "receipt");
    let state = execute(&mut db, advance, "receipt-retry");
    assert_eq!(state["incomes"].as_array().unwrap().len(), 1);
    let income = &state["incomes"][0];
    assert_eq!(income["serviceId"], "site");
    assert_eq!(income["customerId"], "c");
    assert_eq!(income["amountCents"], 20000);
    assert_eq!(income["paidOn"], "2026-05-03");
    let paused = execute(
        &mut db,
        json!({"type":"setPaused","serviceId":"site","paused":true}),
        "pause",
    );
    assert_eq!(record(&paused, "services", "shop")["paused"], false);
    assert_eq!(record(&paused, "services", "site")["paused"], true);
    assert!(record(&paused, "installments", "shop:2027-01")["incomeId"].is_null());
    assert_eq!(
        record(&paused, "installments", "site:2026-05")["incomeId"],
        income["id"]
    );
    validate_snapshot(&db).unwrap();
}

#[test]
fn oneoff_none_and_associated_domains_have_stable_ownership_across_backup() {
    let mut db = Connection::open_in_memory().unwrap();
    initialize_empty(&mut db, TODAY).unwrap();
    add_projects(&db, 1);
    execute(
        &mut db,
        json!({"type":"createCustomer","id":"c","name":"Cliente"}),
        "c",
    );
    let bill = json!({"type":"createService","id":"design","customerId":"c","mode":"oneoff",
            "amountCents":15000,"firstDueDate":"2026-11-05"});
    execute(&mut db, bill, "bill");
    execute(
        &mut db,
        json!({"type":"createService","id":"maintenance","customerId":"c","mode":"none"}),
        "none",
    );
    let link = json!({"type":"associateService","serviceId":"design","projectId":"p"});
    execute(&mut db, link.clone(), "link");
    execute(&mut db, link, "link-again");
    for (id, project) in [
        ("design", "q"),
        ("maintenance", "p"),
        ("maintenance", "missing"),
    ] {
        assert!(apply(
            &mut db,
            TODAY,
            json!({"type":"associateService","serviceId":id,"projectId":project}),
            "bad-link"
        )
        .is_err());
    }
    let domain = json!({"type":"createDomain","id":"d","name":"Prueba.Example.","dueDate":"2027-11-07","periodMonths":12});
    execute(&mut db, domain.clone(), "domain");
    let mut duplicate = domain;
    duplicate["id"] = json!("e");
    duplicate["projectId"] = json!("q");
    assert!(apply(&mut db, TODAY, duplicate, "duplicate-domain").is_err());
    execute(
        &mut db,
        json!({"type":"associateDomain","domainId":"d","projectId":"q"}),
        "domain-q",
    );
    assert!(apply(
        &mut db,
        TODAY,
        json!({"type":"associateDomain","domainId":"d","projectId":"p"}),
        "domain-p"
    )
    .is_err());
    let after = execute(
        &mut db,
        json!({"type":"collect","installmentId":"design:2026-11","paidOn":TODAY}),
        "one-payment",
    );
    assert_eq!(after["installments"].as_array().unwrap().len(), 1);
    assert_eq!(after["incomes"].as_array().unwrap().len(), 1);
    assert_eq!(
        record(&after, "services", "design")["nextDueDate"],
        Value::Null
    );
    assert_eq!(
        record(&after, "services", "maintenance")["amountCents"],
        Value::Null
    );
    assert!(apply(
        &mut db,
        TODAY,
        json!({"type":"setPaused","serviceId":"design","paused":false}),
        "resume-oneoff"
    )
    .is_err());
    let mut restored = Connection::open_in_memory().unwrap();
    rusqlite::backup::Backup::new(&db, &mut restored)
        .unwrap()
        .step(-1)
        .unwrap();
    validate_snapshot(&restored).unwrap();
    let later = serde_json::to_value(read(&mut restored, "2030-12-01").unwrap()).unwrap();
    let mut expected = after;
    expected["asOf"] = json!("2030-12-01");
    expected["forecastThrough"] = json!("2031-12-31");
    assert_eq!(later, expected);
    restored
        .execute(
            "UPDATE workspace SET document=json_set(document,'$.projects',json('[]'))",
            [],
        )
        .unwrap();
    assert!(validate_snapshot(&restored).is_err());
}

#[test]
fn historical_v3_opening_preserves_uncertainty_reimbursements_and_final_payment_when_associated() {
    let mut db = Connection::open_in_memory().unwrap();
    db.pragma_update(None, "foreign_keys", true).unwrap();
    add_projects(&db, 4);
    db.execute_batch(include_str!("schema.sql")).unwrap();
    db.execute_batch(include_str!("initial.sql")).unwrap();
    db.execute("INSERT INTO finance_meta VALUES(1,2)", [])
        .unwrap();
    db.execute_batch(include_str!("collection_modes.sql"))
        .unwrap();
    db.execute_batch(r#"
      INSERT INTO finance_customers VALUES('once','Sitio entregado',NULL,NULL,NULL,0),('month','Soporte',10000,10,'2026-12',1);
      INSERT INTO finance_expenses VALUES(8,'g','Infraestructura','2025-01-08',25000);
      INSERT INTO finance_incomes VALUES(22,'old-once','once','Trabajo puntual','2026-01-01',10000),
                                       (24,'old-total','month','Mantenimiento','2026-02-02',20000);
      INSERT INTO finance_installments VALUES('old-feb','month','2026-02','2026-02-10',10000,'old-total'),
        ('old-mar','month','2026-03','2026-03-10',10000,'old-total'),('old-apr','month','2026-04','2026-04-10',10000,NULL);
      INSERT INTO finance_initial_import VALUES(1,'2026-06-01',25000,30000,25000,0,'{"incomes":[{},{"firstReceiptCents":8000}]}');
      INSERT INTO finance_initial_incomes VALUES('old-once',1,'effective',NULL,NULL,10000,0,0,'once'),
        ('old-total',2,'accumulated','2026-03','2026-04-10',15000,2500,2500,'paused');
      INSERT INTO finance_initial_expenses VALUES('g',1,25000);
    "#).unwrap();
    let snapshot = serde_json::to_value(read(&mut db, TODAY).unwrap()).unwrap();
    assert_eq!(snapshot["services"].as_array().unwrap().len(), 2);
    let total = record(&snapshot, "incomes", "old-total");
    assert_eq!(total["firstReceiptCents"], 8000);
    assert_eq!(total["datePrecision"], "accumulated");
    assert_eq!(total["recoveredCents"], 15000);
    assert_eq!(total["firstShareCents"], 2500);
    assert_eq!(total["secondShareCents"], 2500);
    assert_eq!(record(&snapshot, "expenses", "g")["recoveredCents"], 25000);
    let once = record(&snapshot, "services", "once");
    assert_eq!(once["mode"], "oneoff");
    assert!(once["projectId"].is_null() && once["nextDueDate"].is_null());
    assert_eq!(snapshot["installments"].as_array().unwrap().len(), 3);
    let linked = execute(
        &mut db,
        json!({"type":"associateService","serviceId":"once","projectId":"p"}),
        "link",
    );
    // Only the derived project reference changes when the service is linked.
    let mut snapshot = snapshot;
    assert_eq!(snapshot["incomes"][0]["id"], "old-once");
    snapshot["incomes"][0]["projectId"] = json!("p");
    for list in ["installments", "incomes", "expenses", "initialImport"] {
        assert_eq!(linked[list], snapshot[list]);
    }
    assert_eq!(
        record(&linked, "services", "month")["nextDueDate"],
        "2026-04-10"
    );
    validate_snapshot(&db).unwrap();
    assert_eq!(
        serde_json::to_value(read(&mut db, TODAY).unwrap()).unwrap(),
        linked
    );
}

#[test]
fn customers_services_and_domains_support_full_editing_unlinking_and_deletion() {
    let mut db = Connection::open_in_memory().unwrap();
    db.pragma_update(None, "foreign_keys", true).unwrap();
    add_projects(&db, 1);
    read(&mut db, TODAY).unwrap();

    execute(
        &mut db,
        json!({"type":"createCustomer","id":"cli-1","name":"Estudio Sur"}),
        "c1",
    );
    execute(
        &mut db,
        json!({"type":"updateCustomer","customerId":"cli-1","name":"Estudio Sur Renovado"}),
        "c2",
    );
    execute(
        &mut db,
        json!({
            "type":"createService",
            "id":"svc-1",
            "customerId":"cli-1",
            "projectId":"p",
            "mode":"monthly",
            "amountCents":30000,
            "billingDay":5,
            "firstPeriod":"2026-11",
            "firstDueDate":"2026-11-05"
        }),
        "s1",
    );
    let updated = execute(
        &mut db,
        json!({
            "type":"updateService",
            "serviceId":"svc-1",
            "mode":"monthly",
            "amountCents":45000,
            "billingDay":12,
            "fromPeriod":"2026-12"
        }),
        "s2",
    );
    assert_eq!(record(&updated, "services", "svc-1")["amountCents"], 45000);
    assert_eq!(record(&updated, "services", "svc-1")["billingDay"], 12);
    assert_eq!(
        record(&updated, "installments", "svc-1:2026-11")["amountCents"],
        30000
    );
    assert_eq!(
        record(&updated, "installments", "svc-1:2026-12")["amountCents"],
        45000
    );
    assert_eq!(
        record(&updated, "installments", "svc-1:2026-12")["dueDate"],
        "2026-12-12"
    );

    // Collect November, then verify deletion is blocked until income is voided.
    execute(
        &mut db,
        json!({"type":"collect","installmentId":"svc-1:2026-11","paidOn":"2026-11-06"}),
        "col-1",
    );
    assert!(apply(
        &mut db,
        TODAY,
        json!({"type":"deleteService","serviceId":"svc-1"}),
        "del-svc-fail"
    )
    .is_err());
    assert!(apply(
        &mut db,
        TODAY,
        json!({"type":"deleteCustomer","customerId":"cli-1"}),
        "del-cli-fail"
    )
    .is_err());

    // Create & update & unlink domain, then test unlinkProjectRelations.
    execute(
        &mut db,
        json!({"type":"createDomain","id":"dom-1","name":"EstudioSur.com","projectId":"p","dueDate":"2026-12-20","periodMonths":12,"clientPays":false}),
        "d1",
    );
    let dom_upd = execute(
        &mut db,
        json!({"type":"updateDomain","domainId":"dom-1","name":"EstudioSur.com.ar","projectId":null,"dueDate":"2027-01-15","periodMonths":24,"clientPays":true}),
        "d2",
    );
    assert_eq!(
        record(&dom_upd, "domains", "dom-1")["name"],
        "estudiosur.com.ar"
    );
    assert!(record(&dom_upd, "domains", "dom-1")["projectId"].is_null());
    assert_eq!(record(&dom_upd, "domains", "dom-1")["clientPays"], true);

    let after_unlink = execute(
        &mut db,
        json!({"type":"unlinkProjectRelations","projectId":"p"}),
        "unlink-all",
    );
    assert!(record(&after_unlink, "services", "svc-1")["projectId"].is_null());
    db.execute(
        "UPDATE workspace SET document=json_set(document,'$.projects',json('[]'))",
        [],
    )
    .unwrap();
    validate_project_links(&db).unwrap();

    // Void income -> installment reopens, then service/customer/domain can be deleted.
    let voided = execute(
        &mut db,
        json!({"type":"deleteIncome","incomeId":"collection:svc-1:2026-11"}),
        "void-inc",
    );
    assert!(record(&voided, "installments", "svc-1:2026-11")["incomeId"].is_null());
    execute(
        &mut db,
        json!({"type":"deleteService","serviceId":"svc-1"}),
        "del-svc-ok",
    );
    execute(
        &mut db,
        json!({"type":"deleteCustomer","customerId":"cli-1"}),
        "del-cli-ok",
    );
    let final_snap = execute(
        &mut db,
        json!({"type":"deleteDomain","domainId":"dom-1"}),
        "del-dom-ok",
    );
    assert!(final_snap["domains"]
        .as_array()
        .unwrap()
        .iter()
        .all(|d| d["id"] != "dom-1"));
}
