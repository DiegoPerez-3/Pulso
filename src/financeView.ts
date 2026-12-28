import type {
  BillingService,
  Domain,
  FinanceAction,
  FinanceData,
  FinanceScope,
  Income,
  Expense,
  FinanceTarget,
  PersonalPayment,
} from './finance';
import { dateLabel, fromISO, money, type DueEvent, type Project } from './model';

export function reviewed(row: Income | Expense | PersonalPayment) {
  return {
    classification:
      'categoryId' in row && !row.isInitial
        ? {
            categoryId: row.categoryId,
            paymentMethod: row.paymentMethod,
            provider: 'provider' in row ? row.provider : null,
          }
        : undefined,
    paidOn: row.paidOn,
    amountCents: row.amountCents,
    description: 'description' in row ? row.description : undefined,
    appliedCents: 'appliedCents' in row ? row.appliedCents : undefined,
  };
}

export function formatCents(cents: number, currency: 'ARS' | 'USD' = 'ARS') {
  // Near the safe integer limit dividing first can round away the last cent.
  if (Number.isSafeInteger(cents) && Math.abs(cents) >= 2 ** 52) {
    const units = BigInt(cents) / 100n,
      rest = Math.abs(cents % 100);
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency,
      minimumFractionDigits: rest ? 2 : 0,
    })
      .formatToParts(units)
      .map((p) => (p.type === 'fraction' ? String(rest).padStart(2, '0') : p.value))
      .join('');
  }
  return money(cents / 100, currency);
}

// Receipts and renewals get their movement IDs from the confirmed snapshot.
export function savedMovement(action: FinanceAction, next: FinanceData, before: FinanceData | null) {
  switch (action.type) {
    case 'plan':
      return (
        'plan:' +
        (next.planEntries.some((e) => e.id === action.id) ? action.id : (action.planId ?? action.id))
      );
    case 'settle':
      return action.incomeId
        ? 'income:' + action.incomeId
        : next.expenses.some((e) => e.id === action.id)
          ? 'expense:' + action.id
          : 'income:' + action.id;
    case 'createExchange':
      return 'exchange:' + action.id;
    case 'createTransfer':
      return 'transfer:' + action.id;
    case 'unlinkIncome':
      return 'income:' + action.incomeId;
    case 'createIncome':
      return 'income:' + action.id;
    case 'updateIncome':
      return 'income:' + action.incomeId;
    case 'createExpense':
      return 'expense:' + action.id;
    case 'updateExpense':
      return 'expense:' + action.expenseId;
    case 'createSubscription':
      return 'subscription:' + action.id;
    case 'updateSubscription':
      return 'subscription:' + action.subscriptionId;
    case 'updatePersonalPayment':
      return 'payment:' + action.paymentId;
    case 'paySubscription': {
      const payment = next.personalPayments.find(
        (row) => row.subscriptionId === action.subscriptionId && row.dueDate === action.dueDate
      );
      return payment && 'payment:' + payment.id;
    }
    case 'collect': {
      const income = next.installments.find((row) => row.id === action.installmentId)?.incomeId;
      return income ? 'income:' + income : undefined;
    }
    case 'renew': {
      const expense = next.expenses.find(
        (row) => row.renewalDomainId === action.domainId && !before?.expenses.some((old) => old.id === row.id)
      );
      return expense && 'expense:' + expense.id;
    }
  }
}

export const company: FinanceScope = { spaceId: 'company', currency: 'ARS' };

export function scopedFinance(data: FinanceData, scope: FinanceScope) {
  const includes = (row: FinanceScope) => row.spaceId === scope.spaceId && row.currency === scope.currency;
  return {
    ...data,
    planEntries: (data.planEntries ?? []).filter(includes),
    budgets: (data.budgets ?? []).filter(includes),
    payouts: (data.payouts ?? []).filter(includes),
    rules: (data.rules ?? []).filter(includes),
    obligations: (data.obligations ?? []).filter(includes),
    incomes: data.incomes.filter(includes),
    expenses: data.expenses.filter(includes),
    transfers: data.transfers.filter(includes),
    personalPayments: data.personalPayments.filter(includes),
  };
}

export function outstandingDebt(data: FinanceData, scope: FinanceScope) {
  const rows = (data.debts ?? []).filter((d) => d.spaceId === scope.spaceId && d.currency === scope.currency);
  const total = rows.reduce((sum, d) => sum + d.amountCents, 0);
  return { rows, total: Number.isSafeInteger(total) ? total : null };
}

