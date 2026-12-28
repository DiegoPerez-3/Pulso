import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronRight, Circle, FolderOpen, Plus, X } from 'lucide-react';
import { formatArs, formatCompactTokens, PROJECT_COLOR_HEX } from '../data';
import type { ProjectColor, SectionId, ShowcaseProject, ShowcaseState } from '../types';

export type Panel =
  | { kind: Exclude<SectionId, 'Inicio'> | 'Agentes' | 'Nuevo proyecto' | 'Datos y copias' }
  | { kind: 'Proyecto' | 'Prioridad'; id: string };

interface Props {
  panel: Panel;
  state: ShowcaseState;
  onClose: () => void;
  onOpen: (panel: Panel) => void;
  onCreate: (name: string, color: ProjectColor, group: string) => void;
  onSelectProject: (id: string) => void;
  onToggleTask: (id: string) => void;
  onResolve: (id: string) => void;
}

const colorChoices = {
  ice: 'Hielo',
  mint: 'Menta',
  violet: 'Lavanda',
  sand: 'Arena',
  coral: 'Coral',
  sky: 'Celeste',
} as const;
const sessionLabels = { running: 'En actividad', waiting: 'En espera', idle: 'Finalizada' };

function NewProject({ onCreate }: Pick<Props, 'onCreate'>) {
  const [color, setColor] = useState<ProjectColor>('ice');
  return (
    <form
      className="inspector-form"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const name = String(data.get('name') ?? '').trim();
        if (name) onCreate(name, color, String(data.get('group') ?? '').trim() || 'Sin grupo');
      }}
    >
      <label>
        Nombre del proyecto
        <input name="name" required maxLength={100} pattern=".*\S.*" placeholder="Nombre" autoFocus />
      </label>
      <label>
        Grupo <small>(opcional)</small>
        <input name="group" maxLength={80} placeholder="Sin grupo" />
      </label>
      <fieldset>
        <legend>Color</legend>
        <div className="inspector-colors">
          {Object.entries(colorChoices).map(([id, name]) => (
            <button
              type="button"
              key={id}
              aria-pressed={color === id}
              aria-label={name}
              title={name}
              style={{ background: PROJECT_COLOR_HEX[id] }}
              onClick={() => setColor(id as ProjectColor)}
            >
              {color === id && <Check size={16} />}
            </button>
          ))}
        </div>
      </fieldset>
      <button className="inspector-primary">
        <Plus size={16} /> Crear proyecto
      </button>
    </form>
  );
}

