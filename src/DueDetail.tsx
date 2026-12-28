import { useProfile } from './localProfile';
import { PlanDialog } from './PlanDialog';
import { ContributorField } from './ContributorField';
import { inheritedPayer } from './professional';
import { SettlementDialog } from './ProfessionalForms';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Check, Globe2, Monitor, Receipt } from 'lucide-react';
import { Dialog } from './Dialog';
import { FinanceHistory } from './FinanceHistory';
import { DomainTrackingFields } from './DomainTrackingFields';
import { OpeningNote } from './FinanceAccounts';
import { accountOptions, company, reviewed } from './financeView';
import { Select } from './Select';
import { dateLabel, fromISO, localDate, uid, type Project } from './model';
import {
  centsInputValue,
  domainProjectName,
  formatCents,
  serviceModes,
  serviceName,
  toCents,
} from './financeView';
import type {
  ApplyFinance,
  BillingMode,
  BillingService,
  Customer,
  Domain,
  DomainTracking,
  FinanceAction,
  FinanceData,
  FinanceTarget,
  Income,
  Installment,
  PersonalPayment,
  Subscription,
} from './finance';
import './dueAccounts.css';

const longDate = (iso: string) => dateLabel(fromISO(iso), { day: 'numeric', month: 'long', year: 'numeric' });
const periodName = (period: string) => dateLabel(fromISO(period + '-01'), { month: 'long', year: 'numeric' });
const today = () => localDate(new Date());
const monthsAfter = (iso: string, months: number) => {
  const start = fromISO(iso);
  const last = new Date(start.getFullYear(), start.getMonth() + months + 1, 0, 12);
  const lastDay = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  if (start.getDate() !== lastDay) last.setDate(Math.min(start.getDate(), last.getDate()));
  return localDate(last);
};

export function dueWhen(iso: string) {
  const days = (Date.parse(iso + 'T00:00:00Z') - Date.parse(today() + 'T00:00:00Z')) / 86400000;
  if (days === 0) return 'Vence hoy';
  if (days === 1) return 'Vence mañana';
  return days > 0 ? `En ${days} días` : `${-days} ${days === -1 ? 'día' : 'días'} de atraso`;
}

function useOperation(apply: ApplyFinance) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<{ type: FinanceAction['type']; message: string }>();
  function reset() {
    setError('');
    setSuccess(undefined);
  }
  async function submit(action: FinanceAction, message: string) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    reset();
    try {
      await apply(action);
      setSuccess({ type: action.type, message });
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, success, reset, setError, submit };
}

type Operation = ReturnType<typeof useOperation>;
function Notice({ operation }: { operation: Operation }) {
  const notice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    notice.current?.scrollIntoView({ block: 'nearest' });
  }, [operation.error, operation.success]);
  return (
    <>
      {operation.error && (
        <p role="alert" className="account-error" ref={notice}>
          {operation.error}
        </p>
      )}
      {operation.success && (
        <p role="status" className="account-success" ref={notice}>
          <Check size={15} aria-hidden="true" /> {operation.success.message}
        </p>
      )}
    </>
  );
}

function Fact({ label, children, confirmed }: { label: string; children: ReactNode; confirmed?: boolean }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd data-confirmed={confirmed || undefined}>{children}</dd>
    </div>
  );
}
function FormActions({
  busy,
  disabled = false,
  confirm,
  onBack,
  danger,
}: {
  busy: boolean;
  disabled?: boolean;
  confirm: string;
  onBack: () => void;
  danger?: ReactNode;
}) {
  return (
    <footer className="dialog-actions">
      {danger}
      <button type="button" disabled={busy} className="button subtle" onClick={onBack}>
        Cancelar
      </button>
      <button type="submit" disabled={busy || disabled} className="button primary">
        {busy ? 'Guardando…' : confirm}
      </button>
    </footer>
  );
}

type Shared = { data: FinanceData; apply: ApplyFinance };

