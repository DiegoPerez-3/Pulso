-- Every customer in v3 has exactly one service. Reuse that id for the service
-- so prior receipts, installment ids and idempotency keys retain their meaning.
ALTER TABLE finance_initial_incomes RENAME TO finance_initial_incomes_v3;
ALTER TABLE finance_installments RENAME TO finance_installments_v3;
ALTER TABLE finance_incomes RENAME TO finance_incomes_v3;
ALTER TABLE finance_customers RENAME TO finance_customers_v3;

CREATE TABLE finance_customers (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
CREATE TABLE finance_services (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES finance_customers(id),
    project_id TEXT,
    mode TEXT NOT NULL CHECK(mode IN ('monthly','oneoff','none')),
    amount_cents INTEGER CHECK(amount_cents > 0),
    billing_day INTEGER CHECK(billing_day BETWEEN 1 AND 31),
    first_period TEXT,
    first_due_date TEXT,
    next_period TEXT,
    due_month_offset INTEGER NOT NULL DEFAULT 0,
    paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
    UNIQUE(customer_id, project_id),
    CHECK(
        (mode='monthly' AND amount_cents IS NOT NULL AND billing_day IS NOT NULL
          AND first_period IS NOT NULL AND next_period IS NOT NULL)
        OR (mode='oneoff' AND amount_cents IS NOT NULL AND billing_day IS NULL AND next_period IS NULL AND paused=0)
        OR (mode='none' AND amount_cents IS NULL AND billing_day IS NULL AND first_period IS NULL
          AND first_due_date IS NULL AND next_period IS NULL AND paused=0)
    )
) STRICT;
CREATE TABLE finance_incomes (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    service_id TEXT NOT NULL REFERENCES finance_services(id),
    description TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    UNIQUE(id,service_id)
) STRICT;
CREATE TABLE finance_installments (
    id TEXT PRIMARY KEY,
    service_id TEXT NOT NULL REFERENCES finance_services(id),
    period TEXT NOT NULL,
    due_date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    income_id TEXT,
    UNIQUE(service_id,period),
    FOREIGN KEY(income_id,service_id) REFERENCES finance_incomes(id,service_id)
) STRICT;
CREATE TABLE finance_initial_incomes (
    income_id TEXT PRIMARY KEY REFERENCES finance_incomes(id),
    source_row INTEGER NOT NULL UNIQUE CHECK(source_row > 0),
    date_precision TEXT NOT NULL CHECK(date_precision IN ('accumulated','effective')),
    paid_through TEXT,
    next_due_date TEXT,
    recovered_cents INTEGER NOT NULL CHECK(recovered_cents >= 0),
    diego_cents INTEGER NOT NULL CHECK(diego_cents >= 0),
    brother_cents INTEGER NOT NULL CHECK(brother_cents >= 0),
    collection_mode TEXT NOT NULL CHECK(collection_mode IN ('once','recurring','paused')),
    CHECK(
        (collection_mode='once' AND paid_through IS NULL AND next_due_date IS NULL AND date_precision='effective')
        OR (collection_mode!='once' AND paid_through IS NOT NULL AND next_due_date IS NOT NULL)
    )
) STRICT;
ALTER TABLE finance_domains ADD COLUMN project_id TEXT;

INSERT INTO finance_customers SELECT id,name FROM finance_customers_v3;
WITH first_bills AS (
    SELECT i.customer_id, min(i.period) AS period FROM finance_installments_v3 i GROUP BY i.customer_id
), opening AS (
    SELECT i.customer_id, i.amount_cents, o.next_due_date
    FROM finance_initial_incomes_v3 o JOIN finance_incomes_v3 i ON i.id=o.income_id
)
INSERT INTO finance_services(
    id,customer_id,mode,amount_cents,billing_day,first_period,first_due_date,next_period,paused)
SELECT c.id,c.id,CASE WHEN c.monthly_cents IS NULL THEN 'oneoff' ELSE 'monthly' END,
       coalesce(c.monthly_cents,o.amount_cents),c.billing_day,
       coalesce(substr(o.next_due_date,1,7),b.period,c.next_period),
       coalesce(o.next_due_date,i.due_date),c.next_period,c.paused
FROM finance_customers_v3 c
LEFT JOIN opening o ON o.customer_id=c.id
LEFT JOIN first_bills b ON b.customer_id=c.id
LEFT JOIN finance_installments_v3 i ON i.customer_id=c.id AND i.period=b.period;
INSERT INTO finance_incomes SELECT seq,id,customer_id,description,paid_on,amount_cents FROM finance_incomes_v3;
INSERT INTO finance_installments SELECT id,customer_id,period,due_date,amount_cents,income_id FROM finance_installments_v3;
INSERT INTO finance_initial_incomes
SELECT income_id,source_row,date_precision,paid_through,next_due_date,recovered_cents,diego_cents,brother_cents,collection_mode
FROM finance_initial_incomes_v3;
DROP TABLE finance_initial_incomes_v3;
DROP TABLE finance_installments_v3;
DROP TABLE finance_incomes_v3;
DROP TABLE finance_customers_v3;
UPDATE finance_meta SET version=4 WHERE id=1;
