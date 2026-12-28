import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Dialog, DialogDismiss } from './Dialog';
import { SaveProblem } from './SaveDialog';
import { Select } from './Select';
import { localDate, type Project } from './model';
import { ContributorField } from './ContributorField';
import { inheritedPayer } from './professional';
import { OpeningNote } from './FinanceAccounts';
import {
  accountOptions,
  reviewed,
  categoryOptions,
  formatCents,
  centsInputValue,
  toCents,
} from './financeView';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Copy, ChevronDown } from 'lucide-react';
import { SelectionGroup } from './SelectionGroup';
import { suggestedAccount, type Posting } from './financeLedger';
import type {
  ApplyFinance,
  FinanceData,
  FinanceAction,
  FinanceTarget,
  Installment,
  FinanceScope,
} from './finance';

const today = () => localDate(new Date());

// Field validation and deletion have their own messages. Only failed writes
// with an editable draft use the save reaction.
type InvalidField =
  | 'name'
  | 'price'
  | 'billingDay'
  | 'dueDate'
  | 'description'
  | 'amount'
  | 'paidOn'
  | 'customer';
type FinanceFormError = string | { detail: string } | { field: InvalidField; message: string };

function useFinanceProblem() {
  const [error, setError] = useState<FinanceFormError>('');
  const id = useId();
  const alert = useRef<HTMLParagraphElement>(null);
  const invalid = typeof error === 'object' && 'field' in error ? error : undefined;

  // Focus only on a failed submission. Rendering the next keystroke must never move the caret.
  useLayoutEffect(() => {
    const notice = alert.current;
    if (!notice) return;
    const input = notice.closest('form')?.querySelector<HTMLInputElement>(`input[aria-describedby="${id}"]`);
    if (input && !input.disabled) {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'center' });
      notice.scrollIntoView({ block: 'nearest' });
    } else notice.focus();
  }, [error, id]);

  function field(name: InvalidField) {
    if (name !== invalid?.field) return {};
    return { 'aria-invalid': true, 'aria-describedby': id, onInput: () => setError('') };
  }
  const notice = !error ? null : typeof error === 'object' && 'detail' in error ? (
    <SaveProblem detail={error.detail} />
  ) : (
    <p
      role="alert"
      id={id}
      tabIndex={-1}
      ref={alert}
      className={invalid ? 'form-error field-error' : 'form-error'}
    >
      {typeof error === 'string' ? error : error.message}
    </p>
  );
  function problem(...fields: InvalidField[]) {
    const here = invalid ? fields.includes(invalid.field) : !fields.length;
    return here ? notice : null;
  }
  return {
    field,
    problem,
    setError,
    reject: (field: InvalidField, message: string) => setError({ field, message }),
  };
}

