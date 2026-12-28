import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { financeReferences } from './assistantProfile';
import { useProfile } from './localProfile';
import type { FinanceData } from './finance';
import type { TurnContext } from './pulsoAgentApi';
import { dateLabel, fromISO, localDate, type Workspace } from './model';
import type { PulseContext } from './pulseAnswers';

// Only identifiers and the visible period go to the agent. The chip is a local label.
export type Screen = {
  page: string;
  projectId?: string;
  checklistId?: string;
  blockId?: string;
  period?: string;
  date?: string;
  section?: string;
  spaceId?: string;
  currency?: 'ARS' | 'USD';
  financeView?: string;
  financeSelection?:
    | ReturnType<typeof import('./financeLedger').selectionSummary>
    | import('./reports').ReportSummary;
  financeFilters?: import('./financeLedger').Filters;
};
type Selection = { blockId?: string; date?: string };
type Scope = Pick<Screen, 'spaceId' | 'currency' | 'financeView' | 'financeFilters' | 'financeSelection'>;
type PageControls = {
  ask: (selection: Selection) => void;
  report: (period: string, section: string, scope?: Scope) => void;
};
export const PulseControls = createContext<PageControls | null>(null);

export function usePulsePeriod(
  period: string,
  section: string,
  { spaceId, currency, financeView, financeFilters, financeSelection }: Scope = {}
) {
  const controls = useContext(PulseControls);
  useLayoutEffect(() => {
    controls?.report(period, section, { spaceId, currency, financeView, financeFilters, financeSelection });
  }, [period, section, controls, spaceId, currency, financeView, financeFilters, financeSelection]);
  return controls;
}

export type WorkspaceAgentProps = {
  workspace: ReturnType<typeof useWorkspacePresence>;
  demoContext: PulseContext;
  onDemoTasks: (checklistId: string, sectionId: string | null, tasks: { id: string; text: string }[]) => void;
  onDemoOpen: (target: import('./usePulsoWorkspaceBridge').Destination) => void;
  onReminder: (title: string, date: string) => void;
};

