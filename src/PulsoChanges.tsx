import { useId, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { projectColors } from './model';
import { agentApi, type Entry, type ElementReview, type ElementVersion } from './pulsoAgentApi';
import type { Destination } from './usePulsoWorkspaceBridge';
import './pulso-actions.css';

type Change = ElementReview & { action: number; key: string };
type View = { owner: string; openSource: (target: Destination) => void };

export function PulsoChanges({ turn, ...view }: View & { turn: Entry[] }) {
  const items = new Map<string, Change>();
  for (const entry of turn) {
    if (entry.status !== 'saved') continue;
    for (const review of entry.reviews ?? []) {
      const key = JSON.stringify([review.generation, review.kind, review.id]);
      const prev = items.get(key);
      if (prev) {
        prev.after = review.after;
        prev.action = entry.id;
      } else items.set(key, { ...review, action: entry.id, key });
    }
  }
  const changes = Array.from(items.values()).filter((item) => item.after || item.before);
  function rows(group: Change[], compactTasks = false) {
    return group.map((item) => (
      <Comparison {...view} key={item.key} item={item} compact={compactTasks && item.kind === 'block'} />
    ));
  }
  if (changes.length <= 3) return <>{rows(changes)}</>;

  // Group moves at their destination and deletions at their original location.
  const groups = new Map<string, Change[]>();
  const lists = new Set<string>();
  for (const item of changes) {
    const version = (item.after ?? item.before)!;
    const section = item.kind === 'section' ? item.id : version.sectionId;
    const list = version.target.id;
    lists.add(list);
    const key = JSON.stringify([item.generation, list, item.kind === 'checklist', section]);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  const compact = onlyNewTasks(changes);
  return (
    <ChangeList title="Revisar cambios" count={counts(changes)}>
      {Array.from(groups, ([key, group]) => {
        if (groups.size === 1 || group.length === 1) return rows(group, compact);
        const section = group.find((item) => item.kind === 'section');
        const first = section ?? group[0];
        const fields = (first.after ?? first.before)!.fields;
        const name = fields.Título || fields.Sección || 'Sin sección';
        const title = lists.size > 1 ? fields.Checklist + ' · ' + name : String(name);
        const blocks = group.filter((item) => item !== section);
        return (
          <ChangeList key={key} title={title} count={counts(blocks)}>
            {rows(group, onlyNewTasks(blocks))}
          </ChangeList>
        );
      })}
    </ChangeList>
  );
}

function ChangeList({ title, count, children }: { title: string; count: string; children: ReactNode }) {
  return (
    <details
      className="pa-changes"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open)
          e.currentTarget.scrollIntoView({ block: 'nearest' });
      }}
    >
      <summary>
        <ChevronDown size={14} aria-hidden="true" />
        <span title={title}>{title}</span>
        <small>{count}</small>
      </summary>
      {children}
    </details>
  );
}

function elementName({ kind, before, after }: Change) {
  if (kind === 'section') return 'Sección';
  if (kind === 'checklist') return 'Checklist';
  return (after ?? before)?.fields.Estado ? 'Tarea' : 'Párrafo';
}

function onlyNewTasks(items: Change[]) {
  return items.every((item) => !item.before && elementName(item) === 'Tarea');
}

function counts(items: Change[]) {
  if (onlyNewTasks(items))
    return items.length === 1 ? '1 tarea creada' : items.length + ' tareas creadas';
  const totals = new Map<string, number>();
  for (const item of items) {
    const name = elementName(item).toLowerCase();
    totals.set(name, (totals.get(name) ?? 0) + 1);
  }
  return Array.from(totals, ([name, n]) => {
    const plural = name === 'sección' ? 'secciones' : name + 's';
    return n + ' ' + (n === 1 ? name : plural);
  }).join(' · ');
}

function label(item: Change) {
  const { kind, before, after } = item;
  const name = elementName(item);
  const end = name === 'Párrafo' ? 'o' : 'a';
  const verb = !before
    ? 'cread'
    : !after
      ? 'eliminad'
      : kind === 'section'
        ? 'renombrad'
        : kind === 'block' &&
            before.fields.Texto === after.fields.Texto &&
            before.fields.Estado === after.fields.Estado
          ? 'movid'
          : 'editad';
  return name + ' ' + verb + end;
}

function value(version: ElementVersion | null | undefined, key: string) {
  const v = version?.fields[key];
  if (v == null) return '—';
  return String(
    key === 'Color'
      ? (projectColors.find((c) => c.value === v)?.label ?? v)
      : v || (v === 0 ? 0 : 'Sin título')
  );
}

