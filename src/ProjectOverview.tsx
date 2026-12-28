import { EmptyState, StateIcon } from './EmptyState';
import { useProfile } from './localProfile';
import { useMemo, useState, useRef, type ReactNode, type ComponentProps } from 'react';
import {
  ArrowLeft,
  ListChecks,
  ChevronRight,
  Archive,
  ArchiveRestore,
  Copy,
  Ellipsis,
  UserRound,
  Wallet,
  Square,
  Flag,
  Globe2,
  Link,
  FileCheck2,
  Plus,
  Settings2,
} from 'lucide-react';
import type { Project, Workspace } from './model';
import { dateLabel, fromISO, localDate, progress } from './model';
import { ProjectFinance, projectScopes } from './FinanceManagement';
import { projectSummary } from './ProjectPreview';
import ProjectForm from './ProjectForm';
import { Dialog } from './Dialog';
import type { FinanceScope, ApplyFinance, FinanceData, FinanceTarget } from './finance';
import { PageMotion } from './PageMotion';
import { ProjectGlyph, StatusLabel } from './Dashboard';
import { SaveDialog } from './SaveDialog';
import { Select } from './Select';
import { formatCents } from './financeView';
import { LinkClient, LinkDomain } from './ProjectRelations';
import TaskProgress from './TaskProgress';
import './project-overview.css';

const date = (value: string) =>
  dateLabel(fromISO(value), { day: 'numeric', month: 'short', year: 'numeric' });
