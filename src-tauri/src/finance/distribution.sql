-- The old implicit rule only applied to Empresa in ARS. An empty ledger
-- (including an older Personal-only profile) has no split to preserve.
ALTER TABLE finance_meta ADD COLUMN legacy_distribution INTEGER NOT NULL DEFAULT 0
    CHECK (legacy_distribution IN (0,1));
ALTER TABLE finance_initial_incomes ADD COLUMN unassigned_cents INTEGER NOT NULL DEFAULT 0
    CHECK (unassigned_cents >= 0);

UPDATE finance_meta SET version=11, legacy_distribution=(
    EXISTS (SELECT 1 FROM finance_initial_import)
    OR EXISTS (SELECT 1 FROM finance_incomes i LEFT JOIN finance_accounts a ON a.id=i.account_id
               WHERE coalesce(a.space_id,'company')='company' AND coalesce(a.currency,'ARS')='ARS')
    OR EXISTS (SELECT 1 FROM finance_expenses e LEFT JOIN finance_postings p ON p.expense_id=e.id
               WHERE e.advanced_by IS NOT NULL AND coalesce(p.space_id,'company')='company'
                 AND coalesce(p.currency,'ARS')='ARS')
    OR EXISTS (SELECT 1 FROM finance_payouts WHERE space_id='company' AND currency='ARS')
) WHERE id=1;
