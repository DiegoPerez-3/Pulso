import { LoadingState, type ReadState } from './EmptyState';
import { byDateAndTime, scheduleLabel, timeLabel } from './reminderSchedule';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Monitor,
  Bell,
  ChevronRight,
  CircleDollarSign,
  Flag,
  FolderOpen,
  Globe2,
} from 'lucide-react';
import { useProfile } from './localProfile';
import type { Presence } from './useWorkspacePresence';
import { LocalCapture, ResumeLists, HomeFinance, type HomeDraft } from './HomeActions';
import { Dialog } from './Dialog';
import { SelectionGroup } from './SelectionGroup';
import { AgentsCard } from './AgentsPanel';
import { agentsApi, type AgentsSnapshot } from './agentsApi';
import type { FinanceData, FinanceScope } from './finance';
import { formatCents } from './financeView';
import {
  isActiveProject,
  fromISO,
  dateLabel,
  daysLeft,
  type EventKind,
  type DueEvent,
  type Project,
  type Workspace,
} from './model';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { playCue } from './feedbackSound';
import { PulseGesture } from './pulse/PulseGesture';
import './pulse/pulse.css';
import './pulse-home.css';

const PulseConversation = lazy(() =>
  import('./PulseConversation').then((m) => ({ default: m.PulseConversation }))
);

export function StatusLabel({ project }: { project: Project }) {
  return (
    <span className="project-status" data-status={project.status}>
      <i />
      {project.status}
    </span>
  );
}
export function ProjectGlyph({ color = 'ice', small = false }: { color?: string; small?: boolean }) {
  return (
    <span className={'project-glyph' + (small ? ' small' : '')} data-color={color} aria-hidden="true">
      <svg
        width="25"
        height="25"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      >
        <path className="glyph-top" d="m12 3 8.5 4.9L12 12.8 3.5 7.9 12 3Z" />
        <path d="m3.5 11.9 8.5 4.9 8.5-4.9" />
        <path className="glyph-base" d="m3.5 15.9 8.5 4.9 8.5-4.9" />
      </svg>
    </span>
  );
}
export function when(event: DueEvent, now = new Date()) {
  const day = whenDay(event, now);
  return event.time ? day + ' · ' + timeLabel(event) : day;
}
function whenDay(event: DueEvent, now: Date) {
  const days = daysLeft(event, now);
  if (days === 0) return event.time ? 'Hoy' : 'Vence hoy';
  const duration = Math.abs(days) + (Math.abs(days) === 1 ? ' día' : ' días');
  return days < 0 ? duration + ' de atraso' : 'En ' + duration;
}

interface DashboardProps {
  pulseHost?: (node: HTMLElement | null) => void;
  ws: Workspace;
  events: DueEvent[];
  loading: boolean;
  read: ReadState;
  now: Date;
  financeData: FinanceData | null;
  voiceRecording: boolean;
  agentsSnapshot: AgentsSnapshot;
  agentsLoading: boolean;
  onOpenAgents: () => void;
  onVoiceSettings: () => void;
  onChecklist: (id: string, block?: string) => void;
  recent: string[];
  draft: HomeDraft;
  editDraft: (value: HomeDraft) => void;
  localMode: boolean;
  availability: Presence['availability'];
  onNote: () => void;
  onChat: () => void;
  onLocalTask: (id: string, text: string) => Promise<void>;
  onLists: () => void;
  onReminder: () => void;
  scope: FinanceScope;
  onSummary: () => void;
  onNewChecklist: () => void;
  onQuickTask: (checklistId: string, text: string) => void;
  onInspect: (event: DueEvent) => void;
  onCalendar: () => void;
  onProjects: () => void;
  onProject: (id: string) => void;
  onFinance: () => void;
}

