import { useRef, useState, type FormEvent } from 'react';
import { useProfile } from './localProfile';
import { Dialog, DialogDismiss } from './Dialog';
import { Select } from './Select';
import { localDate, uid, type Project } from './model';
import type { ApplyFinance, BillingMode, DomainTracking, FinanceData } from './finance';
import { DomainTrackingFields } from './DomainTrackingFields';
import { formatCents, toCents } from './financeView';

type Props = { projectId: string; data: FinanceData; apply: ApplyFinance; onClose: () => void };
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function LinkClient({ projectId, data, apply, onClose }: Props) {
  const billing = useProfile()?.options.billing;
  const linked = new Set(data.services.filter((s) => s.projectId === projectId).map((s) => s.customerId));
  const available = data.services.filter(
    (s) => !s.projectId && !linked.has(s.customerId) && (billing || s.mode === 'none')
  );
  const [method, setMethod] = useState(available.length ? 'existing' : 'new');
  const [service, setService] = useState(available[0]?.id ?? '');
  const [customer, setCustomer] = useState('new');
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'monthly' | 'oneoff' | 'none'>('none');
  const [amount, setAmount] = useState('');
  const [period, setPeriod] = useState(localDate(new Date()).slice(0, 7));
  const [date, setDate] = useState('');
  const [day, setDay] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const customerId = useRef(uid()),
    serviceId = useRef(uid()),
    created = useRef(false),
    lock = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (
        !billing &&
        (mode !== 'none' || (method === 'existing' && !available.some((s) => s.id === service)))
      )
        throw new Error('Volvé a mostrar Cobros y servicios para asociar este servicio.');
      if (method === 'existing') {
        if (!service) throw new Error('Elegí el servicio que querés asociar.');
        await apply({ type: 'associateService', serviceId: service, projectId });
      } else {
        if (
          mode !== 'none' &&
          (!Number.isFinite(Number(amount)) ||
            Number(amount) <= 0 ||
            Math.abs(Number(amount) * 100 - Math.round(Number(amount) * 100)) > 0.0001)
        )
          throw new Error('Ingresá un importe positivo con hasta dos decimales.');
        if (customer === 'new' && !created.current) {
          if (!name.trim()) throw new Error('Ingresá el nombre del cliente.');
          await apply({ type: 'createCustomer', id: customerId.current, name: name.trim() });
          created.current = true;
        }
        await apply({
          type: 'createService',
          id: serviceId.current,
          customerId: customer === 'new' ? customerId.current : customer,
          projectId,
          mode,
          ...(mode !== 'none' ? { amountCents: Math.round(Number(amount) * 100), firstDueDate: date } : {}),
          ...(mode === 'monthly' ? { firstPeriod: period, billingDay: day } : {}),
        });
      }
      onClose();
    } catch (err) {
      setError(message(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog title="Asociar cliente" locked={busy} onClose={onClose}>
      <form className="create-form" onSubmit={(e) => void submit(e)} aria-busy={busy}>
        {(billing || available.length > 0) && (
          <>
            <label>Cómo asociarlo</label>
            <Select
              label="Cómo asociar cliente"
              value={method}
              options={[
                ...(available.length
                  ? [
                      {
                        value: 'existing',
                        label: billing
                          ? 'Traer un servicio y su historial'
                          : 'Vincular un contacto existente',
                      },
                    ]
                  : []),
                { value: 'new', label: billing ? 'Definir un servicio nuevo' : 'Asociar un cliente' },
              ]}
              onValueChange={setMethod}
              disabled={busy}
            />
          </>
        )}
        {method === 'existing' ? (
          <>
            <label>{billing ? 'Servicio sin proyecto' : 'Cliente sin proyecto'}</label>
            <Select
              label="Servicio sin proyecto"
              value={service}
              options={available.map((s) => ({
                value: s.id,
                label:
                  (data.customers.find((c) => c.id === s.customerId)?.name ?? 'Cliente') +
                  (s.amountCents ? ' · ' + formatCents(s.amountCents) : '') +
                  (s.paused ? ' · en pausa' : ''),
              }))}
              onValueChange={setService}
              disabled={busy}
            />
            {billing && (
              <p className="dialog-description">Se conservan los pagos, las cuotas y sus fechas.</p>
            )}
          </>
        ) : (
          <>
            <label>Cliente</label>
            <Select
              label={billing ? 'Cliente del servicio' : 'Cliente'}
              value={customer}
              options={[
                { value: 'new', label: 'Crear un cliente…' },
                ...data.customers
                  .filter((c) => !linked.has(c.id))
                  .map((c) => ({ value: c.id, label: c.name })),
              ]}
              onValueChange={setCustomer}
              disabled={busy || created.current}
            />
            {customer === 'new' && (
              <>
                <label htmlFor="new-customer-name">Nombre del cliente</label>
                <input
                  id="new-customer-name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={busy || created.current}
                />
              </>
            )}
            {billing && (
              <>
                <label>Modalidad</label>
                <Select
                  label="Modalidad del servicio"
                  value={mode}
                  options={[
                    { value: 'none', label: 'Sin cobro' },
                    { value: 'monthly', label: 'Mensual' },
                    { value: 'oneoff', label: 'Pago único' },
                  ]}
                  onValueChange={setMode}
                  disabled={busy}
                />
              </>
            )}
            {billing && mode !== 'none' && (
              <>
                <label htmlFor="service-amount">Importe (ARS)</label>
                <input
                  id="service-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  disabled={busy}
                />
                {mode === 'monthly' && (
                  <div className="form-columns">
                    <label>
                      Primera cuota pendiente
                      <input
                        type="month"
                        required
                        value={period}
                        onChange={(e) => setPeriod(e.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <label>
                      Día acordado
                      <input
                        type="number"
                        min={1}
                        max={31}
                        required
                        value={day}
                        onChange={(e) => setDay(e.target.valueAsNumber)}
                        disabled={busy}
                      />
                    </label>
                  </div>
                )}
                <label htmlFor="first-service-date">
                  {mode === 'monthly' ? 'Primer vencimiento' : 'Vencimiento del pago'}
                </label>
                <input
                  id="first-service-date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={busy}
                />
                <p className="dialog-description">El importe queda pendiente hasta que confirmes el cobro.</p>
              </>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer className="dialog-actions">
          <DialogDismiss disabled={busy} />
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? 'Guardando…' : 'Asociar cliente'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function LinkDomain({ projectId, data, apply, onClose }: Props) {
  const available = data.domains.filter((d) => !d.projectId);
  const [choice, setChoice] = useState('new');
  const [name, setName] = useState('');
  const [tracking, setTracking] = useState<DomainTracking>({
    dueDate: '',
    periodMonths: 12,
    clientPays: false,
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const id = useRef(uid()),
    lock = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await apply(
        choice === 'new'
          ? {
              type: 'createDomain',
              id: id.current,
              name: name.trim(),
              ...tracking,
              projectId,
            }
          : { type: 'associateDomain', domainId: choice, projectId }
      );
      onClose();
    } catch (err) {
      setError(message(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog title="Asociar dominio" locked={busy} onClose={onClose}>
      <form className="create-form" onSubmit={(e) => void submit(e)} aria-busy={busy}>
        <label>Dominio</label>
        <Select
          label="Dominio del proyecto"
          value={choice}
          options={[
            { value: 'new', label: 'Registrar un dominio…' },
            ...available.map((d) => ({ value: d.id, label: d.name })),
          ]}
          onValueChange={setChoice}
          disabled={busy}
        />
        {choice === 'new' && (
          <>
            <label htmlFor="domain-name">Nombre del dominio</label>
            <input
              id="domain-name"
              required
              maxLength={253}
              autoCapitalize="none"
              placeholder="ejemplo.com"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
            />
            <DomainTrackingFields tracking={tracking} onChange={setTracking} disabled={busy} />
          </>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer className="dialog-actions">
          <DialogDismiss disabled={busy} />
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? 'Guardando…' : 'Asociar dominio'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function StandaloneClientDialog({
  projects,
  apply,
  onClose,
}: {
  projects: Project[];
  apply: ApplyFinance;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const billing = useProfile()?.options.billing;
  const [withService, setWithService] = useState<'none' | 'create'>('none');
  const [projectChoice, setProjectChoice] = useState('none');
  const [mode, setMode] = useState<BillingMode>('monthly');
  const [amount, setAmount] = useState('');
  const [period, setPeriod] = useState(localDate(new Date()).slice(0, 7));
  const [day, setDay] = useState('10');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const customerId = useRef(uid());
  const serviceId = useRef(uid());
  const createdCustomer = useRef(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!billing && withService === 'create')
      return setError('Volvé a mostrar Cobros y servicios para continuar.');
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Ingresá el nombre del cliente.');
      return;
    }
    let amountCents: number | null = null;
    if (withService === 'create' && mode !== 'none') {
      amountCents = toCents(amount);
      if (amountCents === null) {
        setError('Ingresá un importe en pesos mayor que cero.');
        return;
      }
      if (!date) {
        setError('Ingresá la fecha de vencimiento.');
        return;
      }
      const parsedDay = Number(day);
      if (mode === 'monthly' && (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 31)) {
        setError('El día de cobro debe estar entre 1 y 31.');
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      if (!createdCustomer.current) {
        await apply({ type: 'createCustomer', id: customerId.current, name: cleanName });
        createdCustomer.current = true;
      }
      if (withService === 'create') {
        await apply({
          type: 'createService',
          id: serviceId.current,
          customerId: customerId.current,
          projectId: projectChoice === 'none' ? null : projectChoice,
          mode,
          ...(mode !== 'none' && amountCents !== null ? { amountCents, firstDueDate: date } : {}),
          ...(mode === 'monthly' ? { firstPeriod: period, billingDay: Number(day) } : {}),
        });
      }
      onClose();
    } catch (problem) {
      setError(message(problem));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Nuevo cliente" locked={busy} onClose={onClose}>
      <form className="create-form" onSubmit={(e) => void submit(e)} aria-busy={busy}>
        <label htmlFor="standalone-customer-name">Nombre del cliente</label>
        <input
          id="standalone-customer-name"
          required
          autoFocus
          maxLength={100}
          disabled={busy || createdCustomer.current}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {billing && (
          <>
            <label>Servicio inicial</label>
            <Select
              label="Servicio inicial"
              value={withService}
              disabled={busy}
              options={[
                { value: 'none', label: 'Sólo registrar el cliente por ahora' },
                { value: 'create', label: 'Definir un servicio inicial' },
              ]}
              onValueChange={(value) => setWithService(value as 'none' | 'create')}
            />
          </>
        )}
        {billing && withService === 'create' && (
          <>
            <div className="form-columns">
              <Select
                label="Proyecto asociado"
                value={projectChoice}
                disabled={busy}
                options={[
                  { value: 'none', label: 'Sin proyecto' },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
                onValueChange={setProjectChoice}
              />
              <Select
                label="Modalidad"
                value={mode}
                disabled={busy}
                options={[
                  { value: 'monthly', label: 'Mensual' },
                  { value: 'oneoff', label: 'Pago único' },
                  { value: 'none', label: 'Sin cobro' },
                ]}
                onValueChange={(value) => setMode(value as BillingMode)}
              />
            </div>
            {mode !== 'none' && (
              <>
                <label htmlFor="standalone-service-amount">Importe (ARS)</label>
                <input
                  id="standalone-service-amount"
                  required
                  disabled={busy}
                  inputMode="decimal"
                  placeholder="0,00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                {mode === 'monthly' && (
                  <div className="form-columns">
                    <label>
                      Primera cuota pendiente
                      <input
                        type="month"
                        required
                        disabled={busy}
                        value={period}
                        onChange={(e) => setPeriod(e.target.value)}
                      />
                    </label>
                    <label>
                      Día acordado
                      <input
                        type="number"
                        min={1}
                        max={31}
                        required
                        disabled={busy}
                        value={day}
                        onChange={(e) => setDay(e.target.value)}
                      />
                    </label>
                  </div>
                )}
                <label htmlFor="standalone-service-date">
                  {mode === 'monthly' ? 'Primer vencimiento' : 'Vencimiento del pago'}
                </label>
                <input
                  id="standalone-service-date"
                  type="date"
                  required
                  disabled={busy}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer className="dialog-actions">
          <DialogDismiss disabled={busy} />
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Guardando…' : 'Crear cliente'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function StandaloneDomainDialog({
  projects,
  apply,
  onClose,
}: {
  projects: Project[];
  apply: ApplyFinance;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [projectChoice, setProjectChoice] = useState('none');
  const [tracking, setTracking] = useState<DomainTracking>({
    dueDate: '',
    periodMonths: 12,
    clientPays: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useRef(uid());

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apply({
        type: 'createDomain',
        id: id.current,
        name: name.trim(),
        projectId: projectChoice === 'none' ? null : projectChoice,
        ...tracking,
      });
      onClose();
    } catch (problem) {
      setError(message(problem));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Nuevo dominio" locked={busy} onClose={onClose}>
      <form className="create-form" onSubmit={(e) => void submit(e)} aria-busy={busy}>
        <label htmlFor="standalone-domain-name">Nombre del dominio</label>
        <input
          id="standalone-domain-name"
          required
          autoFocus
          maxLength={253}
          autoCapitalize="none"
          placeholder="ejemplo.com"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
        />
        <label>Proyecto asociado</label>
        <Select
          label="Proyecto asociado"
          value={projectChoice}
          disabled={busy}
          options={[
            { value: 'none', label: 'Sin proyecto' },
            ...projects.map((p) => ({ value: p.id, label: p.name })),
          ]}
          onValueChange={setProjectChoice}
        />
        <DomainTrackingFields tracking={tracking} onChange={setTracking} disabled={busy} />
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer className="dialog-actions">
          <DialogDismiss disabled={busy} />
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Guardando…' : 'Crear dominio'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
