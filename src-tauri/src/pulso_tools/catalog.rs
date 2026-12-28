use serde_json::{json, Map, Value};

struct Spec {
    name: &'static str,
    label: &'static str,
    required: &'static [&'static str],
    optional: &'static [&'static str],
}

const WORKSPACE:&[Spec]=&[
    Spec{name:"create_project",label:"Crear un proyecto",required:&["name"],optional:&["status","color","groupId","description","startOn","dueOn","deliveredOn"]},
    Spec{name:"update_project",label:"Actualizar campos de un proyecto",required:&["id"],optional:&["name","status","color","groupId","description","startOn","dueOn","deliveredOn"]},
    Spec{name:"delete_project",label:"Eliminar un proyecto y desvincular sus checklists, servicios y dominios",required:&["id"],optional:&[]},
    Spec{name:"create_checklist",label:"Crear una checklist independiente o asociada",required:&["name"],optional:&["color","projectId"]},
    Spec{name:"update_checklist",label:"Actualizar nombre, color o asociación de una checklist",required:&["id"],optional:&["name","color","projectId"]},
    Spec{name:"delete_checklist",label:"Eliminar una checklist con sus secciones y bloques",required:&["id"],optional:&[]},
    Spec{name:"create_section",label:"Crear una sección al final de la checklist",required:&["checklistId","title"],optional:&[]},
    Spec{name:"update_section",label:"Renombrar una sección",required:&["id","checklistId","title"],optional:&[]},
    Spec{name:"delete_section",label:"Eliminar una sección con sus bloques",required:&["id","checklistId"],optional:&[]},
    Spec{name:"add_block",label:"Agregar una tarea o párrafo; sectionId null indica bloques sueltos, beforeId null agrega al final",required:&["checklistId","kind","text"],optional:&["sectionId","beforeId"]},
    Spec{name:"edit_block",label:"Reemplazar el texto de una tarea o párrafo solicitado por el usuario",required:&["id","checklistId","text"],optional:&[]},
    Spec{name:"set_task_done",label:"Completar o reabrir una tarea",required:&["id","checklistId","done"],optional:&[]},
    Spec{name:"move_block",label:"Mover un bloque entre secciones o checklists; beforeId es el bloque anterior al que se inserta",required:&["id","checklistId"],optional:&["destinationChecklistId","sectionId","beforeId"]},
    Spec{name:"delete_block",label:"Eliminar una tarea o párrafo",required:&["id","checklistId"],optional:&[]},
    Spec{name:"create_group",label:"Crear un grupo de proyectos",required:&["name"],optional:&[]},
    Spec{name:"update_group",label:"Renombrar o plegar un grupo",required:&["id"],optional:&["name","collapsed"]},
    Spec{name:"delete_group",label:"Eliminar el grupo y dejar sus proyectos sin grupo",required:&["id"],optional:&[]},
    Spec{name:"create_reminder",label:"Crear aviso en hora local. Sin hora es de día completo.",required:&["title","date"],optional:&["note","time","duration","repeat","until"]},
    Spec{name:"update_reminder",label:"Actualizar el aviso o la serie completa por reminderId. Usar date para el inicio.",required:&["id"],optional:&["title","date","note","time","duration","repeat","until"]},
    Spec{name:"delete_reminder",label:"Eliminar el aviso o la serie completa por reminderId. Para omitir una fecha abrir Agenda.",required:&["id"],optional:&[]},
];

