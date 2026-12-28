import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Bell,
  NotebookPen,
  ArrowDownLeft,
  CalendarPlus,
  CheckSquare,
  CornerDownLeft,
  FolderOpen,
  Mic,
  Plus,
  Receipt,
  Search,
  X,
} from 'lucide-react';
import { Select } from './Select';
import { moveTabFocus } from './toolTabs';
import { ReminderFields } from './ReminderFields';
import type { Reminder, Schedule } from './model';
import { validSchedule } from './reminderSchedule';
import { checklistOptions, inboxName, normalizeQuery, searchContent } from './checklistContent';
import { money, progress, type Workspace } from './model';
import { financialIndex, reminderIndex, type LocalTarget } from './paletteSearch';
import { suggestedAccount } from './financeLedger';
import { categoryOptions, toCents } from './financeView';
import { OpeningNote } from './FinanceAccounts';
import { LoadingState, type ReadState } from './EmptyState';
import type { FinanceData, FinanceTarget, FinanceScope, FinanceAction } from './finance';
import { SearchGesture } from './pulse/PulseGesture';
import { useSettings } from './SettingsHost';
import { useProfile } from './localProfile';
import './command-palette.css';

type PageName = 'Inicio' | 'Proyectos' | 'Checklists' | 'Vencimientos' | 'Finanzas';

export type PaletteMode = 'jump' | 'capture';
export type CaptureKind = 'task' | 'note' | 'reminder' | 'expense' | 'income';
const captureTypes = [
  ['task', 'Tarea', CheckSquare],
  ['note', 'Nota', NotebookPen],
  ['reminder', 'Aviso', CalendarPlus],
  ['expense', 'Gasto', Receipt],
  ['income', 'Ingreso', ArrowDownLeft],
] as const;
const newMovement = (spaceId: string, accountId: string, date: string) => ({
  id: crypto.randomUUID(),
  spaceId,
  accountId,
  date,
  description: '',
  amount: '',
  category: 'none',
});

type PaletteItem = {
  id: string;
  title: string;
  subtitle: string;
  group: string;
  keywords: string;
  kindIcon:
    | 'page'
    | 'project'
    | 'checklist'
    | 'finance'
    | 'action'
    | 'agent'
    | 'voice'
    | 'note'
    | 'reminder'
    | 'account'
    | 'income'
    | 'expense';
  run: () => void;
};

export function parseAmountCents(raw: string): number | null {
  return toCents(raw.replace(/[$\s]/g, ''));
}

function ItemIcon({ kind }: { kind: PaletteItem['kindIcon'] }) {
  if (kind === 'note') return <NotebookPen size={16} />;
  if (kind === 'reminder') return <Bell size={16} />;
  if (kind === 'income') return <ArrowDownLeft size={16} />;
  if (kind === 'account' || kind === 'expense') return <Receipt size={16} />;
  if (kind === 'project') return <FolderOpen size={15} />;
  if (kind === 'checklist') return <CheckSquare size={15} />;
  if (kind === 'finance') return <Receipt size={15} />;
  if (kind === 'agent') return <Bot size={15} />;
  if (kind === 'voice') return <Mic size={15} />;
  if (kind === 'action') return <Plus size={15} />;
  return <Search size={15} />;
}

