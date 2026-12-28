use super::*;
use std::path::Path;

const TODAY: &str = "2026-11-30";

fn fixture() -> WorkspaceDb {
    let mut db = WorkspaceDb::open(Path::new(":memory:")).unwrap();
    db.load(Some(TODAY)).unwrap();
    // Existing professional workflow. New-profile cases opt out explicitly.
    let p = pulso::profile::read(db.connection()).unwrap();
    pulso::profile::save(
        db.connection(),
        &p.generation,
        p.revision,
        pulso::profile::Preferences {
            name: String::new(),
            finance: true,
            clients: true,
            billing: true,
            domains: true,
        },
    )
    .unwrap();
    let ws = json!({"version":2,"theme":"orbital","groups":[],"ungroupedCollapsed":false,
        "lastProject":"project","lastChecklist":"list",
        "projects":[{"id":"project","name":"Taller ficticio","status":"En desarrollo","color":"ice"}],
        "checklists":[{"id":"list","name":"Lista ficticia","color":"ice","projectId":"project","loose":[
            {"id":"a","kind":"task","text":"Primera","done":false},
            {"id":"b","kind":"paragraph","text":"Nota","done":false},
            {"id":"c","kind":"task","text":"Última","done":true}
        ],"sections":[{"id":"section","title":"Entrega","blocks":[]}]}]});
    db.save(&ws.to_string()).unwrap();
    db
}

#[test]
fn profile_controls_catalog_context_and_revalidates_pending_writes() {
    use pulso::profile::{read, save, Preferences};
    let mut db = fixture();
    let before = money(&mut db);
    let args = json!({"action":{"type":"createExpense","description":"Viaje","spaceId":"company","accountId":"company:general","currency":"ARS","treatment":"operating","amountCents":1300,"paidOn":TODAY}});
    let op = prepare(&mut db, "finance_action", &args, TODAY).unwrap();
    let p = read(db.connection()).unwrap();
    let mut opts = Preferences {
        name: String::new(),
        finance: false,
        clients: false,
        billing: false,
        domains: false,
    };
    save(db.connection(), &p.generation, p.revision, opts.clone()).unwrap();
    let tools = catalog::for_profile(&opts);
    for name in ["get_finances", "finance_action"] {
        assert!(!tools.iter().any(|t| t["name"] == name));
    }
    for name in ["get_workspace", "get_agenda"] {
        assert!(tools.iter().any(|t| t["name"] == name));
    }
    assert_eq!(
        context_index(db.connection()).unwrap()["financeScopes"],
        json!([])
    );
    assert!(prepare(
        &mut db,
        "get_finances",
        &json!({"section":"summary"}),
        TODAY
    )
    .is_err());
    assert!(execute(&mut db, &op.payload, "hidden", TODAY)
        .unwrap_err()
        .contains("Finanzas"));
    assert_eq!(money(&mut db), before);
    opts.clients = true;
    let p = read(db.connection()).unwrap();
    save(db.connection(), &p.generation, p.revision, opts.clone()).unwrap();
    let contacts = prepare(
        &mut db,
        "get_finances",
        &json!({"section":"customers"}),
        TODAY,
    )
    .unwrap();
    assert!(contacts.preview["records"].is_array());
    assert!(contacts.preview.get("totals").is_none());
    assert!(contacts.preview.get("target").is_none());
    opts.finance = true;
    let tools = catalog::for_profile(&opts);
    let find = |name: &str| tools.iter().find(|t| t["name"] == name).unwrap();
    let sections = find("get_finances")["parameters"]["properties"]["section"]["enum"]
        .as_array()
        .unwrap();
    assert!(sections.contains(&json!("customers")));
    for section in ["domains", "services", "installments"] {
        assert!(!sections.contains(&json!(section)));
    }
    let actions = find("finance_action")["parameters"]["properties"]["action"]["oneOf"]
        .as_array()
        .unwrap();
    let offers = |name: &str| {
        actions
            .iter()
            .any(|a| a["properties"]["type"]["const"] == name)
    };
    assert!(offers("createCustomer") && offers("createExpense"));
    assert!(!offers("createDomain") && !offers("collect") && !offers("renew"));
    assert!(availability::action(
        &opts,
        &json!({"type":"settle","parts":[{"installmentId":"due"}]})
    )
    .is_err());
}

#[test]
fn reports_have_no_history_page_limit_and_match_the_selected_ledger() {
    let mut db = fixture();
    let rows=(1..=1105).map(|i|json!({"line":i,"kind":"income","paidOn":if i<=100{"2026-10-10"}else{TODAY},"description":"Venta","amountCents":i,"category":"Servicios","projectId":"project","expectedIds":[],"allowDuplicate":false})).collect::<Vec<_>>();
    for (i,cmd) in [
 json!({"type":"importMovements","spaceId":"company","currency":"ARS","accountId":"company:general","id":"batch","rows":rows}),
 json!({"type":"createAccount","spaceId":"company","currency":"USD","id":"usd","kind":"cash","name":"Caja USD"}),
 json!({"type":"createIncome","spaceId":"company","currency":"USD","accountId":"usd","id":"foreign","description":"Venta","amountCents":101,"categoryId":"company:services","projectId":"project","paidOn":TODAY}),
 json!({"type":"createIncome","spaceId":"company","currency":"ARS","accountId":"company:general","id":"other","description":"Sin proyecto","amountCents":80000,"paidOn":TODAY})
 ].into_iter().enumerate(){
 finance::apply(db.connection(),TODAY,cmd,&format!("test-{i}")).unwrap();
 }
    let mut args = json!({"section":"reports","spaceId":"company","currency":"ARS","categoryId":"company:services","projectId":"project","month":"2026-11","activity":"income","consolidate":true});
    let unpriced = queries::read(&mut db, "get_finances", &args, TODAY).unwrap();
    assert_eq!(unpriced["missingRates"][TODAY], 1);
    finance::apply(db.connection(),TODAY,json!({"type":"createRate","spaceId":"company","id":"fx","quotedOn":TODAY,"rateMicros":1500000}),"quote").unwrap();
    let answer = queries::read(&mut db, "get_finances", &args, TODAY).unwrap();
    args.as_object_mut().unwrap().remove("section");
    let screen = finance::analyze(&money(&mut db), args, true).unwrap();
    assert_eq!(answer["current"], screen["current"]);
    assert_eq!(answer["current"]["count"], 1006);
    assert_eq!(
        answer["current"]["incomeCents"],
        1105 * 1106 / 2 - 5050 + 152
    );
    assert_eq!(answer["previous"]["incomeCents"], 5050);
    assert_eq!(answer["rows"], Value::Null);
    assert_eq!(screen["rows"].as_array().unwrap().len(), 1006);
}

