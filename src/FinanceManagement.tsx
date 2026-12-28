import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ArrowRight, ChevronDown, Plus, Settings2 } from 'lucide-react';
import type { FinanceScope, FinanceData, FinanceTarget, ApplyFinance } from './finance';
import {
  company,
  financeEvents,
  managementEvents,
  eventTarget,
  formatCents,
  scopedFinance,
} from './financeView';
import { dayLabel, scopeKey, type Filters } from './financeLedger';
import { usePulsePeriod } from './useWorkspacePresence';
import { PageMotion } from './PageMotion';
import { Select } from './Select';
import { ProfessionalDialog, dateText, recoveryOptions, type Task } from './ProfessionalForms';
import { distribution, inheritedParticipants, projectEconomy } from './professional';
import type { Project } from './model';
import './finance-management.css';

type Shared = {
  data: FinanceData;
  projects: Project[];
  apply: ApplyFinance;
  onOpen: (t: FinanceTarget) => void;
};
type ProjectProps = Shared & {
  projectId: string;
  scope: FinanceScope;
  detail: () => void;
  compact?: boolean;
};
function Summary({ data, projectId, scope, detail, apply, projects, onOpen, compact }: ProjectProps) {
  const [edit, configure] = useState(false);
  const stats = projectEconomy(data, scope, projectId);
  const money = (n: number) => formatCents(n, scope.currency);
  const row = (title: string, n: number | null) => (
    <div>
      <dt>{title}</dt>
      <dd data-cents={n}>{n === null ? 'Sin definir' : money(n)}</dd>
    </div>
  );
  const obligations = scopedFinance(data, scope).obligations.filter(
    (o) => o.projectId === projectId && o.remainingCents > 0
  );
  const configureButton = (
    <button className="text-link" onClick={() => configure(true)}>
      {stats.budget !== null ? 'Editar acuerdo' : 'Definir presupuesto'}
    </button>
  );
  const breakdown = (
    <>
      <dl>
        {row('Presupuesto acordado', stats.budget)}
        {row('Cobrado', stats.collected)}
        {stats.outstanding !== null && row('Pendiente del acuerdo', stats.outstanding)}
        {row('Gastos pagados', stats.costs)}
        {row('Resultado de caja', stats.result)}
      </dl>
      <dl>
        {row('Por cobrar', stats.receivable)}
        {!!stats.overdue && row('Vencido', stats.overdue)}
        {row('Por pagar', stats.payable)}
      </dl>
      <p className="finance-note">
        El saldo por cobrar incluye cuentas abiertas y cuotas hasta hoy.
        {stats.unassigned > 0 &&
          ' Hay ' +
            stats.unassigned +
            (stats.unassigned === 1 ? ' gasto sin proyecto' : ' gastos sin proyecto') +
            ' en este espacio.'}
      </p>
      {compact &&
        obligations.map((o) => (
          <button key={o.id} className="pro-balance" onClick={() => onOpen({ kind: 'obligation', id: o.id })}>
            <span>
              {o.party} · {o.description}
              <small>
                {o.payable ? 'Por pagar' : 'Por cobrar'} · {dateText(o.dueDate)}
              </small>
            </span>
            <strong>{money(o.remainingCents)}</strong>
          </button>
        ))}
    </>
  );
  return (
    <section className="finance-section project-economy" aria-label="Resumen económico">
      {compact ? (
        <>
          <div className="overview-figures">
            <div>
              Presupuesto
              <strong data-cents={stats.budget}>
                {stats.budget === null ? 'Sin definir' : money(stats.budget)}
              </strong>
            </div>
            <div>
              Cobrado<strong data-cents={stats.collected}>{money(stats.collected)}</strong>
            </div>
            <div>
              Por cobrar<strong data-cents={stats.receivable}>{money(stats.receivable)}</strong>
            </div>
          </div>
          <div className="economy-links">
            <button className="text-link" onClick={detail}>
              <ArrowUpRight size={14} /> Ver en Finanzas
            </button>
            {configureButton}
          </div>
          <details className="overview-breakdown">
            <summary>
              Detalle económico <ChevronDown size={14} />
            </summary>
            {breakdown}
          </details>
        </>
      ) : (
        <>
          <div className="finance-heading">
            <h2>{projects.find((p) => p.id === projectId)?.name}</h2>
            {configureButton}
          </div>
          {breakdown}
          <button className="text-link" onClick={detail}>
            Ver movimientos del proyecto <ArrowRight size={14} />
          </button>
        </>
      )}
      {edit && (
        <ProfessionalDialog
          {...{ data, projects, apply, scope, projectId }}
          task={{ type: 'budget' }}
          onClose={() => configure(false)}
        />
      )}
    </section>
  );
}