export function SubscriptionCreateDialog({ apply, onClose }: { apply: ApplyFinance; onClose: () => void }) {
  const [name, setName] = useState('');
  // Keep the creation payload stable so retrying a lost response reuses its request ID.
  const [draftId] = useState(() => crypto.randomUUID());
  const [currency, setCurrency] = useState<'ARS' | 'USD'>('ARS');
  const [price, setPrice] = useState('');
  const [dueDate, setDueDate] = useState(today);
  const [billingDay, setBillingDay] = useState(() => String(new Date().getDate()));
  const [busy, setBusy] = useState(false);
  const { field, problem, setError, reject } = useFinanceProblem();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) {
      reject('name', 'Ingresá el nombre de la suscripción.');
      return;
    }
    const priceCents = toCents(price);
    if (priceCents === null) {
      reject('price', 'Ingresá un precio mayor que cero, con hasta dos decimales.');
      return;
    }
    const day = Number(billingDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      reject('billingDay', 'El día de renovación debe estar entre 1 y 31.');
      return;
    }
    if (!dueDate) {
      reject('dueDate', 'Elegí la próxima fecha de vencimiento.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await apply({
        type: 'createSubscription',
        id: draftId,
        name: clean,
        currency,
        priceCents,
        dueDate,
        billingDay: day,
      });
      onClose();
    } catch (problem) {
      setError({ detail: problem instanceof Error ? problem.message : String(problem) });
      setBusy(false);
    }
  }

  return (
    <Dialog title="Nueva suscripción personal" locked={busy} onClose={onClose}>
      <form className="create-form" onSubmit={submit} aria-busy={busy}>
        <label htmlFor="sub-name">Nombre del servicio</label>
        <input
          id="sub-name"
          required
          autoFocus
          disabled={busy}
          placeholder="Ej. Nube personal, Hosting, Spotify"
          {...field('name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {problem('name')}
        <div className="form-columns">
          <Select
            id="sub-currency"
            label="Moneda del plan"
            value={currency}
            disabled={busy}
            options={[
              { value: 'ARS', label: 'Pesos (ARS)' },
              { value: 'USD', label: 'Dólares (USD)' },
            ]}
            onValueChange={(value) => setCurrency(value as 'ARS' | 'USD')}
          />
          <label>
            Precio del plan ({currency})
            <input
              required
              disabled={busy}
              inputMode="decimal"
              placeholder="0,00"
              {...field('price')}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
        </div>
        {problem('price')}
        <div className="form-columns">
          <label>
            Próximo vencimiento
            <input
              required
              disabled={busy}
              type="date"
              {...field('dueDate')}
              value={dueDate}
              onChange={(e) => {
                const next = e.target.value;
                setDueDate(next);
                const parsedDay = Number(next.slice(8, 10));
                if (Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 31)
                  setBillingDay(String(parsedDay));
              }}
            />
          </label>
          <label>
            Día de renovación mensual
            <input
              required
              disabled={busy}
              type="number"
              min="1"
              max="31"
              step="1"
              {...field('billingDay')}
              value={billingDay}
              onChange={(e) => setBillingDay(e.target.value)}
            />
          </label>
        </div>
        {problem('dueDate', 'billingDay')}
        {problem()}
        <footer className="dialog-actions">
          <DialogDismiss disabled={busy} />
          <button type="submit" disabled={busy} className="button primary">
            {busy ? 'Guardando…' : 'Crear suscripción'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

const types = [
  { kind: 'expense', label: 'Gasto', icon: ArrowUpRight },
  { kind: 'income', label: 'Ingreso', icon: ArrowDownLeft },
  { kind: 'transfer', label: 'Transferencia', icon: ArrowLeftRight },
] as const;
export type Draft = { projectId?: string; kind: Posting['kind']; source?: Posting; accountId?: string };
type Props = {
  data: FinanceData;
  projects: Project[];
  scope: FinanceScope;
  draft: Draft;
  apply: ApplyFinance;
  onClose: () => void;
  onOpen: (target: FinanceTarget) => void;
  onProject: (id: string) => void;
  onScope: (value: FinanceScope) => void;
};
export function MovementDialog({
  data,
  projects,
  draft,
  scope,
  apply,
  onClose,
  onOpen,
  onProject,
  onScope,
}: Props) {
  const [source, setSource] = useState(draft.source);
  const [copy, setCopy] = useState(false);
  const [kind, setKind] = useState(draft.kind);
  const [destination, setDestination] = useState<FinanceScope>({
    spaceId: scope.spaceId,
    currency: scope.currency,
  });
  const { spaceId, currency } = destination;
  const space = data.spaces.find((s) => s.id === spaceId)!;
  const business = spaceId === 'company' && currency === 'ARS';
  const options = accountOptions(data, destination);
  const origin = source?.item;
  const income = source?.kind === 'income' ? source.item : undefined;
  const expense = source?.kind === 'expense' ? source.item : undefined;
  const transfer = source?.kind === 'transfer' ? source.item : undefined;
  const initial = !!(income ?? expense)?.isInitial;
  const [accountId, setAccount] = useState(
    origin?.accountId ?? draft.accountId ?? suggestedAccount(data, destination)
  );
  const [to, setTo] = useState(
    transfer?.destinationAccountId ?? options.find((o) => o.value !== accountId)?.value ?? ''
  );
  const [category, setCategory] = useState((income ?? expense)?.categoryId ?? 'none');
  const [provider, setProvider] = useState(expense?.provider ?? '');
  const [method, setMethod] = useState((income ?? expense)?.paymentMethod ?? '');
  const [treatment, setTreatment] = useState<'operating' | 'advance' | 'refund'>(
    expense?.advancedBy ? 'advance' : 'operating'
  );
  const professional = spaceId !== 'personal';
  const [payer, payBy] = useState(expense?.advancedBy ?? inheritedPayer(data, destination));
  const [debtor, refundBy] = useState('');
  const [dueDate, due] = useState(today());
  const advance = kind === 'expense' && professional && treatment === 'advance';
  const [description, setDescription] = useState(
    origin?.description ?? (kind === 'transfer' ? 'Transferencia' : '')
  );
  const [paidOn, setPaidOn] = useState(origin?.paidOn ?? today());
  const [amount, setAmount] = useState(origin ? centsInputValue(origin.amountCents) : '');
  const [customer, setCustomer] = useState(income?.customerId ?? 'none');
  const [newCustomer, setNewCustomer] = useState('');
  const [project, setProject] = useState((income ?? expense)?.projectId ?? draft.projectId ?? 'none');
  const [independent, setIndependent] = useState(false);
  const [draftId] = useState(() => crypto.randomUUID());
  const [clientId] = useState(() => crypto.randomUUID());
  const [confirm, setConfirm] = useState<'delete' | 'unlink'>();
  const [correct, revise] = useState(false);
  const [link, setLink] = useState<Installment>();
  const { field, problem, setError, reject } = useFinanceProblem();
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const date = useRef<HTMLInputElement>(null);
  const linked = income
    ? data.installments.filter(
        (i) => i.incomeId === income.id || i.applications?.some((a) => a.incomeId === income.id)
      )
    : [];
  const possible =
    kind === 'income' && business
      ? data.installments
          .filter(
            (i) => !i.incomeId && i.customerId === customer && (!income || i.serviceId === income.serviceId)
          )
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      : [];
  const job = (income ?? expense)?.projectId;
  const reimbursement = expense && (data.obligations ?? []).find((o) => o.reimbursementId === expense.id);
  const assignable =
    professional &&
    !!source &&
    !initial &&
    !transfer &&
    !income?.serviceId &&
    !(income ?? expense)?.obligationId &&
    !expense?.renewalDomainId &&
    !reimbursement;
  const account = data.accounts.find((a) => a.id === accountId);
  const destinationAccount = data.accounts.find((a) => a.id === to);
  const bothAfterOpening = !!(
    account?.openingOn &&
    destinationAccount?.openingOn &&
    paidOn > account.openingOn &&
    paidOn > destinationAccount.openingOn
  );
  const name = types.find((t) => t.kind === kind)!.label.toLowerCase();
  const cents = toCents(amount);
  const invoice = (data.obligations ?? []).find((o) => o.id === (expense ?? income)?.obligationId);
  const original = income ?? expense;
  const parts = invoice
    ? [
        {
          label: invoice.description,
          obligationId: invoice.id,
          expectedRemainingCents: invoice.remainingCents,
          prior: original!.amountCents,
        },
      ]
    : linked.map((i) => ({
        label: i.period,
        installmentId: i.id,
        expectedRemainingCents: i.remainingCents,
        prior: i.applications.find((a) => a.incomeId === income!.id)?.amountCents ?? i.amountCents,
      }));
  const correcting = correct && !!original && cents !== original.amountCents;
  // Reduce later applications first. For increases fill the earliest balance
  // without moving any prior application to another period.
  let delta = (cents ?? 0) - (original?.amountCents ?? 0);
  const revision = parts.map((item) => ({ ...item, amountCents: item.prior }));
  for (const part of delta < 0 ? [...revision].reverse() : revision) {
    const change = Math.max(-part.prior, Math.min(delta, part.expectedRemainingCents));
    part.amountCents += change;
    delta -= change;
  }
  const applications = correcting ? revision.map(({ prior, label, ...part }) => part) : undefined;
  const categories = categoryOptions(data, spaceId);
  const deletedCategory = category !== 'none' && !categories.some((c) => c.value === category);
  const unitOptions = [
    ...new Set(data.accounts.filter((a) => a.spaceId === spaceId && !a.archived).map((a) => a.currency)),
  ];
  const choose = (next: FinanceScope) => {
    const nextAccount = suggestedAccount(data, next);
    const accounts = accountOptions(data, next);
    setDestination(next);
    payBy(inheritedPayer(data, next));
    refundBy('');
    setAccount(nextAccount);
    setTo(accounts.find((a) => a.value !== nextAccount)?.value ?? '');
    if (accounts.length < 2 && kind === 'transfer') {
      setKind('expense');
      if (description === 'Transferencia') setDescription('');
    }
    setCategory('none');
    setCustomer('none');
    setTreatment('operating');
    setIndependent(false);
    setProject('none');
    setNewCustomer('');
    setError('');
  };
  function duplicate() {
    setSource(undefined);
    setCopy(true);
    revise(false);
    setPaidOn('');
    setCustomer('none');
    setProject('none');
    setTreatment('operating');
    setError('');
    setConfirm(undefined);
    setLink(undefined);
    if (!options.some((o) => o.value === accountId)) setAccount(suggestedAccount(data, destination));
    if (deletedCategory) setCategory('none');
    requestAnimationFrame(() => date.current?.focus());
  }
  async function save(action: FinanceAction) {
    if (busy) return;
    setBusy(true);
    setError('');
    const timer = setTimeout(() => setWaiting(true), 180);
    try {
      await apply(action);
      if (!source) onScope(destination);
      onClose();
    } catch (err) {
      setError({ detail: err instanceof Error ? err.message : String(err) });
      setBusy(false);
      setWaiting(false);
    } finally {
      clearTimeout(timer);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (confirm === 'delete') {
      if (initial) return;
      if (income) return save({ type: 'deleteIncome', incomeId: income.id, reviewed: reviewed(income) });
      if (expense) return save({ type: 'deleteExpense', expenseId: expense.id, reviewed: reviewed(expense) });
      if (transfer) return save({ type: 'deleteTransfer', transferId: transfer.id });
    }
    if (income && confirm === 'unlink')
      return save({ type: 'unlinkIncome', incomeId: income.id, installmentIds: linked.map((i) => i.id) });
    if (income && link)
      return save({
        type: 'collect',
        incomeId: income.id,
        installmentId: link.id,
        expectedAmountCents: link.amountCents,
        paidOn: income.paidOn,
        accountId: income.accountId ?? undefined,
      });
    if (transfer) return;
    const clean = description.trim();
    if (!clean) return reject('description', 'Ingresá una descripción.');
    if (!cents) return reject('amount', 'Ingresá un importe mayor que cero, con hasta dos decimales.');
    if (!paidOn || (!initial && paidOn > today()))
      return reject('paidOn', 'Elegí una fecha efectiva hasta hoy.');
    if (correcting && delta !== 0)
      return reject('amount', 'El importe supera los saldos de las cuotas elegidas.');
    const base = { description: clean, paidOn, amountCents: cents };
    const categoryId = category === 'none' ? null : category;
    const classification = {
      categoryId,
      paymentMethod: method.trim() || null,
      provider: kind === 'expense' ? provider.trim() || null : null,
    };
    const changed = initial ? undefined : classification;
    const assignment =
      assignable && project !== (job ?? 'none')
        ? { previous: job ?? null, projectId: project === 'none' ? null : project }
        : undefined;
    if (income)
      return save({
        type: 'updateIncome',
        incomeId: income.id,
        reviewed: reviewed(income),
        assignment,
        applications,
        classification: changed,
        ...base,
      });
    if (expense)
      return save({
        type: 'updateExpense',
        expenseId: expense.id,
        reviewed: reviewed(expense),
        assignment,
        applications,
        classification: changed,
        ...base,
      });
    if (!advance && !options.some((o) => o.value === accountId)) return setError('Elegí una cuenta activa.');
    const movement = { ...base, ...destination, id: draftId };
    if (kind === 'transfer') {
      if (!to || to === accountId || !options.some((o) => o.value === to))
        return setError('Elegí dos cuentas diferentes.');
      return save({ type: 'createTransfer', ...movement, accountId, destinationAccountId: to });
    }
    if (kind === 'expense')
      return save({
        type: 'createExpense',
        ...movement,
        classification,
        categoryId,
        cost:
          professional && (project !== 'none' || advance || treatment === 'refund')
            ? {
                projectId: project === 'none' ? null : project,
                payer: advance ? payer.trim() : undefined,
                reimburseBy: treatment === 'refund' ? debtor.trim() : undefined,
                dueDate: treatment === 'refund' ? dueDate : undefined,
              }
            : undefined,
        accountId: advance ? null : accountId,
        treatment: advance ? 'advance' : 'operating',
      });
    if (possible.length && !independent)
      return setError('Elegí una cuota o confirmá que es un ingreso independiente.');
    if (customer === 'new' && !newCustomer.trim()) return reject('customer', 'Ingresá el nombre del cliente.');
    return save({
      type: 'createIncome',
      ...movement,
      accountId,
      categoryId,
      classification,
      customerId: ['none', 'new'].includes(customer) ? null : customer,
      newCustomerId: customer === 'new' ? clientId : null,
      newCustomerName: customer === 'new' ? newCustomer.trim() : null,
      projectId: project === 'none' ? null : project,
    });
  }
  const fromField = (label: string) => (
    <div className="finance-account-field">
      <label htmlFor="posting-from">{label}</label>
      <Select
        id="posting-from"
        label={label}
        disabled={busy}
        value={accountId}
        options={options}
        onValueChange={(id) => {
          if (id === to) setTo(accountId);
          setAccount(id);
        }}
      />
    </div>
  );
  const review = confirm || link;
  const canCopy =
    options.length > 0 &&
    (!transfer ||
      (options.some((o) => o.value === transfer.accountId) &&
        options.some((o) => o.value === transfer.destinationAccountId)));
  return (
    <Dialog
      title={
        link
          ? 'Vincular ingreso'
          : confirm === 'delete'
            ? 'Anular ' + name
            : confirm
              ? 'Desvincular cuotas'
              : source
                ? transfer
                  ? 'Transferencia entre cuentas'
                  : 'Editar ' + name
                : copy
                  ? 'Duplicar movimiento'
                  : 'Registrar movimiento'
      }
      locked={busy}
      onClose={onClose}
    >
      <form className="create-form finance-form" onSubmit={submit} aria-busy={busy}>
        {review && origin ? (
          <div
            className="finance-review"
            tabIndex={-1}
            ref={(el) => {
              if (el && document.activeElement === document.body) el.focus();
            }}
          >
            <strong>
              {origin.description} · {formatCents(origin.amountCents, currency)}
            </strong>
            <p>
              {space.name} ·{' '}
              {advance ? 'Adelanto de ' + payer : origin.accountId ? account?.name : 'Histórico sin cuenta'} ·{' '}
              {origin.paidOn.split('-').reverse().join('/')}
            </p>
            {link ? (
              <>
                <p>
                  Cuota de {link.period} · {formatCents(link.amountCents)}. Al vincular el cobro, el pendiente
                  de esta cuota queda en $ 0.
                </p>
                <p>Se conserva el ingreso original, su fecha, el saldo y el reparto.</p>
              </>
            ) : confirm === 'unlink' ? (
              <p>
                Se reabrirán las cuotas de {linked.map((i) => i.period).join(' y ')}. Se conservan el ingreso
                y el reparto.
              </p>
            ) : (
              <>
                <p>
                  {transfer
                    ? 'Se revierte la transferencia en las dos cuentas. La actividad del mes se mantiene.'
                    : advance
                      ? 'El adelanto se quita de la recuperación.'
                      : !origin.accountId
                        ? 'Se quitará del historial.'
                        : account?.openingOn && origin.paidOn <= account.openingOn
                          ? 'La apertura ya incluye este movimiento. El saldo actual se mantiene.'
                          : 'Se quita del historial y se revierte en la cuenta.'}
                  {business &&
                    !transfer &&
                    (income || advance) &&
                    ' Se recalculan los reintegros y el reparto.'}
                </p>
                {reimbursement && (
                  <p>
                    {reimbursement.applications.length
                      ? 'Anulá antes los cobros del reintegro.'
                      : 'Se quita también la cuenta por cobrar al cliente.'}
                  </p>
                )}
                {(income ?? expense)?.obligationId && <p>El abono vuelve a quedar pendiente.</p>}
                {linked.length > 0 && (
                  <p>Vuelven a quedar pendientes las cuotas de {linked.map((i) => i.period).join(' y ')}.</p>
                )}
                {expense?.renewalDomainId && (
                  <p>El dominio volverá al vencimiento anterior si esta fue su última renovación.</p>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {!source ? (
              <>
                <SelectionGroup label="Tipo de movimiento" className="finance-types" value={kind}>
                  {types
                    .filter((t) => t.kind !== 'transfer' || options.length > 1)
                    .map(({ kind: k, icon: Icon, label }) => (
                      <button
                        key={k}
                        type="button"
                        disabled={busy}
                        aria-pressed={kind === k}
                        onClick={() => {
                          setError('');
                          setKind(k);
                          if (!description && k === 'transfer') setDescription('Transferencia');
                          else if (kind === 'transfer' && description === 'Transferencia') setDescription('');
                        }}
                      >
                        <Icon size={14} />
                        {label}
                      </button>
                    ))}
                </SelectionGroup>
                {copy && (
                  <p className="dialog-description">
                    Elegí una nueva fecha. La copia se guarda sin cuotas, renovaciones ni clientes vinculados.
                  </p>
                )}
                <div className="form-columns">
                  <div className="finance-account-field">
                    <label htmlFor="posting-space">Espacio</label>
                    <Select
                      id="posting-space"
                      label="Espacio"
                      value={spaceId}
                      options={data.spaces
                        .filter((s) => !s.archived)
                        .map((s) => ({ value: s.id, label: s.name }))}
                      disabled={busy}
                      onValueChange={(id) =>
                        choose({ spaceId: id, currency: data.spaces.find((s) => s.id === id)!.currency })
                      }
                    />
                  </div>
                  {unitOptions.length > 1 ? (
                    <div className="finance-account-field">
                      <label htmlFor="posting-unit">Moneda</label>
                      <Select
                        id="posting-unit"
                        label="Moneda"
                        value={currency}
                        options={unitOptions.map((value) => ({ value, label: value }))}
                        disabled={busy}
                        onValueChange={(v) => choose({ spaceId, currency: v })}
                      />
                    </div>
                  ) : kind !== 'transfer' && !advance ? (
                    fromField('Cuenta')
                  ) : null}
                </div>
                {professional && kind === 'expense' && (
                  <div className="form-columns">
                    <div className="finance-account-field">
                      <label htmlFor="posting-treatment">Tipo de gasto</label>
                      <Select
                        id="posting-treatment"
                        label="Tipo de gasto"
                        value={treatment}
                        disabled={busy}
                        options={[
                          { value: 'operating', label: 'Gasto operativo' },
                          {
                            value: 'advance',
                            label: advance ? 'Adelanto' : payer ? 'Adelanto de ' + payer : 'Adelanto de una persona',
                          },
                          { value: 'refund', label: 'Reintegro a cargo del cliente' },
                        ]}
                        onValueChange={setTreatment}
                      />
                    </div>
                    {advance && (
                      <div className="finance-account-field finance-contributor">
                        <ContributorField data={data} scope={destination} value={payer} onChange={payBy} />
                      </div>
                    )}
                  </div>
                )}
                {kind === 'expense' && treatment === 'refund' && (
                  <div className="form-columns">
                    <label>
                      Cliente que reintegra
                      <input
                        required
                        maxLength={100}
                        value={debtor}
                        onChange={(e) => refundBy(e.target.value)}
                      />
                    </label>
                    <label>
                      Vencimiento
                      <input type="date" required value={dueDate} onChange={(e) => due(e.target.value)} />
                    </label>
                  </div>
                )}
                {kind === 'transfer' ? (
                  <div className="form-columns">
                    {fromField('Desde')}
                    <div className="finance-account-field">
                      <label htmlFor="posting-to">Hacia</label>
                      <Select
                        id="posting-to"
                        label="Hacia"
                        value={to}
                        options={options.filter((o) => o.value !== accountId)}
                        disabled={busy}
                        onValueChange={setTo}
                      />
                    </div>
                  </div>
                ) : (
                  unitOptions.length > 1 && !advance && fromField('Cuenta')
                )}
              </>
            ) : (
              <>
                <div className="finance-heading">
                  <span className="finance-context">
                    {space.name} · {currency} ·{' '}
                    {advance
                      ? 'Adelanto de ' + payer
                      : origin?.accountId
                        ? account?.name
                        : 'Histórico sin cuenta'}
                    {transfer && ' → ' + data.accounts.find((a) => a.id === to)?.name}
                  </span>
                  {canCopy && (
                    <button type="button" disabled={busy} className="text-link" onClick={duplicate}>
                      <Copy size={14} /> Duplicar
                    </button>
                  )}
                </div>
                {initial && (
                  <p className="dialog-description">
                    La carga inicial solo permite corregir la descripción. La fecha y el importe están
                    protegidos.
                    {income?.datePrecision === 'accumulated' &&
                      ' El total es acumulado. La actividad incluye solo el primer cobro conocido.'}
                  </p>
                )}
                {job && projects.some((p) => p.id === job) && (
                  <button type="button" className="text-link" disabled={busy} onClick={() => onProject(job)}>
                    Ver proyecto · {projects.find((p) => p.id === job)?.name}
                  </button>
                )}
                {reimbursement && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => onOpen({ kind: 'obligation', id: reimbursement.id })}
                  >
                    Reintegro de {reimbursement.party} ·{' '}
                    {reimbursement.remainingCents
                      ? formatCents(reimbursement.remainingCents, currency) + ' pendientes'
                      : 'Saldado'}
                  </button>
                )}
                {expense?.renewalDomainId && (
                  <button
                    type="button"
                    className="text-link"
                    disabled={busy}
                    onClick={() => onOpen({ kind: 'domain', id: expense.renewalDomainId! })}
                  >
                    Ver renovación de dominio
                  </button>
                )}
                {(expense ?? income)?.obligationId && (
                  <button
                    className="text-link"
                    type="button"
                    onClick={() => onOpen({ kind: 'obligation', id: (expense ?? income)!.obligationId! })}
                  >
                    Ver obligación vinculada
                  </button>
                )}
                {income?.customerId && (
                  <button
                    type="button"
                    className="text-link"
                    disabled={busy}
                    onClick={() =>
                      onOpen({
                        kind: 'customer',
                        id: income.customerId!,
                        serviceId: income.serviceId ?? undefined,
                        installmentId: linked[0]?.id,
                      })
                    }
                  >
                    Ver ficha del cliente · {data.customers.find((c) => c.id === customer)?.name}
                  </button>
                )}
                {income?.allocations?.length ? (
                  <details className="finance-disclosure">
                    <summary>Asignaciones de este ingreso</summary>
                    <p className="dialog-description">
                      {income.isInitial
                        ? 'Conciliación inicial'
                        : income.ruleOn
                          ? 'Regla vigente desde ' + income.ruleOn.split('-').reverse().join('/')
                          : income.allocations.some((a) => !a.expenseId)
                            ? 'Reparto original'
                            : 'Reintegro de adelantos'}{' '}
                      · Las entregas se registran en Gestión.
                    </p>
                    {income.allocations.map((a, n) => (
                      <div className="pro-balance" key={n}>
                        <span>
                          {a.person}
                          <small>
                            {a.expenseId
                              ? (data.expenses.find((e) => e.id === a.expenseId)?.description ?? 'Reintegro')
                              : 'Ganancia'}
                          </small>
                        </span>
                        <strong>{formatCents(a.amountCents, currency)}</strong>
                      </div>
                    ))}
                  </details>
                ) : null}
                {income && !initial && linked.length > 0 && (
                  <>
                    <p className="dialog-description">
                      Cuotas vinculadas · {linked.map((i) => i.period).join(' y ')}.
                    </p>
                    {income.appliedCents !== income.amountCents && (
                      <p className="form-error">
                        Diferencia histórica de{' '}
                        {formatCents(Math.abs((income.appliedCents ?? 0) - income.amountCents))}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      className="text-link"
                      onClick={() => setConfirm('unlink')}
                    >
                      Desvincular cuotas
                    </button>
                  </>
                )}
              </>
            )}
            {!!parts.length && !initial && (
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  revise(!correct);
                  setAmount(centsInputValue(original!.amountCents));
                }}
              >
                {correct ? 'Conservar importe original' : 'Corregir importe aplicado'}
              </button>
            )}
            {correcting && (
              <section aria-live="polite">
                <p className="dialog-description">Pendiente después de la corrección</p>
                {revision.map((p) => (
                  <div className="pro-balance" key={p.label}>
                    <span>{p.label}</span>
                    <strong>
                      {formatCents(p.expectedRemainingCents + p.prior - p.amountCents, currency)}
                    </strong>
                  </div>
                ))}
                {delta > 0 && <p className="form-error">El importe supera lo que se puede aplicar.</p>}
              </section>
            )}
            <div className="form-columns">
              <label>
                Importe ({currency})
                <input
                  required
                  autoFocus={!source}
                  inputMode="decimal"
                  placeholder="0,00"
                  disabled={
                    busy ||
                    initial ||
                    !!transfer ||
                    !!reimbursement?.applications.length ||
                    (!correct && (!!linked.length || !!(expense ?? income)?.obligationId))
                  }
                  {...field('amount')}
                  value={amount}
                  onBlur={() => {
                    if (cents && !initial) {
                      const [whole, fraction] = centsInputValue(cents).split(',');
                      setAmount(Number(whole).toLocaleString('es-AR') + (fraction ? ',' + fraction : ''));
                    }
                  }}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <label>
                {kind === 'income'
                  ? 'Fecha efectiva de cobro'
                  : kind === 'expense'
                    ? 'Fecha de pago'
                    : 'Fecha de transferencia'}
                <input
                  ref={date}
                  type="date"
                  required
                  max={initial ? undefined : today()}
                  disabled={busy || initial || !!transfer}
                  {...field('paidOn')}
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                />
              </label>
            </div>
            {problem('amount', 'paidOn')}
            <label htmlFor={kind + '-description'}>Descripción</label>
            <input
              id={kind + '-description'}
              required
              disabled={busy || !!transfer}
              maxLength={kind === 'transfer' ? 80 : undefined}
              {...field('description')}
              value={description}
              placeholder={
                kind === 'expense'
                  ? 'Ej. Supermercado'
                  : kind === 'income'
                    ? 'Ej. Sueldo, venta'
                    : 'Transferencia'
              }
              onChange={(e) => setDescription(e.target.value)}
            />
            {problem('description')}
            {advance ? (
              <p className="dialog-description">
                El aporte de {payer || 'la persona indicada'} se recupera según la regla vigente, sin debitar
                una cuenta.
              </p>
            ) : (
              <OpeningNote account={origin && !origin.accountId ? undefined : account} day={paidOn} />
            )}
            {kind === 'transfer' ? (
              <>
                {!transfer && (
                  <div className="finance-projection">
                    <strong>Saldos después de transferir</strong>
                    {[accountId, to].map((id) => {
                      const a = data.accounts.find((a) => a.id === id);
                      if (!a) return null;
                      const balance =
                        a.balanceCents === null
                          ? null
                          : a.balanceCents +
                            (paidOn && paidOn > a.openingOn! ? (cents ?? 0) * (id === to ? 1 : -1) : 0);
                      return (
                        <div key={id}>
                          {a.name}
                          <strong>
                            {balance === null ? 'Saldo pendiente' : formatCents(balance, currency)}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                )}
                <OpeningNote account={destinationAccount} day={paidOn} />
                <p className="dialog-description">
                  {bothAfterOpening
                    ? 'El disponible total, los ingresos y los gastos se mantienen.'
                    : 'Los ingresos y gastos del mes se mantienen. Cada saldo depende de su fecha de apertura.'}
                </p>
              </>
            ) : (
              <>
                <label htmlFor="posting-category">Categoría</label>
                <Select
                  id="posting-category"
                  label="Categoría"
                  value={category}
                  options={
                    deletedCategory
                      ? [
                          ...categories,
                          {
                            value: category,
                            label:
                              (data.categories.find((c) => c.id === category)?.name ?? 'Categoría') +
                              ' · Archivada',
                          },
                        ]
                      : categories
                  }
                  disabled={busy || initial}
                  onValueChange={setCategory}
                />
                {(assignable || (!source && professional && (kind === 'expense' || !business))) && (
                  <Select
                    label="Proyecto"
                    value={project}
                    disabled={busy}
                    options={[
                      { value: 'none', label: 'Sin proyecto' },
                      ...projects.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                    onValueChange={setProject}
                  />
                )}
                {kind === 'income' && business && !income && (
                  <>
                    <div className="form-columns">
                      <Select
                        label="Cliente"
                        value={customer}
                        disabled={busy}
                        options={[
                          { value: 'none', label: 'Sin cliente' },
                          ...data.customers.map((c) => ({ value: c.id, label: c.name })),
                          { value: 'new', label: 'Crear cliente nuevo' },
                        ]}
                        onValueChange={(v) => {
                          setCustomer(v);
                          setIndependent(false);
                          setProject('none');
                        }}
                      />
                      <Select
                        label="Proyecto"
                        value={project}
                        disabled={busy}
                        options={[
                          { value: 'none', label: 'Sin proyecto' },
                          ...projects.map((p) => ({ value: p.id, label: p.name })),
                        ]}
                        onValueChange={setProject}
                      />
                    </div>
                    {customer === 'new' && (
                      <>
                        <label htmlFor="income-new-customer">Nombre del cliente</label>
                        <input
                          id="income-new-customer"
                          required
                          disabled={busy}
                          {...field('customer')}
                          value={newCustomer}
                          onChange={(e) => setNewCustomer(e.target.value)}
                        />
                        {problem('customer')}
                      </>
                    )}
                  </>
                )}
                {possible.length > 0 && !linked.length && !initial && (
                  <>
                    <p className="dialog-description">
                      Aplicar a una cuota · revisá el vencimiento y el cobro antes de confirmar.
                    </p>
                    <div className="finance-choices">
                      {possible.map((i) => (
                        <button
                          type="button"
                          key={i.id}
                          disabled={busy}
                          className="text-link"
                          onClick={() => {
                            if (income && !i.applications?.length && i.amountCents === income.amountCents) {
                              setError('');
                              setLink(i);
                            } else
                              onOpen({
                                kind: 'customer',
                                id: i.customerId,
                                serviceId: i.serviceId,
                                installmentId: i.id,
                                collection: income ? undefined : { paidOn, accountId },
                              });
                          }}
                        >
                          {i.period} · vence el {i.dueDate.split('-').reverse().join('/')} ·{' '}
                          {formatCents(i.remainingCents)} ·{' '}
                          {projects.find(
                            (p) => p.id === data.services.find((s) => s.id === i.serviceId)?.projectId
                          )?.name ?? 'Sin proyecto'}
                        </button>
                      ))}
                    </div>
                    {!income && (
                      <label className="account-check">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={independent}
                          onChange={(e) => setIndependent(e.target.checked)}
                        />
                        Registrar un ingreso independiente de estas cuotas
                      </label>
                    )}
                  </>
                )}
                <details
                  className="finance-disclosure"
                  open={!!(origin && ((expense ?? income)?.paymentMethod || expense?.provider))}
                >
                  <summary>
                    <ChevronDown size={14} />
                    Más opciones
                  </summary>
                  <div className="form-columns">
                    <label>
                      Medio de pago
                      <input
                        maxLength={100}
                        disabled={busy || initial}
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                        placeholder="Ej. Débito"
                      />
                    </label>
                    {kind === 'expense' && (
                      <label>
                        Proveedor
                        <datalist id="known-suppliers">
                          {[
                            ...new Set([
                              ...data.expenses
                                .filter((e) => e.spaceId === spaceId)
                                .flatMap((e) => (e.provider ? [e.provider] : [])),
                              ...(data.obligations ?? [])
                                .filter((o) => o.spaceId === spaceId && o.payable)
                                .map((o) => o.party),
                            ]),
                          ].map((p) => (
                            <option key={p} value={p} />
                          ))}
                        </datalist>
                        <input
                          list="known-suppliers"
                          maxLength={100}
                          disabled={busy || initial}
                          value={provider}
                          onChange={(e) => setProvider(e.target.value)}
                        />
                      </label>
                    )}
                  </div>
                </details>
                {business && source && !initial && (advance || income) && (
                  <p className="dialog-description">
                    Cambiar la fecha o el importe recalcula los reintegros y el reparto.
                  </p>
                )}
              </>
            )}
          </>
        )}
        {problem()}
        <footer className="dialog-actions">
          {review ? (
            <button
              type="button"
              className="button subtle"
              disabled={busy}
              onClick={() => {
                setError('');
                setLink(undefined);
                setConfirm(undefined);
              }}
            >
              Volver
            </button>
          ) : (
            <>
              {source && !initial && (
                <button
                  type="button"
                  disabled={busy}
                  className="button subtle dialog-danger"
                  onClick={() => {
                    setError('');
                    setConfirm('delete');
                  }}
                >
                  Anular {name}
                </button>
              )}
              <DialogDismiss disabled={busy} />
            </>
          )}
          {(!transfer || review) && (
            <button
              type="submit"
              disabled={busy}
              className={confirm === 'delete' ? 'button subtle dialog-danger' : 'button primary'}
            >
              {waiting
                ? 'Guardando…'
                : confirm === 'delete'
                  ? 'Confirmar anulación'
                  : confirm
                    ? 'Confirmar desvinculación'
                    : link
                      ? 'Vincular ingreso'
                      : source
                        ? correcting
                          ? 'Confirmar corrección'
                          : 'Guardar cambios'
                        : kind === 'transfer'
                          ? 'Transferir'
                          : 'Registrar ' + name}
            </button>
          )}
        </footer>
      </form>
    </Dialog>
  );
}
