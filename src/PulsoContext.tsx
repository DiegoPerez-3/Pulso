import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Folder, Layers, ListChecks, Locate, Plus, Search, X } from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { agentApi, detailObject, referencesOf, type Entry, type TurnContext } from './pulsoAgentApi';
import { dateLabel, fromISO, localDate } from './model';
import { normalizePulseText } from './pulseQuery';
import { hiddenScreen } from './assistantProfile';
import { useProfile } from './localProfile';
import { useSettings } from './SettingsHost';
import type { Presence } from './useWorkspacePresence';

export type Index = {
  financeScopes?: Array<{ spaceId: string; currency: 'ARS' | 'USD'; section: string }>;
  projects: { id: string; name: string }[];
  checklists: {
    id: string;
    name: string;
    projectId?: string | null;
    sections?: { id: string; title: string }[];
    blockIds: string[];
  }[];
  current?: TurnContext;
};

const empty: Index = { projects: [], checklists: [] };
const home: TurnContext = { page: 'Inicio' };

export function screenKey(screen?: TurnContext) {
  if (!screen) return '';
  return JSON.stringify([
    screen.page,
    screen.checklistId ?? screen.projectId,
    screen.blockId,
    screen.section,
    screen.spaceId,
    screen.currency,
    screen.financeView,
    screen.financeFilters,
    screen.financeSelection,
    screen.period,
    screen.date,
  ]);
}

function pageReferences(current?: TurnContext, scopes?: Index['financeScopes']): TurnContext[] {
  const period = localDate(new Date()).slice(0, 7);
  const month = dateLabel(fromISO(period + '-01'), { month: 'long', year: 'numeric' });
  const pages = [
    { page: 'Proyectos', label: 'Proyectos' },
    { page: 'Checklists', label: 'Checklists' },
    ...(scopes ?? []).map(({ section, spaceId, currency }) => ({
      spaceId,
      currency,
      page: 'Finanzas',
      section,
      period,
      label: 'Finanzas · ' + section + ' · ' + month,
    })),
    ...['Agenda', 'Clientes', 'Dominios', 'Suscripciones personales', 'Avisos'].map((section) => ({
      page: 'Vencimientos',
      section,
      period: section === 'Agenda' ? period : undefined,
      label: section === 'Agenda' ? 'Agenda · ' + month : section,
    })),
  ];
  return pages.filter((item) => screenKey(item) !== screenKey(current));
}

function resolve(index: Index, context?: TurnContext | null): TurnContext | undefined {
  if (!context?.page || context.page === 'Inicio') return;
  if (context.checklistId) {
    const list = index.checklists.find((c) => c.id === context.checklistId);
    if (!list || (context.blockId && !list.blockIds.includes(context.blockId))) return;
    const project = index.projects.find((p) => p.id === list.projectId);
    const label =
      (context.blockId && context.label) || [project?.name, list.name].filter(Boolean).join(' · ');
    return { ...context, projectId: project?.id, label };
  }
  if (context.projectId) {
    const project = index.projects.find((p) => p.id === context.projectId);
    return project && { ...context, label: project.name };
  }
  if (context.page === 'Finanzas' && context.spaceId && index.financeScopes) {
    const selected = index.financeScopes.find(
      (s) => s.spaceId === context.spaceId && s.currency === context.currency
    );
    if (!selected) return;
    return {
      ...context,
      ...selected,
      label: context.label?.replace(context.section ?? '', selected.section) ?? selected.section,
    };
  }
  if (context.page === 'Proyecto' || context.page === 'Editor') return;
  return { ...context, label: context.label || context.page };
}

export function originalContext(entry: Entry): TurnContext | null {
  const preview = detailObject(entry.preview);
  const source = detailObject(preview.context ?? null);
  const label =
    typeof preview.contextLabel === 'string'
      ? preview.contextLabel
      : typeof source.label === 'string' && source.page !== 'Inicio'
        ? source.label
        : undefined;
  if (typeof source.page === 'string' && source.page !== 'Inicio') {
    return { ...source, page: source.page, label } as TurnContext;
  }
  // An old label alone is not enough to identify the destination.
  return label ? { page: '', label } : null;
}

