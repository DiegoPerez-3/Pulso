import { useState, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { Dialog, DialogDismiss } from './Dialog';
import { Select } from './Select';
import { SaveProblem } from './SaveDialog';
import { inheritedParticipants } from './professional';
import { OpeningNote } from './FinanceAccounts';
import type {
  ApplyFinance,
  FinanceData,
  FinanceScope,
  FinanceAction,
  Obligation,
  Installment,
  Rule,
  Payout,
} from './finance';
import { accountOptions, formatCents, scopedFinance, toCents, centsInputValue } from './financeView';
import { suggestedAccount, offsetDay } from './financeLedger';
import type { Project } from './model';

type Base = { data: FinanceData; apply: ApplyFinance; onClose: () => void };
type Form = Pick<Base, 'apply' | 'onClose'> & {
  title: string;
  children: ReactNode;
  confirm?: string;
  action: () => FinanceAction | string;
};

export const dateText = (s: string) => s.split('-').reverse().join('/');
const value = (s: string) => toCents(s) ?? 0;

export function Editor({ title, children, confirm, action, apply, onClose }: Form) {
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog title={title} locked={busy} onClose={onClose}>
      <form
        className="create-form professional-form"
        aria-busy={busy}
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || !confirm) return;
          const next = action();
          if (typeof next === 'string') return setError(next);
          setBusy(true);
          setError('');
          const timer = setTimeout(() => setSlow(true), 180);
          try {
            await apply(next);
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
            setBusy(false);
          } finally {
            clearTimeout(timer);
            setSlow(false);
          }
        }}
      >
        <fieldset disabled={busy}>{children}</fieldset>
        {error && <SaveProblem detail={error} />}
        <footer className="dialog-actions">
          <DialogDismiss disabled={busy} />
          {confirm && (
            <button className="button primary" disabled={busy} type="submit">
              {slow ? 'Guardando…' : confirm}
            </button>
          )}
        </footer>
      </form>
    </Dialog>
  );
}