export function projectScopes(data: FinanceData, projectId: string) {
  if (!data.asOf || !data.spaces?.length || !data.accounts?.length) return [];
  const keys = new Set(
    [...(data.budgets ?? []), ...data.incomes, ...data.expenses, ...(data.obligations ?? [])]
      .filter((r) => r.projectId === projectId)
      .map(scopeKey)
  );
  if (data.services.some((s) => s.projectId === projectId && s.mode !== 'none')) keys.add(scopeKey(company));
  const spaces = new Set(data.spaces.filter((s) => s.id !== 'personal' && !s.archived).map((s) => s.id));
  const scopes = new Map<string, FinanceScope & { linked: boolean }>();
  for (const { spaceId, currency } of data.accounts) {
    if (!spaces.has(spaceId)) continue;
    const key = scopeKey({ spaceId, currency });
    scopes.set(key, { spaceId, currency, linked: keys.has(key) });
  }
  return [...scopes.values()];
}

export function ProjectFinance(
  props: Shared & {
    projectId: string;
    scopes: ReturnType<typeof projectScopes>;
    open: (scope: FinanceScope) => void;
  }
) {
  const { data, scopes } = props;
  const [key, select] = useState('');
  const { spaceId, currency } =
    scopes.find((s) => scopeKey(s) === key) ??
    scopes.find((s) => s.linked) ??
    scopes.find((s) => scopeKey(s) === scopeKey(company)) ??
    scopes[0];
  const current: FinanceScope = { spaceId, currency };
  usePulsePeriod(
    data.asOf.slice(0, 7),
    data.spaces.find((s) => s.id === current.spaceId)?.name ?? '',
    current
  );
  return (
    <div className="project-finance">
      <div className="overview-finance-header">
        <h2>Resumen económico</h2>
        <Select
          variant="filter"
          label="Espacio del proyecto"
          value={scopeKey(current)}
          options={scopes.map((s) => ({
            value: scopeKey(s),
            label: data.spaces.find((a) => a.id === s.spaceId)?.name + ' · ' + s.currency,
          }))}
          onValueChange={select}
        />
      </div>
      <PageMotion stage="calendar" changeKey={scopeKey(current)}>
        <Summary {...props} scope={current} detail={() => props.open(current)} compact />
      </PageMotion>
    </div>
  );
}