export default function ProjectOverview({
  project,
  workspace,
  finance,
  onEdit,
  onDuplicate,
  onOpenChecklist,
  onCreateChecklist,
  onOpenFinance,
  onEconomy,
  onBack,
  backLabel = 'Proyectos',
  onChange,
  onAssociateChecklist,
  onApply,
}: {
  project: Project;
  workspace: Workspace;
  finance: FinanceData | null;
  onEdit: () => void;
  onDuplicate: ComponentProps<typeof ProjectForm>['onSave'];
  onOpenChecklist: (id: string, blockId?: string) => void;
  onCreateChecklist: () => void;
  onEconomy: (scope: FinanceScope, id: string) => void;
  onOpenFinance: (target: FinanceTarget) => void;
  onBack: () => void;
  backLabel?: 'Inicio' | 'Proyectos' | 'Finanzas' | 'Agenda';
  onChange: (patch: Pick<Project, 'archived' | 'deliveredOn'>, message: string) => Promise<void>;
  onAssociateChecklist: (id: string) => Promise<void>;
  onApply: ApplyFinance;
}) {
  const options = useProfile()?.options;
  const [dialog, setDialog] = useState<
    'checklist' | 'client' | 'domain' | 'delivery' | 'options' | 'archive' | 'duplicate' | null
  >(null);
  const [requestedEconomy, requestEconomy] = useState(false);
  const [reopenError, setReopenError] = useState(false);
  const deliveryAction = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState('');
  const [delivered, setDelivered] = useState(localDate(new Date()));
  const {
    lists: checklists,
    pending,
    total,
    done,
  } = projectSummary(project, workspace.checklists, workspace.lastChecklist);
  const percent = total ? Math.round((100 * done) / total) : 0;
  const available = workspace.checklists.filter((c) => c.projectId !== project.id);
  const services = finance?.services.filter((s) => s.projectId === project.id) ?? [];
  const directCustomers =
    finance?.customers.filter(
      (c) =>
        !services.some((s) => s.customerId === c.id) &&
        finance.obligations?.some((o) => o.customerId === c.id && o.projectId === project.id)
    ) ?? [];
  const domains = finance?.domains.filter((d) => d.projectId === project.id) ?? [];
  const hasClients = options?.clients && (services.length > 0 || directCustomers.length > 0);
  const hasDomains = options?.domains && domains.length > 0;
  const scopes = useMemo(
    () => (finance && options?.billing ? projectScopes(finance, project.id) : []),
    [finance, options?.billing, project.id]
  );
  const economy = scopes.length > 0 && (requestedEconomy || scopes.some((s) => s.linked));
  const commercial = !!(hasClients || hasDomains || economy);
  const group = workspace.groups.find((g) => g.id === project.groupId);
  async function associate() {
    if (selected) {
      await onAssociateChecklist(selected);
      setDialog(null);
    }
  }
  async function confirmDelivery() {
    if (
      delivered &&
      delivered <= localDate(new Date()) &&
      (!project.startOn || delivered >= project.startOn)
    ) {
      await onChange({ deliveredOn: delivered }, 'Entrega confirmada');
      setDialog(null);
      requestAnimationFrame(() => deliveryAction.current?.focus({ preventScroll: true }));
    }
  }
  return (
    <article className="project-overview" data-color={project.color}>
      <button className="wk-back overview-back" onClick={onBack}>
        <ArrowLeft size={15} /> {backLabel}
      </button>
      <header className="overview-header">
        <PageMotion stage="title" className="overview-title">
          <ProjectGlyph color={project.color} />
          <h1>{project.name}</h1>
        </PageMotion>
        <div className="overview-actions">
          <button className="button subtle" aria-label="Editar proyecto" onClick={onEdit}>
            <Settings2 size={15} />
            <span>Editar proyecto</span>
          </button>
          <button
            ref={more}
            className="icon-button"
            aria-label="Opciones del proyecto"
            title="Opciones del proyecto"
            aria-haspopup="dialog"
            onClick={() => setDialog('options')}
          >
            <Ellipsis size={19} />
          </button>
        </div>
      </header>
      <PageMotion stage="subtitle" className="overview-context">
        <StatusLabel project={project} />
        {project.archived && (
          <button className="text-link overview-archived" onClick={() => setDialog('archive')}>
            <ArchiveRestore size={14} /> Archivado · Recuperar
          </button>
        )}
        <span>{group?.name ?? 'Sin grupo'}</span>
      </PageMotion>
      {project.description && <p className="overview-description">{project.description}</p>}
      <PageMotion stage="content" className="overview-content">
        <div className="project-work">
          <OverviewSection
            title="Checklists"
            count={checklists.length}
            action={
              <>
                {available.length > 0 && (
                  <button
                    className="text-link"
                    onClick={() => {
                      setSelected(available[0].id);
                      setDialog('checklist');
                    }}
                  >
                    <Link size={14} /> Asociar existente
                  </button>
                )}
                <button className="button primary" onClick={onCreateChecklist}>
                  <Plus size={14} /> Nueva checklist
                </button>
              </>
            }
          >
            {!checklists.length && (
              <EmptyState
                variant="line"
                icon={<StateIcon icon={ListChecks} tone="mint" />}
                title="Tareas y notas del proyecto"
                description="Creá una checklist para organizar el trabajo. Cuando agregues tareas, vas a ver el avance del proyecto."
              />
            )}
            {checklists.map((c) => {
              const p = progress(c);
              return (
                <button
                  className="overview-row"
                  key={c.id}
                  data-color={c.color}
                  data-work-key={'checklist:' + c.id}
                  onClick={() => onOpenChecklist(c.id)}
                >
                  <span className="index-document-icon">
                    <FileCheck2 size={18} aria-hidden="true" />
                  </span>
                  <span className="overview-row-copy">
                    <strong>{c.name}</strong>
                    <small>
                      {c.sections.length
                        ? c.sections.length + (c.sections.length === 1 ? ' sección' : ' secciones')
                        : 'Sin secciones'}
                    </small>
                  </span>
                  <TaskProgress {...p} />
                  <ChevronRight size={16} />
                </button>
              );
            })}
          </OverviewSection>
          {finance && economy && (
            <ProjectFinance
              scopes={scopes}
              data={finance}
              projects={workspace.projects}
              projectId={project.id}
              apply={onApply}
              onOpen={onOpenFinance}
              open={(scope) => onEconomy(scope, project.id)}
            />
          )}
        </div>
        <aside className="overview-details" aria-label="Datos del proyecto">
          <section className="overview-dates" aria-label="Fechas del proyecto">
            <h2>Fechas</h2>
            {!(project.dueOn || project.startOn || project.deliveredOn) ? (
              <button className="text-link" onClick={onEdit}>
                <Plus size={14} /> Añadir fechas
              </button>
            ) : (
              <dl>
                {project.startOn && (
                  <div>
                    <dt>Inicio</dt>
                    <dd>{date(project.startOn)}</dd>
                  </div>
                )}
                {project.dueOn && (
                  <div>
                    <dt>Entrega prevista</dt>
                    <dd>{date(project.dueOn)}</dd>
                  </div>
                )}
                {project.deliveredOn && (
                  <div>
                    <dt>Entregado</dt>
                    <dd>{date(project.deliveredOn)}</dd>
                  </div>
                )}
              </dl>
            )}
            {project.deliveredOn ? (
              <button
                ref={deliveryAction}
                className="text-link"
                onClick={async () => {
                  setReopenError(false);
                  try {
                    await onChange({ deliveredOn: undefined }, 'Entrega reabierta');
                    requestAnimationFrame(() =>
                      (deliveryAction.current ?? more.current)?.focus({ preventScroll: true })
                    );
                  } catch {
                    setReopenError(true);
                  }
                }}
              >
                Reabrir entrega
              </button>
            ) : (
              project.dueOn && (
                <button
                  ref={deliveryAction}
                  className="text-link"
                  onClick={() => {
                    setDelivered(localDate(new Date()));
                    setDialog('delivery');
                  }}
                >
                  <Flag size={14} /> Marcar como entregado
                </button>
              )
            )}
            {reopenError && (
              <p role="alert" className="form-error">
                No se pudo reabrir la entrega. Volvé a intentarlo.
              </p>
            )}
          </section>
          {!commercial && (
            <>
              {!!total && (
                <section className="overview-progress" aria-label="Avance">
                  <h2>Avance</h2>
                  <>
                    <div>
                      <span>
                        {done} de {total} {total === 1 ? 'tarea hecha' : 'tareas hechas'}
                      </span>
                      <span>{percent} %</span>
                    </div>
                    <span
                      className="overview-track"
                      role="progressbar"
                      aria-label="Tareas completadas"
                      aria-valuenow={percent}
                    >
                      <span
                        data-fraction={done / total}
                        style={{ transform: 'scaleX(' + done / total + ')' }}
                      />
                    </span>
                  </>
                </section>
              )}
              {!!total && (
                <section className="overview-next">
                  <h2>Próxima tarea</h2>
                  {pending ? (
                    <button
                      type="button"
                      className="overview-row"
                      data-work-key={'next:' + pending.task.id}
                      onClick={() => onOpenChecklist(pending.list.id, pending.task.id)}
                    >
                      <Square size={16} aria-hidden="true" />
                      <span className="overview-row-copy">
                        <strong>{pending.task.text || 'Tarea sin título'}</strong>
                        <small>{pending.list.name}</small>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ) : (
                    <p className="quiet-note">Todas las tareas están hechas.</p>
                  )}
                </section>
              )}
            </>
          )}
          {hasClients && (
            <OverviewSection
              title="Clientes"
              count={services.length + directCustomers.length}
              action={
                <button
                  className="icon-button"
                  aria-label="Asociar cliente"
                  title="Asociar cliente"
                  disabled={!finance}
                  onClick={() => setDialog('client')}
                >
                  <Plus size={14} />
                </button>
              }
            >
              {directCustomers.map((c) => (
                <ClientRow
                  key={c.id}
                  name={c.name}
                  detail="Cuenta del proyecto"
                  open={options?.billing ? () => onOpenFinance({ kind: 'customer', id: c.id }) : undefined}
                />
              ))}
              {services.map((s) => {
                const name = finance!.customers.find((c) => c.id === s.customerId)?.name ?? 'Cliente';
                const due = finance!.installments
                  .filter((i) => i.serviceId === s.id && !i.incomeId)
                  .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
                const mode =
                  s.mode === 'none' ? 'Sin cobro' : s.mode === 'monthly' ? 'Mensual' : 'Pago único';
                const detail = s.paused
                  ? 'Cobros en pausa'
                  : due
                    ? mode +
                      ' · ' +
                      formatCents(due.remainingCents ?? due.amountCents) +
                      ' · ' +
                      (due.dueDate < finance!.asOf ? 'Venció el ' : 'Vence el ') +
                      date(due.dueDate)
                    : mode;
                return (
                  <ClientRow
                    key={s.id}
                    name={name}
                    detail={detail}
                    open={
                      options?.billing
                        ? () => onOpenFinance({ kind: 'customer', id: s.customerId, serviceId: s.id })
                        : undefined
                    }
                  />
                );
              })}
            </OverviewSection>
          )}
          {hasDomains && (
            <OverviewSection
              title="Dominios"
              count={domains.length}
              action={
                <button
                  className="icon-button"
                  aria-label="Asociar dominio"
                  title="Asociar dominio"
                  disabled={!finance}
                  onClick={() => setDialog('domain')}
                >
                  <Plus size={14} />
                </button>
              }
            >
              {domains.map((d) => (
                <button
                  className="overview-row"
                  key={d.id}
                  onClick={() => onOpenFinance({ kind: 'domain', id: d.id })}
                >
                  <Globe2 size={18} className="domain" />
                  <span className="overview-row-copy">
                    <strong>{d.name}</strong>
                    <small>
                      {d.clientPays
                        ? 'Renueva el cliente'
                        : d.dueDate
                          ? 'Renueva el ' + date(d.dueDate)
                          : 'Sin fecha de renovación'}
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </OverviewSection>
          )}
        </aside>
      </PageMotion>
      {dialog === 'options' && (
        <Dialog title="Opciones del proyecto" onClose={() => setDialog(null)}>
          <div className="overview-options">
            {options?.clients && (
              <button disabled={!finance} onClick={() => setDialog('client')}>
                <UserRound />
                Asociar cliente
              </button>
            )}
            {options?.domains && (
              <button disabled={!finance} onClick={() => setDialog('domain')}>
                <Globe2 />
                Asociar dominio
              </button>
            )}
            {!!scopes.length && !economy && (
              <button
                onClick={() => {
                  requestEconomy(true);
                  setDialog(null);
                  requestAnimationFrame(() =>
                    document.querySelector<HTMLElement>('.project-finance button')?.focus()
                  );
                }}
              >
                <Wallet />
                Añadir resumen económico
              </button>
            )}
            {!project.dueOn && !project.deliveredOn && (
              <button
                onClick={() => {
                  setDelivered(localDate(new Date()));
                  setDialog('delivery');
                }}
              >
                <Flag />
                Marcar como entregado
              </button>
            )}
            <button onClick={() => setDialog('duplicate')}>
              <Copy />
              Duplicar proyecto
            </button>
            <button onClick={() => setDialog('archive')}>
              {project.archived ? (
                <>
                  <ArchiveRestore />
                  Recuperar proyecto
                </>
              ) : (
                <>
                  <Archive />
                  Archivar proyecto
                </>
              )}
            </button>
          </div>
        </Dialog>
      )}
      {dialog === 'archive' && (
        <SaveDialog
          title={project.archived ? 'Recuperar proyecto' : 'Archivar proyecto'}
          label={project.archived ? 'Recuperar' : 'Archivar'}
          onClose={() => setDialog(null)}
          onSave={async () => {
            await onChange(
              { archived: project.archived ? undefined : true },
              project.archived ? 'Proyecto recuperado' : 'Proyecto archivado'
            );
            setDialog(null);
            requestAnimationFrame(() => more.current?.focus({ preventScroll: true }));
          }}
        >
          <p className="dialog-description">
            {project.archived
              ? '«' + project.name + '» volverá al listado de proyectos con su estado y sus vínculos.'
              : '«' +
                project.name +
                '» se moverá a Archivados. Las checklists seguirán disponibles y los vencimientos y cobros se mantendrán activos.'}
          </p>
        </SaveDialog>
      )}
      {dialog === 'duplicate' && (
        <ProjectForm
          template={project}
          groups={workspace.groups}
          onClose={() => setDialog(null)}
          onSave={onDuplicate}
        />
      )}
      {dialog === 'client' && finance && (
        <LinkClient projectId={project.id} data={finance} apply={onApply} onClose={() => setDialog(null)} />
      )}
      {dialog === 'domain' && finance && (
        <LinkDomain projectId={project.id} data={finance} apply={onApply} onClose={() => setDialog(null)} />
      )}
      {dialog === 'checklist' && (
        <SaveDialog
          title="Asociar checklist"
          onClose={() => setDialog(null)}
          label="Asociar checklist"
          disabled={!selected}
          onSave={associate}
        >
          <label>Checklist</label>
          <Select
            label="Checklist para asociar"
            value={selected}
            options={available.map((c) => ({
              value: c.id,
              label:
                c.name +
                ' · ' +
                (workspace.projects.find((p) => p.id === c.projectId)?.name ?? 'Sin proyecto'),
            }))}
            onValueChange={setSelected}
          />
          <p className="dialog-description">
            La checklist pasa a este proyecto y conserva sus tareas y párrafos.
          </p>
        </SaveDialog>
      )}
      {dialog === 'delivery' && (
        <SaveDialog
          title="Marcar proyecto como entregado"
          onClose={() => setDialog(null)}
          label="Confirmar entrega"
          onSave={confirmDelivery}
        >
          <label htmlFor="actual-delivery">Fecha real de entrega</label>
          <input
            id="actual-delivery"
            type="date"
            required
            min={project.startOn || undefined}
            max={localDate(new Date())}
            value={delivered}
            onChange={(e) => setDelivered(e.target.value)}
          />
        </SaveDialog>
      )}
    </article>
  );
}

function ClientRow({ name, detail, open }: { name: string; detail: string; open?: () => void }) {
  const body = (
    <>
      <UserRound size={17} />
      <span className="overview-row-copy">
        <strong>{name}</strong>
        <small>{open ? detail : 'Cliente asociado'}</small>
      </span>
    </>
  );
  return open ? (
    <button className="overview-row" onClick={open}>
      {body}
      <ChevronRight size={16} />
    </button>
  ) : (
    <div className="overview-row">{body}</div>
  );
}

function OverviewSection({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count: number;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overview-section" aria-label={title}>
      <div className="overview-section-header">
        <h2>
          {title} {count > 0 && <span>{count}</span>}
        </h2>
        <div className="overview-section-actions">{action}</div>
      </div>
      {children}
    </section>
  );
}