#[test]
fn assistant_omits_undated_opening_totals_from_the_comparison() {
    let mut db = fixture();
    let book = json!({"expenses":[],"incomes":[
 {"customerName":"Histórico","firstPaidOn":"2026-05-03","amountCents":9000,"monthlyCents":3000,"paidThrough":"2026-08","nextDueDate":"2026-10-10"},
 {"customerName":"Con recibo","firstPaidOn":"2026-05-03","firstReceiptCents":501,"amountCents":6000,"monthlyCents":3000,"paidThrough":"2026-08","nextDueDate":"2026-10-10"}]});
    finance::import_initial(db.connection(), TODAY, book).unwrap();
    let args = json!({"section":"reports","spaceId":"company","currency":"ARS","from":"2026-05-01","to":"2026-05-14","activity":"income"});
    let report = queries::read(&mut db, "get_finances", &args, TODAY).unwrap();
    assert_eq!(
        report["current"]["series"]["2026-05-03"]["incomeCents"],
        501
    );
    assert_eq!(report["current"]["incomeCents"], 501);
    assert_eq!(report["undated"]["ARS"]["incomeCents"], 14499);
    assert_eq!(report["previous"]["count"], 0);
}

fn seed_ledger(db: &mut WorkspaceDb) {
    // These confirmation tests exercise a pre-existing Empresa agreement.
    db.connection()
        .execute("UPDATE finance_meta SET legacy_distribution=1", [])
        .unwrap();
    for (index,action) in [
        json!({"type":"createCustomer","id":"customer","name":"Cliente ficticio"}),
        json!({"type":"createExpense","id":"expense","description":"Gasto","paidOn":"2026-11-01","amountCents":6000}),
        json!({"type":"createService","id":"service","customerId":"customer","projectId":"project",
            "mode":"monthly","amountCents":10000,"billingDay":10,"firstPeriod":"2026-11","firstDueDate":"2026-11-10"})
    ].into_iter().enumerate() {
        finance::apply(db.connection(),TODAY,action,&format!("setup-{index}")).unwrap();
    }
}
fn money(db: &mut WorkspaceDb) -> Value {
    serde_json::to_value(finance::read(db.connection(), TODAY).unwrap()).unwrap()
}

#[test]
fn planning_excludes_foreign_quotes_and_confirms_a_category_budget() {
    let mut db = fixture();
    let budget = json!({"action":{"type":"createCategoryBudget","spaceId":"personal","currency":"ARS","categoryId":"personal:food","month":"2026-11","amountCents":50000,"threshold":80}});
    let proposal = prepare(&mut db, "finance_action", &budget, TODAY).unwrap();
    assert_eq!(proposal.mode, "confirm");
    assert_eq!(proposal.preview["Categoría"], "Alimentación");
    assert_eq!(money(&mut db)["plans"], json!([]));
    execute(&mut db, &proposal.payload, "food", TODAY).unwrap();
    finance::apply(db.connection(),TODAY,json!({"type":"createSubscription","id":"cloud","name":"Nube","currency":"USD","priceCents":800,"dueDate":TODAY,"billingDay":30}),"cloud").unwrap();
    let mut cmd = json!({"type":"plan","spaceId":"personal","currency":"ARS","id":"rent","categoryId":"personal:food","change":{"op":"recurring","name":"Compra","date":TODAY,"amountCents":45000,"incoming":false,"frequency":"monthly"}});
    finance::apply(db.connection(), TODAY, cmd.clone(), "rent").unwrap();
    let args =
        json!({"section":"planning","spaceId":"personal","currency":"ARS","month":"2026-11"});
    let state = queries::read(&mut db, "get_finances", &args, TODAY).unwrap();
    assert!(state["projection"]["projectedCents"].is_null());
    assert_eq!(state["projection"]["changeCents"], -45000);
    assert_eq!(
        state["projection"]["awaitingArsDebit"][0]["amountCents"],
        800
    );
    let agenda = queries::read(
        &mut db,
        "get_agenda",
        &json!({"from":TODAY,"to":TODAY}),
        TODAY,
    )
    .unwrap();
    assert!(agenda["events"]
        .as_array()
        .unwrap()
        .iter()
        .any(|e| e["target"] == json!({"kind":"plan","id":"rent"})));
    cmd = json!({"type":"plan","spaceId":"personal","currency":"ARS","accountId":"personal:general","id":"pay","planId":"rent","revision":1,"change":{"op":"confirm","date":TODAY,"paidOn":TODAY,"amountCents":45000}});
    finance::apply(db.connection(), TODAY, cmd, "pay").unwrap();
    let state = queries::read(&mut db, "get_finances", &args, TODAY).unwrap();
    assert_eq!(state["projection"]["changeCents"], 0);
    assert_eq!(state["records"][0]["spentCents"], 45000);
    assert_eq!(state["records"][0]["thresholdReached"], true);
    let state = queries::read(
        &mut db,
        "get_finances",
        &json!({"section":"expenses","categoryId":"personal:food","month":"2026-11"}),
        TODAY,
    )
    .unwrap();
    assert_eq!(state["totals"]["monthlyExpenseCents"], 45000);
    assert_eq!(state["records"][0]["amountCents"], 45000);
}