export function FinanceManagement(
  props: Shared & {
    scope: FinanceScope;
    projectId?: string;
    filters: Filters;
    onFilter: (next: Filters) => void;
    go: (f: Filters) => void;
    onProject: (id: string) => void;
  }
) {
  const { data, scope, projectId, apply, projects, go, onOpen, onProject } = props;
  const [task, edit] = useState<Task>();
  const { filters, onFilter } = props;
  const { pendingKind: filter = 'all', party = '' } = filters;
  const setFilter = (v: string) => onFilter({ ...filters, pendingKind: v === 'all' ? undefined : v });
  const contact = (name: string) => onFilter({ ...filters, party: name || undefined });
  const d = scopedFinance(data, scope);
  const money = (n: number) => formatCents(n, scope.currency);
  const business = scopeKey(scope) === scopeKey(company);
  const match = (id?: string | null) => !projectId || projectId === id;
  const visible = managementEvents(financeEvents(data, projects), scope, data.asOf, filters);
  const people = distribution(data, scope);
  const parties = [
    ...new Set([
      ...d.obligations.filter((o) => match(o.projectId)).map((o) => o.party),
      ...d.expenses.flatMap((e) => (e.provider && match(e.projectId) ? [e.provider] : [])),
      ...(business
        ? data.customers
            .filter(
              (c) =>
                !projectId || data.services.some((s) => s.customerId === c.id && s.projectId === projectId)
            )
            .map((c) => c.name)
        : []),
    ]),
  ].sort();
  const history = d.obligations.filter(
    (o) => !o.remainingCents && match(o.projectId) && (!party || o.party === party)
  );
  const total = (kind: string) =>
    visible.filter((e) => e.kind === kind).reduce((n, e) => n + e.amountCents!, 0);
  const client = business && data.customers.find((c) => c.name === party);
  const provider = d.expenses.some((e) => e.provider === party && match(e.projectId));
  const rules = d.rules.filter((r) => r.effectiveOn <= data.asOf);
  const latest = rules.at(-1);
  const participants = latest?.participants ?? inheritedParticipants(data, scope);
  return (
    <div className="finance-ledger pro-layout">
      <div className="pro-column">
        <section className="finance-section" aria-label="Cuentas pendientes">
          <div className="finance-heading">
            <h2>Cuentas pendientes</h2>
            <div className="finance-heading-actions">
              {[false, true].map((payable) => (
                <button
                  key={String(payable)}
                  className="button subtle"
                  onClick={() => edit({ type: 'obligation', payable })}
                >
                  <Plus size={14} />
                  {payable ? 'Por pagar' : 'Por cobrar'}
                </button>
              ))}
            </div>
          </div>
          <div className="pro-filters">
            <Select
              variant="filter"
              label="Cliente o proveedor"
              value={party ? 'name:' + party : 'all'}
              options={[
                { value: 'all', label: 'Clientes y proveedores' },
                ...parties.map((p) => ({ value: 'name:' + p, label: p })),
              ]}
              onValueChange={(v) => contact(v === 'all' ? '' : v.slice(5))}
            />
            <Select
              variant="filter"
              label="Tipo de pendiente"
              value={filter}
              options={[
                { value: 'all', label: 'Todos' },
                { value: 'Cobro', label: 'Por cobrar' },
                { value: 'Pago', label: 'Por pagar' },
                { value: 'late', label: 'Vencidos' },
              ]}
              onValueChange={setFilter}
            />
          </div>
          {client && (
            <button className="text-link" onClick={() => onOpen({ kind: 'customer', id: client.id })}>
              Ver ficha de {client.name}
            </button>
          )}
          {provider && (
            <button className="text-link" onClick={() => go({ projectId, provider: party, range: 'all' })}>
              Ver gastos de {party}
            </button>
          )}
          <PageMotion stage="calendar" changeKey={filter + party}>
            <dl className="pro-sums">
              {['Cobro', 'Pago'].map((k) => (
                <div key={k}>
                  <dt>{k === 'Pago' ? 'Por pagar' : 'Por cobrar'}</dt>
                  <dd data-cents={total(k)}>{money(total(k))}</dd>
                </div>
              ))}
            </dl>
            <p className="finance-note">
              {filter === 'late' ? 'Solo vencidos' : 'Cuentas abiertas y cuotas vencidas o de hoy'} ·{' '}
              {dateText(data.asOf)}
            </p>
            {visible.map((e) => {
              const target = eventTarget(e);
              const pay = e.kind === 'Pago';
              return (
                <button
                  key={e.id}
                  className="finance-entry"
                  onClick={() => {
                    if (target.kind === 'customer' || target.kind === 'obligation') onOpen(target);
                  }}
                >
                  {pay ? <ArrowUpRight size={17} /> : <ArrowDownLeft className="finance-in" size={17} />}
                  <span className="finance-entry-title">
                    <strong>{e.name}</strong>
                    <small>{e.detail}</small>
                  </span>
                  <time data-late={e.date < data.asOf}>
                    {dayLabel(e.date)} {e.date.slice(0, 4)}
                  </time>
                  <span className="finance-money">{money(e.amountCents!)}</span>
                </button>
              );
            })}
            {!visible.length ? <p className="finance-empty">Sin pendientes para esta selección.</p> : null}
          </PageMotion>
          {!!history.length && (
            <details className="finance-history">
              <summary>
                <ChevronDown size={14} /> Cuentas saldadas · {history.length}
              </summary>
              {history.map((o) => (
                <button
                  key={o.id}
                  className="pro-balance"
                  onClick={() => onOpen({ kind: 'obligation', id: o.id })}
                >
                  <span>
                    {o.party} · {o.description}
                  </span>
                  <strong>{money(o.amountCents)}</strong>
                </button>
              ))}
            </details>
          )}
        </section>
        {business &&
          (data.services.some((s) => match(s.projectId)) || data.domains.some((o) => match(o.projectId))) && (
            <section className="finance-section">
              <div className="finance-heading">
                <h2>Servicios y dominios</h2>
              </div>
              {data.services
                .filter((s) => match(s.projectId))
                .map((s) => (
                  <button
                    className="pro-balance"
                    key={s.id}
                    onClick={() => onOpen({ kind: 'customer', id: s.customerId, serviceId: s.id })}
                  >
                    <span>
                      {data.customers.find((c) => c.id === s.customerId)?.name}
                      <small>{projects.find((p) => p.id === s.projectId)?.name ?? 'Sin proyecto'}</small>
                    </span>
                    <small>
                      {s.paused
                        ? 'En pausa'
                        : s.nextDueDate
                          ? dateText(s.nextDueDate)
                          : s.mode === 'none'
                            ? 'Sin cobro'
                            : 'Al día'}
                    </small>
                  </button>
                ))}
              {data.domains
                .filter((o) => match(o.projectId))
                .map((o) => (
                  <button
                    className="pro-balance"
                    key={o.id}
                    onClick={() => onOpen({ kind: 'domain', id: o.id })}
                  >
                    <span>{o.name}</span>
                    <small>
                      {o.clientPays ? 'Renueva el cliente' : o.dueDate ? dateText(o.dueDate) : 'Sin fecha'}
                    </small>
                  </button>
                ))}
            </section>
          )}
      </div>
      <div className="finance-side">
        {projectId ? (
          <>
            <Summary {...props} projectId={projectId} detail={() => go({ range: 'all', projectId })} />
            <button className="text-link" onClick={() => onProject(projectId)}>
              Abrir proyecto <ArrowRight size={14} />
            </button>
          </>
        ) : (
          <>
            <section className="finance-section">
              <div className="finance-heading">
                <h2>Reintegros y reparto</h2>
                <button className="text-link" onClick={() => edit({ type: 'rule' })}>
                  <Settings2 size={14} />
                  Nueva regla
                </button>
              </div>
              <p className="finance-note">
                {participants.map((p) => p.name + ' ' + p.points / 100 + ' %').join(' · ') || 'Sin socios'}{' '}
                · {recoveryOptions.find((o) => o.value === (latest?.recovery ?? 'oldest'))?.label}
              </p>
              {!participants.length && (
                <p className="finance-note">
                  El excedente queda en este espacio. Para repartirlo, agregá participantes en una regla.
                </p>
              )}
              {people.map((r) => (
                <details key={r.person} className="finance-history pro-allocation">
                  <summary>
                    <ChevronDown size={14} />
                    <h3>{r.person}</h3>
                    <span className="finance-context">{money(r.pending)} por entregar</span>
                  </summary>
                  <dl>
                    {[
                      ['Adelantado', r.advanced],
                      ['Por recuperar', r.advanced - r.recovered],
                      ['Recuperado', r.recovered],
                      ['Ganancia asignada', r.profit],
                      ['Entregado', r.delivered],
                    ].map(([label, n]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{money(Number(n))}</dd>
                      </div>
                    ))}
                  </dl>
                  {r.pending > 0 && (
                    <button
                      className="text-link"
                      onClick={() => edit({ type: 'payout', person: r.person, amount: r.pending })}
                    >
                      Registrar entrega
                    </button>
                  )}
                  {d.expenses
                    .filter((e) => e.advancedBy === r.person)
                    .map((e) => (
                      <div className="pro-balance" key={e.id}>
                        <small>
                          {e.description} · {dayLabel(e.paidOn)}
                        </small>
                        <small>
                          {money(e.recoveredCents)} de {money(e.amountCents)}
                        </small>
                      </div>
                    ))}
                </details>
              ))}
              {!!d.rules.length && (
                <details className="finance-history">
                  <summary>
                    <ChevronDown size={14} />
                    Vigencias
                  </summary>
                  {d.rules.map((r) => (
                    <div className="pro-balance" key={r.effectiveOn}>
                      <span>
                        {dateText(r.effectiveOn)}
                        <small>{recoveryOptions.find((o) => o.value === r.recovery)?.label}</small>
                      </span>
                      <small>
                        {r.participants.map((p) => p.name + ' ' + p.points / 100 + ' %').join(' · ') ||
                          'Sin socios'}
                      </small>
                    </div>
                  ))}
                </details>
              )}
              {!!d.payouts.length && (
                <details className="finance-history">
                  <summary>
                    <ChevronDown size={14} />
                    Entregas realizadas
                  </summary>
                  {d.payouts.map((p) => (
                    <button key={p.id} className="pro-balance" onClick={() => edit({ type: 'undo', row: p })}>
                      <span>
                        {p.person} · {dateText(p.paidOn)}
                      </span>
                      <strong>{money(p.amountCents)}</strong>
                    </button>
                  ))}
                </details>
              )}
            </section>
            <section className="finance-section">
              <div className="finance-heading">
                <h2>Proyectos</h2>
              </div>
              {projects.map((p) => (
                <button key={p.id} className="pro-balance" onClick={() => onProject(p.id)}>
                  <span>{p.name}</span>
                  <ArrowRight size={14} />
                </button>
              ))}
            </section>
          </>
        )}
      </div>
      {task && (
        <ProfessionalDialog
          {...{ task, data, projects, apply, scope, projectId }}
          onClose={() => edit(undefined)}
        />
      )}
    </div>
  );
}
