import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronRight, Folder, LockKeyhole, Mail, Plug } from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { StateIcon, EmptyState } from './EmptyState';
import type { useAuthorization } from './useAuthorization';
import { agentApi } from './pulsoAgentApi';
import './pulso-integrations.css';

export type Service = 'gmail' | 'calendar' | 'drive';
type Mode = 'read' | 'send';
type Connection = {
  id: Service;
  epoch: number;
  connected: boolean;
  enabled: boolean;
  email?: string;
  mode: Mode;
  selected: string[];
  selectedNames?: Record<string, string>;
};
type Catalog = { items: Connection[]; available: boolean };
type Choice = { id: string; name: string };
type Choices = { items: Choice[]; nextPageToken?: string };
const services = {
  gmail: { title: 'Gmail', icon: Mail },
  calendar: { title: 'Google Calendar', icon: CalendarDays },
  drive: { title: 'Google Drive', icon: Folder },
};

function ResourcePicker({
  owner,
  connection,
  onSaved,
  onExpired,
  onCancel,
}: {
  owner: string;
  connection: Connection;
  onExpired: () => void;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const { id: service } = connection;
  const [selected, setSelected] = useState(() => new Set(connection.selected));
  const [names, setNames] = useState<Record<string, string>>(connection.selectedNames ?? {});
  const searchField = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Choices>({ items: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Searching and loading another page can overlap when the query changes.
  const request = useRef(0);
  const find = useCallback(
    async (search: string, pageToken?: string) => {
      const ticket = ++request.current;
      setLoading(true);
      setError('');
      try {
        const next = await agentApi<Choices | { cause: 'authorizationRequired' }>('integrationChoices', {
          owner,
          service,
          epoch: connection.epoch,
          query: search.trim(),
          pageToken,
        });
        if (ticket !== request.current) return;
        if ('cause' in next) {
          onExpired();
          return;
        }
        setNames((previous) => ({
          ...previous,
          ...Object.fromEntries(next.items.map((item) => [item.id, item.name])),
        }));
        setResults((previous) => ({
          items: pageToken
            ? [...new Map([...previous.items, ...next.items].map((item) => [item.id, item])).values()]
            : next.items,
          nextPageToken: next.nextPageToken,
        }));
      } catch (reason) {
        if (ticket === request.current) setError(String(reason));
      } finally {
        if (ticket === request.current) setLoading(false);
      }
    },
    [owner, service, connection.epoch, onExpired]
  );
  useEffect(() => {
    const timer = window.setTimeout(() => void find(query), query ? 250 : 0);
    return () => {
      window.clearTimeout(timer);
      request.current++;
    };
  }, [query, find]);

  function search(value: string) {
    if (value === query) return;
    setError('');
    setLoading(true);
    setResults({ items: [] });
    setQuery(value);
  }
  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function save() {
    setSaving(true);
    setError('');
    try {
      await agentApi('integrationSelection', {
        epoch: connection.epoch,
        owner,
        service,
        selected: [...selected],
        selectedNames: Object.fromEntries(
          [...selected].filter((id) => names[id]).map((id) => [id, names[id]])
        ),
      });
      await onSaved();
    } catch (reason) {
      setError(String(reason));
      setSaving(false);
    }
  }
  const label = service === 'calendar' ? 'calendarios' : 'carpetas';
  const selectedOutsideResults = [...selected].filter((id) => !results.items.some((item) => item.id === id));
  const choiceRow = (item: Choice) => (
    <label key={item.id} className="pa-resource-choice">
      <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} />
      <span>{item.name}</span>
    </label>
  );
  return (
    <fieldset className="pa-resource-picker" disabled={saving}>
      <legend>Elegir {label}</legend>
      <input
        type="search"
        ref={searchField}
        aria-label={`Buscar ${label}`}
        placeholder={`Buscar ${label}…`}
        value={query}
        onChange={(event) => search(event.target.value)}
      />
      <div className="pa-resource-options">
        {selectedOutsideResults.length > 0 && (
          <div className="pa-selected-resources">
            <small>En tu selección</small>
            {selectedOutsideResults.map((id) => choiceRow({ id, name: names[id] ?? id }))}
          </div>
        )}
        {results.items.map(choiceRow)}
        {loading && <p role="status">Buscando {label}…</p>}
        {!loading && !error && !results.items.length && (
          <p>
            {' '}
            {results.nextPageToken
              ? 'Sin coincidencias en esta página.'
              : query.trim()
                ? 'Sin coincidencias para esta búsqueda.'
                : `No se encontraron ${label}.`}{' '}
            {query.trim() && (
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  search('');
                  searchField.current?.focus();
                }}
              >
                Limpiar búsqueda
              </button>
            )}
          </p>
        )}
      </div>
      {results.nextPageToken && (
        <button
          className="text-link"
          type="button"
          disabled={loading}
          onClick={() => void find(query, results.nextPageToken)}
        >
          Mostrar más
        </button>
      )}
      {error && (
        <p role="alert" className="pa-error">
          {error}{' '}
          <button className="text-link" type="button" onClick={() => void find(query)}>
            Volver a buscar
          </button>
        </p>
      )}
      <div className="pa-buttons">
        <button type="button" className="button primary" onClick={() => void save()}>
          Guardar selección ({selected.size})
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </fieldset>
  );
}

