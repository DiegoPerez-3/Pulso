import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { usePulsePeriod } from './useWorkspacePresence';
import {
  CalendarDays,
  ChartNoAxesCombined,
  ArrowLeft,
  ArrowLeftRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Plus,
  Settings2,
  UserRound,
  Wallet,
  Landmark,
  PiggyBank,
} from 'lucide-react';
import { fromISO, localDate, type Project } from './model';
import { AccountDialog, kinds, type Task } from './FinanceAccounts';
import { availableToday, formatCents } from './financeView';
import {
  accountsFor,
  ledger,
  selection,
  selectionSummary,
  scopeKey,
  type Filters,
  type Entry,
} from './financeLedger';
import { FinancePlanning, CreditCards } from './FinancePlanning';
import { FinanceManagement } from './FinanceManagement';
import { ProfessionalDialog } from './ProfessionalForms';
import type { Payout } from './finance';
import { FinanceMovements } from './FinanceMovements';
import { Overview, monthName } from './FinanceOverview';
import type { ApplyFinance, FinanceData, FinanceTarget, FinanceScope } from './finance';
import { MovementDialog, SubscriptionCreateDialog, type Draft } from './FinanceDialogs';
import { PageMotion } from './PageMotion';
import { SelectionGroup } from './SelectionGroup';
import { Select } from './Select';
import { CurrencyDialog, type FXTask } from './CurrencyDialog';
import { FinanceReports } from './FinanceReports';
import { useReport, type ReportOptions } from './reports';
import './finance-page.css';
import './finance-reports.css';

type PeriodProps = {
  range?: string;
  month: string;
  available: string[];
  onChange: (month: string) => void;
};

function shiftMonth(month: string, delta: number) {
  const date = fromISO(month + '-01');
  date.setMonth(date.getMonth() + delta);
  return localDate(date).slice(0, 7);
}