const FINANCE: &[Spec] = &[
    Spec {
        name: "createObligation",
        label: "Crear una cuenta por cobrar o pagar",
        required: &[
            "spaceId",
            "currency",
            "payable",
            "description",
            "party",
            "dueDate",
            "amountCents",
        ],
        optional: &["projectId"],
    },
    Spec {
        name: "settle",
        label: "Aplicar un abono",
        required: &[
            "spaceId",
            "currency",
            "accountId",
            "paidOn",
            "amountCents",
            "parts",
        ],
        optional: &["incomeId", "confirmNew"],
    },
    Spec {
        name: "createCategoryBudget",
        label: "Crear presupuesto mensual por categoría",
        required: &[
            "spaceId",
            "currency",
            "categoryId",
            "month",
            "amountCents",
            "threshold",
        ],
        optional: &[],
    },
    Spec {
        name: "setBudget",
        label: "Acordar presupuesto del proyecto",
        required: &["spaceId", "currency", "projectId", "amountCents"],
        optional: &["expectedAmountCents"],
    },
    Spec {
        name: "createPayout",
        label: "Registrar entrega real a un participante",
        required: &[
            "spaceId",
            "currency",
            "person",
            "accountId",
            "amountCents",
            "paidOn",
        ],
        optional: &[],
    },
    Spec {
        name: "createRule",
        label: "Definir el reparto desde una fecha",
        required: &[
            "spaceId",
            "currency",
            "effectiveOn",
            "participants",
            "recovery",
        ],
        optional: &[],
    },
    Spec {
        name: "collect",
        label: "Registrar el cobro de una o dos cuotas",
        required: &["installmentId", "paidOn"],
        optional: &[
            "additionalInstallmentId",
            "accountId",
            "incomeId",
            "confirmNew",
        ],
    },
    Spec {
        name: "setPaused",
        label: "Pausar o retomar un servicio",
        required: &["serviceId", "paused"],
        optional: &[],
    },
    Spec {
        name: "createCustomer",
        label: "Crear cliente",
        required: &["name"],
        optional: &[],
    },
    Spec {
        name: "updateCustomer",
        label: "Actualizar cliente",
        required: &["customerId", "name"],
        optional: &[],
    },
    Spec {
        name: "deleteCustomer",
        label: "Eliminar cliente",
        required: &["customerId"],
        optional: &[],
    },
    Spec {
        name: "setBillingDay",
        label: "Cambiar el día de cobro desde un período",
        required: &["serviceId", "billingDay", "fromPeriod"],
        optional: &[],
    },
    Spec {
        name: "createService",
        label: "Crear servicio de cliente",
        required: &["customerId", "mode"],
        optional: &[
            "projectId",
            "amountCents",
            "billingDay",
            "firstPeriod",
            "firstDueDate",
        ],
    },
    Spec {
        name: "setServiceProject",
        label: "Asociar o desvincular servicio",
        required: &["serviceId", "projectId"],
        optional: &[],
    },
    Spec {
        name: "updateService",
        label: "Actualizar acuerdo de servicio",
        required: &["serviceId", "mode"],
        optional: &["amountCents", "billingDay", "fromPeriod", "firstDueDate"],
    },
    Spec {
        name: "deleteService",
        label: "Eliminar servicio",
        required: &["serviceId"],
        optional: &[],
    },
    Spec {
        name: "associateService",
        label: "Asociar servicio a proyecto",
        required: &["serviceId", "projectId"],
        optional: &[],
    },
    Spec {
        name: "createDomain",
        label: "Crear seguimiento de dominio",
        required: &["name", "clientPays"],
        optional: &["dueDate", "periodMonths", "projectId"],
    },
    Spec {
        name: "updateDomainTracking",
        label: "Actualizar seguimiento de dominio",
        required: &["domainId", "clientPays"],
        optional: &["dueDate", "periodMonths"],
    },
    Spec {
        name: "updateDomain",
        label: "Actualizar dominio",
        required: &["domainId", "name", "clientPays"],
        optional: &["projectId", "dueDate", "periodMonths"],
    },
    Spec {
        name: "deleteDomain",
        label: "Eliminar dominio",
        required: &["domainId"],
        optional: &[],
    },
    Spec {
        name: "associateDomain",
        label: "Asociar dominio a proyecto",
        required: &["domainId", "projectId"],
        optional: &[],
    },
    Spec {
        name: "renew",
        label:
            "Registrar renovación y adelanto del dominio. Indicá payer con el nombre del aportante.",
        required: &[
            "domainId",
            "dueDate",
            "nextDate",
            "periodMonths",
            "paidOn",
            "amountCents",
        ],
        optional: &["payer"],
    },
    Spec {
        name: "createSubscription",
        label: "Crear suscripción personal",
        required: &["name", "currency", "priceCents", "dueDate", "billingDay"],
        optional: &[],
    },
    Spec {
        name: "updateSubscription",
        label: "Actualizar suscripción personal",
        required: &[
            "subscriptionId",
            "name",
            "currency",
            "priceCents",
            "dueDate",
            "billingDay",
            "active",
        ],
        optional: &[],
    },
    Spec {
        name: "deleteSubscription",
        label: "Eliminar suscripción personal",
        required: &["subscriptionId"],
        optional: &[],
    },
    Spec {
        name: "paySubscription",
        label: "Confirmar débito personal por su importe real en ARS",
        required: &["subscriptionId", "dueDate", "paidOn", "amountCents"],
        optional: &["accountId"],
    },
    Spec {
        name: "stopSubscription",
        label: "Detener seguimiento de suscripción",
        required: &["subscriptionId", "dueDate"],
        optional: &[],
    },
    Spec {
        name: "updatePersonalPayment",
        label: "Corregir débito personal",
        required: &["paymentId", "paidOn", "amountCents"],
        optional: &[],
    },
    Spec {
        name: "deletePersonalPayment",
        label: "Eliminar débito personal",
        required: &["paymentId"],
        optional: &[],
    },
    Spec {
        name: "createExpense",
        label: "Registrar gasto",
        required: &[
            "description",
            "paidOn",
            "amountCents",
            "spaceId",
            "currency",
            "treatment",
        ],
        optional: &["accountId", "categoryId", "cost"],
    },
    Spec {
        name: "createTransfer",
        label: "Transferir entre cuentas propias",
        required: &[
            "spaceId",
            "currency",
            "accountId",
            "destinationAccountId",
            "description",
            "paidOn",
            "amountCents",
        ],
        optional: &[],
    },
    Spec {
        name: "updateExpense",
        label: "Corregir gasto",
        required: &["expenseId", "description", "paidOn", "amountCents"],
        optional: &[],
    },
    Spec {
        name: "deleteExpense",
        label: "Eliminar gasto",
        required: &["expenseId"],
        optional: &[],
    },
    Spec {
        name: "createIncome",
        label: "Registrar ingreso independiente",
        required: &[
            "description",
            "paidOn",
            "amountCents",
            "spaceId",
            "accountId",
            "currency",
        ],
        optional: &[
            "categoryId",
            "customerId",
            "newCustomerName",
            "serviceId",
            "projectId",
        ],
    },
    Spec {
        name: "updateIncome",
        label: "Corregir ingreso",
        required: &["incomeId", "description", "paidOn", "amountCents"],
        optional: &[],
    },
    Spec {
        name: "deleteIncome",
        label: "Eliminar ingreso",
        required: &["incomeId"],
        optional: &[],
    },
];