type PriorityFilter = 'Todas' | 'Atrasos' | EventKind;
const priorityIcons = {
  Dominio: Globe2,
  Cobro: CircleDollarSign,
  Pago: CircleDollarSign,
  Suscripción: Monitor,
  Entrega: Flag,
  Aviso: Bell,
};
const kindLabels: Record<EventKind, string> = {
  Aviso: 'Avisos',
  Entrega: 'Entregas',
  Dominio: 'Dominios a revisar',
  Cobro: 'Cobros pendientes',
  Pago: 'Pagos',
  Suscripción: 'Suscripciones',
};
function previewText(event: DueEvent, remaining: number) {
  const kind = event.kind === 'Dominio' ? 'Renovación' : event.kind;
  if (event.time || event.repeat)
    return [
      remaining > 0 ? (remaining === 1 ? 'Mañana' : 'En ' + remaining + ' días') : '',
      remaining > 0 && event.time ? timeLabel(event) : scheduleLabel(event),
    ]
      .filter(Boolean)
      .join(' · ');
  if (remaining > 0) return kind + ' · ' + (remaining === 1 ? 'Mañana' : 'En ' + remaining + ' días');
  if (event.amount !== undefined)
    return kind + ' · ' + formatCents(event.amountCents ?? Math.round(event.amount * 100), event.currency);
  return event.detail || kind;
}

