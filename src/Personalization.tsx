import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { agentApi, webDemo, type Snapshot } from './pulsoAgentApi';
import { agentsApi } from './agentsApi';
import { Dialog } from './Dialog';
import {
  refreshProfile,
  sameRevision,
  saveProfile,
  useProfileError,
  validName,
  type Profile,
} from './localProfile';
import { tools, values, toggleTool, type Tool, type Confirm, type Values } from './profileChoices';
import { WelcomeReview } from './Welcome';

export function Personalization({
  profile,
  pending,
  locked,
  onLock,
  onDraft,
  onClose,
}: {
  profile: Profile;
  pending: Partial<Record<Tool, string>>;
  locked: boolean;
  onDraft: (dirty: boolean) => void;
  onLock: (value: boolean) => void;
  onClose: () => void;
}) {
  const [base, setBase] = useState(profile);
  const [draft, setDraft] = useState(() => values(profile));
  const [confirm, setConfirm] = useState<Confirm>();
  const [error, setError] = useState('');
  const readError = useProfileError();
  const conflict = !sameRevision(base, profile);
  const original = values(base);
  const dirty = (Object.keys(original) as (keyof Values)[]).some((key) => original[key] !== draft[key]);
  useLayoutEffect(() => onDraft(dirty || conflict), [dirty, conflict, onDraft]);
  useLayoutEffect(() => {
    if (!dirty && conflict && base.generation === profile.generation && base.revision === profile.revision) {
      setBase(profile);
      setDraft(values(profile));
    }
  }, [dirty, conflict, base, profile]);
  const update = (changes: Partial<Values>) => {
    setDraft((d) => ({ ...d, ...changes }));
    setError('');
    setConfirm(undefined);
  };
  const [review, setReview] = useState(false);
  function toggle(key: Tool) {
    const choice = toggleTool(key, draft, base, pending);
    if ('accept' in choice) setConfirm(choice);
    else update(choice);
  }
  const choice = (key: Tool) => (
    <button
      key={key}
      type="button"
      className="ps-row"
      role="switch"
      aria-label={tools[key][0]}
      aria-checked={draft[key]}
      disabled={locked}
      onClick={() => toggle(key)}
    >
      <span>
        <strong>{tools[key][0]}</strong>
        <small>
          {key === 'agents' && draft.agents && !agentsApi.hasLiveSource()
            ? 'Sin fuente disponible en este equipo. El monitor no está activo.'
            : tools[key][1]}
        </small>
      </span>
      <i className="wk-toggle" aria-checked={draft[key]} aria-hidden="true" />
    </button>
  );
  async function save() {
    if (locked || conflict || readError) return;
    const { assistant, agents, ...options } = draft;
    options.name = options.name.trim();
    if (!validName(options.name)) return setError('Usá hasta 40 caracteres en una línea.');
    onLock(true);
    try {
      if (webDemo && base.device.assistant && !assistant && (await agentApi<Snapshot>('snapshot')).busy) {
        setError('Terminá o cancelá la consulta antes de desactivar el asistente.');
        return;
      }
      await saveProfile(base, options, { assistant, agents });
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      onLock(false);
    }
  }
  return (
    <form
      className="profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="ps-content">
        <label className="ps-row">
          <span>
            <strong>Nombre</strong>
            <small>Cómo te llamamos en Pulso.</small>
          </span>
          <input
            aria-label="Nombre del perfil"
            autoComplete="off"
            placeholder="Opcional"
            maxLength={40}
            disabled={locked}
            value={draft.name}
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <h4>Organización y trabajo</h4>
        {choice('finance')}
        {choice('clients')}
        {choice('billing')}
        {choice('domains')}
        <h4>Asistencia en este equipo</h4>
        {choice('assistant')}
        {choice('agents')}
        <button
          type="button"
          className="text-link profile-review"
          disabled={locked || conflict || !!readError}
          onClick={() => setReview(true)}
        >
          Revisar bienvenida
        </button>
      </div>
      <footer>
        {!!readError && (
          <p role="alert">
            No se pudo leer el perfil.{' '}
            <button type="button" className="text-link" onClick={() => void refreshProfile()}>
              Volver a intentar
            </button>
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {conflict && !locked && (
          <div role="alert">
            Otra ventana actualizó el perfil. Tu borrador sigue disponible.
            <div className="profile-actions">
              <button
                type="button"
                className="button subtle"
                onClick={() => {
                  setBase(profile);
                  update(values(profile));
                }}
              >
                Ver perfil guardado
              </button>
              {base.generation === profile.generation && (
                <button
                  type="button"
                  className="button subtle"
                  onClick={() => {
                    const before = values(base);
                    const merged = values(profile);
                    for (const key of Object.keys(tools) as Tool[]) {
                      if (draft[key] !== before[key]) merged[key] = draft[key];
                    }
                    if (draft.name !== before.name) merged.name = draft.name;
                    if (!merged.clients || !merged.finance) merged.billing = false;
                    setBase(profile);
                    update(merged);
                  }}
                >
                  Recuperar borrador
                </button>
              )}
            </div>
          </div>
        )}
        <div className="profile-actions">
          <small>Proyectos, checklists y agenda siempre disponibles.</small>
          <button type="submit" className="button primary" disabled={locked || conflict || !!readError}>
            {locked ? 'Guardando…' : 'Listo'}
          </button>
        </div>
      </footer>
      {review &&
        createPortal(
          <WelcomeReview
            base={base}
            current={draft}
            pending={pending}
            onClose={(changes?: Values) => {
              setReview(false);
              if (changes) update(changes);
            }}
          />,
          document.body
        )}
      {confirm &&
        createPortal(
          <Dialog title={confirm.title} onClose={() => setConfirm(undefined)}>
            <p className="profile-confirm">{confirm.text}</p>
            <footer className="dialog-actions">
              <button type="button" className="button subtle" onClick={() => setConfirm(undefined)}>
                Cancelar
              </button>
              <button type="button" className="button primary" onClick={() => update(confirm.changes)}>
                {confirm.accept}
              </button>
            </footer>
          </Dialog>,
          document.body
        )}
    </form>
  );
}