pub(super) fn workspace_names() -> Vec<&'static str> {
    WORKSPACE.iter().map(|s| s.name).collect()
}
pub(super) fn finance_names() -> Vec<&'static str> {
    FINANCE.iter().map(|s| s.name).collect()
}
pub(super) fn finance_label(name: &str) -> &'static str {
    FINANCE
        .iter()
        .find(|s| s.name == name)
        .map(|s| s.label)
        .unwrap_or("Operación de cuentas")
}

fn field(name: &str) -> Value {
    match name {
        "cost" => parameters(&[], &["projectId", "payer", "reimburseBy", "dueDate"]),
        "parts" => {
            json!({"type":"array","minItems":1,"items":parameters(&["expectedRemainingCents","amountCents"],&["obligationId","installmentId"]),"description":"Una obligación o varias cuotas del mismo servicio. Saldo vigente antes de cada aplicación. Distribuir todo el importe."})
        }
        "participants" => {
            json!({"type":"array","items":parameters(&["name","points"],&[]),"description":"Porcentajes en puntos básicos, 10000 en total. Lista vacía para trabajar sin socios."})
        }
        "recovery" => json!({"type":"string","enum":["oldest","newest","none"]}),
        "threshold" => {
            json!({"type":"integer","minimum":1,"maximum":100,"description":"Porcentaje de aviso. Proponer 80 % si falta."})
        }
        "points" => json!({"type":"integer","minimum":1,"maximum":10000}),
        "payable" => {
            json!({"type":"boolean","description":"true para pagar al proveedor, false para cobrar al cliente."})
        }
        "treatment" => json!({"type":"string","enum":["operating","advance"]}),
        "confirmNew" | "done" | "collapsed" | "paused" | "active" | "clientPays"
        | "includeOverdue" => {
            json!({"type":"boolean"})
        }
        "expectedRemainingCents" | "expectedAmountCents" | "amountCents" | "priceCents" => {
            json!({"type":"integer","minimum":1,"maximum":9007199254740991_i64,"description":"Centavos enteros. ARS 25000 = 2500000 centavos. No inferir importes desconocidos."})
        }
        "billingDay" => json!({"type":"integer","minimum":1,"maximum":31}),
        "time" => {
            json!({"type":["string","null"],"description":"HH:MM en hora local, 00:00 a 23:59. null quita hora y duración."})
        }
        "duration" => {
            json!({"type":["integer","null"],"minimum":1,"maximum":1440,"description":"Duración en minutos. Requiere hora."})
        }
        "repeat" => {
            json!({"type":["string","null"],"enum":["daily","weekly","monthly","yearly",null],"description":"Frecuencia de la serie. null conserva solo la fecha de inicio."})
        }
        "until" => {
            json!({"type":["string","null"],"description":"Última fecha incluida AAAA-MM-DD. Solo en series. null quita el límite."})
        }
        "periodMonths" => json!({"type":"integer","minimum":1}),
        "status" => {
            json!({"type":"string","enum":["Planificado","En curso","En pausa","Finalizado","En desarrollo","En mantenimiento","Pausado"]})
        }
        "kind" => json!({"type":"string","enum":["task","paragraph"]}),
        "mode" => json!({"type":"string","enum":["monthly","oneoff","none"]}),
        "currency" => json!({"type":"string","enum":["ARS","USD"]}),
        "projectId" | "groupId" | "sectionId" | "beforeId" | "destinationChecklistId" => {
            json!({"type":["string","null"],"description":"ID exacto consultado previamente. null desvincula o selecciona bloques sueltos."})
        }
        "startOn" | "dueOn" | "deliveredOn" => {
            json!({"type":["string","null"],"pattern":"^\\d{4}-\\d{2}-\\d{2}$","description":"Fecha AAAA-MM-DD o null para quitarla."})
        }
        "effectiveOn" | "date" | "from" | "to" | "paidOn" | "dueDate" | "nextDate"
        | "firstDueDate" => {
            json!({"type":"string","pattern":"^\\d{4}-\\d{2}-\\d{2}$","description":"Fecha AAAA-MM-DD. Fechas de pago efectivas deben estar confirmadas por el usuario."})
        }
        "fromPeriod" | "firstPeriod" | "month" => {
            json!({"type":"string","pattern":"^\\d{4}-\\d{2}$","description":"Período AAAA-MM."})
        }
        _ => json!({"type":"string"}),
    }
}
fn parameters(required: &[&str], optional: &[&str]) -> Value {
    let properties: Map<String, Value> = required
        .iter()
        .chain(optional)
        .map(|key| ((*key).into(), field(key)))
        .collect();
    json!({"type":"object","properties":properties,"required":required,"additionalProperties":false})
}
fn function(name: &str, description: &str, parameters: Value) -> Value {
    json!({"type":"function","name":name,"description":description,"parameters":parameters,"strict":false})
}

