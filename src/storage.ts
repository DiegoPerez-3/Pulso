import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { validDate, validSchedule } from './reminderSchedule';
import { isTheme } from './themes';
import { waitForFinanceWrite } from './financeStorage';
import {
  seed,
  localDate,
  statuses,
  migrateWorkspace,
  groupKey,
  type Workspace,
  type LegacyWorkspace,
  type Project,
  type Checklist,
  type Block,
  type Reminder,
} from './model';

export const workspaceKey = 'personal-workspace.preview.v1';
const key = workspaceKey;
export const desktop = isTauri();
let latest: Workspace | null = null;
let revision = 0,
  saved = 0;
let writer: Promise<void> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
type SaveState = 'saved' | 'saving' | 'error';
let status: SaveState = 'saved';
let lastFailure = '';
const listeners = new Set<() => void>();
export const getSaveState = () => status;
export const saveFailure = () => lastFailure;
export const subscribeSave = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
function notify(next: SaveState) {
  if (next !== status) {
    status = next;
    listeners.forEach((fn) => fn());
  }
}
const validBlock = (b: Block) =>
  b &&
  typeof b.id === 'string' &&
  ['task', 'paragraph'].includes(b.kind) &&
  typeof b.text === 'string' &&
  typeof b.done === 'boolean';
const hasId = (o: { id: string }) => o && typeof o.id === 'string' && o.id.trim().length > 0;
const uniqueIds = (items: { id: string }[]) =>
  items.every(hasId) && new Set(items.map((o) => o.id)).size === items.length;
const named = (o: { id: string; name: string; color: string }) =>
  hasId(o) && typeof o.name === 'string' && !!o.name.trim() && typeof o.color === 'string';
const contentValid = (p: Pick<Checklist, 'sections' | 'loose'>) =>
  Array.isArray(p.sections) &&
  Array.isArray(p.loose) &&
  p.loose.every(validBlock) &&
  uniqueIds(p.sections) &&
  p.sections.every(
    (s) =>
      s &&
      typeof s.id === 'string' &&
      typeof s.title === 'string' &&
      Array.isArray(s.blocks) &&
      s.blocks.every(validBlock)
  ) &&
  uniqueIds([...p.loose, ...p.sections.flatMap((s) => s.blocks)]);
const optionalText = (value: unknown) => value == null || typeof value === 'string';
function validDates(project: Project) {
  if (project.startOn && project.dueOn && project.startOn > project.dueOn) return false;
  return [project.startOn, project.dueOn, project.deliveredOn].every((date) => {
    return date == null || validDate(date);
  });
}
function decode(ws: Workspace | LegacyWorkspace): Workspace {
  const invalid = new Error('El formato de los datos guardados no se puede abrir con esta versión.');
  if (
    !ws ||
    !Array.isArray(ws.projects) ||
    !uniqueIds(ws.projects) ||
    !ws.projects.every(
      (p) =>
        named(p) && statuses.includes(p.status) && (p.archived == null || typeof p.archived === 'boolean')
    ) ||
    typeof ws.lastProject !== 'string' ||
    !isTheme(ws.theme)
  )
    throw invalid;
  if (ws.version === 1) {
    if (!ws.projects.every((p) => optionalText(p.group) && contentValid(p))) throw invalid;
    return decode(migrateWorkspace(ws));
  }
  if (
    ws.version !== 2 ||
    !Array.isArray(ws.checklists) ||
    !Array.isArray(ws.groups) ||
    !uniqueIds(ws.groups) ||
    !uniqueIds(ws.checklists) ||
    typeof ws.lastChecklist !== 'string' ||
    typeof ws.ungroupedCollapsed !== 'boolean' ||
    (ws.reminders !== undefined && !Array.isArray(ws.reminders)) ||
    !ws.groups.every((g) => typeof g.name === 'string' && !!g.name.trim() && typeof g.collapsed === 'boolean')
  )
    throw invalid;
  const names = ws.groups.map((g) => groupKey(g.name));
  const groups = new Set(ws.groups.map((g) => g.id));
  const projects = new Set(ws.projects.map((p) => p.id));
  if (
    new Set(names).size !== names.length ||
    !ws.projects.every(
      (p) => optionalText(p.description) && validDates(p) && (p.groupId == null || groups.has(p.groupId))
    ) ||
    !ws.checklists.every(
      (c) => named(c) && contentValid(c) && (c.projectId == null || projects.has(c.projectId))
    ) ||
    (ws.lastProject && !projects.has(ws.lastProject)) ||
    (ws.lastChecklist && !ws.checklists.some((c) => c.id === ws.lastChecklist))
  )
    throw invalid;
  const reminderIds = new Set<string>();
  function validateReminder(r: Reminder) {
    if (
      !hasId(r) ||
      reminderIds.has(r.id) ||
      typeof r.title !== 'string' ||
      !r.title.trim() ||
      r.title.length > 120 ||
      typeof r.note !== 'string' ||
      r.note.length > 2000 ||
      !validSchedule(r)
    )
      throw invalid;
    reminderIds.add(r.id);
  }
  ws.reminders?.forEach(validateReminder);
  for (const c of ws.checklists) {
    for (const b of [...c.loose, ...c.sections.flatMap((s) => s.blocks)])
      if (b.reminder != null) validateReminder(b.reminder);
  }
  return ws;
}
export function persist(ws: Workspace) {
  latest = ws;
  revision++;
  notify('saving');
  if (!timer && !writer)
    timer = setTimeout(() => {
      timer = undefined;
      void flush().catch(() => {});
    }, 120);
}

