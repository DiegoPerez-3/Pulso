import type { FinanceData, FinanceScope } from './finance';
import { scopedFinance } from './financeView';

const sum = (rows: { amountCents: number }[]) => rows.reduce((n, r) => n + r.amountCents, 0);
export function projectEconomy(data: FinanceData, scope: FinanceScope, projectId: string) {
  const d = scopedFinance(data, scope);
  const match = (r: { projectId: string | null }) => r.projectId === projectId;
  const budget = d.budgets.find(match)?.amountCents ?? null;
  const incoming = d.incomes.filter(match);
  const collected = sum(incoming),
    costs = sum(d.expenses.filter(match));
  const services = new Set(data.services.filter(match).map((s) => s.id));
  const bills =
    scope.spaceId === 'company' && scope.currency === 'ARS'
      ? data.installments.filter((b) => services.has(b.serviceId) && !b.incomeId && b.dueDate <= data.asOf)
      : [];
  const obligations = d.obligations.filter(match);
  const receivable = [...obligations.filter((o) => !o.payable), ...bills];
  const amount = (rows: typeof receivable) => rows.reduce((n, r) => n + r.remainingCents, 0);
  return {
    budget,
    collected,
    costs,
    result: collected - costs,
    unassigned: d.expenses.filter((e) => !e.projectId).length,
    outstanding:
      budget === null ? null : Math.max(0, budget - sum(incoming.filter((i) => !i.reimbursementId))),
    receivable: amount(receivable),
    overdue: amount(receivable.filter((r) => r.dueDate < data.asOf)),
    payable: amount(obligations.filter((o) => o.payable)),
  };
}

// Only a migrated Empresa/ARS ledger can inherit the original agreement.
// An explicit empty rule is meaningful and always overrides this fallback.
export function inheritedParticipants(data: FinanceData, scope: FinanceScope) {
  return data.legacyDistribution && data.legacyParticipants && scope.spaceId === 'company' && scope.currency === 'ARS'
    ? data.legacyParticipants.map((name) => ({ name, points: 5000 }))
    : [];
}

export function inheritedPayer(data: FinanceData, scope: FinanceScope) {
  return inheritedParticipants(data, scope)[0]?.name ?? '';
}

export function distribution(data: FinanceData, scope: FinanceScope) {
  const d = scopedFinance(data, scope);
  const rows = new Map<
    string,
    { person: string; advanced: number; recovered: number; profit: number; delivered: number }
  >();
  function get(person: string) {
    if (!rows.has(person)) rows.set(person, { person, advanced: 0, recovered: 0, profit: 0, delivered: 0 });
    return rows.get(person)!;
  }
  const current = d.rules.filter((r) => r.effectiveOn <= data.asOf).at(-1);
  (current?.participants ?? inheritedParticipants(data, scope)).forEach((p) => get(p.name));
  for (const e of d.expenses)
    if (e.advancedBy) {
      const person = get(e.advancedBy);
      person.advanced += e.amountCents;
      person.recovered += e.recoveredCents;
    }
  for (const i of d.incomes)
    for (const a of i.allocations ?? []) if (!a.expenseId) get(a.person).profit += a.amountCents;
  for (const p of d.payouts) get(p.person).delivered += p.amountCents;
  return [...rows.values()].map((r) => ({ ...r, pending: r.profit + r.recovered - r.delivered }));
}