#[test]
fn professional_confirmation_and_agenda_share_the_same_remaining_amount() {
    let mut db = fixture();
    seed_ledger(&mut db);
    let budget = json!({"action":{"type":"setBudget","projectId":"project","amountCents":85000,"spaceId":"company","currency":"ARS"}});
    let op = prepare(&mut db, "finance_action", &budget, TODAY).unwrap();
    assert_eq!(op.mode, "confirm");
    execute(&mut db, &op.payload, "budget", TODAY).unwrap();
    let action = json!({"action":{"type":"settle","accountId":"company:general","spaceId":"company","currency":"ARS","amountCents":3500,"paidOn":TODAY,"parts":[{"installmentId":"service:2026-11","expectedRemainingCents":10000,"amountCents":3500}]}});
    let op = prepare(&mut db, "finance_action", &action, TODAY).unwrap();
    assert_eq!(op.mode, "confirm");
    assert!(op.preview["1 · 2026-11"]["Después"].is_string());
    assert_eq!(money(&mut db)["incomes"], json!([]));
    execute(&mut db, &op.payload, "partial", TODAY).unwrap();
    let args = json!({"section":"summary","projectId":"project"});
    let get = queries::read(&mut db, "get_finances", &args, TODAY).unwrap();
    assert_eq!(get["totals"]["budgetCents"], 85000);
    assert_eq!(get["totals"]["agreementRemainingCents"], 81500);
    assert_eq!(get["totals"]["cashResultCents"], 3500);
    assert_eq!(get["totals"]["receivableCents"], 6500);
    let agenda = queries::read(
        &mut db,
        "get_agenda",
        &json!({"from":"2026-11-01","to":TODAY}),
        TODAY,
    )
    .unwrap();
    assert!(agenda["events"]
        .as_array()
        .unwrap()
        .iter()
        .any(|e| e["installmentId"] == "service:2026-11" && e["amountCents"] == 6500));
    let new = json!({"action":{"type":"createObligation","description":"Impresión","party":"Taller","payable":true,"spaceId":"company","currency":"ARS","dueDate":TODAY,"amountCents":4000,"projectId":"project"}});
    let op = prepare(&mut db, "finance_action", &new, TODAY).unwrap();
    assert_eq!(op.preview["Por pagar"], "Taller");
    assert_eq!(op.mode, "confirm");
    execute(&mut db, &op.payload, "bill", TODAY).unwrap();
    let get = queries::read(&mut db, "get_finances", &args, TODAY).unwrap();
    assert_eq!(get["totals"]["payableCents"], 4000);
    assert_eq!(get["totals"]["cashResultCents"], 3500);
}

#[test]
fn finance_query_and_confirmation_share_a_filtered_scope() {
    let mut db = fixture();
    seed_ledger(&mut db);
    for (n,action) in [
        json!({"type":"createIncome","spaceId":"company","accountId":"company:general","currency":"ARS","categoryId":"company:services","serviceId":"service","description":"Cliente","id":"external","paidOn":TODAY,"amountCents":10000}),
        json!({"type":"createIncome","spaceId":"company","accountId":"company:general","currency":"ARS","serviceId":"service","description":"Previo","id":"previous","paidOn":"2026-10-15","amountCents":300}),
        json!({"type":"createIncome","spaceId":"personal","accountId":"personal:general","currency":"ARS","id":"salary","description":"Sueldo","paidOn":TODAY,"amountCents":20000}),
        json!({"type":"createExpense","spaceId":"company","accountId":"company:general","currency":"ARS","treatment":"operating","id":"cost","description":"Gasto operativo","paidOn":TODAY,"amountCents":555}),
        json!({"type":"createSpace","id":"extra","name":"Estudio","currency":"USD"})
    ].into_iter().enumerate(){
        finance::apply(db.connection(),TODAY,action,&format!("new-{n}")).unwrap();
    }
    let get = |db: &mut WorkspaceDb, args: Value| {
        queries::read(db, "get_finances", &args, TODAY).unwrap()
    };
    let data = get(
        &mut db,
        json!({"section":"incomes","projectId":"project","categoryId":"company:services","month":"2026-11"}),
    );
    assert_eq!(data["records"].as_array().unwrap().len(), 1);
    assert_eq!(data["records"][0]["id"], "external");
    assert_eq!(data["totals"]["monthlyIncomeCents"], 10000);
    assert_eq!(data["totals"]["monthlyExpenseCents"], 0);
    let empty = get(
        &mut db,
        json!({"section":"incomes","projectId":"project","month":"2026-09"}),
    );
    assert_eq!(empty["records"], json!([]));
    assert_eq!(empty["totals"]["monthlyIncomeCents"], 0);
    let personal = get(
        &mut db,
        json!({"section":"summary","accountId":"personal:general"}),
    );
    assert_eq!(personal["totals"]["monthlyIncomeCents"], 20000);
    assert_eq!(personal["totals"]["remainingCents"], 0);
    let args = json!({"action":{"type":"collect","installmentId":"service:2026-11","incomeId":"external","paidOn":TODAY}});
    let op = prepare(&mut db, "finance_action", &args, TODAY).unwrap();
    assert_eq!(op.mode, "confirm");
    assert!(op.preview["Aplicación"]
        .as_str()
        .unwrap()
        .contains("sin otro ingreso"));
    let before = money(&mut db);
    execute(&mut db, &op.payload, "link", TODAY).unwrap();
    let after = money(&mut db);
    assert_eq!(before["accounts"], after["accounts"]);
    assert_eq!(before["monthly"], after["monthly"]);
    let op=prepare(&mut db,"finance_action",&json!({"action":{"type":"createIncome","spaceId":"extra","accountId":"extra:general","currency":"USD","amountCents":12345,"description":"Venta","paidOn":TODAY}}),TODAY).unwrap();
    assert_eq!(op.preview["Importe"], "USD 123.45");
    assert_eq!(op.preview["Espacio"], "Estudio");
    execute(&mut db, &op.payload, "usd", TODAY).unwrap();
    let usd = get(
        &mut db,
        json!({"section":"incomes","spaceId":"extra","currency":"USD"}),
    );
    assert_eq!(usd["totals"]["monthlyIncomeCents"], 12345);
    assert_eq!(usd["records"].as_array().unwrap().len(), 1);
    assert_eq!(
        get(&mut db, json!({"section":"summary"}))["totals"]["monthlyIncomeCents"],
        10000
    );
}

