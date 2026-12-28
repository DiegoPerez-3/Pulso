import { Fragment } from 'react';
import { distribution } from './professional';
import { useLayoutEffect, useRef, useState, useId, type CSSProperties } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  Equal,
  Plus,
} from 'lucide-react';
import {
  latestPersonalPayments,
  outstandingDebt,
  availableToday,
  financeEvents,
  eventTarget,
  monthActivity,
  formatCents,
} from './financeView';
import {
  balanceSeries,
  accountsFor,
  scopeKey,
  dayLabel,
  offsetDay,
  selection,
  type Entry,
  type Filters,
} from './financeLedger';
import { MovementList } from './FinanceMovements';
import { FinanceHistory } from './FinanceHistory';
import { PageMotion } from './PageMotion';
import { Select } from './Select';
import { Dialog } from './Dialog';
import type { FinanceScope, Expense, FinanceData, FinanceTarget, Currency } from './finance';
import { fromISO, dateLabel, type Project } from './model';
import type { Task } from './FinanceAccounts';
import type { Draft } from './FinanceDialogs';
import { useReducedMotionPreference } from './useReducedMotionPreference';

export function monthName(month: string) {
  const name = dateLabel(fromISO(month + '-01'), {
    month: 'long',
    year: 'numeric',
  });
  return name.charAt(0).toLocaleUpperCase('es-AR') + name.slice(1);
}

function shortDate(date: string) {
  return dateLabel(fromISO(date), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const sum = <T,>(rows: T[], field: (row: T) => number) => rows.reduce((total, row) => total + field(row), 0);

// The actual amount is always in the document. Only the outgoing copy is
// decorative, and its animation is discarded if another change arrives.
export function Amount({
  cents,
  currency = 'ARS',
  signed = false,
}: {
  cents: number;
  currency?: Currency;
  signed?: boolean;
}) {
  const value = (signed && cents > 0 ? '+ ' : '') + formatCents(cents, currency);
  const previous = useRef(value);
  const outgoing = useRef<HTMLSpanElement>(null);
  const current = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotionPreference();
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (reduced || before === value) return;
    const old = outgoing.current!;
    old.style.setProperty('--digits', String(before.length));
    old.textContent = before;
    const exit = old.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(-5px)' },
      ],
      { duration: 80, easing: 'ease-in' }
    );
    exit.onfinish = () => {
      old.textContent = '';
    };
    const enter = current.current!.animate(
      [
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 145, delay: 55, fill: 'backwards', easing: 'cubic-bezier(.22,.8,.22,1)' }
    );
    return () => {
      exit.onfinish = null;
      exit.cancel();
      enter.cancel();
      old.textContent = '';
    };
  }, [value, reduced]);
  return (
    <span className="finance-value" style={{ '--digits': value.length } as CSSProperties}>
      <span aria-hidden="true" ref={outgoing} />
      <span ref={current}>{value}</span>
    </span>
  );
}

function Trend({ series, currency }: { series: ReturnType<typeof balanceSeries>; currency: Currency }) {
  const id = useId();
  const [index, point] = useState<number>();
  const values = series.map((s) => s.value);
  const max = Math.max(...values),
    min = Math.min(...values);
  const x = (i: number) => (i * 592) / (series.length - 1);
  const y = (n: number) => (max === min ? 28 : 50 - (44 * (n - min)) / (max - min));
  const path = series.map(({ value }, i) => (i ? 'L' : 'M') + x(i) + ',' + y(value)).join(' ');
  const chosen = index ?? series.length - 1;
  const label = dayLabel(series[chosen].date) + ' · ' + formatCents(values[chosen], currency);
  return (
    <div className="finance-chart">
      <svg viewBox="0 0 600 60" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".32" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[12, 30, 48].map((n) => (
          <path
            key={n}
            d={'M0 ' + n + 'H592'}
            stroke="var(--finance-chart-grid)"
            strokeDasharray="3 6"
            strokeOpacity=".55"
          />
        ))}
        <path d={path + 'V60H0Z'} fill={'url(#' + id + ')'} />
        <path
          d={path}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          fill="none"
        />
      </svg>
      <i
        aria-hidden="true"
        className="finance-chart-point"
        style={{ left: (x(chosen) / 600) * 100 + '%', top: (y(values[chosen]) / 60) * 100 + '%' }}
      />
      <input
        type="range"
        min="0"
        max={series.length - 1}
        value={chosen}
        aria-label="Saldo de los últimos 30 días"
        aria-valuetext={label}
        onFocus={() => point(chosen)}
        onBlur={() => point(undefined)}
        onChange={(e) => point(+e.target.value)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          if (e.pointerType === 'mouse')
            point(
              Math.max(
                0,
                Math.min(
                  series.length - 1,
                  Math.round(((e.clientX - box.left) / box.width) * (series.length - 1))
                )
              )
            );
        }}
        onPointerLeave={(e) => {
          if (!e.currentTarget.matches(':focus-visible')) point(undefined);
        }}
      />
      {index !== undefined && <output>{label}</output>}
    </div>
  );
}

