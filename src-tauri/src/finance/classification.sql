-- Leave the initial reconciliation and all previously recorded amounts intact.
ALTER TABLE finance_expenses ADD COLUMN provider TEXT CHECK(length(trim(provider)) BETWEEN 1 AND 100);
ALTER TABLE finance_expenses ADD COLUMN payment_method TEXT CHECK(length(trim(payment_method)) BETWEEN 1 AND 100);
ALTER TABLE finance_incomes ADD COLUMN payment_method TEXT CHECK(length(trim(payment_method)) BETWEEN 1 AND 100);
UPDATE finance_meta SET version=7 WHERE id=1;
