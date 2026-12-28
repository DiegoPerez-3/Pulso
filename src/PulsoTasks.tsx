import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
} from 'react';
import { ArrowUpRight, ChevronDown, Layers, ListPlus, Search } from 'lucide-react';
import { Select } from './Select';
import { agentApi, detailObject, type Entry, type TaskGroup } from './pulsoAgentApi';
import { contextOptions, originalContext, type Index } from './PulsoContext';
import { normalizePulseText } from './pulseQuery';
import type { Destination } from './usePulsoWorkspaceBridge';

type Origin = { owner: string; id: number; run: string };
type Draft = { key: string; rows: string[]; trigger: HTMLButtonElement; selection?: Range };
type EditorState = { draft?: Draft; begin: (draft: Draft) => void; editor: ReactNode; fragment?: string };
const Tasks = createContext<EditorState | null>(null);
const Nested = createContext(false);

export function ReplyTasks({
  owner,
  entry,
  prompt,
  count,
  openSource,
  fragment,
  children,
}: {
  owner: string;
  entry: Entry;
  prompt?: Entry;
  count: number;
  openSource: (target: Destination) => void;
  fragment?: string;
  children: ReactNode;
}) {
  const [draft, begin] = useState<Draft>();

  const [groups, setGroups] = useState<TaskGroup[]>([]);
  const [error, setError] = useState('');
  const [retry, refresh] = useState(0);
  const origin = { owner, id: entry.id, run: entry.run };
  useEffect(() => {
    if (!count) {
      setGroups((old) => (old.length ? [] : old));
      setError('');
      return;
    }
    let active = true;
    void agentApi<TaskGroup[]>('taskGroups', origin)
      .then((items) => {
        if (active) {
          setGroups(items);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [owner, entry.id, entry.run, count, retry]);
  function close(group?: TaskGroup) {
    if (group) setGroups((old) => (old.some((g) => g.requestId === group.requestId) ? old : [...old, group]));
    const button = draft?.trigger;
    const article = button?.closest('article');
    if (!group && draft?.selection) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(draft.selection);
    }
    begin(undefined);
    requestAnimationFrame(() => {
      if (button?.isConnected && !button.hidden) button.focus();
      else article?.focus({ preventScroll: true });
    });
  }
  const editor = draft && <TaskEditor draft={draft} origin={origin} close={close} prompt={prompt} />;
  return (
    <Tasks.Provider value={{ draft, begin, editor, fragment }}>
      {children}
      {draft?.key === 'selection' && editor}
      {error && (
        <div role="alert">
          {error}{' '}
          <button type="button" className="text-link" onClick={() => refresh(retry + 1)}>
            Reintentar
          </button>
        </div>
      )}
      {groups.map((group) => (
        <details className="pa-task-group" key={group.requestId}>
          <summary>
            {group.tasks.length === 1 ? '1 tarea creada' : group.tasks.length + ' tareas creadas'} ·{' '}
            {group.label}
          </summary>
          {group.tasks.map((task) => (
            <button
              type="button"
              className="text-link"
              key={task.id}
              onClick={() => openSource({ kind: 'checklist', id: group.checklistId, blockId: task.id })}
            >
              {task.text}
              <ArrowUpRight size={13} />
            </button>
          ))}
        </details>
      ))}
    </Tasks.Provider>
  );
}

export function FragmentTask() {
  const ctx = useContext(Tasks);
  const text = ctx?.fragment;
  if (!ctx || (!text && ctx.draft?.key !== 'selection')) return null;
  return (
    <button
      type="button"
      className="text-link pa-add-quote"
      disabled={!!ctx.draft}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        const selected = window.getSelection();
        if (text)
          ctx.begin({
            key: 'selection',
            rows: [text],
            trigger: e.currentTarget,
            selection: selected?.rangeCount ? selected.getRangeAt(0).cloneRange() : undefined,
          });
        window.getSelection()?.removeAllRanges();
      }}
    >
      Crear tarea
    </button>
  );
}

// Read only the Markdown syntax tree, before controls are added to the reply.
type PointNode = {
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: PointNode[];
};
function points(list: PointNode) {
  const rows: string[] = [];
  let linked = false;
  function visit(item: PointNode) {
    const nested: PointNode[] = [];
    function text(node: PointNode): string {
      if (node.tagName === 'button') linked = true;
      if (node.tagName === 'pre') return '';
      if (node.tagName === 'ol' || node.tagName === 'ul') {
        nested.push(node);
        return '';
      }
      if (node.tagName === 'br') return ' ';
      if (node.tagName === 'img') return String(node.properties?.alt ?? '');
      return node.value ?? (node.children ?? []).map(text).join('') + (node.tagName === 'p' ? ' ' : '');
    }
    const line = text(item).replace(/\s+/g, ' ').trim();
    if (line) rows.push(line);
    for (const sub of nested) sub.children?.filter((c) => c.tagName === 'li').forEach(visit);
  }
  list.children?.filter((c) => c.tagName === 'li').forEach(visit);
  // Lists of records, dates, balances or names aren't task proposals. Selecting
  // a fragment manually remains available even when the list has no shortcut.
  if (linked || !rows.every(isTask)) return [];
  return rows.map((row) => row.replace(/^\[ \]\s+/, ''));
}

function isTask(row: string) {
  if (/^\[ \]\s+/.test(row)) return true;
  if (/[$€£]|\b(?:ARS|USD|EUR)\b|\d+\s*%/i.test(row)) return false;
  const line = row.replace(
    /^(?:hoy|mañana|lunes|martes|miércoles|jueves|viernes|sábado|domingo|prioridad (?:alta|media|baja)|\d{1,2}\/\d{1,2})\s*:\s*/i,
    ''
  );
  const first = line.match(/^(\p{L}+)\s+[\p{L}\d¿«"“]/u)?.[1];
  if (!first) return false;
  const word = normalizePulseText(first);
  if (/^(?:ayer|lugar|hogar|titular|dolar|taller|particular|celular)$/.test(word)) return false;
  return (
    /^(?:[a-z]{2,}(?:ar|er|ir)(?:se|lo|la|los|las|le|les)?|ir|ver)$/.test(word) ||
    /[áéí]$/i.test(first) ||
    /^(?:hace|haz|envia|revisa|prepara|comprueba|verifica|confirma|actualiza|agrega|crea)$/.test(word)
  );
}

export function ReplyList({
  ordered,
  offset,
  children,
  start,
  node,
}: {
  node?: PointNode;
  ordered?: boolean;
  offset?: number;
  children: ReactNode;
  start?: number;
}) {
  const ctx = useContext(Tasks);
  const nested = useContext(Nested);
  const key = String(offset);
  const editing = ctx?.draft?.key === key;
  const content = ordered ? (
    <ol start={start} hidden={editing}>
      {children}
    </ol>
  ) : (
    <ul hidden={editing}>{children}</ul>
  );
  if (!ctx || nested || !node) return content;
  const rows = points(node);
  if (!rows.length) return <Nested.Provider value={true}>{content}</Nested.Provider>;
  return (
    <>
      <Nested.Provider value={true}>{content}</Nested.Provider>
      <button
        type="button"
        data-task-ui
        className="text-link pa-list-tasks"
        hidden={editing}
        disabled={!!ctx.draft}
        onClick={(e) => {
          ctx.begin({ rows, key, trigger: e.currentTarget });
        }}
      >
        <ListPlus size={15} />
        Crear tareas
      </button>
      {editing && ctx.editor}
    </>
  );
}

type TaskIndex = Index & { generation: string };
type Choice = { checklistId: string; sectionId: string | null };
function DestinationPicker({
  index,
  choice,
  select,
  refresh,
}: {
  index: TaskIndex;
  choice?: Choice;
  select: (choice: Choice) => void;
  refresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const list = index.checklists.find((c) => c.id === choice?.checklistId);
  const options = contextOptions(index, term).filter((item) => 'checklistId' in item.value);
  function close() {
    setOpen(false);
    toggle.current?.focus();
  }
  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    if (!open || e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input,button[data-option]'));
    if (e.key === 'Enter' && e.target === buttons[0]) {
      e.preventDefault();
      buttons[1]?.click();
      return;
    }
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const at = buttons.indexOf(e.target as HTMLElement);
    buttons[(at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
  }
  return (
    <div className="pa-task-destination">
      <button
        type="button"
        aria-expanded={open}
        aria-label={'Destino · ' + (list?.name ?? 'Elegir checklist')}
        ref={toggle}
        onClick={() => {
          if (!open) {
            refresh();
            setTerm('');
          }
          setOpen(!open);
        }}
      >
        <Layers size={15} />
        <span>{list?.name ?? 'Elegir checklist'}</span>
        <ChevronDown size={14} />
      </button>
      {list && !!list.sections?.length && (
        <Select
          label="Sección de destino"
          variant="filter"
          value={choice?.sectionId ? 'section:' + choice.sectionId : 'loose'}
          options={[
            { value: 'loose', label: 'Sin sección' },
            ...list.sections.map((s) => ({
              value: 'section:' + s.id,
              label: s.title || 'Sección sin título',
            })),
          ]}
          onValueChange={(value) =>
            select({
              checklistId: list.id,
              sectionId: value === 'loose' ? null : value.slice('section:'.length),
            })
          }
        />
      )}
      {open && (
        <div className="pa-task-search" onKeyDown={navigate}>
          <label className="search-field">
            <Search size={16} aria-hidden="true" />
            <input
              autoFocus
              type="search"
              placeholder="Buscar proyecto o checklist"
              aria-label="Buscar proyecto o checklist"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </label>
          <div>
            {!options.length && <small>Sin coincidencias</small>}
            {options.map(
              ({ value }) =>
                'checklistId' in value && (
                  <button
                    type="button"
                    key={value.checklistId}
                    data-option
                    aria-pressed={list?.id === value.checklistId}
                    onClick={() => {
                      select({ checklistId: value.checklistId, sectionId: null });
                      close();
                    }}
                  >
                    {value.label}
                  </button>
                )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TaskEditor({
  draft,
  origin,
  prompt,
  close,
}: {
  draft: Draft;
  origin: Origin;
  prompt?: Entry;
  close: (group?: TaskGroup) => void;
}) {
  const [rows, update] = useState(() => draft.rows.map((text) => ({ text, checked: true })));
  const [index, setIndex] = useState<TaskIndex>();
  const [choice, select] = useState<Choice>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const request = useRef<{ key: string; requestId: string } | undefined>(undefined);
  const reads = useRef(0);
  async function load(initial = false) {
    const ticket = ++reads.current;
    try {
      const next = await agentApi<TaskIndex>('contextIndex', { owner: origin.owner });
      if (ticket !== reads.current) return;
      const list = prompt && originalContext(prompt)?.checklistId;
      const generation = prompt && detailObject(prompt.preview).generation;
      if (
        initial &&
        list &&
        (!generation || generation === next.generation) &&
        next.checklists.some((c) => c.id === list)
      ) {
        select({ checklistId: list, sectionId: null });
      } else if (index && next.generation !== index.generation) select(undefined);
      setIndex(next);
    } catch (e) {
      if (ticket === reads.current) setError(String(e));
    }
  }
  useEffect(() => {
    void load(true);
    return () => {
      reads.current++;
    };
  }, []);
  const dest = index?.checklists.find((c) => c.id === choice?.checklistId);
  const valid = dest && (!choice?.sectionId || dest.sections?.some((s) => s.id === choice.sectionId));
  const texts = rows.filter((r) => r.checked).map((r) => r.text);
  const blank = texts.some((t) => !t.trim());
  const ready = valid && !blank && !!texts.length;
  async function save() {
    if (!ready || !index || !choice || lock.current) return;
    lock.current = true;
    setSaving(true);
    setError('');
    const payload = { ...origin, generation: index.generation, ...choice, texts };
    const key = JSON.stringify(payload);
    if (request.current?.key !== key) request.current = { key, requestId: crypto.randomUUID() };
    const { requestId } = request.current;
    try {
      close(await agentApi<TaskGroup>('saveTasks', { ...payload, requestId }));
    } catch (e) {
      try {
        const groups = await agentApi<TaskGroup[]>('taskGroups', origin);
        const saved = groups.find((g) => g.requestId === requestId);
        if (saved) {
          close(saved);
          return;
        }
      } catch {
        /* The same request id is retained if the receipt cannot be read. */
      }
      setError(String(e));
      await load();
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return (
    <fieldset
      data-task-ui
      className="pa-task-editor"
      aria-label="Preparar tareas"
      disabled={saving}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          if (!lock.current) close();
        }
      }}
    >
      {rows.map((row, i) => (
        <div className="pa-task-row" key={i}>
          <input
            type="checkbox"
            aria-label={'Incluir tarea ' + (i + 1)}
            checked={row.checked}
            onChange={(e) => update(rows.map((r, j) => (j === i ? { ...r, checked: e.target.checked } : r)))}
          />
          <textarea
            autoFocus={i === 0}
            rows={1}
            aria-label={'Texto de tarea ' + (i + 1)}
            aria-invalid={row.checked && !row.text.trim()}
            value={row.text}
            onChange={(e) => update(rows.map((r, j) => (j === i ? { ...r, text: e.target.value } : r)))}
          />
        </div>
      ))}
      {index && (
        <DestinationPicker
          index={index}
          choice={choice}
          select={(v) => {
            select(v);
            setError('');
          }}
          refresh={() => void load()}
        />
      )}
      {error ? (
        <div role="alert">
          {error}{' '}
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setError('');
              void load();
            }}
          >
            Actualizar destinos
          </button>
        </div>
      ) : blank ? (
        <div role="alert">Completá las tareas seleccionadas.</div>
      ) : (
        choice && !valid && <div role="alert">Elegí otro destino.</div>
      )}
      <div className="pa-task-footer">
        <button type="button" className="button subtle" onClick={() => close()}>
          Cancelar
        </button>
        <button type="button" className="button primary" disabled={!ready} onClick={() => void save()}>
          {saving ? 'Guardando…' : texts.length === 1 ? 'Crear 1 tarea' : 'Crear ' + texts.length + ' tareas'}
        </button>
      </div>
    </fieldset>
  );
}
