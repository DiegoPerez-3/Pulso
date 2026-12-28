import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  Clock3,
  Database,
  FolderClosed,
  ListChecks,
  ListFilter,
  Pilcrow,
  RotateCcw,
  CircleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { SearchGesture } from './pulse/PulseGesture';
import './empty-state.css';

type Tint = 'ice' | 'mint' | 'violet' | 'sand' | 'warn';
type Illustration = 'project' | 'list' | 'calendar' | 'report';

export function StateIcon({
  icon: Icon,
  tone = 'ice',
  size = 21,
}: {
  icon: LucideIcon;
  tone?: Tint;
  size?: number;
}) {
  return (
    <span className="ev-chip" data-tone={tone} aria-hidden="true">
      <Icon size={size} strokeWidth={1.7} />
    </span>
  );
}

const satellites = {
  project: [ListChecks, 'mint', CalendarDays, 'violet'],
  list: [Pilcrow, 'violet', Check, 'mint'],
  calendar: [Bell, 'violet', Clock3, 'mint'],
  report: [ArrowDownLeft, 'mint', ArrowUpRight, 'sand'],
} as const;
function TaskLines() {
  return (
    <>
      <i className="ev-done">
        <Check size={12} />
      </i>
      <i />
      <i />
    </>
  );
}
function Artwork({ kind }: { kind: Illustration }) {
  const [left, tint, right, other] = satellites[kind];
  return (
    <div className={'ev-art ev-' + kind} aria-hidden="true">
      <span className="ev-loop" />
      <span className="ev-loop inner" />
      <i className="star a" />
      <i className="star b" />
      <i className="star c" />
      <div className="ev-core">
        {kind === 'project' ? (
          <div className="ev-folder">
            <span className="ev-tab" />
            <div className="ev-paper second" />
            <div className="ev-paper first">
              <TaskLines />
            </div>
            <div className="ev-cover">
              <FolderClosed size={27} strokeWidth={1.7} />
            </div>
          </div>
        ) : (
          <>
            <div className="ev-sheet pair" />
            {kind === 'report' && (
              <div className="ev-sheet graph">
                <ChartNoAxesCombined size={62} strokeWidth={1.7} />
              </div>
            )}
            {kind === 'calendar' && (
              <div className="ev-sheet cal">
                <b />
                <div>
                  {Array.from({ length: 12 }, (_, i) => (
                    <i key={i} />
                  ))}
                </div>
              </div>
            )}
            {kind === 'list' && (
              <div className="ev-sheet pad">
                <b />
                <TaskLines />
              </div>
            )}
          </>
        )}
      </div>
      <span className="ev-orb west">
        <StateIcon icon={left} tone={tint} />
      </span>
      <span className="ev-orb east">
        <StateIcon icon={right} tone={other} />
      </span>
    </div>
  );
}

type StateProps = {
  title: string;
  description?: ReactNode;
  illustration?: Illustration;
  icon?: ReactNode;
  variant?: 'page' | 'compact' | 'section' | 'line' | 'report' | 'warning';
  children?: ReactNode;
  announce?: 'status' | 'alert';
};
// Decide once on mount. Changing focus later must not replay an entrance.
function enterState(node: HTMLDivElement | null) {
  if (!node) return;
  const parentMotion = node.closest('[data-page-motion], [data-work-return], .ps-page');
  node.toggleAttribute('data-appear', !parentMotion && !document.activeElement?.matches(':focus-visible'));
}
export function EmptyState({
  title,
  description,
  illustration,
  icon,
  variant = 'compact',
  children,
  announce,
}: StateProps) {
  const inline = variant === 'line' || variant === 'warning' || variant === 'section';
  const Heading = inline ? 'h3' : 'h2';
  const style = inline
    ? variant === 'section'
      ? 'ev-inline'
      : variant === 'warning'
        ? 'ev-notice elevated'
        : 'ev-notice'
    : 'ev-state ' + (variant === 'compact' ? 'small' : variant === 'report' ? 'report-quiet' : '');
  return (
    <div ref={enterState} className={style}>
      {illustration ? <Artwork kind={illustration} /> : icon}
      <div className="ev-copy" role={announce} aria-atomic={announce ? true : undefined}>
        <Heading>{title}</Heading>
        {description && <p>{description}</p>}
      </div>
      {children && (inline ? children : <div className="ev-actions">{children}</div>)}
    </div>
  );
}

