import { EmptyState, LoadingState, StateIcon } from './EmptyState';
import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { Amount, monthName } from './FinanceOverview';
import { Select } from './Select';
import { SelectionGroup } from './SelectionGroup';
import { PageMotion } from './PageMotion';
import { ExportSelection } from './ExportSelection';
import { rateText } from './CurrencyDialog';
import { dateText } from './ProfessionalForms';
import { formatCents } from './financeView';
import { ledger, dayLabel, type Entry } from './financeLedger';
import { comparison, type Report, type ReportOptions, type Groups, type useReport } from './reports';
import type { FinanceData, FinanceScope, FinanceTarget, Currency } from './finance';
import type { Project } from './model';
import { ReportStatus } from './ReportStatus';

type Props = {
  analysis: ReturnType<typeof useReport>;
  data: FinanceData;
  projects: Project[];
  scope: FinanceScope;
  entries: Entry[];
  marked?: string;
  onOpen: (t: FinanceTarget) => void;
  open: (r: Entry) => void;
  onMovements: () => void;
  onRate: (date?: string) => void;
  update: (options: ReportOptions) => void;
};
const labels = { incomeCents: 'Ingresos', expenseCents: 'Gastos', netCents: 'Ahorro' };
const metrics = ['incomeCents', 'expenseCents', 'netCents'] as const;
const modes = [
  { value: 'month', label: 'Mes' },
  { value: 'quarter', label: 'Trimestre' },
  { value: 'year', label: 'Año' },
  { value: 'custom', label: 'Rango personalizado' },
];
const activities = [
  { value: 'all', label: 'Toda la actividad' },
  { value: 'income', label: 'Ingresos' },
  { value: 'expense', label: 'Gastos' },
  { value: 'recurring', label: 'Recurrentes' },
];
const span = (from: string, to: string) => dateText(from) + ' – ' + dateText(to);
const when = (d: string) => (d.length === 4 ? d : d.length === 7 ? monthName(d) : dayLabel(d));
function Evolution({ report, narrow }: { report: Report; narrow: (opt: ReportOptions) => void }) {
  const [key, choose] = useState<(typeof metrics)[number]>('netCents');
  const [hover, preview] = useState('');
  const series = Object.entries(report.current!.series);
  const values = series.map(([, row]) => row[key]);
  const high = Math.max(0, ...values),
    low = Math.min(0, ...values);
  const scale = high - low || 1;
  const display =
    series.find(([k]) => k === hover) ?? [...series].reverse().find(([, v]) => v.count) ?? series.at(-1)!;
  const money = (n: number) => formatCents(n, report.currency);
  const index = series.indexOf(display);
  function drill(d: string) {
    const start = d.length === 4 ? d + '-01-01' : d.length === 7 ? d + '-01' : d;
    const end =
      d.length === 4
        ? d + '-12-31'
        : d.length === 7
          ? d + '-' + new Date(Number(d.slice(0, 4)), Number(d.slice(5)), 0).getDate()
          : d;
    narrow({
      range: 'custom',
      from: start > report.from ? start : report.from,
      to: end < report.to ? end : report.to,
    });
  }
  return (
    <section className="report-graph" aria-label="Evolución">
      <div className="finance-heading">
        <h2>Evolución</h2>
        <Select
          variant="filter"
          label="Indicador del gráfico"
          value={key}
          options={metrics.map((value) => ({ value, label: labels[value] }))}
          onValueChange={choose}
        />
      </div>
      <div className="report-readout">
        {when(display[0])}
        <strong>{money(display[1][key])}</strong>
      </div>
      <div className="report-plot">
        <div className="report-scale" aria-hidden="true">
          <span>{money(high)}</span>
          <span>{low === high ? '' : money(low)}</span>
        </div>
        <div
          className="report-bars"
          role="slider"
          aria-label={
            'Evolución de ' + labels[key] + '. Usá las flechas para recorrer y Enter para abrir el período.'
          }
          aria-valuenow={index}
          aria-valuemin={0}
          aria-valuemax={series.length - 1}
          aria-valuetext={when(display[0]) + ' · ' + money(display[1][key])}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              drill(display[0]);
              return;
            }
            const next = (
              {
                ArrowLeft: index - 1,
                ArrowRight: index + 1,
                ArrowDown: index - 1,
                ArrowUp: index + 1,
                Home: 0,
                End: series.length - 1,
              } as Record<string, number>
            )[e.key];
            if (next === undefined) return;
            e.preventDefault();
            preview(series[Math.max(0, Math.min(series.length - 1, next))][0]);
          }}
          onMouseLeave={(e) => {
            if (document.activeElement !== e.currentTarget) preview('');
          }}
        >
          <i style={{ bottom: (-low / scale) * 100 + '%' }} />
          {series.map(([d, v]) => (
            <div
              key={d}
              data-picked={d === display[0]}
              onMouseEnter={() => preview(d)}
              onClick={() => drill(d)}
            >
              <span
                data-loss={v[key] < 0}
                style={{
                  transform:
                    'translateY(' +
                    ((high - Math.max(v[key], 0)) / scale) * 100 +
                    '%) scaleY(' +
                    Math.abs(v[key]) / scale +
                    ')',
                }}
              />
            </div>
          ))}
        </div>
        <div className="report-axis">
          <span>{when(series[0][0])}</span>
          {series.length > 1 && <span>{when(series.at(-1)![0])}</span>}
        </div>
      </div>
      <details className="finance-disclosure">
        <summary>
          Tabla de evolución <ChevronDown size={14} />
        </summary>
        <div className="finance-scroll">
          <table className="finance-table" aria-label="Evolución del período">
            <thead>
              <tr>
                <th>Período</th>
                {metrics.map((m) => (
                  <th className="numeric" key={m}>
                    {labels[m]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map(([d, v]) => (
                <tr key={d}>
                  <th scope="row">
                    <button type="button" className="text-link" onClick={() => drill(d)}>
                      {when(d)}
                    </button>
                  </th>
                  {metrics.map((m) => (
                    <td className="numeric" key={m} data-cents={v[m]}>
                      {money(v[m])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
function Headline({ report }: { report: Report }) {
  const c = report.current!,
    p = report.previous!,
    currency = report.currency;
  const diff = (m: (typeof metrics)[number]) => comparison(c[m], p[m], currency);
  return (
    <section className="finance-primary finance-recovery report-main">
      <div className="finance-heading">
        <h2>Ahorro del período</h2>
        <span className="finance-context">
          {report.consolidated ? 'Consolidado · ' : ''}
          {currency}
        </span>
      </div>
      <div className="finance-amount" data-cents={c.netCents}>
        <Amount cents={c.netCents} currency={currency} />
      </div>
      <p>
        {diff('netCents')} · antes {formatCents(p.netCents, currency)}
      </p>
      <dl>
        {metrics.slice(0, 2).map((m) => (
          <div key={m}>
            <dt>
              {labels[m]}
              <small>{diff(m)}</small>
            </dt>
            <dd data-cents={c[m]}>
              <Amount cents={c[m]} currency={currency} />
              <small>Antes {formatCents(p[m], currency)}</small>
            </dd>
          </div>
        ))}
      </dl>
      <p>
        Ingresos menos gastos de actividad. Excluye transferencias, reservas, capital de préstamos y entregas.
      </p>
    </section>
  );
}
const order = ['Categorías', 'Recurrencias', 'Clientes', 'Proyectos'] as const;
function Ranking({
  current,
  scope,
  data,
  projects,
  narrow,
}: { current: NonNullable<Report['current']>; narrow: (o: ReportOptions) => void } & Pick<
  Props,
  'scope' | 'data' | 'projects'
>) {
  const [tab, select] = useState<(typeof order)[number]>('Categorías');
  const map = (items: { id: string; name: string }[]) => new Map(items.map((r) => [r.id, r.name]));
  const tabs = scope.spaceId === 'personal' ? order.slice(0, 2) : order;
  const [group, lookup, key]: [Groups, Map<string, string> | null, keyof ReportOptions] =
    tab === 'Categorías'
      ? [current.categories, map(data.categories), 'categoryId']
      : tab === 'Clientes'
        ? [current.customers, map(data.customers), 'customerId']
        : tab === 'Proyectos'
          ? [current.projects, map(projects), 'projectId']
          : [current.recurring, null, 'recurrence'];
  const items = Object.entries(group).sort(([, a], [, b]) =>
    tab === 'Categorías' || tab === 'Recurrencias'
      ? b.expenseCents - a.expenseCents || b.incomeCents - a.incomeCents
      : b.incomeCents - a.incomeCents
  );
  return (
    <section className="report-ranking finance-section">
      <SelectionGroup className="report-tabs" label="Agrupar por" value={tab}>
        {tabs.map((name) => (
          <button key={name} type="button" aria-pressed={tab === name} onClick={() => select(name)}>
            {name}
          </button>
        ))}
      </SelectionGroup>
      <PageMotion stage="calendar" changeKey={tab}>
        {!items.length ? (
          <p className="finance-empty">Sin registros para esta agrupación.</p>
        ) : (
          <div className="finance-scroll">
            <table className="finance-table" aria-label={tab}>
              <thead>
                <tr>
                  <th>{tab}</th>
                  <th className="numeric">Ingresos</th>
                  <th className="numeric">Gastos</th>
                  <th className="numeric">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {items.map(([id, r]) => (
                  <tr key={id}>
                    <td>
                      <button
                        type="button"
                        className="finance-table-link"
                        onClick={() => narrow({ [key]: id })}
                      >
                        <strong>{lookup?.get(id) ?? (id === 'none' ? 'Sin categoría' : id)}</strong>{' '}
                        <ChevronRight size={12} />
                      </button>
                    </td>
                    {metrics.map((m) => (
                      <td key={m} className="numeric" data-cents={r[m]}>
                        {formatCents(r[m], scope.currency)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {tab === 'Clientes' && (
          <p className="finance-note">
            Solo se asignan gastos de proyectos con un único cliente vinculado por servicio.
          </p>
        )}
        {tab === 'Recurrencias' && (
          <p className="finance-note">
            Débitos, servicios mensuales y recurrencias confirmadas, agrupados por nombre.
          </p>
        )}
      </PageMotion>
    </section>
  );
}
export function FinanceReports({
  analysis,
  data,
  projects,
  entries,
  scope,
  open,
  marked,
  onRate,
  onMovements,
  onOpen,
  update,
}: Props) {
  const { query, report, error } = analysis;
  const { spaceId, currency, month, ...options } = query;
  const [expanded, toggle] = useState(false);
  const [stack, history] = useState<{ month: string; items: ReportOptions[] }>({ month, items: [] });
  const trail = stack.month === month ? stack.items : [];
  const [limit, show] = useState(60);
  const narrowed = (opt: ReportOptions) => {
    history({ month, items: [...trail, options] });
    update({ ...options, ...opt });
    show(60);
    const el = document.querySelector<HTMLElement>('.report-controls');
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  };
  const set = (next: ReportOptions) => {
    history({ month, items: [] });
    update(next);
    show(60);
  };
  const mixed = data.accounts.some((a) => a.spaceId === spaceId && a.currency !== currency);
  const accounts = data.accounts.filter(
    (a) => a.spaceId === spaceId && (options.consolidate || a.currency === currency)
  );
  const indexed = useMemo(() => {
    const foreign = query.consolidate
      ? ledger(data, projects, { spaceId, currency: currency === 'USD' ? 'ARS' : 'USD' })
      : [];
    return new Map([...entries, ...foreign].map((r) => [r.key, r]));
  }, [data, entries, projects, spaceId, currency, query.consolidate]);
  const rows = report?.rows?.map((r) => indexed.get(r.key)).filter((r): r is Entry => !!r) ?? [];
  const c = report?.current;
  const filters = [
    [
      'accountId',
      'Todas las cuentas',
      accounts.map((a) => ({ id: a.id, name: a.name + ' · ' + a.currency })),
    ],
    [
      'categoryId',
      'Todas las categorías',
      [{ id: 'none', name: 'Sin categoría' }, ...data.categories.filter((c) => c.spaceId === spaceId)],
    ],
    ['customerId', 'Todos los clientes', spaceId === 'company' ? data.customers : []],
    ['projectId', 'Todos los proyectos', spaceId === 'personal' ? [] : projects],
    [
      'provider',
      'Todos los proveedores',
      [...new Set([...indexed.values()].map((e) => e.provider).filter(Boolean))].map((name) => ({
        id: name,
        name,
      })),
    ],
  ] as const;
  const chips = filters.flatMap(([key, , items]) =>
    options[key] ? [{ key, name: items.find((r) => r.id === options[key])?.name ?? options[key] }] : []
  );
  const filtered = Boolean(
    chips.length || options.recurrence || (options.activity && options.activity !== 'all')
  );
  const hasHistory = indexed.size > 0 || !!(report && Object.keys(report.undated).length);
  const custom = options.range === 'custom';
  return (
    <>
      <div className="report-controls" tabIndex={-1}>
        <Select
          label="Período del informe"
          variant="filter"
          value={options.range ?? 'month'}
          options={modes}
          onValueChange={(range) =>
            set({
              ...options,
              range,
              from: range === 'custom' ? month + '-01' : undefined,
              to:
                range === 'custom'
                  ? month === data.asOf.slice(0, 7)
                    ? data.asOf
                    : month + '-' + new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()
                  : undefined,
            })
          }
        />
        {custom &&
          (['from', 'to'] as const).map((key) => (
            <label key={key}>
              {key === 'from' ? 'Desde' : 'Hasta'}
              <input
                type="date"
                value={options[key] ?? ''}
                onChange={(e) => set({ ...options, [key]: e.target.value })}
              />
            </label>
          ))}
        <Select
          label="Actividad del informe"
          variant="filter"
          options={activities}
          value={options.activity ?? 'all'}
          onValueChange={(activity) => set({ ...options, activity })}
        />
        <button
          type="button"
          className="button subtle"
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          <SlidersHorizontal size={14} />
          Filtros
        </button>
        {mixed && (
          <>
            <label className="report-check">
              <input
                type="checkbox"
                checked={!!options.consolidate}
                onChange={(e) => set({ ...options, accountId: undefined, consolidate: e.target.checked })}
              />
              Consolidar en {currency}
            </label>
            <button type="button" className="text-link" onClick={() => onRate()}>
              Cotizaciones
            </button>
          </>
        )}
      </div>
      {expanded && (
        <PageMotion stage="calendar" className="report-controls">
          {filters.map(
            ([k, label, items]) =>
              !!items.length && (
                <Select
                  key={k}
                  variant="filter"
                  label={label}
                  value={options[k] ? 'id:' + options[k] : '*'}
                  options={[
                    { value: '*', label },
                    ...items.map((i) => ({ value: 'id:' + i.id, label: i.name })),
                  ]}
                  onValueChange={(v) => set({ ...options, [k]: v === '*' ? undefined : v.slice(3) })}
                />
              )
          )}
        </PageMotion>
      )}
      {(!!trail.length || !!chips.length || options.recurrence) && (
        <div className="report-controls">
          {!!trail.length && (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                update(trail.at(-1)!);
                history({ month, items: trail.slice(0, -1) });
              }}
            >
              <ArrowLeft size={14} />
              Volver al desglose
            </button>
          )}
          {chips.map(({ key, name }) => (
            <button
              type="button"
              key={key}
              className="text-link"
              onClick={() => set({ ...options, [key]: undefined })}
            >
              {name} ×
            </button>
          ))}
          {options.recurrence && (
            <button
              type="button"
              className="text-link"
              onClick={() => set({ ...options, recurrence: undefined })}
            >
              {options.recurrence} ×
            </button>
          )}
        </div>
      )}
      {error ? (
        <EmptyState
          variant="warning"
          announce="alert"
          icon={<StateIcon icon={CircleAlert} tone="warn" />}
          title="No se pudo calcular el informe"
          description={
            custom
              ? 'Revisá las fechas del período o volvé a intentarlo.'
              : 'Volvé a intentarlo para actualizar la comparación.'
          }
        >
          <button type="button" className="button subtle" onClick={analysis.retry}>
            <RotateCcw size={15} />
            Volver a intentar
          </button>
        </EmptyState>
      ) : !report || (analysis.loading && !c?.count) ? (
        <LoadingState label="Calculando el informe…" />
      ) : (
        <div className="report-results" inert={analysis.loading} aria-busy={analysis.loading}>
          <div className="finance-heading report-period">
            <span>
              {span(report.from, report.to)} · {currency}
            </span>
            <button
              type="button"
              title="Abrir el período anterior"
              onClick={() => narrowed({ range: 'custom', from: report.previousFrom, to: report.previousTo })}
            >
              Anterior · {span(report.previousFrom, report.previousTo)} <ChevronRight size={12} />
            </button>
          </div>
          {!c ? (
            <section className="finance-section">
              <div className="finance-heading">
                <h2>Faltan cotizaciones</h2>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => onRate(Object.keys(report.missingRates)[0])}
                >
                  Cargar cotización
                </button>
              </div>
              <p className="finance-note">
                Para consolidar hace falta una referencia vigente el{' '}
                {Object.keys(report.missingRates).map(dateText).join(', ')}. Desactivá la consolidación para
                ver o exportar cada moneda.
              </p>
              {(
                [
                  ['Selección', report.originals],
                  ['Anterior', report.previousOriginals],
                ] as const
              ).map(([name, group]) =>
                Object.entries(group).map(([unit, t]) => (
                  <p key={name + unit} className="finance-note">
                    {name} · {unit} · {t.count} movimientos · Ingresos{' '}
                    {formatCents(t.incomeCents, unit as Currency)} · Gastos{' '}
                    {formatCents(t.expenseCents, unit as Currency)}
                  </p>
                ))
              )}
            </section>
          ) : !c.count && !report.previous?.count ? (
            filtered ? (
              <EmptyState
                title="Sin actividad con estos filtros"
                description="Podés ver toda la actividad sin cambiar el período."
              >
                <button
                  type="button"
                  className="button subtle"
                  onClick={() => {
                    set({
                      range: options.range,
                      from: options.from,
                      to: options.to,
                      consolidate: options.consolidate,
                    });
                    document.querySelector<HTMLElement>('.report-controls')?.focus({ preventScroll: true });
                  }}
                >
                  Limpiar filtros
                </button>
              </EmptyState>
            ) : (
              <EmptyState
                variant="report"
                illustration="report"
                title={
                  hasHistory ? 'Sin actividad en estos períodos' : 'Todavía no hay actividad para informar'
                }
                description={
                  hasHistory
                    ? 'No hay ingresos ni gastos con fecha en los dos períodos comparados. Probá con otras fechas.'
                    : 'Cuando registres un ingreso o un gasto, vas a poder comparar períodos y ver cómo cambia tu ahorro.'
                }
              >
                <button type="button" className="text-link ev-link" onClick={onMovements}>
                  Ver movimientos <ArrowRight size={15} />
                </button>
              </EmptyState>
            )
          ) : (
            <>
              <div className="finance-summary report-summary">
                <Headline report={report} />
                <Evolution report={report} narrow={narrowed} />
              </div>
              {report.consolidated && (
                <p className="finance-note">
                  Cada movimiento usa la última referencia del día o de una fecha anterior. El detalle
                  conserva el importe y la cotización originales.
                </p>
              )}
              {!c.count && (
                <p className="finance-note" role="status">
                  Sin actividad fechada en esta selección.
                </p>
              )}
              <Ranking {...{ current: c, scope, data, projects, narrow: narrowed }} />
              <section className="finance-section report-details">
                <div className="finance-heading">
                  <h2>Movimientos · {c.count}</h2>
                  {rows.length === c.count && (
                    <ExportSelection
                      {...{
                        data,
                        projects,
                        scope,
                        rows,
                        facts: report.rows,
                        period: span(report.from, report.to),
                      }}
                    />
                  )}
                </div>
                {rows.length !== c.count ? (
                  <p role="alert">Los movimientos cambiaron. Volvé a abrir el informe.</p>
                ) : (
                  rows.slice(0, limit).map((r, i) => {
                    const f = report.rows![i],
                      n = f.incomeCents - f.expenseCents;
                    return (
                      <button
                        type="button"
                        key={r.key}
                        className="finance-entry"
                        data-row={r.key}
                        data-saved={marked === r.key || undefined}
                        onClick={() => open(r)}
                      >
                        <span className="finance-entry-title">
                          <strong>{r.name}</strong>
                          <small>
                            {dateText(f.paidOn)} · {r.context}
                          </small>
                          {f.rateMicros && (
                            <small>
                              {formatCents(f.originalIncomeCents - f.originalExpenseCents, f.currency)} · 1
                              USD = {rateText(f.rateMicros)} ARS · {dateText(f.quotedOn!)}
                            </small>
                          )}
                        </span>
                        <span data-cents={n} className={'finance-money' + (n > 0 ? ' finance-in' : '')}>
                          {n > 0 ? '+ ' : ''}
                          {formatCents(n, currency)}
                        </span>
                      </button>
                    );
                  })
                )}
                {limit < rows.length && (
                  <button className="text-link" type="button" onClick={() => show(limit + 60)}>
                    Ver más movimientos
                  </button>
                )}
              </section>
            </>
          )}
          {Object.entries(report.undated).map(([unit, t]) => (
            <p className="finance-note" key={unit}>
              {formatCents(t.incomeCents, unit as Currency)} acumulados sin fecha efectiva en el historial. Se
              excluyen de ambos períodos y de la exportación.
            </p>
          ))}
          <ReportStatus {...{ data, scope, projects, onOpen }} />
        </div>
      )}
    </>
  );
}
