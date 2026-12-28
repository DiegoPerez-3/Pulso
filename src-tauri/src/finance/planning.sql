-- Each plan has its own revision. Replaying its ordered changes produces both
-- the outstanding schedule and the cash effects, even after a reversal.
CREATE TABLE IF NOT EXISTS finance_plans (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    category_id TEXT REFERENCES finance_categories(id),
    revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
    UNIQUE(id,space_id,currency)
) STRICT;
CREATE TABLE IF NOT EXISTS finance_plan_changes (
    seq INTEGER PRIMARY KEY,
    id TEXT UNIQUE NOT NULL,
    plan_id TEXT NOT NULL,
    space_id TEXT NOT NULL,
    currency TEXT NOT NULL,
    account_id TEXT,
    recorded_on TEXT NOT NULL,
    change TEXT NOT NULL CHECK(json_valid(change)),
    reversed INTEGER NOT NULL DEFAULT 0 CHECK(reversed IN (0,1)),
    FOREIGN KEY(plan_id,space_id,currency) REFERENCES finance_plans(id,space_id,currency),
    FOREIGN KEY(account_id,space_id,currency) REFERENCES finance_accounts(id,space_id,currency)
) STRICT;
CREATE INDEX IF NOT EXISTS finance_changes_plan ON finance_plan_changes(plan_id,seq);
-- No historical prices are inferred from today's subscription settings.
CREATE TABLE IF NOT EXISTS finance_payment_prices (
    payment_id TEXT PRIMARY KEY REFERENCES finance_personal_payments(id) ON DELETE CASCADE,
    price_cents INTEGER NOT NULL CHECK(price_cents BETWEEN 1 AND 9007199254740991),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD'))
) STRICT;
UPDATE finance_meta SET version=9 WHERE id=1;
