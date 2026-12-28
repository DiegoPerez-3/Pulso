import { EmptyState, StateIcon, ReadNotice, type ReadState } from './EmptyState';
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useProfile } from './localProfile';
import { usePulsePeriod } from './useWorkspacePresence';
import {
  CalendarDays,
  ListFilter,
  RefreshCw,
  UserRound,
  Globe,
  Bell,
  ChevronLeft,
  ChevronRight,
  Flag,
  Globe2,
  List,
  Monitor,
  MessageCircle,
  Plus,
  Receipt,
} from 'lucide-react';
import {
  dateLabel,
  fromISO,
  localDate,
  money,
  type DueEvent,
  type EventKind,
  type Project,
  type Reminder,
} from './model';
import {
  byDateAndTime,
  monthEnd,
  nextDate,
  reminderEvent,
  reminderEventId,
  reminderEvents,
  scheduleLabel,
  timeLabel,
} from './reminderSchedule';
import './secondary.css';
import { PageMotion } from './PageMotion';
import { SelectionGroup } from './SelectionGroup';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { Dialog } from './Dialog';
import { domainProjectName, formatCents, latestPersonalPayments, serviceModes } from './financeView';
import type { ApplyFinance, FinanceData, FinanceTarget } from './finance';
import { dueWhen } from './DueDetail';
import { SubscriptionCreateDialog } from './FinanceDialogs';
import { StandaloneClientDialog, StandaloneDomainDialog } from './ProjectRelations';
import './dueAccounts.css';
export { DueDetail } from './DueDetail';

type Props = {
  events: DueEvent[];
  onInspect: (event: DueEvent) => void;
};

const kinds: Record<EventKind, { plural: string; className: string; icon: typeof Receipt }> = {
  Aviso: { plural: 'Avisos', className: 'due-reminder', icon: Bell },
  Entrega: { plural: 'Entregas', className: 'due-delivery', icon: Flag },
  Dominio: { plural: 'Dominios', className: 'due-domain', icon: Globe2 },
  Pago: { plural: 'Pagos a proveedores', className: 'due-payment', icon: Receipt },
  Cobro: {
    plural: 'Cobros a clientes',
    className: 'due-payment',
    icon: Receipt,
  },
  Suscripción: {
    plural: 'Suscripciones',
    className: 'due-subscription',
    icon: Monitor,
  },
};
const weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function capitalize(word: string) {
  return word.charAt(0).toLocaleUpperCase('es-AR') + word.slice(1);
}

function shiftMonth(date: Date, offset: number) {
  const first = new Date(date);
  first.setFullYear(date.getFullYear(), date.getMonth() + offset, 1);
  first.setHours(12, 0, 0, 0);
  return first;
}

function calendarDates(month: Date) {
  const start = shiftMonth(month, 0);
  const blank = (start.getDay() + 6) % 7;
  const totalDays = Number(monthEnd(localDate(month)).slice(-2));
  return Array.from({ length: Math.ceil((totalDays + blank) / 7) }, (_, week) =>
    weekdays.map((_, weekday) => {
      const day = new Date(start);
      day.setDate(week * 7 + weekday + 1 - blank);
      return day;
    })
  );
}