type Props = {
  data: FinanceData;
  scope: FinanceScope;
  month: string;
  projects: Project[];
  entries: Entry[];
  marked?: string;
  go: (filters: Filters) => void;
  accounts: () => void;
  configure: (task: Task) => void;
  register: (draft: Draft) => void;
  open: (row: Entry) => void;
  onOpen: (target: FinanceTarget) => void;
  subscribe: () => void;
  agenda: () => void;
};
export function Overview({
  data,
  scope,
  month,
  projects,
  entries,
  marked,
  go,
  accounts,
  configure,
  register,
  open,
  onOpen,
  subscribe,
  agenda,
}: Props) {
  const { spaceId, currency } = scope;
  const company = spaceId === 'company' && currency === 'ARS';
  const personal = spaceId === 'personal' && currency === 'ARS';
  const today = data.asOf;
  const until = offsetDay(today, 6);
  const active = accountsFor(data, scope).filter((a) => !a.archived);
  const pending = active.filter((a) => a.balanceCents === null);
  const savings = active.filter((a) => a.kind === 'savings');
  const period = selection(entries, month, {}).rows;
  const { monthlyIncome, monthlyExpense } = monthActivity(data, month, scope);
  const shares = distribution(data, scope).filter((person) => person.profit > 0);
  const expenses = entries.flatMap((e) => (e.kind === 'expense' && e.item.advancedBy ? [e.item] : []));
  const incomes = entries.flatMap((e) => (e.kind === 'income' ? [e.item] : []));
  const invested = sum(expenses, (e) => e.amountCents),
    recovered = sum(expenses, (e) => e.recoveredCents);
  const fraction = invested > 0 ? recovered / invested : 0;
  const events = financeEvents(data, projects).filter((e) =>
    e.spaceId
      ? e.spaceId === spaceId && e.currency === currency
      : personal
        ? e.kind === 'Suscripción'
        : company && (e.kind === 'Cobro' || e.kind === 'Dominio')
  );
  // The calendar materializes future periods well ahead of their due date.
  const debt = outstandingDebt(data, scope);
  const charges = events.filter((e) => !e.planId && e.kind === 'Cobro' && e.date <= today);
  const overdue = events.filter((e) => e.date < today);
  const upcoming = events.filter((e) => e.date >= today && e.date <= until);
  const options = [
    { value: 'available', label: 'Dinero disponible' },
    { value: 'net', label: 'Resultado del mes' },
    ...(company || expenses.length || charges.length
      ? [
          { value: 'recovery', label: 'Saldo por recuperar' },
          ...(data.services.length || charges.length
            ? [{ value: 'charges', label: 'Cobros pendientes' }]
            : []),
        ]
      : []),
    { value: 'debt', label: 'Deuda pendiente' },
    ...(savings.length ? [{ value: 'savings', label: 'Ahorro acumulado' }] : []),
  ];
  const preference = 'pulso.finance.indicator.' + scopeKey(scope);
  const [choice, setChoice] = useState(() => {
    try {
      return localStorage.getItem(preference);
    } catch {
      return null;
    }
  });
  const [detail, setDetail] = useState<'charges' | 'split' | 'savings' | 'debt'>();
  const selected = options.find((o) => o.value === choice)?.value ?? (company && (data.legacyDistribution || invested > 0) ? 'recovery' : 'available');
  const available = selected === 'available',
    recovery = selected === 'recovery';
  const result = monthlyIncome - monthlyExpense;
  const value =
    selected === 'debt'
      ? debt.total
      : recovery
        ? invested - recovered
        : selected === 'net'
          ? result
          : selected === 'charges'
            ? sum(charges, (e) => e.amountCents!)
            : selected === 'savings'
              ? savings.some((s) => s.balanceCents === null)
                ? null
                : sum(savings, (s) => s.balanceCents!)
              : availableToday(data, scope);
  const series = available ? balanceSeries(active, entries, today) : [];
  const missing = selected === 'savings' ? savings.filter((a) => a.balanceCents === null) : pending;
  const byCategory = new Map<string, number>();
  for (const e of period)
    if (e.kind === 'plan' && e.item.expenseCents)
      byCategory.set(e.categoryId, (byCategory.get(e.categoryId) ?? 0) + e.item.expenseCents);
    else if (e.kind === 'payment' || e.kind === 'expense')
      byCategory.set(e.categoryId, (byCategory.get(e.categoryId) ?? 0) + e.item.amountCents);
  const dateText = 'Hoy, ' + dateLabel(fromISO(today), { day: 'numeric', month: 'long' });
  function eventRows(rows: typeof events) {
    return rows.map((e) => {
      const target = eventTarget(e);
      if (target.kind === 'project' || target.kind === 'reminder') return null;
      return (
        <button
          type="button"
          key={e.id}
          className="finance-entry finance-due"
          data-saved={marked === e.id || undefined}
          onClick={() => {
            setDetail(undefined);
            onOpen(target);
          }}
        >
          <time dateTime={e.date}>
            <b>{Number(e.date.slice(8))}</b>
            {dateLabel(fromISO(e.date), { month: 'short' })}
          </time>
          <span className="finance-entry-title">
            <strong>{e.name}</strong>
            <small className={e.date < today ? 'late' : e.date === today ? 'due' : ''}>
              {e.date < today
                ? 'Vencido'
                : e.date === today
                  ? 'Hoy'
                  : e.date === offsetDay(today, 1)
                    ? 'Mañana'
                    : dayLabel(e.date)}{' '}
              · {e.kind === 'Cobro' ? e.detail : e.kind}
            </small>
          </span>
          <span className="finance-money">
            {e.amount != null
              ? formatCents(Math.round(e.amount * 100), e.currency === 'USD' ? 'USD' : 'ARS')
              : 'Renovar'}
          </span>
        </button>
      );
    });
  }
  function total(label: string, cents: number, action: () => void, type?: 'income' | 'expense' | 'activity') {
    const Icon = type === 'income' ? ArrowDownLeft : type === 'expense' ? ArrowUpRight : Equal;
    return (
      <div key={label}>
        <dt>
          <button type="button" onClick={action}>
            {type && <Icon size={15} className={type === 'income' ? 'finance-in' : ''} />}
            {label}
          </button>
        </dt>
        <dd data-cents={cents} className={type === 'activity' && cents > 0 ? 'finance-in' : ''}>
          <Amount cents={cents} currency={currency} signed={type === 'activity'} />
        </dd>
      </div>
    );
  }
  const explain = () => {
    if (available) accounts();
    else if (recovery) document.querySelector<HTMLElement>('.finance-recovery summary')?.click();
    else if (selected === 'net') go({ type: 'activity' });
    else setDetail(selected === 'debt' ? 'debt' : selected === 'charges' ? 'charges' : 'savings');
  };
  const latest = latestPersonalPayments(data.personalPayments);
  const payHistory = entries.filter((e) => e.kind === 'payment' && e.item.paidOn.startsWith(month));
  return (
    <>
      <div className="finance-summary">
        <section
          className="finance-recovery finance-primary"
          aria-label={options.find((o) => o.value === selected)?.label}
        >
          <div className="finance-heading">
            <h2>
              <Select
                variant="filter"
                label="Indicador principal"
                value={selected}
                options={options}
                onValueChange={(v) => {
                  setChoice(v);
                  try {
                    localStorage.setItem(preference, v);
                  } catch {
                    /* Keep the choice in this view when browser storage is unavailable. */
                  }
                }}
              />
            </h2>
            <span className="finance-context">
              {recovery
                ? 'Acumulado'
                : selected === 'net'
                  ? monthName(month)
                  : value === null && missing.length === 1
                    ? missing[0].name
                    : dateText}{' '}
              · {currency}
            </span>
          </div>
          {value === null && selected === 'debt' ? (
            <p role="alert">La deuda total supera el rango admitido para los importes.</p>
          ) : value === null ? (
            <>
              <strong className="finance-pending">
                {missing.length ? 'Saldo inicial pendiente' : 'Sin cuentas activas'}
              </strong>
              <p>
                {missing.length
                  ? 'Podés registrar movimientos desde ahora. Para calcular cuánto tenés, indicá el saldo inicial de ' +
                    missing.map((a) => a.name).join(', ') +
                    '.'
                  : 'Agregá una cuenta o reactivá una archivada para registrar movimientos.'}
              </p>
              <button
                type="button"
                className="button subtle"
                onClick={() =>
                  missing.length === 1 ? configure({ type: 'opening', account: missing[0] }) : accounts()
                }
              >
                {missing.length
                  ? missing.length === 1
                    ? 'Completar saldo'
                    : 'Completar saldos'
                  : 'Ver cuentas'}
                <ArrowRight size={15} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="finance-amount"
                data-cents={value}
                aria-live="polite"
                disabled={recovery && !expenses.length}
                onClick={explain}
              >
                <Amount cents={value} currency={currency} signed={selected === 'net'} />
              </button>
              {recovery ? (
                <>
                  <div className="finance-recovery-track" aria-hidden="true">
                    <span style={{ transform: 'scaleX(' + fraction + ')' }} />
                  </div>
                  <p>
                    {invested
                      ? 'Recuperaste ' +
                        formatCents(recovered, currency) +
                        ' de ' +
                        formatCents(invested, currency) +
                        ' adelantados por ' +
                        [...new Set(expenses.map((e) => e.advancedBy))].join(', ') +
                        '.'
                      : 'Todavía no hay adelantos para recuperar.'}
                  </p>
                  {expenses.length > 0 && (
                    <details className="finance-disclosure">
                      <summary>
                        <span>
                          Reintegros por gasto <ChevronDown size={15} aria-hidden="true" />
                        </span>
                        <span className="finance-context">
                          {(fraction * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %
                          recuperado
                        </span>
                      </summary>
                      <div className="finance-scroll">
                        <table className="finance-table" aria-label="Reintegros por gasto">
                          <thead>
                            <tr>
                              <th scope="col">Gasto</th>
                              <th scope="col" className="numeric">
                                Adelantado
                              </th>
                              <th scope="col" className="numeric">
                                Recuperado
                              </th>
                              <th scope="col" className="numeric">
                                Pendiente
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...expenses]
                              .sort((a, b) => a.paidOn.localeCompare(b.paidOn))
                              .map((expense) => (
                                <tr key={expense.id}>
                                  <td>
                                    <button
                                      type="button"
                                      className="finance-table-link"
                                      onClick={() =>
                                        register({
                                          kind: 'expense',
                                          source: { kind: 'expense', item: expense },
                                        })
                                      }
                                      title="Editar gasto"
                                    >
                                      <strong>{expense.description}</strong>
                                      <small>
                                        {expense.advancedBy} · {shortDate(expense.paidOn)}
                                      </small>
                                    </button>
                                  </td>
                                  <td className="numeric" data-cents={expense.amountCents}>
                                    {formatCents(expense.amountCents, currency)}
                                  </td>
                                  <td className="numeric" data-cents={expense.recoveredCents}>
                                    {formatCents(expense.recoveredCents, currency)}
                                  </td>
                                  <td
                                    className="numeric"
                                    data-cents={expense.amountCents - expense.recoveredCents}
                                  >
                                    {formatCents(expense.amountCents - expense.recoveredCents, currency)}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  )}
                </>
              ) : available ? (
                <>
                  {series.length > 0 ? (
                    <Trend series={series} currency={currency} />
                  ) : (
                    <p>Saldo al cierre más los movimientos posteriores de las cuentas activas.</p>
                  )}
                  <div className="finance-heading">
                    <span className="finance-context">
                      {series.length
                        ? 'Saldo de los últimos 30 días'
                        : active.length === 1
                          ? active[0].name
                          : 'Cuentas activas'}
                    </span>
                    <button className="text-link" onClick={accounts}>
                      Ver {active.length} {active.length === 1 ? 'cuenta' : 'cuentas'}{' '}
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    {selected === 'net'
                      ? 'Ingresos cobrados menos gastos del período. La apertura y las transferencias quedan fuera del cálculo.'
                      : selected === 'charges'
                        ? 'Saldos por cobrar que vencen hoy o ya vencieron, incluidos los de servicios en pausa.'
                        : selected === 'debt'
                          ? 'Tarjetas, capital adeudado, tu parte pendiente de gastos compartidos y obligaciones por pagar. Excluye pagos previstos y dinero que te deben.'
                          : 'Saldo de tus cuentas de ahorro activas.'}
                  </p>
                  <button type="button" className="text-link" onClick={explain}>
                    Ver detalle <ArrowRight size={14} />
                  </button>
                </>
              )}
            </>
          )}
        </section>
        <section className="finance-section finance-activity" aria-label="Actividad del mes">
          <div className="finance-heading">
            <h2>Actividad del mes</h2>
            <span className="finance-context">{monthName(month)}</span>
          </div>
          <dl className="finance-totals" aria-live="polite" aria-atomic="true">
            {total('Ingresos', monthlyIncome, () => go({ type: 'income' }), 'income')}
            {total('Gastos', monthlyExpense, () => go({ type: 'expense' }), 'expense')}
            {total('Diferencia', result, () => go({ type: 'activity' }), 'activity')}
          </dl>
          {incomes.some((i) => i.datePrecision === 'accumulated') && (
            <p className="finance-note">
              Los cobros acumulados solo aportan el primer pago con fecha conocida.
            </p>
          )}
        </section>
      </div>
      <div className="finance-ledger">
        <div>
          <section className="finance-section finance-movements" aria-label="Últimos movimientos">
            <div className="finance-heading">
              <h2>Movimientos de {dateLabel(fromISO(month + '-01'), { month: 'long' })}</h2>
              <button type="button" className="text-link" onClick={() => go({})}>
                Ver todos <ArrowRight size={14} />
              </button>
            </div>
            <PageMotion stage="calendar" monthKey={month}>
              <MovementList
                entries={period.slice(0, 5)}
                open={open}
                register={register}
                active={!!active.length}
                marked={marked}
                empty={entries.length ? 'Sin movimientos en este período' : undefined}
              />
            </PageMotion>
          </section>
          {byCategory.size > 0 && (
            <section className="finance-section">
              <div className="finance-heading">
                <h2>Gastos por categoría</h2>
                <span className="finance-context">{monthName(month)}</span>
              </div>
              {[...byCategory]
                .sort((a, b) => b[1] - a[1])
                .map(([categoryId, cents]) => (
                  <button
                    type="button"
                    className="finance-category"
                    key={categoryId}
                    onClick={() => go({ type: 'expense', categoryId })}
                  >
                    <span>{data.categories.find((c) => c.id === categoryId)?.name ?? 'Sin categoría'}</span>
                    <small>
                      {(monthlyExpense ? (cents / monthlyExpense) * 100 : 0).toLocaleString('es-AR', {
                        maximumFractionDigits: 1,
                      })}{' '}
                      %
                    </small>
                    <strong>{formatCents(cents, currency)}</strong>
                  </button>
                ))}
            </section>
          )}
        </div>
        <div className="finance-side">
          {(company || personal || events.length > 0) && (
            <section className="finance-section finance-next" aria-label="Próximos compromisos">
              <div className="finance-heading">
                <h2>
                  {personal
                    ? 'Próximos pagos'
                    : events.some((e) => e.kind === 'Pago')
                      ? 'Cobros y pagos'
                      : events.some((e) => e.kind === 'Dominio' && e.date <= until)
                        ? 'Cobros y renovaciones'
                        : 'Cobros por revisar'}
                </h2>
                <span className="finance-context">
                  {dayLabel(today)} al {dayLabel(until)}
                </span>
              </div>
              {overdue.length > 0 && (
                <details className="finance-history" open={overdue.length <= 4}>
                  <summary>
                    Vencidos ({overdue.length}) <ChevronDown size={14} />
                  </summary>
                  {eventRows(overdue)}
                </details>
              )}
              {upcoming.length ? (
                eventRows(upcoming)
              ) : (
                <div className="finance-blank">
                  <CalendarDays size={18} />
                  <div>
                    <strong>Sin {personal ? 'pagos' : 'compromisos'} en los próximos 7 días</strong>
                    {personal && !data.subscriptions.length && (
                      <p>Acá vas a ver los vencimientos de tus suscripciones.</p>
                    )}
                  </div>
                </div>
              )}
              <button type="button" className="text-link" onClick={agenda}>
                Ver vencimientos <ArrowRight size={14} />
              </button>
            </section>
          )}
          {shares.length > 0 && (
            <section className="finance-section finance-share">
              <div className="finance-heading">
                <h2>Reparto de ganancias</h2>
                <span className="finance-context">Acumulado</span>
              </div>
              <dl className="finance-totals">
                {shares.map((r) => (
                  <Fragment key={r.person}>{total(r.person, r.profit, () => setDetail('split'))}</Fragment>
                ))}
              </dl>
            </section>
          )}
          {!available && (
            <section className="finance-section">
              <div className="finance-heading">
                <h2>Dinero disponible</h2>
                <button type="button" className="text-link" onClick={accounts}>
                  {availableToday(data, scope) === null
                    ? 'Completar saldos'
                    : formatCents(availableToday(data, scope)!, currency)}{' '}
                  <ArrowRight size={14} />
                </button>
              </div>
              <span className="finance-context">
                {dateText} · {currency}
              </span>
            </section>
          )}
          {personal && (
            <section className="finance-section finance-debits" aria-label="Suscripciones">
              <div className="finance-heading">
                <h2>Suscripciones</h2>
                <button type="button" className="text-link" onClick={subscribe}>
                  <Plus size={14} />
                  Nueva suscripción
                </button>
              </div>
              {data.subscriptions.length > 0 && (
                <details className="finance-disclosure">
                  <summary>
                    Ver suscripciones ({data.subscriptions.length})<ChevronDown size={14} />
                  </summary>
                  {[...data.subscriptions]
                    .sort((a, b) => Number(b.active) - Number(a.active) || a.dueDate.localeCompare(b.dueDate))
                    .map((s) => (
                      <button
                        type="button"
                        className="finance-category"
                        key={s.id}
                        onClick={() => onOpen({ kind: 'subscription', id: s.id })}
                      >
                        <span>
                          {s.name}
                          {s.currency === 'USD' && latest.has(s.id) && (
                            <small style={{ display: 'block' }}>
                              Último débito: {formatCents(latest.get(s.id)!.amountCents)}
                            </small>
                          )}
                        </span>
                        <small>{s.active ? shortDate(s.dueDate) : 'Seguimiento detenido'}</small>
                        <strong>{formatCents(s.priceCents, s.currency)}</strong>
                      </button>
                    ))}
                </details>
              )}
              <FinanceHistory title="Pagos confirmados">
                {payHistory.length ? (
                  <button className="text-link" onClick={() => go({ type: 'payment' })}>
                    {monthName(month)} · {formatCents(sum(payHistory, (e) => e.item.amountCents))}{' '}
                    <ArrowRight size={14} />
                  </button>
                ) : (
                  <p className="finance-empty">No hay débitos confirmados en este mes.</p>
                )}
              </FinanceHistory>
            </section>
          )}
        </div>
      </div>
      {detail && (
        <Dialog
          title={
            detail === 'split'
              ? 'Reparto por ingreso'
              : detail === 'savings'
                ? 'Cuentas de ahorro'
                : detail === 'debt'
                  ? 'Deuda pendiente · ' + currency
                  : 'Cobros pendientes'
          }
          onClose={() => setDetail(undefined)}
        >
          <div className="finance-section">
            {detail === 'debt' ? (
              debt.rows.length ? (
                debt.rows.map((d) => (
                  <button
                    key={d.kind + ':' + d.id}
                    type="button"
                    className="finance-category"
                    onClick={() => {
                      setDetail(undefined);
                      onOpen({ kind: d.kind, id: d.id });
                    }}
                  >
                    <span>{d.name}</span>
                    <strong data-cents={d.amountCents}>{formatCents(d.amountCents, currency)}</strong>
                  </button>
                ))
              ) : (
                <p>No quedan deudas pendientes en {currency}.</p>
              )
            ) : detail === 'charges' ? (
              charges.length ? (
                eventRows(charges)
              ) : (
                <p>No hay cuotas vencidas ni por cobrar hoy.</p>
              )
            ) : detail === 'savings' ? (
              savings.map((a) => (
                <button
                  type="button"
                  className="finance-category"
                  key={a.id}
                  onClick={() => go({ accountId: a.id, range: 'all' })}
                >
                  {a.name}
                  <strong>{formatCents(a.balanceCents!, currency)}</strong>
                </button>
              ))
            ) : (
              <>
                <p className="dialog-description">
                  Cada ingreso muestra los reintegros y las ganancias asignadas según su regla.
                  El excedente sin repartir queda en el espacio.
                </p>
                {incomes.map((i) => (
                  <button
                    type="button"
                    key={i.id}
                    className="finance-category"
                    onClick={() => {
                      setDetail(undefined);
                      register({ kind: 'income', source: { kind: 'income', item: i } });
                    }}
                  >
                    <span>
                      {i.description} · {shortDate(i.paidOn)}
                    </span>
                    <small>
                      {i.allocations
                        ?.map(
                          (a) =>
                            a.person +
                            (a.expenseId ? ' · Reintegro ' : ' ') +
                            formatCents(a.amountCents, currency)
                        )
                        .join(' · ') || 'Sin reparto'}
                    </small>
                  </button>
                ))}
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
