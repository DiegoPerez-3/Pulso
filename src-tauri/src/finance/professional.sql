-- Keep all legacy receipt links and the frozen opening reconciliation intact.
CREATE TABLE IF NOT EXISTS finance_budgets (
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    project_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
    PRIMARY KEY(space_id,currency,project_id)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_postings (
    income_id TEXT UNIQUE REFERENCES finance_incomes(id) ON DELETE CASCADE,
    expense_id TEXT UNIQUE REFERENCES finance_expenses(id) ON DELETE CASCADE,
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    project_id TEXT,
    CHECK((income_id IS NULL)<>(expense_id IS NULL))
) STRICT;

CREATE TABLE IF NOT EXISTS finance_obligations (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    project_id TEXT,
    payable INTEGER NOT NULL CHECK(payable IN (0,1)),
    customer_id TEXT REFERENCES finance_customers(id),
    party TEXT NOT NULL CHECK(length(trim(party)) BETWEEN 1 AND 100),
    description TEXT NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 200),
    due_date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
    reimbursement_id TEXT UNIQUE REFERENCES finance_expenses(id) ON DELETE CASCADE,
    CHECK(reimbursement_id IS NULL OR payable=0)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_applications (
    income_id TEXT REFERENCES finance_incomes(id) ON DELETE CASCADE,
    expense_id TEXT REFERENCES finance_expenses(id) ON DELETE CASCADE,
    installment_id TEXT REFERENCES finance_installments(id),
    obligation_id TEXT REFERENCES finance_obligations(id),
    amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
    CHECK((income_id IS NULL)<>(expense_id IS NULL)),
    CHECK((installment_id IS NULL)<>(obligation_id IS NULL)),
    CHECK(installment_id IS NULL OR expense_id IS NULL),
    UNIQUE(income_id,installment_id), UNIQUE(income_id,obligation_id), UNIQUE(expense_id,obligation_id)
) STRICT;
CREATE INDEX IF NOT EXISTS finance_applied_installment ON finance_applications(installment_id);
CREATE INDEX IF NOT EXISTS finance_applied_obligation ON finance_applications(obligation_id);

CREATE TABLE IF NOT EXISTS finance_rules (
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    effective_on TEXT NOT NULL,
    recovery TEXT NOT NULL CHECK(recovery IN ('oldest','newest','none')),
    participants TEXT NOT NULL CHECK(json_valid(participants)),
    PRIMARY KEY(space_id,currency,effective_on)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_payouts (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL,
    currency TEXT NOT NULL,
    account_id TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    person TEXT NOT NULL CHECK(length(trim(person)) BETWEEN 1 AND 100),
    amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
    FOREIGN KEY(account_id,space_id,currency) REFERENCES finance_accounts(id,space_id,currency)
) STRICT;
UPDATE finance_meta SET version=8 WHERE id=1;
