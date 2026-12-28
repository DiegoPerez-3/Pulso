import { useId, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, Pencil } from 'lucide-react';
import { SaveDialog } from './SaveDialog';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { groupKey, normalizeGroup, type ProjectGroup } from './model';

interface Props {
  group: ProjectGroup;
  groups: ProjectGroup[];
  count: number;
  searching: boolean;
  onToggle: (id: string) => void;
  onRename: (id: string, name: string) => Promise<void>;
  onDeleteGroup: (id: string) => void;
  children: ReactNode;
}

export function ProjectGroupSection({
  group,
  groups,
  count,
  searching,
  onToggle,
  onRename,
  onDeleteGroup,
  children,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const listId = useId();
  const inputId = useId();
  const errorId = useId();
  const reduced = useReducedMotionPreference();
  const key = groupKey(name);
  const duplicate =
    key === groupKey('Sin grupo') || groups.some((g) => g.id !== group.id && groupKey(g.name) === key);
  const collapsed = group.collapsed && !searching;

  return (
    <section className="project-group" aria-label={group.name}>
      <div className="project-group-heading">
        <h2 className="project-group-title">
          {searching ? (
            <>
              {group.name} <span>{count}</span>
            </>
          ) : (
            <button
              type="button"
              className="group-toggle"
              aria-expanded={!collapsed}
              aria-controls={listId}
              aria-label={(collapsed ? 'Desplegar grupo ' : 'Plegar grupo ') + group.name}
              onClick={() => onToggle(group.id)}
            >
              <ChevronRight size={14} aria-hidden="true" />
              {group.name} <small>{count}</small>
            </button>
          )}
        </h2>
        {group.id && (
          <button
            type="button"
            className="tiny-button"
            aria-label={'Renombrar grupo ' + group.name}
            title={'Editar grupo ' + group.name}
            onClick={() => {
              setName(group.name);
              setConfirmDelete(false);
              setEditing(true);
            }}
          >
            <Pencil size={13} />
          </button>
        )}
      </div>
      <motion.div
        id={listId}
        className="group-project-list"
        data-collapsed={collapsed}
        inert={collapsed}
        aria-hidden={collapsed}
        initial={false}
        animate={{ height: collapsed ? 0 : 'auto' }}
        transition={{ duration: reduced ? 0 : 0.16, ease: [0.22, 0.8, 0.22, 1] }}
      >
        {children}
        {count === 0 && <p className="group-empty">Sin proyectos en este grupo.</p>}
      </motion.div>
      {editing && (
        <SaveDialog
          title="Renombrar grupo"
          onClose={() => setEditing(false)}
          label="Guardar nombre"
          disabled={!key || duplicate}
          onSave={async () => {
            await onRename(group.id, normalizeGroup(name));
            setEditing(false);
          }}
          actions={
            confirmDelete ? (
              <button
                type="button"
                className="button subtle dialog-danger"
                onClick={() => onDeleteGroup(group.id)}
              >
                Confirmar eliminación
              </button>
            ) : (
              <button
                type="button"
                className="button subtle dialog-danger"
                onClick={() => setConfirmDelete(true)}
              >
                Eliminar grupo
              </button>
            )
          }
        >
          <label htmlFor={inputId}>Nombre del grupo</label>
          <input
            autoFocus
            required
            maxLength={60}
            id={inputId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={duplicate}
            aria-describedby={duplicate ? errorId : undefined}
          />
          {duplicate && (
            <p id={errorId} className="quiet-note" role="alert">
              Ya existe un grupo con ese nombre.
            </p>
          )}
        </SaveDialog>
      )}
    </section>
  );
}
