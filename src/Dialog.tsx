import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { playCue } from './feedbackSound';
import { useReducedMotionPreference } from './useReducedMotionPreference';

const Dismiss = createContext<((animate: boolean) => void) | null>(null);

export function DialogDismiss({
  disabled,
  children = 'Cancelar',
  className = 'button subtle',
}: {
  disabled?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const dismiss = useContext(Dismiss);
  if (!dismiss) throw new Error('Este botón necesita un diálogo.');
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      onClick={(event) => dismiss(event.detail > 0)}
    >
      {children}
    </button>
  );
}

export function Dialog({
  title,
  children,
  onClose,
  variant = 'default',
  onBack,
  locked = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  variant?: 'default' | 'settings' | 'history' | 'pending';
  onBack?: () => void;
  locked?: boolean;
}) {
  const titleId = useId();
  const el = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  const reduced = useReducedMotionPreference();
  const backdropPress = useRef(false);
  useLayoutEffect(() => {
    const d = el.current!;
    const origin = document.activeElement;
    d.showModal();
    playCue('open');
    return () => {
      d.close();
      // A navigation or a replacement dialog may have already moved focus.
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true });
        if (document.activeElement === document.body)
          document
            .querySelector<HTMLElement>(
              'dialog[open] .dialog-header button, #workspace h1[tabindex], #workspace'
            )
            ?.focus({ preventScroll: true });
      });
    };
  }, []);
  useLayoutEffect(() => {
    if (!closing) return;
    // Keep the native modal in the top layer until the backdrop has faded.
    let cancelled = false;
    const dialog = el.current!;
    const exit = dialog
      .getAnimations({ subtree: true })
      .filter((a) => a instanceof CSSTransition && (a.effect as KeyframeEffect).target === dialog);
    void Promise.allSettled(exit.map((a) => a.finished)).then(() => {
      if (!cancelled) onClose();
    });
    return () => {
      cancelled = true;
    };
  }, [closing, onClose]);
  function close(animate: boolean) {
    if (locked || closing) return;
    playCue('close');
    if (animate && !reduced) setClosing(true);
    else onClose();
  }
  return (
    <dialog
      ref={el}
      className="dialog"
      data-variant={variant}
      data-closing={closing || undefined}
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        // WebView2 can dispatch a non-cancelable dialog cancel after several Esc presses.
        if (
          variant !== 'settings' ||
          event.key !== 'Escape' ||
          event.defaultPrevented ||
          (!locked && !onBack)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && !locked && !closing) onBack?.();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (closing || locked) return;
        if (onBack) onBack();
        else close(false);
      }}
      onPointerDown={(event) => {
        backdropPress.current = event.target === el.current;
      }}
      onClick={(e) => {
        if (backdropPress.current && e.target === el.current) {
          const r = el.current.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
            close(true);
        }
      }}
    >
      <div className="dialog-inner" inert={closing}>
        <div className="dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon-button"
            disabled={locked}
            aria-label="Cerrar"
            onClick={(event) => close(event.detail > 0)}
          >
            <X size={18} />
          </button>
        </div>
        <Dismiss.Provider value={close}>{children}</Dismiss.Provider>
      </div>
    </dialog>
  );
}
