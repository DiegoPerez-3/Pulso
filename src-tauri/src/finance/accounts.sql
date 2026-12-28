-- The caller holds the writer lock and keeps foreign keys enabled throughout.
CREATE TABLE finance_spaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(trim(name))>0),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
) STRICT;
CREATE TABLE finance_accounts (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    name TEXT NOT NULL CHECK(length(trim(name))>0),
    kind TEXT NOT NULL CHECK(kind IN ('general','cash','bank','wallet','savings')),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    opening_on TEXT,
    opening_cents INTEGER,
    archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
    CHECK((opening_on IS NULL)=(opening_cents IS NULL)),
    CHECK(opening_cents BETWEEN -9007199254740991 AND 9007199254740991),
    UNIQUE(id,space_id,currency)
) STRICT;
CREATE TABLE finance_categories (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    name TEXT NOT NULL CHECK(length(trim(name))>0),
    archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
) STRICT;
INSERT INTO finance_spaces(id,name,currency) VALUES
    ('personal','Personal','ARS'),('company','Empresa','ARS');
INSERT INTO finance_accounts(id,space_id,name,kind,currency)
    SELECT id||':general',id,'General','general',currency FROM finance_spaces;
INSERT INTO finance_categories(id,space_id,name) VALUES
    ('personal:food','personal','Alimentación'),('personal:home','personal','Vivienda'),
    ('personal:work','personal','Trabajo'),('personal:transport','personal','Transporte'),
    ('company:services','company','Servicios'),('company:tools','company','Herramientas');

-- A single transfer describes both effects. It can never leave an orphan debit.
CREATE TABLE finance_transfers (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES finance_spaces(id),
    currency TEXT NOT NULL CHECK(currency IN ('ARS','USD')),
    account_id TEXT NOT NULL,
    destination_account_id TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    description TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
    CHECK(account_id<>destination_account_id),
    FOREIGN KEY(account_id,space_id,currency) REFERENCES finance_accounts(id,space_id,currency),
    FOREIGN KEY(destination_account_id,space_id,currency) REFERENCES finance_accounts(id,space_id,currency)
) STRICT;

-- Only the service constraint changes. Preserve seq, receipt IDs, coverage and
-- frozen opening allocations. Historical receipts have no known bank account.
ALTER TABLE finance_initial_incomes RENAME TO finance_initial_incomes_v5;
ALTER TABLE finance_installments RENAME TO finance_installments_v5;
ALTER TABLE finance_incomes RENAME TO finance_incomes_v5;
CREATE TABLE finance_incomes (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    service_id TEXT REFERENCES finance_services(id),
    description TEXT NOT NULL,
    paid_on TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
    account_id TEXT REFERENCES finance_accounts(id),
    category_id TEXT REFERENCES finance_categories(id),
    UNIQUE(id,service_id),
    CHECK(service_id IS NOT NULL OR account_id IS NOT NULL)
) STRICT;
CREATE TABLE finance_installments (
    id TEXT PRIMARY KEY,
    service_id TEXT NOT NULL REFERENCES finance_services(id),
    period TEXT NOT NULL,
    due_date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
    income_id TEXT,
    UNIQUE(service_id,period),
    FOREIGN KEY(income_id,service_id) REFERENCES finance_incomes(id,service_id)
) STRICT;
CREATE TABLE finance_initial_incomes (
    income_id TEXT PRIMARY KEY REFERENCES finance_incomes(id),
    source_row INTEGER NOT NULL UNIQUE CHECK(source_row>0),
    date_precision TEXT NOT NULL CHECK(date_precision IN ('accumulated','effective')),
    paid_through TEXT,
    next_due_date TEXT,
    recovered_cents INTEGER NOT NULL CHECK(recovered_cents>=0),
    diego_cents INTEGER NOT NULL CHECK(diego_cents>=0),
    brother_cents INTEGER NOT NULL CHECK(brother_cents>=0),
    collection_mode TEXT NOT NULL CHECK(collection_mode IN ('once','recurring','paused')),
    CHECK((collection_mode='once' AND paid_through IS NULL AND next_due_date IS NULL AND date_precision='effective')
       OR (collection_mode!='once' AND paid_through IS NOT NULL AND next_due_date IS NOT NULL))
) STRICT;
INSERT INTO finance_incomes(seq,id,service_id,description,paid_on,amount_cents)
    SELECT seq,id,service_id,description,paid_on,amount_cents FROM finance_incomes_v5;
INSERT INTO finance_installments SELECT * FROM finance_installments_v5;
INSERT INTO finance_initial_incomes SELECT * FROM finance_initial_incomes_v5;
DROP TABLE finance_initial_incomes_v5;
DROP TABLE finance_installments_v5;
DROP TABLE finance_incomes_v5;

-- v5 company spending was always advanced by the first participant. An advance has no
-- company cash effect. New operating expenses always carry an account.
ALTER TABLE finance_expenses ADD COLUMN account_id TEXT REFERENCES finance_accounts(id);
ALTER TABLE finance_expenses ADD COLUMN category_id TEXT REFERENCES finance_categories(id);
ALTER TABLE finance_expenses ADD COLUMN advanced_by TEXT DEFAULT 'Participante A'
    CHECK((advanced_by IS NULL)=(account_id IS NOT NULL));
ALTER TABLE finance_personal_payments ADD COLUMN account_id TEXT REFERENCES finance_accounts(id);
CREATE INDEX finance_installment_receipts ON finance_installments(income_id);
UPDATE finance_meta SET version=6 WHERE id=1;