// Finish earlier autosaves first. A rejected form draft must never get written
// by a later retry, pagehide or window close after the user cancels the form.
export async function persistForm(ws: Workspace) {
  await flush();
  const previous = latest;
  persist(ws);
  const attempt = revision;
  try {
    await flush();
  } catch (error) {
    if (revision === attempt && saved < attempt) {
      latest = previous;
      revision = saved;
      lastFailure = '';
      notify('saved');
    }
    throw error;
  }
}
export async function flush(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  if (writer) return writer;
  if (!latest || saved === revision) return;
  writer = (async () => {
    while (saved !== revision && latest) {
      const at = revision,
        data = JSON.stringify(latest);
      if (desktop) await invoke('save_workspace', { data });
      else localStorage.setItem(key, data);
      saved = at;
    }
    notify('saved');
  })();
  try {
    await writer;
    lastFailure = '';
  } catch (e) {
    lastFailure = e instanceof Error ? e.message : String(e);
    notify('error');
    throw e;
  } finally {
    writer = undefined;
  }
}

// Hiding keeps the webview alive. Only an explicit quit may end the process,
// and only after both stores have finished, including edits made while waiting.
let closing: Promise<void> | undefined;
let quitRequested = false;

function saveOnClose(quit: boolean) {
  quitRequested ||= quit;
  if (closing) return closing;
  closing = (async () => {
    try {
      do {
        await Promise.all([flush(), waitForFinanceWrite()]);
      } while (saved !== revision || waitForFinanceWrite());
      if (quitRequested) await invoke('quit_weekora');
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
      window.dispatchEvent(new Event('workspace-close-failed'));
      await invoke('show_main_after_save_error').catch(console.error);
    } finally {
      quitRequested = false;
      closing = undefined;
    }
  })();
  return closing;
}

export async function startWorkspace() {
  // The tray must also be able to quit from the workspace load-error screen.
  if (desktop) {
    await Promise.all([
      listen('workspace-hidden', () => saveOnClose(false)),
      listen('tray-quit-requested', () => saveOnClose(true)),
    ]);
  }
  const data = desktop
    ? await invoke<string | null>('load_workspace', {
        today: localDate(new Date()),
      })
    : localStorage.getItem(key);
  const document = data === null ? null : JSON.parse(data);
  const fresh =
    !desktop &&
    data === null &&
    new URLSearchParams(location.search).has('perfil-nuevo') &&
    !localStorage.getItem('pulso.local-profile.v1');
  if (fresh) {
    const generation = crypto.randomUUID();
    localStorage.setItem('weekora.finance.demo-profile.v1', generation);
    localStorage.setItem('pulso.fresh-demo.v1', generation);
  }
  const ws: Workspace = fresh
    ? {
        version: 2,
        theme: 'orbital',
        projects: [],
        checklists: [],
        groups: [],
        ungroupedCollapsed: false,
        lastProject: '',
        lastChecklist: '',
        reminders: [],
      }
    : data === null
      ? seed()
      : decode(document);
  if (data === null || document?.version === 1) {
    persist(ws);
    await flush();
  }
  if (!desktop) {
    // pagehide cannot await promises; localStorage is synchronous.
    addEventListener('pagehide', () => {
      if (saved !== revision && latest) {
        try {
          localStorage.setItem(key, JSON.stringify(latest));
        } catch {
          notify('error');
        }
      }
    });
  }
  return ws;
}
