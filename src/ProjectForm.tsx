import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { SaveDialog } from './SaveDialog';
import { Select, statusOptions } from './Select';
import { normalizeGroup, projectColors, type Project, type ProjectGroup, type Status } from './model';

export type ProjectDetails = Pick<
  Project,
  'name' | 'status' | 'color' | 'groupId' | 'description' | 'startOn' | 'dueOn' | 'deliveredOn'
>;
export default function ProjectForm({
  project,
  template,
  groups,
  onSave,
  onDelete,
  onClose,
}: {
  project?: Project;
  template?: Project;
  groups: ProjectGroup[];
  onSave: (
    details: ProjectDetails,
    newGroupName?: string,
    copy?: { source: string; lists: boolean }
  ) => Promise<void>;
  onDelete?: () => Promise<void> | void;
  onClose: () => void;
}) {
  const source = project ?? template;
  const [copyLists, setCopyLists] = useState(true);
  const [name, setName] = useState(
    project?.name ?? (template ? template.name.slice(0, 92).trimEnd() + ' · Copia' : '')
  );
  const [description, setDescription] = useState(source?.description ?? '');
  const [status, setStatus] = useState<Status>(project?.status ?? (template ? 'Planificado' : 'En curso'));
  const [color, setColor] = useState(source?.color ?? 'ice');
  const [group, setGroup] = useState(source?.groupId ?? 'none');
  const [newGroup, setNewGroup] = useState('');
  const [startOn, setStartOn] = useState(project?.startOn ?? '');
  const [dueOn, setDueOn] = useState(project?.dueOn ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestedGroup = normalizeGroup(group === 'new' ? newGroup : '');
  function submit() {
    if (!name.trim()) return;
    if (group === 'new' && !requestedGroup) {
      setError('Ingresá el nombre del grupo.');
      return;
    }
    if (requestedGroup.toLocaleLowerCase() === 'sin grupo') {
      setError('«Sin grupo» está reservado para los proyectos sin categoría.');
      return;
    }
    if (startOn && dueOn && dueOn < startOn) {
      setError('La entrega no puede ser anterior al inicio.');
      return;
    }
    if (startOn && project?.deliveredOn && startOn > project.deliveredOn) {
      setError('El inicio no puede ser posterior a la entrega realizada.');
      return;
    }
    const existing =
      requestedGroup && groups.find((g) => g.name.toLocaleLowerCase() === requestedGroup.toLocaleLowerCase());
    setError('');
    return onSave(
      {
        name: name.trim(),
        description: description.trim() || undefined,
        status,
        color,
        groupId: existing ? existing.id : group === 'none' || requestedGroup ? undefined : group,
        startOn: startOn || undefined,
        dueOn: dueOn || undefined,
        deliveredOn: project?.deliveredOn,
      },
      requestedGroup && !existing ? requestedGroup : undefined,
      template ? { source: template.id, lists: copyLists } : undefined
    );
  }
  async function handleDelete() {
    if (!onDelete) return;
    setBusy(true);
    setError('');
    try {
      await onDelete();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
      setBusy(false);
    }
  }
  return (
    <SaveDialog
      title={project ? 'Editar proyecto' : template ? 'Duplicar proyecto' : 'Nuevo proyecto'}
      className="project-form"
      locked={busy}
      disabled={!name.trim() || (group === 'new' && !requestedGroup)}
      label={
        template ? (
          'Crear copia'
        ) : project ? (
          'Guardar cambios'
        ) : (
          <>
            <Plus size={16} />
            Crear proyecto
          </>
        )
      }
      onSave={submit}
      onClose={onClose}
      actions={
        project &&
        onDelete &&
        (confirmDelete ? (
          <button
            className="button subtle dialog-danger"
            type="button"
            disabled={busy}
            onClick={() => void handleDelete()}
          >
            {busy ? 'Eliminando…' : 'Confirmar eliminación'}
          </button>
        ) : (
          <button
            className="button subtle dialog-danger"
            type="button"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            Eliminar proyecto
          </button>
        ))
      }
    >
      <label htmlFor="project-name">Nombre del proyecto</label>
      <input
        id="project-name"
        autoFocus
        autoComplete="off"
        maxLength={100}
        required
        value={name}
        placeholder="Ej. Tesis de grado"
        onChange={(e) => setName(e.target.value)}
      />
      {template && (
        <div className="project-copy-info">
          <label>
            <input type="checkbox" checked={copyLists} onChange={(e) => setCopyLists(e.target.checked)} />
            Copiar checklists con tareas sin marcar
          </label>
          <p>
            Las fechas quedan en blanco para que elijas otras. Los clientes, dominios y movimientos
            financieros se conservan solo en el original.
          </p>
        </div>
      )}
      <label htmlFor="project-description">
        Descripción <span className="optional-label">opcional</span>
      </label>
      <textarea
        id="project-description"
        maxLength={2000}
        rows={2}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <div className="project-selects">
        <div>
          <label htmlFor="project-status">Estado</label>
          <Select
            id="project-status"
            label="Estado"
            value={status}
            options={statusOptions}
            onValueChange={setStatus}
          />
        </div>
        <div>
          <label htmlFor="project-group">Grupo</label>
          <Select
            id="project-group"
            label="Grupo"
            value={group}
            options={[
              { value: 'none', label: 'Sin grupo' },
              ...groups.map((g) => ({ value: g.id, label: g.name })),
              { value: 'new', label: 'Crear otro grupo…' },
            ]}
            onValueChange={setGroup}
          />
        </div>
      </div>
      {group === 'new' && (
        <>
          <label htmlFor="project-new-group">Nombre del grupo</label>
          <input
            id="project-new-group"
            maxLength={60}
            required
            value={newGroup}
            placeholder="Ej. Universidad"
            onChange={(e) => setNewGroup(e.target.value)}
          />
        </>
      )}
      <div className="form-columns">
        <label>
          Inicio <span className="optional-label">opcional</span>
          <input type="date" value={startOn} onChange={(e) => setStartOn(e.target.value)} />
        </label>
        <label>
          Entrega <span className="optional-label">opcional</span>
          <input
            type="date"
            min={startOn || undefined}
            value={dueOn}
            onChange={(e) => setDueOn(e.target.value)}
          />
        </label>
      </div>
      <fieldset className="color-options">
        <legend>Color del proyecto</legend>
        {projectColors.map((c) => (
          <label className="swatch" data-color={c.value} key={c.value} title={c.label}>
            <input
              type="radio"
              name="color"
              value={c.value}
              aria-label={c.label}
              checked={color === c.value}
              onChange={() => setColor(c.value)}
            />
            <span>{color === c.value && <Check size={15} />}</span>
          </label>
        ))}
      </fieldset>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </SaveDialog>
  );
}