function EventRows({ events, onInspect, preview }: Props & { preview?: string }) {
  return (
    <div className="due-event-rows">
      {events.map((event) => {
        const { className, icon: Icon } = kinds[event.kind];
        return (
          <button
            className={`due-event-row ${className}`}
            data-event-id={event.id}
            data-related={event.id === preview || undefined}
            key={event.id}
            onClick={() => onInspect(event)}
          >
            <Icon className={`due-type-icon ${className}`} size={18} aria-hidden="true" />
            <span className="due-event-name">
              <strong>{event.name}</strong>
              {(event.time || event.repeat) && <small className="due-schedule">{scheduleLabel(event)}</small>}
              {event.detail && <small>{event.detail}</small>}
            </span>
            <span className="due-row-kind">{event.kind}</span>
            {event.amount !== undefined && (
              <span className="due-row-price">{money(event.amount, event.currency)}</span>
            )}
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

function Calendar({
  read,
  events,
  reminders,
  onInspect,
  projectedUntil,
  focusedReminder,
  onCreateReminder,
  preview,
  register,
}: Props & {
  read: ReadState;
  register: Register;
  reminders: Reminder[];
  projectedUntil?: string;
  preview?: string;
  focusedReminder?: Reminder;
  onCreateReminder: (date?: string) => void;
}) {
  const today = localDate(new Date());
  const [month, setMonth] = useState(() =>
    shiftMonth(focusedReminder ? fromISO(focusedReminder.date) : new Date(), 0)
  );
  const [layout, setLayout] = useState<'month' | 'list'>('month');
  const currentMonth = today.slice(0, 7);
  const previousMonth = useRef(currentMonth);
  useLayoutEffect(() => {
    const previous = previousMonth.current;
    previousMonth.current = currentMonth;
    if (previous !== currentMonth)
      setMonth((view) => (localDate(view).startsWith(previous) ? fromISO(currentMonth + '-01') : view));
  }, [currentMonth]);
  const options = useProfile()?.options;
  const visibleKinds = (Object.keys(kinds) as EventKind[]).filter((kind) => {
    if (kind === 'Aviso' || kind === 'Entrega' || events.some((e) => e.kind === kind)) return true;
    if (kind === 'Dominio') return options?.domains;
    if (kind === 'Cobro') return options?.billing;
    return options?.finance;
  });
  const extras = (['timed', 'repeat'] as const).filter((key) =>
    reminders.some((r) => (key === 'timed' ? r.time : r.repeat))
  );
  const [filter, setFilter] = useState<EventKind | 'timed' | 'repeat' | ''>('');
  useLayoutEffect(() => {
    if (filter && ![...visibleKinds, ...extras].includes(filter)) setFilter('');
  }, [filter, options, events, reminders]);
  const [selected, setSelected] = useState('');
  useLayoutEffect(() => {
    if (!focusedReminder) return;
    setMonth(shiftMonth(fromISO(focusedReminder.date), 0));
    setFilter((current) =>
      (current === 'timed' && focusedReminder.time) || (current === 'repeat' && focusedReminder.repeat)
        ? current
        : current
          ? 'Aviso'
          : ''
    );
  }, [focusedReminder]);
  const monthKey = localDate(month).slice(0, 7);
  const calendar = useRef<HTMLTableElement>(null);
  const instructions = useId();
  const [cursor, setCursor] = useState('');
  const [focusDate, setFocusDate] = useState(false);
  const activeDay = cursor.startsWith(monthKey)
    ? cursor
    : monthKey === currentMonth
      ? today
      : monthKey + '-01';
  function goToDay(date: Date) {
    if (date.getFullYear() < 1 || date.getFullYear() > 9999) return;
    const key = localDate(date);
    if (layout === 'month') {
      setCursor(key);
      if (key.startsWith(monthKey)) {
        calendar.current?.querySelector<HTMLButtonElement>(`[data-date="${key}"]`)?.focus();
        return;
      }
      setFocusDate(true);
    }
    setMonth(shiftMonth(date, 0));
  }
  useLayoutEffect(() => {
    if (!focusDate) return;
    setFocusDate(false);
    calendar.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
  }, [focusDate]);
  function moveDay(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const weekday = (date.getDay() + 6) % 7;
    const offsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekday,
      End: 6 - weekday,
    };
    if (!Object.hasOwn(offsets, event.key)) return;
    event.preventDefault();
    const next = new Date(date);
    next.setDate(next.getDate() + offsets[event.key]);
    goToDay(next);
  }
  const pulse = usePulsePeriod(register === 'Agenda' ? monthKey : '', register);
  // Pointing at a notice only changes the highlight, not the visible events.
  const allButton = useRef<HTMLButtonElement>(null);
  const { byDate, monthEvents } = useMemo(() => {
    const dates = new Map<string, DueEvent[]>();
    const projected = reminderEvents(reminders, monthKey + '-01', monthEnd(monthKey));
    const monthEvents = [...events.filter((e) => e.kind !== 'Aviso'), ...projected].filter((event) =>
      event.date.startsWith(monthKey)
    );
    const visible = monthEvents.filter(
      (event) =>
        !filter ||
        (filter === 'timed' ? event.time : filter === 'repeat' ? event.repeat : event.kind === filter)
    );
    visible.sort(byDateAndTime);
    for (const event of visible) {
      const list = dates.get(event.date) ?? [];
      list.push(event);
      dates.set(event.date, list);
    }
    return { byDate: dates, monthEvents };
  }, [events, reminders, filter, monthKey]);
  const weeks = useMemo(() => calendarDates(month), [month]);
  const monthLabel = capitalize(dateLabel(month, { month: 'long', year: 'numeric' }));
  const monthName = dateLabel(month, { month: 'long' });
  const partial = !['Aviso', 'Entrega', 'timed', 'repeat'].includes(filter) && (read.reading || read.failed);
  const emptyMonth = layout === 'list' && !filter && !partial && !byDate.size;
  const filterName =
    filter === 'timed'
      ? 'avisos con hora'
      : filter === 'repeat'
        ? 'avisos recurrentes'
        : filter
          ? kinds[filter].plural.toLocaleLowerCase('es-AR')
          : '';
  const explanation =
    monthEvents.length === 1 && monthEvents[0].kind === 'Aviso'
      ? 'Hay un aviso este mes. Mostrá todos los tipos para verlo.'
      : monthEvents.length
        ? 'Mostrá todos los tipos para ver los demás eventos del mes.'
        : read.failed || read.reading
          ? 'Mostrá todos los tipos para consultar los eventos disponibles.'
          : 'Tampoco hay eventos de otros tipos este mes.';
  const newReminder = (
    <button className="button primary" onClick={() => onCreateReminder()}>
      <Plus size={15} /> Nuevo aviso
    </button>
  );
  function inspectFromDialog(event: DueEvent) {
    setSelected('');
    onInspect(event);
  }

  return (
    <PageMotion
      as="section"
      stage="content"
      className="secondary due-workspace"
      aria-label="Calendario de vencimientos"
    >
      <div className="due-toolbar">
        <div className="due-pagination">
          <h2 aria-live="polite">{monthLabel}</h2>
          <div className="due-arrows">
            <button
              aria-label="Mes anterior"
              disabled={monthKey <= '0001-01'}
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              aria-label="Mes siguiente"
              disabled={monthKey >= '9999-12'}
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <button className="due-today" onClick={() => goToDay(new Date())}>
            Hoy
          </button>
        </div>
        <div className="due-toolbar-actions">
          <SelectionGroup className="due-layout" label="Vista del calendario" value={layout}>
            <button aria-pressed={layout === 'month'} onClick={() => setLayout('month')}>
              <CalendarDays size={15} /> Mes
            </button>
            <button aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>
              <List size={15} /> Lista
            </button>
          </SelectionGroup>
          {!emptyMonth && newReminder}
        </div>
      </div>
      <div className="due-filters" role="group" aria-label="Filtrar por tipo de vencimiento">
        <button ref={allButton} aria-pressed={filter === ''} onClick={() => setFilter('')}>
          Todos
        </button>
        {visibleKinds.map((kind) => (
          <button key={kind} aria-pressed={filter === kind} onClick={() => setFilter(kind)}>
            <i className={`due-dot ${kinds[kind].className}`} />
            {!options?.billing && kind === 'Pago'
              ? 'Pagos'
              : !options?.billing && kind === 'Cobro'
                ? 'Cobros'
                : kinds[kind].plural}
          </button>
        ))}
        {extras.map((key) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {key === 'timed' ? 'Con hora' : 'Recurrentes'}
          </button>
        ))}
      </div>
      {projectedUntil && monthKey > projectedUntil && (
        <p className="due-horizon">
          Las cuotas se proyectan hasta{' '}
          {dateLabel(fromISO(projectedUntil + '-01'), { month: 'long', year: 'numeric' })}.
        </p>
      )}
      {partial && <ReadNotice state={read} area="agenda" hasLocal={!!byDate.size} />}
      <PageMotion
        aria-busy={partial && read.reading}
        stage="calendar"
        monthKey={monthKey}
        changeKey={layout}
        immediate={focusDate}
      >
        {layout === 'month' ? (
          <table
            className="due-calendar"
            ref={calendar}
            role="grid"
            aria-label={monthLabel}
            aria-describedby={instructions}
          >
            <caption id={instructions} className="wk-visually-hidden">
              Usá las flechas para cambiar de día o semana. Inicio y Fin recorren la semana. Enter abre los
              eventos y permite crear un aviso.
            </caption>
            <thead>
              <tr>
                {weekdays.map((day) => (
                  <th key={day} scope="col">
                    {day}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, index) => (
                <tr key={index}>
                  {week.map((date) => {
                    const key = localDate(date);
                    const inMonth = date.getMonth() === month.getMonth();
                    const dayEvents = byDate.get(key) ?? [];
                    const hiddenMatch =
                      preview && dayEvents.find((event, i) => i >= 2 && event.id === preview);
                    return (
                      <td
                        key={key}
                        data-related={!!hiddenMatch || undefined}
                        className={
                          !inMonth
                            ? 'due-outside'
                            : hiddenMatch
                              ? kinds[hiddenMatch.kind].className
                              : undefined
                        }
                      >
                        {inMonth ? (
                          <div className="due-day-actions">
                            <button
                              className="due-day"
                              data-date={key}
                              tabIndex={key === activeDay ? 0 : -1}
                              onFocus={() => setCursor(key)}
                              onKeyDown={(event) => moveDay(event, date)}
                              aria-description={
                                dayEvents.length === 1 ? '1 evento' : dayEvents.length + ' eventos'
                              }
                              aria-haspopup="dialog"
                              aria-current={key === today ? 'date' : undefined}
                              aria-label={dateLabel(date, { dateStyle: 'full' })}
                              onClick={() => setSelected(key)}
                            >
                              {date.getDate()}
                            </button>
                            <button
                              type="button"
                              className="due-day-add"
                              tabIndex={-1}
                              aria-haspopup="dialog"
                              aria-label={'Nuevo aviso para el ' + dateLabel(date, { dateStyle: 'full' })}
                              title="Nuevo aviso"
                              onClick={() => onCreateReminder(key)}
                            >
                              <Plus size={14} aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <span className="due-day">{date.getDate()}</span>
                        )}
                        {dayEvents.slice(0, 2).map((event) => (
                          <button
                            key={event.id}
                            className={`due-chip ${kinds[event.kind].className}`}
                            tabIndex={-1}
                            data-event-id={event.id}
                            data-related={event.id === preview || undefined}
                            onClick={() => onInspect(event)}
                            aria-label={[`${event.kind}: ${event.name}`, scheduleLabel(event)]
                              .filter(Boolean)
                              .join(' · ')}
                            title={[event.kind, event.name, scheduleLabel(event)].filter(Boolean).join(' · ')}
                          >
                            <i className="due-dot" />{' '}
                            <span>
                              {event.time && <b>{event.time} </b>}
                              {event.name}
                            </span>
                          </button>
                        ))}
                        {dayEvents.length > 2 && (
                          <button
                            className="due-overflow"
                            tabIndex={-1}
                            aria-haspopup="dialog"
                            aria-label={`Ver ${dayEvents.length - 2} más el ${dateLabel(date, { day: 'numeric', month: 'long' })}`}
                            onClick={() => setSelected(key)}
                          >
                            Ver {dayEvents.length - 2} más
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className={byDate.size ? 'due-list' : 'due-list ev-calendar'}>
            {byDate.size ? (
              [...byDate].map(([key, rows]) => (
                <div className="due-list-day" key={key}>
                  <h3 data-date={key} tabIndex={-1}>
                    {capitalize(
                      dateLabel(fromISO(key), {
                        weekday: 'long',
                        day: 'numeric',
                      })
                    )}
                  </h3>
                  <EventRows events={rows} onInspect={onInspect} preview={preview} />
                </div>
              ))
            ) : partial ? null : filter ? (
              <EmptyState
                icon={<StateIcon icon={CalendarDays} tone="violet" size={24} />}
                title={'No hay ' + filterName + ' en ' + monthName}
                description={explanation}
                announce="status"
              >
                <button
                  type="button"
                  className="button subtle"
                  onClick={() => {
                    setFilter('');
                    allButton.current?.focus({ preventScroll: true });
                  }}
                >
                  <ListFilter size={16} />
                  Ver todo {monthName}
                </button>
              </EmptyState>
            ) : (
              <EmptyState
                variant="page"
                illustration="calendar"
                title={capitalize(monthName) + ' sin eventos'}
                description="No hay avisos, entregas ni vencimientos este mes. Podés agendar un turno o una fecha para recordar."
              >
                {newReminder}
              </EmptyState>
            )}
          </div>
        )}
      </PageMotion>
      {selected && (
        <Dialog
          title={capitalize(dateLabel(fromISO(selected), { weekday: 'long', day: 'numeric', month: 'long' }))}
          onClose={() => setSelected('')}
        >
          {partial && byDate.has(selected) && (
            <p className="due-no-events" role="status">
              Faltan vencimientos por verificar para este día.
            </p>
          )}
          {byDate.has(selected) ? (
            <EventRows events={byDate.get(selected)!} onInspect={inspectFromDialog} />
          ) : (
            <p className="due-no-events">
              {partial
                ? 'Faltan vencimientos por verificar para este día.'
                : filter
                  ? 'No hay ' + filterName + ' para este día.'
                  : 'No hay eventos para este día.'}
            </p>
          )}
          <footer className="dialog-actions">
            {filter && !byDate.has(selected) && monthEvents.some((event) => event.date === selected) && (
              <button className="button subtle" onClick={() => setFilter('')}>
                Ver todos los tipos
              </button>
            )}
            {pulse && (
              <button
                className="button subtle"
                type="button"
                onClick={() => {
                  setSelected('');
                  pulse.ask({ date: selected });
                }}
              >
                <MessageCircle size={15} /> Consultar a Pulso
              </button>
            )}
            <button
              className="button primary"
              type="button"
              onClick={() => {
                setSelected('');
                onCreateReminder(selected);
              }}
            >
              <Plus size={15} /> Nuevo aviso
            </button>
          </footer>
        </Dialog>
      )}
    </PageMotion>
  );
}

type Register = 'Agenda' | 'Clientes' | 'Dominios' | 'Suscripciones personales' | 'Avisos';
type RegisterRow = {
  id: string;
  name: string;
  detail: string;
  meta: string;
  value: string;
  lastDebit?: string;
  kind: EventKind;
  target: FinanceTarget;
};
const registerHelp = {
  Clientes: {
    icon: UserRound,
    tone: 'ice',
    title: 'Tu primer cliente',
    description: 'Guardá sus datos de contacto. Podés vincularlo a un proyecto ahora o más adelante.',
    action: 'Nuevo cliente',
    form: 'client',
  },
  Dominios: {
    icon: Globe,
    tone: 'violet',
    title: 'Tu primer dominio',
    description:
      'Anotá la próxima renovación para verla en Agenda. También podés indicar quién se ocupa del pago.',
    action: 'Nuevo dominio',
    form: 'domain',
  },
  'Suscripciones personales': {
    icon: RefreshCw,
    tone: 'mint',
    title: 'Tu primera suscripción',
    description:
      'Anotá el importe y la fecha del próximo débito. Después podés confirmar cada pago en Finanzas.',
    action: 'Nueva suscripción',
    form: 'subscription',
  },
  Avisos: {
    icon: Bell,
    tone: 'sand',
    title: 'Tu primer aviso',
    description:
      'Elegí una fecha para un turno o una tarea. La hora es opcional y el aviso se puede repetir.',
    action: 'Nuevo aviso',
    form: null,
  },
} as const;
type SecondaryProps = {
  read: ReadState;
  detailOpen: boolean;
  data: FinanceData | null;
  projects: Project[];
  reminders: Reminder[];
  apply: ApplyFinance;
  onOpen: (target: FinanceTarget) => void;
  events: DueEvent[];
  onInspect: Props['onInspect'];
  focusedReminder?: Reminder;
  onCreateReminder: (date?: string) => void;
};

function registerRows(
  kind: Exclude<Register, 'Agenda' | 'Avisos'>,
  data: FinanceData,
  projects: Project[]
): RegisterRow[] {
  switch (kind) {
    case 'Clientes':
      return data.customers.map((customer) => {
        const services = data.services.filter((service) => service.customerId === customer.id);
        const invoices = (data.obligations ?? []).filter(
          (o) => o.customerId === customer.id && o.remainingCents
        );
        const overdue = data.installments.filter(
          (i) => i.customerId === customer.id && !i.incomeId && i.dueDate < localDate(new Date())
        ).length;
        return {
          id: customer.id,
          kind: 'Cobro',
          name: customer.name,
          detail: services.length
            ? [...new Set(services.map((s) => serviceModes[s.mode] + (s.paused ? ' en pausa' : '')))].join(
                ' · '
              )
            : invoices.length
              ? 'Cuenta por cobrar'
              : 'Sin servicios',
          meta: services.length ? services.length + (services.length === 1 ? ' servicio' : ' servicios') : '',
          value: invoices.length
            ? formatCents(
                invoices.reduce((sum, o) => sum + o.remainingCents, 0) +
                  data.installments
                    .filter((i) => i.customerId === customer.id && !i.incomeId && i.dueDate <= data.asOf)
                    .reduce((sum, i) => sum + i.remainingCents, 0)
              ) + ' por cobrar'
            : overdue
              ? `${overdue} ${overdue === 1 ? 'cuota vencida' : 'cuotas vencidas'}`
              : '',
          target: { kind: 'customer', id: customer.id },
        };
      });
    case 'Dominios':
      return data.domains.map((domain) => ({
        id: domain.id,
        kind: 'Dominio',
        name: domain.name,
        detail: domainProjectName(domain, projects),
        meta: domain.dueDate ? longDate(domain.dueDate) : 'Vencimiento desconocido',
        value: domain.clientPays ? 'Renueva el cliente' : domain.dueDate ? dueWhen(domain.dueDate) : '',
        target: { kind: 'domain', id: domain.id },
      }));
    case 'Suscripciones personales': {
      const payments = latestPersonalPayments(data.personalPayments);
      return data.subscriptions.map((subscription) => {
        const last = payments.get(subscription.id);
        return {
          id: subscription.id,
          kind: 'Suscripción',
          name: subscription.name,
          detail: subscription.active
            ? `Vencimiento: ${longDate(subscription.dueDate)}`
            : 'Seguimiento detenido',
          meta:
            subscription.active && subscription.dueDate <= localDate(new Date())
              ? 'Débito por comprobar'
              : '',
          value: formatCents(subscription.priceCents, subscription.currency),
          lastDebit: subscription.currency === 'USD' && last ? formatCents(last.amountCents) : undefined,
          target: { kind: 'subscription', id: subscription.id },
        };
      });
    }
  }
}

const longDate = (date: string) =>
  dateLabel(fromISO(date), { day: 'numeric', month: 'long', year: 'numeric' });

function Notices({ events, onInspect, onPreview }: Props & { onPreview: (id?: string) => void }) {
  const today = localDate(new Date());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const end = localDate(tomorrow);
  const due = events.filter((event) => event.date >= today && event.date <= end).sort(byDateAndTime);
  if (!due.length) return null;
  return (
    <aside className="due-notices" aria-label="Avisos de hoy y mañana">
      <h2>Hoy y mañana</h2>
      <div className="due-notice-list">
        {due.map((event) => {
          const { icon: Icon, className } = kinds[event.kind];
          return (
            <button
              key={event.id}
              data-notice-id={event.id}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'touch') onPreview(event.id);
              }}
              onPointerLeave={(e) => {
                if (!e.currentTarget.matches(':focus-visible')) onPreview();
              }}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) onPreview(event.id);
              }}
              onBlur={() => onPreview()}
              onClick={() => onInspect(event)}
            >
              <span className={`due-notice-icon ${className}`}>
                <Icon size={16} aria-hidden="true" />
              </span>
              <span className="due-notice-text">
                <small>
                  {event.time
                    ? (event.date === today ? 'Hoy' : 'Mañana') + ' · ' + timeLabel(event)
                    : dueWhen(event.date)}
                </small>
                <strong>{event.name}</strong>
                <span>
                  {event.kind}
                  {event.repeat && ' · Recurrente'}
                  {event.amount !== undefined && ` · ${money(event.amount, event.currency)}`}
                </span>
              </span>
              <ChevronRight size={13} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </aside>
  );
}

export default function Secondary({
  read,
  data,
  projects,
  reminders,
  apply,
  onOpen,
  events,
  onInspect,
  focusedReminder,
  onCreateReminder,
  detailOpen,
}: SecondaryProps) {
  const options = useProfile()?.options;
  const tabs = (['Agenda', 'Clientes', 'Dominios', 'Suscripciones personales', 'Avisos'] as const).filter(
    (item) =>
      item === 'Clientes'
        ? options?.clients
        : item === 'Dominios'
          ? options?.domains
          : item === 'Suscripciones personales'
            ? options?.finance
            : true
  );
  const [selectedRegister, setRegister] = useState<Register>('Agenda');
  const register = tabs.includes(selectedRegister) ? selectedRegister : 'Agenda';
  useLayoutEffect(() => {
    if (selectedRegister === register) return;
    setRegister('Agenda');
    if (document.activeElement === document.body) {
      section.current
        ?.querySelector<HTMLButtonElement>('.due-register-nav [aria-pressed=true]')
        ?.focus({ preventScroll: true });
    }
  }, [register, selectedRegister]);
  const [preview, setPreview] = useState<string>();
  const section = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotionPreference();
  const origin = useRef<{
    trigger: Element | null;
    event?: DueEvent;
    creation?: { date: string; previous?: Reminder };
  } | null>(null);
  function createReminder(date?: string) {
    if (date)
      origin.current = { trigger: document.activeElement, creation: { date, previous: focusedReminder } };
    onCreateReminder(date);
  }
  function inspect(event: DueEvent) {
    origin.current = { trigger: document.activeElement, event };
    setPreview(undefined);
    onInspect(event);
  }
  useLayoutEffect(() => {
    if (detailOpen || !origin.current || !section.current) return;
    const { trigger, event, creation } = origin.current;
    origin.current = null;
    // The trigger may be gone after a payment or belong to the closed day dialog.
    // A rescheduled reminder also needs its new month to be in the DOM first.
    queueMicrotask(() => {
      const root = section.current;
      if (!root || document.querySelector('dialog:modal')) return;
      const find = (selector: string) => root.querySelector<HTMLElement>(selector);
      if (creation) {
        const saved = focusedReminder && focusedReminder !== creation.previous ? focusedReminder : undefined;
        const day = find(`.due-day[data-date="${saved?.date ?? creation.date}"]`);
        const chip = saved && find(`[data-event-id="${CSS.escape(reminderEventId(saved, saved.date))}"]`);
        const target = saved
          ? (chip ?? day)
          : trigger instanceof HTMLElement && root.contains(trigger)
            ? trigger
            : day;
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (target && saved && !reduced)
          target.animate(
            [
              { backgroundColor: 'var(--active-bg)', boxShadow: 'inset 0 0 0 1px var(--ice)' },
              {
                backgroundColor: getComputedStyle(target).backgroundColor,
                boxShadow: 'inset 0 0 0 1px transparent',
              },
            ],
            { duration: 850, easing: 'ease-out' }
          );
        return;
      }
      const inAgenda = register === 'Agenda' && !!event;
      const date =
        focusedReminder && event?.reminderId === focusedReminder.id ? focusedReminder.date : event?.date;
      const target =
        (trigger instanceof HTMLElement && root.contains(trigger) ? trigger : null) ??
        (inAgenda ? find(`[data-event-id="${CSS.escape(event.id)}"]`) : null) ??
        (inAgenda ? find(`[data-date="${date}"]`) : null) ??
        find(
          register === 'Agenda' ? '.due-layout [aria-pressed=true]' : '.due-register-nav [aria-pressed=true]'
        );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }, [detailOpen, register, focusedReminder, reduced]);
  const [creating, setCreating] = useState<'client' | 'domain' | 'subscription' | null>(null);
  const activeServices = new Set(
    data?.services.filter((s) => s.mode === 'monthly' && !s.paused).map((s) => s.id)
  );
  const projectedUntil = data?.installments.reduce(
    (latest, fee) => (activeServices.has(fee.serviceId) && fee.period > latest ? fee.period : latest),
    ''
  );
  const rows =
    register === 'Agenda' || register === 'Avisos' || !data
      ? []
      : registerRows(register, data, projects).sort((a, b) => a.name.localeCompare(b.name, 'es-AR'));
  const today = localDate(new Date());
  const sortedReminders = reminders
    .map((reminder) => {
      const next = nextDate(reminder, today);
      const event = reminderEvent(reminder, next ?? reminder.date);
      if (!next) event.id = 'reminder:' + reminder.id;
      return { reminder, event, next };
    })
    .sort((a, b) => Number(!a.next) - Number(!b.next) || byDateAndTime(a.event, b.event));
  const help = register === 'Agenda' ? null : registerHelp[register];
  const registerPending = register !== 'Avisos' && (read.reading || read.failed);
  const registerCount = register === 'Avisos' ? sortedReminders.length : rows.length;
  const add = help && (
    <button
      type="button"
      className={registerCount ? 'button subtle' : 'button primary'}
      onClick={() => (help.form ? setCreating(help.form) : onCreateReminder())}
    >
      <Plus size={15} />
      {help.action}
    </button>
  );
  return (
    <div className="secondary due-section" ref={section}>
      <SelectionGroup className="due-register-nav" label="Secciones de vencimientos" value={register}>
        {tabs.map((item) => (
          <button
            key={item}
            aria-pressed={register === item}
            onClick={() => {
              setPreview(undefined);
              setRegister(item);
            }}
          >
            {item === 'Agenda' ? 'Calendario' : item}
          </button>
        ))}
      </SelectionGroup>
      <div className="due-agenda-layout" hidden={register !== 'Agenda'}>
        <Notices events={events} onInspect={inspect} onPreview={setPreview} />
        <Calendar
          read={read}
          register={register}
          reminders={reminders}
          events={events}
          preview={preview}
          projectedUntil={projectedUntil}
          onInspect={inspect}
          focusedReminder={focusedReminder}
          onCreateReminder={createReminder}
        />
      </div>
      {help && (
        <section
          key={register}
          className={registerCount ? 'due-register' : 'due-register ev-register'}
          aria-label={register}
          aria-busy={registerPending && read.reading}
        >
          {registerPending && <ReadNotice state={read} area="register" hasLocal={!!registerCount} />}
          {!registerCount ? (
            !registerPending && (
              <EmptyState
                icon={<StateIcon icon={help.icon} tone={help.tone} size={25} />}
                title={help.title}
                description={help.description}
              >
                {add}
              </EmptyState>
            )
          ) : (
            <>
              <div className="due-register-title">
                <div>
                  <h2>{register}</h2>
                  <small>
                    {registerCount} {registerCount === 1 ? 'registro' : 'registros'}
                  </small>
                </div>
                {add}
              </div>
              {register === 'Avisos'
                ? sortedReminders.map(({ reminder, event, next }) => (
                    <button className="due-register-row" key={reminder.id} onClick={() => inspect(event)}>
                      <Bell className="due-type-icon due-reminder" size={18} aria-hidden="true" />
                      <span>
                        <strong>{reminder.title}</strong>
                        {(reminder.time || reminder.repeat) && (
                          <small className="due-schedule">{scheduleLabel(reminder)}</small>
                        )}
                        {reminder.note && <small>{reminder.note}</small>}
                      </span>
                      <span className="due-register-meta account-muted">
                        {next ? longDate(next) : 'Sin próximas fechas'}
                      </span>
                      <span className="due-register-value">{next ? dueWhen(next) : 'Finalizado'}</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  ))
                : rows.map((row) => {
                    const { icon: Icon, className } = kinds[row.kind];
                    return (
                      <button
                        className="due-register-row"
                        key={row.id}
                        onClick={(e) => {
                          origin.current = { trigger: e.currentTarget };
                          onOpen(row.target);
                        }}
                      >
                        <Icon className={`due-type-icon ${className}`} size={18} aria-hidden="true" />
                        <span>
                          <strong>{row.name}</strong>
                          <small>{row.detail}</small>
                        </span>
                        <span className="due-register-meta account-muted">{row.meta}</span>
                        <span className="due-register-value">
                          {row.value}
                          {row.lastDebit && <small>Último débito: {row.lastDebit} ARS</small>}
                        </span>
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    );
                  })}
            </>
          )}
        </section>
      )}
      {creating === 'client' && (
        <StandaloneClientDialog projects={projects} apply={apply} onClose={() => setCreating(null)} />
      )}
      {creating === 'domain' && (
        <StandaloneDomainDialog projects={projects} apply={apply} onClose={() => setCreating(null)} />
      )}
      {creating === 'subscription' && (
        <SubscriptionCreateDialog apply={apply} onClose={() => setCreating(null)} />
      )}
    </div>
  );
}
