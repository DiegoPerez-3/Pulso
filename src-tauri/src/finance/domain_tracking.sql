ALTER TABLE finance_renewals RENAME TO finance_renewals_v4;
ALTER TABLE finance_domains RENAME TO finance_domains_v4;

CREATE TABLE finance_domains (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    project_name TEXT NOT NULL,
    due_date TEXT,
    period_months INTEGER CHECK (period_months > 0),
    project_id TEXT,
    client_pays INTEGER NOT NULL DEFAULT 0 CHECK (client_pays IN (0, 1))
) STRICT;

CREATE TABLE finance_renewals (
    domain_id TEXT NOT NULL REFERENCES finance_domains(id),
    due_date TEXT NOT NULL,
    next_date TEXT NOT NULL,
    period_months INTEGER NOT NULL CHECK (period_months > 0),
    expense_id TEXT NOT NULL UNIQUE REFERENCES finance_expenses(id),
    PRIMARY KEY (domain_id, due_date)
) STRICT;

INSERT INTO finance_domains (id,name,project_name,due_date,period_months,project_id)
SELECT id,name,project_name,due_date,period_months,project_id FROM finance_domains_v4;
INSERT INTO finance_renewals (domain_id,due_date,next_date,period_months,expense_id)
SELECT domain_id,due_date,next_date,period_months,expense_id FROM finance_renewals_v4;
DROP TABLE finance_renewals_v4;
DROP TABLE finance_domains_v4;

UPDATE finance_meta SET version=5 WHERE id=1;
