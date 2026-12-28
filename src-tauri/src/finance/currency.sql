-- Rates are ARS per USD in millionths. A conversion is one immutable
-- operation. Its quote is independent of later corrections to reporting rates.
CREATE TABLE IF NOT EXISTS finance_rates (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    quoted_on TEXT NOT NULL,
    rate_micros INTEGER NOT NULL CHECK(rate_micros BETWEEN 1 AND 9007199254740991)
) STRICT;
CREATE INDEX IF NOT EXISTS finance_rates_day ON finance_rates(space_id,quoted_on,seq);
CREATE TABLE IF NOT EXISTS finance_exchanges (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    account_id TEXT NOT NULL,
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    destination_account_id TEXT NOT NULL,
    destination_currency TEXT NOT NULL CHECK(destination_currency IN ('ARS','USD') AND currency<>destination_currency),
    paid_on TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
    received_cents INTEGER NOT NULL CHECK(received_cents BETWEEN 1 AND 9007199254740991),
    rate_micros INTEGER NOT NULL CHECK(rate_micros BETWEEN 1 AND 9007199254740991),
    FOREIGN KEY(account_id,space_id,currency) REFERENCES finance_accounts(id,space_id,currency),
    FOREIGN KEY(destination_account_id,space_id,destination_currency) REFERENCES finance_accounts(id,space_id,currency)
) STRICT;
UPDATE finance_meta SET version=10 WHERE id=1;
