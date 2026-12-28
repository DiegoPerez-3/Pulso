-- Rebuild only the four tables connected by these foreign keys. Callers hold
-- BEGIN IMMEDIATE, with foreign_keys enabled, throughout the migration.
ALTER TABLE finance_initial_incomes RENAME TO finance_initial_incomes_v2;
ALTER TABLE finance_installments RENAME TO finance_installments_v2;
ALTER TABLE finance_incomes RENAME TO finance_incomes_v2;
ALTER TABLE finance_customers RENAME TO finance_customers_v2;

CREATE TABLE finance_customers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    monthly_cents INTEGER CHECK (monthly_cents > 0),
    billing_day INTEGER CHECK (billing_day BETWEEN 1 AND 31),
    next_period TEXT,
    paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
    CHECK (
        (monthly_cents IS NULL AND billing_day IS NULL AND next_period IS NULL AND paused = 0)
        OR
        (monthly_cents IS NOT NULL AND billing_day IS NOT NULL AND next_period IS NOT NULL)
    )
) STRICT;

CREATE TABLE finance_incomes (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    customer_id TEXT NOT NULL REFERENCES finance_customers(id),
    description TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
) STRICT;

CREATE TABLE finance_installments (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES finance_customers(id),
    period TEXT NOT NULL,
    due_date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    income_id TEXT REFERENCES finance_incomes(id),
    UNIQUE (customer_id, period)
) STRICT;

CREATE TABLE finance_initial_incomes (
    income_id TEXT PRIMARY KEY REFERENCES finance_incomes(id),
    source_row INTEGER NOT NULL UNIQUE CHECK (source_row > 0),
    date_precision TEXT NOT NULL CHECK (date_precision IN ('accumulated', 'effective')),
    paid_through TEXT,
    next_due_date TEXT,
    recovered_cents INTEGER NOT NULL CHECK (recovered_cents >= 0),
    diego_cents INTEGER NOT NULL CHECK (diego_cents >= 0),
    brother_cents INTEGER NOT NULL CHECK (brother_cents >= 0),
    collection_mode TEXT NOT NULL CHECK (collection_mode IN ('once', 'recurring', 'paused')),
    CHECK (
        (collection_mode = 'once' AND paid_through IS NULL AND next_due_date IS NULL AND date_precision = 'effective')
        OR
        (collection_mode != 'once' AND paid_through IS NOT NULL AND next_due_date IS NOT NULL)
    )
) STRICT;

INSERT INTO finance_customers (id,name,monthly_cents,billing_day,next_period,paused)
SELECT id,name,monthly_cents,billing_day,next_period,paused FROM finance_customers_v2;
INSERT INTO finance_incomes (seq,id,customer_id,description,paid_on,amount_cents)
SELECT seq,id,customer_id,description,paid_on,amount_cents FROM finance_incomes_v2;
INSERT INTO finance_installments (id,customer_id,period,due_date,amount_cents,income_id)
SELECT id,customer_id,period,due_date,amount_cents,income_id FROM finance_installments_v2;
INSERT INTO finance_initial_incomes (
    income_id,source_row,date_precision,paid_through,next_due_date,recovered_cents,diego_cents,brother_cents,collection_mode
)
SELECT income_id,source_row,date_precision,paid_through,next_due_date,recovered_cents,diego_cents,brother_cents,'recurring'
FROM finance_initial_incomes_v2;

DROP TABLE finance_initial_incomes_v2;
DROP TABLE finance_installments_v2;
DROP TABLE finance_incomes_v2;
DROP TABLE finance_customers_v2;
UPDATE finance_meta SET version=3 WHERE id=1;
