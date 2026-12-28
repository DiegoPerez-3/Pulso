//! Compatibility with the implicit two-party ledger. Names were also payout
//! keys. Changing those keys on an existing ledger would break reconciliation.
use super::{Connection, LedgerResult};

const PARTICIPANTS: [&str; 2] = ["Participante A", "Participante B"];
// Persisted keys, not profile defaults. Keep them paired with the original
// schema for old payouts, explicit rules and previously acknowledged requests.
pub(super) const ORIGINAL_KEYS: [&str; 2] = ["Diego", "Su hermano"];

// The original v6 migration left a stable discriminator in the table schema,
// even on accounts without advances. Never infer identities from row order or
// execute text read from a backup. Explicit rules and names remain untouched.
pub(super) fn participants(db: &Connection) -> LedgerResult<[&'static str; 2]> {
    let default: String = db.query_row(
        "SELECT dflt_value FROM pragma_table_info('finance_expenses') WHERE name='advanced_by'",
        [],
        |row| row.get(0),
    )?;
    [PARTICIPANTS, ORIGINAL_KEYS]
        .into_iter()
        .find(|keys| default == format!("'{}'", keys[0]))
        .ok_or_else(|| "No se reconoce el aportante del reparto histórico.".into())
}
