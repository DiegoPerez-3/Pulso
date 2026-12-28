import { Fragment, useContext, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  PointerSensor,
  useDraggable,
  useDroppable,
  useDndContext,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import { AnimatePresence, motion } from 'motion/react';
import { PulseControls } from './useWorkspacePresence';
import {
  Bell,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  FileCheck2,
  GripVertical,
  Folder,
  ListChecks,
  ListPlus,
  MoreHorizontal,
  MessageCircle,
  Scan,
  Pilcrow,
  Plus,
  Square,
  Settings2,
  Trash2,
} from 'lucide-react';
import type { Block, Checklist, Section } from './model';
import { progress, uid } from './model';
import { completionDuration, PulseGesture } from './pulse/PulseGesture';
import { Dialog, DialogDismiss } from './Dialog';
import { Select } from './Select';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { useConcentration } from './useConcentration';
import { PageMotion } from './PageMotion';
import './editor.css';

const LOOSE = 'loose';
const EASE = [0.22, 1, 0.36, 1] as const;
type Group = { id: string; title: string; blocks: Block[] };
type Placement = { groupId: string; before: string | null };
type FocusTarget = { id: string; select?: boolean };

function groupsOf(checklist: Checklist): Group[] {
  return [{ id: LOOSE, title: 'Sin sección', blocks: checklist.loose }, ...checklist.sections];
}

function mapBlocks(checklist: Checklist, groupId: string, change: (blocks: Block[]) => Block[]): Checklist {
  if (groupId === LOOSE) return { ...checklist, loose: change(checklist.loose) };
  return {
    ...checklist,
    sections: checklist.sections.map((s) => (s.id === groupId ? { ...s, blocks: change(s.blocks) } : s)),
  };
}

function placeBlock(checklist: Checklist, id: string, target: Placement): Checklist {
  const groups = groupsOf(checklist);
  const from = groups.find((g) => g.blocks.some((b) => b.id === id));
  const block = from?.blocks.find((b) => b.id === id);
  if (!from || !block || target.before === id || !groups.some((g) => g.id === target.groupId))
    return checklist;
  const removed = mapBlocks(checklist, from.id, (blocks) => blocks.filter((b) => b.id !== id));
  return mapBlocks(removed, target.groupId, (blocks) => {
    const i = blocks.findIndex((b) => b.id === target.before);
    const index = i < 0 ? blocks.length : i;
    return [...blocks.slice(0, index), block, ...blocks.slice(index)];
  });
}

// Hit-test the section, then choose its nearest insertion point. An empty section
// always owns one insertion point, so dropping into it works the same as any other.
const nearestGap: CollisionDetection = ({ pointerCoordinates, droppableContainers, droppableRects }) => {
  if (!pointerCoordinates) return [];
  const { x, y } = pointerCoordinates;
  const group = droppableContainers.find((item) => {
    const rect = droppableRects.get(item.id);
    return (
      item.data.current?.type === 'group' &&
      rect &&
      x >= rect.left &&
      x <= rect.right &&
      y >= rect.top &&
      y <= rect.bottom
    );
  });
  if (!group) return [];
  let nearest: { id: string; distance: number } | undefined;
  for (const item of droppableContainers) {
    const data = item.data.current;
    const rect = droppableRects.get(item.id);
    if (data?.type !== 'gap' || data.groupId !== group.data.current?.groupId || !rect) continue;
    const distance = Math.max(0, rect.top - y, y - rect.bottom);
    if (!nearest || distance < nearest.distance) nearest = { id: String(item.id), distance };
  }
  return nearest ? [{ id: nearest.id }] : [];
};

function Gap({ groupId, before, active }: Placement & { active: boolean }) {
  const { setNodeRef, isOver } = useDroppable({
    id: `gap:${groupId}:${before ?? 'end'}`,
    data: { type: 'gap', groupId, before },
  });
  return (
    <div ref={setNodeRef} className={'wk-gap' + (isOver && active ? ' is-target' : '')} aria-hidden="true" />
  );
}

function Checkmark({ done, reduce }: { done: boolean; reduce: boolean }) {
  return (
    <span className={'wk-box' + (done ? ' is-checked' : '')} aria-hidden="true">
      {done && (
        <svg viewBox="0 0 16 16" fill="none">
          <motion.path
            d="m3.4 8 3.1 3.1 6-6.2"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: reduce ? 0 : 0.12, ease: EASE }}
          />
        </svg>
      )}
    </span>
  );
}

