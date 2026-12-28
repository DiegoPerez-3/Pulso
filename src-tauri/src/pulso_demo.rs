use crate::storage::WorkspaceDb;
use chrono::{Duration, NaiveDate};
use pulso::agents::{AgentSession, AgentsSnapshot, CodexLimits, SourcesSummary};
use serde_json::json;

pub fn agents_snapshot(now: i64) -> AgentsSnapshot {
    let mut snapshot = AgentsSnapshot::empty(now);
    snapshot.sources = SourcesSummary {
        antigravity_present: true,
        codex_present: true,
    };
    snapshot.limits.codex = Some(CodexLimits {
        plan_type: None,
        primary_used_percent: 20.0,
        primary_window_minutes: 300,
        primary_resets_at_ms: Some(now + 120 * 60_000),
        secondary_used_percent: Some(38.0),
        secondary_window_minutes: Some(10080),
        secondary_resets_at_ms: Some(now + 3 * 86_400_000),
        credits_balance: None,
        credits_unlimited: false,
        observed_at_ms: now,
    });
    snapshot.limits.antigravity.today_sessions = 1;
    snapshot.limits.antigravity.today_input_tokens = 14_200;
    snapshot.limits.antigravity.today_output_tokens = 3_800;
    snapshot.limits.antigravity.quota_note = "Cuotas y tokens ficticios.".into();
    snapshot.agents = [
        ("codex", "Revisar el catálogo ficticio", "Casa Norte"),
        ("antigravity", "Revisar la portada ficticia", "Meridiano"),
    ]
    .into_iter()
    .map(|(provider, title, workspace)| AgentSession {
        id: format!("demo:{provider}"),
        provider: provider.into(),
        title: title.into(),
        status: "idle".into(),
        workspace: Some(workspace.into()),
        workspace_path: None,
        model: None,
        updated_at_ms: now - 60_000,
        step_count: 2,
        subagent_count: 0,
        tokens_used: None,
    })
    .collect();
    snapshot
}

pub fn initialize(db: &mut WorkspaceDb, today: &str) -> Result<(), Box<dyn std::error::Error>> {
    db.connection().execute_batch(
        "CREATE TABLE IF NOT EXISTS pulso_demo_fixture (id INTEGER PRIMARY KEY CHECK(id=1))",
    )?;
    let complete: bool = db.connection().query_row(
        "SELECT EXISTS(SELECT 1 FROM pulso_demo_fixture WHERE id=1)",
        [],
        |row| row.get(0),
    )?;
    if complete {
        return Ok(());
    }
    if db.load(None)?.is_none() {
        let day = NaiveDate::parse_from_str(today, "%Y-%m-%d")?;
        let delivery = (day + Duration::days(3)).to_string();
        let reminder = (day + Duration::days(1)).to_string();
        let document = json!({
            "version": 2, "theme": "orbital", "lastProject": "demo-norte",
            "lastChecklist": "demo-list-norte", "ungroupedCollapsed": false,
            "groups": [{"id":"demo-group","name":"Proyectos de muestra","collapsed":false}],
            "projects": [
                {"id":"demo-norte","name":"Casa Norte · Demo","status":"En desarrollo","color":"ice","groupId":"demo-group","description":"Catálogo ficticio de una tienda de objetos.","dueOn":delivery},
                {"id":"demo-meridiano","name":"Meridiano · Demo","status":"En mantenimiento","color":"mint","groupId":"demo-group","description":"Sitio de muestra para un estudio creativo."}
            ],
            "checklists": [
                {"id":"demo-list-norte","name":"Publicar catálogo","color":"ice","projectId":"demo-norte","loose":[],"sections":[
                    {"id":"demo-section","title":"Antes de publicar","blocks":[
                        {"id":"demo-task-photo","kind":"task","text":"Revisar las fotos del catálogo","done":false},
                        {"id":"demo-note","kind":"paragraph","text":"Usamos imágenes y productos ficticios para esta demostración.","done":false},
                        {"id":"demo-task-contact","kind":"task","text":"Probar el formulario de contacto","done":false},
                        {"id":"demo-task-map","kind":"task","text":"Aprobar la navegación","done":true}
                    ]}
                ]},
                {"id":"demo-list-meridiano","name":"Mantenimiento mensual","color":"mint","projectId":"demo-meridiano","sections":[],"loose":[
                    {"id":"demo-task-backup","kind":"task","text":"Revisar la copia de prueba","done":false},
                    {"id":"demo-task-links","kind":"task","text":"Comprobar los enlaces de la portada","done":true}
                ]}
            ],
            "reminders":[{"id":"demo-reminder","title":"Revisar propuesta ficticia","date":reminder,"note":"Confirmar textos de muestra de Casa Norte."}]
        }).to_string();
        db.save(&document)?;
    }
    // Stable request ids make initialization retryable after a partial first launch.
    let snapshot = pulso::finance::read(db.connection(), today)?;
    let value = serde_json::to_value(snapshot)?;
    for (service, project) in [("norte", "demo-norte"), ("meridiano", "demo-meridiano")] {
        if value["services"]
            .as_array()
            .is_some_and(|rows| rows.iter().any(|row| row["id"] == service))
        {
            pulso::finance::apply(
                db.connection(),
                today,
                json!({"type":"associateService","serviceId":service,"projectId":project}),
                &format!("pulso-demo-associate-{service}"),
            )?;
        }
    }
    for (domain, project) in [
        ("domain-norte", "demo-norte"),
        ("domain-meridiano", "demo-meridiano"),
    ] {
        if value["domains"]
            .as_array()
            .is_some_and(|rows| rows.iter().any(|row| row["id"] == domain))
        {
            pulso::finance::apply(
                db.connection(),
                today,
                json!({"type":"associateDomain","domainId":domain,"projectId":project}),
                &format!("pulso-demo-associate-{domain}"),
            )?;
        }
    }
    db.connection()
        .execute("INSERT INTO pulso_demo_fixture(id) VALUES(1)", [])?;
    Ok(())
}