#[test]
fn structured_mentions_route_by_intent_or_wait_for_a_choice() {
    use destinations::{prepare_turn, Next, Selections};
    let mut db = fixture();
    let mut ws = state(db.connection()).unwrap().2;
    for label in ["Marketing", "Ventas"] {
        ws["checklists"].as_array_mut().unwrap().push(json!({"id":label,"name":label,"color":"ice","projectId":"project","loose":[],"sections":[]}));
    }
    db.save(&ws.to_string()).unwrap();
    let args = json!({"checklistId":"Marketing","kind":"task","text":"Probar destino"});
    for (i, (message, expected, ask)) in [
        ("Copiá de @Marketing a @Ventas", "Ventas", false),
        (
            "Compará @Marketing y copiá de acá a @Ventas",
            "Ventas",
            false,
        ),
        (
            "Agregá una tarea en @Marketing o @Ventas",
            "Marketing",
            true,
        ),
        (
            "Compará @Marketing y @Ventas y agregá acá una tarea",
            "list",
            false,
        ),
        (
            "Revisá @Marketing y @Ventas y agregá una tarea",
            "Ventas",
            true,
        ),
    ]
    .into_iter()
    .enumerate()
    {
        let refs: Vec<_> = ["Marketing", "Ventas"]
            .iter()
            .map(|name| {
                json!({"id":name,"name":name,"kind":"checklist",
            "start":message.split(&format!("@{name}")).next().unwrap().encode_utf16().count()})
            })
            .collect();
        let screen = json!({"page":"Editor","checklistId":"list","mentions":refs});
        let before = state(db.connection()).unwrap();
        let mut choices = Selections::new();
        let mut next = prepare_turn(
            &mut db,
            "add_block",
            &args,
            TODAY,
            &screen,
            message,
            &choices,
        )
        .unwrap();
        if ask {
            let Next::Choose(q) = next else {
                panic!("Must ask before writing")
            };
            assert_eq!(q.options.len(), 2);
            assert_eq!(state(db.connection()).unwrap(), before);
            choices.insert(q.key, expected.into());
            next = prepare_turn(
                &mut db,
                "add_block",
                &args,
                TODAY,
                &screen,
                message,
                &choices,
            )
            .unwrap();
        }
        let Next::Prepared(p) = next else {
            panic!("Unexpected destination choice")
        };
        let result = execute(&mut db, &p.payload, &format!("mention{i}"), TODAY).unwrap();
        assert_eq!(result["target"]["id"], expected);
    }
}

#[test]
fn new_turn_uses_current_checklist_even_when_the_model_repeats_previous_arguments() {
    use destinations::{prepare_turn, Next, Selections};
    let mut db = fixture();
    let mut ws = state(db.connection()).unwrap().2;
    ws["projects"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"other","name":"Campo","color":"ice","status":"En desarrollo"}));
    ws["checklists"].as_array_mut().unwrap().push(
        json!({"id":"second","name":"Entrega","color":"ice","projectId":"other","loose":[],"sections":[]}),
    );
    db.save(&ws.to_string()).unwrap();
    let screen = json!({"page":"Editor","projectId":"other","checklistId":"second"});
    let args = json!({"checklistId":"list","kind":"task","text":"Revisar presupuesto",
        "destinationName":"Lista ficticia","destinationProjectName":"Taller ficticio"});
    for (i, (message, expected)) in [
        ("Agregá una tarea para revisar presupuesto", "second"),
        ("Agregá acá una tarea", "second"),
        ("Agregá una tarea para revisar Taller ficticio", "second"),
        ("Agregá una tarea en Lista ficticia", "list"),
    ]
    .into_iter()
    .enumerate()
    {
        let Next::Prepared(p) = prepare_turn(
            &mut db,
            "add_block",
            &args,
            TODAY,
            &screen,
            message,
            &Selections::new(),
        )
        .unwrap() else {
            panic!("El destino del pedido es inequívoco")
        };
        assert_eq!(p.preview["target"]["id"], expected);
        assert_eq!(
            p.preview["Proyecto"],
            if expected == "list" {
                "Taller ficticio"
            } else {
                "Campo"
            }
        );
        let result = execute(&mut db, &p.payload, &format!("switch{i}"), TODAY).unwrap();
        assert_eq!(result["target"]["id"], expected);
    }
    let current = state(db.connection()).unwrap().2;
    assert_eq!(
        current["checklists"][0]["loose"].as_array().unwrap().len(),
        4
    );
    assert_eq!(
        current["checklists"][1]["loose"].as_array().unwrap().len(),
        3
    );
}

#[test]
fn implicit_destination_never_guesses_from_history_or_retargets_existing_elements() {
    use destinations::{prepare_turn, Next, Selections};
    let mut db = fixture();
    let mut ws = state(db.connection()).unwrap().2;
    ws["checklists"].as_array_mut().unwrap().push(
        json!({"id":"second","name":"Lista ficticia","color":"ice","projectId":"project","loose":[],"sections":[]}),
    );
    db.save(&ws.to_string()).unwrap();
    let before = state(db.connection()).unwrap();
    let screen = json!({"page":"Editor","projectId":"project","checklistId":"second"});
    let args = json!({"checklistId":"list","kind":"task","text":"Revisar"});
    let choices = Selections::new();
    for (name, params) in [
        ("add_block", args.clone()),
        (
            "create_section",
            json!({"checklistId":"list","title":"Revisión"}),
        ),
    ] {
        let Next::Prepared(p) =
            prepare_turn(&mut db, name, &params, TODAY, &screen, "Agregalo", &choices).unwrap()
        else {
            panic!("El ID de la checklist activa distingue nombres iguales")
        };
        assert_eq!(p.preview["target"]["id"], "second");
    }
    for (context, message) in [
        (json!({"page":"Inicio"}), "Agregá una tarea"),
        (json!({"page":"Finanzas"}), "Agregá una tarea"),
        (
            json!({"page":"Proyecto","projectId":"project"}),
            "Agregá una tarea",
        ),
        (screen.clone(), "Agregá una tarea en la anterior"),
    ] {
        let Next::Choose(q) = prepare_turn(
            &mut db,
            "add_block",
            &args,
            TODAY,
            &context,
            message,
            &choices,
        )
        .unwrap() else {
            panic!("Se necesita elegir una checklist")
        };
        assert_eq!(q.options.len(), 2);
        let selected = Selections::from([(q.key, "second".into())]);
        let Next::Prepared(p) = prepare_turn(
            &mut db,
            "add_block",
            &args,
            TODAY,
            &context,
            message,
            &selected,
        )
        .unwrap() else {
            panic!("La elección explícita debe decidir el destino")
        };
        assert_eq!(p.preview["target"]["id"], "second");
    }
    for (name, params, context) in [
        (
            "delete_block",
            json!({"id":"a","checklistId":"list"}),
            screen.clone(),
        ),
        (
            "move_block",
            json!({"id":"a","checklistId":"list"}),
            screen.clone(),
        ),
        ("delete_checklist", json!({"id":"list"}), screen.clone()),
        (
            "edit_block",
            json!({"id":"a","checklistId":"list","text":"Cambio"}),
            screen.clone(),
        ),
        (
            "add_block",
            json!({"checklistId":"list","sectionId":"section","kind":"task","text":"Revisar"}),
            screen,
        ),
        (
            "add_block",
            args.clone(),
            json!({"page":"Editor","checklistId":"missing"}),
        ),
        (
            "add_block",
            args,
            json!({"page":"Editor","checklistId":"second","projectId":"stale"}),
        ),
    ] {
        assert!(prepare_turn(&mut db, name, &params, TODAY, &context, "Hacelo", &choices).is_err());
    }
    assert_eq!(state(db.connection()).unwrap(), before);
}

