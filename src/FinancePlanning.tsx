import { useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronDown, CreditCard, Plus } from 'lucide-react';
import { Amount, monthName } from './FinanceOverview';
import { dateText } from './ProfessionalForms';
import { PageMotion } from './PageMotion';
import { PlanDialog, planDetail } from './PlanDialog';
import type { FinanceData, FinanceScope, FinanceTarget, ApplyFinance } from './finance';
import type { Filters } from './financeLedger';
import { dayLabel } from './financeLedger';
import { formatCents } from './financeView';
import {
  budgetUsage,
  forecastKey,
  foreignPrice,
  frequencies,
  inScope,
  projection,
  type PlanKind,
  type Forecast,
  type Plan,
} from './planning';
import './finance-planning.css';

type Base = {
  marked?: string;
  data: FinanceData;
  scope: FinanceScope;
  apply: ApplyFinance;
  month: string;
  onOpen: (target: FinanceTarget) => void;
};
function Group({
  title,
  action,
  create,
  children,
}: {
  title: string;
  action: string;
  create: () => void;
  children: ReactNode;
}) {
  return (
    <section className="finance-section" aria-label={title}>
      <div className="finance-heading">
        <h2>{title}</h2>
        <button type="button" className="text-link" onClick={create}>
          <Plus size={14} />
          {action}
        </button>
      </div>
      {children}
    </section>
  );
}
function Meter({ ratio }: { ratio: number }) {
  return (
    <span className="finance-recovery-track">
      <span style={{ transform: 'scaleX(' + Math.max(0, Math.min(1, ratio)) + ')' }} />
    </span>
  );
}
export function CreditCards({ data, scope, apply, month, onOpen, marked }: Base) {
  const cards = data.plans.filter(inScope(scope)).filter((p) => p.kind === 'card');
  const [creating, create] = useState(false);
  return (
    <Group title="Tarjetas de crédito" action="Nueva tarjeta" create={() => create(true)}>
      {!cards.length && (
        <p className="finance-note">Registrá compras en cuotas y seguí el cierre de cada tarjeta.</p>
      )}
      {cards.map((p) => (
        <button
          type="button"
          className="pro-balance"
          data-saved={
            marked === 'plan:' + p.id || (!!p.lastEntryId && marked === 'plan:' + p.lastEntryId) || undefined
          }
          onClick={() => onOpen({ kind: 'plan', id: p.id })}
          key={p.id}
        >
          <span>
            <strong className="plan-card-name">
              <CreditCard size={15} />
              {p.name}
            </strong>
            <small>
              Cierre el {p.closeDay} · Vence el {p.day}
            </small>
          </span>
          <span className="plan-right">
            {formatCents(Math.abs(p.remainingCents), scope.currency)}
            <small>
              {p.remainingCents < 0 ? 'A favor' : 'Deuda'} · Límite{' '}
              {formatCents(p.amountCents, scope.currency)}
            </small>
          </span>
        </button>
      ))}
      {creating && (
        <PlanDialog {...{ data, scope, apply, month }} create="card" onClose={() => create(false)} />
      )}
    </Group>
  );
}
export function FinancePlanning(props: Base & { go: (filters: Filters) => void; subscribe: () => void }) {
  const { scope, month, data, apply, onOpen, go, subscribe } = props;
  const [creating, create] = useState<PlanKind>();
  const {
    valid,
    overflow,
    base,
    balance,
    delta,
    incoming,
    outgoing,
    rows,
    missing,
    plans,
    reserved,
    included,
  } = projection(data, scope, month);
  const currency = scope.currency;
  const money = (n: number) => formatCents(n, currency);
  const current = data.asOf.slice(0, 7);
  const [showCalculation, expand] = useState(false);
  const group = (kind: PlanKind) => plans.filter((p) => p.kind === kind);
  const subs = scope.spaceId === 'personal' && currency === 'ARS' ? data.subscriptions : [];
  const saved = (p: Plan) =>
    props.marked === 'plan:' + p.id ||
    (!!p.lastEntryId && props.marked === 'plan:' + p.lastEntryId) ||
    undefined;
  const open = (p: Plan) => onOpen({ kind: 'plan', id: p.id });
  const forecast = (r: Forecast) =>
    onOpen(
      r.kind === 'subscription' || r.kind === 'obligation'
        ? { kind: r.kind, id: r.planId }
        : { kind: 'plan', id: r.planId, dueDate: r.dueDate, party: r.party ?? undefined }
    );
  const amount = balance ?? delta;
  function row(r: Forecast) {
    const foreign = foreignPrice(r);
    const late = r.dueDate < data.asOf;
    const Icon = r.incoming ? ArrowDownLeft : ArrowUpRight;
    return (
      <button
        type="button"
        key={forecastKey(r)}
        className="finance-entry plan-line"
        onClick={() => forecast(r)}
      >
        <Icon size={16} className={r.incoming ? 'finance-in' : ''} />
        <span className="finance-entry-title">
          <strong>{r.name}</strong>
          <small>
            {late && <span className="plan-late">Vencido · </span>}
            {r.kind === 'subscription' ? 'Suscripción' : r.detail}
            {foreign ? ' · Débito en ARS por confirmar' : ''}
          </small>
        </span>
        <time dateTime={r.dueDate}>{dayLabel(r.dueDate)}</time>
        <span className={'finance-money' + (r.incoming ? ' finance-in' : '')}>
          {r.incoming ? '+ ' : '− '}
          {formatCents(r.amountCents, r.currency)}
        </span>
      </button>
    );
  }
  const totals = (label: string, cents: number | null) => (
    <div>
      <dt>{label}</dt>
      <dd>{cents === null ? 'Pendiente' : money(cents)}</dd>
    </div>
  );
  const notice = overflow
    ? 'La proyección supera el rango admitido. Elegí un período más corto.'
    : month < current
      ? 'El período ya terminó. Consultá los movimientos confirmados de ese mes.'
      : 'La proyección cubre hasta ' + dateText(data.forecastThrough) + '.';
  const subscriptions = () =>
    subs.map((s) => (
      <button
        key={s.id}
        className="pro-balance"
        type="button"
        onClick={() => onOpen({ kind: 'subscription', id: s.id })}
      >
        <span>
          {s.name}
          <small>Suscripción · {s.active ? dateText(s.dueDate) : 'Detenida'}</small>
        </span>
        <strong>{formatCents(s.priceCents, s.currency)}</strong>
      </button>
    ));
  return (
    <>
      <div className="finance-summary plan-top">
        <section className="finance-recovery finance-primary">
          <div className="finance-heading">
            <h2>{!valid ? 'Proyección' : base === null ? 'Variación prevista' : 'Saldo estimado'}</h2>
            <span className="finance-context">
              {currency} · {monthName(month)}
            </span>
          </div>
          {valid ? (
            <>
              <button
                type="button"
                className="finance-amount"
                data-cents={amount}
                aria-live="polite"
                aria-controls="plan-calculation"
                aria-expanded={showCalculation}
                onClick={() => expand(!showCalculation)}
              >
                <Amount cents={amount} currency={currency} signed={base === null} />
              </button>
              <p>
                {base === null ? 'Falta el saldo inicial. ' : ''}Al cierre del mes, incluidos los vencimientos
                pendientes de meses anteriores.
              </p>
              {!!missing.length && (
                <p className="plan-warn">
                  {missing.length === 1
                    ? 'Un débito en USD queda pendiente hasta confirmar su importe en pesos.'
                    : missing.length + ' débitos en USD pendientes de conversión quedan fuera del cálculo.'}
                </p>
              )}
            </>
          ) : (
            <p>{notice}</p>
          )}
        </section>
        <section className="finance-section">
          <div className="finance-heading">
            <h2>{valid ? 'Cómo se calcula' : 'Saldo actual'}</h2>
            <span className="finance-context">Al {dateText(data.asOf)}</span>
          </div>
          <dl className="finance-totals">
            {totals('Disponible hoy', base)}
            {valid && totals('Ingresos previstos', incoming)}
            {valid && totals('Pagos previstos', outgoing)}
          </dl>
          {valid && (
            <details
              className="finance-disclosure plan-schedule"
              id="plan-calculation"
              open={showCalculation}
              onToggle={(e) => expand(e.currentTarget.open)}
            >
              <summary>
                Ver cálculo · {included.length} {included.length === 1 ? 'movimiento' : 'movimientos'}
                <ChevronDown size={14} />
              </summary>
              <div className="pro-choices">
                {included.length ? (
                  included.map(row)
                ) : (
                  <p className="finance-note">Sin importes previstos en {currency}.</p>
                )}
              </div>
            </details>
          )}
        </section>
      </div>
      <div className="finance-ledger plan-layout">
        <div className="pro-column">
          <Group title="Agenda del mes" action="Nueva previsión" create={() => create('recurring')}>
            <PageMotion stage="calendar" monthKey={month}>
              {rows.length ? (
                rows.map(row)
              ) : (
                <p className="finance-note">
                  Sin pendientes en {monthName(month).toLowerCase()}. Agregá un sueldo, alquiler o servicio
                  para anticipar el próximo movimiento.
                </p>
              )}
            </PageMotion>
          </Group>
          <Group title="Recurrencias" action="Nueva recurrencia" create={() => create('recurring')}>
            {!group('recurring').length && !subs.length && (
              <p className="finance-note">Ingresos y pagos previstos, con su próxima fecha y frecuencia.</p>
            )}
            {group('recurring').map((p) => (
              <button
                type="button"
                key={p.id}
                className="pro-balance"
                onClick={() => open(p)}
                data-saved={saved(p)}
              >
                <span>
                  <strong>{p.name}</strong>
                  <small>
                    {frequencies[p.frequency]} ·{' '}
                    {!p.date ? 'Finalizada' : p.paused ? 'En pausa' : dateText(p.date)}
                  </small>
                </span>
                <strong className={p.incoming ? 'finance-in' : ''}>
                  {p.incoming ? '+ ' : '− '}
                  {money(p.amountCents)}
                </strong>
              </button>
            ))}
            {subscriptions()}
            {scope.spaceId === 'personal' && currency === 'ARS' && (
              <button className="text-link plan-more" type="button" onClick={subscribe}>
                <Plus size={14} />
                Nueva suscripción
              </button>
            )}
          </Group>
          <Group title="Préstamos y deudas" action="Nuevo préstamo" create={() => create('loan')}>
            {!group('loan').length && (
              <p className="finance-note">Seguí el capital que prestaste o recibiste y sus devoluciones.</p>
            )}
            {group('loan').map((p) => (
              <button
                type="button"
                className="pro-balance"
                key={p.id}
                onClick={() => open(p)}
                data-saved={saved(p)}
              >
                <span>
                  {p.name}
                  <small>{planDetail(p, data)}</small>
                </span>
                <strong>{p.remainingCents ? 'Ver cuotas' : 'Saldado'}</strong>
              </button>
            ))}
          </Group>
        </div>
        <div className="finance-side">
          <Group title="Presupuestos" action="Nuevo presupuesto" create={() => create('budget')}>
            {!group('budget').length && (
              <p className="finance-note">
                Elegí un límite de gasto por categoría para {monthName(month).toLowerCase()}.
              </p>
            )}
            {group('budget').map((p) => {
              const { spent, label, alert } = budgetUsage(data, p);
              return (
                <div key={p.id} className="plan-meter" data-saved={saved(p)}>
                  <button type="button" onClick={() => open(p)} aria-label={'Ajustar ' + p.name}>
                    <span className="plan-split">
                      <strong>{p.name}</strong>
                      <span>
                        {money(spent)} de {money(p.amountCents)}
                      </span>
                    </span>
                    <Meter ratio={spent / p.amountCents} />
                  </button>
                  <div className="plan-split">
                    <small className={spent > p.amountCents ? 'plan-late' : alert ? 'plan-warn' : ''}>
                      {alert && spent < p.amountCents ? 'Aviso del ' + p.threshold + ' % · ' : ''}
                      {label}
                    </small>
                    <button
                      className="text-link"
                      type="button"
                      onClick={() => go({ type: 'expense', categoryId: p.categoryId! })}
                    >
                      Ver gastos
                    </button>
                  </div>
                </div>
              );
            })}
          </Group>
          <Group title="Objetivos de ahorro" action="Nuevo objetivo" create={() => create('goal')}>
            {!group('goal').length && (
              <p className="finance-note">Reservá para una meta sin mover dinero entre cuentas.</p>
            )}
            {group('goal').map((p) => (
              <div key={p.id} className="plan-meter" data-saved={saved(p)}>
                <button type="button" onClick={() => open(p)}>
                  <span className="plan-split">
                    <strong>{p.name}</strong>
                    <span>
                      {money(p.amountCents - p.remainingCents)} de {money(p.amountCents)}
                    </span>
                  </span>
                  <Meter ratio={1 - p.remainingCents / p.amountCents} />
                  <span className="plan-split">
                    <small>
                      {p.remainingCents ? 'Faltan ' + money(p.remainingCents) : 'Objetivo alcanzado'}
                    </small>
                    <small>{p.date ? dateText(p.date) : 'Revisar aportes'}</small>
                  </span>
                </button>
              </div>
            ))}
            {reserved > 0 && (
              <p className="finance-note">
                {money(reserved)} reservados para tus objetivos.
                {base !== null &&
                  (base >= reserved
                    ? ' Quedan ' + money(base - reserved) + ' sin reservar.'
                    : ' La reserva supera el saldo disponible.')}
              </p>
            )}
          </Group>
          <CreditCards {...props} />
          <Group title="Gastos compartidos" action="Compartir gasto" create={() => create('shared')}>
            {!group('shared').length && (
              <p className="finance-note">
                Distribuí un gasto y registrá las compensaciones de cada persona.
              </p>
            )}
            {group('shared').map((p) => (
              <button
                key={p.id}
                type="button"
                className="pro-balance"
                onClick={() => open(p)}
                data-saved={saved(p)}
              >
                <span>
                  {p.name}
                  <small>{planDetail(p, data)}</small>
                </span>
                <strong>{money(p.amountCents)}</strong>
              </button>
            ))}
          </Group>
        </div>
      </div>
      {creating && (
        <PlanDialog {...{ data, scope, month, apply }} create={creating} onClose={() => create(undefined)} />
      )}
    </>
  );
}