export function PulsoIntegrations({
  owner,
  service,
  onSelect,
  authorize,
  signedIn,
  accountButton,
  busy,
}: {
  signedIn: boolean;
  accountButton: React.ReactNode;
  busy: boolean;
  authorize: ReturnType<typeof useAuthorization>['authorize'];
  owner: string;
  service?: Service;
  onSelect: (service?: Service) => void;
}) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [confirm, setConfirm] = useState(false);
  const [send, setSend] = useState(false);
  const [expired, setExpired] = useState(false);
  const onExpired = useCallback(() => {
    setPicker(undefined);
    setExpired(true);
  }, []);
  const [picker, setPicker] = useState<Service>();
  const [pending, setPending] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const active = useRef(true);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++revision.current;
    const next = await agentApi<Catalog>('integrations', { owner });
    if (active.current && ticket === revision.current) setCatalog(next);
  }, [owner]);
  useEffect(() => {
    active.current = true;
    const sync = () => {
      void refresh().catch((reason) => {
        if (active.current) setError(String(reason));
      });
    };
    sync();
    const sub = listen('pulso-changed', sync);
    return () => {
      active.current = false;
      revision.current++;
      void sub.then((off) => off());
    };
  }, [refresh]);
  async function run(action: string, args: object, message?: string) {
    setPending(action);
    setError('');
    setNotice('');
    try {
      const params = { ...args, owner, epoch: catalog?.items.find((item) => item.id === service)?.epoch };
      if (action === 'integrationConnect') await authorize(action, params);
      else await agentApi(action, params);
      if (!active.current) return false;
      await refresh();
      setNotice(message ?? '');
      return true;
    } catch (reason) {
      if (active.current) {
        if (reason instanceof DOMException && reason.name === 'AbortError') setNotice(reason.message);
        else setError(String(reason));
        await refresh().catch(() => {});
      }
      return false;
    } finally {
      if (active.current) setPending('');
    }
  }
  useEffect(() => {
    setConfirm(false);
    setSend(false);
    setExpired(false);
    setPicker(undefined);
    setNotice('');
    setError('');
  }, [service]);
  const emails = new Set(
    catalog?.items.filter((item) => item.connected && item.email).map((item) => item.email)
  );
  const common = emails.size === 1 ? [...emails][0] : undefined;
  const share = 'Los resultados que usás en el chat se comparten con ChatGPT.';
  const any = catalog?.items.some((i) => i.connected);
  if (catalog && !any && (!catalog.available || !signedIn))
    return (
      <EmptyState
        variant="section"
        icon={<StateIcon icon={Plug} />}
        title={
          catalog.available
            ? 'Conectá tus servicios cuando quieras'
            : 'Google no está disponible en esta versión'
        }
        description={
          catalog.available
            ? 'Para usar Gmail, Calendar o Drive, primero iniciá sesión en ChatGPT. Después elegís qué compartir con Pulso.'
            : 'Esta versión de Pulso no admite nuevas conexiones con Google. Podés seguir trabajando con tus proyectos y archivos locales.'
        }
      >
        {catalog.available && accountButton}
      </EmptyState>
    );
  return (
    <section className="pa-integrations" aria-label="Conexiones de Google">
      {!service && catalog && (
        <p className="ps-provider">
          {common
            ? 'Google · ' + common
            : 'Elegí un servicio para revisar sus permisos. Cada conexión empieza en modo de lectura.'}
        </p>
      )}
      {service && busy && !pending && (
        <p role="status">
          Hay una consulta en curso. Si pausás, limitás o retirás el acceso, la consulta puede interrumpirse.
        </p>
      )}
      {catalog && !catalog.available && (
        <p role="status">Esta versión de Pulso no admite nuevas conexiones con Google.</p>
      )}
      {catalog?.items
        .filter((item) => !service || item.id === service)
        .map((item) => {
          const { title, icon: ServiceIcon } = services[item.id];
          const isMail = item.id === 'gmail';
          const resources = item.id === 'calendar' ? 'calendarios' : 'carpetas';
          const count = item.selected.length;
          const summary =
            count === 1 ? (item.id === 'calendar' ? '1 calendario' : '1 carpeta') : count + ' ' + resources;
          const permission = item.mode === 'send' ? 'Lectura y envío' : 'Solo lectura';
          const status = !item.enabled ? 'En pausa' : isMail ? permission : count ? summary : 'Elegir acceso';
          const icon = <ServiceIcon className="ps-service-icon" size={23} strokeWidth={1.65} aria-hidden="true" />;
          const connect = async (mode: Mode) => {
            if (await run('integrationConnect', { service: item.id, mode }, 'Autorización actualizada.')) {
              setSend(false);
              setExpired(false);
            }
          };
          return (
            <section className="pa-integration" key={item.id} aria-label={title}>
              {!service ? (
                <button
                  type="button"
                  className="ih-entry pa-integration-toggle"
                  aria-label={!item.connected?'Conectar '+title:undefined}
                  data-subpage={item.id}
                  disabled={!!pending || (!item.connected && !catalog.available)}
                  onClick={() => onSelect(item.id)}
                >
                  {icon}
                  <span>
                    <strong>{title}</strong>
                    <small>
                      {!common && item.connected && item.email
                        ? item.email
                        : isMail
                          ? 'Mensajes, borradores y envíos.'
                          : item.id === 'calendar'
                            ? 'Eventos de los calendarios que elijas.'
                            : 'Archivos de las carpetas que elijas.'}
                    </small>
                  </span>
                  <span
                    className="ih-status"
                    data-kind={item.connected && !item.enabled ? 'warn' : undefined}
                  >
                    {!item.connected ? 'Sin conectar' : status}
                  </span>
                  <ChevronRight className="ih-next" size={15} />
                </button>
              ) : !item.connected ? (
                <div className="ih-detail">
                  {icon}
                  <h4>Conectar {title}</h4>
                  <p>
                    {isMail
                      ? 'Empezá con permiso de lectura de mensajes. Los borradores y envíos se habilitan por separado.'
                      : 'Después de autorizar en Google, elegí las ' +
                        (item.id === 'drive'
                          ? 'carpetas que podrá consultar Pulso.'
                          : 'fuentes que podrá consultar Pulso.')}
                  </p>
                  <p className="ps-note">
                    Revisá la cuenta y el alcance del permiso en el navegador. {share}
                  </p>
                  <div className="pa-buttons">
                    <button
                      className="button primary"
                      disabled={busy || !!pending || !catalog.available || !signedIn}
                      onClick={() => void connect('read')}
                    >
                      Continuar con Google
                    </button>
                    <button className="text-link" disabled={!!pending} onClick={() => onSelect()}>
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pa-integration-controls">
                  <div className="ps-service-account">
                    {icon}
                    <span>{item.email || title}</span>
                  </div>
                  <div className="ps-row">
                    Acceso<small>{item.enabled ? permission : 'En pausa'}</small>
                    <button
                      type="button"
                      className="button subtle"
                      disabled={!!pending}
                      onClick={() => {
                        setPicker(undefined);
                        void run('integrationToggle', { service, enabled: !item.enabled });
                      }}
                    >
                      {item.enabled ? 'Pausar acceso' : 'Reanudar acceso'}
                    </button>
                  </div>
                  {isMail ? (
                    <>
                      <button
                        type="button"
                        className="text-link"
                        disabled={
                          !!pending || (item.mode !== 'send' && (!item.enabled || !catalog.available))
                        }
                        onClick={() =>
                          void (item.mode === 'send'
                            ? run(
                                'integrationMode',
                                { service, mode: 'read' },
                                'Pulso queda en solo lectura. Revisá los permisos externos en Google.'
                              )
                            : setSend(true))
                        }
                      >
                        {item.mode === 'send' ? 'Volver a solo lectura' : 'Habilitar borradores y envíos'}
                      </button>
                      <p>Cada borrador y envío requiere tu aprobación en el chat.</p>
                      {send && (
                        <div className="ih-step ps-empty">
                          <p>
                            Vas a ampliar el permiso de Gmail para crear borradores y enviar mensajes. Revisá
                            este cambio en Google.
                          </p>
                          <div className="pa-buttons">
                            <button
                              className="button primary"
                              disabled={busy || !!pending}
                              onClick={() => void connect('send')}
                            >
                              Continuar con Google
                            </button>
                            <button className="text-link" disabled={!!pending} onClick={() => setSend(false)}>
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : picker === item.id && item.enabled ? (
                    <ResourcePicker
                      key={item.epoch}
                      onExpired={onExpired}
                      owner={owner}
                      connection={item}
                      onCancel={() => setPicker(undefined)}
                      onSaved={async () => {
                        await refresh();
                        setPicker(undefined);
                        setNotice('Selección guardada.');
                      }}
                    />
                  ) : (
                    <div className="ps-row">
                      <span>{count ? 'Acceso de lectura a ' + summary + '.' : 'Sin selección'}</span>
                      <button
                        className="text-link"
                        type="button"
                        disabled={!!pending || !item.enabled}
                        onClick={() => setPicker(item.id)}
                      >
                        Elegir {resources}
                      </button>
                    </div>
                  )}
                  {expired && (
                    <p role="alert">
                      Google no pudo renovar el permiso. Volvé a autorizar para consultar {title}.
                    </p>
                  )}
                  {!isMail && item.enabled && !count && (
                    <p>
                      Falta elegir {resources}. Tu selección limita lo que Pulso puede consultar. El permiso
                      de Google se revisa en el navegador.
                    </p>
                  )}
                  {!item.enabled && (
                    <p className="ev-paused">
                      El acceso a {title} está en pausa.
                      {!isMail &&
                        count > 0 &&
                        ' Tu selección de ' + resources + ' se conserva hasta que decidas cambiarla.'}
                    </p>
                  )}
                  <p className="ps-note">{share}</p>
                  {!picker && (
                    <div className="pa-buttons">
                      {expired && (
                        <button
                          className="text-link"
                          disabled={busy || !!pending || !item.enabled || !catalog.available}
                          onClick={() => void connect(item.mode)}
                        >
                          Volver a autorizar
                        </button>
                      )}
                      <button
                        className="text-link ps-danger"
                        disabled={!!pending}
                        onClick={() => setConfirm(true)}
                      >
                        Desconectar
                      </button>
                    </div>
                  )}
                  {confirm && (
                    <div className="ps-empty">
                      <p>
                        ¿Desconectar {title} de Pulso? Se quitan el acceso local y la selección. Para retirar
                        el permiso externo, revisá tu cuenta de Google.
                      </p>
                      <div className="pa-buttons">
                        <button className="button subtle" onClick={() => setConfirm(false)}>
                          Cancelar
                        </button>
                        <button
                          className="button ps-danger"
                          disabled={!!pending}
                          onClick={async () => {
                            if (await run('integrationDisconnect', { service })) onSelect();
                          }}
                        >
                          Confirmar desconexión
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      {!service && catalog && (
        <details className="ps-privacy" open={catalog.items.some((item) => !item.connected)}>
          <summary>
            <LockKeyhole size={14} />
            Qué se comparte con ChatGPT
            <ChevronRight size={14} />
          </summary>
          <p>{share} Las conexiones empiezan con permiso de lectura.</p>
        </details>
      )}
      {!catalog && !error && <p role="status">Cargando integraciones…</p>}
      {pending && pending !== 'integrationConnect' && <p role="status">Actualizando…</p>}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert" className="pa-error">
          {error}{' '}
          {!catalog && (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setError('');
                void refresh().catch((reason) => setError(String(reason)));
              }}
            >
              Reintentar
            </button>
          )}
        </p>
      )}
    </section>
  );
}