// Keep the live region mounted while typing, including when the list disappears.
export function SearchStatus({
  query,
  count,
  filtered,
}: {
  query: string;
  count: number;
  filtered: boolean;
}) {
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!query && !filtered) {
      setMessage('');
      return;
    }
    const timer = setTimeout(() => {
      const total = count === 0 ? 'Sin resultados' : count === 1 ? '1 resultado' : count + ' resultados';
      setMessage(query ? total + ' para «' + query + '»' : total + ' con estos filtros');
    }, 350);
    return () => clearTimeout(timer);
  }, [query, count, filtered]);
  return (
    <span role="status" aria-atomic="true" className="wk-visually-hidden">
      {message}
    </span>
  );
}

export function SearchEmpty({
  query,
  filters,
  description,
  onClear,
}: {
  query: string;
  filters: Readonly<Record<string, string>>;
  description: string;
  onClear: () => void;
}) {
  const text = query.trim();
  return (
    <EmptyState
      icon={text ? <SearchGesture query={filters} /> : <StateIcon icon={ListFilter} />}
      title={text ? 'Sin resultados para «' + text + '»' : 'Sin resultados con estos filtros'}
      description={description}
    >
      <button type="button" className="button subtle" onClick={onClear}>
        <X size={15} />
        {text ? 'Limpiar búsqueda' : 'Limpiar filtros'}
      </button>
    </EmptyState>
  );
}
export type ReadState = { reading: boolean; failed: boolean; retry: () => void };
// Give a fast local read time to finish. Only the indicator is delayed.
export function LoadingState({ label, skeleton = false }: { label: string; skeleton?: boolean }) {
  const [visible, show] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => show(true), 180);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className={visible ? 'ev-loading' : 'wk-visually-hidden'}>
      <div role="status" className="ev-notice wait">
        <span className="ev-loader" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <p>{label}</p>
      </div>
      {visible && skeleton && (
        <div className="ev-ghosts" aria-busy="true" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div className="ev-ghost" key={i}>
              <i />
              <b />
              <b />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReadNotice({
  state,
  area,
  hasLocal = false,
}: {
  state: ReadState;
  area: 'agenda' | 'finance' | 'register';
  hasLocal?: boolean;
}) {
  const agenda = area === 'agenda',
    register = area === 'register';
  if (state.reading && !state.failed)
    return (
      <LoadingState
        label={
          agenda ? 'Consultando vencimientos…' : register ? 'Consultando registros…' : 'Consultando cuentas…'
        }
        skeleton={!agenda && !hasLocal}
      />
    );
  if (!state.failed) return null;
  const title = agenda
    ? hasLocal
      ? 'Agenda incompleta'
      : 'Faltan vencimientos por verificar'
    : register
      ? 'No se pudieron actualizar los registros'
      : hasLocal
        ? 'No se pudieron actualizar las cuentas'
        : 'No se pudieron leer las cuentas';
  const description = agenda
    ? 'No pudimos actualizar los vencimientos. Los avisos y las entregas guardados en este equipo siguen disponibles.'
    : hasLocal
      ? 'Estás viendo los últimos datos disponibles. Volvé a intentarlo para actualizarlos.'
      : register
        ? 'Volvé a intentarlo para consultar esta sección. No se modificó ningún dato.'
        : 'Volvé a intentarlo para consultar tus saldos y movimientos. No se modificó ningún dato.';
  return (
    <EmptyState
      title={title}
      description={description}
      variant={agenda || hasLocal ? 'warning' : 'compact'}
      icon={<StateIcon icon={agenda || hasLocal ? CircleAlert : Database} tone="warn" size={24} />}
      announce="alert"
    >
      <button type="button" className="button subtle" disabled={state.reading} onClick={state.retry}>
        <RotateCcw size={16} />
        {state.reading ? 'Consultando…' : 'Volver a intentar'}
      </button>
    </EmptyState>
  );
}