export function availableToday(data: FinanceData, scope: FinanceScope) {
  return (
    data.available.find((r) => r.spaceId === scope.spaceId && r.currency === scope.currency)?.balanceCents ??
    null
  );
}

export function monthActivity(data: FinanceData, month: string, scope: FinanceScope = company) {
  const row = data.monthly.find(
    (m) => m.spaceId === scope.spaceId && m.currency === scope.currency && m.month === month
  );
  return {
    monthlyIncome: row?.incomeCents ?? 0,
    monthlyExpense: row?.expenseCents ?? 0,
    monthlyPayments: row?.paymentCents ?? 0,
  };
}

export function accountOptions(data: FinanceData, { spaceId, currency }: FinanceScope) {
  return data.accounts
    .filter((a) => a.spaceId === spaceId && a.currency === currency && !a.archived)
    .map((a) => ({ value: a.id, label: a.name + ' · ' + a.currency }));
}

export function categoryOptions(data: FinanceData, spaceId: string) {
  return [
    { value: 'none', label: 'Sin categoría' },
    ...data.categories
      .filter((c) => c.spaceId === spaceId && !c.archived)
      .map((c) => ({ value: c.id, label: c.name })),
  ];
}

// Accept local grouping/decimal separators and ordinary ungrouped decimal input.
export function toCents(value: string) {
  const text = value.trim();
  if (!/^(?:(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?|\d+\.\d{1,2})$/.test(text)) return null;
  const normalized =
    text.includes(',') || /\.\d{3}$/.test(text) ? text.replaceAll('.', '').replace(',', '.') : text;
  const [whole, fraction = ''] = normalized.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

export function centsInputValue(cents: number) {
  const whole = Math.floor(cents / 100);
  const fraction = cents % 100;
  return fraction ? `${whole},${String(fraction).padStart(2, '0')}` : String(whole);
}

export function latestPersonalPayments(payments: PersonalPayment[]) {
  const latest = new Map<string, PersonalPayment>();
  for (const payment of payments) {
    const previous = latest.get(payment.subscriptionId);
    if (
      !previous ||
      payment.paidOn > previous.paidOn ||
      (payment.paidOn === previous.paidOn && payment.dueDate > previous.dueDate)
    ) {
      latest.set(payment.subscriptionId, payment);
    }
  }
  return latest;
}

export const serviceModes = { monthly: 'Mensual', oneoff: 'Pago único', none: 'Sin cobro' } as const;

export function serviceName(service: BillingService, projects: Project[]) {
  return projects.find((project) => project.id === service.projectId)?.name ?? 'Servicio sin proyecto';
}

export function domainProjectName(domain: Domain, projects: Project[]) {
  return (
    projects.find((project) => project.id === domain.projectId)?.name ??
    (domain.projectName || 'Sin proyecto asociado')
  );
}

export function deliveryEvents(projects: Project[]): DueEvent[] {
  return projects.flatMap((project) =>
    project.dueOn && !project.deliveredOn
      ? [
          {
            id: 'delivery:' + project.id,
            projectId: project.id,
            name: project.name,
            detail: 'Entrega prevista',
            kind: 'Entrega',
            date: project.dueOn,
          },
        ]
      : []
  );
}

export function financeEvents(data: FinanceData, projects: Project[] = []): DueEvent[] {
  const customers = new Map(data.customers.map((customer) => [customer.id, customer.name]));
  const services = new Map(data.services.map((service) => [service.id, service]));
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const latest = latestPersonalPayments(data.personalPayments);
  return [
    ...deliveryEvents(projects),
    ...(data.forecasts ?? [])
      .filter(
        (r) =>
          !r.external && r.kind !== 'subscription' && !data.spaces.find((s) => s.id === r.spaceId)?.archived
      )
      .map(
        (r): DueEvent => ({
          id: 'plan:' + JSON.stringify([r.planId, r.sourceId, r.dueDate, r.party]),
          planId: r.planId,
          kind: r.incoming ? 'Cobro' : 'Pago',
          name: r.name,
          spaceId: r.spaceId,
          detail: [data.spaces.find((s) => s.id === r.spaceId)?.name, r.detail].join(' · '),
          date: r.dueDate,
          currency: r.currency,
          amountCents: r.amountCents,
          amount: r.amountCents / 100,
          party: r.party ?? undefined,
        })
      ),
    ...(data.obligations ?? [])
      .filter((o) => o.remainingCents > 0 && !data.spaces.find((s) => s.id === o.spaceId)?.archived)
      .map(
        (o): DueEvent => ({
          id: 'obligation:' + o.id,
          kind: o.payable ? 'Pago' : 'Cobro',
          date: o.dueDate,
          spaceId: o.spaceId,
          projectId: o.projectId ?? undefined,
          name: o.party + ' · ' + o.description,
          amountCents: o.remainingCents,
          party: o.party,
          amount: o.remainingCents / 100,
          currency: o.currency,
          detail: [
            data.spaces.find((s) => s.id === o.spaceId)?.name,
            o.projectId && projectNames.get(o.projectId),
            o.payable ? 'Por pagar' : 'Por cobrar',
            o.remainingCents < o.amountCents ? 'Saldo parcial' : '',
          ]
            .filter(Boolean)
            .join(' · '),
        })
      ),
    ...data.domains.flatMap((item): DueEvent[] =>
      item.dueDate && !item.clientPays
        ? [
            {
              id: 'domain:' + item.id,
              name: item.name,
              detail: domainProjectName(item, projects),
              kind: 'Dominio',
              date: item.dueDate,
            },
          ]
        : []
    ),
    ...data.installments.flatMap((item): DueEvent[] => {
      const service = services.get(item.serviceId);
      if (
        item.incomeId ||
        !service ||
        (service.paused && item.dueDate > data.asOf && !item.applications?.length) ||
        service.mode === 'none'
      )
        return [];
      const clientName = customers.get(service.customerId) ?? 'Cliente';
      const projectName = service.projectId && projectNames.get(service.projectId);
      return [
        {
          id: 'charge:' + item.id,
          customerId: service.customerId,
          serviceId: service.id,
          projectId: service.projectId ?? undefined,
          name: projectName ? clientName + ' · ' + projectName : clientName,
          kind: 'Cobro',
          date: item.dueDate,
          detail:
            service.mode === 'oneoff'
              ? 'Pago único'
              : 'Cuota de ' +
                dateLabel(fromISO(item.period + '-01'), { month: 'long', year: 'numeric' }) +
                (service.paused ? ' · En pausa' : '') +
                (item.applications?.length ? ' · Parcial' : ''),
          amountCents: item.remainingCents ?? item.amountCents,
          party: clientName,
          amount: (item.remainingCents ?? item.amountCents) / 100,
          currency: 'ARS',
        },
      ];
    }),
    ...data.subscriptions
      .filter((item) => item.active)
      .map((item): DueEvent => {
        const paid = latest.get(item.id);
        return {
          id: 'subscription:' + item.id,
          name: item.name,
          detail:
            item.currency === 'USD' && paid
              ? 'Último débito en pesos · ' + formatCents(paid.amountCents)
              : 'Suscripción personal',
          kind: 'Suscripción',
          date: item.dueDate,
          amount: item.priceCents / 100,
          currency: item.currency,
        };
      }),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'es'));
}

// All management views use the same cutoff, scope and party selection.
export function managementEvents(
  events: DueEvent[],
  scope: FinanceScope,
  today: string,
  filters: { party?: string; pendingKind?: string; projectId?: string } = {}
) {
  const { party, pendingKind: kind, projectId } = filters;
  return events.filter(
    (e) =>
      !e.planId &&
      (e.spaceId
        ? e.spaceId === scope.spaceId && e.currency === scope.currency
        : scope.spaceId === 'company' && scope.currency === 'ARS' && e.serviceId && e.date <= today) &&
      (!projectId || projectId === e.projectId) &&
      (!party || e.party === party) &&
      (!kind || kind === 'all' || e.kind === kind || (kind === 'late' && e.date < today))
  );
}
export function eventTarget(
  event: DueEvent
): FinanceTarget | { kind: 'project'; id: string } | { kind: 'reminder'; id: string } {
  const id = event.id.slice(event.id.indexOf(':') + 1);
  if (event.planId) return { kind: 'plan', id: event.planId, dueDate: event.date, party: event.party };
  if (event.id.startsWith('obligation:')) return { kind: 'obligation', id };
  if (event.kind === 'Entrega') return { kind: 'project', id: event.projectId ?? id };
  if (event.kind === 'Aviso') return { kind: 'reminder', id: event.reminderId ?? id };
  if (event.kind === 'Cobro')
    return { kind: 'customer', id: event.customerId!, serviceId: event.serviceId, installmentId: id };
  return { kind: event.kind === 'Dominio' ? 'domain' : 'subscription', id };
}
