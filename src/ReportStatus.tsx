import type { FinanceData, FinanceScope, FinanceTarget } from './finance';
import type { Project, DueEvent } from './model';
import { managementEvents, financeEvents, eventTarget, formatCents } from './financeView';
import { distribution } from './professional';
import { dateText } from './ProfessionalForms';
import { ChevronDown } from 'lucide-react';
type Props = {
  data: FinanceData;
  scope: FinanceScope;
  projects: Project[];
  onOpen: (target: FinanceTarget) => void;
};
export function ReportStatus({ data, projects, scope, onOpen }: Props) {
  const money = (n: number) => formatCents(n, scope.currency);
  const goals = data.plans.filter(
    (p) => p.kind === 'goal' && p.spaceId === scope.spaceId && p.currency === scope.currency
  );
  const people = distribution(data, scope).filter(
    (p) => p.advanced || p.profit || p.recovered || p.delivered
  );
  const pending = managementEvents(financeEvents(data, projects), scope, data.asOf)
    .filter((e) => e.kind === 'Cobro' && e.amountCents)
    .sort((a, b) => a.date.localeCompare(b.date));
  const buckets = ['Por vencer o al día', '1 a 30 días', '31 a 60 días', '61 a 90 días', 'Más de 90 días'];
  const groups = new Map<string, { name: string; events: DueEvent[]; sums: number[] }>();
  const jobs = new Map<string, number>();
  for (const event of pending) {
    const id = event.customerId ?? 'party:' + event.party;
    const name = event.party ?? data.customers.find((c) => c.id === id)?.name ?? event.name;
    const group = groups.get(id) ?? { name, events: [] as DueEvent[], sums: buckets.map(() => 0) };
    const days = (Date.parse(data.asOf) - Date.parse(event.date)) / 86400000;
    group.sums[days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4] += event.amountCents!;
    group.events.push(event);
    groups.set(id, group);
    if (event.projectId) jobs.set(event.projectId, (jobs.get(event.projectId) ?? 0) + event.amountCents!);
  }
  if (!pending.length && !people.length && !goals.length) return null;
  return (
    <section className="finance-section report-status">
      <div className="finance-heading">
        <h2>Estado al {dateText(data.asOf)}</h2>
        <span className="finance-context">Todo el espacio · {scope.currency} · sin filtros de actividad</span>
      </div>
      {goals.length > 0 && (
        <>
          <h3>Objetivos de ahorro</h3>
          <p className="finance-note">Importe reservado sobre la meta de cada objetivo.</p>
          {goals.map((p) => (
            <button
              className="finance-entry"
              type="button"
              key={p.id}
              onClick={() => onOpen({ kind: 'plan', id: p.id })}
            >
              <span className="finance-entry-title">
                <strong>{p.name}</strong>
                <span className="finance-recovery-track">
                  <span style={{ transform: 'scaleX(' + (1 - p.remainingCents / p.amountCents) + ')' }} />
                </span>
              </span>
              <span className="finance-money">
                {money(p.amountCents - p.remainingCents)} de {money(p.amountCents)}
              </span>
            </button>
          ))}
        </>
      )}
      {!!pending.length && (
        <>
          <h3>Por cobrar · antigüedad por cliente</h3>
          {[...groups].map(([id, g]) => (
            <details key={id} className="finance-history">
              <summary>
                <ChevronDown size={14} />
                {g.name} · {money(g.sums.reduce((a, b) => a + b, 0))}
                <span className="finance-context">
                  {g.sums
                    .map((n, i) => (n ? buckets[i] + ' · ' + money(n) : ''))
                    .filter(Boolean)
                    .join(' / ')}
                </span>
              </summary>
              {g.events.map((e) => (
                <button
                  type="button"
                  key={e.id}
                  className="finance-entry"
                  onClick={() => {
                    const target = eventTarget(e);
                    if (target.kind === 'customer' || target.kind === 'obligation') onOpen(target);
                  }}
                >
                  <span className="finance-entry-title">
                    <strong>{e.name}</strong>
                    <small>
                      {dateText(e.date)} · {e.detail}
                    </small>
                  </span>
                  <span className="finance-money">{money(e.amountCents!)}</span>
                </button>
              ))}
            </details>
          ))}
          {!!jobs.size && (
            <>
              <h3>Pendiente por proyecto</h3>
              {[...jobs].map(([id, total]) => (
                <p key={id} className="finance-note">
                  {projects.find((p) => p.id === id)?.name ?? 'Proyecto archivado'} · {money(total)}
                </p>
              ))}
            </>
          )}
        </>
      )}
      {!!people.length && (
        <>
          <h3>Adelantos y reparto</h3>
          <div className="finance-scroll">
            <table className="finance-table" aria-label="Adelantos y reparto">
              <thead>
                <tr>
                  <th>Participante</th>
                  {['Aportó', 'Recuperó', 'Asignado', 'Entregado', 'Pendiente'].map((label) => (
                    <th className="numeric" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.person}>
                    <th scope="row">{p.person}</th>
                    {[p.advanced, p.recovered, p.profit, p.delivered, p.pending].map((n, i) => (
                      <td className="numeric" key={i}>
                        {money(n)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