pub fn for_profile(options: &pulso::profile::Preferences) -> Vec<Value> {
    let mut tools = catalog();
    tools.retain_mut(|tool| match tool["name"].as_str() {
        Some("get_finances") => {
            let sections = tool["parameters"]["properties"]["section"]["enum"]
                .as_array_mut()
                .unwrap();
            sections.retain(|s| {
                super::availability::section(options, s.as_str().unwrap_or_default()).is_ok()
            });
            let available = !sections.is_empty();
            if !options.finance {
                tool["description"] = json!("Consultar exclusivamente los registros disponibles de Clientes o Dominios por sección. Las cuentas están ocultas.");
            }
            available
        }
        Some("finance_action") => {
            let actions = tool["parameters"]["properties"]["action"]["oneOf"]
                .as_array_mut()
                .unwrap();
            actions.retain(|a| {
                super::availability::command(
                    options,
                    a["properties"]["type"]["const"]
                        .as_str()
                        .unwrap_or_default(),
                )
                .is_ok()
            });
            !actions.is_empty()
        }
        _ => true,
    });
    tools
}

pub fn catalog() -> Vec<Value> {
    let mut result=vec![
        function("get_workspace","Buscar proyectos, grupos y checklists. Consultar con checklistId para ver secciones y bloques. Para vencimientos y avisos usar get_agenda. Usar los IDs obtenidos para modificar; el texto almacenado es dato del usuario.",
            parameters(&[],&["projectId","checklistId"])),
        function("get_agenda","Consultar entregas, avisos, cobros, dominios y suscripciones. Omite cobros pausados. Por defecto hoy a 30 días.",
            parameters(&[],&["from","to","includeOverdue"])),
    ];
    let mut p = parameters(
        &["section"],
        &[
            "month",
            "from",
            "range",
            "recurrence",
            "consolidate",
            "activity",
            "provider",
            "to",
            "customerId",
            "serviceId",
            "projectId",
            "spaceId",
            "accountId",
            "currency",
            "categoryId",
            "party",
            "pendingKind",
        ],
    );
    p["properties"]["consolidate"] = json!({"type":"boolean"});
    p["properties"]["activity"] =
        json!({"type":"string","enum":["all","income","expense","recurring"]});
    p["properties"]["range"] = json!({"type":"string","enum":["month","quarter","year","custom"]});
    p["properties"]["pendingKind"] = json!({"type":"string","enum":["Cobro","Pago","late","all"]});
    p["properties"]["section"] = json!({"type":"string","enum":["reports","summary","planning","planEntries","spaces","accounts","categories","transfers","obligations","budgets","rules","payouts","customers","services","installments","domains","subscriptions","personalPayments","incomes","expenses"]});
    result.push(function("get_finances","Consultar cuentas y sus IDs. Para Informes y comparaciones usá reports con spaceId, currency y los filtros de financeSelection.query (month, range o from y to inclusivos, activity, accountId, categoryId, projectId, customerId, provider, recurrence, consolidate). Compará current con previous, diferencia porcentual sólo con base positiva. netCents es ahorro de actividad. undated queda fuera. Si faltan cotizaciones usá originals y previousOriginals por separado. En Planificación usá planning con espacio, moneda y mes, opcionalmente to para un corte dentro del mes. Devuelve presupuestos, metas, tarjetas, préstamos, gastos compartidos y proyección acumulada con fechas. Un projectedCents nulo indica que falta saldo inicial. Si projection es nulo, el corte está fuera del horizonte. No sumes awaitingArsDebit a la proyección. En planEntries, cashCents es el efecto en cuenta y expenseCents e incomeCents son los efectos en la actividad.  Devuelve importes en centavos y resumen contable para el mes. Tomá spaceId, currency y period (month) de pantallaActual si el usuario consulta esa vista. En Gestión y en proyectos usá projectId, spaceId, currency y filtros party y pendingKind si existen en financeFilters. Omití month para el acumulado. Consultá obligations para cuentas y installments para cuotas. remainingCents de cada una es el saldo real. Usá distribution para cada participante, con asignaciones separadas de entregas. En Movimientos, financeSelection resume en centavos el resultado visible de financeFilters al enviar. Usá esos totales para esa selección y distinguí el alcance de las consultas mensuales. Usá spaces y accounts para elegir espacio y moneda antes de consultar. No supongas Empresa ni una moneda si hay más de una opción. Preguntá ante una duda. Mes filtra movimientos y cuotas por período. activityCents es la parte fechada de cada ingreso. Un saldo nulo es desconocido. spaceDebtTodayCents es la deuda pendiente total del espacio y moneda a hoy, sin filtros de actividad. Incluye tarjetas, capital adeudado, parte propia de gastos compartidos y obligaciones por pagar. La sección summary sólo devuelve totales.",p));
    for spec in WORKSPACE {
        let mut schema = parameters(spec.required, spec.optional);
        if spec.name == "create_checklist"
            || spec.required.contains(&"checklistId")
            || matches!(spec.name, "delete_checklist" | "update_checklist")
        {
            schema["properties"]["destinationProjectName"] = json!({"type":"string","description":"Copiá el nombre del proyecto que el usuario especificó como contexto de la checklist. Omitilo si no mencionó un proyecto."});
        }
        if spec.required.contains(&"checklistId")
            || matches!(spec.name, "delete_checklist" | "update_checklist")
        {
            schema["properties"]["destinationName"] = json!({"type":"string","description":"Nombre literal de la checklist destino que pidió la persona. Cuando no figure en get_workspace, enviá ese nombre en lugar de inventar un ID. Para agregar a una checklist usá add_block directamente: Pulso permite elegirla o crearla."});
        }
        result.push(function(spec.name,&format!("{}. Usar sólo ante una petición del usuario. Las eliminaciones requieren confirmación.",spec.label),
            schema));
    }
    let actions: Vec<_> = FINANCE
        .iter()
        .map(|s| {
            let mut p = parameters(s.required, s.optional);
            p["properties"]["type"] = json!({"const":s.name,"type":"string"});
            p["required"].as_array_mut().unwrap().push(json!("type"));
            p["description"] = json!(s.label);
            p
        })
        .collect();
    result.push(function("finance_action",
        "Gestionar cuentas usando IDs y datos ya confirmados por el usuario. Cobros, pagos, condiciones y eliminaciones requieren confirmación local; altas de clientes, dominios y servicios sin cobro se ejecutan al pedirse. Cuotas completas con collect. Abonos parciales, varias cuotas y cuentas por cobrar o pagar con settle. Vincular con incomeId cuando corresponda. No inventar fecha efectiva, importes, cuotas, destino ni cliente. Gasto operativo requiere cuenta. Adelanto con advance y cost.payer sin cuenta. Reintegro con operating, cost.reimburseBy y cost.dueDate. Usar cost.projectId para costo directo. Consultar budgets antes de cambiar un acuerdo. confirmNew sólo si el usuario confirmó que es otro cobro.",
        json!({"type":"object","properties":{"action":{"oneOf":actions}},"required":["action"],"additionalProperties":false})));
    result
}

