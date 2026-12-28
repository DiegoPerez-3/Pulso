import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, Search, Star } from 'lucide-react';
import { FavoriteButton, type Favorites } from './PulsoMessageActions';
import { Dialog } from './Dialog';
import { agentApi, type Entry, type GooglePermission } from './pulsoAgentApi';
import { PulsoGooglePermission } from './PulsoGooglePermission';
import { PulsoTurnEntries } from './PulsoTurnEntries';
import type { Destination } from './usePulsoWorkspaceBridge';
import { destinationLabel } from './pulsoReplySources';
import './pulso-history.css';

type Source = { label: string; target: Destination };
type Hit = { id: number; role: string; at?: string; text: string; records: Source[] };

function HistoryShortcut({ records, open }: { records: Source[]; open: (dest: Destination) => void }) {
  // Search snippets can elide the text around each reference. Open the full reply for those.
  if (records.length !== 1 || records[0].target.blockId) return null;
  const { target, label } = records[0];
  const action = destinationLabel(target);
  return (
    <button className="text-link" onClick={() => open(target)}>
      {action}
      {label !== action && ' · ' + label} <ArrowUpRight size={13} />
    </button>
  );
}

export function PulsoHistory({
  favorites,
  owner,
  focus,
  onFocus,
  onClose,
  onOpen,
  renderRow,
  children,
  permission,
}: {
  owner: string;
  favorites: Favorites;
  focus: number | null;
  onFocus: (id: number | null) => void;
  onClose: () => void;
  onOpen: (dest: Destination) => void;
  renderRow: (row: Entry, step?: boolean, turn?: Entry[]) => ReactNode;
  children: ReactNode;
  permission?: GooglePermission | null;
}) {
  const [query, setQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const favoriteKey = onlyFavorites ? [...favorites.ids].join(',') : '';
  const loadedFavorites = useRef('');
  const position = useRef(0);
  const [hits, setHits] = useState<Hit[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exchange, setExchange] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const viewport = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const previousHit = useRef<number | null>(null);
  const words = query.trim();
  useLayoutEffect(() => {
    if (focus !== null) {
      previousHit.current = focus;
      return;
    }
    if (permission) return;
    const origin = results.current?.querySelector<HTMLButtonElement>(
      '[data-history-hit="' + previousHit.current + '"]'
    );
    if (results.current) results.current.scrollTop = position.current;
    if (origin) origin.focus({ preventScroll: true });
    else search.current?.focus({ preventScroll: true });
    previousHit.current = null;
  }, [focus, permission?.token]);
  useEffect(() => {
    let active = true;
    setError('');
    if (!words && !onlyFavorites) {
      setBusy(false);
      return;
    }
    setBusy(true);
    const timeout = window.setTimeout(() => {
      const find = (offset: number) =>
        agentApi<Hit[]>(onlyFavorites ? 'favoritesSearch' : 'historySearch', { owner, query: words, offset });
      // Removing a star can move all the following results to the previous page.
      const reload = onlyFavorites && loadedFavorites.current !== favoriteKey;
      const request = reload
        ? Promise.all(Array.from({ length: page + 1 }, (_, i) => find(i * 20))).then((rows) => rows.flat())
        : find(page * 20);
      void request
        .then((next) => {
          if (!active) return;
          loadedFavorites.current = favoriteKey;
          // New messages can change pagination between two local queries.
          setHits((old) =>
            page && !reload ? [...new Map([...old, ...next].map((hit) => [hit.id, hit])).values()] : next
          );
          setMore(next.length === (reload ? page + 1 : 1) * 20);
        })
        .catch((e) => {
          if (active) setError(String(e));
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    }, 160);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [words, page, owner, onlyFavorites, favoriteKey]);
  useEffect(() => {
    let active = true;
    setExchange([]);
    setError('');
    if (focus === null) return;
    void agentApi<Entry[]>('historyExchange', { owner, id: focus })
      .then((next) => {
        if (active) setExchange(next);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [focus, owner]);
  useLayoutEffect(() => {
    if (focus === null || !exchange.length) return;
    const item = viewport.current?.querySelector<HTMLElement>(`[data-feedback-entry="${focus}"]`);
    const group = item?.closest('details.pa-turn-activity');
    if (group instanceof HTMLDetailsElement) group.open = true;
    item?.focus({ preventScroll: true });
    item?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [exchange, focus]);
  return (
    <Dialog
      variant="history"
      title="Conversación con Pulso"
      onClose={onClose}
      onBack={focus === null ? undefined : () => onFocus(null)}
    >
      {permission && <PulsoGooglePermission key={permission.token} permission={permission} />}
      {focus === null ? (
        <>
          <div className="pa-history-tabs" role="group" aria-label="Filtrar historial">
            {[false, true].map((fav) => (
              <button
                key={String(fav)}
                type="button"
                aria-pressed={onlyFavorites === fav}
                onClick={() => {
                  if (fav === onlyFavorites) return;
                  setOnlyFavorites(fav);
                  setHits([]);
                  setPage(0);
                  setMore(false);
                  position.current = 0;
                }}
              >
                {fav && <Star size={14} fill={onlyFavorites ? 'currentColor' : 'none'} />}
                {fav ? 'Favoritos' : 'Todos'}
              </button>
            ))}
          </div>
          <label className="pa-history-input">
            <Search size={16} aria-hidden="true" />
            <input
              ref={search}
              type="search"
              placeholder={onlyFavorites ? 'Buscar en favoritos…' : 'Buscar en el historial…'}
              aria-label={onlyFavorites ? 'Buscar en favoritos' : 'Buscar en el historial'}
              maxLength={256}
              value={query}
              onChange={(e) => {
                const next = e.target.value;
                setQuery(next);
                if (next.trim() !== words) {
                  setHits([]);
                  setPage(0);
                  setMore(false);
                }
              }}
            />
          </label>
        </>
      ) : (
        <button className="text-link" onClick={() => onFocus(null)}>
          <ArrowLeft size={15} />
          {onlyFavorites ? 'Volver a favoritos' : words ? 'Volver a los resultados' : 'Volver al historial'}
        </button>
      )}
      {error && (
        <p className="pa-error" role="alert">
          {error}
        </p>
      )}
      {focus !== null ? (
        <div className="pa-transcript pa-exchange" ref={viewport}>
          {!error && !exchange.length && <p role="status">Buscando el intercambio…</p>}
          <PulsoTurnEntries owner={owner} entries={exchange} openSource={onOpen} renderRow={renderRow} />
        </div>
      ) : !words && !onlyFavorites ? (
        children
      ) : (
        <div
          ref={results}
          className="pa-history-results"
          aria-label="Resultados del historial"
          aria-busy={busy}
        >
          {hits.map((hit) => (
            <article key={hit.id}>
              {['user', 'assistant'].includes(hit.role) && (
                <FavoriteButton id={hit.id} favorites={favorites} />
              )}
              <small>
                {hit.role === 'user' ? 'Vos' : hit.role === 'assistant' ? 'Pulso' : 'Acción guardada'} ·{' '}
                {hit.at
                  ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short' }).format(
                      new Date(hit.at)
                    )
                  : 'Fecha no registrada'}
              </small>
              <p>{hit.text}</p>
              <div className="pa-history-links">
                <button
                  className="text-link"
                  data-history-hit={hit.id}
                  onClick={() => {
                    position.current = results.current?.scrollTop ?? 0;
                    onFocus(hit.id);
                  }}
                >
                  Ver conversación <ArrowUpRight size={13} />
                </button>
                <HistoryShortcut records={hit.records} open={onOpen} />
              </div>
            </article>
          ))}
          {!hits.length && !error && (
            <p role="status">
              {busy
                ? 'Buscando…'
                : onlyFavorites && !words
                  ? 'Todavía no hay favoritos. Marcá un mensaje con la estrella.'
                  : 'No se encontraron mensajes con esas palabras.'}
            </p>
          )}
          {more && (
            <button className="text-link" disabled={busy} onClick={() => setPage((p) => p + 1)}>
              Más resultados
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}