export function WorkspaceInspector({
  panel,
  state,
  onClose,
  onOpen,
  onCreate,
  onSelectProject,
  onToggleTask,
  onResolve,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    if (panel.kind === 'Nuevo proyecto') ref.current?.querySelector('input')?.focus();
    else titleRef.current?.focus();
    ref.current?.scrollTo(0, 0);
  }, [panel]);
  const project = panel.kind === 'Proyecto' ? state.projects.find((p) => p.id === panel.id) : undefined;
  const priority = panel.kind === 'Prioridad' ? state.priorities.find((p) => p.id === panel.id) : undefined;
  const checklist = state.checklist;
  const openPriorities = state.priorities.filter((p) => !p.resolved).sort((a, b) => a.daysLeft - b.daysLeft);
  const projectRows = (projects: ShowcaseProject[]) =>
    projects.map((p) => (
      <button className="inspector-row" key={p.id} onClick={() => onSelectProject(p.id)}>
        <FolderOpen size={19} color={PROJECT_COLOR_HEX[p.color]} />
        <span>
          <strong>{p.name}</strong>
          <small>
            {p.group} · {p.status}
          </small>
        </span>
        <ChevronRight size={15} />
      </button>
    ));
  const priorityRows = (rows: typeof openPriorities) =>
    rows.map((p) => (
      <button className="inspector-row" key={p.id} onClick={() => onOpen({ kind: 'Prioridad', id: p.id })}>
        <span>
          <strong>{p.name}</strong>
          <small>
            {p.kind} · {p.timingLabel}
          </small>
        </span>
        <ChevronRight size={15} />
      </button>
    ));
  const title =
    project?.name ?? priority?.name ?? (panel.kind === 'Checklists' ? checklist.name : panel.kind);
  const finance = state.finance;
  const agents = state.agents;
  return (
    <dialog
      className="workspace-inspector"
      aria-labelledby={headingId}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target !== ref.current) return;
        const box = e.currentTarget.getBoundingClientRect();
        if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
          onClose();
      }}
    >
      <header>
        <div>
          <small>{priority?.kind ?? (project ? 'Proyecto' : 'Pulso · Demo local')}</small>
          <h2 id={headingId} ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
        </div>
        <button onClick={onClose} aria-label="Cerrar detalle">
          <X size={19} />
        </button>
      </header>
      {panel.kind === 'Nuevo proyecto' && <NewProject onCreate={onCreate} />}
      {panel.kind === 'Proyectos' && (
        <>
          <div className="inspector-list">{projectRows(state.projects)}</div>
          <button className="inspector-primary" onClick={() => onOpen({ kind: 'Nuevo proyecto' })}>
            <Plus size={15} /> Nuevo proyecto
          </button>
        </>
      )}
      {project && (
        <>
          <dl>
            <div>
              <dt>Grupo</dt>
              <dd>{project.group}</dd>
            </div>
            <div>
              <dt>Estado</dt>
              <dd>{project.status}</dd>
            </div>
            {project.domainName && (
              <div>
                <dt>Dominio</dt>
                <dd>{project.domainName}</dd>
              </div>
            )}
          </dl>
          {checklist.projectId === project.id && (
            <button className="inspector-row" onClick={() => onOpen({ kind: 'Checklists' })}>
              <span>
                <small>Checklist</small>
                <strong>{checklist.name}</strong>
              </span>
              <ArrowUpRight size={16} />
            </button>
          )}
          <h3>Próximos vencimientos</h3>
          {openPriorities.some((p) => p.projectId === project.id) ? (
            priorityRows(openPriorities.filter((p) => p.projectId === project.id))
          ) : (
            <p>Sin vencimientos pendientes.</p>
          )}
        </>
      )}
      {panel.kind === 'Vencimientos' &&
        (openPriorities.length ? priorityRows(openPriorities) : <p>Todo al día.</p>)}
      {priority && (
        <>
          <p>{priority.detail}</p>
          <dl>
            <div>
              <dt>Proyecto</dt>
              <dd>{priority.projectName}</dd>
            </div>
            <div>
              <dt>Vencimiento</dt>
              <dd>{priority.timingLabel}</dd>
            </div>
            {priority.amountLabel && (
              <div>
                <dt>Importe</dt>
                <dd>{priority.amountLabel}</dd>
              </div>
            )}
          </dl>
          <button
            className="inspector-primary"
            disabled={priority.resolved}
            onClick={() => {
              onResolve(priority.id);
              onClose();
            }}
          >
            <Check size={16} />{' '}
            {priority.resolved
              ? 'Atendido'
              : priority.kind === 'Cobro'
                ? 'Registrar cobro de prueba'
                : 'Marcar como atendido'}
          </button>
        </>
      )}
      {panel.kind === 'Checklists' && (
        <>
          <p>
            {checklist.projectName} · {checklist.tasks.filter((t) => t.done).length} de{' '}
            {checklist.tasks.length} hechas
          </p>
          {checklist.tasks.map((t) => (
            <button
              key={t.id}
              className="inspector-row inspector-task"
              aria-pressed={t.done}
              onClick={() => onToggleTask(t.id)}
            >
              {t.done ? <Check size={18} /> : <Circle size={16} />}
              <span>{t.text}</span>
            </button>
          ))}
        </>
      )}
      {panel.kind === 'Agentes' && (
        <>
          <h3>Límites de Codex · {agents.codexPlan}</h3>
          <dl>
            <div>
              <dt>5 horas</dt>
              <dd>
                {agents.codex5hPercent}% usado · reinicio en {agents.codex5hReset}
              </dd>
            </div>
            <div>
              <dt>7 días</dt>
              <dd>
                {agents.codex7dPercent}% usado · reinicio en {agents.codex7dReset}
              </dd>
            </div>
          </dl>
          <h3>Antigravity hoy</h3>
          <p>
            {agents.agSessionsToday} sesiones ·{' '}
            {formatCompactTokens(agents.agInputTokens + agents.agOutputTokens)} tokens
          </p>
          <h3>Sesiones locales</h3>
          {agents.sessions.map((s) => (
            <div key={s.id} className="inspector-row">
              <span>
                <small>
                  {s.provider === 'codex' ? 'Codex' : 'Antigravity'} · {sessionLabels[s.status]}
                </small>
                <strong>{s.title}</strong>
                <small>
                  {s.workspace} · {s.updatedRel}
                </small>
              </span>
            </div>
          ))}
        </>
      )}
      {panel.kind === 'Finanzas' && (
        <>
          <small className="inspector-caption">Empresa · Saldo por recuperar</small>
          <strong className="inspector-value">{formatArs(finance.toRecoverCents)}</strong>
          <dl>
            {(
              [
                ['Ingresos del mes', finance.monthIncomeCents],
                ['Gastos del mes', finance.monthExpenseCents],
                ['Recuperado', finance.recoveredCents],
                ['Ganancia de Participante A', finance.firstProfitCents],
                ['Ganancia de Participante B', finance.secondProfitCents],
              ] as const
            ).map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{formatArs(value)}</dd>
              </div>
            ))}
          </dl>
          <h3>Suscripciones personales</h3>
          {finance.subscriptions.map((s) => (
            <div className="inspector-row" key={s.id}>
              <span>
                <strong>{s.name}</strong>
                <small>{s.dueLabel}</small>
              </span>
              {s.planLabel}
            </div>
          ))}
        </>
      )}
      {panel.kind === 'Datos y copias' && (
        <p>
          Los cambios de Pulso duran hasta que recargues la página. Podés volver a los datos de ejemplo con
          «Restablecer demo».
        </p>
      )}
    </dialog>
  );
}
