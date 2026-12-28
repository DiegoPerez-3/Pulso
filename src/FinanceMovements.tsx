import { MovementImport } from './MovementImport';
import { ExportSelection } from './ExportSelection';
import { useRef, useState } from 'react';
import {
  House,
  Bus,
  ShoppingBasket,
  Monitor,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  CreditCard,
  Search,
  SlidersHorizontal,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { Select } from './Select';
import { PageMotion } from './PageMotion';
import { SearchGesture } from './pulse/PulseGesture';
import { formatCents } from './financeView';
import { dayLabel, selection, statusLabels, accountsFor, type Filters, type Entry } from './financeLedger';
import type { FinanceData, FinanceScope } from './finance';
import type { Project } from './model';
import type { Draft } from './FinanceDialogs';

const expenseIcons: Record<string, typeof ArrowUpRight> = {
  'personal:transport': Bus,
  'personal:food': ShoppingBasket,
  'personal:home': House,
  'company:tools': Monitor,
};
type ListProps = {
  entries: Entry[];
  marked?: string;
  open: (row: Entry) => void;
  register: (draft: Draft) => void;
  active: boolean;
};
export function MovementList({
  entries,
  marked,
  open,
  register,
  active,
  empty,
  all,
  accountId,
  activityOnly,
}: ListProps & { activityOnly?: boolean; empty?: string; all?: boolean; accountId?: string }) {
  if (!entries.length)
    return (
      <div className="finance-blank">
        <ArrowLeftRight size={18} />
        <div>
          <strong>{empty ?? 'Todavía no hay movimientos'}</strong>
          {active && (
            <>
              <p>Registrá un sueldo o una compra. Podés agregar más cuentas cuando las necesites.</p>
              <div className="finance-heading-actions">
                {(['income', 'expense'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className="text-link"
                    onClick={() => register({ kind, accountId })}
                  >
                    <Plus size={14} />
                    Registrar {kind === 'income' ? 'ingreso' : 'gasto'}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );
  return entries.map((row) => {
    const { kind, item } = row;
    const Icon =
      kind === 'income'
        ? ArrowDownLeft
        : kind === 'payment'
          ? CreditCard
          : kind === 'transfer' || kind === 'exchange'
            ? ArrowLeftRight
            : (expenseIcons[row.categoryId] ?? ArrowUpRight);
    const sign =
      kind === 'exchange'
        ? item.incoming
          ? '+'
          : '−'
        : kind === 'plan'
          ? item.cashCents > 0 || item.expenseCents < 0
            ? '+'
            : '−'
          : kind === 'transfer'
            ? accountId === item.destinationAccountId
              ? '+'
              : accountId === item.accountId
                ? '−'
                : '↔'
            : kind === 'income'
              ? '+'
              : '−';
    const amount =
      kind === 'plan' && (activityOnly || (item.op === 'shared' && !item.cashCents))
        ? Math.abs(item.expenseCents || item.incomeCents)
        : all
          ? item.amountCents
          : row.effective!;
    return (
      <button
        type="button"
        key={row.key}
        className="finance-entry"
        data-row={row.key}
        data-saved={marked === row.key || undefined}
        onClick={() => open(row)}
      >
        <Icon className={sign === '+' ? 'finance-in' : ''} size={17} />
        <span className="finance-entry-title">
          <strong>{row.name}</strong>
          <small>{row.context}</small>
        </span>
        <time dateTime={item.paidOn}>
          {dayLabel(item.paidOn)}
          {all ? ' ' + item.paidOn.slice(0, 4) : ''}
        </time>
        <span className={'finance-money' + (sign === '+' ? ' finance-in' : '')} data-cents={amount}>
          {sign} {formatCents(amount, item.currency)}
        </span>
      </button>
    );
  });
}

export function FinanceMovements({
  data,
  projects,
  scope,
  month,
  filters: f,
  results,
  apply,
  onFilter,
  ...list
}: ListProps & {
  data: FinanceData;
  scope: FinanceScope;
  projects: Project[];
  month: string;
  filters: Filters;
  results: ReturnType<typeof selection>;
  apply: import('./finance').ApplyFinance;
  onFilter: (f: Filters) => void;
}) {
  const [importing, start] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const { entries } = list;
  const { rows, income, expense, transfer, error } = results;
  const noMatch =
    !!entries.length &&
    !rows.length &&
    !error &&
    selection(entries, month, { range: f.range, from: f.from, to: f.to }).rows.length > 0;
  const nonText = Object.keys(f).filter(
    (k) => !['query', 'range', 'type', 'accountId', 'from', 'to'].includes(k)
  ).length;
  const [extra, setExtra] = useState(nonText > 0);
  const update = (key: keyof Filters, value: string) => {
    const next = { ...f, [key]: value };
    if (!value) delete next[key];
    if (key === 'range') {
      delete next.from;
      delete next.to;
    }
    onFilter(next);
  };
  const select = (
    key: keyof Filters,
    label: string,
    options: { value: string; label: string }[],
    all: string
  ) => {
    const value = f[key] || '*';
    return (
      <Select
        variant="filter"
        label={label}
        options={[{ value: '*', label: all }, ...options]}
        value={value}
        onValueChange={(v) => update(key, v === '*' ? '' : v)}
      />
    );
  };
  const names = (items: { id: string; name: string; archived?: boolean }[]) =>
    items.map((i) => ({ value: i.id, label: i.name + (i.archived ? ' · Archivada' : '') }));
  const fields = (key: 'minimum' | 'maximum' | 'from' | 'to', label: string, type: 'text' | 'date') => (
    <label>
      {label}
      <input
        type={type}
        inputMode={type === 'text' ? 'decimal' : undefined}
        placeholder="Sin límite"
        value={f[key] ?? ''}
        onChange={(e) => update(key, e.target.value)}
      />
    </label>
  );
  const account = accountsFor(data, scope).find((a) => a.id === f.accountId);
  const money = (v: number) => formatCents(v, scope.currency);
  return (
    <section className="finance-search" aria-label="Movimientos">
      <div className="finance-toolbar">
        <label className="search-field">
          <Search size={17} />
          <input
            type="search"
            ref={search}
            aria-label="Buscar movimientos"
            placeholder="Buscar movimientos"
            value={f.query ?? ''}
            onChange={(e) => update('query', e.target.value)}
          />
        </label>
        {select(
          'range',
          'Período de movimientos',
          [
            { value: 'all', label: 'Todo el historial' },
            { value: 'dates', label: 'Rango de fechas' },
          ],
          'Mes elegido'
        )}
        {select(
          'type',
          'Tipo de movimiento',
          [
            { value: 'income', label: 'Ingresos' },
            { value: 'expense', label: 'Gastos' },
            { value: 'activity', label: 'Ingresos y gastos' },
            { value: 'transfer', label: 'Transferencias' },
            { value: 'exchange', label: 'Conversiones' },
            ...(entries.some((e) => e.kind === 'plan') ? [{ value: 'plan', label: 'Planificación' }] : []),
            ...(entries.some((e) => e.kind === 'payout') ? [{ value: 'payout', label: 'Entregas' }] : []),
            ...(entries.some((e) => e.kind === 'payment') ? [{ value: 'payment', label: 'Débitos' }] : []),
          ],
          'Todos los tipos'
        )}
        {select('accountId', 'Filtrar por cuenta', names(accountsFor(data, scope)), 'Todas las cuentas')}
        <button
          type="button"
          className="button subtle"
          aria-expanded={extra}
          onClick={() => setExtra(!extra)}
        >
          <SlidersHorizontal size={15} />
          Filtros{nonText > 0 ? ' · ' + nonText : ''}
        </button>
        {!!Object.keys(f).length && (
          <button
            type="button"
            className="text-link"
            onClick={() => {
              onFilter({});
              setExtra(false);
            }}
          >
            <RotateCcw size={13} />
            Limpiar filtros
          </button>
        )}
      </div>
      {f.range === 'dates' && (
        <div className="finance-filter-grid create-form">
          {fields('from', 'Desde', 'date')}
          {fields('to', 'Hasta', 'date')}
        </div>
      )}
      {extra && (
        <div className="finance-filter-grid create-form">
          {select(
            'categoryId',
            'Filtrar por categoría',
            [
              { value: 'none', label: 'Sin categoría' },
              ...names(data.categories.filter((c) => c.spaceId === scope.spaceId)),
            ],
            'Todas las categorías'
          )}
          {select(
            'status',
            'Estado',
            [...new Set(entries.map((e) => e.status).concat(f.status ?? []))].map((value) => ({
              value,
              label: statusLabels[value],
            })),
            'Todos los estados'
          )}
          {entries.some((e) => e.projectId) &&
            select(
              'projectId',
              'Filtrar por proyecto',
              names(projects.filter((p) => entries.some((e) => e.projectId === p.id))),
              'Todos los proyectos'
            )}
          {entries.some((e) => e.customerId) &&
            select(
              'customerId',
              'Filtrar por cliente',
              names(data.customers.filter((c) => entries.some((e) => e.customerId === c.id))),
              'Todos los clientes'
            )}
          {entries.some((e) => e.provider) &&
            select(
              'provider',
              'Filtrar por proveedor',
              [...new Set(entries.map((e) => e.provider).filter(Boolean))].map((value) => ({
                value,
                label: value,
              })),
              'Todos los proveedores'
            )}
          {fields('minimum', 'Importe mínimo', 'text')}
          {fields('maximum', 'Importe máximo', 'text')}
        </div>
      )}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : (
        <>
          {account && (
            <p className="finance-note">
              {account.name} ·{' '}
              {account.openingOn
                ? 'Apertura al ' +
                  account.openingOn.split('-').reverse().join('/') +
                  ' de ' +
                  money(account.openingCents!) +
                  '. Solo los movimientos posteriores al cierre modifican el saldo.'
                : 'Saldo inicial pendiente.'}
            </p>
          )}
          <div className="finance-selection" role="status">
            <strong>
              {rows.length} {rows.length === 1 ? 'movimiento' : 'movimientos'} · {scope.currency}
            </strong>
            <span>
              Ingresos <b data-cents={income}>{money(income)}</b>
            </span>
            <span>
              Gastos <b data-cents={expense}>{money(expense)}</b>
            </span>
            <span>
              Diferencia <b data-cents={income - expense}>{money(income - expense)}</b>
            </span>
            {!!transfer && (
              <span>
                Transferencias <b data-cents={transfer}>{money(transfer)}</b>
              </span>
            )}
            <ExportSelection
              {...{ data, projects, scope, rows }}
              period={
                f.range === 'all'
                  ? 'Todo el historial'
                  : f.range === 'dates'
                    ? (f.from || 'Inicio') + ' – ' + (f.to || 'Hoy')
                    : month
              }
              all={f.range === 'all'}
              activityOnly={['activity', 'income', 'expense'].includes(f.type ?? '')}
            />
            {list.active && (
              <button type="button" className="text-link" onClick={() => start(true)}>
                Importar movimientos
              </button>
            )}
          </div>
          {importing && (
            <MovementImport {...{ data, scope, projects, apply, entries }} onClose={() => start(false)} />
          )}
          {rows.some((e) => e.effective !== e.item.amountCents) && (
            <p className="finance-note">
              {f.range === 'all'
                ? 'El historial completo incluye cobros acumulados sin desglose por mes.'
                : 'De los cobros acumulados solo se incluye el primer pago conocido.'}
            </p>
          )}
          <PageMotion stage="calendar" monthKey={f.range ? undefined : month}>
            {noMatch ? (
              <div className="finance-blank">
                {f.query && <SearchGesture query={f.query} />}
                <div>
                  <strong>Sin coincidencias</strong>
                  <p>Probá con otra palabra o cambiá los filtros.</p>
                  {f.query && (
                    <button
                      className="text-link"
                      onClick={() => {
                        update('query', '');
                        search.current?.focus();
                      }}
                    >
                      Limpiar búsqueda
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <MovementList
                {...list}
                entries={rows}
                activityOnly={['activity', 'income', 'expense'].includes(f.type ?? '')}
                all={f.range === 'all'}
                accountId={f.accountId}
                empty={entries.length ? 'Sin movimientos en este período' : undefined}
              />
            )}
          </PageMotion>
        </>
      )}
    </section>
  );
}