export function CommandPalette({
  open,
  keyboard,
  initialMode = 'jump',
  initialCaptureKind = 'task',
  ws,
  finance,
  read,
  todayISO,
  onClose,
  onNavigate,
  onOpenProject,
  onOpenChecklist,
  onInspectTarget,
  onOpenNewProject,
  onOpenNewChecklist,
  onOpenVoice,
  onOpenAgents,
  onOpenAssistant,
  onQuickTask,
  onQuickReminder,
  onMovement,
  onLocalTarget,
  scope,
  preferredAccount,
}: {
  open: boolean;
  keyboard?: boolean;
  initialMode?: PaletteMode;
  initialCaptureKind?: CaptureKind;
  ws: Workspace;
  finance: FinanceData | null;
  read: ReadState;
  todayISO: string;
  onClose: () => void;
  onNavigate: (page: PageName) => void;
  onOpenProject: (id: string) => void;
  onOpenChecklist: (id: string, blockId?: string, sectionId?: string) => void;
  onInspectTarget: (target: FinanceTarget) => void;
  onOpenNewProject: () => void;
  onOpenNewChecklist: () => void;
  onOpenVoice: () => void;
  onOpenAgents?: () => void;
  onOpenAssistant?: () => void;
  onQuickTask: (
    checklistId: string,
    text: string,
    kind: 'task' | 'paragraph',
    ids: { list: string; task: string }
  ) => Promise<void>;
  onQuickReminder: (data: Omit<Reminder, 'id'>, id: string) => Promise<void>;
  scope: FinanceScope;
  preferredAccount?: string;
  onLocalTarget: (target: LocalTarget) => void;
  onMovement: (data: Extract<FinanceAction, { type: 'createExpense' | 'createIncome' }>) => Promise<void>;
}) {
  const options = useProfile()?.options;
  const searchPartial =
    (options?.finance || options?.clients || options?.domains || options?.billing) &&
    (read.failed || read.reading);
  const { openSettings } = useSettings();
  const [mode, setMode] = useState<PaletteMode>(initialMode);
  const [captureKind, setCaptureKind] = useState<CaptureKind>(initialCaptureKind);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const resume = useRef<{ query: string; id: string; space: string } | null>(null);
  const financialSpace = options?.finance ? scope.spaceId : '';
  const [restoring, setRestoring] = useState('');

  const [taskChecklistId, setTaskChecklistId] = useState('');
  const [taskText, setTaskText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteList, setNoteList] = useState('');
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [replace, setReplace] = useState(false);
  const [blockIds, setBlockIds] = useState(() => ({ list: crypto.randomUUID(), task: crypto.randomUUID() }));
  const [reminderId, setReminderId] = useState(() => crypto.randomUUID());
  const [reminderTitle, setReminderTitle] = useState('');
  const [schedule, setSchedule] = useState<Schedule & { date: string }>({ date: todayISO });
  const [reminderNote, setReminderNote] = useState('');
  const financial = captureKind === 'income' || captureKind === 'expense';
  const isNote = captureKind === 'note';
  const income = captureKind === 'income';
  const movementLabel = income ? 'ingreso' : 'gasto';
  const [movements, setMovements] = useState(() => ({
    expense: newMovement(scope.spaceId, '', todayISO),
    income: newMovement(scope.spaceId, '', todayISO),
  }));
  const movementKind = income ? 'income' : 'expense';
  const {
    id: draft,
    spaceId,
    accountId,
    category,
    amount: expenseAmount,
    description: expenseDesc,
    date: expenseDate,
  } = movements[movementKind];
  function changeMovement(change: Partial<ReturnType<typeof newMovement>>) {
    setMovements((previous) => ({ ...previous, [movementKind]: { ...previous[movementKind], ...change } }));
  }
  const accounts = finance?.accounts.filter((a) => a.spaceId === spaceId && !a.archived) ?? [];
  const account = accounts.find((a) => a.id === accountId);
  const [captureError, setCaptureError] = useState('');
  const [saving, setSaving] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const resultsId = useId();
  const keyboardSelection = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const taskInputRef = useRef<HTMLInputElement>(null);
  const reminderInputRef = useRef<HTMLInputElement>(null);
  const expenseInputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const previous =
      initialMode === 'jump' && resume.current?.space === financialSpace ? resume.current : null;
    resume.current = null;
    setRestoring(previous?.id ?? '');
    setMode(initialMode);
    setCaptureKind(initialCaptureKind);
    setQuery(previous?.query ?? '');
    setSelectedIndex(0);
    setCaptureError('');
    setTaskText('');
    setNoteText('');
    setReplace(false);
    setBlockIds({ list: crypto.randomUUID(), task: crypto.randomUUID() });
    setReminderId(crypto.randomUUID());
    setReminderTitle('');
    setSchedule({ date: todayISO });
    setReminderNote('');
    const account =
      finance?.accounts.find(
        (a) =>
          !a.archived &&
          a.spaceId === scope.spaceId &&
          a.currency === scope.currency &&
          a.id === preferredAccount
      )?.id ?? (finance ? suggestedAccount(finance, scope) : '');
    setMovements({
      expense: newMovement(scope.spaceId, account, todayISO),
      income: newMovement(scope.spaceId, account, todayISO),
    });
    const preferredChecklist =
      ws.checklists.find((c) => c.id === ws.lastChecklist)?.id ?? ws.checklists[0]?.id ?? '';
    setTaskChecklistId(preferredChecklist);
    setNoteList(preferredChecklist);
  }, [open, initialMode, initialCaptureKind]);

  useEffect(() => {
    if (!open) return;
    const id = window.requestAnimationFrame(() => {
      if (mode === 'jump') {
        searchRef.current?.focus();
        if (searchRef.current?.value) searchRef.current.select();
      } else if (captureKind === 'task') {
        taskInputRef.current?.focus();
      } else if (captureKind === 'note') {
        noteRef.current?.focus();
      } else if (captureKind === 'reminder') {
        reminderInputRef.current?.focus();
      } else {
        expenseInputRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [open, mode, captureKind]);

  useLayoutEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current!;
    const opener = document.activeElement;
    dialog.toggleAttribute('data-pointer', !keyboard && !opener?.matches('button:focus-visible'));
    dialog.showModal();
    return () => {
      dialog.close();
      // The palette component stays mounted while its dialog is removed.
      if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, [open]);

  const searching = open && mode === 'jump' && !!query.trim();
  const local = useMemo(
    () =>
      searching
        ? [
            ...reminderIndex(ws, todayISO),
            ...(finance && options?.finance && !read.failed
              ? financialIndex(finance, ws.projects, scope.spaceId)
              : []),
          ]
        : [],
    [searching, ws, todayISO, options?.finance, read.failed, finance, scope.spaceId]
  );

  const allItems = useMemo<PaletteItem[]>(() => {
    if (!open || mode !== 'jump') return [];
    const items: PaletteItem[] = [
      {
        id: 'cap:task',
        title: 'Anotar tarea rápida',
        subtitle: 'Sumar a una checklist sin salir de acá',
        group: 'Anotar rápido',
        keywords: 'tarea checklist pendiente nueva',
        kindIcon: 'action',
        run: () => {
          setMode('capture');
          setCaptureKind('task');
        },
      },
      {
        id: 'cap:note',
        title: 'Anotar nota rápida',
        subtitle: 'Guardar un párrafo en una checklist',
        group: 'Anotar rápido',
        keywords: 'nota apunte',
        kindIcon: 'note',
        run: () => {
          setMode('capture');
          setCaptureKind('note');
        },
      },
      {
        id: 'cap:income',
        title: 'Registrar ingreso rápido',
        subtitle: 'Cargar un ingreso simple en Finanzas',
        group: 'Anotar rápido',
        keywords: 'ingreso finanzas',
        kindIcon: 'income',
        run: () => {
          setMode('capture');
          setCaptureKind('income');
        },
      },
      {
        id: 'cap:expense',
        title: 'Registrar gasto rápido',
        subtitle: 'Cargar un movimiento en Finanzas',
        group: 'Anotar rápido',
        keywords: 'gasto finanzas plata egreso compra',
        kindIcon: 'finance',
        run: () => {
          setMode('capture');
          setCaptureKind('expense');
        },
      },
      {
        id: 'cap:reminder',
        title: 'Crear aviso rápido',
        subtitle: 'Agendar recordatorio en Agenda',
        group: 'Anotar rápido',
        keywords: 'aviso recordatorio vencimiento agenda',
        kindIcon: 'action',
        run: () => {
          setMode('capture');
          setCaptureKind('reminder');
        },
      },
      {
        id: 'act:profile',
        title: 'Personalización',
        subtitle: 'Nombre y herramientas disponibles',
        group: 'Herramientas',
        keywords: 'ajustes perfil preferencias activar módulos',
        kindIcon: 'action',
        run: () => {
          onClose();
          openSettings({ section: 'profile' });
        },
      },
      {
        id: 'act:voice',
        title: 'Dictado por voz',
        subtitle: 'Configurar atajo, micrófono o estado',
        group: 'Herramientas',
        keywords: 'voz dictado microfono parakeet',
        kindIcon: 'voice',
        run: () => {
          onClose();
          onOpenVoice();
        },
      },
      {
        id: 'act:new-project',
        title: 'Nuevo proyecto',
        subtitle: 'Crear proyecto completo',
        group: 'Herramientas',
        keywords: 'nuevo proyecto crear',
        kindIcon: 'action',
        run: () => {
          onClose();
          onOpenNewProject();
        },
      },
      {
        id: 'act:new-checklist',
        title: 'Nueva checklist',
        subtitle: 'Crear checklist nueva',
        group: 'Herramientas',
        keywords: 'nueva checklist lista crear',
        kindIcon: 'action',
        run: () => {
          onClose();
          onOpenNewChecklist();
        },
      },
    ];

    if (onOpenAssistant)
      items.push({
        id: 'act:assistant',
        title: 'Consultar a Pulso',
        subtitle: 'Abrir el chat en esta pantalla',
        group: 'Herramientas',
        keywords: 'asistente ia conversación preguntar',
        kindIcon: 'agent',
        run: () => {
          onClose();
          window.requestAnimationFrame(onOpenAssistant);
        },
      });
    if (onOpenAgents)
      items.push({
        id: 'act:agents',
        title: 'Agentes y límites',
        subtitle: 'Ver Antigravity, Codex y uso local',
        group: 'Herramientas',
        keywords: 'agentes antigravity codex limites tokens cuota',
        kindIcon: 'agent',
        run: () => {
          onClose();
          onOpenAgents();
        },
      });

    const pages: Array<{ page: PageName; subtitle: string }> = [
      { page: 'Inicio', subtitle: 'Vista principal y radar' },
      { page: 'Proyectos', subtitle: 'Todos tus proyectos' },
      { page: 'Checklists', subtitle: 'Tareas y notas' },
      { page: 'Vencimientos', subtitle: 'Calendario, entregas y avisos' },
      { page: 'Finanzas', subtitle: 'Resumen, movimientos y cuentas' },
    ];
    for (const p of pages) {
      items.push({
        id: `page:${p.page}`,
        title: p.page === 'Vencimientos' ? 'Agenda' : p.page,
        subtitle: p.subtitle,
        group: 'Secciones',
        keywords: `${p.page} ${p.subtitle}`,
        kindIcon: 'page',
        run: () => {
          onClose();
          onNavigate(p.page);
        },
      });
    }

    for (const project of ws.projects) {
      items.push({
        id: `proj:${project.id}`,
        title: project.name,
        subtitle: project.archived ? 'Archivado · ' + project.status : project.status,
        group: 'Proyectos',
        keywords: `${project.archived ? 'archivado' : ''} ${project.name} ${project.status} ${project.description ?? ''}`,
        kindIcon: 'project',
        run: () => {
          onClose();
          onOpenProject(project.id);
        },
      });
    }

    for (const list of ws.checklists) {
      const counts = progress(list);
      const owner = ws.projects.find((p) => p.id === list.projectId)?.name;
      items.push({
        id: `chk:${list.id}`,
        title: list.name,
        subtitle: `${counts.done}/${counts.total} tareas${owner ? ` · ${owner}` : ''}`,
        group: 'Checklists',
        keywords: `${list.name} ${owner ?? ''}`,
        kindIcon: 'checklist',
        run: () => {
          onClose();
          onOpenChecklist(list.id);
        },
      });
    }

    if (finance) {
      for (const customer of options?.clients ? finance.customers : []) {
        items.push({
          id: `cust:${customer.id}`,
          title: customer.name,
          subtitle: options?.finance ? 'Cliente · Finanzas' : 'Cliente',
          group: options?.finance ? 'Finanzas' : 'Clientes',
          keywords: `${customer.name} cliente cobro`,
          kindIcon: 'finance',
          run: () => {
            onClose();
            onInspectTarget({ kind: 'customer', id: customer.id });
          },
        });
      }
      for (const domain of options?.domains ? finance.domains : []) {
        items.push({
          id: `dom:${domain.id}`,
          title: domain.name,
          subtitle: `Dominio · vence ${domain.dueDate}`,
          group: options?.finance ? 'Finanzas' : 'Dominios',
          keywords: `${domain.name} dominio`,
          kindIcon: 'finance',
          run: () => {
            onClose();
            onInspectTarget({ kind: 'domain', id: domain.id });
          },
        });
      }
      for (const sub of options?.finance ? finance.subscriptions : []) {
        items.push({
          id: `sub:${sub.id}`,
          title: sub.name,
          subtitle: `Suscripción · ${money(sub.priceCents / 100, sub.currency)}`,
          group: 'Finanzas',
          keywords: `${sub.name} suscripcion`,
          kindIcon: 'finance',
          run: () => {
            onClose();
            onInspectTarget({ kind: 'subscription', id: sub.id });
          },
        });
      }
    }

    for (const { target, ...hit } of local) {
      const { kind, id } = target;
      items.push({
        ...hit,
        id: 'local:' + kind + ':' + id,
        kindIcon:
          kind === 'reminder' || kind === 'account' || kind === 'income' || kind === 'expense'
            ? kind
            : 'finance',
        run: () => {
          onClose();
          onLocalTarget(target);
        },
      });
    }
    return options?.finance
      ? items
      : items.filter((item) => !['cap:expense', 'cap:income', 'page:Finanzas'].includes(item.id));
  }, [
    open,
    mode,
    options,
    openSettings,
    local,
    onLocalTarget,
    ws.projects,
    ws.checklists,
    finance,
    onClose,
    onNavigate,
    onOpenProject,
    onOpenChecklist,
    onInspectTarget,
    onOpenNewProject,
    onOpenNewChecklist,
    onOpenVoice,
    onOpenAgents,
    onOpenAssistant,
  ]);

  const filteredItems = useMemo(() => {
    if (!open || mode !== 'jump') return [];
    const cleanQuery = normalizeQuery(query);
    const tokens = cleanQuery.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return allItems.slice(0, 12);
    const score = (title: string) => {
      const low = normalizeQuery(title);
      if (low === cleanQuery) return 0;
      if (low.startsWith(cleanQuery)) return 1;
      if (low.includes(cleanQuery)) return 2;
      return 3;
    };
    const matches = allItems.filter((item) => {
      const hay = normalizeQuery(`${item.title} ${item.subtitle} ${item.group} ${item.keywords}`);
      return tokens.every((tok) => hay.includes(tok));
    });
    for (const hit of searchContent(ws.checklists, ws.projects, query)) {
      matches.push({
        id: JSON.stringify([hit.listId, hit.blockId, hit.sectionId]),
        title: hit.title,
        subtitle: hit.source,
        group: hit.kind === 'Párrafo' ? 'Nota' : hit.kind,
        keywords: '',
        kindIcon: hit.kind === 'Párrafo' ? 'note' : 'checklist',
        run: () => {
          onClose();
          onOpenChecklist(hit.listId, hit.blockId, hit.sectionId);
        },
      });
    }
    return matches
      .map((item) => ({ item, score: score(item.title) }))
      .sort((a, b) => a.score - b.score)
      .slice(0, 16)
      .map(({ item }) => item);
  }, [allItems, query, open, mode, ws.checklists, ws.projects, onClose, onOpenChecklist]);

  useLayoutEffect(() => {
    if (restoring && filteredItems.length) {
      const i = filteredItems.findIndex((item) => item.id === restoring);
      setSelectedIndex(Math.max(i, 0));
      keyboardSelection.current = i > 0;
      setRestoring('');
    }
  }, [filteredItems, restoring]);
  useEffect(() => {
    if (resume.current?.space !== financialSpace) resume.current = null;
    setSelectedIndex(0);
  }, [options, financialSpace, !!onOpenAssistant, !!onOpenAgents]);

  function chooseItem(item: PaletteItem) {
    if (
      query.trim() &&
      !item.id.startsWith('cap:') &&
      !item.id.startsWith('act:') &&
      !item.id.startsWith('page:')
    ) {
      resume.current = { query, id: item.id, space: financialSpace };
    }
    item.run();
  }

  useLayoutEffect(() => {
    if (open && mode === 'jump' && keyboardSelection.current) {
      document.getElementById(resultsId + '-' + selectedIndex)?.scrollIntoView({ block: 'nearest' });
    }
    keyboardSelection.current = false;
  }, [open, mode, resultsId, selectedIndex]);

  useEffect(() => {
    if (!options?.finance && financial) setCaptureKind('task');
  }, [financial, options?.finance]);

  if (!open) return null;

  function prefill(kind: 'task' | 'note' | 'reminder') {
    const existing = kind === 'note' ? noteText : kind === 'task' ? taskText : reminderTitle;
    const value = query.trim();
    const update = kind === 'note' ? setNoteText : kind === 'task' ? setTaskText : setReminderTitle;
    const conflict = !!existing.trim() && existing !== value;
    setReplace(conflict);
    if (!conflict) update(value);
    setCaptureError('');
    setCaptureKind(kind);
    setMode('capture');
  }

  async function submitCapture(e: React.FormEvent) {
    e.preventDefault();
    if (saving || replace) return;
    setCaptureError('');
    if (captureKind === 'task' || isNote) {
      const clean = (isNote ? noteText : taskText).trim();
      const destination = isNote ? noteList : taskChecklistId;
      if (!clean) {
        setCaptureError(isNote ? 'Escribí una nota.' : 'Escribí la tarea que querés guardar.');
        return;
      }
      if (!destination && ws.checklists.length) {
        setCaptureError('Elegí la checklist de destino.');
        return;
      }
      setSaving(true);
      try {
        await onQuickTask(destination, clean, isNote ? 'paragraph' : 'task', blockIds);
        onClose();
      } catch (error) {
        setCaptureError(error instanceof Error ? error.message : 'No se pudo agregar la tarea.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (captureKind === 'reminder') {
      const clean = reminderTitle.trim();
      if (!clean) {
        setCaptureError('Escribí el título del aviso.');
        return;
      }
      if (!validSchedule(schedule)) {
        setCaptureError('Revisá el horario y las fechas del aviso.');
        return;
      }
      setSaving(true);
      try {
        if (clean.length > 120) return setCaptureError('El aviso admite hasta 120 caracteres.');
        await onQuickReminder({ title: clean, ...schedule, note: reminderNote.trim() }, reminderId);
        onClose();
      } catch (error) {
        setCaptureError(error instanceof Error ? error.message : 'No se pudo guardar el aviso.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (
      !options?.finance ||
      !finance ||
      read.failed ||
      read.reading ||
      !finance.spaces.some((s) => s.id === spaceId && !s.archived) ||
      !categoryOptions(finance, spaceId).some((c) => c.value === category)
    ) {
      setCaptureError('Revisá el espacio, la cuenta y la categoría antes de guardar.');
      return;
    }
    const cleanDesc = expenseDesc.trim();
    const amountCents = parseAmountCents(expenseAmount);
    if (!cleanDesc) {
      setCaptureError('Escribí una descripción para el ' + movementLabel + '.');
      return;
    }
    if (!amountCents || amountCents <= 0) {
      setCaptureError('Ingresá un monto válido mayor a cero.');
      return;
    }
    if (!expenseDate || expenseDate > todayISO) {
      setCaptureError('Elegí una fecha de pago hasta hoy.');
      return;
    }
    if (!account) {
      setCaptureError('Elegí una cuenta activa para el ' + movementLabel + '.');
      return;
    }
    setSaving(true);
    try {
      await onMovement({
        ...(income
          ? { type: 'createIncome' as const }
          : { type: 'createExpense' as const, treatment: 'operating' as const }),
        id: draft,
        spaceId,
        accountId: account.id,
        currency: account.currency,
        categoryId: category === 'none' ? null : category,
        description: cleanDesc,
        paidOn: expenseDate || todayISO,
        amountCents,
      });
      onClose();
    } catch (error) {
      setCaptureError(
        error instanceof Error ? error.message : 'No se pudo guardar el ' + movementLabel + '.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="palette-backdrop"
      aria-label="Paleta rápida de Pulso"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      onMouseDown={(e) => {
        if (!saving && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="palette-modal" inert={saving} aria-busy={saving}>
        <div className="palette-head">
          <div className="palette-tabs" role="tablist" aria-label="Modo" onKeyDown={moveTabFocus}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'jump'}
              tabIndex={mode === 'jump' ? 0 : -1}
              className="palette-tab"
              onClick={() => {
                setReplace(false);
                setCaptureError('');
                setMode('jump');
              }}
            >
              <Search size={14} aria-hidden="true" /> Ir a
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'capture'}
              tabIndex={mode === 'capture' ? 0 : -1}
              className="palette-tab"
              onClick={() => setMode('capture')}
            >
              <Plus size={15} aria-hidden="true" /> Anotar rápido
            </button>
          </div>
          <button type="button" className="palette-close" aria-label="Cerrar paleta" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {mode === 'jump' ? (
          <>
            <label className="palette-search-row">
              <Search size={21} aria-hidden="true" />
              <input
                ref={searchRef}
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded="true"
                aria-controls={resultsId}
                aria-activedescendant={
                  filteredItems[selectedIndex] ? resultsId + '-' + selectedIndex : undefined
                }
                value={query}
                onChange={(e) => {
                  setRestoring('');
                  setSelectedIndex(0);
                  setQuery(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    keyboardSelection.current = true;
                    setSelectedIndex((i) =>
                      filteredItems.length === 0 ? 0 : (i + 1) % filteredItems.length
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    keyboardSelection.current = true;
                    setSelectedIndex((i) =>
                      filteredItems.length === 0 ? 0 : (i - 1 + filteredItems.length) % filteredItems.length
                    );
                  } else if (e.key === 'Enter' && filteredItems[selectedIndex]) {
                    e.preventDefault();
                    chooseItem(filteredItems[selectedIndex]);
                  }
                }}
                placeholder="Buscar tareas, notas, avisos o acciones…"
                aria-label="Buscar en Pulso"
              />
            </label>

            <div id={resultsId} className="palette-results" role="listbox" aria-label="Resultados">
              {filteredItems.length > 0 &&
                filteredItems.map((item, idx) => (
                  <button
                    key={item.id}
                    id={resultsId + '-' + idx}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={idx === selectedIndex}
                    className="palette-item"
                    data-active={idx === selectedIndex ? 'true' : undefined}
                    onMouseMove={() => setSelectedIndex(idx)}
                    data-kind={item.kindIcon}
                    onClick={() => chooseItem(item)}
                  >
                    <span className="palette-item-icon" data-kind={item.kindIcon} aria-hidden="true">
                      <ItemIcon kind={item.kindIcon} />
                    </span>
                    <span className="palette-item-copy">
                      <strong>{item.title}</strong>
                      <small>{item.subtitle}</small>
                    </span>
                    <span className="palette-item-group">{item.group}</span>
                  </button>
                ))}
            </div>
            {(filteredItems.length === 0 || searchPartial) && (
              <div className="palette-empty">
                {searchPartial ? (
                  read.failed ? (
                    <div>
                      <span role="alert">No se pudieron comprobar todos los resultados.</span>{' '}
                      <button
                        type="button"
                        className="text-link"
                        disabled={read.reading}
                        onClick={read.retry}
                      >
                        Volver a intentar
                      </button>
                    </div>
                  ) : (
                    <LoadingState label="Completando la búsqueda…" />
                  )
                ) : (
                  <>
                    {query.trim() && <SearchGesture query={query} />}
                    <span role="status">Sin coincidencias. Usá este texto para crear algo.</span>
                    <div className="capture-kinds">
                      <button type="button" className="text-link" onClick={() => prefill('task')}>
                        Anotar rápido
                      </button>
                      <button type="button" className="text-link" onClick={() => prefill('note')}>
                        Crear nota
                      </button>
                      <button type="button" className="text-link" onClick={() => prefill('reminder')}>
                        Crear aviso
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="palette-keyboard">
              <span>
                <kbd>↑</kbd>
                <kbd>↓</kbd> Recorrer
              </span>
              <span>
                <kbd>↵</kbd> Abrir
              </span>
              <span>
                <kbd>Esc</kbd> Cerrar
              </span>
            </div>
          </>
        ) : (
          <form className="palette-capture" onSubmit={(e) => void submitCapture(e)}>
            <div
              className="capture-kinds"
              role="tablist"
              aria-label="Tipo de registro"
              onKeyDown={moveTabFocus}
            >
              {captureTypes.map(([kind, label, Icon]) =>
                (kind === 'income' || kind === 'expense') && !options?.finance ? null : (
                  <button
                    key={kind}
                    type="button"
                    role="tab"
                    aria-selected={captureKind === kind}
                    tabIndex={captureKind === kind ? 0 : -1}
                    className="capture-kind-btn"
                    onClick={() => {
                      setReplace(false);
                      setCaptureError('');
                      setCaptureKind(kind);
                    }}
                  >
                    <Icon size={14} /> {label}
                  </button>
                )
              )}
            </div>
            {replace && (
              <div className="capture-replace" role="status">
                Ya hay un borrador. ¿Querés reemplazarlo por el texto de la búsqueda?
                <button type="button" className="text-link" onClick={() => setReplace(false)}>
                  Conservar
                </button>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => {
                    (isNote ? setNoteText : captureKind === 'task' ? setTaskText : setReminderTitle)(
                      query.trim()
                    );
                    setReplace(false);
                  }}
                >
                  Reemplazar
                </button>
              </div>
            )}

            {(captureKind === 'task' || isNote) && (
              <div className="capture-fields">
                <label className="field">
                  <span>{isNote ? 'Nota' : 'Tarea'}</span>
                  {isNote ? (
                    <textarea
                      ref={noteRef}
                      rows={4}
                      value={noteText}
                      onChange={(e) => {
                        setCaptureError('');
                        setNoteText(e.target.value);
                      }}
                      placeholder="Escribí lo que quieras recordar…"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.ctrlKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          e.currentTarget.form?.requestSubmit();
                        }
                      }}
                    />
                  ) : (
                    <input
                      ref={taskInputRef}
                      type="text"
                      value={taskText}
                      onChange={(e) => {
                        setCaptureError('');
                        setTaskText(e.target.value);
                      }}
                      placeholder="¿Qué tenés que hacer?"
                    />
                  )}
                </label>
                {ws.checklists.length ? (
                  <Select
                    label="Checklist destino"
                    value={isNote ? noteList : taskChecklistId}
                    onValueChange={isNote ? setNoteList : setTaskChecklistId}
                    options={checklistOptions(ws.checklists, ws.projects)}
                  />
                ) : (
                  <p className="capture-inbox">
                    <CheckSquare size={15} />
                    {inboxName} · Se crea al guardar
                  </p>
                )}
              </div>
            )}

            {captureKind === 'reminder' && (
              <div className="capture-fields">
                <label className="field">
                  <span>Aviso</span>
                  <input
                    ref={reminderInputRef}
                    type="text"
                    maxLength={120}
                    value={reminderTitle}
                    onChange={(e) => {
                      setCaptureError('');
                      setReminderTitle(e.target.value);
                    }}
                    placeholder="Ej: Pagar hosting o enviar presupuesto"
                  />
                </label>
                <ReminderFields
                  value={schedule}
                  change={(v) => {
                    setCaptureError('');
                    setSchedule(v);
                  }}
                />
                <label className="field">
                  <span>Nota breve (opcional)</span>
                  <input
                    type="text"
                    maxLength={2000}
                    value={reminderNote}
                    onChange={(e) => {
                      setCaptureError('');
                      setReminderNote(e.target.value);
                    }}
                    placeholder="Detalle"
                  />
                </label>
              </div>
            )}

            {financial && options?.finance && (
              <div className="capture-fields">
                {finance && (
                  <div className="capture-row-2">
                    <Select
                      label={'Espacio del ' + movementLabel}
                      value={spaceId}
                      options={finance.spaces
                        .filter((s) => !s.archived)
                        .map((s) => ({ value: s.id, label: s.name }))}
                      onValueChange={(id) => {
                        changeMovement({
                          spaceId: id,
                          category: 'none',
                          accountId: suggestedAccount(finance, {
                            spaceId: id,
                            currency: finance.spaces.find((s) => s.id === id)!.currency,
                          }),
                        });
                      }}
                    />
                    <Select
                      label={'Cuenta del ' + movementLabel}
                      value={accountId}
                      options={accounts.map((a) => ({ value: a.id, label: a.name + ' · ' + a.currency }))}
                      onValueChange={(accountId) => changeMovement({ accountId })}
                    />
                  </div>
                )}
                <label className="field">
                  <span>Descripción del {movementLabel}</span>
                  <input
                    ref={expenseInputRef}
                    type="text"
                    value={expenseDesc}
                    onChange={(e) => changeMovement({ description: e.target.value })}
                    placeholder={income ? 'Ej. Honorarios' : 'Ej. Café, Internet o proveedor'}
                  />
                </label>
                <div className="capture-row-2">
                  <label className="field">
                    <span>Monto ({account?.currency ?? scope.currency})</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={expenseAmount}
                      onChange={(e) => changeMovement({ amount: e.target.value })}
                      placeholder="Ej: 15000"
                    />
                  </label>
                  <label className="field">
                    <span>Fecha</span>
                    <input
                      type="date"
                      required
                      max={todayISO}
                      value={expenseDate}
                      onChange={(e) => changeMovement({ date: e.target.value })}
                    />
                  </label>
                </div>
              </div>
            )}

            {financial && options?.finance && finance && (
              <>
                <Select
                  label={'Categoría del ' + movementLabel}
                  value={category}
                  options={categoryOptions(finance, spaceId)}
                  onValueChange={(category) => changeMovement({ category })}
                />
                <OpeningNote account={account} day={expenseDate} />
              </>
            )}
            {captureError && (
              <p
                className="capture-error"
                role="alert"
                tabIndex={-1}
                ref={(e) => {
                  e?.focus();
                }}
              >
                {captureError}
              </p>
            )}

            <div className="capture-footer">
              <small>
                {isNote
                  ? 'Enter para otra línea · Ctrl + Enter para guardar'
                  : 'Enter para guardar · Esc para cerrar'}
              </small>
              <div className="capture-actions">
                <button type="button" className="button subtle" onClick={onClose}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="button primary"
                  disabled={saving || replace || (financial && !options?.finance)}
                >
                  <CornerDownLeft size={14} />
                  {saving ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
