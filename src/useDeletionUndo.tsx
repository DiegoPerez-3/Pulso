import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { Trash2, Undo2 } from 'lucide-react';
import { taskAt, withTaskReminder, type TaskRef } from './checklistContent';
import type { Block, Reminder, Workspace } from './model';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { trackNotice } from './noticeTimer';
import { reminderEventId } from './reminderSchedule';
import './deletion-undo.css';

type Position = { index: number; before?: string; after?: string };
type Removal = Position &
  (
    | { kind: 'block'; list: string; section: string | null; value: Block }
    | { kind: 'reminder'; value: Reminder; task?: TaskRef }
  );
type Batch = { key: string; entries: Removal[] };
type Change = (edit: (current: Workspace) => Workspace) => void;

function position(items: { id: string }[], index: number): Position {
  return { index, before: items[index + 1]?.id, after: items[index - 1]?.id };
}

// Neighbor IDs keep the original order even if rows were inserted while the toast was visible.
function insert<T extends { id: string }>(items: T[], row: T, place: Position): T[] {
  const before = items.findIndex((item) => item.id === place.before);
  const after = items.findIndex((item) => item.id === place.after);
  const index = before >= 0 ? before : after >= 0 ? after + 1 : place.index;
  const next = items.slice();
  next.splice(index, 0, row);
  return next;
}

function restore(current: Workspace, entry: Removal): Workspace {
  if (entry.kind === 'reminder') {
    if (entry.task) {
      const target = taskAt(current, entry.task);
      return target && !target.block.reminder ? withTaskReminder(current, entry.task, entry.value) : current;
    }
    const rows = current.reminders ?? [];
    if (rows.some((row) => row.id === entry.value.id)) return current;
    return { ...current, reminders: insert(rows, entry.value, entry) };
  }
  const list = current.checklists.find((c) => c.id === entry.list);
  if (!list) return current;
  const exists = (b: Block) => b.id === entry.value.id;
  if (list.loose.some(exists) || list.sections.some((s) => s.blocks.some(exists))) return current;
  const section = list.sections.find((s) => s.id === entry.section);
  const next = section
    ? {
        ...list,
        sections: list.sections.map((s) =>
          s === section ? { ...s, blocks: insert(s.blocks, entry.value, entry) } : s
        ),
      }
    : { ...list, loose: insert(list.loose, entry.value, entry) };
  return { ...current, checklists: current.checklists.map((c) => (c === list ? next : c)) };
}

function describe(entries: Removal[]) {
  const first = entries[0];
  if (first.kind === 'reminder')
    return entries.length === 1 ? 'Aviso eliminado' : entries.length + ' avisos eliminados';
  const onlyTasks = entries.every((e) => e.kind === 'block' && e.value.kind === 'task');
  const onlyParagraphs = entries.every((e) => e.kind === 'block' && e.value.kind === 'paragraph');
  if (entries.length === 1) return onlyTasks ? 'Tarea eliminada' : 'Párrafo eliminado';
  return (
    entries.length +
    (onlyTasks ? ' tareas eliminadas' : onlyParagraphs ? ' párrafos eliminados' : ' bloques eliminados')
  );
}

function Notice({
  batch,
  listName,
  expire,
  undo,
}: {
  batch: Batch;
  listName?: string;
  expire: (group: Batch) => void;
  undo: (group: Batch) => void;
}) {
  const reduced = useReducedMotionPreference();
  const present = useIsPresent();
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!present) return;
    const el = box.current!;
    // One clock for the visual countdown and the action, independent of React renders.
    const timer = bar.current!.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], {
      duration: 5000,
      fill: 'forwards',
    });
    return trackNotice(el, timer, () => expire(batch));
  }, [batch, present, expire]);

  const { entries } = batch;
  const first = entries[0];
  const detail = first.kind === 'reminder' ? first.value.title : first.value.text.trim() || 'Sin texto';
  const title = describe(entries);
  return (
    <motion.div
      ref={box}
      className="undo-notice"
      inert={!present}
      initial={reduced ? false : { opacity: 0, y: 9 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: reduced ? 0 : 5 }}
      transition={{ duration: reduced ? 0 : 0.16, ease: 'easeOut' }}
    >
      <Trash2 size={17} aria-hidden="true" />
      <div role="status" aria-atomic="true">
        <strong>{title}</strong>
        <small>{entries.length === 1 ? detail : listName || 'Avisos del calendario'}</small>
      </div>
      <button
        type="button"
        className="undo-action"
        aria-keyshortcuts="Control+z"
        onClick={() => undo(batch)}
        aria-label={'Deshacer · ' + title + ' · ' + (listName || detail)}
      >
        <Undo2 size={15} aria-hidden="true" /> Deshacer <kbd aria-hidden="true">Ctrl Z</kbd>
      </button>
      <span ref={bar} className="undo-countdown" aria-hidden="true" />
    </motion.div>
  );
}

