//! Profile choices determine which commands Pulso can offer and run.
//! They do not grant access to external accounts or folders.
use pulso::profile::Preferences;
use serde_json::Value;

fn require(enabled: bool, label: &str) -> Result<(), String> {
    if enabled {
        Ok(())
    } else {
        Err(format!(
            "Activá {label} en Ajustes → Personalización y revisá el pedido."
        ))
    }
}

pub(crate) fn section(options: &Preferences, section: &str) -> Result<(), String> {
    match section {
        "customers" => require(options.clients, "Clientes"),
        "domains" => require(options.domains, "Dominios"),
        "services" | "installments" => require(options.billing, "Cobros y servicios"),
        _ => require(options.finance, "Finanzas"),
    }
}

pub(crate) fn command(options: &Preferences, kind: &str) -> Result<(), String> {
    match kind {
        "createCustomer" | "updateCustomer" | "deleteCustomer" => section(options, "customers"),
        "createDomain"
        | "updateDomainTracking"
        | "updateDomain"
        | "deleteDomain"
        | "associateDomain" => section(options, "domains"),
        "renew" => {
            section(options, "domains")?;
            section(options, "services")
        }
        "collect" | "setPaused" | "setBillingDay" | "createService" | "setServiceProject"
        | "updateService" | "deleteService" | "associateService" => section(options, "services"),
        // A project deletion must preserve the original atomic unlink operation.
        "unlinkProjectRelations" => Ok(()),
        _ => section(options, "summary"),
    }
}

pub(crate) fn action(options: &Preferences, value: &Value) -> Result<(), String> {
    command(options, value["type"].as_str().unwrap_or_default())?;
    if value["serviceId"].is_string()
        || value["parts"]
            .as_array()
            .is_some_and(|parts| parts.iter().any(|p| p["installmentId"].is_string()))
    {
        section(options, "services")?;
    }
    if value["customerId"].is_string() || value["newCustomerName"].is_string() {
        section(options, "customers")?;
    }
    Ok(())
}

pub(crate) fn screen(options: &Preferences, screen: &Value) -> Result<(), String> {
    match screen["page"].as_str() {
        Some("Finanzas") => section(options, "summary"),
        Some("Vencimientos") => match screen["section"].as_str() {
            Some("Clientes") => section(options, "customers"),
            Some("Dominios") => section(options, "domains"),
            Some("Suscripciones personales") => section(options, "subscriptions"),
            _ => Ok(()),
        },
        Some("Proyecto") if screen["spaceId"].is_string() => section(options, "services"),
        _ => Ok(()),
    }
}