export function usePulsoContext(
  workspace: Presence | undefined,
  owner: string | undefined,
  selection: TurnContext | null | undefined,
  select: (value: TurnContext | null | undefined) => void,
  screens: TurnContext[],
  setScreens: (screens: TurnContext[]) => void
) {
  const profile = useProfile();
  const [remote, setRemote] = useState<{ owner: string; index: Index }>();
  const [error, setError] = useState('');
  const request = useRef(0);
  const refresh = useCallback(async () => {
    if (workspace || !owner) return;
    const id = ++request.current;
    try {
      const index = await agentApi<Index>('contextIndex', { owner });
      if (id !== request.current) return;
      if (!index?.projects || !index?.checklists) throw Error('No se pudo cargar el espacio.');
      setRemote({ owner, index });
      setError('');
    } catch (e) {
      if (id === request.current) {
        setRemote(undefined);
        setError(String(e));
      }
    }
  }, [!!workspace, owner]);
  useEffect(() => {
    if (workspace || !owner) return;
    const subscription = listen('pulso-context-changed', () => {
      if (!document.hidden) void refresh();
    });
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      request.current++;
      void subscription.then((unsubscribe) => unsubscribe());
      window.removeEventListener('focus', refresh);
    };
  }, [refresh, profile?.revision]);

  const local = useMemo(
    () =>
      workspace && {
        financeScopes: workspace.financeScopes,
        projects: workspace.projects,
        checklists: workspace.checklists.map((c) => ({
          id: c.id,
          name: c.name,
          projectId: c.projectId,
          blockIds: [...c.loose, ...c.sections.flatMap((s) => s.blocks)].map((b) => b.id),
        })),
      },
    [workspace?.projects, workspace?.checklists, workspace?.financeScopes]
  );
  const index: Index = local ?? (remote && remote.owner === owner ? remote.index : empty);
  const hidden = (view?: TurnContext | null) => hiddenScreen(view, profile?.options);
  const source = workspace
    ? workspace.active
      ? { ...workspace.screen, label: workspace.label }
      : undefined
    : index.current;
  const current = hidden(source) ? undefined : workspace ? source : resolve(index, source);
  const blocked = hidden(selection === undefined ? source : selection);
  const active = blocked ? undefined : selection === undefined ? current : resolve(index, selection);
  const missing =
    !!blocked ||
    (selection === undefined ? !!source && source.page !== 'Inicio' && !active : !!selection && !active);
  // A hidden reference stays attached to the draft until explicitly removed or restored.
  const screen = active ?? home;
  const extras = screens.map((item) => (hidden(item) ? undefined : resolve(index, item)));
  const blockedExtra = screens.map(hidden).find(Boolean);
  const missingExtra = extras.some((item) => !item);
  return {
    index,
    current,
    active,
    missing,
    blocked,
    blockedExtra,
    hidden,
    screen,
    select,
    refresh,
    error,
    screens,
    extras,
    missingExtra,
    setScreens,
  };
}

export type ChatContext = ReturnType<typeof usePulsoContext>;

export function PulsoOrigin({ entry }: { entry: Entry }) {
  const { screens, openedFrom, sentFrom } = referencesOf(entry);
  const primary = originalContext(entry);
  const labels = [primary?.label, ...screens.map((item) => item.label ?? item.page)].filter(Boolean);
  const trail = [
    openedFrom?.label && 'Abierto desde ' + openedFrom.label,
    sentFrom?.label && 'Enviado desde ' + sentFrom.label,
  ].filter(Boolean);
  if (!labels.length && !trail.length) return null;
  return (
    <div className="pf-origins">
      {!!trail.length && <small>{trail.join(' · ')}</small>}
      {labels.map((label, i) => (
        <small key={i} className="pf-origin">
          {i > 0 && '+ '}
          {label}
        </small>
      ))}
    </div>
  );
}

