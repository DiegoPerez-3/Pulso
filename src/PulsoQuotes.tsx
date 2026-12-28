import { useState, useEffect } from 'react';
import { ChevronDown, Quote as QuoteIcon, X, CornerLeftUp } from 'lucide-react';
import type { Quote } from './pulsoAgentApi';

export function useQuoteSelection() {
  const [quote, setQuote] = useState<Quote>();
  useEffect(() => {
    function update() {
      const selection = window.getSelection();
      const node = selection?.anchorNode;
      const parent = node instanceof Element ? node : node?.parentElement;
      const body = parent?.closest('.pa-user-body > p, .pa-entry[data-role=assistant] > .pa-rich-reply');
      const article = body?.closest<HTMLElement>('[data-feedback-entry]');
      const text = selection?.toString().trim();
      if (
        !parent?.closest('[data-task-ui]') &&
        article &&
        text &&
        selection?.focusNode &&
        body?.contains(selection.focusNode)
      ) {
        setQuote({ id: Number(article.dataset.feedbackEntry), role: article.dataset.role!, text });
      } else if (!document.activeElement?.closest('.pa-add-quote')) setQuote(undefined);
    }
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  }, []);
  return quote;
}
export function PulsoQuotes({
  items,
  remove,
  open,
  disabled,
}: {
  items: Quote[];
  remove?: (i: number) => void;
  open?: (id: number) => void;
  disabled?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  return (
    <div
      className="pa-quotes"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && expanded && items.length > 1) {
          e.preventDefault();
          setExpanded(false);
          e.currentTarget.querySelector('button')?.focus();
        }
      }}
    >
      {items.length > 1 && (
        <button
          type="button"
          className="pa-quote-count"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <QuoteIcon size={15} />
          {items.length} fragmentos citados
          <ChevronDown size={14} />
        </button>
      )}
      {(items.length === 1 || expanded) && (
        <div className="pa-quote-list">
          {items.map((q, i) => {
            const content = (
              <span>
                <small>{q.role === 'user' ? 'Vos' : 'Pulso'}</small>
                <span>{q.text}</span>
              </span>
            );
            return (
              <div className="pa-quote" key={i}>
                {open ? (
                  <button type="button" title="Ver mensaje original" onClick={() => open(q.id)}>
                    {content}
                    <CornerLeftUp size={14} />
                  </button>
                ) : (
                  content
                )}
                {remove && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={'Quitar cita ' + (i + 1)}
                    disabled={disabled}
                    onClick={() => remove(i)}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
