import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Pencil, Star, Quote } from 'lucide-react';
import { FragmentTask } from './PulsoTasks';
import type { Entry } from './pulsoAgentApi';

// innerText omits list markers. Add them to a temporary copy of the rendered reply
// so pasted text preserves lists without exposing Markdown link targets or UI labels.
function replyText(root: HTMLElement) {
  const body = root.querySelector<HTMLElement>('.pa-rich-reply');
  if (!body) return '';
  const copy = body.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[data-task-ui]').forEach((el) => el.remove());
  copy.querySelectorAll('ul,ol').forEach((el) => el.removeAttribute('hidden'));
  copy.querySelectorAll('li').forEach((li) => {
    const parent = li.parentElement;
    const marker =
      parent instanceof HTMLOListElement
        ? String(parent.start + Array.from(parent.children).indexOf(li)) + '. '
        : '• ';
    (li.querySelector(':scope > p') ?? li).prepend(marker);
  });
  copy.style.position = 'fixed';
  copy.style.left = '-10000px';
  copy.setAttribute('aria-hidden', 'true');
  document.body.append(copy);
  const text = copy.innerText;
  copy.remove();
  return text;
}

export type Favorites = { ids: Set<number>; toggle: (id: number) => void };
export function FavoriteButton({ id, favorites }: { id: number; favorites: Favorites }) {
  const active = favorites.ids.has(id);
  const label = active ? 'Quitar de favoritos' : 'Guardar en favoritos';
  return (
    <button
      type="button"
      className="icon-button pa-star"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={() => favorites.toggle(id)}
    >
      <Star size={15} fill={active ? 'currentColor' : 'none'} />
    </button>
  );
}

export function PulsoMessageActions({
  favorites,
  cite,
  entry,
  edit,
  disabled,
}: {
  entry: Entry;
  favorites: Favorites;
  cite?: () => void;
  edit: () => void;
  disabled: boolean;
}) {
  const [result, setResult] = useState('');
  const timeout = useRef(0);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  const mine = entry.role === 'user';
  const label = mine ? 'Copiar mensaje' : 'Copiar respuesta';
  async function copy(button: HTMLButtonElement) {
    const text = mine ? entry.text : replyText(button.closest('article')!);
    try {
      if (!text) throw Error();
      await navigator.clipboard.writeText(text);
      setResult('Copiado');
    } catch {
      setResult('No se pudo copiar');
    }
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => setResult(''), 1800);
  }
  return (
    <div className="pa-message-actions">
      <span aria-live="polite">{result}</span>
      {cite && (
        <button
          type="button"
          className="text-link pa-add-quote"
          onMouseDown={(e) => e.preventDefault()}
          onClick={cite}
        >
          <Quote size={14} /> Citar
        </button>
      )}
      <FragmentTask />
      <button
        type="button"
        className="icon-button"
        aria-label={label}
        title={label}
        onClick={(e) => void copy(e.currentTarget)}
      >
        {result === 'Copiado' ? <Check size={15} /> : <Copy size={15} />}
      </button>
      {mine && (
        <button
          type="button"
          className="icon-button"
          aria-label="Editar mensaje"
          title="Editar mensaje"
          disabled={disabled}
          onClick={edit}
        >
          <Pencil size={15} />
        </button>
      )}
      <FavoriteButton id={entry.id} favorites={favorites} />
    </div>
  );
}