export function useDeletionUndo(ws: Workspace, update: Change) {
  const [groups, setGroups] = useState<Batch[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const expire = useCallback((batch: Batch) => {
    setGroups((all) => all.filter((g) => g !== batch));
  }, []);

  function remember(entry: Removal) {
    setAnnouncement('');
    const key =
      entry.kind === 'block' ? 'list:' + entry.list : entry.task ? 'linked:' + entry.value.id : 'reminders';
    setGroups((all) => {
      const prior = all.find((g) => g.key === key);
      const entries = [...(prior?.entries ?? []), entry];
      return [...all.filter((g) => g !== prior), { key, entries }];
    });
  }

  function removeBlock(listId: string, sectionId: string | null, id: string) {
    const list = ws.checklists.find((c) => c.id === listId);
    if (!list) return;
    const section = list.sections.find((s) => s.id === sectionId);
    const blocks = section ? section.blocks : list.loose;
    const index = blocks.findIndex((b) => b.id === id);
    if (index === -1) return;
    remember({
      kind: 'block',
      list: listId,
      section: sectionId,
      value: blocks[index],
      ...position(blocks, index),
    });
    const keep = (block: Block) => block.id !== id;
    update((w) => ({
      ...w,
      checklists: w.checklists.map((c) => {
        if (c.id !== listId) return c;
        return section
          ? {
              ...c,
              sections: c.sections.map((s) =>
                s.id === sectionId ? { ...s, blocks: s.blocks.filter(keep) } : s
              ),
            }
          : { ...c, loose: c.loose.filter(keep) };
      }),
    }));
  }

  function removeReminder(id: string, task?: TaskRef) {
    if (task) {
      const value = taskAt(ws, task)?.block.reminder;
      if (value?.id !== id) return;
      remember({ kind: 'reminder', value, task, index: 0 });
      update((w) => withTaskReminder(w, task));
      return;
    }
    const rows = ws.reminders ?? [];
    const index = rows.findIndex((r) => r.id === id);
    if (index === -1) return;
    remember({ kind: 'reminder', value: rows[index], ...position(rows, index) });
    update((w) => ({ ...w, reminders: w.reminders?.filter((item) => item.id !== id) }));
  }

  const returnAfterUndo = useRef<Removal | null>(null);
  useLayoutEffect(() => {
    const entry = returnAfterUndo.current;
    if (!entry) return;
    returnAfterUndo.current = null;
    if (document.querySelector('dialog:modal')) return;
    const block = entry.kind === 'block' ? entry.value.id : entry.task?.blockId;
    const day = entry.kind === 'reminder' ? entry.value.date : undefined;
    const event = entry.kind === 'reminder' ? reminderEventId(entry.value, entry.value.date) : undefined;
    const target =
      (block && document.getElementById('text-' + block)) ||
      (event && document.querySelector<HTMLElement>(`#workspace [data-event-id="${CSS.escape(event)}"]`)) ||
      (day && document.querySelector<HTMLElement>(`#workspace [data-date="${CSS.escape(day)}"]`)) ||
      document.getElementById('workspace');
    target?.focus();
  }, [groups]);

  function undo(batch: Batch) {
    if (!groups.includes(batch)) return;
    if (document.activeElement?.matches('.undo-action')) returnAfterUndo.current = batch.entries[0];
    expire(batch);
    // Undo from newest to oldest. Never replace the workspace with a previous snapshot.
    update((current) => batch.entries.reduceRight(restore, current));
    const first = batch.entries[0];
    const count = batch.entries.length;
    const kind = first.kind === 'reminder' ? 'aviso' : 'bloque';
    setAnnouncement(
      count > 1
        ? `${count} ${kind}s recuperados`
        : first.kind === 'reminder'
          ? 'Aviso recuperado'
          : first.value.kind === 'task'
            ? 'Tarea recuperada'
            : 'Párrafo recuperado'
    );
  }

  useEffect(() => {
    if (!groups.length) return;
    const valid = groups.filter(({ entries: [entry] }) => {
      if (entry.kind === 'block') return ws.checklists.some((list) => list.id === entry.list);
      if (!entry.task) return true;
      const target = taskAt(ws, entry.task);
      return target && !target.block.reminder;
    });
    if (valid.length !== groups.length) setGroups(valid);
  }, [ws.checklists, groups]);

  useEffect(() => {
    if (!groups.length) return;
    function keydown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.shiftKey ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'z'
      )
        return;
      if (
        document.querySelector('dialog[open], #root[inert]') ||
        (event.target instanceof Element &&
          event.target.closest('input,textarea,select,[contenteditable=true],[role=textbox]'))
      )
        return;
      event.preventDefault();
      undo(groups[groups.length - 1]);
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [groups, update]);

  const notices = (
    <>
      <span role="status" className="wk-visually-hidden">
        {announcement}
      </span>
      <AnimatePresence initial={false}>
        {groups.map((group) => {
          const first = group.entries[0];
          const list = first.kind === 'block' ? ws.checklists.find((c) => c.id === first.list) : null;
          return <Notice key={group.key} batch={group} listName={list?.name} expire={expire} undo={undo} />;
        })}
      </AnimatePresence>
    </>
  );
  return { removeBlock, removeReminder, notices };
}