export function SettlementDialog({
  data,
  apply,
  onClose,
  obligation,
  bill,
  account,
  day,
  projects = [],
}: Base & {
  obligation?: Obligation;
  bill?: Installment;
  account?: string;
  day?: string;
  projects?: Project[];
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [origin] = useState(() => obligation ?? bill!);
  const [pending] = useState(() =>
    bill
      ? data.installments.filter(
          (b) => b.serviceId === bill.serviceId && b.remainingCents > 0 && b.id !== bill.id
        )
      : []
  );
  const scope: FinanceScope =
    'spaceId' in origin
      ? { spaceId: origin.spaceId, currency: origin.currency }
      : { spaceId: 'company', currency: 'ARS' };
  const money = (v: number) => formatCents(v, scope.currency);
  const payable = obligation?.payable;
  const [paidOn, date] = useState(day ?? data.asOf);
  const [accountId, choose] = useState(account ?? suggestedAccount(data, scope));
  const [amount, setAmount] = useState(centsInputValue(origin.remainingCents));
  const [choice, link] = useState('');
  const [cancel, setCancel] = useState(false);
  const [extra, change] = useState<Record<string, string>>({});
  const selected = pending.filter((b) => b.id in extra);
  const parts = [origin, ...selected].map((b) => ({
    ...('serviceId' in b ? { installmentId: b.id } : { obligationId: b.id }),
    amountCents: value(b.id === origin.id ? amount : extra[b.id]),
    expectedRemainingCents: b.remainingCents,
  }));
  const total = parts.reduce((n, p) => n + p.amountCents, 0);
  const candidates = payable
    ? []
    : data.incomes.filter(
        (i) =>
          i.spaceId === scope.spaceId &&
          i.currency === scope.currency &&
          !i.isInitial &&
          i.accountId &&
          i.appliedCents === null &&
          i.amountCents === total &&
          i.serviceId === (bill?.serviceId ?? null) &&
          (!i.projectId || bill || i.projectId === obligation?.projectId)
      );
  const match = candidates.find((i) => 'id:' + i.id === choice);
  const closed = origin.remainingCents === 0;
  const submit = cancel
    ? 'Confirmar anulación'
    : closed
      ? undefined
      : match
        ? 'Vincular ingreso'
        : payable
          ? 'Registrar pago'
          : 'Confirmar cobro';
  const project = projects.find(
    (p) => p.id === (obligation?.projectId ?? data.services.find((s) => s.id === bill?.serviceId)?.projectId)
  );
  const action = (): FinanceAction | string => {
    if (cancel && obligation) return { type: 'cancelObligation', obligationId: origin.id };
    if (
      parts.some((p) => !p.amountCents || p.amountCents > p.expectedRemainingCents) ||
      !Number.isSafeInteger(total)
    )
      return 'Revisá los importes y los saldos pendientes.';
    if (!match && (candidates.length || choice.startsWith('id:')) && choice !== 'new')
      return 'Vinculá un ingreso o confirmá que se trata de otro cobro.';
    return {
      type: 'settle',
      ...scope,
      id,
      accountId: match?.accountId ?? accountId,
      paidOn: match?.paidOn ?? paidOn,
      parts,
      amountCents: total,
      incomeId: match?.id,
      confirmNew: choice === 'new',
    };
  };
  return (
    <Editor {...{ apply, onClose, action }} title={obligation?.party ?? 'Aplicar cobro'} confirm={submit}>
      <p className="dialog-description">
        {[
          data.spaces.find((s) => s.id === scope.spaceId)?.name,
          scope.currency,
          data.customers.find((c) => c.id === bill?.customerId)?.name,
          project?.name,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <div className="pro-balance">
        <span>
          {obligation?.description ?? 'Cuota de ' + bill?.period}
          <small>
            Vence el {dateText(origin.dueDate)} · Total {money(origin.amountCents)}
          </small>
        </span>
        <strong>{closed ? 'Saldado' : money(origin.remainingCents)}</strong>
      </div>
      {origin.applications.map((a) => {
        const row = a.incomeId
          ? data.incomes.find((i) => i.id === a.incomeId)
          : data.expenses.find((e) => e.id === a.expenseId);
        return (
          row && (
            <div className="pro-balance" key={row.id}>
              <small>
                {payable ? 'Pagado' : 'Cobrado'} el {dateText(row.paidOn)} ·{' '}
                {data.accounts.find((c) => c.id === row.accountId)?.name}
              </small>
              <span>{money(a.amountCents)}</span>
            </div>
          )
        );
      })}
      {cancel ? (
        <>
          <p className="dialog-description">Se quitará el vencimiento de todas las vistas.</p>
          <button className="text-link" type="button" onClick={() => setCancel(false)}>
            Volver
          </button>
        </>
      ) : (
        !closed && (
          <>
            <label>
              Importe a {payable ? 'pagar' : 'cobrar'}
              <input
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  link('');
                }}
              />
            </label>
            {!!pending.length && (
              <details className="finance-disclosure">
                <summary>Incluir otras cuotas ({selected.length})</summary>
                <div className="pro-choices">
                  {pending.map((b) => (
                    <div key={b.id} className="pro-balance">
                      <label className="account-check">
                        <input
                          type="checkbox"
                          checked={b.id in extra}
                          onChange={(e) => {
                            const next = { ...extra };
                            if (e.target.checked) next[b.id] = centsInputValue(b.remainingCents);
                            else delete next[b.id];
                            change(next);
                            link('');
                          }}
                        />
                        {b.period} · {money(b.remainingCents)}
                      </label>
                      {b.id in extra && (
                        <input
                          aria-label={'Abono de ' + b.period}
                          inputMode="decimal"
                          value={extra[b.id]}
                          onChange={(e) => {
                            change({ ...extra, [b.id]: e.target.value });
                            link('');
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}
            {(!!candidates.length || choice.startsWith('id:')) && (
              <Select
                label="Aplicar ingreso"
                value={choice || 'choose'}
                options={[
                  { value: 'choose', label: 'Revisar ingresos existentes' },
                  ...candidates.map((i) => ({
                    value: 'id:' + i.id,
                    label:
                      i.description +
                      ' · ' +
                      dateText(i.paidOn) +
                      ' · ' +
                      data.accounts.find((a) => a.id === i.accountId)?.name,
                  })),
                  { value: 'new', label: 'Registrar otro cobro' },
                ]}
                onValueChange={link}
              />
            )}
            {match ? (
              <p className="dialog-description">
                Se aplica el ingreso existente del {dateText(match.paidOn)}. El saldo de la cuenta se
                mantiene.
              </p>
            ) : (
              <>
                <div className="form-columns">
                  <label>
                    Cuenta
                    <Select
                      label="Cuenta"
                      value={accountId}
                      options={accountOptions(data, scope)}
                      onValueChange={choose}
                    />
                  </label>
                  <label>
                    Fecha efectiva
                    <input
                      type="date"
                      required
                      max={data.asOf}
                      value={paidOn}
                      onChange={(e) => date(e.target.value)}
                    />
                  </label>
                </div>
                <OpeningNote account={data.accounts.find((a) => a.id === accountId)} day={paidOn} />
              </>
            )}
            <div className="pro-balance" aria-live="polite">
              <span>Total a {payable ? 'pagar' : 'aplicar'}</span>
              <strong>{money(total)}</strong>
            </div>
            {obligation && !origin.applications.length && !obligation.reimbursementId && (
              <button className="text-link" type="button" onClick={() => setCancel(true)}>
                Anular obligación
              </button>
            )}
          </>
        )
      )}
    </Editor>
  );
}

export type Task =
  | { type: 'obligation'; payable: boolean }
  | { type: 'budget' }
  | { type: 'rule' }
  | { type: 'payout'; person: string; amount: number }
  | { type: 'undo'; row: Payout };
export const recoveryOptions = [
  { value: 'oldest', label: 'Primero los más antiguos' },
  { value: 'newest', label: 'Primero los más recientes' },
  { value: 'none', label: 'Sin recuperación automática' },
] as const;
export function ProfessionalDialog({
  data,
  apply,
  onClose,
  scope,
  task,
  projects,
  projectId,
}: Base & { scope: FinanceScope; task: Task; projects: Project[]; projectId?: string }) {
  const [id] = useState(() => crypto.randomUUID());
  const [project, pick] = useState(projectId || 'none');
  const [party, setParty] = useState('');
  const [description, describe] = useState('');
  const [dueDate, setDate] = useState(data.asOf);
  const [accountId, choose] = useState(() => suggestedAccount(data, scope));
  const scoped = scopedFinance(data, scope);
  const [previous] = useState(
    () => scoped.budgets.find((b) => b.projectId === projectId)?.amountCents ?? null
  );
  const [amount, setAmount] = useState(() =>
    task.type === 'payout'
      ? centsInputValue(task.amount)
      : task.type === 'budget' && previous
        ? centsInputValue(previous)
        : ''
  );
  const last = scoped.rules.at(-1);
  const [effectiveOn, start] = useState(
    () =>
      [
        data.asOf,
        ...[last?.effectiveOn, scoped.incomes.at(-1)?.paidOn].flatMap((d) => (d ? [offsetDay(d, 1)] : [])),
      ]
        .sort()
        .at(-1)!
  );
  const [recovery, setRecovery] = useState<Rule['recovery']>(last?.recovery ?? 'oldest');
  const [people, edit] = useState(() =>
    (last?.participants ?? inheritedParticipants(data, scope)).map((p) => ({
      name: p.name,
      percent: centsInputValue(p.points),
    }))
  );
  const participants = people.map((p) => ({ name: p.name.trim(), points: value(p.percent) }));
  const amountCents = value(amount);
  const title =
    task.type === 'rule'
      ? 'Nueva regla de reparto'
      : task.type === 'budget'
        ? 'Presupuesto acordado'
        : task.type === 'payout'
          ? 'Registrar entrega'
          : task.type === 'undo'
            ? 'Anular entrega'
            : task.payable
              ? 'Nueva cuenta por pagar'
              : 'Nueva cuenta por cobrar';
  const action = (): FinanceAction | string => {
    if (task.type === 'undo') return { type: 'deletePayout', payoutId: task.row.id };
    if (task.type === 'rule') return { type: 'createRule', ...scope, recovery, effectiveOn, participants };
    if (!amountCents && !(task.type === 'budget' && !amount && previous))
      return 'Ingresá un importe positivo con hasta dos decimales.';
    if (task.type === 'budget')
      return {
        type: 'setBudget',
        ...scope,
        projectId: project,
        amountCents: amountCents || null,
        expectedAmountCents: previous,
      };
    if (task.type === 'payout')
      return {
        type: 'createPayout',
        ...scope,
        id,
        person: task.person,
        accountId,
        paidOn: dueDate,
        amountCents,
      };
    return {
      type: 'createObligation',
      ...scope,
      id,
      party: party.trim(),
      projectId: project === 'none' ? null : project,
      description: description.trim(),
      payable: task.payable,
      dueDate,
      amountCents,
    };
  };
  const parties =
    task.type === 'obligation'
      ? [
          ...new Set([
            ...scoped.obligations.filter((o) => o.payable === task.payable).map((o) => o.party),
            ...(task.payable
              ? scoped.expenses.flatMap((e) => (e.provider ? [e.provider] : []))
              : scope.spaceId === 'company'
                ? data.customers.map((c) => c.name)
                : []),
          ]),
        ]
      : [];
  return (
    <Editor
      {...{ title, action, apply, onClose }}
      confirm={
        task.type === 'undo'
          ? 'Confirmar anulación'
          : task.type === 'payout'
            ? 'Confirmar entrega'
            : task.type === 'budget' && previous && !amount
              ? 'Quitar presupuesto'
              : 'Guardar'
      }
    >
      <p className="dialog-description">
        {data.spaces.find((s) => s.id === scope.spaceId)?.name} · {scope.currency}
        {task.type === 'budget' && ' · ' + projects.find((p) => p.id === project)?.name}
      </p>
      {task.type === 'rule' ? (
        <>
          <label>
            Vigente desde
            <input type="date" value={effectiveOn} onChange={(e) => start(e.target.value)} required />
          </label>
          <label>
            Recuperación de adelantos
            <Select
              label="Recuperación de adelantos"
              options={[...recoveryOptions]}
              value={recovery}
              onValueChange={setRecovery}
            />
          </label>
          {people.map((p, i) => (
            <div className="pro-person" key={i}>
              <label>
                Participante {i + 1}
                <input
                  required
                  maxLength={100}
                  value={p.name}
                  onChange={(e) => edit(people.map((a, j) => (i === j ? { ...a, name: e.target.value } : a)))}
                />
              </label>
              <label>
                Porcentaje {i + 1}
                <input
                  required
                  inputMode="decimal"
                  value={p.percent}
                  onChange={(e) =>
                    edit(people.map((a, j) => (i === j ? { ...a, percent: e.target.value } : a)))
                  }
                />
              </label>
              <button
                type="button"
                aria-label={'Quitar participante ' + (i + 1)}
                className="icon-button"
                onClick={() => edit(people.filter((_, j) => i !== j))}
              >
                <X size={15} />
              </button>
            </div>
          ))}
          <div className="pro-balance">
            <button
              type="button"
              className="text-link"
              onClick={() => edit([...people, { name: '', percent: '' }])}
            >
              <Plus size={14} /> Agregar participante
            </button>
            <span>
              {people.length
                ? centsInputValue(participants.reduce((a, p) => a + p.points, 0)) + ' %'
                : 'Sin socios'}
            </span>
          </div>
          <p className="dialog-description">
            Se aplica al excedente de los cobros desde esa fecha. Las asignaciones anteriores se conservan.
            Sin participantes, el excedente queda en el espacio.
          </p>
        </>
      ) : task.type === 'undo' ? (
        <p>
          Se devuelven {formatCents(task.row.amountCents, scope.currency)} a la cuenta y quedan pendientes de
          entrega a {task.row.person}.
        </p>
      ) : (
        <>
          {task.type === 'obligation' && (
            <>
              <label>
                {task.payable ? 'Proveedor' : 'Cliente'}
                <input
                  required
                  value={party}
                  list="pro-contacts"
                  maxLength={100}
                  onChange={(e) => setParty(e.target.value)}
                />
              </label>
              <datalist id="pro-contacts">
                {parties.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              {!task.payable &&
                scope.spaceId === 'company' &&
                scope.currency === 'ARS' &&
                !!party.trim() &&
                !data.customers.some((c) => c.name.toLowerCase() === party.trim().toLowerCase()) && (
                  <p className="dialog-description">
                    Se creará una ficha de cliente en {data.spaces.find((s) => s.id === scope.spaceId)?.name}.
                  </p>
                )}
              <label>
                Concepto
                <input
                  required
                  maxLength={200}
                  value={description}
                  onChange={(e) => describe(e.target.value)}
                />
              </label>
              <Select
                label="Proyecto"
                value={project}
                options={[
                  { value: 'none', label: 'Sin proyecto' },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
                onValueChange={pick}
              />
            </>
          )}
          {task.type === 'payout' && (
            <>
              <p className="dialog-description">
                Entrega real a {task.person}. Se debita la cuenta una sola vez y se conserva el resultado de
                la actividad.
              </p>
              <Select
                label="Cuenta de entrega"
                options={accountOptions(data, scope)}
                value={accountId}
                onValueChange={choose}
              />
            </>
          )}
          <div className="form-columns">
            <label>
              Importe ({scope.currency})
              <input
                inputMode="decimal"
                required={!(task.type === 'budget' && previous)}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            {task.type !== 'budget' && (
              <label>
                {task.type === 'payout' ? 'Fecha de entrega' : 'Vencimiento'}
                <input
                  type="date"
                  required
                  value={dueDate}
                  max={task.type === 'payout' ? data.asOf : undefined}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            )}
          </div>
          {task.type === 'budget' && (
            <p className="dialog-description">
              El acuerdo permite calcular lo que falta cobrar. Los vencimientos se registran por separado.
              {previous ? ' Dejá el importe vacío para quitar el acuerdo.' : ''}
            </p>
          )}
          {task.type === 'payout' && (
            <OpeningNote account={data.accounts.find((a) => a.id === accountId)} day={dueDate} />
          )}
        </>
      )}
    </Editor>
  );
}
