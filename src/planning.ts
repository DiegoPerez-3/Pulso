import type { FinanceData, FinanceScope } from './finance';
import { availableToday, formatCents } from './financeView';

export type Share = { name: string; amountCents: number };
export type PlanKind = 'budget' | 'goal' | 'recurring' | 'card' | 'loan' | 'shared';
export type Plan = FinanceScope & {
  id: string;
  revision: number;
  categoryId: string | null;
  kind: PlanKind;
  name: string;
  amountCents: number;
  remainingCents: number;
  month: string;
  threshold: number;
  date: string;
  frequency: string;
  endOn: string | null;
  day: number;
  closeDay: number;
  incoming: boolean;
  paused: boolean;
  person: string;
  shares: Share[];
  lastOp: string;
  changes: number;
  lastEntryId: string | null;
};
export type PlanEntry = FinanceScope & {
  id: string;
  planId: string;
  accountId: string | null;
  categoryId: string | null;
  op: 'purchase' | 'reserve' | 'confirm' | 'pay' | 'refund' | 'loan' | 'shared';
  description: string;
  paidOn: string;
  amountCents: number;
  incomeCents: number;
  expenseCents: number;
  cashCents: number;
  dueDate: string | null;
  sourceId: string | null;
  priceCents: number | null;
  refundableCents: number;
};
export type Forecast = FinanceScope & {
  kind: PlanKind | 'subscription' | 'obligation';
  planId: string;
  sourceId: string;
  name: string;
  detail: string;
  dueDate: string;
  closeOn: string | null;
  party: string | null;
  amountCents: number;
  incoming: boolean;
  external: boolean;
};
export type PlanChange =
  | { op: 'budget'; month: string; threshold: number; amountCents: number }
  | { op: 'goal'; name: string; amountCents: number; date: string | null }
  | { op: 'reserve'; amountCents: number; release: boolean; paidOn: string }
  | {
      op: 'recurring';
      name: string;
      incoming: boolean;
      amountCents: number;
      date: string;
      frequency: string;
      endOn: string | null;
    }
  | { op: 'pause'; paused: boolean }
  | { op: 'confirm'; date: string; paidOn: string; amountCents: number }
  | { op: 'card'; name: string; closeDay: number; dueDay: number; amountCents: number }
  | {
      op: 'purchase';
      name: string;
      paidOn: string;
      installments: number;
      amountCents: number;
      categoryId: string | null;
    }
  | { op: 'refund'; sourceId: string; paidOn: string; amountCents: number }
  | {
      op: 'loan';
      name: string;
      person: string;
      incoming: boolean;
      amountCents: number;
      paidOn: string;
      date: string;
      installments: number;
    }
  | {
      op: 'shared';
      name: string;
      person: string;
      amountCents: number;
      paidOn: string;
      date: string;
      shares: Share[];
    }
  | { op: 'pay'; amountCents: number; paidOn: string; party?: string; interestCents?: number }
  | { op: 'undo' };
export type PlanAction = FinanceScope & {
  type: 'plan';
  id: string;
  planId?: string;
  revision?: number;
  categoryId?: string | null;
  accountId?: string;
  change: PlanChange;
};
export const labels: Record<PlanKind, string> = {
  budget: 'Presupuesto',
  goal: 'Objetivo de ahorro',
  card: 'Tarjeta de crédito',
  loan: 'Préstamo',
  shared: 'Gasto compartido',
  recurring: 'Recurrencia',
};
export const frequencies: Record<string, string> = {
  once: 'Una vez',
  weekly: 'Semanal',
  monthly: 'Mensual',
  quarterly: 'Trimestral',
  yearly: 'Anual',
};
export const inScope = (scope: FinanceScope) => (row: FinanceScope) =>
  row.spaceId === scope.spaceId && row.currency === scope.currency;
export const foreignPrice = (row: Forecast) => row.kind === 'subscription' && row.currency !== 'ARS';
export const forecastKey = (r: Forecast) =>
  JSON.stringify([r.kind, r.planId, r.sourceId, r.dueDate, r.party]);
export function projection(data: FinanceData, scope: FinanceScope, month: string, until = month + '-31') {
  const current = data.asOf.slice(0, 7);
  const valid = month >= current && month <= data.forecastThrough.slice(0, 7);
  const base = availableToday(data, scope);
  const obligations: Forecast[] = data.obligations
    .filter(inScope(scope))
    .filter((o) => o.remainingCents > 0)
    .map((o) => ({
      ...o,
      kind: 'obligation',
      name: o.party,
      detail: o.description,
      planId: o.id,
      sourceId: o.id,
      amountCents: o.remainingCents,
      incoming: !o.payable,
      external: false,
      closeOn: null,
    }));
  const pending = [...data.forecasts, ...obligations]
    .filter(
      (r) =>
        !r.external &&
        r.spaceId === scope.spaceId &&
        (foreignPrice(r) ? scope.currency === 'ARS' : r.currency === scope.currency)
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const rows = pending.filter(
    (r) => r.dueDate <= until && (r.dueDate.startsWith(month) || (month === current && r.dueDate < data.asOf))
  );
  const included = pending.filter((r) => valid && r.dueDate <= until && !foreignPrice(r));
  const incoming = included.reduce((sum, r) => sum + (r.incoming ? r.amountCents : 0), 0);
  const outgoing = included.reduce((sum, r) => sum + (r.incoming ? 0 : r.amountCents), 0);
  const delta = incoming - outgoing;
  const balance = base === null ? null : base + delta;
  const missing = pending.filter((r) => valid && r.dueDate <= until && foreignPrice(r));
  const plans = data.plans.filter(inScope(scope)).filter((p) => p.kind !== 'budget' || p.month === month);
  const reserved = plans.reduce((n, p) => n + (p.kind === 'goal' ? p.amountCents - p.remainingCents : 0), 0);
  const overflow = ![incoming, outgoing, balance ?? delta].every(Number.isSafeInteger);
  return {
    base,
    valid: valid && !overflow,
    overflow,
    rows,
    included,
    missing,
    incoming,
    outgoing,
    delta,
    balance,
    plans,
    reserved,
  };
}
export function budgetUsage(data: FinanceData, p: Plan) {
  const matches = (e: { categoryId: string | null; paidOn: string }) =>
    e.paidOn.startsWith(p.month) && e.categoryId === p.categoryId;
  const spent =
    data.expenses
      .filter(inScope(p))
      .filter(matches)
      .reduce((sum, e) => sum + e.amountCents, 0) +
    data.planEntries
      .filter(inScope(p))
      .filter(matches)
      .reduce((sum, e) => sum + e.expenseCents, 0);
  const left = p.amountCents - spent;
  const alert = BigInt(spent) * 100n >= BigInt(p.amountCents) * BigInt(p.threshold);
  const label = !Number.isSafeInteger(left)
    ? 'El disponible supera el rango admitido'
    : left < 0
      ? 'Excedido en ' + formatCents(-left, p.currency)
      : !left
        ? 'Límite alcanzado'
        : formatCents(left, p.currency) + ' disponibles';
  return { spent, label, alert };
}