type RowProps = {
  block: Block;
  group: Group;
  groups: Group[];
  doneList: boolean;
  reduce: boolean;
  layoutKey: string;
  onText: (value: string) => void;
  onToggle: () => void;
  onConvert: () => void;
  onMove: (target: Placement) => void;
  onInsert: (kind: Block['kind']) => void;
  onDelete: () => void;
  onTaskReminder: (block: Block) => void;
};

function BlockRow({
  block,
  group,
  groups,
  doneList,
  reduce,
  layoutKey,
  onText,
  onToggle,
  onConvert,
  onMove,
  onInsert,
  onDelete,
  onTaskReminder,
}: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: block.id,
    disabled: doneList,
    data: { blockId: block.id },
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const pulse = useContext(PulseControls);
  const menuRoot = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuOpener = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const label = block.text.trim() || (block.kind === 'task' ? 'tarea sin título' : 'párrafo vacío');
  const peers = group.blocks.filter((b) => b.done === doneList);
  const idx = peers.findIndex((b) => b.id === block.id);
  useEffect(() => {
    if (!menuOpen) return;
    const firstEnabled = menuRoot.current?.querySelector<HTMLButtonElement>('.wk-menu button:not(:disabled)');
    firstEnabled?.focus();
    function outside(event: PointerEvent) {
      if (!menuRoot.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menuOpen]);
  // field-sizing:content is supported by current WebView2. This fallback also
  // follows width changes when an older host wraps a paragraph differently.
  useLayoutEffect(() => {
    const node = area.current;
    if (!node || CSS.supports('field-sizing', 'content')) return;
    function fit() {
      if (!node) return;
      node.style.height = 'auto';
      node.style.height = node.scrollHeight + 'px';
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node.parentElement!);
    return () => observer.disconnect();
  }, [block.text]);
  function run(action: () => void) {
    setMenuOpen(false);
    action();
  }
  function remove(keyboard: boolean) {
    const group = menuRoot.current?.closest('.wk-group');
    if (keyboard && group) {
      const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>('.wk-options'));
      const index = buttons.findIndex((el) => el === trigger.current);
      const target =
        buttons[index + 1] ?? buttons[index - 1] ?? group.querySelector<HTMLButtonElement>('.wk-adds button');
      target?.focus({ preventScroll: true });
    }
    onDelete();
  }
  return (
    <motion.div
      ref={setNodeRef}
      layout={reduce ? false : 'position'}
      layoutDependency={layoutKey}
      transition={{ layout: { duration: reduce ? 0 : 0.17, ease: EASE } }}
      className={['wk-block', block.kind, isDragging ? 'is-dragging' : '', block.done ? 'is-done' : ''].join(
        ' '
      )}
      data-block-id={block.id}
      data-kind={block.kind}
    >
      {doneList ? (
        <span className="wk-handle-space" />
      ) : (
        <button
          type="button"
          className="wk-icon wk-handle"
          {...attributes}
          {...listeners}
          ref={setActivatorNodeRef}
          aria-label={`Arrastrar ${label}`}
          aria-roledescription="Control para mover el bloque"
          aria-description="Enter o Espacio abre las acciones del bloque"
          aria-describedby={undefined}
          aria-expanded={menuOpen}
          title="Arrastrar bloque"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              menuOpener.current = e.currentTarget;
              setMenuOpen(true);
            }
          }}
        >
          <GripVertical size={16} />
        </button>
      )}
      {block.kind === 'task' ? (
        <button
          id={`check-${block.id}`}
          type="button"
          role="checkbox"
          aria-checked={block.done}
          className="wk-check"
          aria-label={`${block.done ? 'Reabrir' : 'Completar'} ${label}`}
          onClick={onToggle}
        >
          <Checkmark done={block.done} reduce={reduce} />
        </button>
      ) : (
        <span className="wk-paragraph-marker" aria-hidden="true">
          <Pilcrow size={16} />
        </span>
      )}
      <textarea
        ref={area}
        id={`text-${block.id}`}
        rows={1}
        value={block.text}
        spellCheck
        aria-label={block.kind === 'task' ? 'Texto de la tarea' : 'Texto del párrafo'}
        placeholder={block.kind === 'task' ? 'Escribí una tarea…' : 'Escribí un párrafo…'}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.shiftKey || doneList) return;
          if (block.kind === 'task' || e.ctrlKey || e.metaKey) {
            e.preventDefault();
            onInsert('task');
          }
        }}
      />
      <div
        className="wk-block-tools"
        ref={menuRoot}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMenuOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && menuOpen) {
            e.preventDefault();
            setMenuOpen(false);
            menuOpener.current?.focus();
          }
        }}
      >
        {block.kind === 'task' && block.reminder && (
          <button
            type="button"
            className="wk-icon wk-reminder"
            aria-label={'Editar aviso · ' + label}
            title={block.done ? 'Aviso en pausa' : block.reminder.title + ' · ' + block.reminder.date}
            onClick={() => onTaskReminder(block)}
          >
            <Bell size={14} />
          </button>
        )}
        {pulse && (
          <button
            type="button"
            className="wk-icon wk-ask"
            title="Consultar a Pulso"
            aria-label={'Consultar a Pulso · ' + label}
            onClick={() => {
              setMenuOpen(false);
              pulse.ask({ blockId: block.id });
            }}
          >
            <MessageCircle size={15} />
          </button>
        )}
        <button
          type="button"
          className="wk-icon wk-delete"
          onClick={(event) => remove(event.detail === 0)}
          title={block.kind === 'task' ? 'Eliminar tarea' : 'Eliminar párrafo'}
          aria-label={'Eliminar ' + (block.kind === 'task' ? 'tarea' : 'párrafo') + ' · ' + label}
        >
          <Trash2 size={15} />
        </button>
        <button
          ref={trigger}
          type="button"
          className="wk-icon wk-options"
          aria-label="Opciones del bloque"
          aria-description={label}
          aria-expanded={menuOpen}
          title="Opciones del bloque"
          onClick={(event) => {
            menuOpener.current = event.currentTarget;
            setMenuOpen(!menuOpen);
          }}
        >
          <MoreHorizontal size={17} />
        </button>
        {menuOpen && (
          <div className="wk-menu" role="group" aria-label="Acciones del bloque">
            {block.kind === 'task' && (!doneList || block.reminder) && (
              <button
                type="button"
                onClick={() =>
                  run(() => {
                    trigger.current?.focus();
                    onTaskReminder(block);
                  })
                }
              >
                <Bell size={15} />
                {block.reminder ? 'Editar aviso' : 'Añadir aviso'}
              </button>
            )}
            {!doneList && (
              <>
                <button type="button" onClick={() => run(() => onInsert('task'))}>
                  <ListPlus size={15} />
                  Insertar tarea debajo
                </button>
                <button type="button" onClick={() => run(() => onInsert('paragraph'))}>
                  <Pilcrow size={15} />
                  Insertar párrafo debajo
                </button>
                <button type="button" onClick={() => run(onConvert)}>
                  {block.kind === 'task' ? <Pilcrow size={15} /> : <Square size={15} />}
                  {block.kind === 'task' ? 'Convertir en párrafo' : 'Convertir en tarea'}
                </button>
                <hr />
              </>
            )}
            <button
              type="button"
              disabled={idx <= 0}
              onClick={() => run(() => onMove({ groupId: group.id, before: peers[idx - 1].id }))}
            >
              <ArrowUp size={15} />
              Subir bloque
            </button>
            <button
              type="button"
              disabled={idx === -1 || idx >= peers.length - 1}
              onClick={() =>
                run(() =>
                  onMove({
                    groupId: group.id,
                    before: peers[idx + 2]?.id ?? null,
                  })
                )
              }
            >
              <ArrowDown size={15} />
              Bajar bloque
            </button>
            {groups.length > 1 && (
              <div className="wk-move-label">
                <span>Mover a sección</span>
                <Select
                  label="Mover a sección"
                  variant="menu"
                  value={group.id}
                  options={groups.map((g) => ({
                    value: g.id,
                    label: g.title || 'Sección sin título',
                  }))}
                  onValueChange={(groupId) => run(() => onMove({ groupId, before: null }))}
                />
              </div>
            )}
            <hr />
            <button type="button" onClick={(event) => remove(event.detail === 0)}>
              <Trash2 size={15} />
              Eliminar bloque
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

type GroupProps = {
  reveal?: { id: string; section?: boolean };
  group: Group;
  groups: Group[];
  sectionIndex: number;
  sectionCount: number;
  activeId: string | null;
  reduce: boolean;
  settling: Set<string>;
  onRename: (name: string) => void;
  onMoveSection: (delta: -1 | 1) => void;
  onDeleteGroup: () => void;
  onAdd: (kind: Block['kind'], after?: string) => void;
  onText: (id: string, value: string) => void;
  onToggle: (block: Block) => void;
  onConvert: (block: Block) => void;
  onMove: (id: string, placement: Placement) => void;
  onDelete: (id: string) => void;
  onTaskReminder: (block: Block) => void;
};

function DocumentGroup({
  reveal,
  group,
  groups,
  sectionIndex,
  sectionCount,
  activeId,
  reduce,
  settling,
  onRename,
  onMoveSection,
  onDeleteGroup,
  onAdd,
  onText,
  onToggle,
  onConvert,
  onMove,
  onDelete,
  onTaskReminder,
}: GroupProps) {
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    if (!reveal) return;
    const block = !reveal.section && group.blocks.find((b) => b.id === reveal.id);
    if (reveal.section ? group.id !== reveal.id : !block) return;
    if (block && block.done) setExpanded(true);
    const frame = requestAnimationFrame(() => {
      const node = document.getElementById((reveal.section ? 'section-title-' : 'text-') + reveal.id);
      node?.focus({ preventScroll: true });
      node?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal]);
  const { setNodeRef } = useDroppable({
    id: `section:${group.id}`,
    data: { type: 'group', groupId: group.id },
  });
  const done = group.blocks.filter((b) => b.done);
  const pending = group.blocks.filter((b) => !b.done || settling.has(b.id));
  const { over } = useDndContext();
  const layoutKey = pending.map((b) => b.id).join('|') + expanded + (over?.id ?? '');
  function row(block: Block, doneList: boolean) {
    return (
      <BlockRow
        key={block.id}
        block={block}
        group={group}
        groups={groups}
        doneList={doneList}
        layoutKey={layoutKey}
        reduce={reduce}
        onText={(text) => onText(block.id, text)}
        onToggle={() => onToggle(block)}
        onConvert={() => onConvert(block)}
        onInsert={(kind) => onAdd(kind, block.id)}
        onMove={(target) => onMove(block.id, target)}
        onDelete={() => onDelete(block.id)}
        onTaskReminder={onTaskReminder}
      />
    );
  }
  return (
    <section
      ref={setNodeRef}
      className="wk-group"
      data-section-id={group.id}
      aria-label={group.title || 'Sección sin título'}
    >
      <div className="wk-group-header">
        {group.id === LOOSE ? (
          <h3>{group.title}</h3>
        ) : (
          <input
            id={`section-title-${group.id}`}
            aria-label="Nombre de la sección"
            value={group.title}
            placeholder="Sección sin título"
            onChange={(e) => onRename(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
            }}
          />
        )}
        {group.id !== LOOSE && (
          <>
            {sectionCount > 1 && (
              <>
                <button
                  type="button"
                  className="wk-icon"
                  disabled={sectionIndex <= 0}
                  aria-label={`Subir sección ${group.title || 'sin título'}`}
                  title="Subir sección"
                  onClick={() => onMoveSection(-1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="wk-icon"
                  disabled={sectionIndex >= sectionCount - 1}
                  aria-label={`Bajar sección ${group.title || 'sin título'}`}
                  title="Bajar sección"
                  onClick={() => onMoveSection(1)}
                >
                  <ArrowDown size={14} />
                </button>
              </>
            )}
            <button
              type="button"
              className="wk-icon wk-remove-section"
              aria-label={`Eliminar sección ${group.title}`}
              title={group.blocks.length ? 'Eliminar sección' : 'Eliminar sección vacía'}
              onClick={onDeleteGroup}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
      </div>
      <div className="wk-blocks">
        {pending.map((block, i) => (
          <Fragment key={block.id}>
            <Gap
              groupId={group.id}
              before={block.id}
              active={Boolean(activeId && activeId !== block.id && pending[i - 1]?.id !== activeId)}
            />
            {row(block, false)}
          </Fragment>
        ))}
        <Gap
          groupId={group.id}
          before={null}
          active={Boolean(activeId && pending[pending.length - 1]?.id !== activeId)}
        />
      </div>
      {group.id === LOOSE && groups.length === 1 && !group.blocks.length && (
        <p className="ev-editor-note">
          Empezá con una tarea o un párrafo. Podés agruparlos en secciones cuando lo necesites.
        </p>
      )}
      <div className="wk-adds">
        <button type="button" onClick={() => onAdd('task')} aria-label="Agregar tarea">
          <Plus size={15} />
          Tarea
        </button>
        <button type="button" onClick={() => onAdd('paragraph')} aria-label="Agregar párrafo">
          <Pilcrow size={14} />
          Párrafo
        </button>
      </div>
      {done.length > 0 && (
        <div className="wk-done">
          <button
            type="button"
            className="wk-disclosure"
            id={`done-${group.id}`}
            aria-expanded={expanded}
            aria-controls={expanded ? `finished-${group.id}` : undefined}
            onClick={() => setExpanded(!expanded)}
          >
            <motion.span
              animate={{ rotate: expanded ? 90 : 0 }}
              transition={{ duration: reduce ? 0 : 0.14, ease: EASE }}
            >
              <ChevronRight size={14} />
            </motion.span>
            Hechas
            <motion.span
              className="wk-done-count"
              key={done.length}
              initial={reduce ? false : { scale: 0.88 }}
              animate={{ scale: 1 }}
              transition={{ duration: reduce ? 0 : 0.14, ease: EASE }}
            >
              {done.length}
            </motion.span>
          </button>
          <AnimatePresence initial={false}>
            {expanded && (
              <motion.div
                id={`finished-${group.id}`}
                className="wk-finished"
                initial={{ opacity: reduce ? 1 : 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.11 }}
              >
                {done.filter((b) => !settling.has(b.id)).map((block) => row(block, true))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}

export default function Editor({
  checklist,
  concentrating,
  onConcentration,
  onDeleteBlock,
  onTaskReminder,
  reveal,
  projectName,
  backLabel,
  onChange,
  onBack,
  onSettings,
}: {
  checklist: Checklist;
  concentrating: boolean;
  onConcentration: (active: boolean) => void;
  onDeleteBlock: (section: string | null, id: string) => void;
  onTaskReminder: (block: Block) => void;
  reveal?: { id: string; section?: boolean };
  projectName?: string;
  backLabel: string;
  onChange: (checklist: Checklist) => void;
  onBack: () => void;
  onSettings: () => void;
}) {
  const reduce = useReducedMotionPreference();
  const [activeId, setActiveId] = useState<string | null>(null);
  const focus = useConcentration(concentrating, onConcentration, !!activeId, reduce);
  const [settling, setSettling] = useState<Set<string>>(new Set());
  const timers = useRef(
    new Map<
      string,
      {
        timeout: ReturnType<typeof setTimeout>;
        finish: () => void;
      }
    >()
  );
  const focusNext = useRef<FocusTarget | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [justCompleted, setJustCompleted] = useState(false);
  const [deletingSection, setDeletingSection] = useState<Section | null>(null);
  const groups = groupsOf(checklist);
  const all = groups.flatMap((g) => g.blocks);
  const active = all.find((b) => b.id === activeId);
  const { total, done } = progress(checklist);
  useEffect(() => {
    if (!justCompleted) return;
    if (!total || done !== total) {
      setJustCompleted(false);
      return;
    }
    const timeout = setTimeout(() => setJustCompleted(false), completionDuration);
    return () => clearTimeout(timeout);
  }, [justCompleted, total, done]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  useLayoutEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    const node = document.getElementById(target.id);
    if (!node) return;
    node.focus();
    if (target.select && node instanceof HTMLInputElement) node.select();
    focusNext.current = null;
  });
  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(({ timeout }) => clearTimeout(timeout));
      pending.clear();
    };
  }, []);
  useLayoutEffect(() => {
    if (reduce) timers.current.forEach(({ finish }) => finish());
  }, [reduce]);
  const clearSettling = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer.timeout);
    timers.current.delete(id);
    setSettling((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);
  function addSection() {
    const section: Section = { id: uid(), title: 'Nueva sección', blocks: [] };
    focusNext.current = { id: `section-title-${section.id}`, select: true };
    onChange({ ...checklist, sections: [...checklist.sections, section] });
  }
  function moveSection(id: string, delta: -1 | 1) {
    const index = checklist.sections.findIndex((s) => s.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= checklist.sections.length) return;
    const next = [...checklist.sections];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange({ ...checklist, sections: next });
  }
  function removeSection(section: Section, keepBlocks: boolean) {
    section.blocks.forEach((b) => clearSettling(b.id));
    onChange({
      ...checklist,
      loose: keepBlocks ? [...checklist.loose, ...section.blocks] : checklist.loose,
      sections: checklist.sections.filter((s) => s.id !== section.id),
    });
    setDeletingSection(null);
  }
  function convertBlock(group: Group, block: Block) {
    clearSettling(block.id);
    const nextKind: Block['kind'] = block.kind === 'task' ? 'paragraph' : 'task';
    focusNext.current = { id: `text-${block.id}` };
    onChange(
      mapBlocks(checklist, group.id, (blocks) =>
        blocks.map((b) => (b.id === block.id ? { ...b, kind: nextKind, done: false } : b))
      )
    );
  }
  function addBlock(group: Group, kind: Block['kind'], after?: string) {
    const block: Block = { id: uid(), kind, text: '', done: false };
    focusNext.current = { id: `text-${block.id}` };
    onChange(
      mapBlocks(checklist, group.id, (blocks) => {
        const i = after ? blocks.findIndex((b) => b.id === after) + 1 : blocks.length;
        return [...blocks.slice(0, i), block, ...blocks.slice(i)];
      })
    );
  }
  function toggle(group: Group, block: Block) {
    const checkboxFocused = document.activeElement?.id === `check-${block.id}`;
    if (!block.done && !reduce) {
      setSettling((prev) => new Set(prev).add(block.id));
      const finish = () => {
        if (document.activeElement?.id === `check-${block.id}`)
          focusNext.current = { id: `done-${group.id}` };
        clearSettling(block.id);
      };
      timers.current.set(block.id, { timeout: setTimeout(finish, 140), finish });
    } else {
      clearSettling(block.id);
      if (checkboxFocused)
        focusNext.current = {
          id: block.done ? `check-${block.id}` : `done-${group.id}`,
        };
    }
    onChange(
      mapBlocks(checklist, group.id, (blocks) =>
        blocks.map((b) => (b.id === block.id ? { ...b, done: !b.done } : b))
      )
    );
    const completed = !block.done && done + 1 === total;
    setJustCompleted(completed);
    setAnnouncement(
      block.done
        ? 'Tarea reabierta'
        : completed
          ? 'Tarea completada. Checklist completa.'
          : 'Tarea completada'
    );
    if (!block.done) playCue('task');
  }
  function move(id: string, target: Placement, restoreFocus = true) {
    const next = placeBlock(checklist, id, target);
    if (next === checklist) return;
    if (restoreFocus) {
      const moved = all.find((b) => b.id === id);
      focusNext.current = {
        id: moved?.done ? `done-${target.groupId}` : `text-${id}`,
      };
    }
    onChange(next);
    playCue('move');
    setAnnouncement(`Bloque movido a ${groups.find((g) => g.id === target.groupId)?.title || 'la sección'}`);
  }
  function drop({ active: dragged, over }: DragEndEvent) {
    setActiveId(null);
    const target = over?.data.current;
    if (target?.type === 'gap')
      move(String(dragged.id), { groupId: target.groupId, before: target.before }, false);
  }
  const emptyDocument = groups.length === 1 && groups[0].id === LOOSE && !groups[0].blocks.length;
  const progressIndicator = !emptyDocument && (
    <span className="wk-progress">
      <span className="wk-progress-track" aria-hidden="true">
        <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </span>
      <span>
        {done} de {total} {total === 1 ? 'tarea hecha' : 'tareas hechas'}
      </span>
      {justCompleted && total > 0 && done === total && (
        <span className="wk-completion" aria-hidden="true">
          <PulseGesture kind="complete" />
        </span>
      )}
    </span>
  );
  return (
    <article
      className={emptyDocument ? 'wk-editor ev-empty-editor' : 'wk-editor'}
      data-color={checklist.color}
      ref={focus.editor}
      onFocusCapture={focus.remember}
    >
      {concentrating && (
        <div className="wk-focus-bar">
          <span className="wk-focus-label">
            <Scan size={15} aria-hidden="true" /> Concentración
          </span>
          {progressIndicator}
          <button type="button" className="button subtle wk-focus-toggle" onClick={focus.toggle}>
            Salir <kbd>Esc</kbd>
          </button>
        </div>
      )}
      <button type="button" className="wk-back" onClick={onBack}>
        <ArrowLeft size={15} />
        {backLabel}
      </button>
      <header className="wk-editor-header">
        <div className="wk-document-title">
          <PageMotion as="h1" stage="title">
            <span className="index-document-icon">
              <FileCheck2 size={23} aria-hidden="true" />
            </span>
            <span>{checklist.name}</span>
          </PageMotion>
          {!concentrating && (
            <PageMotion stage="subtitle" className="wk-document-meta">
              <span className="checklist-project-meta">
                <Folder size={14} aria-hidden="true" />
                {projectName ?? 'Sin proyecto'}
              </span>
              {progressIndicator}
            </PageMotion>
          )}
        </div>
        {!concentrating && (
          <div className="wk-actions">
            <button type="button" className="button subtle wk-focus-toggle" onClick={focus.toggle}>
              <Scan size={15} /> Concentración
            </button>
            <button type="button" className="button subtle project-settings" onClick={onSettings}>
              <Settings2 size={15} /> Editar checklist
            </button>
          </div>
        )}
      </header>
      <div className="wk-document-sheet">
        <PageMotion stage="content" className="wk-checklist-header">
          <div>
            <ListChecks size={20} />
            <h2>Contenido</h2>
          </div>
          <button type="button" className="wk-section-add" onClick={addSection}>
            <Plus size={15} />
            Nueva sección
          </button>
        </PageMotion>
        <DndContext
          sensors={sensors}
          collisionDetection={nearestGap}
          measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
          accessibility={{
            screenReaderInstructions: {
              draggable: 'Para mover el bloque con el teclado, abrí Opciones del bloque.',
            },
            announcements: {
              onDragStart: () => 'Bloque seleccionado',
              onDragOver: () => undefined,
              onDragEnd: () => undefined,
              onDragCancel: () => 'Movimiento cancelado',
            },
          }}
          onDragStart={(e) => setActiveId(String(e.active.id))}
          onDragCancel={() => setActiveId(null)}
          onDragEnd={drop}
        >
          {groups.map((group) => (
            <DocumentGroup
              reveal={reveal}
              onTaskReminder={onTaskReminder}
              key={group.id}
              group={group}
              groups={groups}
              sectionIndex={checklist.sections.findIndex((s) => s.id === group.id)}
              sectionCount={checklist.sections.length}
              activeId={activeId}
              reduce={reduce}
              settling={settling}
              onAdd={(kind, after) => addBlock(group, kind, after)}
              onRename={(title) =>
                onChange({
                  ...checklist,
                  sections: checklist.sections.map((s) => (s.id === group.id ? { ...s, title } : s)),
                })
              }
              onMoveSection={(delta) => moveSection(group.id, delta)}
              onDeleteGroup={() => {
                const target = checklist.sections.find((s) => s.id === group.id);
                if (!target) return;
                if (!target.blocks.length) {
                  onChange({
                    ...checklist,
                    sections: checklist.sections.filter((s) => s.id !== group.id),
                  });
                } else {
                  setDeletingSection(target);
                }
              }}
              onText={(id, text) =>
                onChange(
                  mapBlocks(checklist, group.id, (blocks) =>
                    blocks.map((b) => (b.id === id ? { ...b, text } : b))
                  )
                )
              }
              onToggle={(block) => toggle(group, block)}
              onConvert={(block) => convertBlock(group, block)}
              onMove={move}
              onDelete={(id) => {
                clearSettling(id);
                onDeleteBlock(group.id === LOOSE ? null : group.id, id);
              }}
            />
          ))}
          <DragOverlay dropAnimation={null}>
            {active && (
              <div className="wk-drag-overlay">
                <GripVertical size={15} />
                {active.kind === 'task' ? <Square size={15} /> : <Pilcrow size={15} />}
                <span>{active.text || (active.kind === 'task' ? 'Tarea sin título' : 'Párrafo vacío')}</span>
              </div>
            )}
          </DragOverlay>
        </DndContext>
      </div>
      <div role="status" className="wk-visually-hidden">
        {announcement}
      </div>
      {deletingSection && (
        <Dialog title="Eliminar sección" onClose={() => setDeletingSection(null)}>
          <p className="dialog-description">
            La sección «{deletingSection.title || 'Sección sin título'}» tiene {deletingSection.blocks.length}{' '}
            {deletingSection.blocks.length === 1 ? 'bloque' : 'bloques'}. Podés moverlos a «Sin sección» o
            eliminar todo su contenido.
          </p>
          <footer className="dialog-actions">
            <button
              type="button"
              className="button subtle dialog-danger"
              onClick={() => removeSection(deletingSection, false)}
            >
              Eliminar sección y bloques
            </button>
            <DialogDismiss />
            <button
              type="button"
              className="button primary"
              onClick={() => removeSection(deletingSection, true)}
            >
              Mover bloques a Sin sección
            </button>
          </footer>
        </Dialog>
      )}
    </article>
  );
}
import { playCue } from './feedbackSound';