#[test]
fn destination_uses_parent_or_current_screen_and_asks_before_guessing() {
    use destinations::{prepare_turn, Next, Selections};
    let mut db = fixture();
    let mut ws = state(db.connection()).unwrap().2;
    ws["projects"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"other","name":"Campo","color":"ice","status":"En desarrollo"}));
    ws["checklists"][0]["name"] = json!("Revisión");
    ws["checklists"].as_array_mut().unwrap().push(json!({"id":"second","name":"Revision","color":"ice","projectId":"other","loose":[],"sections":[]}));
    db.save(&ws.to_string()).unwrap();
    let add = json!({"checklistId":"second","kind":"task","text":"Diseñar"});
    let mut choices = Selections::new();
    let before = state(db.connection()).unwrap();
    let Next::Choose(q) = prepare_turn(
        &mut db,
        "add_block",
        &add,
        TODAY,
        &Value::Null,
        "agregalo a revisión",
        &choices,
    )
    .unwrap() else {
        panic!("Destino ambiguo")
    };
    assert_eq!(q.options.len(), 2);
    assert!(q
        .options
        .iter()
        .any(|o| o.label == "Taller ficticio › Revisión"));
    assert_eq!(state(db.connection()).unwrap(), before);
    choices.insert(q.key, "list".into());
    for (index, (message, context, selections)) in [
        ("agregalo a revisión", Value::Null, choices),
        (
            "agregalo a revision de Taller Ficticio",
            Value::Null,
            Selections::new(),
        ),
        (
            "agregalo acá",
            json!({"page":"Editor","checklistId":"list"}),
            Selections::new(),
        ),
    ]
    .into_iter()
    .enumerate()
    {
        let Next::Prepared(p) = prepare_turn(
            &mut db,
            "add_block",
            &add,
            TODAY,
            &context,
            message,
            &selections,
        )
        .unwrap() else {
            panic!()
        };
        let result = execute(&mut db, &p.payload, &format!("route{index}"), TODAY).unwrap();
        assert_eq!(result["target"]["id"], "list");
    }
    let Next::Prepared(existing) = prepare_turn(
        &mut db,
        "create_checklist",
        &json!({"name":"revision","projectId":"other"}),
        TODAY,
        &Value::Null,
        "agregalo a la Revisión de Taller ficticio",
        &Selections::new(),
    )
    .unwrap() else {
        panic!()
    };
    assert_eq!(existing.preview["target"]["id"], "list");
    assert_eq!(existing.preview["changed"], false);
    assert_eq!(
        state(db.connection()).unwrap().2["checklists"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[test]
fn missing_list_and_first_task_are_one_write_after_an_explicit_choice() {
    use destinations::{prepare_turn, Next, Selections};
    let mut db = fixture();
    let args = json!({"checklistId":"Lanzamiento","destinationName":"Lanzamiento","kind":"task","text":"Revisar"});
    let message = "Creame una tarea en Lanzamiento de Taller ficticio";
    let original = state(db.connection()).unwrap();
    let mut choices = Selections::new();
    let Next::Choose(q) = prepare_turn(
        &mut db,
        "add_block",
        &args,
        TODAY,
        &Value::Null,
        message,
        &choices,
    )
    .unwrap() else {
        panic!()
    };
    let create = q
        .options
        .iter()
        .find(|o| o.label.starts_with("Crear «Lanzamiento»"))
        .unwrap();
    choices.insert(q.key, create.id.clone());
    let Next::Prepared(p) = prepare_turn(
        &mut db,
        "add_block",
        &args,
        TODAY,
        &Value::Null,
        message,
        &choices,
    )
    .unwrap() else {
        panic!()
    };
    assert_eq!(state(db.connection()).unwrap(), original);
    execute(&mut db, &p.payload, "compound", TODAY).unwrap();
    execute(&mut db, &p.payload, "compound", TODAY).unwrap();
    let (_, rev, ws) = state(db.connection()).unwrap();
    assert_eq!(rev, original.1 + 1);
    assert_eq!(ws["checklists"][1]["projectId"], "project");
    assert_eq!(ws["checklists"][1]["loose"][0]["text"], "Revisar");
}

#[test]
fn customer_selection_rebinds_the_period_to_the_chosen_service_before_finance_confirmation() {
    use destinations::{prepare_turn, Next, Selections};
    let mut db = fixture();
    seed_ledger(&mut db);
    finance::apply(db.connection(),TODAY,json!({"type":"createService","id":"second","customerId":"customer","mode":"monthly","amountCents":50000,"billingDay":9,"firstPeriod":"2026-11","firstDueDate":"2026-11-09"}),"seed-second").unwrap();
    let args =
        json!({"action":{"type":"collect","paidOn":TODAY,"installmentId":"service:2026-11"}});
    let mut choices = Selections::new();
    let message = "Me pagó noviembre el Cliente ficticio";
    let Next::Choose(q) = prepare_turn(
        &mut db,
        "finance_action",
        &args,
        TODAY,
        &Value::Null,
        message,
        &choices,
    )
    .unwrap() else {
        panic!()
    };
    assert_eq!(q.options.len(), 2);
    choices.insert(q.key, "second".into());
    let Next::Prepared(p) = prepare_turn(
        &mut db,
        "finance_action",
        &args,
        TODAY,
        &Value::Null,
        message,
        &choices,
    )
    .unwrap() else {
        panic!()
    };
    assert_eq!(p.mode, "confirm");
    assert_eq!(p.preview["Importe"], "$ 500,00 ARS");
    let result = execute(&mut db, &p.payload, "paid", TODAY).unwrap();
    assert_eq!(execute(&mut db, &p.payload, "paid", TODAY).unwrap(), result);
    let data = money(&mut db);
    assert_eq!(data["incomes"].as_array().unwrap().len(), 1);
    assert_eq!(data["incomes"][0]["serviceId"], "second");
}

#[test]
fn a_proposal_does_not_change_the_document_and_a_retry_preserves_order_and_ids() {
    let mut db = fixture();
    let original = state(db.connection()).unwrap();
    let op = prepare(
        &mut db,
        "move_block",
        &json!({"id":"b","checklistId":"list","sectionId":"section"}),
        TODAY,
    )
    .unwrap();
    assert_eq!(op.mode, "execute");
    assert_eq!(state(db.connection()).unwrap(), original);
    let result = execute(&mut db, &op.payload, "first", TODAY).unwrap();
    assert_eq!(
        result["target"],
        json!({"kind":"checklist","id":"list","blockId":"b"})
    );
    let after = state(db.connection()).unwrap();
    assert_eq!(after.1, original.1 + 1);
    assert_eq!(
        after.2["checklists"][0]["sections"][0]["blocks"][0]["id"],
        "b"
    );
    assert_eq!(
        after.2["checklists"][0]["loose"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["a", "c"]
    );
    assert_eq!(
        execute(&mut db, &op.payload, "first", TODAY).unwrap(),
        result
    );
    assert_eq!(state(db.connection()).unwrap(), after);
    // The normal editor can still save after an agent update on this connection.
    db.save(&after.2.to_string()).unwrap();
}

#[test]
fn new_ledger_preview_and_summary_do_not_invent_a_contributor_or_share() {
    let mut db = fixture();
    let mut action = json!({"type":"createExpense","description":"Viaje","spaceId":"company","currency":"ARS","treatment":"advance","amountCents":1300,"paidOn":TODAY});
    assert!(prepare(&mut db, "finance_action", &json!({"action":action}), TODAY).is_err());
    action["cost"] = json!({"payer":"Vera"});
    let op = prepare(&mut db, "finance_action", &json!({"action":action}), TODAY).unwrap();
    assert_eq!(
        op.preview["Tratamiento"],
        "Adelanto de Vera sin débito de cuenta"
    );
    execute(&mut db, &op.payload, "cost", TODAY).unwrap();
    let receipt = json!({"action":{"type":"createIncome","description":"Venta","spaceId":"company","currency":"ARS","accountId":"company:general","amountCents":5100,"paidOn":TODAY}});
    let op = prepare(&mut db, "finance_action", &receipt, TODAY).unwrap();
    assert!(!op.preview.to_string().contains("Participante A"));
    execute(&mut db, &op.payload, "sale", TODAY).unwrap();
    let result = queries::totals(&money(&mut db), TODAY);
    assert!(result.get("firstProfitCents").is_none());
    assert!(result.get("secondProfitCents").is_none());
    assert_eq!(result["distribution"].as_array().unwrap().len(), 1);
    assert_eq!(result["distribution"][0]["recoveredCents"], 1300);
    assert_eq!(result["distribution"][0]["profitCents"], 0);
}

#[test]
fn collect_preview_uses_the_real_reimbursement_rules_and_commits_once() {
    let mut db = fixture();
    seed_ledger(&mut db);
    let before = money(&mut db);
    let op=prepare(&mut db,"finance_action",&json!({"action":{"type":"collect","installmentId":"service:2026-11","paidOn":"2026-11-30"}}),TODAY).unwrap();
    assert_eq!(op.mode, "confirm");
    assert_eq!(money(&mut db), before);
    assert_eq!(op.preview["Cliente"], "Cliente ficticio");
    assert_eq!(op.preview["Servicio"], "Taller ficticio · Mensual");
    assert_eq!(op.preview["Períodos cubiertos"], json!(["2026-11"]));
    assert_eq!(op.preview["Importe"], "$ 100,00 ARS");
    assert_eq!(op.preview["Fecha efectiva"], "30/11/2026");
    assert_eq!(op.preview["Saldo por recuperar"]["Antes"], "$ 60,00 ARS");
    assert_eq!(op.preview["Saldo por recuperar"]["Después"], "$ 0,00 ARS");
    assert_eq!(
        op.preview["Ganancia de Participante A"]["Después"],
        "$ 20,00 ARS"
    );
    let first = execute(&mut db, &op.payload, "collect", TODAY).unwrap();
    assert_eq!(
        execute(&mut db, &op.payload, "collect", TODAY).unwrap(),
        first
    );
    let after = money(&mut db);
    assert_eq!(after["incomes"].as_array().unwrap().len(), 1);
    assert_eq!(
        after["installments"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["id"] == "service:2026-11")
            .unwrap()["incomeId"]
            .is_string(),
        true
    );
    assert_eq!(after["incomes"][0]["amountCents"], 10000);
    assert_eq!(
        first["target"],
        json!({"kind":"income","id":after["incomes"][0]["id"]})
    );
}

#[test]
fn changed_accounts_require_a_new_confirmation_and_do_not_record_a_receipt() {
    let mut db = fixture();
    seed_ledger(&mut db);
    let op = prepare(
        &mut db,
        "finance_action",
        &json!({"action":{"type":"collect","installmentId":"service:2026-11","paidOn":TODAY}}),
        TODAY,
    )
    .unwrap();
    finance::apply(db.connection(),TODAY,json!({"type":"createExpense","id":"extra","description":"Otro gasto","paidOn":TODAY,"amountCents":3000}),"external").unwrap();
    assert!(execute(&mut db, &op.payload, "collect", TODAY)
        .unwrap_err()
        .contains("cuentas cambiaron"));
    assert_eq!(money(&mut db)["incomes"].as_array().unwrap().len(), 0);
    assert_eq!(
        db.connection()
            .query_row(
                "SELECT count(*) FROM pulso_operations WHERE request_id='collect'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
        0
    );
}

#[test]
fn cannot_change_the_operation_inside_the_confirmation_token() {
    let mut db = fixture();
    let op = prepare(
        &mut db,
        "create_project",
        &json!({"name":"Proyecto de prueba"}),
        TODAY,
    )
    .unwrap();
    let mut token = op.payload.clone();
    token["workspace"] = json!({"projects":[]});
    assert!(execute(&mut db, &token, "bad", TODAY).is_err());
    assert!(execute(&mut db, &json!({"id":"inventado"}), "bad", TODAY).is_err());
    execute(&mut db, &op.payload, "good", TODAY).unwrap();
    assert!(execute(&mut db, &op.payload, "different", TODAY).is_err());
}

#[test]
fn stale_workspace_and_restored_identity_do_not_overwrite_user_changes() {
    let mut db = fixture();
    let op = prepare(
        &mut db,
        "edit_block",
        &json!({"id":"a","checklistId":"list","text":"Edición de Pulso"}),
        TODAY,
    )
    .unwrap();
    let (_, _, mut ws) = state(db.connection()).unwrap();
    ws["checklists"][0]["loose"][0]["text"] = json!("Escritura más reciente");
    db.save(&ws.to_string()).unwrap();
    assert!(execute(&mut db, &op.payload, "stale", TODAY).is_err());
    let op = prepare(
        &mut db,
        "set_task_done",
        &json!({"id":"a","checklistId":"list","done":true}),
        TODAY,
    )
    .unwrap();
    db.connection()
        .execute("UPDATE workspace_identity SET generation='restored'", [])
        .unwrap();
    assert!(execute(&mut db, &op.payload, "stale", TODAY).is_err());
}

#[test]
fn deleting_a_project_is_confirmed_and_unlinks_financial_relations_atomically() {
    let mut db = fixture();
    seed_ledger(&mut db);
    let op = prepare(&mut db, "delete_project", &json!({"id":"project"}), TODAY).unwrap();
    assert_eq!(op.mode, "confirm");
    assert_eq!(money(&mut db)["services"][0]["projectId"], "project");
    execute(&mut db, &op.payload, "delete", TODAY).unwrap();
    let (_, _, ws) = state(db.connection()).unwrap();
    assert!(ws["projects"].as_array().unwrap().is_empty());
    assert!(ws["checklists"][0]["projectId"].is_null());
    assert_eq!(ws["checklists"][0]["loose"].as_array().unwrap().len(), 3);
    assert!(money(&mut db)["services"][0]["projectId"].is_null());
}

#[test]
fn write_failure_rolls_back_workspace_and_financial_receipts() {
    let mut db = fixture();
    seed_ledger(&mut db);
    let op = prepare(&mut db, "delete_project", &json!({"id":"project"}), TODAY).unwrap();
    let before = state(db.connection()).unwrap();
    db.connection().execute_batch("CREATE TRIGGER abort_pulso BEFORE UPDATE OF result ON pulso_operations BEGIN SELECT RAISE(ABORT,'fallo de prueba'); END;").unwrap();
    assert!(execute(&mut db, &op.payload, "test", TODAY).is_err());
    assert_eq!(state(db.connection()).unwrap(), before);
    assert_eq!(money(&mut db)["services"][0]["projectId"], "project");
    db.connection()
        .execute("DROP TRIGGER abort_pulso", [])
        .unwrap();
    execute(&mut db, &op.payload, "test", TODAY).unwrap();
}

#[test]
fn catalog_rejects_unknown_fields_and_queries_preserve_financial_precision() {
    let mut db = fixture();
    seed_ledger(&mut db);
    let catalog = catalog();
    assert_eq!(
        catalog.iter().filter(|v| v["type"] == "function").count(),
        catalog.len()
    );
    assert!(prepare(
        &mut db,
        "edit_block",
        &json!({"id":"a","checklistId":"list","text":"x","sql":"DROP TABLE workspace"}),
        TODAY
    )
    .is_err());
    assert!(prepare(&mut db,"finance_action",&json!({"action":{"type":"collect","installmentId":"service:2026-11","paidOn":"2099-01-01"}}),TODAY).is_err());
    let query = prepare(
        &mut db,
        "get_agenda",
        &json!({"includeOverdue":true}),
        TODAY,
    )
    .unwrap();
    assert_eq!(query.mode, "read");
    assert!(query.preview["events"]
        .as_array()
        .unwrap()
        .iter()
        .any(|e| e["installmentId"] == "service:2026-11" && e["amountCents"] == 10000));
}

#[test]
fn two_connections_execute_the_same_request_only_once() {
    let mut seed = fixture();
    let path = std::env::temp_dir().join(format!(
        "weekora-pulso-tools-{}.sqlite3",
        new_id(seed.connection()).unwrap()
    ));
    let mut first = WorkspaceDb::open(&path).unwrap();
    first.load(Some(TODAY)).unwrap();
    let op = prepare(
        &mut first,
        "create_checklist",
        &json!({"name":"Pedido concurrente"}),
        TODAY,
    )
    .unwrap();
    let mut second = WorkspaceDb::open(&path).unwrap();
    second.load(None).unwrap();
    let start = std::sync::Arc::new(std::sync::Barrier::new(2));
    let token = op.payload.clone();
    let barrier = start.clone();
    let other = std::thread::spawn(move || {
        barrier.wait();
        execute(&mut second, &token, "same-request", TODAY)
    });
    start.wait();
    let result = execute(&mut first, &op.payload, "same-request", TODAY).unwrap();
    assert_eq!(other.join().unwrap().unwrap(), result);
    let (_, _, ws) = state(first.connection()).unwrap();
    assert_eq!(ws["checklists"].as_array().unwrap().len(), 1);
    drop(first);
    let mut reopened = WorkspaceDb::open(&path).unwrap();
    reopened.load(None).unwrap();
    assert_eq!(
        execute(&mut reopened, &op.payload, "same-request", TODAY).unwrap(),
        result
    );
    assert_eq!(
        state(reopened.connection()).unwrap().2["checklists"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    drop(reopened);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn customer_and_domain_creation_are_immediate_and_a_personal_debit_stays_separate() {
    let mut db = fixture();
    let customer = prepare(
        &mut db,
        "finance_action",
        &json!({"action":{"type":"createCustomer","name":"Cliente nuevo"}}),
        TODAY,
    )
    .unwrap();
    assert_eq!(customer.mode, "execute");
    execute(&mut db, &customer.payload, "customer", TODAY).unwrap();
    let domain=prepare(&mut db,"finance_action",&json!({"action":{"type":"createDomain","name":"ficticio.example","clientPays":true,"projectId":"project"}}),TODAY).unwrap();
    assert_eq!(domain.mode, "execute");
    execute(&mut db, &domain.payload, "domain", TODAY).unwrap();
    finance::apply(db.connection(),TODAY,json!({"type":"createSubscription","id":"subscription","name":"Plan ficticio","currency":"USD","priceCents":800,"dueDate":TODAY,"billingDay":30}),"seed-plan").unwrap();
    let before = money(&mut db);
    let payment=prepare(&mut db,"finance_action",&json!({"action":{"type":"paySubscription","subscriptionId":"subscription","dueDate":TODAY,"paidOn":TODAY,"amountCents":987654}}),TODAY).unwrap();
    assert_eq!(payment.mode, "confirm");
    assert_eq!(payment.preview["Suscripción"], "Plan ficticio");
    assert_eq!(payment.preview["Importe"], "$ 9.876,54 ARS");
    execute(&mut db, &payment.payload, "payment", TODAY).unwrap();
    execute(&mut db, &payment.payload, "payment", TODAY).unwrap();
    let after = money(&mut db);
    assert_eq!(after["personalPayments"].as_array().unwrap().len(), 1);
    assert_eq!(before["incomes"], after["incomes"]);
    assert_eq!(before["expenses"], after["expenses"]);
}

#[test]
fn answer_task_receipts_survive_restart_and_never_duplicate() {
    use task_groups::*;
    let dir = std::env::temp_dir().join(format!("pulso-group-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&dir).unwrap();
    let path = dir.join("workspace.sqlite3");
    let mut db = WorkspaceDb::open(&path).unwrap();
    db.load(Some(TODAY)).unwrap();
    let ws = state(fixture().connection()).unwrap().2;
    db.save(&ws.to_string()).unwrap();
    let (generation, revision, _) = state(db.connection()).unwrap();
    let mut payload = json!({"id":12,"owner":"me","run":"question","requestId":"request","generation":generation,
        "checklistId":"list","sectionId":"section","texts":["Uno","Dos"]});
    let request = |v: &Value| serde_json::from_value::<Request>(v.clone()).unwrap();
    let receipt = save(&mut db, &request(&payload)).unwrap();
    drop(db);
    let mut db = WorkspaceDb::open(&path).unwrap();
    db.load(None).unwrap();
    assert_eq!(save(&mut db, &request(&payload)).unwrap(), receipt);
    assert_eq!(
        groups(db.connection(), "me", 12, "question").unwrap(),
        [receipt]
    );
    assert!(groups(db.connection(), "other", 12, "question")
        .unwrap()
        .is_empty());
    assert!(groups(db.connection(), "me", 12, "another")
        .unwrap()
        .is_empty());
    assert_eq!(counts(db.connection(), "me").unwrap()["12"], 1);
    let (_, current, ws) = state(db.connection()).unwrap();
    assert_eq!(current, revision + 1);
    let blocks = &ws["checklists"][0]["sections"][0]["blocks"];
    assert_eq!(blocks.as_array().unwrap().len(), 2);
    assert_eq!(blocks[0]["text"], "Uno");
    assert_eq!(blocks[1]["text"], "Dos");
    assert_eq!(blocks[0]["done"], false);
    payload["texts"] = json!(["Otro"]);
    assert!(save(&mut db, &request(&payload)).is_err());
    payload["requestId"] = json!("new");
    payload["texts"] = json!(["Uno", " "]);
    assert!(save(&mut db, &request(&payload)).is_err());
    payload["texts"] = json!(["Uno"]);
    payload["sectionId"] = json!("missing");
    assert!(save(&mut db, &request(&payload)).is_err());
    payload["sectionId"] = Value::Null;
    db.connection().execute_batch("CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON pulso_task_groups BEGIN SELECT RAISE(ABORT,'forced'); END;").unwrap();
    assert!(save(&mut db, &request(&payload)).is_err());
    assert_eq!(state(db.connection()).unwrap().2, ws);
    db.connection()
        .execute_batch(
            "DROP TRIGGER fail_receipt; UPDATE workspace_identity SET generation='restored'",
        )
        .unwrap();
    db.load(None).unwrap();
    assert!(save(&mut db, &request(&payload)).is_err());
    assert!(counts(db.connection(), "me")
        .unwrap()
        .as_object()
        .unwrap()
        .is_empty());
    drop(db);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn compares_only_real_changes_by_identity_in_the_same_workspace() {
    let mut db = fixture();
    let epoch = state(db.connection()).unwrap().0;
    let args = json!({"id":"a","checklistId":"list","text":"Primera"});
    assert!(prepare(&mut db, "edit_block", &args, TODAY)
        .unwrap()
        .reviews
        .is_empty());
    for (index, (name, args)) in [
        (
            "edit_block",
            json!({"checklistId":"list","id":"a","text":"Portada"}),
        ),
        (
            "edit_block",
            json!({"checklistId":"list","id":"a","text":"Final"}),
        ),
        (
            "update_section",
            json!({"checklistId":"list","id":"section","title":"Control"}),
        ),
        (
            "move_block",
            json!({"id":"a","checklistId":"list","sectionId":"section"}),
        ),
        (
            "update_checklist",
            json!({"id":"list","name":"Nueva","color":"amber","projectId":null}),
        ),
        (
            "delete_section",
            json!({"id":"section","checklistId":"list"}),
        ),
        ("delete_checklist", json!({"id":"list"})),
    ]
    .iter()
    .enumerate()
    {
        let p = prepare(&mut db, name, args, TODAY).unwrap();
        let item = &p.reviews[0];
        assert_eq!(item["id"], args["id"]);
        if index == 3 {
            assert_eq!(item["before"]["fields"]["Sección"], "Sin sección");
            assert_eq!(item["after"]["fields"]["Sección"], "Control");
        }
        if index == 5 {
            assert_eq!(item["before"]["fields"]["Bloques"], 1);
            assert!(!item.to_string().contains("Final"));
        }
        if index == 6 {
            assert_eq!(item["before"]["fields"]["Bloques"], 2);
        }
        assert!(!serde_json::to_string(&p).unwrap().contains(&epoch));
        execute(&mut db, &p.payload, &index.to_string(), TODAY).unwrap();
        let live = review::current(
            db.connection(),
            &epoch,
            item["kind"].as_str().unwrap(),
            args["id"].as_str().unwrap(),
        )
        .unwrap();
        assert_eq!(live, item["after"]);
    }
    assert!(review::current(db.connection(), "other", "block", "a").is_err());
}

#[test]
fn finance_targets_open_the_specific_account_and_transfer() {
    let mut db = fixture();
    seed_ledger(&mut db);
    finance::apply(db.connection(),TODAY,json!({"type":"createAccount","spaceId":"personal","currency":"ARS","name":"Banco","kind":"bank","id":"bank"}),"new-account").unwrap();
    let action = json!({"type":"createTransfer","id":"transfer","spaceId":"personal","currency":"ARS","accountId":"bank","destinationAccountId":"personal:general","description":"Banco a General","paidOn":TODAY,"amountCents":500});
    finance::apply(db.connection(), TODAY, action.clone(), "new-transfer").unwrap();
    let target = json!({"kind":"transfer","id":"transfer"});
    assert_eq!(
        queries::financial_receipt_target(&action, &money(&mut db)),
        target
    );
    let by_account = |db: &mut WorkspaceDb, section: &str| {
        queries::read(
            db,
            "get_finances",
            &json!({"section":section,"accountId":"personal:general"}),
            TODAY,
        )
        .unwrap()
    };
    assert_eq!(
        by_account(&mut db, "accounts")["records"][0]["target"],
        json!({"kind":"account","id":"personal:general"})
    );
    assert_eq!(
        by_account(&mut db, "transfers")["records"][0]["target"],
        target
    );
}