export function useWorkspacePresence(
  page: string,
  projectId: string,
  checklistId: string,
  ws: Workspace,
  onHome: () => void,
  finance: FinanceData | null
) {
  const profile = useProfile();
  const financeScopes = useMemo(
    () => financeReferences(profile?.options.finance ? finance : null),
    [finance, profile?.options.finance]
  );
  const [availability, setAvailability] = useState<'ready' | 'guest' | 'plan'>();
  const [choice, choose] = useState<'local' | 'chat'>();
  useLayoutEffect(() => {
    // A disconnection should leave the local field available, including after Ctrl + K.
    if (availability === 'guest' || availability === 'plan') choose(undefined);
  }, [availability]);
  const localMode =
    choice === 'local' || (choice !== 'chat' && (availability === 'guest' || availability === 'plan'));
  function showChat() {
    choose('chat');
    requestAnimationFrame(() =>
      host?.querySelector<HTMLTextAreaElement>('.pa-composer textarea')?.focus({ preventScroll: true })
    );
  }
  function showLocal() {
    choose('local');
    requestAnimationFrame(() =>
      host?.querySelector<HTMLInputElement>('.ph-capture input')?.focus({ preventScroll: true })
    );
  }
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [view, setView] = useState<Scope & { page: string; period: string; section: string }>({
    page: '',
    period: '',
    section: '',
  });
  const [request, setRequest] = useState<Selection>();
  const [sidebar, setSidebar] = useState(() => localStorage.getItem('pulso.panel') === 'sidebar');
  const [origin, setOrigin] = useState<TurnContext>();
  const [anchor, setAnchor] = useState<TurnContext>();
  function toggleSidebar() {
    localStorage.setItem('pulso.panel', sidebar ? 'floating' : 'sidebar');
    setSidebar(!sidebar);
  }
  const [selection, setSelection] = useState<Selection>({});
  const [keyboard, setKeyboard] = useState(false);
  const route = page === 'Editor' ? page + checklistId : page === 'Proyecto' ? page + projectId : page;
  useLayoutEffect(() => {
    if (!sidebar && page !== 'Inicio') setRequest(undefined);
    setSelection({});
  }, [route]);

  const open = useCallback((target: Selection = {}, viaKey = false) => {
    setKeyboard(viaKey);
    // Reopening the panel keeps the user's selection until the section changes.
    if (target.blockId || target.date) {
      setSelection(target);
    }
    setRequest(target);
  }, []);
  const close = useCallback((viaKey = false) => {
    setKeyboard(viaKey);
    setRequest(undefined);
  }, []);
  const controls = useMemo<PageControls>(
    () => ({
      ask: open,
      report(period, section, scope) {
        setView({ page, period, section, ...scope });
        setSelection((current) => (current.date ? {} : current));
      },
    }),
    [open, page]
  );

  useLayoutEffect(() => {
    if (profile?.device.assistant) return;
    setRequest(undefined);
    setAvailability(undefined);
    choose(undefined);
    setAnchor(undefined);
    setSelection({});
  }, [profile?.device.assistant]);

  const screen: Screen = { page };
  let label = page;
  if (page === 'Editor') {
    const list = ws.checklists.find((c) => c.id === checklistId);
    const project = ws.projects.find((p) => p.id === list?.projectId);
    if (list) {
      screen.checklistId = list.id;
      screen.projectId = project?.id;
      label = [project?.name, list.name].filter(Boolean).join(' · ');
      if (selection.blockId) {
        const block = [...list.loose, ...list.sections.flatMap((s) => s.blocks)].find(
          (b) => b.id === selection.blockId
        );
        if (block) {
          screen.blockId = block.id;
          label =
            (block.kind === 'task' ? 'Tarea' : 'Párrafo') +
            ' · ' +
            (block.text.trim().slice(0, 84) || 'Sin texto');
        }
      }
    }
  } else if (page === 'Proyecto') {
    screen.projectId = projectId;
    if (profile?.options.billing && view.page === page) {
      screen.spaceId = view.spaceId;
      screen.currency = view.currency;
    }
    label = ws.projects.find((p) => p.id === projectId)?.name ?? page;
  } else if (page === 'Finanzas' || page === 'Vencimientos') {
    screen.section = view.page === page ? view.section : page === 'Finanzas' ? 'Finanzas' : 'Agenda';
    screen.period = view.page === page ? view.period || undefined : localDate(new Date()).slice(0, 7);
    if (view.page === page && page === 'Finanzas') {
      screen.spaceId = view.spaceId;
      screen.currency = view.currency;
      screen.financeView = view.financeView;
      screen.financeFilters = view.financeFilters;
      screen.financeSelection = view.financeSelection;
    }
    screen.date = selection.date;
    const report =
      screen.financeSelection && 'query' in screen.financeSelection ? screen.financeSelection : undefined;
    const period = report
      ? [report.from, report.to].map((d) => d.split('-').reverse().join('/')).join(' – ')
      : screen.date
        ? dateLabel(fromISO(screen.date), { day: 'numeric', month: 'long', year: 'numeric' })
        : screen.period
          ? dateLabel(fromISO(screen.period + '-01'), { month: 'long', year: 'numeric' })
          : '';
    label = [
      screen.section || page,
      screen.financeView === 'Gestión'
        ? 'Acumulado'
        : screen.financeFilters?.range === 'all'
          ? 'Todo el historial'
          : screen.financeFilters?.range === 'dates'
            ? 'Fechas elegidas'
            : period,
      screen.financeView === 'Resumen' ? undefined : screen.financeView,
      screen.financeFilters && Object.keys(screen.financeFilters).length ? 'Filtrado' : undefined,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  // Keep the opening location for the header. Only Inicio needs a snapshot of
  // the last visible section, as it has no section of its own to follow.
  useLayoutEffect(() => {
    if (!request) {
      setOrigin(undefined);
      return;
    }
    if (page === 'Inicio') return;
    const source = { ...screen, label };
    setOrigin((previous) => previous ?? source);
    setAnchor(source);
  }, [
    request,
    route,
    screen.blockId,
    screen.projectId,
    screen.section,
    screen.period,
    screen.date,
    screen.spaceId,
    screen.currency,
    screen.financeView,
    screen.financeFilters,
    screen.financeSelection,
    label,
  ]);
  return {
    host,
    setHost,
    localMode,
    showLocal,
    keepLocal: () => choose('local'),
    showChat,
    setAvailability,
    availability,
    controls,
    screen,
    label,
    route,
    onHome,
    keyboard,
    open,
    close,
    request,
    sidebar,
    toggleSidebar,
    origin,
    anchor,
    active: page !== 'Inicio',
    expanded: !!request && page !== 'Inicio',
    projects: ws.projects,
    checklists: ws.checklists,
    financeScopes,
  };
}

export type Presence = ReturnType<typeof useWorkspacePresence>;

export function suggestionsFor(screen: Screen) {
  if (screen.blockId) return ['¿Cómo lo dividirías en pasos?', '¿Qué debería revisar?'];
  switch (screen.page) {
    case 'Editor':
      return ['¿Qué me falta para terminar?', 'Agregá una tarea para revisar los enlaces'];
    case 'Proyecto':
      return ['¿Qué me falta para terminar?', '¿Cuál es la próxima tarea?'];
    case 'Proyectos':
      return ['¿Qué proyecto tiene más pendientes?', '¿Qué proyectos tengo activos?'];
    case 'Checklists':
      return ['¿Qué checklist tiene más pendientes?', 'Retomar checklist'];
    case 'Vencimientos':
      return screen.date
        ? ['¿Qué tengo ese día?', 'Creá un aviso para revisar los pendientes']
        : ['¿Qué vence este mes?', '¿Qué vence esta semana?'];
    case 'Finanzas':
      if (screen.financeView === 'Informes')
        return ['Compará esta selección con el período anterior', '¿Cuánto ahorré en este período?'];
      if (screen.financeView === 'Planificación')
        return ['¿Cuánto me queda después de los pagos previstos?', '¿Cómo van mis presupuestos?'];
      if (screen.financeView === 'Gestión')
        return [
          '¿Qué tengo por cobrar y por pagar?',
          screen.financeFilters?.projectId
            ? '¿Cuál es el resultado de este proyecto?'
            : '¿Cuánto queda por cobrar?',
        ];
      if (screen.financeView === 'Movimientos')
        return ['¿Cuánto gasté en esta selección?', '¿Cuál es la diferencia entre ingresos y gastos?'];
      return screen.spaceId === 'personal'
        ? ['¿Cuánto pagué este mes?', '¿Qué suscripciones tengo?']
        : ['Compará los gastos con el mes anterior', '¿Cuánto me quedó este mes?'];
    default:
      return ['¿Qué vence esta semana?', '¿Qué proyectos tengo activos?'];
  }
}
