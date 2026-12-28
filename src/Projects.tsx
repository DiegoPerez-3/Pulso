import { useLayoutEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  ChevronRight,
  Eye,
  FolderOpen,
  FolderPlus,
  Folders,
  History,
  ListChecks,
  Pin,
  Plus,
  Search,
  Square,
} from 'lucide-react';
import { ProjectPreview, projectSummary, useProjectPreview } from './ProjectPreview';
import { PageMotion } from './PageMotion';
import { ProjectGlyph, StatusLabel } from './Dashboard';
import { SaveDialog } from './SaveDialog';
import { ProjectGroupSection } from './ProjectGroupSection';
import {
  groupKey,
  normalizeGroup,
  projectProgress,
  projectGroups,
  dateLabel,
  fromISO,
  type Checklist,
  type ProjectGroup,
  type Project,
} from './model';
import { Select, statusOptions } from './Select';
import TaskProgress from './TaskProgress';
import { EmptyState, SearchEmpty, SearchStatus, StateIcon } from './EmptyState';
import type { IndexControls } from './useWorkNavigation';
import './project-index.css';

function ProjectResume({
  project,
  checklists,
  lastChecklist,
  onResumeChecklist,
  onOpen,
}: {
  project: Project;
  checklists: Checklist[];
  lastChecklist: string;
  onResumeChecklist: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const { lists, pending, done, total } = projectSummary(project, checklists, lastChecklist);
  return (
    <section className="project-resume" data-color={project.color} aria-label="Retomar">
      <div className="resume-context">
        <span>
          <History size={16} aria-hidden="true" />
          Retomar
        </span>
        <StatusLabel project={project} />
      </div>
      <div className="resume-project">
        <h2>{project.name}</h2>
        <button
          className="button primary"
          data-work-key="resume"
          onClick={() => (pending ? onResumeChecklist(pending.list.id) : onOpen(project.id))}
        >
          {pending ? 'Abrir checklist' : 'Abrir proyecto'} <ArrowUpRight size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="resume-dossier">
        {pending ? (
          <>
            <div className="dossier-heading">
              <ListChecks size={18} aria-hidden="true" />
              <strong>{pending.list.name}</strong>
            </div>
            <div className="dossier-next">
              <small>Próxima tarea</small>
              <p>
                <Square size={14} aria-hidden="true" />
                <span>{pending.task.text.trim() || 'Tarea sin título'}</span>
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="dossier-heading">
              <FolderOpen size={18} aria-hidden="true" />
              <strong>Avance del proyecto</strong>
            </div>
            <div className="dossier-next">
              <p>
                {total
                  ? `${done} de ${total} tareas hechas`
                  : lists.length
                    ? 'Sin tareas pendientes'
                    : 'Sin checklists asociadas'}
              </p>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export default function Projects({
  index,
  projects,
  groups,
  checklists,
  lastProject,
  lastChecklist,
  onResumeChecklist,
  onCreateProject,
  onOpen,
  onCreateGroup,
  ungroupedCollapsed,
  onToggleGroup,
  onRenameGroup,
  onDeleteGroup,
}: {
  index: IndexControls;
  projects: Project[];
  groups: ProjectGroup[];
  checklists: Checklist[];
  lastProject: string;
  lastChecklist: string;
  onResumeChecklist: (id: string) => void;
  onCreateProject: () => void;
  onOpen: (id: string) => void;
  onCreateGroup?: (name: string) => Promise<void>;
  ungroupedCollapsed: boolean;
  onToggleGroup: (id: string) => void;
  onRenameGroup: (id: string, name: string) => Promise<void>;
  onDeleteGroup: (id: string) => void;
}) {
  const searchField = useRef<HTMLInputElement>(null);
  const { query: q, status, group, collection } = index.filters;
  const archived = collection === 'archive';
  const archiveCount = projects.filter((p) => p.archived).length;
  const preview = useProjectPreview();
  const viewed = projects.find((p) => p.id === preview.current?.id);
  const panel = viewed && (
    <ProjectPreview
      key={viewed.id}
      project={viewed}
      checklists={checklists}
      lastChecklist={lastChecklist}
      onOpen={onOpen}
      preview={preview}
    />
  );
  useLayoutEffect(() => {
    preview.close();
  }, [q, status, group, groups, ungroupedCollapsed, archived]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const cleanGroup = normalizeGroup(groupName);
  const groupError = !cleanGroup
    ? ''
    : groupKey(cleanGroup) === groupKey('Sin grupo')
      ? '«Sin grupo» está reservado para los proyectos sin categoría.'
      : groups.some((g) => groupKey(g.name) === groupKey(cleanGroup))
        ? 'Ya existe un grupo con ese nombre.'
        : '';
  async function submitGroup() {
    if (!cleanGroup || groupError || !onCreateGroup) return;
    await onCreateGroup(cleanGroup);
    setGroupName('');
    setCreatingGroup(false);
  }
  const normalize = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase();
  const searching = Boolean(q.trim()) || status !== 'all' || archived;
  const filtering = searching || group !== 'all';
  const recent = projects.find((project) => !project.archived && project.id === lastProject);
  const filtered = projectGroups(
    projects.filter(
      (p) =>
        !!p.archived === archived &&
        normalize(p.name).includes(normalize(q.trim())) &&
        (status === 'all' || p.status === status) &&
        (group === 'all' || (group === 'none' ? !p.groupId : p.groupId === group.slice(6)))
    ),
    groups,
    ungroupedCollapsed
  ).filter(
    (g) =>
      g.projects.length > 0 ||
      (!searching &&
        (!archiveCount || archiveCount < projects.length) &&
        g.id &&
        (group === 'all' || group === 'group:' + g.id))
  );
  const first = !projects.length && !groups.length;
  const archiveOnly = !archived && !!projects.length && archiveCount === projects.length;
  return (
    <div className="projects-view work-index" ref={preview.root}>
      <SearchStatus
        query={q.trim()}
        filtered={filtering}
        count={filtered.reduce((total, g) => total + g.projects.length, 0)}
      />
      {first ? (
        <>
          <div className="page-heading">
            <h1>Proyectos</h1>
            {onCreateGroup && (
              <button
                type="button"
                className="ev-bare"
                onClick={() => {
                  setGroupName('');
                  setCreatingGroup(true);
                }}
              >
                <FolderPlus size={16} />
                Nuevo grupo
              </button>
            )}
          </div>
          <div className="ev-main">
            <EmptyState
              variant="page"
              illustration="project"
              title="Tu primer proyecto"
              description="Reuní checklists, notas y fechas de entrega en un solo lugar. Para empezar, alcanza con un nombre."
            >
              <button className="button primary" onClick={onCreateProject}>
                <Plus size={16} />
                Nuevo proyecto
              </button>
            </EmptyState>
          </div>
        </>
      ) : (
        <>
          <div className="project-toolbar">
            <label className="search-field">
              <Search size={17} />
              <input
                ref={searchField}
                aria-label="Buscar proyecto"
                placeholder="Buscar proyecto…"
                value={q}
                onChange={(e) => index.change({ query: e.target.value })}
              />
            </label>
            <Select
              label="Filtrar por grupo"
              variant="filter"
              value={group}
              options={[
                { value: 'all', label: 'Todos los grupos' },
                { value: 'none', label: 'Sin grupo' },
                ...groups.map((g) => ({ value: 'group:' + g.id, label: g.name })),
              ]}
              onValueChange={(group) => index.change({ group })}
            />
            <Select
              label="Filtrar por estado"
              variant="filter"
              value={status}
              options={[{ value: 'all', label: 'Todos los estados' }, ...statusOptions]}
              onValueChange={(status) => index.change({ status })}
            />
            {(archiveCount > 0 || archived) && (
              <button
                type="button"
                className="button subtle archive-filter"
                aria-pressed={archived}
                onClick={() =>
                  index.change({
                    collection: archived ? 'current' : 'archive',
                    group: 'all',
                    status: 'all',
                    query: '',
                  })
                }
              >
                <Archive size={15} /> Archivados · {archiveCount}
              </button>
            )}
            {onCreateGroup && !archived && (
              <button
                type="button"
                className="button subtle"
                onClick={() => {
                  setGroupName('');
                  setCreatingGroup(true);
                }}
              >
                <Plus size={15} /> Nuevo grupo
              </button>
            )}
          </div>
          {!filtering && recent && (
            <ProjectResume
              project={recent}
              checklists={checklists}
              lastChecklist={lastChecklist}
              onResumeChecklist={onResumeChecklist}
              onOpen={onOpen}
            />
          )}
          {!!filtered.length && (
            <PageMotion className="project-results" stage="calendar" changeKey={collection}>
              <div className="project-table">
                <div className="project-table-head">
                  <span>PROYECTO</span>
                  <span>ESTADO</span>
                  <span>TAREAS HECHAS</span>
                </div>
                {filtered.map((g) => (
                  <ProjectGroupSection
                    key={g.id}
                    group={g}
                    count={g.projects.length}
                    groups={groups}
                    searching={filtering}
                    onToggle={onToggleGroup}
                    onRename={onRenameGroup}
                    onDeleteGroup={onDeleteGroup}
                  >
                    {g.projects.map((p) => {
                      const t = projectProgress(p.id, checklists);
                      const selected = viewed?.id === p.id;
                      const pinned = selected && !!preview.current?.pinned;
                      return (
                        <div
                          className="project-result"
                          key={p.id}
                          data-preview-row={p.id}
                          data-previewing={selected || undefined}
                          data-color={p.color}
                          onPointerEnter={(e) => {
                            if (e.pointerType === 'mouse') preview.plan(p.id);
                          }}
                          onPointerLeave={preview.leave}
                          onFocus={(e) => {
                            if (e.target.matches(':focus-visible')) preview.plan(p.id);
                          }}
                          onBlur={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget)) preview.leave();
                          }}
                        >
                          <button
                            className="project-line"
                            data-work-key={'project:' + p.id}
                            data-color={p.color}
                            onClick={() => onOpen(p.id)}
                          >
                            <span className="project-line-title">
                              <ProjectGlyph color={p.color} small />
                              <span className="index-row-copy">
                                <strong>{p.name}</strong>
                                {(p.dueOn || p.deliveredOn) && (
                                  <small>
                                    {p.deliveredOn ? 'Entregado' : 'Entrega'} ·{' '}
                                    {dateLabel(fromISO(p.deliveredOn ?? p.dueOn!), {
                                      day: 'numeric',
                                      month: 'short',
                                    })}
                                  </small>
                                )}
                              </span>
                            </span>
                            <StatusLabel project={p} />
                            <TaskProgress {...t} />
                            <ChevronRight size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-button project-eye"
                            aria-label={'Vista previa de ' + p.name}
                            title={pinned ? 'Cerrar vista previa' : 'Fijar vista previa'}
                            aria-expanded={selected}
                            aria-pressed={pinned}
                            aria-controls={selected ? preview.panelId : undefined}
                            onClick={(event) => preview.pin(p.id, event.detail === 0)}
                          >
                            {pinned ? <Pin size={16} /> : <Eye size={16} />}
                          </button>
                          {preview.inline && selected && panel}
                        </div>
                      );
                    })}
                  </ProjectGroupSection>
                ))}
              </div>
              {!preview.inline && (
                <div className="project-preview-slot">
                  {panel ?? (
                    <div className="preview-placeholder">
                      <Eye size={23} aria-hidden="true" />
                      <span>Apuntá a un proyecto para ver su avance.</span>
                    </div>
                  )}
                </div>
              )}
            </PageMotion>
          )}
          {!filtered.length &&
            ((archived && !archiveCount) || archiveOnly ? (
              <EmptyState
                icon={<StateIcon icon={Folders} />}
                title={archiveOnly ? 'Todos tus proyectos están archivados' : 'Sin proyectos archivados'}
              >
                <button
                  className="text-link"
                  onClick={() => index.change({ collection: archiveOnly ? 'archive' : 'current' })}
                >
                  {archiveOnly ? 'Ver archivados' : 'Ver proyectos'}
                </button>
              </EmptyState>
            ) : (
              <SearchEmpty
                query={q}
                filters={index.filters}
                description={
                  q.trim()
                    ? 'Probá con otra palabra del nombre del proyecto.'
                    : 'Probá con otro grupo o estado.'
                }
                onClear={() => {
                  index.change(q.trim() ? { query: '' } : { group: 'all', status: 'all' });
                  searchField.current?.focus();
                }}
              />
            ))}
        </>
      )}
      {creatingGroup && (
        <SaveDialog
          title="Nuevo grupo"
          onClose={() => setCreatingGroup(false)}
          onSave={submitGroup}
          disabled={!cleanGroup || Boolean(groupError)}
          label="Crear grupo"
        >
          <label htmlFor="new-project-group-name">Nombre del grupo</label>
          <input
            id="new-project-group-name"
            autoFocus
            required
            maxLength={60}
            placeholder="Ej. Universidad"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
          />
          {groupError && (
            <p className="form-error" role="alert">
              {groupError}
            </p>
          )}
        </SaveDialog>
      )}
    </div>
  );
}
