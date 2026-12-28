import type {
  Account,
  Exchange,
  FinanceData,
  FinanceScope,
  Expense,
  Income,
  Transfer,
  PersonalPayment,
} from './finance';
import { formatCents, scopedFinance, toCents } from './financeView';
import { dateLabel, fromISO, localDate, type Project } from './model';

export type Posting =
  | { kind: 'expense'; item: Expense }
  | { kind: 'income'; item: Income }
  | { kind: 'transfer'; item: Transfer };
type Source =
  | Posting
  | {
      kind: 'exchange';
      item: FinanceScope & {
        id: string;
        paidOn: string;
        accountId: string;
        amountCents: number;
        description: string;
        incoming: boolean;
        exchange: Exchange;
      };
    }
  | { kind: 'plan'; item: FinanceData['planEntries'][number] }
  | { kind: 'payout'; item: FinanceData['payouts'][number] }
  | { kind: 'payment'; item: PersonalPayment };
export type Entry = Source & {
  key: string;
  name: string;
  context: string;
  status: string;
  search: string;
  categoryId: string;
  projectId: string;
  customerId: string;
  provider: string;
  // An imported aggregate can only contribute its first known receipt to a dated selection.
  effective: number | null;
};
export type Filters = Partial<
  Record<
    | 'party'
    | 'pendingKind'
    | 'query'
    | 'type'
    | 'categoryId'
    | 'accountId'
    | 'projectId'
    | 'customerId'
    | 'provider'
    | 'status'
    | 'minimum'
    | 'maximum'
    | 'from'
    | 'to'
    | 'range',
    string
  >
>;
export const statusLabels: Record<string, string> = {
  initial: 'Carga inicial',
  linked: 'Vinculado',
  free: 'Sin vincular',
  advance: 'Adelanto',
  paid: 'Confirmado',
  renewal: 'Renovación',
  debit: 'Débito',
  payout: 'Entrega',
  plan: 'Planificación',
  transfer: 'Transferencia',
  exchange: 'Conversión',
};
export const dayLabel = (day: string) =>
  dateLabel(fromISO(day), { day: 'numeric', month: 'short' }).replace(' de ', ' ');