function IncomeHistory({
  incomes,
  services,
  apply,
}: {
  incomes: Income[];
  services?: Map<string, string>;
  apply: ApplyFinance;
}) {
  const op = useOperation(apply);
  const [editing, setEditing] = useState<Income | null>(null);
  const [description, setDescription] = useState('');
  const [paidOn, setPaidOn] = useState('');
  const [amount, setAmount] = useState('');
  const [confirmVoidId, setConfirmVoidId] = useState<string | null>(null);
  const newestFirst = [...incomes].sort((a, b) => b.paidOn.localeCompare(a.paidOn));

  function startEdit(income: Income) {
    op.reset();
    setConfirmVoidId(null);
    setEditing(income);
    setDescription(income.description);
    setPaidOn(income.paidOn);
    setAmount(centsInputValue(income.amountCents));
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const clean = description.trim();
    if (!clean) {
      op.setError('Ingresá una descripción para el ingreso.');
      return;
    }
    const cents = editing.isInitial ? editing.amountCents : toCents(amount);
    if (cents === null) {
      op.setError('Ingresá un importe en pesos mayor que cero.');
      return;
    }
    if (
      await op.submit(
        {
          type: 'updateIncome',
          incomeId: editing.id,
          reviewed: reviewed(editing),
          description: clean,
          paidOn: editing.isInitial ? editing.paidOn : paidOn,
          amountCents: cents,
        },
        'Ingreso actualizado.'
      )
    ) {
      setEditing(null);
    }
  }

  async function voidIncome(row: Income) {
    const id = row.id;
    if (
      await op.submit({ type: 'deleteIncome', incomeId: id, reviewed: reviewed(row) }, 'Ingreso anulado.')
    ) {
      setConfirmVoidId(null);
      if (editing?.id === id) setEditing(null);
    }
  }

  return (
    <section aria-label="Historial de ingresos">
      <FinanceHistory title="Historial de ingresos">
        <Notice operation={op} />
        {editing ? (
          <form className="account-form" onSubmit={saveEdit}>
            {editing.appliedCents !== null && !editing.isInitial && (
              <p className="account-muted">
                Para modificar el importe, desvinculá las cuotas desde el ingreso en Finanzas.
              </p>
            )}
            {editing.isInitial && (
              <p className="account-muted">
                Ingreso de la conciliación inicial: sólo se puede editar su descripción.
              </p>
            )}
            <div className="account-fields">
              <label>
                Descripción
                <input
                  required
                  disabled={op.busy}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              <label>
                Fecha efectiva de cobro
                <input
                  required
                  disabled={op.busy || editing.isInitial}
                  type="date"
                  max={editing.isInitial ? undefined : today()}
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                />
              </label>
              <label>
                Importe (ARS)
                <input
                  required
                  disabled={op.busy || editing.isInitial || editing.appliedCents !== null}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </div>
            <FormActions
              busy={op.busy}
              confirm="Guardar ingreso"
              onBack={() => {
                setEditing(null);
                op.reset();
              }}
            />
          </form>
        ) : newestFirst.length ? (
          <ul className="account-history">
            {newestFirst.map((income) => (
              <li key={income.id}>
                <span>
                  <strong>{income.description || 'Ingreso cobrado'}</strong>
                  {income.serviceId && services?.has(income.serviceId) && (
                    <small>{services.get(income.serviceId)}</small>
                  )}
                  <small>
                    {income.datePrecision === 'accumulated'
                      ? `Acumulado desde el primer pago del ${longDate(income.firstPaidOn ?? income.paidOn)}`
                      : `Cobrado el ${longDate(income.paidOn)}`}
                  </small>
                </span>
                <span>
                  {formatCents(income.amountCents)}
                  {confirmVoidId === income.id && income.appliedCents !== null && (
                    <small>
                      Se reabren las cuotas por {formatCents(income.appliedCents)} y se recalcula el reparto.
                    </small>
                  )}
                  <div className="account-inline-actions">
                    <button type="button" className="account-action-link" onClick={() => startEdit(income)}>
                      Editar
                    </button>
                    {!income.isInitial &&
                      (confirmVoidId === income.id ? (
                        <button
                          type="button"
                          disabled={op.busy}
                          className="account-action-link account-danger"
                          onClick={() => void voidIncome(income)}
                        >
                          Confirmar anulación
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={op.busy}
                          className="account-action-link account-danger"
                          onClick={() => {
                            op.reset();
                            setConfirmVoidId(income.id);
                          }}
                        >
                          Anular
                        </button>
                      ))}
                  </div>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="account-muted">Todavía no hay ingresos registrados.</p>
        )}
      </FinanceHistory>
    </section>
  );
}

function ClientDetail({
  customer,
  serviceId,
  installmentId,
  collection,
  projects,
  data,
  apply,
  onClose,
}: Shared & {
  customer: Customer;
  serviceId?: string;
  installmentId?: string;
  collection?: { paidOn: string; accountId: string };
  projects: Project[];
  onClose: () => void;
}) {
  const op = useOperation(apply);
  const services = data.services.filter((service) => service.customerId === customer.id);
  const initialService = serviceId ?? data.installments.find((item) => item.id === installmentId)?.serviceId;
  const [selection, setSelection] = useState<{ id?: string; installmentId?: string }>({
    id: initialService,
    installmentId,
  });
  const [invoice, viewInvoice] = useState<string>();
  const obligations = data.obligations?.filter((o) => o.customerId === customer.id) ?? [];
  const currentInvoice = obligations.find((o) => o.id === invoice);
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [customerName, setCustomerName] = useState(customer.name);
  const [confirmDeleteClient, setConfirmDeleteClient] = useState(false);
  const [addingService, setAddingService] = useState(false);
  const [svcProject, setSvcProject] = useState('none');
  const [svcMode, setSvcMode] = useState<BillingMode>('none');
  const [svcAmount, setSvcAmount] = useState('');
  const [svcPeriod, setSvcPeriod] = useState(today().slice(0, 7));
  const [svcDay, setSvcDay] = useState('10');
  const [svcDate, setSvcDate] = useState('');

  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const current = services.find((service) => service.id === selection.id);
  const incomes = data.incomes.filter((income) => income.customerId === customer.id);
  const labels = new Map(services.map((service) => [service.id, serviceName(service, projects)]));
  const usedProjects = new Set(services.map((s) => s.projectId).filter(Boolean));
  const availableProjects = projects.filter((p) => !usedProjects.has(p.id));

  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [selection.id]);

  function openService(id?: string) {
    moved.current = true;
    setSelection({ id });
  }

  async function saveCustomer(event: FormEvent) {
    event.preventDefault();
    const clean = customerName.trim();
    if (!clean) {
      op.setError('Ingresá el nombre del cliente.');
      return;
    }
    if (
      await op.submit(
        { type: 'updateCustomer', customerId: customer.id, name: clean },
        'Nombre del cliente actualizado.'
      )
    ) {
      setEditingCustomer(false);
    }
  }

  async function removeCustomer() {
    if (await op.submit({ type: 'deleteCustomer', customerId: customer.id }, 'Cliente eliminado.')) {
      onClose();
    }
  }

  async function createService(event: FormEvent) {
    event.preventDefault();
    const amountCents = svcMode === 'none' ? undefined : toCents(svcAmount);
    if (svcMode !== 'none' && amountCents === null) {
      op.setError('Ingresá un importe en pesos mayor que cero.');
      return;
    }
    const day = Number(svcDay);
    if (svcMode === 'monthly' && (!Number.isInteger(day) || day < 1 || day > 31)) {
      op.setError('El día de cobro debe estar entre 1 y 31.');
      return;
    }
    if (svcMode !== 'none' && !svcDate) {
      op.setError('Ingresá la fecha del primer vencimiento.');
      return;
    }
    if (
      await op.submit(
        {
          type: 'createService',
          id: uid(),
          customerId: customer.id,
          projectId: svcProject === 'none' ? null : svcProject,
          mode: svcMode,
          ...(svcMode !== 'none' ? { amountCents: amountCents ?? undefined, firstDueDate: svcDate } : {}),
          ...(svcMode === 'monthly' ? { firstPeriod: svcPeriod, billingDay: day } : {}),
        },
        'Servicio creado.'
      )
    ) {
      setAddingService(false);
      setSvcAmount('');
      setSvcDate('');
    }
  }

  if (current) {
    return (
      <div className="account-detail">
        <div className="account-subhead">
          <h3 tabIndex={-1} ref={heading}>
            {labels.get(current.id)}
          </h3>
          <button type="button" className="account-action-link" onClick={() => openService()}>
            Ver cliente
          </button>
        </div>
        <ServiceDetail
          key={current.id}
          service={current}
          projects={projects}
          allServices={services}
          installmentId={selection.installmentId}
          collection={selection.installmentId === installmentId ? collection : undefined}
          data={data}
          apply={apply}
          onDeleted={() => openService()}
        />
      </div>
    );
  }
  return (
    <div className="account-detail">
      <dl className="account-facts">
        <Fact label="Total cobrado">
          {formatCents(incomes.reduce((sum, income) => sum + income.amountCents, 0))}
        </Fact>
      </dl>
      {currentInvoice && (
        <SettlementDialog
          {...{ apply, data, projects }}
          obligation={currentInvoice}
          onClose={() => viewInvoice(undefined)}
        />
      )}
      {!!obligations.length && (
        <section>
          <h3>Cuentas por cobrar</h3>
          {obligations.map((o) => (
            <button className="pro-balance" key={o.id} onClick={() => viewInvoice(o.id)}>
              <span>
                {o.description}
                <small>{longDate(o.dueDate)}</small>
              </span>
              <strong>{o.remainingCents ? formatCents(o.remainingCents) : 'Saldada'}</strong>
            </button>
          ))}
        </section>
      )}
      <Notice operation={op} />
      {editingCustomer ? (
        <form className="account-form" onSubmit={saveCustomer}>
          <div className="account-fields">
            <label>
              Nombre del cliente
              <input
                required
                disabled={op.busy}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </label>
          </div>
          <FormActions
            busy={op.busy}
            confirm="Guardar nombre"
            onBack={() => {
              setEditingCustomer(false);
              op.reset();
            }}
          />
        </form>
      ) : confirmDeleteClient ? (
        <section className="account-pause">
          <p>Se eliminará el cliente junto con sus servicios y cuotas pendientes sin cobros.</p>
          <div className="account-action-row">
            <button
              type="button"
              className="button subtle"
              disabled={op.busy}
              onClick={() => setConfirmDeleteClient(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button primary"
              disabled={op.busy}
              onClick={() => void removeCustomer()}
            >
              Confirmar eliminación
            </button>
          </div>
        </section>
      ) : (
        <div className="account-action-row">
          <button
            type="button"
            className="button subtle"
            onClick={() => {
              op.reset();
              setCustomerName(customer.name);
              setEditingCustomer(true);
            }}
          >
            Editar cliente
          </button>
          {incomes.length === 0 && (
            <button
              type="button"
              className="button subtle dialog-danger"
              onClick={() => {
                op.reset();
                setConfirmDeleteClient(true);
              }}
            >
              Eliminar cliente
            </button>
          )}
        </div>
      )}
      <section>
        <div className="account-subhead">
          <h3 tabIndex={-1} ref={heading}>
            Servicios
          </h3>
          {!addingService && (
            <button
              type="button"
              className="account-action-link"
              onClick={() => {
                op.reset();
                setSvcProject('none');
                setSvcMode('none');
                setSvcAmount('');
                setSvcDate('');
                setAddingService(true);
              }}
            >
              + Nuevo servicio
            </button>
          )}
        </div>
        {addingService && (
          <form className="account-form" onSubmit={createService}>
            <div className="account-fields">
              <Select
                label="Proyecto asociado"
                value={svcProject}
                disabled={op.busy}
                options={[
                  { value: 'none', label: 'Sin proyecto' },
                  ...availableProjects.map((p) => ({ value: p.id, label: p.name })),
                ]}
                onValueChange={setSvcProject}
              />
              <Select
                label="Modalidad"
                value={svcMode}
                disabled={op.busy}
                options={[
                  { value: 'none', label: 'Sin cobro' },
                  { value: 'monthly', label: 'Mensual' },
                  { value: 'oneoff', label: 'Pago único' },
                ]}
                onValueChange={(value) => setSvcMode(value as BillingMode)}
              />
              {svcMode !== 'none' && (
                <>
                  <label>
                    Importe (ARS)
                    <input
                      required
                      disabled={op.busy}
                      inputMode="decimal"
                      placeholder="0,00"
                      value={svcAmount}
                      onChange={(e) => setSvcAmount(e.target.value)}
                    />
                  </label>
                  {svcMode === 'monthly' && (
                    <>
                      <label>
                        Primera cuota pendiente
                        <input
                          required
                          disabled={op.busy}
                          type="month"
                          value={svcPeriod}
                          onChange={(e) => setSvcPeriod(e.target.value)}
                        />
                      </label>
                      <label>
                        Día acordado
                        <input
                          required
                          disabled={op.busy}
                          type="number"
                          min={1}
                          max={31}
                          value={svcDay}
                          onChange={(e) => setSvcDay(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  <label>
                    {svcMode === 'monthly' ? 'Primer vencimiento' : 'Vencimiento del pago'}
                    <input
                      required
                      disabled={op.busy}
                      type="date"
                      value={svcDate}
                      onChange={(e) => setSvcDate(e.target.value)}
                    />
                  </label>
                </>
              )}
            </div>
            <FormActions
              busy={op.busy}
              confirm="Crear servicio"
              onBack={() => {
                setAddingService(false);
                op.reset();
              }}
            />
          </form>
        )}
        {services.length ? (
          <ul className="account-history">
            {services.map((service) => (
              <li key={service.id}>
                <span>
                  <strong>{labels.get(service.id)}</strong>
                  <small>
                    {serviceModes[service.mode]}
                    {service.paused ? ' · Pausado' : ''}
                  </small>
                  {service.nextDueDate && (
                    <small>
                      {dueWhen(service.nextDueDate)} · {longDate(service.nextDueDate)}
                    </small>
                  )}
                </span>
                <span>
                  {service.amountCents !== null && formatCents(service.amountCents)}
                  <button
                    className="account-action-link"
                    type="button"
                    aria-label={`Ver servicio de ${labels.get(service.id)} · ${serviceModes[service.mode]}`}
                    onClick={() => openService(service.id)}
                  >
                    Ver servicio
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="account-muted">Todavía no hay servicios asociados a este cliente.</p>
        )}
      </section>
      <IncomeHistory incomes={incomes} services={labels} apply={apply} />
    </div>
  );
}

function ServiceDetail({
  service,
  projects,
  allServices,
  installmentId,
  collection,
  data,
  apply,
  onDeleted,
}: Shared & {
  service: BillingService;
  projects: Project[];
  allServices: BillingService[];
  installmentId?: string;
  collection?: { paidOn: string; accountId: string };
  onDeleted: () => void;
}) {
  const op = useOperation(apply);
  const [partial, split] = useState<Installment>();
  const [selectedId, setSelectedId] = useState(installmentId ?? '');
  const [additional, setAdditional] = useState<Installment | null>(null);
  const [paidOn, setPaidOn] = useState(() => collection?.paidOn || today());
  const [requestedPause, setRequestedPause] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [editProject, setEditProject] = useState(service.projectId ?? 'none');
  const [editMode, setEditMode] = useState<BillingMode>(service.mode);
  const [editAmount, setEditAmount] = useState(
    service.amountCents ? centsInputValue(service.amountCents) : ''
  );
  const [editDay, setEditDay] = useState(String(service.billingDay ?? 10));
  const [editFromPeriod, setEditFromPeriod] = useState(today().slice(0, 7));
  const [editDueDate, setEditDueDate] = useState(service.firstDueDate ?? '');

  const own = data.installments.filter((item) => item.serviceId === service.id);
  const pending = own.filter((item) => !item.incomeId).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const paid = own.filter((item) => item.incomeId).sort((a, b) => b.period.localeCompare(a.period));
  const selected = pending.find((item) => item.id === selectedId);
  const followingPeriod = selected ? monthsAfter(selected.period + '-01', 1).slice(0, 7) : null;
  const following =
    service.mode === 'monthly'
      ? pending.find((item) => item.period === followingPeriod && !item.applications.length)
      : undefined;
  const secondChoice = additional ?? following;
  const additionalChanged =
    additional !== null &&
    (following?.id !== additional.id || following.amountCents !== additional.amountCents);
  const firstFuture = pending.findIndex((item) => item.dueDate > today());
  const upcoming = firstFuture >= 0 ? pending.slice(firstFuture + 1) : [];
  const visible = pending.slice(0, pending.length - upcoming.length);
  const incomes = data.incomes.filter((item) => item.serviceId === service.id);
  const [accountId, setAccountId] = useState(collection?.accountId || 'company:general');
  const [choice, setChoice] = useState('');
  const candidates = incomes.filter(
    (i) =>
      !i.isInitial &&
      i.appliedCents === null &&
      selected &&
      i.amountCents === selected.amountCents + (additional?.amountCents ?? 0)
  );
  const candidate = candidates.find((i) => 'income:' + i.id === choice);
  const review = (!choice && candidates.length > 0) || (choice.startsWith('income:') && !candidate);
  const total = incomes.reduce((sum, item) => sum + item.amountCents, 0);

  const otherUsedProjects = new Set(
    allServices.filter((s) => s.id !== service.id && s.projectId).map((s) => s.projectId!)
  );
  const projectOptions = [
    { value: 'none', label: 'Sin proyecto' },
    ...projects
      .filter((p) => !otherUsedProjects.has(p.id) || p.id === service.projectId)
      .map((p) => ({ value: p.id, label: p.name })),
  ];
  const currentMonth = today().slice(0, 7);
  const fromPeriodOptions = [
    ...new Set([
      currentMonth,
      ...pending.filter((item) => item.period >= currentMonth).map((item) => item.period),
    ]),
  ]
    .sort()
    .map((p) => ({ value: p, label: periodName(p) }));

  function startEdit() {
    op.reset();
    setRequestedPause(null);
    setConfirmDelete(false);
    setEditProject(service.projectId ?? 'none');
    setEditMode(service.mode);
    setEditAmount(service.amountCents ? centsInputValue(service.amountCents) : '');
    setEditDay(String(service.billingDay ?? 10));
    setEditFromPeriod(fromPeriodOptions[0]?.value ?? currentMonth);
    setEditDueDate(service.firstDueDate ?? today());
    setEditing(true);
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    const targetProject = editProject === 'none' ? null : editProject;
    const amountCents = editMode === 'none' ? null : toCents(editAmount);
    if (editMode !== 'none' && amountCents === null) {
      op.setError('Ingresá un importe en pesos mayor que cero.');
      return;
    }
    const day = Number(editDay);
    if (editMode === 'monthly' && (!Number.isInteger(day) || day < 1 || day > 31)) {
      op.setError('El día de cobro debe estar entre 1 y 31.');
      return;
    }
    if ((editMode === 'oneoff' || (editMode === 'monthly' && service.mode !== 'monthly')) && !editDueDate) {
      op.setError('Ingresá la fecha de vencimiento.');
      return;
    }
    if (targetProject !== service.projectId) {
      const linked = await op.submit(
        { type: 'setServiceProject', serviceId: service.id, projectId: targetProject },
        'Proyecto del servicio actualizado.'
      );
      if (!linked) return;
    }
    const updated = await op.submit(
      {
        type: 'updateService',
        serviceId: service.id,
        mode: editMode,
        amountCents,
        billingDay: editMode === 'monthly' ? day : null,
        fromPeriod: editMode === 'monthly' ? editFromPeriod : null,
        firstDueDate:
          editMode === 'oneoff' || (editMode === 'monthly' && service.mode !== 'monthly')
            ? editDueDate
            : null,
      },
      'Servicio actualizado.'
    );
    if (updated) setEditing(false);
  }

  async function removeService() {
    if (await op.submit({ type: 'deleteService', serviceId: service.id }, 'Servicio eliminado.')) {
      onDeleted();
    }
  }

  async function collect(event: FormEvent) {
    event.preventDefault();
    if (!selected || additionalChanged || review) return;
    const reason =
      service.mode === 'oneoff'
        ? 'el pago único'
        : additional
          ? `${periodName(selected.period)} y ${periodName(additional.period)}`
          : periodName(selected.period);
    if (
      await op.submit(
        {
          type: 'collect',
          installmentId: selected.id,
          expectedAmountCents: selected.amountCents + (additional?.amountCents ?? 0),
          paidOn: candidate?.paidOn ?? paidOn,
          ...(candidate
            ? { incomeId: candidate.id, accountId: candidate.accountId ?? undefined }
            : { accountId, confirmNew: choice === 'new' }),
          ...(additional ? { additionalInstallmentId: additional.id } : {}),
        },
        `${candidate ? 'Ingreso vinculado' : 'Cobro registrado'} el ${longDate(candidate?.paidOn ?? paidOn)} por ${reason}.`
      )
    )
      setSelectedId('');
  }
  async function pause() {
    if (requestedPause === null) return;
    const paused = requestedPause;
    if (
      await op.submit(
        { type: 'setPaused', serviceId: service.id, paused },
        paused ? 'Se pausaron los cobros futuros.' : 'Se retomaron los cobros mensuales.'
      )
    )
      setRequestedPause(null);
  }
  function choose(id: string) {
    op.reset();
    setSelectedId(id);
    setAdditional(null);
    setChoice('');
    setPaidOn(today());
    setRequestedPause(null);
    setEditing(false);
    setConfirmDelete(false);
  }
  function pendingRows(items: Installment[]) {
    return (
      <ul className="account-history">
        {items.map((item) => (
          <li key={item.id}>
            <span>
              <strong>{service.mode === 'oneoff' ? 'Pago único' : periodName(item.period)}</strong>
              <small>
                {longDate(item.dueDate)} · {dueWhen(item.dueDate)}
              </small>
            </span>
            <span>
              {formatCents(item.remainingCents)}
              {item.applications?.length ? ' · Parcial' : ''}
              <button
                className="account-action-link"
                aria-label={
                  service.mode === 'oneoff' ? 'Cobrar pago único' : `Cobrar ${periodName(item.period)}`
                }
                onClick={() => choose(item.id)}
              >
                Cobrar
              </button>
            </span>
          </li>
        ))}
      </ul>
    );
  }
  const monthly = service.mode === 'monthly';
  const paused = service.paused;
  const serviceFacts = (
    <dl className="account-facts">
      {service.amountCents !== null && (
        <Fact label={monthly ? 'Cuota mensual' : 'Importe del servicio'}>
          {formatCents(service.amountCents)}
        </Fact>
      )}
      {monthly && <Fact label="Día de cobro">{service.billingDay} de cada mes</Fact>}
      {monthly && <Fact label="Cobros mensuales">{paused ? 'Pausados' : 'Activos'}</Fact>}
      <Fact label="Total cobrado" confirmed={op.success?.type === 'collect'}>
        {formatCents(total)}
      </Fact>
      {service.firstPaidOn && <Fact label="Primer pago">{longDate(service.firstPaidOn)}</Fact>}
      {service.paidThrough && (
        <Fact label="Período confirmado al cargar">{periodName(service.paidThrough)}</Fact>
      )}
    </dl>
  );
  return (
    <div className="account-detail">
      <span className="account-kind due-payment">
        <Receipt size={17} aria-hidden="true" /> {serviceModes[service.mode]}
      </span>
      {!selected && serviceFacts}
      <Notice operation={op} />
      {partial && (
        <SettlementDialog
          {...{ data, apply, account: accountId, day: paidOn }}
          bill={partial}
          onClose={() => split(undefined)}
        />
      )}
      {selected ? (
        <form className="account-form" onSubmit={collect}>
          <div className="account-subhead charge-heading">
            <h3>{monthly ? 'Cuota de ' + periodName(selected.period) : 'Pago único'}</h3>
            <strong>{formatCents(selected.remainingCents)}</strong>
          </div>
          <p className="account-muted account-context">
            {longDate(selected.dueDate)} · {dueWhen(selected.dueDate)}
          </p>
          <details className="charge-service">
            <summary>Datos del servicio</summary>
            {serviceFacts}
          </details>
          <button className="text-link" type="button" onClick={() => split(selected)}>
            Abono parcial o varias cuotas
          </button>
          {!!selected.applications?.length ? (
            <>
              <p className="account-muted">
                Cobrado {formatCents(selected.amountCents - selected.remainingCents)} de{' '}
                {formatCents(selected.amountCents)}. Quedan {formatCents(selected.remainingCents)}.
              </p>
              {selected.applications.map((a) => (
                <p key={a.incomeId} className="account-muted">
                  {incomes.find((i) => i.id === a.incomeId)?.paidOn} · {formatCents(a.amountCents)}
                </p>
              ))}
              <button type="button" className="button subtle" onClick={() => choose('')}>
                Volver
              </button>
            </>
          ) : (
            <>
              <div className="account-fields">
                {(candidates.length > 0 || choice.startsWith('income:')) && (
                  <>
                    <Select
                      label="Aplicar cobro"
                      value={choice || 'choose'}
                      disabled={op.busy}
                      options={[
                        { value: 'choose', label: 'Revisar ingresos existentes' },
                        ...candidates.map((i) => ({
                          value: 'income:' + i.id,
                          label:
                            i.description +
                            ' · ' +
                            longDate(i.paidOn) +
                            ' · ' +
                            (data.accounts.find((a) => a.id === i.accountId)?.name ?? 'Sin cuenta'),
                        })),
                        { value: 'new', label: 'Registrar otro cobro' },
                      ]}
                      onValueChange={(v) => setChoice(v === 'choose' ? '' : v)}
                    />
                    <p className="account-muted">
                      {candidate
                        ? 'La cuota queda cubierta sin registrar otra entrada de dinero.'
                        : review
                          ? 'Elegí el ingreso existente o confirmá que es otro cobro.'
                          : 'Se registrará otro ingreso en la cuenta elegida.'}
                    </p>
                  </>
                )}
                {!candidate && (
                  <>
                    <Select
                      label="Cuenta de cobro"
                      options={accountOptions(data, company)}
                      value={accountId}
                      onValueChange={setAccountId}
                      disabled={op.busy}
                    />
                    <OpeningNote account={data.accounts.find((a) => a.id === accountId)} day={paidOn} />
                    <label>
                      Fecha de cobro
                      <input
                        type="date"
                        required
                        max={today()}
                        value={paidOn}
                        onChange={(e) => setPaidOn(e.target.value)}
                      />
                    </label>
                  </>
                )}
                {secondChoice && (
                  <label className="account-check">
                    <input
                      type="checkbox"
                      checked={additional !== null}
                      onChange={(e) => {
                        setChoice('');
                        setAdditional(e.target.checked ? (following ?? null) : null);
                      }}
                    />
                    Incluir también {periodName(secondChoice.period)}
                  </label>
                )}
                {additionalChanged && (
                  <p className="account-error" role="alert">
                    La segunda cuota cambió en otra ventana. Revisá el cobro o desmarcala para registrar sólo
                    la primera.
                  </p>
                )}
              </div>
              <dl className="account-facts">
                <Fact label={candidate ? 'Importe a vincular' : 'Total a cobrar'}>
                  {formatCents(selected.amountCents + (additional?.amountCents ?? 0))}
                </Fact>
              </dl>
              <FormActions
                busy={op.busy}
                disabled={additionalChanged || review}
                confirm={candidate ? 'Vincular ingreso' : monthly ? 'Marcar como cobrada' : 'Registrar cobro'}
                onBack={() => choose('')}
              />
            </>
          )}
        </form>
      ) : editing ? (
        <form className="account-form" onSubmit={saveEdit}>
          <div className="account-fields">
            <Select
              label="Proyecto asociado"
              value={editProject}
              disabled={op.busy}
              options={projectOptions}
              onValueChange={setEditProject}
            />
            <Select
              label="Modalidad"
              value={editMode}
              disabled={op.busy}
              options={[
                { value: 'monthly', label: 'Mensual' },
                { value: 'oneoff', label: 'Pago único' },
                { value: 'none', label: 'Sin cobro' },
              ]}
              onValueChange={(value) => setEditMode(value as BillingMode)}
            />
            {editMode !== 'none' && (
              <>
                <label>
                  {editMode === 'monthly' ? 'Cuota mensual (ARS)' : 'Importe del servicio (ARS)'}
                  <input
                    required
                    disabled={op.busy}
                    inputMode="decimal"
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                  />
                </label>
                {editMode === 'monthly' && (
                  <>
                    <label>
                      Día de cobro
                      <input
                        required
                        disabled={op.busy}
                        type="number"
                        min={1}
                        max={31}
                        value={editDay}
                        onChange={(e) => setEditDay(e.target.value)}
                      />
                    </label>
                    {service.mode === 'monthly' ? (
                      <Select
                        label="Aplicar cambios desde el período"
                        value={editFromPeriod}
                        disabled={op.busy}
                        options={fromPeriodOptions}
                        onValueChange={setEditFromPeriod}
                      />
                    ) : (
                      <>
                        <label>
                          Primera cuota pendiente
                          <input
                            required
                            disabled={op.busy}
                            type="month"
                            value={editFromPeriod}
                            onChange={(e) => setEditFromPeriod(e.target.value)}
                          />
                        </label>
                        <label>
                          Primer vencimiento
                          <input
                            required
                            disabled={op.busy}
                            type="date"
                            value={editDueDate}
                            onChange={(e) => setEditDueDate(e.target.value)}
                          />
                        </label>
                      </>
                    )}
                  </>
                )}
                {editMode === 'oneoff' && (
                  <label>
                    Vencimiento del pago
                    <input
                      required
                      disabled={op.busy}
                      type="date"
                      value={editDueDate}
                      onChange={(e) => setEditDueDate(e.target.value)}
                    />
                  </label>
                )}
              </>
            )}
          </div>
          <FormActions
            busy={op.busy}
            confirm="Guardar servicio"
            onBack={() => {
              setEditing(false);
              op.reset();
            }}
          />
        </form>
      ) : confirmDelete ? (
        <section className="account-pause">
          <p>Se eliminará este servicio y sus cuotas pendientes sin cobrar.</p>
          <div className="account-action-row">
            <button
              type="button"
              className="button subtle"
              disabled={op.busy}
              onClick={() => setConfirmDelete(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button primary"
              disabled={op.busy}
              onClick={() => void removeService()}
            >
              Confirmar eliminación
            </button>
          </div>
        </section>
      ) : (
        <>
          {monthly && requestedPause !== null ? (
            <section className="account-pause">
              <p>
                {!requestedPause
                  ? 'Los cobros se retomarán desde el próximo vencimiento acordado.'
                  : 'Se pausarán las cuotas futuras. Las cuotas que ya vencieron seguirán pendientes.'}
              </p>
              <div className="account-action-row">
                <button className="button subtle" disabled={op.busy} onClick={() => setRequestedPause(null)}>
                  Cancelar
                </button>
                <button className="button primary" disabled={op.busy} onClick={pause}>
                  {!requestedPause ? 'Confirmar reanudación' : 'Confirmar pausa'}
                </button>
              </div>
            </section>
          ) : (
            <div className="account-action-row">
              {monthly && (
                <button
                  className="button subtle"
                  onClick={() => {
                    op.reset();
                    setRequestedPause(!paused);
                  }}
                >
                  {paused ? 'Retomar cobros' : 'Pausar cobros'}
                </button>
              )}
              <button type="button" className="button subtle" onClick={startEdit}>
                Editar servicio
              </button>
              {incomes.length === 0 && (
                <button
                  type="button"
                  className="button subtle dialog-danger"
                  onClick={() => {
                    op.reset();
                    setConfirmDelete(true);
                  }}
                >
                  Eliminar servicio
                </button>
              )}
            </div>
          )}
          {(monthly || pending.length > 0) && (
            <section>
              <div className="account-subhead">
                <h3>{monthly ? 'Cuotas pendientes' : 'Pago pendiente'}</h3>
              </div>
              {!pending.length ? (
                <p className="account-muted">No hay cuotas pendientes.</p>
              ) : (
                pendingRows(visible)
              )}
              {upcoming.length > 0 && (
                <details className="account-future">
                  <summary>Cuotas futuras ({upcoming.length})</summary>
                  {pendingRows(upcoming)}
                </details>
              )}
            </section>
          )}
          {monthly && paid.length > 0 && (
            <section>
              <FinanceHistory title="Cuotas cobradas">
                <ul className="account-history">
                  {paid.map((item) => {
                    const income = incomes.find((entry) => entry.id === item.incomeId);
                    return (
                      <li key={item.id}>
                        <span>
                          <strong>{periodName(item.period)}</strong>
                          {item.applications?.length
                            ? item.applications.map((a) => {
                                const part = incomes.find((i) => i.id === a.incomeId);
                                return (
                                  part && (
                                    <small key={part.id}>
                                      {longDate(part.paidOn)} · {formatCents(a.amountCents)}
                                    </small>
                                  )
                                );
                              })
                            : income && (
                                <small>
                                  {income.datePrecision === 'accumulated'
                                    ? 'Incluida en el acumulado inicial'
                                    : 'Cobro del ' + longDate(income.paidOn)}
                                </small>
                              )}
                        </span>
                        <span>{formatCents(item.amountCents)}</span>
                      </li>
                    );
                  })}
                </ul>
              </FinanceHistory>
            </section>
          )}
          <IncomeHistory incomes={incomes} apply={apply} />
        </>
      )}
    </div>
  );
}

function DomainDetail({
  data,
  domain,
  projects,
  apply,
  onClose,
}: {
  data: FinanceData;
  domain: Domain;
  projects: Project[];
  apply: ApplyFinance;
  onClose: () => void;
}) {
  const op = useOperation(apply);
  const options = useProfile()?.options;
  const commercial = !!options?.finance && options.billing;
  const [charge, setCharge] = useState(false);
  const [payer, setPayer] = useState('');
  const [renewing, setRenewing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [domainName, setDomainName] = useState(domain.name);
  const [projectChoice, setProjectChoice] = useState(domain.projectId ?? 'none');
  const [tracking, setTracking] = useState<DomainTracking>(domain);
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [nextDate, setNextDate] = useState('');
  const [originalDate, setOriginalDate] = useState('');
  function start() {
    if (!domain.dueDate || domain.clientPays) return;
    op.reset();
    const previousPayer = inheritedPayer(data, company);
    setCharge(commercial && !!previousPayer);
    setPayer(previousPayer);
    setOriginalDate(domain.dueDate);
    const cycle = domain.periodMonths ?? 12;
    setMonths(String(cycle));
    setPaidOn(today());
    setNextDate(monthsAfter(domain.dueDate, cycle));
    setAmount('');
    setRenewing(true);
  }
  function editTracking() {
    op.reset();
    setConfirmDelete(false);
    setDomainName(domain.name);
    setProjectChoice(domain.projectId ?? 'none');
    setTracking({
      dueDate: domain.dueDate,
      periodMonths: domain.periodMonths,
      clientPays: domain.clientPays,
    });
    setEditing(true);
  }
  async function saveTracking(e: FormEvent) {
    e.preventDefault();
    if (
      await op.submit(
        {
          type: 'updateDomain',
          domainId: domain.id,
          name: domainName.trim(),
          projectId: projectChoice === 'none' ? null : projectChoice,
          ...tracking,
        },
        'Seguimiento del dominio actualizado.'
      )
    )
      setEditing(false);
  }
  async function removeDomain() {
    if (await op.submit({ type: 'deleteDomain', domainId: domain.id }, 'Dominio eliminado.')) {
      onClose();
    }
  }
  function period(value: string) {
    setMonths(value);
    const count = Number(value);
    if (Number.isInteger(count) && count > 0 && count <= 1200) setNextDate(monthsAfter(originalDate, count));
  }
  async function renew(e: FormEvent) {
    e.preventDefault();
    if (!charge || !commercial) {
      if (nextDate <= originalDate) {
        op.setError('La próxima fecha debe ser posterior al vencimiento anterior.');
        return;
      }
      if (
        await op.submit(
          {
            type: 'updateDomainTracking',
            domainId: domain.id,
            expectedDueDate: originalDate,
            dueDate: nextDate,
            periodMonths: Number(months),
            clientPays: false,
          },
          'Vencimiento actualizado sin registrar un gasto.'
        )
      )
        setRenewing(false);
      return;
    }
    const cents = toCents(amount);
    if (cents === null) {
      op.setError('Ingresá un importe en pesos mayor que cero, con hasta dos decimales.');
      return;
    }
    if (nextDate <= originalDate) {
      op.setError('La próxima fecha debe ser posterior al vencimiento anterior.');
      return;
    }
    if (
      await op.submit(
        {
          type: 'renew',
          domainId: domain.id,
          payer: payer.trim(),
          dueDate: originalDate,
          nextDate,
          periodMonths: Number(months),
          paidOn,
          amountCents: cents,
        },
        `Renovación registrada. El próximo vencimiento es el ${longDate(nextDate)}.`
      )
    )
      setRenewing(false);
  }
  return (
    <div className="account-detail">
      <span className="account-kind due-domain">
        <Globe2 size={17} aria-hidden="true" /> Dominio
      </span>
      <div className="domain-deadline">
        <span>Vencimiento</span>
        <strong data-confirmed={op.success?.type === 'renew' || undefined}>
          {domain.dueDate ? longDate(domain.dueDate) : 'Sin fecha'}
        </strong>
        {domain.dueDate && !domain.clientPays && <span>{dueWhen(domain.dueDate)}</span>}
      </div>
      <dl className="account-facts domain-tracking-facts">
        <Fact label="Proyecto">{domainProjectName(domain, projects)}</Fact>
        <Fact label="Renovación a cargo de">
          {domain.clientPays ? 'El cliente' : options?.billing ? 'La empresa' : 'A mi cargo'}
        </Fact>
        {domain.periodMonths && <Fact label="Período">{domain.periodMonths} meses</Fact>}
      </dl>
      <Notice operation={op} />
      {editing ? (
        <form className="account-form" onSubmit={saveTracking}>
          <div className="account-fields">
            <label>
              Nombre del dominio
              <input
                required
                maxLength={253}
                autoCapitalize="none"
                disabled={op.busy}
                value={domainName}
                onChange={(e) => setDomainName(e.target.value)}
              />
            </label>
            <Select
              label="Proyecto asociado"
              value={projectChoice}
              disabled={op.busy}
              options={[
                { value: 'none', label: 'Sin proyecto' },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onValueChange={setProjectChoice}
            />
          </div>
          <DomainTrackingFields tracking={tracking} onChange={setTracking} disabled={op.busy} />
          <FormActions
            busy={op.busy}
            confirm="Guardar seguimiento"
            onBack={() => {
              setEditing(false);
              op.reset();
            }}
          />
        </form>
      ) : renewing ? (
        <form className="account-form" onSubmit={renew}>
          <div className="account-fields">
            {commercial && (
              <label className="account-check">
                <input
                  type="checkbox"
                  checked={charge}
                  disabled={op.busy}
                  onChange={(e) => setCharge(e.target.checked)}
                />
                Registrar adelanto en Empresa
              </label>
            )}
            {commercial && charge && (
              <div className="account-fields renewal-advance">
                <ContributorField data={data} scope={company} value={payer} onChange={setPayer} />
                <label>
                  Importe pagado (ARS)
                  <input
                    required
                    inputMode="decimal"
                    placeholder="0,00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <label>
                  Fecha de pago
                  <input
                    required
                    type="date"
                    max={today()}
                    value={paidOn}
                    onChange={(e) => setPaidOn(e.target.value)}
                  />
                </label>
              </div>
            )}
            <label>
              Período renovado (meses)
              <input
                required
                type="number"
                min="1"
                max="1200"
                step="1"
                value={months}
                onChange={(e) => period(e.target.value)}
              />
            </label>
            <label>
              Próximo vencimiento
              <input
                required
                type="date"
                min={localDate(new Date(fromISO(originalDate).getTime() + 86400000))}
                value={nextDate}
                onChange={(e) => setNextDate(e.target.value)}
              />
            </label>
            <p className="account-muted">
              {commercial && charge
                ? 'El adelanto se recupera según la regla de Empresa. No se debita una cuenta.'
                : 'Solo se actualiza el próximo vencimiento. No se registra ningún gasto.'}
            </p>
          </div>
          <FormActions
            busy={op.busy}
            confirm="Confirmar renovación"
            onBack={() => {
              setRenewing(false);
              op.reset();
            }}
          />
        </form>
      ) : confirmDelete ? (
        <section className="account-pause">
          <p>Se eliminará el dominio del seguimiento.</p>
          <div className="account-action-row">
            <button
              type="button"
              className="button subtle"
              disabled={op.busy}
              onClick={() => setConfirmDelete(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button primary"
              disabled={op.busy}
              onClick={() => void removeDomain()}
            >
              Confirmar eliminación
            </button>
          </div>
        </section>
      ) : (
        <div className="account-action-row">
          {domain.dueDate && !domain.clientPays && (
            <button className="button primary" onClick={start}>
              Marcar como renovado
            </button>
          )}
          <button className="button subtle" onClick={editTracking}>
            Editar seguimiento
          </button>
          <button
            type="button"
            className="button subtle dialog-danger"
            onClick={() => {
              op.reset();
              setConfirmDelete(true);
            }}
          >
            Eliminar dominio
          </button>
        </div>
      )}
    </div>
  );
}

function SubscriptionDetail({
  subscription: plan,
  paymentId,
  data,
  apply,
  onClose,
}: Shared & { subscription: Subscription; paymentId?: string; onClose: () => void }) {
  const op = useOperation(apply);
  const [mode, setMode] = useState<'view' | 'pay' | 'stop' | 'edit' | 'delete'>('view');
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [originalDate, setOriginalDate] = useState(plan.dueDate);
  const [accountId, setAccountId] = useState('personal:general');

  const [editName, setEditName] = useState(plan.name);
  const [editCurrency, setEditCurrency] = useState<'ARS' | 'USD'>(plan.currency);
  const [editPrice, setEditPrice] = useState(centsInputValue(plan.priceCents));
  const [editDueDate, setEditDueDate] = useState(plan.dueDate);
  const [editBillingDay, setEditBillingDay] = useState(String(plan.billingDay));
  const [editActive, setEditActive] = useState(plan.active);

  const [editingPayment, setEditingPayment] = useState<PersonalPayment | null>(
    () => data.personalPayments.find((p) => p.subscriptionId === plan.id && p.id === paymentId) ?? null
  );
  const [payEditDate, setPayEditDate] = useState(editingPayment?.paidOn ?? '');
  const [payEditAmount, setPayEditAmount] = useState(
    editingPayment ? centsInputValue(editingPayment.amountCents) : ''
  );
  const [confirmDeletePayment, setConfirmDeletePayment] = useState<string | null>(null);

  const payments = data.personalPayments
    .filter((item) => item.subscriptionId === plan.id)
    .sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.dueDate.localeCompare(a.dueDate));
  const last = payments[0];
  const due = plan.dueDate <= today();

  async function pay(e: FormEvent) {
    e.preventDefault();
    const cents = toCents(amount);
    if (cents === null) {
      op.setError('Ingresá el importe final del resumen en pesos, con hasta dos decimales.');
      return;
    }
    if (
      await op.submit(
        {
          type: 'paySubscription',
          accountId,
          subscriptionId: plan.id,
          dueDate: originalDate,
          paidOn,
          amountCents: cents,
        },
        `Pago personal registrado el ${longDate(paidOn)} por ${formatCents(cents)}.`
      )
    )
      setMode('view');
  }

  async function stop() {
    if (
      await op.submit(
        {
          type: 'stopSubscription',
          subscriptionId: plan.id,
          dueDate: originalDate,
        },
        'Se detuvo el seguimiento de la suscripción.'
      )
    )
      setMode('view');
  }

  async function reactivate() {
    await op.submit(
      {
        type: 'updateSubscription',
        subscriptionId: plan.id,
        name: plan.name,
        currency: plan.currency,
        priceCents: plan.priceCents,
        dueDate: plan.dueDate,
        billingDay: plan.billingDay,
        active: true,
      },
      'Seguimiento reactivado.'
    );
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    const clean = editName.trim();
    if (!clean) {
      op.setError('Ingresá el nombre de la suscripción.');
      return;
    }
    const priceCents = toCents(editPrice);
    if (priceCents === null) {
      op.setError('Ingresá un precio mayor que cero.');
      return;
    }
    const day = Number(editBillingDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      op.setError('El día de renovación debe estar entre 1 y 31.');
      return;
    }
    if (
      await op.submit(
        {
          type: 'updateSubscription',
          subscriptionId: plan.id,
          name: clean,
          currency: editCurrency,
          priceCents,
          dueDate: editDueDate,
          billingDay: day,
          active: editActive,
        },
        'Suscripción actualizada.'
      )
    )
      setMode('view');
  }

  async function removeSubscription() {
    if (await op.submit({ type: 'deleteSubscription', subscriptionId: plan.id }, 'Suscripción eliminada.'))
      onClose();
  }

  async function savePaymentEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingPayment) return;
    const cents = toCents(payEditAmount);
    if (cents === null) {
      op.setError('Ingresá un importe en pesos mayor que cero.');
      return;
    }
    if (
      await op.submit(
        {
          type: 'updatePersonalPayment',
          paymentId: editingPayment.id,
          reviewed: reviewed(editingPayment),
          paidOn: payEditDate,
          amountCents: cents,
        },
        'Pago actualizado.'
      )
    )
      setEditingPayment(null);
  }

  async function removePayment(row: PersonalPayment) {
    if (
      await op.submit(
        { type: 'deletePersonalPayment', paymentId: row.id, reviewed: reviewed(row) },
        'Pago eliminado.'
      )
    )
      setConfirmDeletePayment(null);
  }

  function choose(next: typeof mode) {
    op.reset();
    setMode(next);
    setOriginalDate(plan.dueDate);
    setPaidOn(today());
    setAmount('');
    setEditingPayment(null);
    setConfirmDeletePayment(null);
    if (next === 'edit') {
      setEditName(plan.name);
      setEditCurrency(plan.currency);
      setEditPrice(centsInputValue(plan.priceCents));
      setEditDueDate(plan.dueDate);
      setEditBillingDay(String(plan.billingDay));
      setEditActive(plan.active);
    }
  }

  return (
    <div className="account-detail">
      <span className="account-kind due-subscription">
        <Monitor size={17} aria-hidden="true" /> Suscripción personal
      </span>
      <dl className="account-facts">
        <Fact label="Precio del plan">{formatCents(plan.priceCents, plan.currency)}</Fact>
        {last && (
          <Fact label="Último débito en pesos" confirmed={op.success?.type === 'paySubscription'}>
            {formatCents(last.amountCents)}
          </Fact>
        )}
        <Fact label="Seguimiento">{plan.active ? 'Activo' : 'Detenido'}</Fact>
        {plan.active && (
          <Fact label={due ? 'Débito pendiente de comprobar' : 'Próxima renovación'}>
            {longDate(plan.dueDate)}
          </Fact>
        )}
      </dl>
      <Notice operation={op} />
      {mode === 'pay' ? (
        <form className="account-form" onSubmit={pay}>
          <div className="account-fields">
            <Select
              label="Cuenta de débito"
              value={accountId}
              options={accountOptions(data, { spaceId: 'personal', currency: 'ARS' })}
              onValueChange={setAccountId}
              disabled={op.busy}
            />
            <OpeningNote account={data.accounts.find((a) => a.id === accountId)} day={paidOn} />
            <label>
              Importe final en pesos (ARS)
              <input
                required
                inputMode="decimal"
                placeholder="0,00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label>
              Fecha del débito
              <input
                required
                type="date"
                max={today()}
                value={paidOn}
                onChange={(e) => setPaidOn(e.target.value)}
              />
            </label>
          </div>
          <FormActions busy={op.busy} confirm="Registrar pago" onBack={() => choose('view')} />
        </form>
      ) : mode === 'edit' ? (
        <form className="account-form" onSubmit={saveEdit}>
          <div className="account-fields">
            <label>
              Nombre del servicio
              <input
                required
                disabled={op.busy}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </label>
            <Select
              label="Moneda"
              value={editCurrency}
              disabled={op.busy}
              options={[
                { value: 'ARS', label: 'Pesos (ARS)' },
                { value: 'USD', label: 'Dólares (USD)' },
              ]}
              onValueChange={(value) => setEditCurrency(value as 'ARS' | 'USD')}
            />
            <label>
              Precio del plan ({editCurrency})
              <input
                required
                disabled={op.busy}
                inputMode="decimal"
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
              />
            </label>
            <label>
              Próximo vencimiento
              <input
                required
                disabled={op.busy}
                type="date"
                value={editDueDate}
                onChange={(e) => setEditDueDate(e.target.value)}
              />
            </label>
            <label>
              Día de renovación mensual
              <input
                required
                disabled={op.busy}
                type="number"
                min={1}
                max={31}
                value={editBillingDay}
                onChange={(e) => setEditBillingDay(e.target.value)}
              />
            </label>
            <label className="account-check">
              <input
                type="checkbox"
                disabled={op.busy}
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
              />
              Seguimiento activo
            </label>
          </div>
          <FormActions busy={op.busy} confirm="Guardar suscripción" onBack={() => choose('view')} />
        </form>
      ) : mode === 'stop' ? (
        <div className="account-pause">
          <p>
            Si ya cancelaste el servicio con el proveedor, podés quitar sus próximos avisos y conservar el
            historial de pagos.
          </p>
          <div className="account-action-row">
            <button type="button" disabled={op.busy} className="button subtle" onClick={() => choose('view')}>
              Volver
            </button>
            <button type="button" disabled={op.busy} className="button primary" onClick={stop}>
              Confirmar baja del seguimiento
            </button>
          </div>
        </div>
      ) : mode === 'delete' ? (
        <div className="account-pause">
          <p>Se eliminará esta suscripción personal sin débitos registrados.</p>
          <div className="account-action-row">
            <button type="button" disabled={op.busy} className="button subtle" onClick={() => choose('view')}>
              Cancelar
            </button>
            <button
              type="button"
              disabled={op.busy}
              className="button primary"
              onClick={() => void removeSubscription()}
            >
              Confirmar eliminación
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="account-action-row">
            {plan.active ? (
              <>
                <button className="button primary" onClick={() => choose('pay')}>
                  Confirmar débito
                </button>
                <button className="button subtle" onClick={() => choose('stop')}>
                  Dejar de seguir
                </button>
              </>
            ) : (
              <button
                type="button"
                className="button primary"
                disabled={op.busy}
                onClick={() => void reactivate()}
              >
                Volver a seguir
              </button>
            )}
            <button type="button" className="button subtle" onClick={() => choose('edit')}>
              Editar suscripción
            </button>
            {payments.length === 0 && (
              <button type="button" className="button subtle dialog-danger" onClick={() => choose('delete')}>
                Eliminar suscripción
              </button>
            )}
          </div>
          {editingPayment ? (
            <form className="account-form" onSubmit={savePaymentEdit}>
              <div className="account-subhead">
                <h3>Editar débito del {longDate(editingPayment.dueDate)}</h3>
              </div>
              <div className="account-fields">
                <label>
                  Importe en pesos (ARS)
                  <input
                    required
                    disabled={op.busy}
                    inputMode="decimal"
                    value={payEditAmount}
                    autoFocus={paymentId === editingPayment.id}
                    onChange={(e) => setPayEditAmount(e.target.value)}
                  />
                </label>
                <label>
                  Fecha del débito
                  <input
                    required
                    disabled={op.busy}
                    type="date"
                    max={today()}
                    value={payEditDate}
                    onChange={(e) => setPayEditDate(e.target.value)}
                  />
                </label>
              </div>
              <FormActions
                busy={op.busy}
                confirm="Guardar pago"
                onBack={() => {
                  setEditingPayment(null);
                  op.reset();
                }}
              />
            </form>
          ) : (
            payments.length > 0 && (
              <section>
                <FinanceHistory title="Pagos confirmados">
                  <ul className="account-history">
                    {payments.map((item) => (
                      <li key={item.id}>
                        <span>
                          <strong>{longDate(item.paidOn)}</strong>
                          <small>Vencimiento del {longDate(item.dueDate)}</small>
                          {item.priceCents && item.priceCurrency && (
                            <small>
                              Precio confirmado · {formatCents(item.priceCents, item.priceCurrency)}
                            </small>
                          )}
                          {confirmDeletePayment === item.id && (
                            <small>
                              Se revierte el pago y se recupera este vencimiento si es el último del ciclo.
                            </small>
                          )}
                        </span>
                        <span>
                          {formatCents(item.amountCents)}
                          <div className="account-inline-actions">
                            <button
                              type="button"
                              className="account-action-link"
                              onClick={() => {
                                op.reset();
                                setConfirmDeletePayment(null);
                                setEditingPayment(item);
                                setPayEditDate(item.paidOn);
                                setPayEditAmount(centsInputValue(item.amountCents));
                              }}
                            >
                              Editar
                            </button>
                            {confirmDeletePayment === item.id ? (
                              <button
                                type="button"
                                disabled={op.busy}
                                className="account-action-link account-danger"
                                onClick={() => void removePayment(item)}
                              >
                                Confirmar
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={op.busy}
                                className="account-action-link account-danger"
                                onClick={() => {
                                  op.reset();
                                  setConfirmDeletePayment(item.id);
                                }}
                              >
                                Eliminar
                              </button>
                            )}
                          </div>
                        </span>
                      </li>
                    ))}
                  </ul>
                </FinanceHistory>
              </section>
            )
          )}
        </>
      )}
    </div>
  );
}

export function DueDetail({
  target,
  data,
  apply,
  projects,
  onClose,
}: Shared & { target: FinanceTarget; projects: Project[]; onClose: () => void }) {
  if (target.kind === 'plan') {
    const plan = data.plans.find((p) => p.id === target.id);
    return plan ? (
      <PlanDialog
        key={plan.id}
        scope={plan}
        month={data.asOf.slice(0, 7)}
        {...{ data, target, apply, onClose }}
      />
    ) : null;
  }
  if (target.kind === 'obligation') {
    const obligation = data.obligations.find((o) => o.id === target.id);
    return obligation ? (
      <SettlementDialog {...{ data, obligation, projects, apply, onClose }} />
    ) : (
      <Dialog title="Detalle del vencimiento" onClose={onClose}>
        <p>La obligación ya no existe.</p>
      </Dialog>
    );
  }
  const record =
    target.kind === 'customer'
      ? data.customers.find((c) => c.id === target.id)
      : target.kind === 'domain'
        ? data.domains.find((d) => d.id === target.id)
        : data.subscriptions.find((s) => s.id === target.id);
  if (!record)
    return (
      <Dialog title="Detalle del vencimiento" onClose={onClose}>
        <p>No se encontró este registro.</p>
      </Dialog>
    );
  return (
    <Dialog title={record.name} onClose={onClose}>
      {target.kind === 'customer' ? (
        <ClientDetail
          key={JSON.stringify([target.id, target.serviceId, target.installmentId])}
          data={data}
          customer={record as Customer}
          serviceId={target.serviceId}
          projects={projects}
          installmentId={target.installmentId}
          collection={target.collection}
          apply={apply}
          onClose={onClose}
        />
      ) : target.kind === 'domain' ? (
        <DomainDetail
          key={target.id}
          data={data}
          domain={record as Domain}
          projects={projects}
          apply={apply}
          onClose={onClose}
        />
      ) : (
        <SubscriptionDetail
          key={JSON.stringify([target.id, target.paymentId])}
          paymentId={target.paymentId}
          subscription={record as Subscription}
          data={data}
          apply={apply}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}