export function PulsoContext({ context, focus }: { context: ChatContext; focus: () => void }) {
  const { active, current, missing, select, index, refresh, error, extras, screens, setScreens } = context;
  const { openSettings } = useSettings();
  function reactivate(section: string) {
    return (
      <>
        Reactivá {section} en{' '}
        <button type="button" className="text-link" onClick={() => openSettings({ section: 'profile' })}>
          Personalización
        </button>
      </>
    );
  }
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const options = useMemo(() => (open ? contextOptions(index, query) : []), [open, query, index]);
  const term = normalizePulseText(query.trim());
  const matchesPage = (page: TurnContext) => normalizePulseText(page.page + ' ' + page.label).includes(term);
  const profile = useProfile();
  const pages =
    open && adding
      ? pageReferences(current, index.financeScopes).filter((page) => {
          if (hiddenScreen(page, profile?.options)) return false;
          return matchesPage(page);
        })
      : [];
  const showCurrent = current && (!term || (adding && matchesPage(current)));
  function included(value: TurnContext) {
    return screenKey(value) === screenKey(active) || screens.some((s) => screenKey(s) === screenKey(value));
  }
  function show(asReference: boolean) {
    setAdding(asReference);
    setOpen(true);
    setQuery('');
    position();
  }

  function choose(value: TurnContext | null | undefined) {
    if (adding && value) {
      if (!included(value)) setScreens([...screens, value]);
    } else {
      if (value && included(value)) setScreens(screens.filter((s) => screenKey(s) !== screenKey(value)));
      select(value);
    }
    menu.current?.hidePopover();
    focus();
  }
  function close() {
    menu.current?.hidePopover();
    (adding ? add : trigger).current?.focus({ preventScroll: true });
  }
  function position() {
    const panel = menu.current,
      anchor = trigger.current?.closest('form');
    if (panel && anchor) positionMenu(panel, anchor);
  }
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, [open]);
  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-option]:enabled'));
    if (e.key === 'Enter' && e.target === search.current) {
      e.preventDefault();
      buttons[0]?.click();
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [search.current!, ...buttons];
    const at = items.findIndex((item) => item === e.target);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  }
  return (
    <>
      <div className="pa-context-line">
        <button
          type="button"
          className="pf-context"
          ref={trigger}
          popoverTarget={id}
          aria-haspopup="dialog"
          onClick={() => show(false)}
          aria-controls={id}
          aria-expanded={open && !adding}
          title={active?.label ?? 'Elegir contexto'}
        >
          <Layers size={14} />
          <span>{active?.label ?? 'Elegir contexto'}</span>
          <ChevronDown size={13} />
        </button>
        {active && (
          <button
            type="button"
            className="icon-button"
            aria-label="Quitar contexto"
            title="Quitar contexto"
            onClick={() => choose(null)}
          >
            <X size={14} />
          </button>
        )}
        <button
          type="button"
          className="icon-button pa-add-reference"
          ref={add}
          popoverTarget={id}
          aria-haspopup="dialog"
          aria-controls={id}
          aria-expanded={open && adding}
          onClick={() => show(true)}
          title="Agregar referencia"
          aria-label="Agregar referencia"
        >
          <Plus size={16} />
        </button>
      </div>
      {!!screens.length && (
        <div className="pa-extra-screens" aria-label="Referencias adicionales">
          {screens.map((item, i) => {
            const name = extras[i]?.label ?? item.label ?? item.page;
            return (
              <button
                type="button"
                key={screenKey(item)}
                title={name}
                aria-label={'Quitar referencia · ' + name}
                data-missing={!extras[i] || undefined}
                onClick={() => {
                  setScreens(screens.filter((_, j) => j !== i));
                  focus();
                }}
              >
                <Layers size={13} />
                <span>{name}</span>
                <X size={13} />
              </button>
            );
          })}
        </div>
      )}
      {context.missingExtra && (
        <div className="pa-context-warning" role="alert">
          {context.blockedExtra ? (
            <>{reactivate(context.blockedExtra)} o quitá la referencia para enviar.</>
          ) : (
            'Una referencia ya no está disponible. Quitala antes de enviar.'
          )}
        </div>
      )}
      {missing && (
        <div className="pa-context-warning" role="alert">
          {context.blocked ? (
            <>{reactivate(context.blocked)}, elegí otro contexto o </>
          ) : (
            'No se pudo recuperar el contexto. Elegí otro o '
          )}
          <button type="button" className="text-link" onClick={() => choose(null)}>
            continuá sin contexto
          </button>
          .
        </div>
      )}
      <div
        id={id}
        ref={menu}
        popover="auto"
        className="pa-context-menu"
        role="dialog"
        aria-label={adding ? 'Agregar referencia' : 'Elegir contexto'}
        onToggle={(e) => {
          const visible = e.newState === 'open';
          setOpen(visible);
          if (visible) {
            position();
            void refresh();
            search.current?.focus({ preventScroll: true });
          }
        }}
        onBlur={(e) => {
          if (
            e.relatedTarget instanceof Node &&
            e.relatedTarget !== trigger.current &&
            e.relatedTarget !== add.current &&
            !e.currentTarget.contains(e.relatedTarget)
          )
            menu.current?.hidePopover();
        }}
        onKeyDown={navigate}
      >
        <div className="pa-context-search search-field">
          <Search size={16} />
          <input
            ref={search}
            placeholder={adding ? 'Buscar pantalla, proyecto o checklist' : 'Buscar proyecto o checklist'}
            aria-label={adding ? 'Buscar referencia' : 'Buscar proyecto o checklist'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="icon-button" type="button" onClick={close} aria-label="Cerrar buscador">
            <X size={16} />
          </button>
        </div>
        <div
          className="pa-context-results"
          onMouseDown={(e) => {
            // In WebView2, pressing the scrollbar can move focus to the workspace and close the menu.
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          {error && <small role="alert">{error}</small>}
          {showCurrent && (
            <button
              type="button"
              data-option
              disabled={adding && included(current)}
              onClick={() => choose(current)}
            >
              <Locate size={16} />
              <span>
                {adding ? 'Agregar sección actual' : 'Usar sección actual'}
                <small>{current.label}</small>
              </span>
            </button>
          )}
          {!!pages.length && (
            <div>
              <div className="pa-context-label">Pantallas</div>
              {pages.map((item) => (
                <button
                  type="button"
                  key={screenKey(item)}
                  data-option
                  disabled={included(item)}
                  onClick={() => choose(item)}
                >
                  <Layers size={16} />
                  <span>{item.label}</span>
                  {included(item) && <Check size={15} />}
                </button>
              ))}
            </div>
          )}
          {['Proyecto', 'Editor'].map((page) => {
            const rows = options.filter((item) => item.value.page === page);
            if (!rows.length) return null;
            const Icon = page === 'Proyecto' ? Folder : ListChecks;
            return (
              <div key={page}>
                <div className="pa-context-label">{page === 'Proyecto' ? 'Proyectos' : 'Checklists'}</div>
                {rows.map(({ name, project, value }) => {
                  const selected = adding ? included(value) : screenKey(active) === screenKey(value);
                  return (
                    <button
                      type="button"
                      data-option
                      key={'checklistId' in value ? value.checklistId : value.projectId}
                      aria-pressed={selected}
                      disabled={adding && selected}
                      onClick={() => choose(value)}
                    >
                      <Icon size={16} />
                      <span>
                        {name}
                        {project && <small>{project}</small>}
                      </span>
                      {selected && <Check size={15} />}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {!options.length && !pages.length && !showCurrent && !error && (
            <small role="status">Sin coincidencias</small>
          )}
        </div>
      </div>
    </>
  );
}

export function contextOptions(index: Index, query: string) {
  const term = normalizePulseText(query.trim());
  const projects = new Map(index.projects.map((p) => [p.id, p.name]));
  const items = [
    ...index.projects.map((p) => ({
      name: p.name,
      project: '',
      value: { page: 'Proyecto', projectId: p.id, label: p.name },
    })),
    ...index.checklists.map((c) => {
      const project = projects.get(c.projectId ?? '') ?? '';
      const label = [project, c.name].filter(Boolean).join(' · ');
      return {
        name: c.name,
        project,
        value: { page: 'Editor', checklistId: c.id, projectId: c.projectId ?? undefined, label },
      };
    }),
  ];
  return items
    .filter((item) => normalizePulseText(item.value.label).includes(term))
    .sort(
      (a, b) =>
        Number(normalizePulseText(b.name).startsWith(term)) -
          Number(normalizePulseText(a.name).startsWith(term)) || a.name.localeCompare(b.name, 'es')
    );
}
export function positionMenu(panel: HTMLElement, anchor: HTMLElement) {
  const box = anchor.getBoundingClientRect();
  const width = Math.min(360, window.innerWidth - 20, Math.max(280, box.width));
  const bottom = Math.max(8, Math.min(window.innerHeight - 150, window.innerHeight - box.top + 7));
  Object.assign(panel.style, {
    width: width + 'px',
    bottom: bottom + 'px',
    maxHeight: window.innerHeight - bottom - 8 + 'px',
    left: Math.max(10, Math.min(box.left, window.innerWidth - width - 10)) + 'px',
  });
}
