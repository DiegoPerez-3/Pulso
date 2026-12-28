import { ReadNotice } from './EmptyState';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PageMotion } from './PageMotion';
import { useWorkNavigation } from './useWorkNavigation';
import { useDeletionUndo } from './useDeletionUndo';
import { trackNotice } from './noticeTimer';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { Check, Plus, X } from 'lucide-react';
import { FloatingNavigation } from './FloatingNavigation';
import Editor from './Editor';
import Secondary, { DueDetail } from './Secondary';
import { Dialog, DialogDismiss } from './Dialog';
import DataSettings from './DataSettings';
import { scheduleDailyBackup } from './dataSettingsApi';
import { useProfile } from './localProfile';
import { useSettings } from './SettingsHost';
import { voiceApi } from './voiceApi';
import { AgentsDialog } from './AgentsPanel';

import { playCue } from './feedbackSound';
import { agentsApi } from './agentsApi';

import { CommandPalette, type CaptureKind, type PaletteMode } from './CommandPalette';
import { listen } from '@tauri-apps/api/event';
import FinancePage, { type FinanceMemory, type FinanceLink } from './FinancePage';
import { scopeKey } from './financeLedger';
import type { FinanceScope } from './finance';
import { useFinance } from './useFinance';
import { financeEvents, eventTarget, deliveryEvents } from './financeView';
import { nextDate, plusDays, reminderEvents, resolveReminder } from './reminderSchedule';
import { ReminderForm } from './ReminderForm';
import type { FinanceAction, FinanceTarget } from './finance';
import { type HomeDraft } from './HomeActions';
import { hiddenDestination } from './assistantProfile';
import { HiddenCommitment, hiddenTool } from './HiddenCommitment';
import { Dashboard } from './Dashboard';
import { webDemo } from './pulsoAgentApi';
import { PulseControls, useWorkspacePresence, type WorkspaceAgentProps } from './useWorkspacePresence';
import { usePulsoWorkspaceBridge, type Destination } from './usePulsoWorkspaceBridge';
import ProjectForm, { type ProjectDetails } from './ProjectForm';
import Projects from './Projects';
import Checklists from './Checklists';
import type { LocalTarget } from './paletteSearch';
import { prepareQuickTask } from './quickTask';
import type { Launch } from './welcomeDraft';
import { taskAt, taskReminders, withTaskReminder, type TaskRef } from './checklistContent';
import ChecklistForm, { type ChecklistDetails } from './ChecklistForm';
import ProjectOverview from './ProjectOverview';
import {
  localDate,
  uid,
  groupKey,
  normalizeGroup,
  duplicateProjectLists,
  copyChecklist,
  type Checklist,
  type DueEvent,
  type Reminder,
  type Project,
  type Workspace,
} from './model';
import { desktop, flush, persist, persistForm, saveFailure } from './storage';
import './checklists.css';

const WorkspaceAgent = webDemo
  ? lazy(() => import('./preview/PulsoWebDemo'))
  : desktop
    ? lazy(async () => {
        const { PulsoAgent } = await import('./PulsoAgent');
        return { default: ({ workspace }: WorkspaceAgentProps) => <PulsoAgent workspace={workspace} /> };
      })
    : null;

