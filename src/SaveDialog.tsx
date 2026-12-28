import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Dialog, DialogDismiss } from './Dialog';
import { PulseGesture } from './pulse/PulseGesture';

export function SaveProblem({ detail }: { detail?: string }) {
  const problem = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    problem.current?.focus();
  }, []);
  return (
    <p className="form-error save-problem" role="alert" ref={problem} tabIndex={-1}>
      <PulseGesture kind="error" />
      <span>
        <strong>{detail ? 'No pude confirmar el guardado.' : 'No pude guardar los cambios.'}</strong>
        {detail && <>{detail} </>}Tus datos siguen en el formulario. Podés volver a intentarlo.
      </span>
    </p>
  );
}

// Explicit workspace saves leave the editor's per-keystroke autosave alone.
export function SaveDialog({
  title,
  onClose,
  onSave,
  label,
  disabled,
  locked,
  actions,
  children,
  className = '',
}: {
  title: string;
  onClose: () => void;
  onSave: () => Promise<void> | void;
  label: ReactNode;
  disabled?: boolean;
  locked?: boolean;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current || disabled || locked) return;
    pending.current = true;
    setFailed(false);
    setSaving(true);
    const timer = setTimeout(() => setSlow(true), 180);
    try {
      await onSave();
    } catch {
      setFailed(true);
    } finally {
      clearTimeout(timer);
      pending.current = false;
      setSaving(false);
      setSlow(false);
    }
  }

  return (
    <Dialog title={title} onClose={onClose} locked={saving || locked}>
      <fieldset className="save-fields" disabled={saving || locked}>
        <form className={`create-form ${className}`} aria-busy={saving} onSubmit={submit}>
          {children}
          {failed && <SaveProblem />}
          <footer className="dialog-actions">
            {actions}
            <DialogDismiss />
            <button className="button primary" type="submit" disabled={disabled}>
              {slow ? 'Guardando…' : failed ? 'Reintentar' : label}
            </button>
          </footer>
        </form>
      </fieldset>
    </Dialog>
  );
}
