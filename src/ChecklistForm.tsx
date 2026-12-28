import { useState } from 'react';
import { Check, Copy, Plus } from 'lucide-react';
import { SaveDialog } from './SaveDialog';
import { Select } from './Select';
import { projectColors, type Checklist, type Project } from './model';

export type ChecklistDetails = Pick<Checklist, 'name' | 'color' | 'projectId'>;

export default function ChecklistForm({
  checklist,
  template,
  onDuplicate,
  projectId,
  projects,
  onClose,
  onSave,
  onDelete,
}: {
  checklist?: Checklist;
  template?: Checklist;
  onDuplicate?: () => void;
  projectId?: string;
  projects: Project[];
  onClose: () => void;
  onSave: (details: ChecklistDetails) => Promise<void>;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(
    checklist?.name ?? (template ? template.name.slice(0, 92).trimEnd() + ' · Copia' : '')
  );
  const [color, setColor] = useState(
    checklist?.color ?? template?.color ?? projects.find((p) => p.id === projectId)?.color ?? 'ice'
  );
  const initialProject = checklist?.projectId ?? template?.projectId ?? projectId;
  const initialOwner = initialProject ? 'project:' + initialProject : 'none';
  const [owner, setOwner] = useState(initialOwner);
  const dirty = checklist && (name !== checklist.name || color !== checklist.color || owner !== initialOwner);
  const [confirmDelete, setConfirmDelete] = useState(false);
  function submit() {
    if (name.trim())
      return onSave({
        name: name.trim(),
        color,
        projectId: owner === 'none' ? undefined : owner.slice(8),
      });
  }
  return (
    <SaveDialog
      title={template ? 'Duplicar checklist' : checklist ? 'Editar checklist' : 'Nueva checklist'}
      disabled={!name.trim()}
      label={
        template ? (
          'Crear copia'
        ) : checklist ? (
          'Guardar cambios'
        ) : (
          <>
            <Plus size={16} />
            Crear checklist
          </>
        )
      }
      onSave={submit}
      onClose={onClose}
      actions={
        checklist &&
        onDelete &&
        (confirmDelete ? (
          <button type="button" className="button subtle dialog-danger" onClick={onDelete}>
            Confirmar eliminación
          </button>
        ) : (
          <button
            type="button"
            className="button subtle dialog-danger"
            onClick={() => setConfirmDelete(true)}
          >
            Eliminar checklist
          </button>
        ))
      }
    >
      {template && (
        <p className="dialog-description">
          La copia conserva secciones, párrafos y orden. Las tareas quedan sin marcar y los avisos siguen en
          la lista original.
        </p>
      )}
      <label htmlFor="checklist-name">Nombre de la checklist</label>
      <input
        id="checklist-name"
        autoFocus
        required
        maxLength={100}
        value={name}
        placeholder="Ej. Revisión de la entrega"
        onChange={(e) => setName(e.target.value)}
      />
      <label htmlFor="checklist-project">Proyecto asociado</label>
      <Select
        id="checklist-project"
        label="Proyecto asociado"
        value={owner}
        onValueChange={setOwner}
        options={[
          { value: 'none', label: 'Sin proyecto' },
          ...projects.map((p) => ({
            value: 'project:' + p.id,
            label: p.name,
          })),
        ]}
      />
      {onDuplicate && (
        <button
          className="text-link duplicate-checklist"
          type="button"
          disabled={dirty}
          title={dirty ? 'Guardá los cambios antes de duplicar' : undefined}
          onClick={onDuplicate}
        >
          <Copy size={14} /> Duplicar checklist
        </button>
      )}
      <fieldset className="color-options">
        <legend>Color de la checklist</legend>
        {projectColors.map((c) => (
          <label className="swatch" data-color={c.value} key={c.value} title={c.label}>
            <input
              type="radio"
              name="checklist-color"
              value={c.value}
              aria-label={c.label}
              checked={color === c.value}
              onChange={() => setColor(c.value)}
            />
            <span>{color === c.value && <Check size={15} />}</span>
          </label>
        ))}
      </fieldset>
    </SaveDialog>
  );
}