type Page = 'Inicio' | 'Proyectos' | 'Proyecto' | 'Checklists' | 'Vencimientos' | 'Finanzas' | 'Editor';
type ChecklistOrigin = Exclude<Page, 'Editor'>;
export default function App({ initial, launch }: { initial: Workspace; launch?: Launch }) {
  const [ws, setWs] = useState(initial),
    wsRef = useRef(initial);
  const [page, setPage] = useState<Page>('Inicio'),
    [projectId, setProjectId] = useState(initial.lastProject);
  const [homeDraft, editHomeDraft] = useState<HomeDraft>({ text: '' });
  const [recent, setRecent] = useState<string[]>([initial.lastChecklist]);
  const [pendingEvent, selectPendingEvent] = useState<string>();
  const [checklistId, setChecklistId] = useState(initial.lastChecklist);
  const [concentrating, setConcentrating] = useState(false);
  const [origin, setOrigin] = useState<ChecklistOrigin>('Checklists');
  const [linkedBlock, setLinkedBlock] = useState<{ id: string; list: string; section?: boolean }>();
  const [missingRecord, setMissingRecord] = useState(false);
  const [pendingDestination, setPendingDestination] = useState<Destination>();
  const [financeLink, setFinanceLink] = useState<FinanceLink>();
  const financeMemory = useRef<FinanceMemory>(new Map());
  const [projectOrigin, setProjectOrigin] = useState<'Inicio' | 'Proyectos' | 'Finanzas' | 'Vencimientos'>(
    'Proyectos'
  );
  const [checklistForm, setChecklistForm] = useState<{
    id?: string;
    copyId?: string;
    projectId?: string;
  } | null>(launch === 'list' ? {} : null);
  const [editingProject, setEditingProject] = useState<string | null>(null);
  const [closeFailed, setCloseFailed] = useState(false);
  const [receipt, setReceipt] = useState<{ message: string; open?: () => void } | undefined>(
    launch === 'task' ? { message: 'Tarea guardada · Bandeja de entrada' } : undefined
  );
  const feedback = useRef<HTMLDivElement>(null);
  const fromCapture = useRef(false);
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    setAnnouncement('');
    if (!receipt) return;
    const frame = requestAnimationFrame(() => setAnnouncement(receipt.message));
    return () => cancelAnimationFrame(frame);
  }, [receipt]);
  const reduced = useReducedMotionPreference();
  useLayoutEffect(() => {
    if (!receipt || !feedback.current) return;
    if (receipt.open) {
      const box = feedback.current;
      const timer = box.animate(reduced ? [] : [{ opacity: 1 }, { opacity: 0 }], {
        delay: 5860,
        duration: 140,
        easing: 'ease-in',
      });
      return trackNotice(box, timer, () => setReceipt(undefined));
    }
    const timer = setTimeout(() => setReceipt(undefined), 2300);
    return () => clearTimeout(timer);
  }, [receipt, reduced]);
  const [settings, setSettings] = useState(false);
  const { openSettings, setPending, agentsMonitor } = useSettings();
  const profile = useProfile();
  const assistant = !!profile?.device.assistant;
  const agents = !!profile?.device.agents && agentsApi.hasLiveSource();

  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [palette, setPalette] = useState<{
    mode: PaletteMode;
    kind: CaptureKind;
    keyboard?: boolean;
  } | null>(null);
  const paletteOpen = Boolean(palette);
  useEffect(() => {
    if (!paletteOpen) return;
    playCue('open');
    return () => playCue('close');
  }, [paletteOpen]);
  const [backupFailure, setBackupFailure] = useState('');
  useEffect(() => {
    if (!agents) setAgentsOpen(false);
  }, [agents]);
  useEffect(() => {
    if (desktop) return scheduleDailyBackup(setBackupFailure);
  }, []);
  useEffect(() => {
    let active = true;
    const syncVoice = () => {
      void voiceApi
        .status()
        .then((s) => {
          if (active) {
            setVoiceEnabled(s.settings.enabled);
            setVoiceRecording(s.isRecording);
          }
        })
        .catch(() => {});
    };
    syncVoice();
    const unlistenState = voiceApi.onStateChanged(syncVoice);
    if (!desktop) {
      return () => {
        active = false;
        unlistenState();
      };
    }
    let unlistenOpen: (() => void) | undefined;
    void listen('open-voice-settings', () => {
      if (active) openSettings({ section: 'voice', focus: 'voice' });
    }).then((fn) => {
      if (!active) fn();
      else unlistenOpen = fn;
    });
    return () => {
      active = false;
      unlistenState();
      unlistenOpen?.();
    };
  }, []);
  const [create, setCreate] = useState(launch === 'project'),
    [target, setTarget] = useState<FinanceTarget | null>(null);
  const [now, setNow] = useState(() => new Date());
  const finance = useFinance(localDate(now));
  const financeRead = {
    reading: finance.reading && (!finance.data || !!finance.error),
    failed: Boolean(finance.error),
    retry: finance.refresh,
  };
  const [selectedScope, setFinanceScope] = useState<FinanceScope>();
  const hasCompanyHistory =
    finance.data?.customers.length ||
    finance.data?.domains.length ||
    finance.data?.obligations?.some((o) => o.spaceId === 'company') ||
    finance.data?.budgets?.some((o) => o.spaceId === 'company') ||
    finance.data?.incomes.some((i) => i.spaceId === 'company') ||
    finance.data?.expenses.some((e) => e.spaceId === 'company');
  const financeScope: FinanceScope =
    selectedScope && finance.data?.spaces.some((s) => s.id === selectedScope.spaceId && !s.archived)
      ? selectedScope
      : { spaceId: hasCompanyHistory ? 'company' : 'personal', currency: 'ARS' };
  const [reminderForm, setReminderForm] = useState<{
    reminder?: Reminder;
    occurrence?: string;
    date?: string;
    task?: TaskRef;
  } | null>(null);
  const linkedReminders = useMemo(() => taskReminders(ws.checklists), [ws.checklists]);
  const allReminders = useMemo(
    () => [...(ws.reminders ?? []), ...Array.from(linkedReminders.values(), (r) => r.reminder)],
    [ws.reminders, linkedReminders]
  );
  const reminderOwner = reminderForm?.task && taskAt(ws, reminderForm.task);
  const [focusedReminder, setFocusedReminder] = useState<Reminder>();
  const commitments = useMemo(
    () => (finance.data ? financeEvents(finance.data, ws.projects) : deliveryEvents(ws.projects)),
    [finance.data, ws.projects]
  );
  const todayISO = localDate(now);
  const events = useMemo(
    () => [...commitments, ...reminderEvents(allReminders, todayISO, plusDays(todayISO, 31))],
    [commitments, allReminders, todayISO]
  );
  useEffect(() => {
    const today = localDate(now);
    const summary = (...kinds: DueEvent['kind'][]) => {
      if (finance.error) return 'No se pudo comprobar el total de compromisos.';
      if (!finance.data) return 'Todavía se están consultando los compromisos.';
      const due = events.filter((e) => kinds.includes(e.kind)).sort((a, b) => a.date.localeCompare(b.date));
      const count = due.filter((e) => e.date <= today).length;
      const next = due.find((e) => e.date > today);
      const date = next?.date.split('-').reverse().join('/');
      return [
        count ? 'Hay ' + count + (count === 1 ? ' vencimiento hasta hoy.' : ' vencimientos hasta hoy.') : '',
        next ? 'Próximo vencimiento el ' + date + '.' : '',
      ]
        .filter(Boolean)
        .join(' ');
    };
    setPending({
      finance: summary('Pago', 'Cobro', 'Suscripción'),
      clients: summary('Cobro'),
      billing: summary('Cobro'),
      domains: summary('Dominio'),
    });
  }, [events, finance.data, finance.error, now, setPending]);
  useEffect(() => {
    if (!profile || profile.options.finance || page !== 'Finanzas' || target || paletteOpen) return;
    // A second window can hide the section while an editor is still open here.
    const returnHome = () => {
      navigate('Inicio');
      document
        .querySelector<HTMLButtonElement>('.floating-nav-link[aria-label="Inicio"]')
        ?.focus({ preventScroll: true });
    };
    if (!document.querySelector('dialog[open]')) {
      returnHome();
      return;
    }
    const observer = new MutationObserver(() => {
      if (!document.querySelector('dialog[open]')) {
        observer.disconnect();
        returnHome();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [profile, page, target, paletteOpen]);
  const mainRef = useRef<HTMLElement>(null);
  const work = useWorkNavigation();
  const route =
    page === 'Editor' ? 'checklist:' + checklistId : page === 'Proyecto' ? 'project:' + projectId : page;
  const previousRoute = useRef(route);
  useLayoutEffect(() => {
    if ((launch === 'task' || launch === 'home') && document.activeElement === document.body) {
      const heading = mainRef.current?.querySelector<HTMLElement>('#pulse-home-title');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
  }, [launch]);
  const checklistOrigin = page === 'Editor' ? origin : page;
  const active = page === 'Editor' ? 'Checklists' : page === 'Proyecto' ? 'Proyectos' : page;
  const project = ws.projects.find((p) => p.id === projectId);
  const projectReturn =
    projectOrigin === 'Finanzas' && !profile?.options.finance ? 'Proyectos' : projectOrigin;
  const checklist = ws.checklists.find((c) => c.id === checklistId);
  const owner = checklist && ws.projects.find((p) => p.id === checklist.projectId);
  useEffect(() => {
    const refreshClock = () => setNow(new Date());
    const i = setInterval(refreshClock, 60000);
    window.addEventListener('focus', refreshClock);
    return () => {
      clearInterval(i);
      window.removeEventListener('focus', refreshClock);
    };
  }, []);
  useEffect(() => {
    const failed = () => setCloseFailed(true);
    window.addEventListener('workspace-close-failed', failed);
    return () => window.removeEventListener('workspace-close-failed', failed);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (document.querySelector('dialog:modal:not(.palette-backdrop)')) return;
        e.preventDefault();
        if (document.querySelector('.palette-modal[aria-busy="true"]')) return;
        setPalette((cur) => (cur ? null : { mode: 'jump', kind: 'task', keyboard: true }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useLayoutEffect(() => {
    if (previousRoute.current === route) return;
    previousRoute.current = route;
    const main = mainRef.current;
    if (main && work.enter(main)) return;
    // A row or dialog that opened the page may no longer own a focusable node.
    const origin = document.activeElement;
    if (!origin || origin === document.body || origin.getClientRects().length === 0) {
      const title = main?.querySelector<HTMLElement>('h1');
      if (title) {
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
      }
    }
  }, [route]);
  const update = useCallback((fn: (w: Workspace) => Workspace) => {
    const next = fn(wsRef.current);
    wsRef.current = next;
    setWs(next);
    persist(next);
  }, []);
  const deletions = useDeletionUndo(ws, update);
  async function saveForm(message: string, edit: (w: Workspace) => Workspace) {
    const next = edit(wsRef.current);
    await persistForm(next);
    wsRef.current = next;
    setWs(next);
    setReceipt({ message });
  }
  function navigate(next: Page, back = false) {
    work.leave(mainRef.current, page, next, back);
    setConcentrating(false);
    setPage(next);
  }
  function openProject(id: string, from: typeof projectOrigin = 'Proyectos') {
    setProjectOrigin(from);
    if (!wsRef.current.projects.some((p) => p.id === id)) {
      navigate('Proyectos');
      return;
    }
    if (wsRef.current.lastProject !== id) update((w) => ({ ...w, lastProject: id }));
    setProjectId(id);
    navigate('Proyecto');
  }
  async function saveProject(
    details: ProjectDetails,
    newGroupName?: string,
    copy?: { source: string; lists: boolean }
  ) {
    const id = editingProject ?? uid();
    await saveForm((copy ? 'Copia creada · ' : 'Proyecto guardado · ') + details.name, (w) => {
      if (copy && !w.projects.some((p) => p.id === copy.source))
        throw new Error('El proyecto original ya no está disponible.');
      const lists = copy?.lists ? duplicateProjectLists(w.checklists, copy.source, id) : [];
      let groups = w.groups;
      let groupId = details.groupId;
      if (newGroupName) {
        const name = normalizeGroup(newGroupName);
        const existing = groups.find((g) => groupKey(g.name) === groupKey(name));
        groupId = existing?.id ?? uid();
        if (!existing) groups = [...groups, { id: groupId, name, collapsed: false }];
      }
      const p: Project = { id, ...details, groupId };
      return {
        ...w,
        groups,
        lastProject: id,
        checklists: lists.length ? [...w.checklists, ...lists] : w.checklists,
        projects: editingProject
          ? w.projects.map((old) => (old.id === id ? { ...old, ...p } : old))
          : [...w.projects, p],
      };
    });
    if (!editingProject || page !== 'Proyecto') setProjectOrigin('Proyectos');
    setProjectId(id);
    setCreate(false);
    setEditingProject(null);
    navigate('Proyecto');
  }
  async function deleteProject(id: string) {
    if (
      finance.data?.services.some((s) => s.projectId === id) ||
      finance.data?.domains.some((d) => d.projectId === id) ||
      [
        ...(finance.data?.incomes ?? []),
        ...(finance.data?.expenses ?? []),
        ...(finance.data?.budgets ?? []),
        ...(finance.data?.obligations ?? []),
      ].some((r) => r.projectId === id)
    ) {
      await applyFinance({ type: 'unlinkProjectRelations', projectId: id });
    }
    update((w) => {
      const projects = w.projects.filter((p) => p.id !== id);
      return {
        ...w,
        projects,
        checklists: w.checklists.map((c) => (c.projectId === id ? { ...c, projectId: undefined } : c)),
        lastProject: w.lastProject === id ? (projects[0]?.id ?? '') : w.lastProject,
      };
    });
    setEditingProject(null);
    if (projectId === id) {
      setProjectId(wsRef.current.projects[0]?.id ?? '');
      navigate('Proyectos', true);
    }
  }
  async function createGroup(name: string) {
    const clean = normalizeGroup(name);
    if (!clean) return;
    await saveForm('Grupo creado · ' + clean, (w) => {
      if (w.groups.some((g) => groupKey(g.name) === groupKey(clean))) return w;
      return {
        ...w,
        groups: [...w.groups, { id: uid(), name: clean, collapsed: false }],
      };
    });
  }
  function deleteGroup(id: string) {
    update((w) => ({
      ...w,
      groups: w.groups.filter((g) => g.id !== id),
      projects: w.projects.map((p) => (p.groupId === id ? { ...p, groupId: undefined } : p)),
    }));
  }
  function openChecklist(id: string, from: ChecklistOrigin, blockId?: string, sectionId?: string) {
    if (!wsRef.current.checklists.some((c) => c.id === id)) {
      navigate('Checklists');
      return;
    }
    if (wsRef.current.lastChecklist !== id) update((w) => ({ ...w, lastChecklist: id }));
    setRecent((previous) => [id, ...previous.filter((key) => key !== id)].slice(0, 2));
    setOrigin(from);
    setLinkedBlock(
      blockId ? { id: blockId, list: id } : sectionId ? { id: sectionId, list: id, section: true } : undefined
    );
    setChecklistId(id);
    navigate('Editor');
  }
  async function saveChecklist(details: ChecklistDetails) {
    const source = wsRef.current.checklists.find((c) => c.id === checklistForm?.copyId);
    if (checklistForm?.copyId && !source) throw new Error('La checklist original ya no está disponible.');
    const copy = source && copyChecklist(source, details.projectId);
    const id = checklistForm?.id ?? copy?.id ?? uid();
    const existing = wsRef.current.checklists.find((c) => c.id === id);
    if (checklistForm?.id && !existing) throw new Error('La checklist ya no está disponible.');
    const edited: Checklist = {
      ...(existing ?? copy ?? { sections: [], loose: [] }),
      ...details,
      id,
    };
    await saveForm((copy ? 'Copia creada · ' : 'Checklist guardada · ') + details.name, (w) => ({
      ...w,
      lastChecklist: existing ? w.lastChecklist : id,
      checklists: existing ? w.checklists.map((c) => (c.id === id ? edited : c)) : [...w.checklists, edited],
    }));
    setChecklistForm(null);
    if (!existing) openChecklist(id, checklistOrigin);
  }
  function deleteChecklist(id: string) {
    update((w) => {
      const checklists = w.checklists.filter((c) => c.id !== id);
      return {
        ...w,
        checklists,
        lastChecklist: w.lastChecklist === id ? (checklists[0]?.id ?? '') : w.lastChecklist,
      };
    });
    setChecklistForm(null);
    if (page === 'Editor' && checklistId === id) {
      setChecklistId('');
      navigate(origin, true);
    }
  }
  const pendingRecord = events.find((e) => e.id === pendingEvent);
  const requiredTool = pendingRecord && hiddenTool(pendingRecord, profile?.options);
  useEffect(() => {
    if (!pendingEvent || requiredTool || !profile || !finance.data || finance.error) return;
    selectPendingEvent(undefined);
    if (pendingRecord) inspectEvent(pendingRecord);
    else setMissingRecord(true);
  }, [pendingEvent, requiredTool, profile, pendingRecord, finance.data, finance.error]);
  function inspectEvent(event: DueEvent) {
    if (hiddenTool(event, profile?.options)) {
      selectPendingEvent(event.id);
      return;
    }
    const destination = eventTarget(event);
    if (destination.kind === 'project')
      openProject(destination.id, page === 'Inicio' || page === 'Vencimientos' ? page : 'Proyectos');
    else if (destination.kind === 'reminder') {
      const reminder = allReminders.find((item) => item.id === destination.id);
      if (reminder)
        setReminderForm({
          reminder,
          occurrence: event.id.startsWith('occurrence:') ? event.date : undefined,
          task: linkedReminders.get(reminder.id)?.task,
        });
    } else setTarget(destination);
  }
  async function saveReminder(data: Omit<Reminder, 'id'>, quickId?: string) {
    const previous = reminderForm?.reminder;
    const reminder = { ...data, id: previous?.id ?? quickId ?? uid() };
    const task = reminderForm?.task;
    if (task) {
      await saveForm('Aviso guardado · ' + data.title, (w) => {
        const target = taskAt(w, task);
        if (!target || target.block.reminder?.id !== previous?.id) throw new Error('La tarea cambió.');
        return withTaskReminder(w, task, reminder);
      });
    } else
      await saveForm('Aviso guardado · ' + data.title, (w) => ({
        ...w,
        reminders: previous
          ? (w.reminders ?? []).map((item) => (item.id === previous.id ? reminder : item))
          : [...(w.reminders ?? []).filter((r) => r.id !== reminder.id), reminder],
      }));
    const occurrence = reminderForm?.occurrence;
    const focusDate =
      occurrence && reminder.repeat && previous?.date === reminder.date && previous.repeat === reminder.repeat
        ? occurrence
        : (nextDate(reminder, reminder.date) ?? reminder.date);
    setFocusedReminder({ ...reminder, date: focusDate });
    setReminderForm(null);
  }
  function deleteReminder(id: string) {
    deletions.removeReminder(id, reminderForm?.task);
    if (focusedReminder?.id === id) setFocusedReminder(undefined);
    setReminderForm(null);
  }
  async function applyFinance(action: FinanceAction) {
    try {
      await flush();
      await finance.apply(action);
      if (
        (action.type === 'createIncome' ||
          action.type === 'createExpense' ||
          action.type === 'plan' ||
          action.type === 'createTransfer') &&
        action.accountId
      ) {
        try {
          localStorage.setItem('pulso.finance.account.' + scopeKey(action), action.accountId);
        } catch {
          // A missing UI preference must never turn a committed posting into a failed save.
        }
      }
      if (
        action.type === 'deleteTransfer' ||
        action.type === 'deleteExpense' ||
        action.type === 'deleteIncome'
      )
        setReceipt({ message: 'Movimiento anulado' });
      if (action.type === 'createIncome' || action.type === 'updateIncome')
        setReceipt({ message: 'Ingreso guardado · ' + action.description });
      if (action.type === 'createExpense' || action.type === 'updateExpense')
        setReceipt({ message: 'Gasto guardado · ' + action.description });
      if (action.type === 'createRate') setReceipt({ message: 'Cotización guardada' });
      if (action.type === 'createExchange') setReceipt({ message: 'Conversión registrada' });
      if (action.type === 'deleteExchange') setReceipt({ message: 'Conversión anulada' });
      if (action.type === 'importMovements')
        setReceipt({ message: 'Importación completa · ' + action.rows.length + ' movimientos' });
      if (action.type === 'createTransfer')
        setReceipt({ message: 'Transferencia guardada · ' + action.description });
      if (action.type === 'plan')
        setReceipt({
          message:
            action.change.op === 'undo'
              ? 'Cambio anulado'
              : action.change.op === 'confirm'
                ? 'Movimiento confirmado'
                : 'Planificación guardada',
        });
      if (action.type === 'setOpening') setReceipt({ message: 'Saldo inicial guardado' });
      if (action.type === 'unlinkIncome')
        setReceipt({ message: 'Cuotas desvinculadas · ingreso conservado' });
      if (action.type === 'createSubscription')
        setReceipt({ message: 'Suscripción creada · ' + action.name });
      if (action.type === 'collect' || action.type === 'renew' || action.type === 'paySubscription')
        playCue('saved');
    } catch (reason) {
      playCue('error');
      throw reason;
    }
  }
  function openLocalTarget(target: LocalTarget) {
    if (target.kind === 'reminder') {
      const reminder = allReminders.find((r) => r.id === target.id);
      if (!reminder) return setMissingRecord(true);
      setReminderForm({
        reminder,
        occurrence: reminder.repeat ? nextDate(reminder, localDate(now)) : undefined,
        task: linkedReminders.get(reminder.id)?.task,
      });
      return;
    }
    if (
      !profile?.options.finance ||
      !finance.data ||
      finance.error ||
      target.scope.spaceId !== financeScope.spaceId ||
      !finance.data.spaces.some((s) => !s.archived && s.id === target.scope.spaceId)
    ) {
      setMissingRecord(true);
      return;
    }
    setFinanceScope(target.scope);
    setFinanceLink({ kind: target.kind, id: target.id, fromSearch: true });
    navigate('Finanzas');
  }
  async function saveQuickTask(
    destination: string,
    text: string,
    kind: 'task' | 'paragraph' = 'task',
    ids?: { list: string; task: string }
  ) {
    const { id, blockId, name, append } = prepareQuickTask(wsRef.current, destination, text, ids, kind);
    // Home stays interactive during the write. Never replace edits made while it was in flight.
    const base = wsRef.current;
    const next = append(base);
    await persistForm(next);
    if (wsRef.current === base) {
      wsRef.current = next;
      setWs(next);
    } else {
      update(append);
    }
    setReceipt({
      message: (kind === 'task' ? 'Tarea guardada · ' : 'Nota guardada · ') + name,
      open: () => {
        const list = wsRef.current.checklists.find((c) => c.id === id);
        if (
          !list ||
          ![...list.loose, ...list.sections.flatMap((s) => s.blocks)].some((b) => b.id === blockId)
        )
          return setMissingRecord(true);
        openChecklist(id, checklistOrigin, blockId);
      },
    });
    setRecent((previous) => [id, ...previous.filter((key) => key !== id)].slice(0, 2));
  }
  function addQuickTask(id: string, text: string) {
    update(prepareQuickTask(wsRef.current, id, text).append);
  }
  function toggleGroup(id: string) {
    update((w) =>
      id
        ? {
            ...w,
            groups: w.groups.map((g) => (g.id === id ? { ...g, collapsed: !g.collapsed } : g)),
          }
        : { ...w, ungroupedCollapsed: !w.ungroupedCollapsed }
    );
  }
  const presence = useWorkspacePresence(
    page,
    projectId,
    checklistId,
    ws,
    () => navigate('Inicio'),
    finance.data
  );
  const hiddenOrigin = pendingDestination && hiddenDestination(pendingDestination.kind, profile?.options);
  useEffect(() => {
    if (!pendingDestination || !profile || hiddenOrigin || !finance.data || finance.error) return;
    setPendingDestination(undefined);
    openPulsoTarget(pendingDestination);
  }, [pendingDestination, profile, hiddenOrigin, finance.data, finance.error]);
  function openPulsoTarget(dest: Destination) {
    const current = wsRef.current;
    const data = finance.data;
    const missing = () => setMissingRecord(true);
    if (hiddenDestination(dest.kind, profile?.options)) {
      setPendingDestination(dest);
      return;
    }
    switch (dest.kind) {
      case 'project':
        if (!dest.id) navigate('Proyectos');
        else if (current.projects.some((p) => p.id === dest.id)) openProject(dest.id);
        else missing();
        break;
      case 'checklist': {
        if (!dest.id) {
          navigate('Checklists');
          break;
        }
        const matches = dest.blockId
          ? current.checklists.filter(
              (c) =>
                c.loose.some((b) => b.id === dest.blockId) ||
                c.sections.some((s) => s.blocks.some((b) => b.id === dest.blockId))
            )
          : current.checklists.filter(
              (c) => c.id === dest.id && (!dest.sectionId || c.sections.some((s) => s.id === dest.sectionId))
            );
        const list = matches.length === 1 ? matches[0] : matches.find((c) => c.id === dest.id);
        if (!list) {
          missing();
          break;
        }
        openChecklist(list.id, 'Checklists', dest.blockId, dest.sectionId);
        break;
      }
      case 'event': {
        const event =
          events.find((e) => e.id === dest.id) ?? (dest.id && resolveReminder(allReminders, dest.id));
        if (event) inspectEvent(event);
        else if (dest.id) missing();
        else navigate('Vencimientos');
        break;
      }
      case 'plan':
        if (data?.plans.some((p) => p.id === dest.id)) setTarget({ kind: 'plan', id: dest.id });
        else missing();
        break;
      case 'obligation':
        if (data?.obligations.some((o) => o.id === dest.id)) setTarget({ kind: 'obligation', id: dest.id });
        else missing();
        break;
      case 'payout':
      case 'income':
      case 'expense':
      case 'account':
      case 'transfer': {
        const records =
          dest.kind === 'income'
            ? data?.incomes
            : dest.kind === 'expense'
              ? data?.expenses
              : dest.kind === 'account'
                ? data?.accounts
                : dest.kind === 'payout'
                  ? data?.payouts
                  : data?.transfers;
        const row = records?.find((r) => r.id === dest.id);
        if (row && data?.spaces.some((s) => s.id === row.spaceId && !s.archived)) {
          navigate('Finanzas');
          setFinanceScope({ spaceId: row.spaceId, currency: row.currency });
          setFinanceLink({ kind: dest.kind, id: row.id });
        } else missing();
        break;
      }
      case 'personalPayment': {
        const payment = data?.personalPayments.find((r) => r.id === dest.id);
        if (payment) setTarget({ kind: 'subscription', id: payment.subscriptionId, paymentId: payment.id });
        else missing();
        break;
      }
      case 'service':
      case 'installment': {
        const bill =
          dest.kind === 'installment' ? data?.installments.find((r) => r.id === dest.id) : undefined;
        const service = data?.services.find(
          (r) => r.id === (dest.kind === 'service' ? dest.id : bill?.serviceId)
        );
        if (service)
          setTarget({
            kind: 'customer',
            id: service.customerId,
            serviceId: service.id,
            installmentId: bill?.id,
          });
        else missing();
        break;
      }
      case 'domain':
      case 'customer':
      case 'subscription':
        if (
          (dest.kind === 'domain'
            ? data?.domains
            : dest.kind === 'customer'
              ? data?.customers
              : data?.subscriptions
          )?.some((row) => row.id === dest.id)
        )
          setTarget({ kind: dest.kind, id: dest.id });
        else missing();
        break;
      case 'finance':
        navigate('Finanzas');
        break;
      case 'voice':
        openSettings({ section: 'voice', focus: 'voice' });
        break;
      default:
        navigate('Inicio');
    }
  }
  usePulsoWorkspaceBridge(
    { ...presence.screen, label: presence.label },
    (next) => {
      wsRef.current = next;
      setWs(next);
    },
    openPulsoTarget,
    finance.refresh
  );
  return (
    <div
      className="shell"
      onKeyDown={(event) => {
        if (!receipt?.open || event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
        const input = mainRef.current?.querySelector<HTMLInputElement>('.ph-capture input');
        const open = feedback.current?.querySelector('button');
        if (!input || !open) return;
        // The notice lives outside the scrolling workspace. Offer it next to the empty capture.
        if (event.target === input && !input.value && !event.shiftKey) {
          event.preventDefault();
          fromCapture.current = true;
          open.focus();
        } else if (event.target === open && fromCapture.current) {
          if (event.shiftKey) event.preventDefault();
          input.focus();
        }
      }}
      data-concentrating={(concentrating && !!checklist) || undefined}
      data-pulso-sidebar={(assistant && presence.expanded && presence.sidebar) || undefined}
    >
      <a className="skip" href="#workspace">
        Ir al contenido
      </a>
      {(!concentrating || !checklist) && (
        <FloatingNavigation
          active={active}
          onNavigate={navigate}
          voiceEnabled={voiceEnabled}
          onToggleVoice={() => {
            const next = !voiceEnabled;
            void voiceApi
              .setEnabled(next)
              .then((saved) => setVoiceEnabled(saved.enabled))
              .catch(() => openSettings({ section: 'voice', focus: 'voice' }));
          }}
          onVoice={() => openSettings({ section: 'voice', focus: 'voice' })}
          onSound={() => openSettings({ section: 'voice', focus: 'sound' })}
          onPalette={() => setPalette({ mode: 'jump', kind: 'task' })}
          onData={() => setSettings(true)}
          onAgents={agents ? () => setAgentsOpen(true) : undefined}
          backupFailure={backupFailure}
        />
      )}
      <PulseControls.Provider value={assistant && WorkspaceAgent ? presence.controls : null}>
        <main ref={mainRef} id="workspace" tabIndex={-1} className="workspace">
          <div
            className={
              page === 'Inicio'
                ? 'home-page'
                : (page === 'Proyectos' && !ws.projects.length && !ws.groups.length) ||
                    (page === 'Checklists' && !ws.checklists.length)
                  ? 'page ev-start'
                  : 'page'
            }
            key={route}
            data-work-return={work.returning || undefined}
          >
            {page !== 'Inicio' &&
              page !== 'Editor' &&
              page !== 'Proyecto' &&
              (page !== 'Proyectos' || !!ws.projects.length || !!ws.groups.length) &&
              (page !== 'Finanzas' || !finance.data) && (
                <div className="page-heading">
                  <div>
                    <PageMotion as="h1" stage="title">
                      {page === 'Vencimientos' ? 'Agenda' : page}
                    </PageMotion>
                    {page === 'Proyectos' && (
                      <PageMotion as="p" stage="subtitle">
                        {ws.projects.length} {ws.projects.length === 1 ? 'proyecto' : 'proyectos'} ·{' '}
                        {ws.checklists.length} {ws.checklists.length === 1 ? 'checklist' : 'checklists'} en el
                        espacio
                      </PageMotion>
                    )}
                  </div>
                  {page === 'Proyectos' && (
                    <button className="button primary" onClick={() => setCreate(true)}>
                      <Plus size={17} />
                      Nuevo proyecto
                    </button>
                  )}
                  {page === 'Checklists' && ws.checklists.length > 0 && (
                    <button className="button primary" onClick={() => setChecklistForm({})}>
                      <Plus size={17} /> Nueva checklist
                    </button>
                  )}
                </div>
              )}
            {page === 'Finanzas' && (
              <ReadNotice area="finance" state={financeRead} hasLocal={!!finance.data} />
            )}
            {page === 'Inicio' && (
              <Dashboard
                pulseHost={assistant && WorkspaceAgent ? presence.setHost : undefined}
                localMode={presence.localMode}
                availability={presence.availability}
                onChat={presence.showChat}
                onNote={() => setPalette({ mode: 'capture', kind: 'note' })}
                onLocalTask={saveQuickTask}
                draft={homeDraft}
                editDraft={(draft) => {
                  if (assistant && draft.text) presence.keepLocal();
                  editHomeDraft(draft);
                }}
                recent={recent}
                onLists={() => navigate('Checklists')}
                onReminder={() => setReminderForm({ date: localDate(now) })}
                scope={financeScope}
                onSummary={() => {
                  if (!finance.data || !profile?.options.finance) return;
                  financeMemory.current.set(scopeKey(financeScope), {
                    view: 'Resumen',
                    month: finance.data.asOf.slice(0, 7),
                    filters: {},
                  });
                  navigate('Finanzas');
                }}
                ws={ws}
                events={events}
                loading={!finance.data && !finance.error}
                read={financeRead}
                now={now}
                financeData={finance.data}
                voiceRecording={voiceRecording}
                onProject={openProject}
                onFinance={() =>
                  profile?.options.finance ? navigate('Finanzas') : openSettings({ section: 'profile' })
                }
                onNewChecklist={() => setChecklistForm({})}
                onQuickTask={addQuickTask}
                agentsSnapshot={agentsMonitor.snapshot}
                agentsLoading={agentsMonitor.loading}
                onOpenAgents={() => setAgentsOpen(true)}
                onVoiceSettings={() => openSettings({ section: 'voice', focus: 'voice' })}
                onChecklist={(id, block) => openChecklist(id, 'Inicio', block)}
                onInspect={inspectEvent}
                onCalendar={() => navigate('Vencimientos')}
                onProjects={() => navigate('Proyectos')}
              />
            )}
            {page === 'Proyectos' && (
              <PageMotion stage="content">
                <Projects
                  index={work.index}
                  projects={ws.projects}
                  groups={ws.groups}
                  checklists={ws.checklists}
                  onOpen={openProject}
                  lastProject={ws.lastProject}
                  lastChecklist={ws.lastChecklist}
                  onResumeChecklist={(id) => openChecklist(id, 'Proyectos')}
                  onCreateProject={() => setCreate(true)}
                  onCreateGroup={createGroup}
                  ungroupedCollapsed={ws.ungroupedCollapsed}
                  onToggleGroup={toggleGroup}
                  onRenameGroup={(id, name) =>
                    saveForm('Grupo actualizado · ' + name, (w) => ({
                      ...w,
                      groups: w.groups.map((g) => (g.id === id ? { ...g, name } : g)),
                    }))
                  }
                  onDeleteGroup={deleteGroup}
                />
              </PageMotion>
            )}
            {page === 'Proyecto' && project && (
              <ProjectOverview
                key={project.id}
                project={project}
                onDuplicate={saveProject}
                workspace={ws}
                finance={finance.data}
                backLabel={projectReturn === 'Vencimientos' ? 'Agenda' : projectReturn}
                onBack={() => navigate(projectReturn, true)}
                onEdit={() => setEditingProject(project.id)}
                onApply={applyFinance}
                onOpenFinance={setTarget}
                onEconomy={(scope, id) => {
                  navigate('Finanzas');
                  setFinanceScope(scope);
                  setFinanceLink({ kind: 'project', id });
                }}
                onOpenChecklist={(id, block) => openChecklist(id, 'Proyecto', block)}
                onCreateChecklist={() => setChecklistForm({ projectId: project.id })}
                onAssociateChecklist={(id) =>
                  saveForm('Checklist asociada · ' + project.name, (w) => ({
                    ...w,
                    checklists: w.checklists.map((c) => (c.id === id ? { ...c, projectId: project.id } : c)),
                  }))
                }
                onChange={(patch, message) =>
                  saveForm(message + ' · ' + project.name, (w) => ({
                    ...w,
                    projects: w.projects.map((p) => (p.id === project.id ? { ...p, ...patch } : p)),
                  }))
                }
              />
            )}
            {page === 'Checklists' && (
              <PageMotion stage="content">
                <Checklists
                  onCreate={() => setChecklistForm({})}
                  onQuick={() => setPalette({ mode: 'capture', kind: 'task' })}
                  index={work.index}
                  checklists={ws.checklists}
                  projects={ws.projects}
                  onOpen={(id, block, section) => openChecklist(id, 'Checklists', block, section)}
                  onDuplicate={(copyId) => setChecklistForm({ copyId })}
                  onEdit={(id) => setChecklistForm({ id })}
                />
              </PageMotion>
            )}
            {page === 'Editor' && checklist && (
              <Editor
                checklist={checklist}
                concentrating={concentrating}
                onConcentration={setConcentrating}
                onTaskReminder={(block) =>
                  setReminderForm({
                    task: { listId: checklist.id, blockId: block.id },
                    reminder: block.reminder,
                  })
                }
                onDeleteBlock={(section, id) => deletions.removeBlock(checklist.id, section, id)}
                reveal={linkedBlock?.list === checklist.id ? linkedBlock : undefined}
                projectName={owner?.name}
                backLabel={
                  origin === 'Proyecto'
                    ? (project?.name ?? 'Proyectos')
                    : origin === 'Vencimientos'
                      ? 'Agenda'
                      : origin
                }
                onSettings={() => setChecklistForm({ id: checklist.id })}
                onBack={() => navigate(origin, true)}
                onChange={(edited) =>
                  update((w) => ({
                    ...w,
                    checklists: w.checklists.map((c) => (c.id === edited.id ? edited : c)),
                  }))
                }
              />
            )}
            {page === 'Vencimientos' && (
              <Secondary
                read={financeRead}
                detailOpen={!!target || !!reminderForm || !!pendingEvent}
                data={finance.data}
                projects={ws.projects}
                reminders={allReminders}
                apply={applyFinance}
                onOpen={setTarget}
                events={events}
                onInspect={inspectEvent}
                focusedReminder={focusedReminder}
                onCreateReminder={(date) => setReminderForm({ date })}
              />
            )}
            {page === 'Finanzas' && finance.data && (
              <FinancePage
                memory={financeMemory}
                link={financeLink}
                clearLink={() => setFinanceLink(undefined)}
                agenda={() => navigate('Vencimientos')}
                onProject={(id) => openProject(id, 'Finanzas')}
                scope={financeScope}
                onScope={setFinanceScope}
                data={finance.data}
                lastMovement={finance.lastMovement}
                detailOpen={!!target}
                projects={ws.projects}
                apply={applyFinance}
                onOpen={setTarget}
              />
            )}
          </div>
        </main>
      </PulseControls.Provider>
      {assistant && WorkspaceAgent && (
        <Suspense fallback={null}>
          <WorkspaceAgent
            workspace={presence}
            onDemoOpen={openPulsoTarget}
            onDemoTasks={(id, sectionId, tasks) => {
              const blocks = tasks.map((t) => ({ ...t, kind: 'task' as const, done: false }));
              update((w) => ({
                ...w,
                checklists: w.checklists.map((c) =>
                  c.id !== id
                    ? c
                    : sectionId
                      ? {
                          ...c,
                          sections: c.sections.map((s) =>
                            s.id === sectionId ? { ...s, blocks: [...s.blocks, ...blocks] } : s
                          ),
                        }
                      : { ...c, loose: [...c.loose, ...blocks] }
                ),
              }));
            }}
            onReminder={(title, date) =>
              update((w) => ({
                ...w,
                reminders: [...(w.reminders ?? []), { id: uid(), title, date, note: '' }],
              }))
            }
            demoContext={{
              ws,
              events,
              finance: profile?.options.finance ? finance.data : null,
              agentsEnabled: agents,
              financeEnabled: !!profile?.options.finance,
              loading: !finance.data && !finance.error,
              agentsSnapshot: agentsMonitor.snapshot,
              agentsLoading: agentsMonitor.loading,
            }}
          />
        </Suspense>
      )}
      {reminderForm && (
        <ReminderForm
          reminder={reminderForm.reminder}
          occurrence={reminderForm.occurrence}
          initialDate={reminderForm.date}
          task={reminderOwner}
          onGoToTask={
            reminderForm.task && page !== 'Editor'
              ? () => {
                  const task = reminderForm.task!;
                  setReminderForm(null);
                  if (taskAt(wsRef.current, task)) openChecklist(task.listId, checklistOrigin, task.blockId);
                  else setMissingRecord(true);
                }
              : undefined
          }
          onSave={saveReminder}
          onDelete={reminderForm.reminder ? () => deleteReminder(reminderForm.reminder!.id) : undefined}
          onClose={() => setReminderForm(null)}
        />
      )}
      {(create || editingProject) && (
        <ProjectForm
          project={ws.projects.find((p) => p.id === editingProject)}
          groups={ws.groups}
          onSave={saveProject}
          onDelete={editingProject ? () => deleteProject(editingProject) : undefined}
          onClose={() => {
            setCreate(false);
            setEditingProject(null);
          }}
        />
      )}
      {checklistForm && (
        <ChecklistForm
          key={checklistForm.copyId ? 'copy:' + checklistForm.copyId : (checklistForm.id ?? 'new')}
          checklist={ws.checklists.find((c) => c.id === checklistForm.id)}
          template={ws.checklists.find((c) => c.id === checklistForm.copyId)}
          onDuplicate={checklistForm.id ? () => setChecklistForm({ copyId: checklistForm.id }) : undefined}
          projectId={checklistForm.projectId}
          projects={ws.projects}
          onSave={saveChecklist}
          onDelete={checklistForm.id ? () => deleteChecklist(checklistForm.id!) : undefined}
          onClose={() => setChecklistForm(null)}
        />
      )}
      {closeFailed && (
        <Dialog title="No se guardaron los últimos cambios" onClose={() => setCloseFailed(false)}>
          <p className="dialog-description">
            {saveFailure() || 'No se pudo cerrar la ventana después de guardar.'}
          </p>
          <p>Pulso sigue abierto. Revisá los cambios y volvé a intentar el cierre.</p>
          <footer className="dialog-actions">
            <DialogDismiss className="button primary">Seguir editando</DialogDismiss>
          </footer>
        </Dialog>
      )}
      {pendingRecord && requiredTool && (
        <HiddenCommitment
          event={pendingRecord}
          tool={requiredTool}
          onClose={() => selectPendingEvent(undefined)}
        />
      )}
      {target && finance.data && (
        <DueDetail
          data={finance.data}
          projects={ws.projects}
          target={target}
          apply={applyFinance}
          onClose={() => setTarget(null)}
        />
      )}
      {hiddenOrigin && (
        <Dialog title={hiddenOrigin + ' está oculto'} onClose={() => setPendingDestination(undefined)}>
          <p className="dialog-description">
            La conversación incluye una referencia a <strong>{hiddenOrigin}</strong>. Volvé a mostrar la
            sección en Personalización para abrirla.
          </p>
          <footer className="dialog-actions">
            <DialogDismiss className="button subtle">Cancelar</DialogDismiss>
            <button className="button primary" onClick={() => openSettings({ section: 'profile' })}>
              Abrir Personalización
            </button>
          </footer>
        </Dialog>
      )}
      {missingRecord && (
        <Dialog title="Registro no disponible" onClose={() => setMissingRecord(false)}>
          <p>El registro ya no está en este espacio. La conversación se conserva en el historial.</p>
          <footer className="dialog-actions">
            <DialogDismiss className="button primary">Entendido</DialogDismiss>
          </footer>
        </Dialog>
      )}
      {settings && (
        <DataSettings data={finance.data} onClose={() => setSettings(false)} onImported={finance.refresh} />
      )}

      {agents && agentsOpen && (
        <AgentsDialog
          snapshot={agentsMonitor.snapshot}
          onRefresh={agentsMonitor.refresh}
          onClose={() => setAgentsOpen(false)}
        />
      )}
      <CommandPalette
        preferredAccount={
          page === 'Finanzas' && presence.screen.financeView === 'Movimientos'
            ? presence.screen.financeFilters?.accountId
            : undefined
        }
        scope={financeScope}
        open={Boolean(palette)}
        keyboard={palette?.keyboard}
        initialMode={palette?.mode ?? 'jump'}
        initialCaptureKind={palette?.kind ?? 'task'}
        ws={ws}
        finance={finance.data}
        read={financeRead}
        todayISO={localDate(now)}
        onClose={() => setPalette(null)}
        onNavigate={(next) => navigate(next)}
        onOpenProject={(id) => openProject(id)}
        onOpenChecklist={(id, block, section) => openChecklist(id, checklistOrigin, block, section)}
        onInspectTarget={(nextTarget) => setTarget(nextTarget)}
        onOpenNewProject={() => setCreate(true)}
        onOpenNewChecklist={() => setChecklistForm({})}
        onOpenVoice={() => openSettings({ section: 'voice', focus: 'voice' })}
        onOpenAssistant={
          assistant && WorkspaceAgent
            ? () => {
                if (page === 'Inicio') presence.showChat();
                else presence.open({}, true);
              }
            : undefined
        }
        onOpenAgents={agents ? () => setAgentsOpen(true) : undefined}
        onQuickTask={saveQuickTask}
        onQuickReminder={saveReminder}
        onMovement={applyFinance}
        onLocalTarget={openLocalTarget}
      />
      <div className="workspace-notices">
        <span role="status" aria-atomic="true" className="wk-visually-hidden">
          {announcement}
        </span>
        {receipt && (
          <div className="save-feedback" ref={feedback} key={receipt.message}>
            <Check size={15} aria-hidden="true" />
            <span aria-hidden="true">{receipt.message}</span>
            {receipt.open && (
              <button
                type="button"
                className="text-link"
                aria-description={receipt.message}
                onBlur={() => {
                  fromCapture.current = false;
                }}
                onClick={() => {
                  setReceipt(undefined);
                  receipt.open?.();
                }}
              >
                Abrir
              </button>
            )}
          </div>
        )}
        {agents && agentsMonitor.toast && (
          <div className="agent-toast" role="status" aria-live="polite">
            <span className="agent-dot" data-state="idle" aria-hidden="true" />
            <div className="agent-toast-body">
              <strong>{agentsMonitor.toast.providerLabel} terminó</strong>
              <small>{agentsMonitor.toast.title}</small>
            </div>
            <button
              type="button"
              className="text-link"
              onClick={() => {
                agentsMonitor.dismissToast();
                setAgentsOpen(true);
              }}
            >
              Ver
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Cerrar aviso"
              onClick={agentsMonitor.dismissToast}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {deletions.notices}
      </div>
    </div>
  );
}
