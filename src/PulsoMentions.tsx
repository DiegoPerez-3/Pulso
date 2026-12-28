import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Folder, ListChecks, X } from 'lucide-react';
import { contextOptions, positionMenu, type ChatContext } from './PulsoContext';
import type { Mention } from './pulsoAgentApi';
import type { useAttachmentDraft } from './PulsoAttachments';

const endOf = (m: Mention) => m.start + m.name.length + 1;
export function mentionName(context: ChatContext, m: Mention) {
  return (m.kind === 'project' ? context.index.projects : context.index.checklists).find(
    (item) => item.id === m.id
  )?.name;
}
export function MentionText({ text, items }: { text: string; items: Mention[] }) {
  const children: ReactNode[] = [];
  let start = 0;
  for (const m of items) {
    if (m.start < start || !text.startsWith('@' + m.name, m.start)) continue;
    const Icon = m.kind === 'project' ? Folder : ListChecks;
    children.push(
      text.slice(start, m.start),
      <mark key={m.start} className="pa-mention">
        <span>
          @<Icon aria-hidden="true" />
        </span>
        {m.name}
      </mark>
    );
    start = endOf(m);
  }
  return (
    <>
      {children}
      {text.slice(start)}
    </>
  );
}

// Keep offsets in textarea units. Editing inside a label turns it back into plain text.
function shift(items: Mention[], before: string, after: string, caret: number) {
  if (!items.length || before === after) return items;
  let start = 0,
    oldEnd = before.length,
    newEnd = after.length;
  while (newEnd > caret && oldEnd > 0 && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  while (start < Math.min(oldEnd, newEnd) && before[start] === after[start]) start++;
  return items.flatMap((m) =>
    endOf(m) <= start
      ? [m]
      : m.start >= oldEnd
        ? [{ ...m, start: m.start + after.length - before.length }]
        : []
  );
}

type Search = { start: number; end: number; query: string };
export function useMentions(
  input: RefObject<HTMLTextAreaElement | null>,
  context: ChatContext,
  attachments: ReturnType<typeof useAttachmentDraft>
) {
  const { draft, setDraft, references, setReferences } = attachments;
  const { mentions } = references;
  const mirror = useRef<HTMLDivElement>(null),
    menu = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState<Search>();
  const [active, setActive] = useState(0);
  const id = useId();
  const history = useRef(new Map<string, Mention[]>());
  const inserting = useRef<Mention[] | null>(null);
  const options = useMemo(
    () => (search ? contextOptions(context.index, search.query) : []),
    [search, context.index]
  );
  const missing = mentions.filter((m) => !mentionName(context, m));
  function sync() {
    const field = input.current,
      copy = mirror.current;
    if (!field || !copy) return;
    copy.style.width = field.clientWidth + 'px';
    copy.scrollTop = field.scrollTop;
  }
  useLayoutEffect(() => {
    const field = input.current;
    if (!field || !mirror.current) return;
    const observer = new ResizeObserver(sync);
    observer.observe(field);
    sync();
    return () => observer.disconnect();
  }, [!!mentions.length]);
  useLayoutEffect(sync, [draft, mentions]);
  useLayoutEffect(() => {
    history.current.clear();
    setSearch(undefined);
  }, [attachments.edit?.id, attachments.owner]);
  useLayoutEffect(() => {
    const panel = menu.current,
      form = input.current?.form;
    if (!panel || !form || !search) return;
    function move() {
      positionMenu(panel!, form!);
    }
    panel.showPopover();
    move();
    const observer = new ResizeObserver(move);
    observer.observe(form);
    window.addEventListener('resize', move);
    document.addEventListener('scroll', move, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', move);
      document.removeEventListener('scroll', move, true);
      if (panel.matches(':popover-open')) panel.hidePopover();
    };
  }, [!!search]);
  useLayoutEffect(() => {
    menu.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [active, options]);
  useLayoutEffect(() => {
    if (!draft) {
      setSearch(undefined);
      history.current.clear();
      return;
    }
    let next = draft;
    const updated = mentions.map((m) => ({ ...m, name: mentionName(context, m) ?? m.name }));
    let delta = 0;
    mentions.forEach((m, i) => {
      const start = m.start + delta;
      updated[i].start = start;
      if (m.name !== updated[i].name) {
        next = next.slice(0, start) + '@' + updated[i].name + next.slice(endOf(m) + delta);
        delta += updated[i].name.length - m.name.length;
      }
    });
    if (next !== draft) {
      setDraft(next);
      setReferences({ ...references, mentions: updated });
      setSearch(undefined);
    }
  }, [draft, mentions, context.index]);

  function open(s: Search) {
    if (!search) void context.refresh();
    setSearch(s);
    setActive(0);
  }
  function change(field: HTMLTextAreaElement, event: Event) {
    const value = field.value,
      caret = field.selectionStart;
    const undo = (event as InputEvent).inputType?.startsWith('history');
    const items =
      inserting.current ??
      (undo ? history.current.get(value) : undefined) ??
      shift(mentions, draft, value, caret);
    if (mentions.length || items.length) {
      history.current.set(draft, mentions);
      history.current.set(value, items);
      if (history.current.size > 80) history.current.delete(history.current.keys().next().value!);
    }
    setDraft(value);
    if (items !== mentions) setReferences({ ...references, mentions: items });
    const match = value.slice(0, caret).match(/(?:^|[\s([¿¡])@([^@\n,;!?]*)$/u);
    const start = match ? caret - match[1].length - 1 : -1;
    if (
      !inserting.current &&
      !undo &&
      match &&
      !items.some((m) => m.start === start) &&
      (search?.start === start ||
        draft[start] !== '@' ||
        !match[1] ||
        (/\S$/.test(match[1]) && contextOptions(context.index, match[1]).length > 0)) &&
      !(event as InputEvent).isComposing
    )
      open({ start, end: caret, query: match[1] });
    else setSearch(undefined);
  }
  function replace(range: Search, idx?: number) {
    const field = input.current;
    if (!field) return;
    const item = idx === undefined ? undefined : options[idx];
    if (idx !== undefined && !item) return;
    const next = item ? '@' + item.name + (range.end === draft.length ? ' ' : '') : '';
    const value = draft.slice(0, range.start) + next + draft.slice(range.end);
    if (value.length > field.maxLength) return;
    const updated = mentions
      .filter((m) => endOf(m) <= range.start || m.start >= range.end)
      .map((m) => (m.start >= range.end ? { ...m, start: m.start + value.length - draft.length } : m));
    if (item) {
      const v = item.value;
      const target =
        'checklistId' in v
          ? { kind: 'checklist' as const, id: v.checklistId }
          : { kind: 'project' as const, id: v.projectId };
      updated.push({ ...target, name: item.name, start: range.start });
      updated.sort((a, b) => a.start - b.start);
    }
    field.focus({ preventScroll: true });
    field.setSelectionRange(range.start, range.end);
    // Use the native edit transaction in WebView2 so Ctrl+Z also restores the trigger.
    inserting.current = updated;
    const inserted = document.execCommand('insertText', false, next);
    inserting.current = null;
    if (!inserted || value === draft) {
      setDraft(value);
      setReferences({ ...references, mentions: updated });
      field.setSelectionRange(range.start + next.length, range.start + next.length);
    }
    setSearch(undefined);
  }
  function key(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return false;
    if (search) {
      if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') setSearch(undefined);
        else if (e.key === 'Enter') {
          if (!e.repeat) replace(search, active);
        } else if (options.length)
          setActive((active + (e.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length);
        return true;
      }
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(e.key)) setSearch(undefined);
    }
    const field = e.currentTarget,
      caret = field.selectionStart;
    if (caret === field.selectionEnd && (e.key === 'Backspace' || e.key === 'Delete')) {
      const m = mentions.find((m) => (e.key === 'Backspace' ? endOf(m) === caret : m.start === caret));
      if (m) {
        e.preventDefault();
        replace({ start: m.start, end: endOf(m), query: '' });
        return true;
      }
    }
    return false;
  }
  const overlay = !!mentions.length && (
    <div className="pa-mention-mirror" aria-hidden="true" ref={mirror}>
      <MentionText items={mentions} text={draft} />
      {draft.endsWith('\n') ? ' ' : ''}
    </div>
  );
  const picker = search && (
    <div
      ref={menu}
      id={id}
      popover="manual"
      role="listbox"
      aria-label="Mencionar proyecto o checklist"
      className="pa-context-menu pa-mention-menu"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="pa-mention-header">
        Mencionar
        <button
          type="button"
          className="icon-button"
          aria-label="Cerrar menciones"
          onClick={() => setSearch(undefined)}
        >
          <X size={15} />
        </button>
      </div>
      <div className="pa-context-results">
        {options.map((item, i) => {
          const Icon = item.value.page === 'Proyecto' ? Folder : ListChecks;
          return (
            <button
              key={i}
              id={id + '-' + i}
              role="option"
              aria-selected={i === active}
              type="button"
              tabIndex={-1}
              onClick={() => replace(search, i)}
            >
              <Icon size={16} />
              <span>{item.name}</span>
              <small>{item.value.page === 'Proyecto' ? 'Proyecto' : item.project || 'Checklist'}</small>
            </button>
          );
        })}
        {!options.length && <small role="status">{context.error || 'Sin coincidencias'}</small>}
      </div>
    </div>
  );
  const warning = missing.map((m) => (
    <div key={m.start} role="alert" className="pa-context-warning">
      Ya no está disponible @{m.name}.{' '}
      <button
        type="button"
        className="text-link"
        onClick={() => {
          input.current?.focus();
          open({ start: m.start, end: endOf(m), query: '' });
        }}
      >
        Reemplazar
      </button>{' '}
      ·{' '}
      <button
        type="button"
        className="text-link"
        onClick={() => replace({ start: m.start, end: endOf(m), query: '' })}
      >
        Quitar
      </button>
    </div>
  ));
  return {
    overlay,
    picker,
    warning,
    missing: !!missing.length,
    key,
    change,
    sync,
    close: () => setSearch(undefined),
    controls: search ? id : undefined,
    active: search && options.length ? id + '-' + active : undefined,
  };
}