function PeriodPicker({ month, available, onChange, range }: PeriodProps) {
  const step = range === 'quarter' ? 3 : range === 'year' ? 12 : 1;
  const title = step === 3 ? 'Trimestre' : step === 12 ? 'Año' : 'Mes';
  const anchor = (value: string) =>
    value.slice(0, 5) + String(1 + Math.floor((Number(value.slice(5)) - 1) / step) * step).padStart(2, '0');
  const currentMonth = localDate(new Date()).slice(0, 7);
  const recent = Array.from({ length: 12 }, (_, i) => shiftMonth(currentMonth, -i));
  const options = [...new Set([month, ...recent, ...available].map(anchor))]
    .sort()
    .reverse()
    .map((value) => ({
      value,
      label:
        step === 1
          ? monthName(value)
          : step === 12
            ? value.slice(0, 4)
            : 'T' + Math.ceil(Number(value.slice(5)) / 3) + ' · ' + value.slice(0, 4),
    }));
  return (
    <div className="finance-period" role="group" aria-label="Período de consulta">
      <button
        className="icon-button"
        type="button"
        aria-label={title + ' anterior'}
        onClick={() => onChange(shiftMonth(month, -step))}
      >
        <ChevronLeft size={16} />
      </button>
      <Select
        variant="filter"
        label={title + ' de consulta'}
        value={anchor(month)}
        options={options}
        onValueChange={onChange}
      />
      <button
        className="icon-button"
        type="button"
        aria-label={title + ' siguiente'}
        onClick={() => onChange(shiftMonth(month, step))}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

const allViews = [
  ['Resumen', LayoutDashboard],
  ['Movimientos', ArrowLeftRight],
  ['Cuentas', Wallet],
  ['Gestión', Building2],
  ['Planificación', CalendarDays],
  ['Informes', ChartNoAxesCombined],
] as const;
type View = (typeof allViews)[number][0];
type Location = {
  view: View;
  month: string;
  filters: Filters;
  report?: ReportOptions;
  scroll?: number;
  focus?: string;
  previous?: Location;
};
export type FinanceMemory = Map<string, Location>;
export type FinanceLink = { id: string; kind: string; fromSearch?: boolean };
type Props = {
  data: FinanceData;
  projects: Project[];
  apply: ApplyFinance;
  scope: FinanceScope;
  onScope: (scope: FinanceScope) => void;
  onOpen: (target: FinanceTarget) => void;
  onProject: (id: string) => void;
  agenda: () => void;
  lastMovement?: { key: string };
  detailOpen: boolean;
  memory: RefObject<FinanceMemory>;
  link?: FinanceLink;
  clearLink: () => void;
};
export default function FinancePage(props: Props) {
  const current = scopeKey(props.scope);
  const [initialKey, setInitialKey] = useState(current);
  if (initialKey && initialKey !== current) setInitialKey('');
  return (
    <PageMotion stage="calendar" changeKey={current}>
      <SpaceView key={current} {...props} entering={initialKey === current} />
    </PageMotion>
  );
}
function SpaceView(props: Props & { entering: boolean }) {
  const { data, scope, onScope, projects, apply, onOpen, lastMovement, detailOpen, memory, link, clearLink } =
    props;
  const key = scopeKey(scope);
  const storageKey = 'pulso.finance.hiddenViews.' + scope.spaceId;
  const [hidden, hide] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const supported = allViews.filter(
    ([v]) =>
      (v !== 'Gestión' || scope.spaceId !== 'personal') &&
      (v !== 'Planificación' || scope.spaceId !== 'company')
  );
  const [payout, undo] = useState<Payout>();
  const space = data.spaces.find((s) => s.id === scope.spaceId)!;
  const currencies = [...new Set(data.accounts.filter((a) => a.spaceId === space.id).map((a) => a.currency))];
  const accounts = accountsFor(data, scope);
  const active = accounts.filter((a) => !a.archived);
  const entries = useMemo(
    () => ledger(data, projects, scope),
    [data, projects, scope.spaceId, scope.currency]
  );
  const [location, locate] = useState<Location>(
    () => memory.current.get(key) ?? { view: 'Resumen', month: data.asOf.slice(0, 7), filters: {} }
  );
  const { view, month, filters } = location;
  const optionalViews: string[] = supported.slice(3).map(([name]) => name);
  // A direct link can temporarily reveal an otherwise hidden view.
  const views = supported.filter(
    ([name]) => name === view || !optionalViews.includes(name) || !hidden.includes(name)
  );
  function showView(name: string, visible: boolean) {
    const next = visible ? hidden.filter((v) => v !== name) : [...hidden, name];
    if (!visible && view === name) switchView('Resumen');
    hide(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Session preference only. */
    }
  }
  const results = useMemo(
    () => (view === 'Movimientos' ? selection(entries, month, filters) : undefined),
    [entries, month, filters, view]
  );
  const analysis = useReport(data, scope, month, location.report, view === 'Informes');
  const financeSelection = useMemo(
    () => (results ? selectionSummary(results) : analysis.summary),
    [results, analysis.summary]
  );
  const [fx, setFX] = useState<FXTask>();
  const [task, configure] = useState<Task>();
  const [draft, register] = useState<Draft>();
  const [creatingSub, subscribe] = useState(false);
  const origin = useRef<{ key: string; index: number } | undefined>(undefined);
  const restore = useRef(true);
  const nested = useRef<{ movement: Props['lastMovement'] } | null>(null);
  useLayoutEffect(() => {
    if (!nested.current || detailOpen) return;
    if (nested.current.movement !== lastMovement) register(undefined);
    nested.current = null;
  }, [detailOpen, lastMovement]);
  const workspace = () => document.getElementById('workspace')!;
  const remember = (): Location => ({
    ...location,
    scroll: workspace()?.scrollTop ?? 0,
    focus: origin.current?.key,
  });
  useLayoutEffect(() => {
    memory.current.set(key, location);
    return () => {
      memory.current.set(key, remember());
    };
  }, [key, location]);
  function change(next: Location) {
    restore.current = true;
    locate(next);
  }
  function switchView(next: View) {
    if (view !== next)
      change({
        month,
        view: next,
        report: location.report,
        filters: next === 'Gestión' || view === 'Gestión' ? {} : filters,
      });
  }
  function drill(target: View, next: Filters = {}) {
    const focus = document.activeElement as HTMLElement;
    const buttons = [...workspace().querySelectorAll<HTMLButtonElement>('.finance-page button')];
    const position = buttons.indexOf(focus as HTMLButtonElement);
    change({
      month,
      view: target,
      filters: next,
      previous: { ...remember(), focus: position >= 0 ? 'button:' + position : undefined },
    });
  }
  function go(next: Filters) {
    drill('Movimientos', next);
  }
  function open(row: Entry) {
    origin.current = {
      key: row.key,
      index: [...workspace().querySelectorAll('[data-row]')].findIndex(
        (e) => e.getAttribute('data-row') === row.key
      ),
    };
    if (row.kind === 'exchange') setFX({ type: 'review', row: row.item.exchange });
    else if (row.kind === 'plan') onOpen({ kind: 'plan', id: row.item.planId, entryId: row.item.id });
    else if (row.kind === 'payout') undo(row.item);
    else if (row.kind === 'payment')
      onOpen({ kind: 'subscription', id: row.item.subscriptionId, paymentId: row.item.id });
    else register({ kind: row.kind, source: row });
  }
  useLayoutEffect(() => {
    if (!link) return;
    const row = entries.find((e) => e.kind === link.kind && e.item.id === link.id);
    if (link.kind === 'project') change({ month, view: 'Gestión', filters: { projectId: link.id } });
    else if (link.kind === 'account')
      change({
        month,
        view: 'Movimientos',
        filters: { accountId: link.id, range: 'all' },
        previous: link.fromSearch ? remember() : { month, view: 'Cuentas', filters: {} },
      });
    else if (row) {
      change({
        month: row.item.paidOn.slice(0, 7),
        previous: link.fromSearch ? remember() : undefined,
        focus: row.key,
        view: 'Movimientos',
        filters: row.effective === null ? { range: 'all' } : {},
      });
      open(row);
    }
    clearLink();
  }, [link]);
  useLayoutEffect(() => {
    if (!restore.current) return;
    restore.current = false;
    const area = workspace();
    area.scrollTop = location.scroll ?? 0;
    const focus = location.focus;
    if (focus) {
      const el = focus.startsWith('button:')
        ? area.querySelectorAll<HTMLButtonElement>('.finance-page button')[Number(focus.slice(7))]
        : [...area.querySelectorAll<HTMLButtonElement>('[data-row]')].find((b) => b.dataset.row === focus);
      const group = el?.closest('details');
      if (group && !group.open) {
        group.open = true;
        area.scrollTop = location.scroll ?? 0;
      }
      (el ?? area.querySelector<HTMLButtonElement>('.finance-scopes [aria-pressed=true]'))?.focus({
        preventScroll: true,
      });
    } else if (document.activeElement === document.body || !document.activeElement?.isConnected)
      area
        .querySelector<HTMLButtonElement>(
          !props.entering ? '.finance-space .select-trigger' : '.finance-scopes [aria-pressed=true]'
        )
        ?.focus({ preventScroll: true });
  }, [location]);
  const blocked = !!fx || !!payout || !!draft || detailOpen || !!task || creatingSub;
  useLayoutEffect(() => {
    if (blocked || !origin.current) return;
    const { key: rowKey, index } = origin.current;
    origin.current = undefined;
    const area = workspace();
    const rows = [...area.querySelectorAll<HTMLButtonElement>('[data-row]')];
    const el =
      rows.find((b) => b.dataset.row === rowKey) ??
      rows[Math.min(rows.length - 1, Math.max(0, index))] ??
      area.querySelector<HTMLButtonElement>('.finance-scopes [aria-pressed=true]');
    el?.focus({ preventScroll: true });
    if (
      el &&
      (el.getBoundingClientRect().bottom < area.getBoundingClientRect().top ||
        el.getBoundingClientRect().top > area.getBoundingClientRect().bottom)
    )
      el.scrollIntoView({ block: 'nearest' });
  }, [blocked]);
  const seen = useRef(lastMovement);
  const [marked, setMarked] = useState<string>();
  useLayoutEffect(() => {
    if (blocked || !lastMovement || seen.current === lastMovement) {
      setMarked(undefined);
      return;
    }
    seen.current = lastMovement;
    setMarked(lastMovement.key);
    const timer = setTimeout(() => setMarked(undefined), 1100);
    return () => clearTimeout(timer);
  }, [lastMovement, blocked, month, view]);
  usePulsePeriod(month, space.name + (space.currency === scope.currency ? '' : ' · ' + scope.currency), {
    ...scope,
    financeView: view,
    financeSelection,
    financeFilters: view === 'Movimientos' || view === 'Gestión' ? filters : undefined,
  });
  const list = { entries, marked, open, register, active: !!active.length };
  const cash = availableToday(data, scope);
  const chosen = active.find((a) => a.id === filters.accountId);
  const accountButton = (a: (typeof accounts)[number]) => (
    <div className="finance-account" key={a.id}>
      <button type="button" className="finance-entry" onClick={() => go({ accountId: a.id, range: 'all' })}>
        {a.kind === 'savings' ? <PiggyBank size={18} /> : <Landmark size={18} />}
        <span className="finance-entry-title">
          <strong>{a.name}</strong>
          <small>
            {kinds.find((k) => k.value === a.kind)?.label ?? 'General'} · {a.currency}
            {a.archived ? ' · Archivada' : ''}
            {a.openingOn
              ? ' · Apertura ' +
                formatCents(a.openingCents!, a.currency) +
                ' al ' +
                a.openingOn.split('-').reverse().join('/')
              : ''}
          </small>
        </span>
        <span className="finance-money" data-cents={a.balanceCents}>
          {a.balanceCents === null ? 'Saldo inicial pendiente' : formatCents(a.balanceCents, a.currency)}
        </span>
      </button>
      {!a.archived && (
        <button
          type="button"
          className="text-link"
          onClick={() => configure({ type: 'opening', account: a })}
        >
          {a.openingOn ? 'Revisar saldo' : 'Definir saldo'}
        </button>
      )}
    </div>
  );
  return (
    <section className="finance-page" aria-label="Finanzas">
      <div className="page-heading finance-header">
        <div>
          <PageMotion as="h1" stage={props.entering ? 'title' : 'calendar'}>
            Finanzas
          </PageMotion>
          <div className="finance-space">
            {space.id === 'personal' ? <UserRound size={15} /> : <Building2 size={15} />}
            <Select
              label="Espacio financiero"
              variant="filter"
              value={space.id}
              options={[
                ...data.spaces.filter((s) => !s.archived).map((s) => ({ value: s.id, label: s.name })),
                { value: '__new__', label: 'Nuevo espacio' },
                { value: '__config__', label: 'Gestionar espacios' },
              ]}
              onValueChange={(id) => {
                if (id === '__new__' || id === '__config__') {
                  configure({ type: id === '__new__' ? 'space' : 'manage' });
                  return;
                }
                onScope({ spaceId: id, currency: data.spaces.find((s) => s.id === id)!.currency });
              }}
            />
          </div>
          {currencies.length > 1 && (
            <Select
              label="Moneda de consulta"
              variant="filter"
              value={scope.currency}
              options={currencies.map((value) => ({ value, label: value }))}
              onValueChange={(currency) => onScope({ ...scope, currency })}
            />
          )}
        </div>
        <button
          type="button"
          className="button primary"
          onClick={() =>
            active.length
              ? register({
                  kind: 'expense',
                  projectId: view === 'Gestión' ? filters.projectId : undefined,
                  accountId: view === 'Movimientos' ? chosen?.id : undefined,
                })
              : configure({ type: 'account' })
          }
        >
          <Plus size={16} />
          {active.length ? 'Registrar' : 'Nueva cuenta'}
        </button>
      </div>
      <PageMotion stage={props.entering ? 'content' : 'calendar'}>
        <div className="finance-nav">
          <SelectionGroup label="Vistas de Finanzas" className="finance-scopes" value={view}>
            {views.map(([label, Icon], i) => (
              <button
                type="button"
                key={label}
                aria-pressed={view === label}
                onClick={() => switchView(label)}
                onKeyDown={(e) => {
                  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
                  e.preventDefault();
                  const j = (i + (e.key === 'ArrowLeft' ? -1 : 1) + views.length) % views.length;
                  (e.currentTarget.parentElement!.children[j] as HTMLButtonElement).focus();
                  switchView(views[j][0]);
                }}
              >
                <Icon size={15} />
                {label}
              </button>
            ))}
          </SelectionGroup>
          {view === 'Gestión' ? (
            <Select
              variant="filter"
              label="Proyecto de gestión"
              value={filters.projectId || 'all'}
              options={[
                { value: 'all', label: 'Todos los proyectos' },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onValueChange={(id) =>
                locate({ ...location, filters: { projectId: id === 'all' ? undefined : id } })
              }
            />
          ) : view === 'Informes' && location.report?.range === 'custom' ? null : (
            <PeriodPicker
              range={view === 'Informes' ? location.report?.range : undefined}
              month={month}
              available={entries.map((e) => e.item.paidOn.slice(0, 7))}
              onChange={(next) => {
                const { range, from, to, ...rest } = filters;
                locate({ ...location, month: next, filters: rest });
              }}
            />
          )}
        </div>
        <PageMotion stage="calendar" changeKey={view === 'Gestión' ? view + filters.projectId : view}>
          {location.previous && (
            <button
              type="button"
              className="text-link finance-back"
              onClick={() => change(location.previous!)}
            >
              <ArrowLeft size={14} />
              Volver a {location.previous.view}
            </button>
          )}
          {view === 'Resumen' ? (
            <Overview
              {...list}
              scope={scope}
              data={data}
              projects={projects}
              month={month}
              go={go}
              accounts={() => drill('Cuentas')}
              configure={configure}
              onOpen={onOpen}
              subscribe={() => subscribe(true)}
              agenda={props.agenda}
            />
          ) : view === 'Informes' ? (
            <FinanceReports
              onMovements={() => go({})}
              {...{ data, scope, projects, analysis, entries, open, onOpen, marked }}
              onRate={(day) => setFX({ type: 'rate', day })}
              update={(report) => locate({ ...location, report })}
            />
          ) : view === 'Movimientos' ? (
            <FinanceMovements
              apply={apply}
              results={results!}
              {...list}
              scope={scope}
              data={data}
              projects={projects}
              month={month}
              filters={filters}
              onFilter={(filters) => locate({ ...location, filters })}
            />
          ) : view === 'Planificación' ? (
            <FinancePlanning
              {...{ data, scope, month, onOpen, apply, go, marked }}
              subscribe={() => subscribe(true)}
            />
          ) : view === 'Gestión' ? (
            <FinanceManagement
              key={filters.projectId ?? 'all'}
              {...{ scope, data, projects, apply, onOpen, go }}
              projectId={filters.projectId}
              filters={filters}
              onFilter={(filters) => locate({ ...location, filters })}
              onProject={props.onProject}
            />
          ) : (
            <>
              <section className="finance-accounts finance-section" aria-label="Cuentas del espacio">
                <div className="finance-heading">
                  <h2>Cuentas de {space.name}</h2>
                  <div className="finance-heading-actions">
                    {currencies.length > 1 && (
                      <button type="button" className="button subtle" onClick={() => setFX({ type: 'rate' })}>
                        Cotizaciones
                      </button>
                    )}
                    {!!active.length &&
                      data.accounts.some(
                        (a) => a.spaceId === space.id && !a.archived && a.currency !== scope.currency
                      ) && (
                        <button
                          type="button"
                          className="button subtle"
                          onClick={() => setFX({ type: 'exchange' })}
                        >
                          <ArrowLeftRight size={15} />
                          Convertir
                        </button>
                      )}
                    {active.length > 1 && (
                      <button
                        type="button"
                        className="button subtle"
                        onClick={() => register({ kind: 'transfer' })}
                      >
                        <ArrowLeftRight size={15} />
                        Transferir
                      </button>
                    )}
                    <button
                      type="button"
                      className="button subtle"
                      onClick={() => configure({ type: 'manage' })}
                    >
                      <Settings2 size={15} />
                      Cuentas y categorías
                    </button>
                    {!!active.length && (
                      <button
                        type="button"
                        className="button subtle"
                        onClick={() => configure({ type: 'account' })}
                      >
                        <Plus size={15} />
                        Nueva cuenta
                      </button>
                    )}
                  </div>
                </div>
                <p className="finance-note">
                  Saldos al {data.asOf.split('-').reverse().join('/')} · {scope.currency}. Abrí una cuenta
                  para consultar todo su historial.
                </p>
                <div className="finance-account-total" aria-live="polite">
                  <span>Disponible hoy · {scope.currency}</span>
                  <strong data-cents={cash}>
                    {cash === null ? 'Saldo pendiente' : formatCents(cash, scope.currency)}
                  </strong>
                </div>
                {active.filter((a) => a.kind !== 'savings').map(accountButton)}
                {active.some((a) => a.kind === 'savings') && <h3>Ahorro</h3>}
                {active.filter((a) => a.kind === 'savings').map(accountButton)}
                {accounts.some((a) => a.archived) && (
                  <details className="finance-disclosure">
                    <summary>Cuentas archivadas</summary>
                    {accounts.filter((a) => a.archived).map(accountButton)}
                  </details>
                )}
              </section>
              {scope.spaceId !== 'company' && (
                <CreditCards {...{ data, scope, month, apply, onOpen, marked }} />
              )}
            </>
          )}
        </PageMotion>
      </PageMotion>
      {fx && <CurrencyDialog task={fx} {...{ scope, apply, data }} onClose={() => setFX(undefined)} />}
      {payout && (
        <ProfessionalDialog
          {...{ scope, data, projects, apply }}
          task={{ type: 'undo', row: payout }}
          onClose={() => undo(undefined)}
        />
      )}
      {task && (
        <AccountDialog
          key={task.type}
          data={data}
          scope={scope}
          apply={apply}
          onScope={onScope}
          task={task}
          choose={configure}
          visibility={{ optionalViews, hidden, showView }}
        />
      )}
      {draft && (
        <MovementDialog
          draft={draft}
          scope={
            draft.source
              ? { spaceId: draft.source.item.spaceId, currency: draft.source.item.currency }
              : scope
          }
          data={data}
          projects={projects}
          apply={apply}
          onScope={onScope}
          onOpen={(target) => {
            nested.current = { movement: lastMovement };
            onOpen(target);
          }}
          onProject={props.onProject}
          onClose={() => register(undefined)}
        />
      )}
      {creatingSub && <SubscriptionCreateDialog apply={apply} onClose={() => subscribe(false)} />}
    </section>
  );
}