export const offsetDay = (day: string, delta: number) => {
  const date = fromISO(day);
  date.setDate(date.getDate() + delta);
  return localDate(date);
};
const normalize = (value: string) =>
  value
    .toLocaleLowerCase('es-AR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
export const scopeKey = ({ spaceId, currency }: FinanceScope) => spaceId + ':' + currency;
export const accountsFor = (data: FinanceData, scope: FinanceScope) =>
  data.accounts.filter((a) => a.spaceId === scope.spaceId && a.currency === scope.currency);
export function suggestedAccount(data: FinanceData, scope: FinanceScope) {
  const accounts = accountsFor(data, scope).filter((a) => !a.archived);
  let last: string | null = null;
  try {
    last = localStorage.getItem('pulso.finance.account.' + scopeKey(scope));
  } catch {
    /* Fall back to the first active account. */
  }
  return accounts.find((a) => a.id === last)?.id ?? accounts[0]?.id ?? '';
}

export function ledger(data: FinanceData, projects: Project[], scope: FinanceScope): Entry[] {
  const { incomes, expenses, personalPayments, transfers, payouts, planEntries } = scopedFinance(data, scope);
  const names = (items: { id: string; name: string }[]) => new Map(items.map((i) => [i.id, i.name]));
  const customers = names(data.customers),
    jobs = names(projects),
    accounts = names(data.accounts),
    categories = names(data.categories),
    subscriptions = names(data.subscriptions);
  const services = new Map(data.services.map((s) => [s.id, s.projectId]));
  const sources: Source[] = [
    ...(data.exchanges ?? [])
      .filter(
        (e) =>
          e.spaceId === scope.spaceId &&
          (e.currency === scope.currency || e.destinationCurrency === scope.currency)
      )
      .map((exchange) => {
        const incoming = exchange.destinationCurrency === scope.currency;
        return {
          kind: 'exchange' as const,
          item: {
            ...scope,
            exchange,
            incoming,
            id: exchange.id,
            paidOn: exchange.paidOn,
            description: 'Conversión ' + exchange.currency + ' → ' + exchange.destinationCurrency,
            accountId: incoming ? exchange.destinationAccountId : exchange.accountId,
            amountCents: incoming ? exchange.receivedCents : exchange.amountCents,
          },
        };
      }),
    ...planEntries
      .filter((item) => item.op !== 'reserve' && (item.op !== 'pay' || item.cashCents !== 0))
      .map((item) => ({ kind: 'plan' as const, item })),
    ...incomes.map((item) => ({ kind: 'income' as const, item })),
    ...expenses.map((item) => ({ kind: 'expense' as const, item })),
    ...personalPayments.map((item) => ({ kind: 'payment' as const, item })),
    ...payouts.map((item) => ({ kind: 'payout' as const, item })),
    ...transfers.map((item) => ({ kind: 'transfer' as const, item })),
  ];
  return sources
    .reverse()
    .map((source): Entry => {
      const { kind, item } = source;
      const payment = kind === 'payment' ? item : null,
        transfer = kind === 'transfer' ? item : null,
        expense = kind === 'expense' ? item : null,
        income = kind === 'income' ? item : null;
      const name =
        'person' in item
          ? 'Entrega a ' + item.person
          : 'description' in item
            ? item.description
            : (subscriptions.get(item.subscriptionId) ?? 'Suscripción');
      const planned = kind === 'plan' ? item : null;
      const categoryId = (planned ?? income ?? expense)?.categoryId ?? 'none';
      const category = categories.get(categoryId);
      const customerId = income?.customerId ?? '',
        customer = customers.get(customerId) ?? income?.party;
      const provider = expense?.provider ?? '';
      const projectId = (income ?? expense)?.projectId ?? services.get(income?.serviceId ?? '') ?? '';
      const account = accounts.get(item.accountId ?? '');
      const status =
        kind === 'exchange'
          ? 'exchange'
          : planned
            ? 'plan'
            : kind === 'payout'
              ? 'payout'
              : (income ?? expense)?.isInitial
                ? 'initial'
                : payment
                  ? 'debit'
                  : transfer
                    ? 'transfer'
                    : income?.appliedCents != null
                      ? 'linked'
                      : customerId
                        ? 'free'
                        : expense?.renewalDomainId
                          ? 'renewal'
                          : expense?.advancedBy
                            ? 'advance'
                            : 'paid';
      const context =
        kind === 'exchange'
          ? [
              account,
              formatCents(item.exchange.amountCents, item.exchange.currency) +
                ' → ' +
                formatCents(item.exchange.receivedCents, item.exchange.destinationCurrency),
            ].join(' · ')
          : planned
            ? [
                category,
                account,
                planned.op === 'purchase'
                  ? 'Consumo a crédito'
                  : planned.op === 'refund'
                    ? 'Crédito en tarjeta'
                    : planned.op === 'shared'
                      ? 'Tu parte ' + formatCents(planned.expenseCents, planned.currency)
                      : planned.op === 'confirm'
                        ? 'Previsto ' + dayLabel(planned.dueDate!)
                        : planned.op === 'loan'
                          ? 'Capital'
                          : planned.expenseCents || planned.incomeCents
                            ? 'Intereses ' +
                              formatCents(planned.expenseCents || planned.incomeCents, planned.currency)
                            : 'Cancelación de saldo',
              ]
                .filter(Boolean)
                .join(' · ')
            : transfer
              ? account + ' → ' + accounts.get(transfer.destinationAccountId)
              : [
                  category,
                  customer,
                  jobs.get(projectId),
                  provider,
                  expense?.advancedBy
                    ? 'Adelanto de ' + expense.advancedBy
                    : expense && !category && scope.spaceId === 'company'
                      ? 'Gasto operativo'
                      : null,
                  status === 'free'
                    ? 'Ingreso sin vincular'
                    : status === 'linked'
                      ? 'Cobro vinculado'
                      : payment
                        ? 'Débito · vence ' + dayLabel(payment.dueDate)
                        : status === 'initial'
                          ? income?.datePrecision === 'accumulated'
                            ? 'Primer cobro · acumulado'
                            : 'Carga inicial'
                          : null,
                  account ?? (!expense?.advancedBy ? 'Histórico sin cuenta' : null),
                  (income ?? expense)?.paymentMethod,
                ]
                  .filter(Boolean)
                  .join(' · ');
      const search = normalize([name, context, statusLabels[status], item.paidOn].join(' '));
      return {
        ...source,
        name,
        context,
        search,
        status,
        categoryId,
        customerId,
        provider,
        projectId,
        key: kind + ':' + item.id,
        effective: income ? income.activityCents : item.amountCents,
      };
    })
    .sort((a, b) => b.item.paidOn.localeCompare(a.item.paidOn));
}
export function selection(entries: Entry[], month: string, f: Filters) {
  const query = normalize(f.query ?? '');
  const bound = (value: string) => (/^0(?:[,.]0{1,2})?$/.test(value.trim()) ? 0 : toCents(value));
  const min = f.minimum ? bound(f.minimum) : 0,
    max = f.maximum ? bound(f.maximum) : Number.MAX_SAFE_INTEGER;
  const error =
    min === null || max === null || min > max
      ? 'Revisá el rango de importes.'
      : f.from && f.to && f.from > f.to
        ? 'La fecha de inicio debe ser anterior o igual al final.'
        : '';
  const all = f.range === 'all';
  const rows = entries.filter((row) => {
    const { item, kind } = row;
    if (error || (!all && row.effective === null)) return false;
    if (!f.range && !item.paidOn.startsWith(month)) return false;
    if (f.range === 'dates' && ((f.from && item.paidOn < f.from) || (f.to && item.paidOn > f.to)))
      return false;
    if (query && !row.search.includes(query)) return false;
    if (
      f.accountId &&
      item.accountId !== f.accountId &&
      !(kind === 'transfer' && item.destinationAccountId === f.accountId)
    )
      return false;
    if (
      f.type &&
      !(kind === 'plan'
        ? f.type === 'plan' ||
          (f.type === 'activity' && !!(item.expenseCents || item.incomeCents)) ||
          (f.type === 'expense' && !!item.expenseCents) ||
          (f.type === 'income' && !!item.incomeCents)
        : f.type === 'activity'
          ? kind !== 'exchange' && kind !== 'transfer' && kind !== 'payout'
          : f.type === 'expense'
            ? kind === 'expense' || kind === 'payment'
            : f.type === kind)
    )
      return false;
    for (const k of ['categoryId', 'projectId', 'customerId', 'provider', 'status'] as const)
      if (f[k] && f[k] !== row[k]) return false;
    const cents = all ? item.amountCents : row.effective!;
    return cents >= min! && cents <= max!;
  });
  let income = 0,
    expense = 0,
    transfer = 0;
  for (const row of rows) {
    const amount = all ? row.item.amountCents : row.effective!;
    if (row.kind === 'plan') {
      income += row.item.incomeCents;
      expense += row.item.expenseCents;
    } else if (row.kind === 'income') income += amount;
    else if (row.kind === 'transfer') transfer += amount;
    else if (row.kind === 'exchange' || row.kind === 'payout') continue;
    else expense += amount;
  }
  return { rows, income, expense, transfer, error };
}

export function selectionSummary({ rows, income, expense, transfer, error }: ReturnType<typeof selection>) {
  return { count: rows.length, incomeCents: income, expenseCents: expense, transferCents: transfer, error };
}
export function balanceSeries(accounts: Account[], entries: Entry[], today: string) {
  const start = offsetDay(today, -29);
  if (
    !accounts.length ||
    accounts.some((a) => a.balanceCents === null || !a.openingOn || a.openingOn > start)
  )
    return [];
  const ids = new Set(accounts.map((a) => a.id));
  const changes = new Map<string, number>();
  for (const { kind, item } of entries) {
    if (item.paidOn <= start || item.paidOn > today) continue;
    if (kind === 'plan') {
      if (item.accountId && ids.has(item.accountId))
        changes.set(item.paidOn, (changes.get(item.paidOn) ?? 0) + item.cashCents);
      continue;
    }
    let delta =
      item.accountId && ids.has(item.accountId)
        ? kind === 'income' || (kind === 'exchange' && item.incoming)
          ? 1
          : -1
        : 0;
    if (kind === 'transfer' && ids.has(item.destinationAccountId)) delta++;
    changes.set(item.paidOn, (changes.get(item.paidOn) ?? 0) + delta * item.amountCents);
  }
  let value = accounts.reduce((sum, a) => sum + a.balanceCents!, 0);
  return Array.from({ length: 30 }, (_, i) => {
    const date = offsetDay(today, -i);
    const point = { date, value };
    value -= changes.get(date) ?? 0;
    return point;
  }).reverse();
}
