use super::LedgerResult;
use rusqlite::Connection;
use std::collections::BTreeSet;

const V1_TABLES: &[(&str, &str)] = &[
    ("finance_meta", "id,version"),
    (
        "finance_customers",
        "id,name,monthly_cents,billing_day,next_period,paused",
    ),
    (
        "finance_incomes",
        "seq,id,customer_id,description,paid_on,amount_cents",
    ),
    (
        "finance_expenses",
        "seq,id,description,paid_on,amount_cents",
    ),
    (
        "finance_installments",
        "id,customer_id,period,due_date,amount_cents,income_id",
    ),
    (
        "finance_domains",
        "id,name,project_name,due_date,period_months",
    ),
    (
        "finance_renewals",
        "domain_id,due_date,next_date,period_months,expense_id",
    ),
    (
        "finance_subscriptions",
        "id,name,currency,price_cents,due_date,billing_day,active",
    ),
    (
        "finance_personal_payments",
        "id,subscription_id,due_date,paid_on,amount_cents",
    ),
    ("finance_requests", "id,action"),
];

const V2_TABLES: &[(&str, &str)] = &[
    ("finance_initial_import", "id,imported_on,expense_cents,income_cents,recovered_cents,remaining_cents,source_json"),
    ("finance_initial_incomes", "income_id,source_row,date_precision,paid_through,next_due_date,recovered_cents,diego_cents,brother_cents"),
    ("finance_initial_expenses", "expense_id,source_row,recovered_cents"),
];