export function Dashboard({
  pulseHost,
  ws,
  events,
  loading,
  read,
  now,
  financeData,
  voiceRecording,
  agentsSnapshot,
  agentsLoading,
  onOpenAgents,
  onChecklist,
  onNewChecklist,
  onLocalTask,
  localMode,
  availability,
  onNote,
  onChat,
  recent,
  draft,
  editDraft,
  onLists,
  onReminder,
  scope,
  onSummary,
  onQuickTask,
  onInspect,
  onCalendar,
  onProjects,
  onProject,
  onFinance,
  onVoiceSettings,
}: DashboardProps) {
  const paused = useReducedMotionPreference();
  const profile = useProfile();

  const [filter, setFilter] = useState<PriorityFilter>();
  const [audible] = useState(() => {
    try {
      return localStorage.getItem('weekora.pulso.sound') !== 'false';
    } catch {
      return true;
    }
  });

  const priorities = useMemo(
    () =>
      events
        .map((event) => ({ event, remaining: daysLeft(event, now), Icon: priorityIcons[event.kind] }))
        .filter(({ remaining }) => remaining <= 7)
        .sort((a, b) => byDateAndTime(a.event, b.event)),
    [events, now]
  );
  const nextReminder = useMemo(
    () => events.filter((e) => e.kind === 'Aviso' && daysLeft(e, now) > 0).sort(byDateAndTime)[0],
    [events, now]
  );
  const today = priorities.filter((row) => row.remaining === 0);
  const todayPreview = today.slice(0, 2);
  if (profile?.options.billing && today.length > 2) {
    // Keep a charge visible even on a busy day, without hiding the first other commitment.
    const charge = today.find(({ event }) => event.kind === 'Cobro');
    const other = today.find(({ event }) => event.kind !== 'Cobro');
    if (charge && other) todayPreview[1] = todayPreview[0] === charge ? other : charge;
  }
  const late = priorities.filter((row) => row.remaining < 0);
  const upcoming = priorities.filter((row) => row.remaining > 0);
  const headline = today.length
    ? 'Hoy'
    : upcoming.length
      ? 'Próximamente'
      : late.length
        ? 'Pendientes'
        : 'Hoy';
  const matching = (id: PriorityFilter) =>
    id === 'Todas'
      ? priorities
      : id === 'Atrasos'
        ? late
        : priorities.filter((row) => row.event.kind === id && (id !== 'Cobro' || row.remaining <= 0));
  const filtered = matching(filter ?? 'Todas');
  const ready = !!financeData && !loading && !read.failed;
  const hasPending = priorities.length > 0;
  // Only a known, nonempty total can lead to a celebration during this visit.
  const [hadPending, setHadPending] = useState(false);
  useEffect(() => {
    if (!ready || hasPending) setHadPending(ready && hasPending);
  }, [ready, hasPending]);
  const projectCount = ws.projects.filter(isActiveProject).length;
  const filters: { id: PriorityFilter; label: string; count: number }[] = [
    { id: 'Todas', label: 'Todos', count: priorities.length },
    ...(late.length ? [{ id: 'Atrasos' as const, label: 'Atrasos', count: late.length }] : []),
    ...(Object.keys(kindLabels) as EventKind[]).flatMap((id) => {
      const count = matching(id).length;
      return count ||
        (id === 'Dominio' && profile?.options.domains) ||
        (id === 'Cobro' && profile?.options.billing)
        ? [{ id, label: kindLabels[id], count }]
        : [];
    }),
  ];
  useEffect(() => {
    if (filter && !filters.some((item) => item.id === filter)) setFilter('Todas');
  }, [filter, priorities, profile]);
  function priorityList(entries: typeof priorities, detail = false) {
    if (!entries.length) {
      if (!ready)
        return read.failed ? (
          <div className="ph-empty">
            <span role="alert">No se pudieron verificar todos los pendientes.</span>{' '}
            <button className="text-link" disabled={read.reading} onClick={read.retry}>
              {read.reading ? 'Consultando…' : 'Volver a intentar'}
            </button>
          </div>
        ) : (
          <LoadingState label="Cargando vencimientos…" />
        );
      if (hasPending)
        return (
          <p className="ph-empty" role="status">
            {filter === 'Dominio' ? 'No hay dominios por revisar.' : 'No hay cobros para hoy ni atrasados.'}
          </p>
        );
      return (
        <div className="ph-all-clear" role="status">
          <PulseGesture kind="clear" animate={hadPending && !detail && !filter} />
          <span>
            <strong>Sin vencimientos para hoy</strong>
            {nextReminder
              ? 'Próximo aviso · ' +
                dateLabel(fromISO(nextReminder.date), { day: 'numeric', month: 'short', year: 'numeric' })
              : 'Podés revisar otras fechas en Agenda.'}
          </span>
        </div>
      );
    }
    // Preserve the ordering of the earliest due event and every individual payment target.
    const groups = new Map<string, typeof priorities>();
    for (const row of entries) {
      const { event } = row;
      const key =
        detail && event.kind === 'Cobro' && event.customerId && row.remaining <= 0
          ? 'customer:' + event.customerId + ':' + event.currency
          : event.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(row);
    }
    function entry({ event, remaining, Icon }: (typeof priorities)[number], nested = false) {
      const timing = when(event, now);
      const charge = detail && (event.kind === 'Cobro' || event.kind === 'Pago') && event.amount != null;
      return (
        <li key={event.id}>
          <button
            type="button"
            data-work-key={detail ? undefined : 'event:' + event.id}
            aria-label={[
              'Ver detalle de ' + event.name,
              event.detail,
              timing,
              event.amount == null
                ? ''
                : formatCents(event.amountCents ?? Math.round(event.amount * 100), event.currency),
            ]
              .filter(Boolean)
              .join(', ')}
            onClick={() => {
              setFilter(undefined);
              onInspect(event);
            }}
          >
            {!nested && (
              <span className="ph-priority-icon" data-kind={event.kind}>
                <Icon size={16} data-late={remaining < 0} aria-hidden="true" />
              </span>
            )}
            <span>
              <strong>{nested ? event.detail : event.name}</strong>
              <small>
                {nested ? event.name + ' · ' : ''}
                {detail ? timing : previewText(event, remaining)}
              </small>
            </span>
            {charge && (
              <span className="ph-charge-value">
                {formatCents(event.amountCents ?? Math.round(event.amount! * 100), event.currency)}
              </span>
            )}
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        </li>
      );
    }
    return (
      <ul className="ph-priorities">
        {Array.from(groups, ([key, rows]) => {
          if (rows.length === 1) return entry(rows[0]);
          const first = rows[0].event;
          const customer = financeData?.customers.find((c) => c.id === first.customerId);
          const late = rows.filter((row) => row.remaining < 0).length;
          const today = rows.length - late;
          const summary = !today
            ? late + ' cobros atrasados'
            : !late
              ? today + ' cobros para hoy'
              : today + ' para hoy · ' + late + (late === 1 ? ' atrasado' : ' atrasados');
          const cents = rows.reduce(
            (sum, { event }) => sum + (event.amountCents ?? Math.round((event.amount ?? 0) * 100)),
            0
          );
          return (
            <li key={key}>
              <details className="ph-customer">
                <summary>
                  <span className="ph-priority-icon">
                    <CircleDollarSign size={16} data-late={late > 0} />
                  </span>
                  <span>
                    <strong>{customer?.name ?? first.name}</strong>
                    <small>{summary}</small>
                  </span>
                  <span className="ph-charge-value">{formatCents(cents, first.currency)}</span>
                  <ChevronRight size={15} />
                </summary>
                <ul>{rows.map((row) => entry(row, true))}</ul>
              </details>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="pl-root pulse-home" data-paused={paused}>
      <div className="ph-layout">
        <section ref={pulseHost} className="ph-companion" aria-labelledby="pulse-home-title">
          <h1 id="pulse-home-title" className="pl-sr">
            Pulso
          </h1>
          {(!profile?.device.assistant || (pulseHost && localMode)) && (
            <LocalCapture
              ws={ws}
              name={profile?.options.name}
              draft={draft}
              edit={editDraft}
              availability={profile?.device.assistant ? availability : undefined}
              onNote={onNote}
              onChat={onChat}
              save={onLocalTask}
              onNewChecklist={onNewChecklist}
              onReminder={onReminder}
            />
          )}
          {profile?.device.assistant && !pulseHost && (
            <Suspense
              fallback={
                <div className="pl-stage ph-loading" role="status">
                  Preparando a Pulso…
                </div>
              }
            >
              <PulseConversation
                ws={ws}
                events={events}
                finance={profile.options.finance ? financeData : null}
                financeEnabled={profile.options.finance}
                agentsEnabled={profile.device.agents && agentsApi.hasLiveSource()}
                loading={loading}
                agentsSnapshot={agentsSnapshot}
                agentsLoading={agentsLoading}
                paused={paused}
                listening={voiceRecording}
                onQuickTask={onQuickTask}
                onChecklist={onChecklist}
                onCreateChecklist={onNewChecklist}
                onProject={onProject}
                onCalendar={onCalendar}
                onOpenAgents={onOpenAgents}
                onFinance={onFinance}
                onInspect={onInspect}
                onVoiceSettings={onVoiceSettings}
                onInteractionSound={audible ? playCue : undefined}
                onReplySound={audible ? () => playCue('reply') : undefined}
              />
            </Suspense>
          )}
        </section>

        <div className="ph-band">
          {(!ready || hasPending || projectCount > 0 || ws.checklists.length > 0) && (
            <div className="ph-overview">
              <section className="ph-attention" aria-label="Requiere atención">
                <div className="ph-section-heading">
                  <h2 id="pulse-priorities-title">
                    {headline} <span>{ready && (today.length || upcoming.length || late.length || '')}</span>
                  </h2>
                  <button
                    type="button"
                    className="ph-detail icon-button"
                    aria-label="Ver todos los pendientes"
                    title="Ver todos los pendientes"
                    onClick={() => setFilter('Todas')}
                  >
                    <ArrowRight size={16} />
                  </button>
                </div>
                {(!hasPending || !ready) && priorityList([])}
                {today.length > 0 && priorityList(todayPreview)}

                {today.length > 0 && upcoming.length > 0 && <h2 className="ph-upcoming">Próximamente</h2>}
                {upcoming.length > 0 && priorityList(upcoming.slice(0, 2))}
                {late.length > 0 && (
                  <button className="ph-late" onClick={() => setFilter('Atrasos')}>
                    <Clock3 size={15} />
                    {late.length === 1 ? '1 pendiente atrasado' : late.length + ' pendientes atrasados'}
                    <ChevronRight size={13} />
                  </button>
                )}
                {projectCount > 0 && (
                  <button type="button" className="ph-projects" onClick={onProjects}>
                    <FolderOpen size={16} aria-hidden="true" />
                    {projectCount} {projectCount === 1 ? 'proyecto activo' : 'proyectos activos'}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                )}
              </section>
            </div>
          )}
          <div className="ph-right">
            <ResumeLists ws={ws} recent={recent} onLists={onLists} onChecklist={onChecklist} />
            {profile?.options.finance && financeData && ready && (
              <HomeFinance data={financeData} scope={scope} onOpen={onSummary} />
            )}
            {profile?.device.agents && agentsApi.hasLiveSource() && (
              <AgentsCard snapshot={agentsSnapshot} loading={agentsLoading} onOpenDetail={onOpenAgents} />
            )}
          </div>
        </div>
      </div>

      {filter && (
        <Dialog variant="pending" title="Requiere atención" onClose={() => setFilter(undefined)}>
          <div className="ph-attention-detail">
            <SelectionGroup className="ph-filters" label="Filtrar pendientes" value={filter}>
              {filters.map(({ id, label, count }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  disabled={!ready && id !== 'Todas'}
                  onClick={() => setFilter(id)}
                >
                  {label} <span>{ready ? count : '—'}</span>
                </button>
              ))}
            </SelectionGroup>
            <div key={filter} className="ph-pending-scroll">
              {priorityList(filtered, true)}
            </div>
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setFilter(undefined);
                onCalendar();
              }}
            >
              Ver agenda <ArrowRight size={14} />
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
