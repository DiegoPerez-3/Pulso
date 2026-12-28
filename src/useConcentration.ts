import { useEffect, useLayoutEffect, useRef, type FocusEvent } from 'react';

type Field = HTMLTextAreaElement | HTMLInputElement;

export function useConcentration(
  active: boolean,
  change: (next: boolean) => void,
  dragging: boolean,
  reduced: boolean
) {
  const editor = useRef<HTMLElement>(null);
  const lastField = useRef<Field | null>(null);
  const normalScroll = useRef(0);
  const transition = useRef<{
    field: Field | null;
    selection: [number, number, 'forward' | 'backward' | 'none'];
    left: number;
    top: number;
  } | null>(null);

  function remember(e: FocusEvent<HTMLElement>) {
    const field = e.target;
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) lastField.current = field;
  }

  function toggle() {
    const root = editor.current;
    if (!root || dragging) return;
    const main = root.closest('main')!;
    if (!active) normalScroll.current = main.scrollTop;
    const field = lastField.current && root.contains(lastField.current) ? lastField.current : null;
    const rect = (field ?? root).getBoundingClientRect();
    transition.current = {
      field,
      left: rect.left,
      top: rect.top,
      selection: [field?.selectionStart ?? 0, field?.selectionEnd ?? 0, field?.selectionDirection ?? 'none'],
    };
    change(!active);
  }

  useLayoutEffect(() => {
    const from = transition.current;
    if (!from) return;
    transition.current = null;
    const root = editor.current!;
    const main = root.closest('main')!;
    if (!active) main.scrollTop = normalScroll.current;
    const { field, selection } = from;
    if (field) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(...selection);
      const area = main.getBoundingClientRect();
      const bounds = field.getBoundingClientRect();
      const above = area.top + (active ? 65 : 12);
      if (bounds.top < above || bounds.bottom > area.bottom - 12) {
        main.scrollTop += bounds.top - Math.max(above, Math.min(from.top, area.bottom - bounds.height - 18));
      }
    } else {
      root.querySelector<HTMLButtonElement>('.wk-focus-toggle')?.focus({ preventScroll: true });
    }
    if (reduced) return;
    const dest = (field ?? root).getBoundingClientRect();
    const x = Math.max(-180, Math.min(180, from.left - dest.left));
    const y = Math.max(-90, Math.min(90, from.top - dest.top));
    const animation = root.querySelector('.wk-document-sheet')!.animate(
      [
        { opacity: 0.55, transform: `translate(${x}px,${y}px)` },
        { opacity: 1, transform: 'translate(0,0)' },
      ],
      { duration: 260, easing: 'cubic-bezier(.22,.8,.22,1)' }
    );
    return () => animation.cancel();
  }, [active, reduced]);

  useEffect(() => {
    if (!active) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat || dragging)
        return;
      if (document.querySelector('dialog[open], [role=listbox], .wk-menu, #root[inert]')) return;
      event.preventDefault();
      toggle();
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [active, dragging, change]);

  return { editor, remember, toggle };
}
