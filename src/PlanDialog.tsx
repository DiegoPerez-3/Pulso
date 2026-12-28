import { useState } from 'react';
import { Plus, X, ChevronDown } from 'lucide-react';
import type { FinanceAction, FinanceData, FinanceScope, ApplyFinance, FinanceTarget } from './finance';
import { OpeningNote } from './FinanceAccounts';
import { accountOptions, categoryOptions, centsInputValue, formatCents, toCents } from './financeView';
import { suggestedAccount } from './financeLedger';
import { Select } from './Select';
import { Editor, dateText } from './ProfessionalForms';
import { labels, frequencies, type Plan, type PlanChange, type PlanKind, budgetUsage } from './planning';
import './finance-management.css';
import './finance-planning.css';

type Target = Extract<FinanceTarget, { kind: 'plan' }>;
type Props = {
  data: FinanceData;
  scope: FinanceScope;
  apply: ApplyFinance;
  onClose: () => void;
  month: string;
} & ({ create: PlanKind; target?: never } | { target: Target; create?: never });
type Op = PlanChange['op'] | 'history';
const names: Record<PlanChange['op'], string> = {
  budget: 'Guardar presupuesto',
  goal: 'Guardar objetivo',
  recurring: 'Guardar recurrencia',
  card: 'Crear tarjeta',
  loan: 'Registrar préstamo',
  shared: 'Registrar gasto compartido',
  reserve: 'Guardar aporte',
  confirm: 'Confirmar movimiento',
  purchase: 'Registrar compra',
  pay: 'Registrar pago',
  refund: 'Registrar devolución',
  pause: 'Pausar',
  undo: 'Anular último cambio',
};
const moneyValue = (s: string) => toCents(s) ?? 0;
const count = (n: string) => (Number.isInteger(Number(n)) ? Number(n) : 0);
const option = (value: string, label: string) => ({ value, label });
export function PlanDialog(props: Props) {
  const { target, data, scope, month, create, apply, onClose } = props;
  // Freeze the reviewed revision, schedule and amounts until the dialog closes.
  const [snapshot] = useState(data);
  const [id] = useState(() => crypto.randomUUID());
  const p = snapshot.plans.find((row) => row.id === target?.id);
  if (!p && !create) return null;
  const dues = snapshot.forecasts.filter((d) => d.planId === p?.id && d.kind !== 'subscription');
  const history = snapshot.planEntries.filter((r) => r.planId === p?.id).reverse();
  const refundable = history.filter((e) => e.refundableCents > 0);
  const kind = create ?? p!.kind;
  const actions: { value: Op; label: string }[] = [];
  if (create) actions.push({ value: create, label: labels[create] });
  else if (p) {
    if (kind === 'card') {
      if (dues.length) actions.push({ value: 'pay', label: 'Pagar tarjeta' });
      actions.push({ value: 'purchase', label: 'Nueva compra' });
      if (refundable.length) actions.push({ value: 'refund', label: 'Devolver compra' });
    }
    if (kind === 'budget') actions.push({ value: 'budget', label: 'Ajustar presupuesto' });
    if (kind === 'goal')
      actions.push(
        { value: 'reserve', label: 'Reservar o liberar' },
        { value: 'goal', label: 'Editar objetivo' }
      );
    if (kind === 'recurring') {
      if (p.date && !p.paused)
        actions.push({ value: 'confirm', label: p.incoming ? 'Confirmar ingreso' : 'Confirmar pago' });
      if (p.date) actions.push({ value: 'pause', label: p.paused ? 'Reanudar' : 'Pausar' });
      actions.push({ value: 'recurring', label: 'Editar recurrencia' });
    }
    if ((kind === 'loan' || kind === 'shared') && dues.length)
      actions.push({
        value: 'pay',
        label: kind === 'shared' ? 'Compensar' : p.incoming ? 'Cobrar devolución' : 'Devolver capital',
      });
    if (history.length && (!actions.length || target?.entryId))
      actions.unshift({ value: 'history', label: 'Ver historial' });
    actions.push({ value: 'undo', label: 'Anular último cambio' });
  }
  return (
    <PlanForm
      {...{ snapshot, scope, month, p, id, target, kind, actions, history, dues, refundable, apply, onClose }}
    />
  );
}
function PlanForm({
  snapshot: data,
  scope,
  month,
  p,
  id,
  target,
  kind,
  actions,
  history,
  dues,
  refundable,
  apply,
  onClose,
}: {
  snapshot: FinanceData;
  scope: FinanceScope;
  month: string;
  p?: Plan;
  id: string;
  target?: Target;
  kind: PlanKind;
  actions: { value: Op; label: string }[];
  history: FinanceData['planEntries'];
  dues: FinanceData['forecasts'];
  refundable: FinanceData['planEntries'];
  apply: ApplyFinance;
  onClose: () => void;
}) {
  const unit = scope.currency;
  const money = (n: number) => formatCents(n, unit);
  const focusEntry = history.find((e) => e.id === target?.entryId);
  const [op, change] = useState(actions[0].value);
  const [party, personDue] = useState(target?.party ?? dues[0]?.party ?? '');
  const [source, origin] = useState((focusEntry?.refundableCents ? focusEntry : refundable[0])?.id ?? '');
  const purchase = refundable.find((e) => e.id === source);
  const due = dues.find((d) => !party || d.party === party);
  const [name, title] = useState(p?.kind === 'card' ? '' : (p?.name ?? ''));
  const [incoming, direction] = useState(p?.incoming ?? false);
  const [accountId, account] = useState(() => suggestedAccount(data, scope));
  const categories = categoryOptions(data, scope.spaceId).filter(
    (c) => kind !== 'budget' || c.value !== 'none'
  );
  const [categoryId, category] = useState(p?.categoryId ?? categories[0]?.value ?? 'none');
  const [period, setPeriod] = useState(p?.month || month);
  const [threshold, warn] = useState(String(p?.threshold || 80));
  const [release, toggle] = useState(false);
  const [paidOn, paid] = useState(data.asOf);
  const [date, schedule] = useState(
    p?.date || (kind === 'goal' ? '' : month > data.asOf.slice(0, 7) ? month + '-01' : data.asOf)
  );
  const [endOn, until] = useState(p?.endOn ?? '');
  const [frequency, repeat] = useState(p?.frequency || 'monthly');
  const [closeDay, close] = useState('25');
  const [dueDay, day] = useState('5');
  const [installments, parts] = useState('1');
  const [interest, charge] = useState('');
  const [person, who] = useState('');
  const [payer, choose] = useState('0');
  const [shares, split] = useState([
    { name: 'Yo', sum: '' },
    { name: '', sum: '' },
  ]);
  const [values, setValues] = useState<Record<string, string>>({});
  const key = op + ':' + (op === 'pay' ? party : op === 'refund' ? source : '');
  const initial =
    op === 'pay'
      ? kind === 'card'
        ? dues.filter((d) => d.dueDate === due?.dueDate).reduce((n, d) => n + d.amountCents, 0)
        : due?.amountCents
      : op === 'refund'
        ? purchase?.refundableCents
        : op === 'purchase' || op === 'reserve'
          ? 0
          : p?.amountCents;
  const amount = values[key] ?? (initial ? centsInputValue(initial) : '');
  const amountCents = moneyValue(amount);
  const onDate = ['reserve', 'pay', 'confirm', 'purchase', 'refund', 'shared', 'loan'].includes(op);
  const accountNeeded =
    (op === 'pay' && !due?.external) ||
    op === 'loan' ||
    op === 'confirm' ||
    (op === 'shared' && payer === '0');
  const categoryNeeded = !p && ['budget', 'recurring', 'shared', 'loan'].includes(op);
  const showCategory = categoryNeeded || op === 'purchase';
  const cat = categoryId === 'none' ? null : categoryId;
  const participants = shares.map((s) => ({ name: s.name.trim(), amountCents: moneyValue(s.sum) }));
  const action = (): FinanceAction | string => {
    if (op === 'history') return 'Elegí una operación para continuar.';
    if (!['undo', 'pause'].includes(op) && !amountCents)
      return 'Ingresá un importe válido con hasta dos decimales.';
    if (accountNeeded && !accountId) return 'Elegí una cuenta activa en esta moneda.';
    if (op === 'budget' && !cat) return 'Creá una categoría en Cuentas para definir su presupuesto.';
    if (op === 'pay' && interest && !toCents(interest) && interest !== '0')
      return 'Revisá los intereses o cargos.';
    let change: PlanChange;
    switch (op) {
      case 'budget':
        change = { op, amountCents, month: period, threshold: count(threshold) };
        break;
      case 'goal':
        change = { op, name, amountCents, date: date || null };
        break;
      case 'reserve':
        change = { op, amountCents, release, paidOn };
        break;
      case 'recurring':
        change = {
          op,
          name,
          amountCents,
          incoming,
          date,
          frequency,
          endOn: frequency === 'once' ? null : endOn || null,
        };
        break;
      case 'pause':
        change = { op, paused: !p!.paused };
        break;
      case 'confirm':
        change = { op, date: p!.date, amountCents, paidOn };
        break;
      case 'card':
        change = { op, name, closeDay: count(closeDay), dueDay: count(dueDay), amountCents };
        break;
      case 'purchase':
        change = { op, name, amountCents, paidOn, installments: count(installments), categoryId: cat };
        break;
      case 'refund':
        change = { op, sourceId: source, amountCents, paidOn };
        break;
      case 'loan':
        change = { op, name, person, incoming, amountCents, paidOn, date, installments: count(installments) };
        break;
      case 'shared':
        change = {
          op,
          name,
          person: participants[Number(payer)].name,
          shares: participants,
          amountCents,
          paidOn,
          date,
        };
        break;
      case 'pay':
        change = {
          op,
          amountCents,
          paidOn,
          party: party || undefined,
          interestCents: kind === 'loan' ? moneyValue(interest) : undefined,
        };
        break;
      case 'undo':
        change = { op };
        break;
    }
    return {
      type: 'plan',
      id,
      spaceId: scope.spaceId,
      currency: unit,
      planId: p?.id,
      revision: p?.revision,
      categoryId: categoryNeeded ? cat : undefined,
      accountId: accountNeeded ? accountId : undefined,
      change,
    };
  };
  const heading = p ? p.name : labels[kind];
  const confirm =
    op === 'history'
      ? undefined
      : op === 'undo'
        ? 'Confirmar anulación'
        : op === 'pause' && p?.paused
          ? 'Reanudar'
          : op === 'reserve' && release
            ? 'Liberar reserva'
            : op === 'pay' && kind === 'shared'
              ? 'Registrar compensación'
              : op === 'pay' && p?.incoming
                ? 'Registrar cobro'
                : names[op];
  const amountLabel =
    op === 'card'
      ? 'Límite de crédito'
      : op === 'budget'
        ? 'Límite del mes'
        : op === 'goal'
          ? 'Importe objetivo'
          : op === 'confirm'
            ? 'Importe efectivo'
            : op === 'recurring'
              ? 'Importe previsto'
              : op === 'loan' || (op === 'pay' && kind === 'loan')
                ? 'Capital'
                : op === 'shared'
                  ? 'Total del gasto'
                  : 'Importe';
  const description = p && planDetail(p, data);
  const latest = history.find((e) => e.id === p?.lastEntryId);
  return (
    <Editor title={heading} {...{ confirm, action, apply, onClose }}>
      <p className="finance-note">
        {data.spaces.find((s) => s.id === scope.spaceId)?.name} · {unit}
        {description && ' · ' + description}
      </p>
      {target?.dueDate && target.dueDate !== (p?.kind === 'recurring' ? p.date : due?.dueDate) && (
        <p className="plan-review">
          Consultaste el vencimiento del {dateText(target.dueDate)}. Se cubre primero el pendiente del{' '}
          {dateText(p?.kind === 'recurring' ? p.date : (due?.dueDate ?? target.dueDate))}.
        </p>
      )}
      {focusEntry && (
        <div className="plan-review">
          {focusEntry.description} · {dateText(focusEntry.paidOn)} · {money(focusEntry.amountCents)}
        </div>
      )}
      {p && <Select label="Acción" value={op} options={actions} onValueChange={change} />}
      <div className="plan-fields" key={op}>
        {op === 'history' ? null : op === 'undo' ? (
          <p className="plan-review">
            Se anulará el último cambio de {heading} ({p?.lastOp}
            {latest ? ' · ' + dateText(latest.paidOn) + ' · ' + money(latest.amountCents) : ''}).{' '}
            {p?.changes === 1
              ? 'Se quitará el registro y se revertirá su efecto.'
              : 'Se recuperará el estado anterior, incluidos saldos y pendientes.'}
          </p>
        ) : op === 'pause' ? (
          <p className="plan-review">
            {p?.paused ? 'Se retoma desde' : 'Se suspenden las previsiones desde'} el {dateText(p!.date)}. Se
            conservan los movimientos confirmados.
          </p>
        ) : (
          <>
            {['goal', 'recurring', 'card', 'purchase', 'loan', 'shared'].includes(op) && (
              <label>
                Nombre
                <input required maxLength={100} value={name} onChange={(e) => title(e.target.value)} />
              </label>
            )}
            {(op === 'recurring' || op === 'loan') && (
              <Select
                label="Tipo de operación"
                value={incoming ? 'in' : 'out'}
                disabled={!!p}
                options={[
                  option('out', op === 'loan' ? 'Presté dinero' : 'Gasto previsto'),
                  option('in', op === 'loan' ? 'Recibí dinero' : 'Ingreso previsto'),
                ]}
                onValueChange={(v) => direction(v === 'in')}
              />
            )}
            {op === 'loan' && (
              <label>
                Persona o entidad
                <input required value={person} onChange={(e) => who(e.target.value)} />
              </label>
            )}
            {op === 'reserve' && (
              <Select
                label="Tipo de aporte"
                value={release ? 'release' : 'save'}
                options={[option('save', 'Reservar'), option('release', 'Liberar')]}
                onValueChange={(v) => toggle(v === 'release')}
              />
            )}
            {op === 'pay' && kind === 'shared' && (
              <Select
                label="Compensación"
                value={party}
                options={dues.map((d) => option(d.party!, d.detail + ' · ' + money(d.amountCents)))}
                onValueChange={personDue}
              />
            )}
            {op === 'refund' && (
              <Select
                label="Compra original"
                value={source}
                options={refundable.map((r) =>
                  option(r.id, r.description + ' · ' + dateText(r.paidOn) + ' · ' + money(r.refundableCents))
                )}
                onValueChange={origin}
              />
            )}
            {showCategory &&
              (categories.length ? (
                <Select label="Categoría" value={categoryId} options={categories} onValueChange={category} />
              ) : (
                <p className="finance-note">Agregá una categoría en Cuentas para empezar.</p>
              ))}
            <label>
              {amountLabel} · {unit}
              <input
                required
                inputMode="decimal"
                placeholder="0,00"
                value={amount}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              />
            </label>
            {op === 'budget' && (
              <div className="plan-pair">
                <label>
                  Mes
                  <input type="month" required value={period} onChange={(e) => setPeriod(e.target.value)} />
                </label>
                <label>
                  Avisar al (%)
                  <input
                    type="number"
                    min="1"
                    max="100"
                    required
                    value={threshold}
                    onChange={(e) => warn(e.target.value)}
                  />
                </label>
              </div>
            )}
            {op === 'card' && (
              <div className="plan-pair">
                <label>
                  Día de cierre
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={closeDay}
                    onChange={(e) => close(e.target.value)}
                  />
                </label>
                <label>
                  Día de vencimiento
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={dueDay}
                    onChange={(e) => day(e.target.value)}
                  />
                </label>
              </div>
            )}
            {op === 'recurring' && (
              <Select
                label="Frecuencia"
                value={frequency}
                options={Object.entries(frequencies).map(([v, l]) => option(v, l))}
                onValueChange={repeat}
              />
            )}
            {(op === 'purchase' || op === 'loan') && (
              <label>
                Cuotas mensuales
                <input
                  type="number"
                  min="1"
                  max="360"
                  required
                  value={installments}
                  onChange={(e) => parts(e.target.value)}
                />
              </label>
            )}
            {op === 'pay' && kind === 'loan' && (
              <label>
                Intereses o cargos · {unit}
                <input
                  inputMode="decimal"
                  value={interest}
                  placeholder="0,00"
                  onChange={(e) => charge(e.target.value)}
                />
              </label>
            )}
            {op === 'shared' && (
              <>
                {shares.map((s, i) => (
                  <div className="pro-person" key={i}>
                    <label>
                      Persona {i + 1}
                      <input
                        required
                        readOnly={!i}
                        value={s.name}
                        onChange={(e) =>
                          split(shares.map((x, j) => (i === j ? { ...x, name: e.target.value } : x)))
                        }
                      />
                    </label>
                    <label>
                      Parte {i + 1}
                      <input
                        inputMode="decimal"
                        required
                        value={s.sum}
                        onChange={(e) =>
                          split(shares.map((x, j) => (i === j ? { ...x, sum: e.target.value } : x)))
                        }
                      />
                    </label>
                    {i > 1 && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={'Quitar persona ' + (i + 1)}
                        onClick={() => {
                          choose('0');
                          split(shares.filter((_, j) => j !== i));
                        }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
                <div className="finance-heading-actions">
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => split([...shares, { name: '', sum: '' }])}
                  >
                    <Plus size={14} /> Otra persona
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() =>
                      split(
                        shares.map((s, i) => ({
                          ...s,
                          sum: centsInputValue(
                            Math.floor(amountCents / shares.length) + Number(i < amountCents % shares.length)
                          ),
                        }))
                      )
                    }
                  >
                    Dividir por igual
                  </button>
                </div>
                <p className="finance-note">
                  Por distribuir · {money(amountCents - participants.reduce((n, v) => n + v.amountCents, 0))}
                </p>
                <div className="plan-labeled">
                  <span>Quién pagó</span>
                  <Select
                    label="Quién pagó"
                    value={payer}
                    options={shares.map((s, i) => option(String(i), s.name || 'Persona ' + (i + 1)))}
                    onValueChange={choose}
                  />
                </div>
              </>
            )}

            {accountNeeded && (
              <div className="plan-labeled">
                <span>Cuenta</span>
                <Select
                  label="Cuenta"
                  value={accountId}
                  options={accountOptions(data, scope)}
                  onValueChange={account}
                />
              </div>
            )}
            <div className="plan-pair">
              {onDate && (
                <label>
                  Fecha efectiva
                  <input
                    type="date"
                    max={data.asOf}
                    required
                    value={paidOn}
                    onChange={(e) => paid(e.target.value)}
                  />
                </label>
              )}
              {['goal', 'recurring', 'loan', 'shared'].includes(op) && (
                <label>
                  {op === 'goal'
                    ? 'Fecha deseada (opcional)'
                    : op === 'recurring'
                      ? 'Próxima fecha'
                      : op === 'loan'
                        ? 'Primera cuota'
                        : 'Fecha de compensación'}
                  <input
                    type="date"
                    required={op !== 'goal'}
                    value={date}
                    onChange={(e) => schedule(e.target.value)}
                  />
                </label>
              )}
              {op === 'recurring' && frequency !== 'once' && (
                <label>
                  Finaliza (opcional)
                  <input type="date" min={date} value={endOn} onChange={(e) => until(e.target.value)} />
                </label>
              )}
            </div>
            {accountNeeded && (
              <OpeningNote account={data.accounts.find((a) => a.id === accountId)} day={paidOn} />
            )}
            {op === 'reserve' && (
              <p className="finance-note">
                La reserva organiza el dinero que ya tenés. Para moverlo entre cuentas usá Transferir.
              </p>
            )}
            {op === 'purchase' && p && amountCents > p.amountCents - p.remainingCents && (
              <p className="plan-late">
                La compra supera el límite de crédito en{' '}
                {money(amountCents - p.amountCents + p.remainingCents)}.
              </p>
            )}
            {op === 'purchase' && (
              <p className="finance-note">
                El gasto completo se registra en la fecha de compra. El saldo de la cuenta cambia al pagar la
                tarjeta.
              </p>
            )}
            {op === 'refund' && (
              <p className="finance-note">
                La devolución reduce primero las últimas cuotas de la compra. El excedente queda a favor en la
                tarjeta.
              </p>
            )}
            {op === 'confirm' && (
              <p className="finance-note">
                Se confirma el período del {dateText(p!.date)} por el importe efectivo. El precio de los
                ciclos siguientes se conserva.
              </p>
            )}
            {op === 'pay' && kind !== 'shared' && (
              <p className="finance-note">
                Se cubren primero las cuotas más antiguas.{' '}
                {kind === 'card'
                  ? 'El pago reduce la deuda sin repetir el gasto.'
                  : 'Solo los intereses o cargos cuentan en el resultado.'}
              </p>
            )}
            {op === 'pay' && due?.external && (
              <p className="finance-note">Compensación entre terceros, sin efecto en tus cuentas.</p>
            )}
          </>
        )}
      </div>
      {p?.shares.length ? (
        <div>
          {p.shares.map((s) => (
            <div key={s.name} className="pro-balance">
              <span>
                {s.name}
                {s.name === p.person ? (s.name === 'Yo' ? ' · Pagaste el total' : ' · Pagó el total') : ''}
              </span>
              <strong>{money(s.amountCents)}</strong>
            </div>
          ))}
        </div>
      ) : null}
      {dues.length > 0 && kind !== 'recurring' && (
        <details open className="finance-disclosure plan-schedule">
          <summary>
            {p?.incoming ? 'Próximos cobros' : 'Próximos pagos'} · {dues.length}
            <ChevronDown size={14} />
          </summary>
          <div className="pro-choices">
            {dues.map((d, i) => (
              <div key={i} className="pro-balance">
                <span>
                  {d.detail}
                  <small>
                    {d.closeOn && 'Cierre ' + dateText(d.closeOn) + ' · '}Vence {dateText(d.dueDate)}
                  </small>
                </span>
                <strong>{money(d.amountCents)}</strong>
              </div>
            ))}
          </div>
        </details>
      )}
      {!!history.length && (
        <details className="finance-disclosure plan-schedule" open={op === 'history' || !!focusEntry}>
          <summary>
            Historial · {history.length}
            <ChevronDown size={14} />
          </summary>
          <div className="pro-choices">
            {history.map((e) => (
              <div key={e.id} className="pro-balance">
                <span>
                  {e.description}
                  <small>
                    {dateText(e.paidOn)}{' '}
                    {e.dueDate && ' · Previsto ' + money(e.priceCents!) + ' para el ' + dateText(e.dueDate)}
                    {e.accountId && ' · ' + data.accounts.find((a) => a.id === e.accountId)?.name}
                    {kind === 'loan' &&
                      e.op === 'pay' &&
                      ' · Intereses ' + money(e.expenseCents || e.incomeCents)}
                  </small>
                </span>
                <strong>{money(e.amountCents)}</strong>
              </div>
            ))}
          </div>
        </details>
      )}
    </Editor>
  );
}
export function planDetail(p: Plan, data: FinanceData) {
  const money = (n: number) => formatCents(n, p.currency);
  switch (p.kind) {
    case 'card':
      return (
        'Cierre el ' +
        p.closeDay +
        ' · Vence el ' +
        p.day +
        ' · ' +
        (p.remainingCents < 0 ? 'A favor ' + money(-p.remainingCents) : 'Deuda ' + money(p.remainingCents)) +
        ' · Límite ' +
        money(p.amountCents) +
        (p.remainingCents > p.amountCents
          ? ' · Límite excedido'
          : ' · Crédito disponible ' + money(p.amountCents - Math.max(0, p.remainingCents)))
      );
    case 'budget':
      return p.month + ' · ' + budgetUsage(data, p).label;
    case 'goal':
      return (
        money(p.amountCents - p.remainingCents) +
        ' reservados de ' +
        money(p.amountCents) +
        (p.date ? ' · ' + dateText(p.date) : '')
      );
    case 'recurring':
      return (
        (p.incoming ? 'Ingreso' : 'Gasto') +
        ' · ' +
        frequencies[p.frequency] +
        ' · ' +
        (!p.date ? 'Finalizada' : p.paused ? 'En pausa' : dateText(p.date)) +
        (p.endOn ? ' · Hasta ' + dateText(p.endOn) : '') +
        ' · ' +
        money(p.amountCents)
      );
    case 'loan':
    case 'shared':
      return (
        (p.kind === 'shared' ? (p.person === 'Yo' ? 'Pagaste el total' : 'Pagó ' + p.person) : p.person) +
        ' · ' +
        (p.incoming ? 'Por cobrar ' : 'Por pagar ') +
        money(p.remainingCents)
      );
  }
}
