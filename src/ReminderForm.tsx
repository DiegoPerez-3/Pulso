import { useState } from 'react';
import { ReminderFields } from './ReminderFields';
import { validSchedule } from './reminderSchedule';
import { SaveDialog } from './SaveDialog';
import { localDate, type Reminder, type Block, type Checklist } from './model';

export function ReminderForm({
  reminder,
  occurrence,
  task,
  onGoToTask,
  initialDate,
  onSave,
  onDelete,
  onClose,
}: {
  reminder?: Reminder;
  occurrence?: string;
  task?: { list: Checklist; block: Block };
  onGoToTask?: () => void;
  initialDate?: string;
  onSave: (data: Omit<Reminder, 'id'>) => Promise<void>;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(
    reminder?.title ?? task?.block.text.trim().replace(/\s+/g, ' ').slice(0, 120) ?? ''
  );
  const [draft, setDraft] = useState<
    Pick<Reminder, 'date' | 'time' | 'duration' | 'repeat' | 'until' | 'skipped'>
  >({
    date: reminder?.date ?? initialDate ?? localDate(new Date()),
    time: reminder?.time,
    duration: reminder?.duration,
    repeat: reminder?.repeat,
    until: reminder?.until,
    skipped: reminder?.skipped,
  });
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState(reminder?.note ?? '');
  function submit() {
    if (title.trim() && validSchedule(draft))
      return onSave({ title: title.trim(), ...draft, note: note.trim() });
  }
  return (
    <SaveDialog
      title={reminder ? 'Editar aviso' : 'Nuevo aviso'}
      className="reminder-form"
      disabled={!title.trim() || !validSchedule(draft)}
      label={reminder?.repeat ? 'Guardar serie' : reminder ? 'Guardar cambios' : 'Crear aviso'}
      onSave={submit}
      onClose={onClose}
      actions={
        reminder &&
        onDelete && (
          <button
            className="button subtle dialog-danger"
            type="button"
            onClick={() => (reminder.repeat && !confirm ? setConfirm(true) : onDelete())}
          >
            {reminder.repeat ? (confirm ? 'Confirmar eliminación' : 'Eliminar serie') : 'Eliminar aviso'}
          </button>
        )
      }
    >
      {task && (
        <div className="task-reminder-origin">
          <strong>{task.list.name}</strong>
          <span>{task.block.text.trim() || 'Tarea sin título'}</span>
          {onGoToTask && (
            <button className="text-link" type="button" onClick={onGoToTask}>
              Ir a la tarea
            </button>
          )}
          <small>
            {task.block.done
              ? 'El aviso se reactivará al reabrir la tarea.'
              : 'Al completar la tarea, el aviso se pausa.'}
          </small>
        </div>
      )}
      <label htmlFor="reminder-title">Título</label>
      <input
        id="reminder-title"
        autoFocus={!task || !title}
        required
        maxLength={120}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <ReminderFields
        value={draft}
        autoFocus={!!task && !!title}
        change={setDraft}
        series={!!reminder?.repeat}
        occurrence={occurrence}
      />
      {reminder?.repeat && !draft.repeat && (
        <p className="reminder-warning">
          Se conservará solo la fecha elegida. Se quitarán las demás repeticiones.
        </p>
      )}
      {confirm && (
        <p className="reminder-warning" role="alert">
          Se eliminarán todas las fechas de la serie, incluidas las anteriores.
        </p>
      )}
      <label htmlFor="reminder-note">
        Nota <span className="optional-label">opcional</span>
      </label>
      <textarea
        id="reminder-note"
        rows={3}
        maxLength={2000}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
    </SaveDialog>
  );
}
