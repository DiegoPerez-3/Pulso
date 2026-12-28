CREATE TABLE IF NOT EXISTS finance_initial_import (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    imported_on TEXT NOT NULL,
    expense_cents INTEGER NOT NULL CHECK (expense_cents >= 0),
    income_cents INTEGER NOT NULL CHECK (income_cents >= 0),
    recovered_cents INTEGER NOT NULL CHECK (recovered_cents >= 0),
    remaining_cents INTEGER NOT NULL CHECK (remaining_cents >= 0),
    source_json TEXT NOT NULL CHECK (json_valid(source_json))
) STRICT;

CREATE TABLE IF NOT EXISTS finance_initial_incomes (
    income_id TEXT PRIMARY KEY REFERENCES finance_incomes(id),
    source_row INTEGER NOT NULL UNIQUE CHECK (source_row > 0),
    date_precision TEXT NOT NULL CHECK (date_precision IN ('accumulated', 'effective')),
    paid_through TEXT NOT NULL,
    next_due_date TEXT NOT NULL,
    recovered_cents INTEGER NOT NULL CHECK (recovered_cents >= 0),
    diego_cents INTEGER NOT NULL CHECK (diego_cents >= 0),
    brother_cents INTEGER NOT NULL CHECK (brother_cents >= 0)
) STRICT;

CREATE TABLE IF NOT EXISTS finance_initial_expenses (
    expense_id TEXT PRIMARY KEY REFERENCES finance_expenses(id),
    source_row INTEGER NOT NULL UNIQUE CHECK (source_row > 0),
    recovered_cents INTEGER NOT NULL CHECK (recovered_cents >= 0)
) STRICT;