function highlight(text: string, prev?: string) {
  if (!prev || prev === text) return text;
  const a = Array.from(prev),
    b = Array.from(text);
  let start = 0,
    end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const stop = b.length - end;
  return start === stop ? (
    <mark>{text}</mark>
  ) : (
    <>
      {b.slice(0, start).join('')}
      <mark>{b.slice(start, stop).join('')}</mark>
      {b.slice(stop).join('')}
    </>
  );
}

function Versions({ item, current }: { item: Change; current?: ElementVersion | null }) {
  const { before, after } = item;
  const all = [before, after, current];
  const fields = Object.keys(Object.assign({}, ...all.map((v) => v?.fields)));
  function differs(a: ElementVersion | null, b: ElementVersion | null, key: string) {
    return (
      a?.fields[key] !== b?.fields[key] ||
      (key === 'Checklist' && a?.target.id !== b?.target.id) ||
      (key === 'Sección' && a?.sectionId !== b?.sectionId) ||
      (key === 'Proyecto' && a?.projectId !== b?.projectId)
    );
  }
  const showCurrent = current !== undefined && fields.some((k) => differs(after, current, k));
  const changed = fields.filter(
    (k) => differs(before, after, k) || (current !== undefined && differs(after, current, k))
  );
  const moved =
    item.kind === 'block' && changed.some((k) => ['Checklist', 'Sección', 'Posición'].includes(k));
  const keys = fields.filter(
    (k) =>
      changed.includes(k) ||
      (moved && ['Checklist', 'Sección'].includes(k)) ||
      (item.kind === 'section' && k === 'Checklist')
  );

  const rows = ['Antes', 'Después de Pulso', 'Actual'];
  return (
    <dl>
      {all.map((v, i) => {
        if (v === undefined || (i === 2 && !showCurrent)) return null;
        return (
          <div key={i} data-version={i}>
            <dt>{rows[i]}</dt>
            <dd>
              {!v
                ? i === 0
                  ? 'No existía'
                  : i === 1
                    ? 'Se eliminó'
                    : 'Ya no está disponible'
                : (keys.length ? keys : fields).map((k) => (
                    <div key={k}>
                      {(keys.length !== 1 || !['Texto', 'Título', 'Nombre'].includes(k)) && (
                        <span>{k} · </span>
                      )}
                      {highlight(value(v, k), all[i - 1] ? value(all[i - 1], k) : undefined)}
                    </div>
                  ))}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Comparison({ item, owner, openSource, compact }: View & { item: Change; compact: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [current, setCurrent] = useState<ElementVersion | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const id = useId();
  async function read(navigate = false) {
    const ticket = ++request.current;
    setBusy(true);
    setError('');
    setCurrent(undefined);
    try {
      const live = await agentApi<ElementVersion | null>('currentElement', {
        owner,
        id: item.action,
        element: item.id,
        kind: item.kind,
      });
      if (ticket !== request.current) return;
      setCurrent(live);
      if (navigate && live) openSource(live.target);
      else setExpanded(true);
    } catch (e) {
      if (ticket === request.current) {
        setError(String(e));
        setExpanded(true);
      }
    } finally {
      if (ticket === request.current) setBusy(false);
    }
  }
  const target = item.kind === 'block' ? 'bloque' : item.kind === 'section' ? 'sección' : 'checklist';
  const summary = (item.after ?? item.before)!.fields;
  const name = summary.Texto ?? summary.Título ?? summary.Nombre;
  return (
    <section className="pa-comparison">
      <div>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          aria-label={compact ? label(item) + ' · ' + name : undefined}
          onClick={(event) => {
            if (!expanded) {
              void read();
              const row = event.currentTarget.closest('section');
              requestAnimationFrame(() => row?.scrollIntoView({ block: 'nearest' }));
            } else {
              request.current++;
              setBusy(false);
            }
            setExpanded(!expanded);
          }}
        >
          <ChevronDown size={14} />
          {!compact && label(item)}
          {(compact ||
            !expanded ||
            (item.before && item.after && item.before.fields.Texto === item.after.fields.Texto)) && (
            <span title={String(name)}>{name}</span>
          )}
        </button>
        {(current === undefined ? item.after : current) && (
          <button
            type="button"
            disabled={busy}
            className="text-link"
            title={'Abrir ' + target}
            aria-label={'Abrir ' + target}
            onClick={() => void read(true)}
          >
            <span>Abrir {target}</span> <ArrowUpRight size={13} />
          </button>
        )}
      </div>
      <div hidden={!expanded} id={id} aria-busy={busy}>
        {expanded && <Versions item={item} current={current} />}
        {busy && <small role="status">Consultando versión actual…</small>}
        {error && (
          <div role="alert">
            {error}{' '}
            <button type="button" className="text-link" onClick={() => void read()}>
              Reintentar
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
