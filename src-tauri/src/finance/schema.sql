CREATE TABLE IF NOT EXISTS finance_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS finance_customers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    monthly_cents INTEGER NOT NULL CHECK (monthly_cents > 0),
    billing_day INTEGER NOT NULL CHECK (billing_day BETWEEN 1 AND 31),
    next_period TEXT NOT NULL,
    paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1))
) STRICT;

CREATE TABLE IF NOT EXISTS finance_incomes (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    customer_id TEXT NOT NULL REFERENCES finance_customers(id),
    description TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_installments (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES finance_customers(id),
    period TEXT NOT NULL,
    due_date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    income_id TEXT REFERENCES finance_incomes(id),
    UNIQUE (customer_id, period)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_expenses (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_domains (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    project_name TEXT NOT NULL,
    due_date TEXT NOT NULL,
    period_months INTEGER NOT NULL CHECK (period_months > 0)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_renewals (
    domain_id TEXT NOT NULL REFERENCES finance_domains(id),
    due_date TEXT NOT NULL,
    next_date TEXT NOT NULL,
    period_months INTEGER NOT NULL CHECK (period_months > 0),
    expense_id TEXT NOT NULL UNIQUE REFERENCES finance_expenses(id),
    PRIMARY KEY (domain_id, due_date)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_subscriptions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    currency TEXT NOT NULL CHECK (currency IN ('ARS', 'USD')),
    price_cents INTEGER NOT NULL CHECK (price_cents > 0),
    due_date TEXT NOT NULL,
    billing_day INTEGER NOT NULL CHECK (billing_day BETWEEN 1 AND 31),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
) STRICT;

CREATE TABLE IF NOT EXISTS finance_personal_payments (
    id TEXT PRIMARY KEY,
    subscription_id TEXT NOT NULL REFERENCES finance_subscriptions(id),
    due_date TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    UNIQUE (subscription_id, due_date)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_requests (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL
) STRICT;
