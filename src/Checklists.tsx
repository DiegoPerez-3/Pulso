import { useRef } from 'react';
import {
  Copy,
  CheckSquare,
  Pilcrow,
  Heading,
  ChevronRight,
  FileCheck2,
  Plus,
  ArrowRight,
  Search,
  Pencil,
} from 'lucide-react';
import { checklistOptions, normalizeQuery, searchContent } from './checklistContent';
import { Select } from './Select';
import { progress, type Checklist, type Project } from './model';
import TaskProgress from './TaskProgress';
import { EmptyState, SearchEmpty, SearchStatus } from './EmptyState';
import type { IndexControls } from './useWorkNavigation';

export default function Checklists({
  index,
  checklists,
  projects,
  onOpen,
  onEdit,
  onDuplicate,
  onCreate,
  onQuick,
}: {
  index: IndexControls;
  onCreate: () => void;
  onQuick: () => void;
  checklists: Checklist[];
  projects: Project[];
  onOpen: (id: string, blockId?: string, sectionId?: string) => void;
  onDuplicate: (id: string) => void;
  onEdit: (id: string) => void;
}) {
  const searchField = useRef<HTMLInputElement>(null);
  if (!checklists.length)
    return (
      <div className="projects-view work-index checklist-index">
        <div className="ev-main">
          <EmptyState
            variant="page"
            illustration="list"
            title="Tu primera checklist"
            description="Combiná tareas y notas en una lista. Podés usarla por separado o sumarla a un proyecto."
          >
            <button className="button primary" onClick={onCreate}>
              <Plus size={16} />
              Nueva checklist
            </button>
            <button className="text-link ev-link" onClick={onQuick}>
              Anotar una tarea <ArrowRight size={15} />
            </button>
          </EmptyState>
        </div>
      </div>
    );
  const { query: search, owner: filter } = index.filters;
  const query = normalizeQuery(search);
  const available = checklists.filter(
    (c) => filter === 'all' || (filter === 'none' ? !c.projectId : c.projectId === filter.slice(8))
  );
  const shown = available.filter((c) => normalizeQuery(c.name).includes(query));
  const hits = searchContent(available, projects, query);
  const labels = new Map(checklistOptions(checklists, projects).map((option) => [option.value, option]));
  return (
    <div className="projects-view work-index checklist-index">
      <SearchStatus query={search.trim()} count={shown.length + hits.length} filtered={filter !== 'all'} />
      <div className="project-toolbar">
        <label className="search-field">
          <Search size={17} />
          <input
            ref={searchField}
            aria-label="Buscar checklist"
            placeholder="Buscar listas, tareas o notas…"
            value={search}
            onChange={(e) => index.change({ query: e.target.value })}
          />
        </label>
        <Select
          label="Filtrar por proyecto"
          variant="filter"
          value={filter}
          onValueChange={(owner) => index.change({ owner })}
          options={[
            { value: 'all', label: 'Todos los proyectos' },
            { value: 'none', label: 'Sin proyecto' },
            ...projects.map((p) => ({
              value: 'project:' + p.id,
              label: p.name,
            })),
          ]}
        />
      </div>
      {!!shown.length && (
        <div className="project-table checklist-table">
          <div className="project-table-head">
            <span>CHECKLIST</span>
            <span>PROYECTO</span>
            <span>TAREAS HECHAS</span>
          </div>
          {shown.map((c) => {
            const { done, total } = progress(c);
            const { owner, label } = labels.get(c.id)!;
            return (
              <div key={c.id} className="checklist-library-row">
                <button
                  className="project-line"
                  data-color={c.color}
                  data-work-key={'checklist:' + c.id}
                  onClick={() => onOpen(c.id)}
                >
                  <span className="project-line-title">
                    <span className="index-document-icon">
                      <FileCheck2 size={18} aria-hidden="true" />
                    </span>
                    <span className="index-row-copy">
                      <strong>{c.name}</strong>
                      <small>
                        {c.sections.length
                          ? c.sections.length + (c.sections.length === 1 ? ' sección' : ' secciones')
                          : 'Sin secciones'}
                      </small>
                    </span>
                  </span>
                  <span className="checklist-project-meta">{owner}</span>
                  <TaskProgress done={done} total={total} />
                  <ChevronRight size={16} />
                </button>
                <button
                  className="tiny-button checklist-edit"
                  title="Editar checklist"
                  aria-label={'Editar checklist ' + label}
                  onClick={() => onEdit(c.id)}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="tiny-button checklist-copy"
                  title="Duplicar checklist"
                  aria-label={'Duplicar checklist ' + label}
                  onClick={() => onDuplicate(c.id)}
                >
                  <Copy size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {!!hits.length && (
        <section className="checklist-hits" aria-label="Contenido de las checklists">
          <h2>
            En las checklists <span>{hits.length}</span>
          </h2>
          {hits.map((hit) => {
            const key = JSON.stringify([hit.listId, hit.blockId, hit.sectionId]);
            const Icon = hit.sectionId ? Heading : hit.kind === 'Párrafo' ? Pilcrow : CheckSquare;
            return (
              <button
                key={key}
                data-work-key={'hit:' + key}
                className="checklist-hit"
                onClick={() => onOpen(hit.listId, hit.blockId, hit.sectionId)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>
                  <strong>{hit.title}</strong>
                  <small>{hit.source}</small>
                </span>
                <small>{hit.kind}</small>
                <ChevronRight size={15} />
              </button>
            );
          })}
        </section>
      )}
      {!shown.length && !hits.length && (
        <SearchEmpty
          query={search}
          filters={index.filters}
          description={
            query
              ? 'Probá con otra palabra del nombre, las tareas o las notas.'
              : 'Probá con otro proyecto o mostrá todas las checklists.'
          }
          onClear={() => {
            index.change(search.trim() ? { query: '' } : { owner: 'all' });
            searchField.current?.focus();
          }}
        />
      )}
    </div>
  );
}