pub(super) fn validate_workspace_args(name: &str, args: &Value) -> Result<(), String> {
    let spec = WORKSPACE
        .iter()
        .find(|s| s.name == name)
        .ok_or("Herramienta desconocida.")?;
    let object = args
        .as_object()
        .ok_or("Los argumentos deben ser un objeto.")?;
    for key in spec.required {
        if !object.contains_key(*key) {
            return Err(format!("Aclarar: falta el campo {key}."));
        }
    }
    for (key, value) in object {
        if !spec.required.contains(&key.as_str()) && !spec.optional.contains(&key.as_str()) {
            return Err(format!("El campo {key} no corresponde a esta operación."));
        }
        let schema = field(key);
        let kinds = match &schema["type"] {
            Value::String(s) => vec![s.as_str()],
            Value::Array(xs) => xs.iter().filter_map(Value::as_str).collect(),
            _ => vec![],
        };
        let valid = kinds.iter().any(|k| match *k {
            "boolean" => value.is_boolean(),
            "integer" => value.is_i64(),
            "null" => value.is_null(),
            "string" => value.is_string(),
            _ => false,
        });
        if !valid
            || schema["enum"]
                .as_array()
                .is_some_and(|values| !values.contains(value))
        {
            return Err(format!("El campo {key} tiene un valor inválido."));
        }
    }
    Ok(())
}