fn validate(db: &Connection) -> LedgerResult<()> {
    let mut stmt =
        db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'finance_*'")?;
    let tables: BTreeSet<String> = stmt
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    if tables.is_empty() {
        let other_objects: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name GLOB 'finance_*')",
            [],
            |r| r.get(0),
        )?;
        if other_objects {
            return Err("La copia no tiene un esquema de cuentas válido.".into());
        }
        return Ok(()); // A first-delivery workspace could predate finance entirely.
    }
    if !tables.contains("finance_meta") {
        return Err("La copia tiene cuentas incompletas.".into());
    }
    let version: i64 = db.query_row("SELECT version FROM finance_meta WHERE id=1", [], |r| {
        r.get(0)
    })?;
    let additional = match version {
        1 => &[][..],
        2..=11 => V2_TABLES,
        _ => return Err("Esta versión de Pulso no puede restaurar estas cuentas.".into()),
    };
    for &(table, legacy_columns) in V1_TABLES.iter().chain(additional) {
        let columns = match (version, table) {
            (4..=11, "finance_customers") => "id,name",
            (4..=11, "finance_incomes") => "seq,id,service_id,description,paid_on,amount_cents",
            (4..=11, "finance_installments") => {
                "id,service_id,period,due_date,amount_cents,income_id"
            }
            (4, "finance_domains") => "id,name,project_name,due_date,period_months,project_id",
            (5..=11, "finance_domains") => {
                "id,name,project_name,due_date,period_months,project_id,client_pays"
            }
            _ => legacy_columns,
        };
        if !tables.contains(table) {
            return Err(format!("La copia no contiene la tabla {table}.").into());
        }
        // Both identifiers come exclusively from the manifests above. Preparing
        // the query checks the column names without migrating or reading any rows.
        db.prepare(&format!("SELECT {columns} FROM {table} LIMIT 0"))?;
    }
    if version == 1 && V2_TABLES.iter().any(|(name, _)| tables.contains(*name)) {
        return Err("La copia contiene una carga inicial incompleta.".into());
    }
    if version >= 2 {
        let orphan: bool = db.query_row(
            "SELECT NOT EXISTS(SELECT 1 FROM finance_initial_import WHERE id=1)
               AND (EXISTS(SELECT 1 FROM finance_initial_expenses) OR EXISTS(SELECT 1 FROM finance_initial_incomes))",
            [], |r| r.get(0))?;
        if orphan {
            return Err("Falta el registro de la carga inicial en la copia.".into());
        }
    }
    if version >= 3 {
        db.prepare("SELECT collection_mode FROM finance_initial_incomes LIMIT 0")?;
    }
    if version >= 8 {
        super::professional::validate(db)?;
    }
    if version >= 7 {
        db.prepare("SELECT provider,payment_method FROM finance_expenses LIMIT 0")?;
        db.prepare("SELECT payment_method FROM finance_incomes LIMIT 0")?;
    }
    if (6..8).contains(&version)
        && db
            .prepare("SELECT 1 FROM finance_expenses WHERE advanced_by<>?1")?
            .exists([super::legacy::participants(db)?[0]])?
    {
        return Err("Aportante histórico inválido.".into());
    }
    if version >= 6 {
        for (table,columns) in [
          ("finance_spaces","id,name,currency,archived"),
          ("finance_accounts","id,space_id,name,kind,currency,opening_on,opening_cents,archived"),
          ("finance_categories","id,space_id,name,archived"),
          ("finance_transfers","id,space_id,account_id,destination_account_id,currency,description,paid_on,amount_cents"),
          ("finance_expenses","account_id,category_id,advanced_by"),
          ("finance_incomes","account_id,category_id"),
          ("finance_personal_payments","account_id"),
        ] {
            if !tables.contains(table){return Err(format!("Falta la tabla {table}.").into())}
            db.prepare(&format!("SELECT {columns} FROM {table} LIMIT 0"))?;
        }
        for id in ["company", "personal"] {
            super::accounts::check_account(db, id, &format!("{id}:general"), "ARS")?;
        }
        let unassigned = if version >= 11 {
            if db
                .prepare(
                    "SELECT 1 FROM finance_meta WHERE legacy_distribution NOT IN (0,1)
                UNION ALL SELECT 1 FROM finance_initial_incomes,finance_meta
                WHERE unassigned_cents<0 OR (legacy_distribution=1 AND unassigned_cents<>0)
                  OR (legacy_distribution=0 AND (diego_cents<>0 OR brother_cents<>0))",
                )?
                .exists([])?
            {
                return Err("Revisá el reparto de la carga inicial.".into());
            }
            "+o.unassigned_cents"
        } else {
            ""
        };
        if db.prepare("PRAGMA foreign_key_check")?.exists([])? ||
           db.prepare(&format!("WITH rows(account_id,category_id,service_id,scope) AS (
             SELECT account_id,category_id,service_id,NULL FROM finance_incomes
             UNION ALL SELECT account_id,category_id,NULL,{} FROM finance_expenses)
             SELECT 1 FROM rows r LEFT JOIN finance_accounts a ON a.id=r.account_id
             LEFT JOIN finance_categories c ON c.id=r.category_id
             WHERE c.space_id<>coalesce(a.space_id,r.scope,'company') OR
             (r.service_id IS NOT NULL AND (a.space_id<>'company' OR a.currency<>'ARS'))
             UNION ALL SELECT 1 FROM finance_personal_payments p JOIN finance_accounts a ON a.id=p.account_id
             WHERE a.space_id<>'personal' OR a.currency<>'ARS'
             UNION ALL SELECT 1 FROM finance_expenses WHERE (advanced_by IS NULL)<>(account_id IS NOT NULL) OR length(trim(advanced_by))=0
             UNION ALL SELECT 1 FROM finance_renewals r JOIN finance_expenses e ON e.id=r.expense_id WHERE e.account_id IS NOT NULL
             UNION ALL SELECT 1 FROM finance_initial_expenses o JOIN finance_expenses e ON e.id=o.expense_id WHERE e.account_id IS NOT NULL
             UNION ALL SELECT 1 FROM finance_initial_incomes o JOIN finance_incomes i ON i.id=o.income_id WHERE i.account_id IS NOT NULL OR i.amount_cents<>o.diego_cents+o.brother_cents+o.recovered_cents{unassigned}
             UNION ALL SELECT 1 FROM finance_installments b JOIN finance_incomes i ON i.id=b.income_id
             WHERE i.account_id IS NOT NULL GROUP BY i.id HAVING sum(b.amount_cents)<>i.amount_cents
             UNION ALL SELECT 1 FROM finance_transfers t JOIN finance_accounts a
             ON a.id IN (t.account_id,t.destination_account_id)
             WHERE a.currency<>t.currency OR a.space_id<>t.space_id OR t.account_id=t.destination_account_id",if version>=8 {"(SELECT space_id FROM finance_postings WHERE expense_id=finance_expenses.id)"}else{"NULL"}))?.exists([])? {
            return Err("Hay movimientos con cuentas o vínculos incompatibles.".into());
        }
        let mut dates=db.prepare("SELECT paid_on FROM finance_transfers UNION SELECT paid_on FROM finance_incomes
          UNION SELECT paid_on FROM finance_expenses UNION SELECT paid_on FROM finance_personal_payments
          UNION SELECT due_date FROM finance_installments UNION SELECT due_date FROM finance_renewals
          UNION SELECT next_date FROM finance_renewals UNION SELECT due_date FROM finance_personal_payments
          UNION SELECT opening_on FROM finance_accounts WHERE opening_on IS NOT NULL")?;
        for day in dates.query_map([], |r| r.get::<_, String>(0))? {
            super::dates::parse(&day?)?;
        }
    }
    if version >= 4 {
        db.prepare("SELECT id,customer_id,project_id,mode,amount_cents,billing_day,first_period,first_due_date,
                    next_period,due_month_offset,paused FROM finance_services LIMIT 0")?;
        super::services::validate_project_links(db)?;
    }
    if version >= 6 {
        // Check the same monetary bounds and JSON fields that opening the ledger will use.
        super::report::snapshot(db, super::dates::parse("9998-12-31")?)?;
    }
    Ok(())
}

/// Read-only check for backup validation before replacing the user's database.
pub fn validate_snapshot(db: &Connection) -> Result<(), String> {
    validate(db).map_err(|e| e.to_string())
}
