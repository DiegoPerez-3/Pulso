import type { Block, Checklist, Project, Reminder, Workspace } from './model';

export const inboxName = 'Bandeja de entrada';
export function checklistOptions(lists: Checklist[], projects: Project[]) {
  const owners = new Map(projects.map((p) => [p.id, p.name]));
  const names = new Map<string, number>();
  const used = new Set<string>();
  for (const c of lists) names.set(c.name, (names.get(c.name) ?? 0) + 1);
  return lists.map((c) => {
    const owner = owners.get(c.projectId ?? '') ?? 'Sin proyecto';
    const base = names.get(c.name) === 1 ? c.name : c.name + ' · ' + owner;
    let label = base;
    for (let n = 2; used.has(label); n++) label = base + ' (' + n + ')';
    used.add(label);
    return { value: c.id, label, owner };
  });
}

export const normalizeQuery = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
export type ContentHit = {
  listId: string;
  blockId?: string;
  sectionId?: string;
  title: string;
  source: string;
  kind: string;
};
export function searchContent(lists: Checklist[], projects: Project[], query: string) {
  const tokens = normalizeQuery(query).split(/\s+/).filter(Boolean);
  const hits: ContentHit[] = [];
  if (!tokens.length) return hits;
  const options = checklistOptions(lists, projects);
  for (const [index, list] of lists.entries()) {
    const { label, owner } = options[index];
    const origin = label === list.name ? label + ' · ' + owner : label;
    const context = normalizeQuery(origin);
    function match(text: string, kind: string, blockId?: string, sectionId?: string, section?: string) {
      if (!text.trim()) return;
      const normalized = normalizeQuery(text);
      if (!tokens.some((t) => normalized.includes(t))) return;
      const source = section ? origin + ' · ' + section : origin;
      const hay = normalized + ' ' + context + ' ' + normalizeQuery(section ?? '');
      if (!tokens.every((t) => hay.includes(t))) return;
      const compact = text.trim().replace(/\s+/g, ' ');
      const first = tokens.find((t) => normalized.includes(t))!;
      const start = Math.max(0, normalizeQuery(compact).indexOf(first) - 40);
      const title =
        (start ? '…' : '') + compact.slice(start, start + 140) + (start + 140 < compact.length ? '…' : '');
      hits.push({ listId: list.id, blockId, sectionId, kind, source, title });
    }
    function blockHit(b: Block, section?: string) {
      const before = hits.length;
      match(
        b.text,
        b.kind === 'paragraph' ? 'Párrafo' : b.done ? 'Tarea hecha' : 'Tarea',
        b.id,
        undefined,
        section
      );
      // A completed task still owns its reminder. Reveal the task without rescheduling it.
      if (hits.length === before && b.done && b.kind === 'task' && b.reminder) {
        match(
          [b.reminder.title, b.reminder.note].filter(Boolean).join(' · '),
          'Aviso pausado',
          b.id,
          undefined,
          section
        );
      }
    }
    for (const b of list.loose) {
      blockHit(b);
    }
    for (const s of list.sections) {
      match(s.title, 'Sección', undefined, s.id);
      for (const b of s.blocks) {
        blockHit(b, s.title);
      }
    }
  }
  return hits;
}

export type TaskRef = { listId: string; blockId: string };
export function taskAt(ws: Workspace, ref: TaskRef) {
  const list = ws.checklists.find((c) => c.id === ref.listId);
  if (!list) return;
  const block =
    list.loose.find((b) => b.id === ref.blockId) ??
    list.sections.flatMap((s) => s.blocks).find((b) => b.id === ref.blockId);
  if (block?.kind === 'task') return { list, block };
}

export function withTaskReminder(ws: Workspace, ref: TaskRef, reminder?: Reminder): Workspace {
  const target = taskAt(ws, ref);
  if (!target) return ws;
  const replace = (b: Block) => (b === target.block ? { ...b, reminder } : b);
  const list = target.list;
  const next = {
    ...list,
    loose: list.loose.map(replace),
    sections: list.sections.map((s) =>
      s.blocks.includes(target.block) ? { ...s, blocks: s.blocks.map(replace) } : s
    ),
  };
  return { ...ws, checklists: ws.checklists.map((c) => (c === list ? next : c)) };
}

export function taskReminders(lists: Checklist[]) {
  const result = new Map<string, { task: TaskRef; reminder: Reminder }>();
  for (const list of lists) {
    const collect = (b: Block) => {
      if (b.reminder && b.kind === 'task' && !b.done) {
        result.set(b.reminder.id, { task: { listId: list.id, blockId: b.id }, reminder: b.reminder });
      }
    };
    list.loose.forEach(collect);
    for (const s of list.sections) s.blocks.forEach(collect);
  }
  return result;
}
