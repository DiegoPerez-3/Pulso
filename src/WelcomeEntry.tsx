import { useEffect, useRef, useState } from 'react';
import App from './App';
import { Dialog, DialogDismiss } from './Dialog';
import { RestoreDetails, type RestorePreview } from './DataSettings';
import { dataSettingsApi } from './dataSettingsApi';
import { desktop } from './storage';
import {
  finishWelcome,
  finishAssistance,
  restoreExample,
  refreshProfile,
  useProfile,
  useProfileError,
  sameRevision,
  type Profile,
} from './localProfile';
import { seed, type Workspace } from './model';
import { prepareQuickTask } from './quickTask';
import { tools, values, type Tool } from './profileChoices';
import { Welcome } from './Welcome';
import { remember, resumeDraft, forgetDraft, type Launch, type WelcomeDraft } from './welcomeDraft';

type Result = { initial: Workspace; launch?: Launch };
type Request = { draft: WelcomeDraft; destination: Launch | 'skip' };

export function WelcomeEntry({ initial }: { initial: Workspace }) {
  const live = useProfile();
  const error = useProfileError();
  if (!live)
    return (
      <main className="load-error">
        <img src="/mark.svg" width="36" alt="Pulso" />
        <h1>No se pudo leer tu perfil.</h1>
        <p role="alert">{error}</p>
        <button className="button primary" onClick={() => void refreshProfile()}>
          Volver a intentar
        </button>
      </main>
    );
  return <LoadedEntry live={live} initial={initial} />;
}

function LoadedEntry({ initial, live }: { initial: Workspace; live: Profile }) {
  // Keep the entry mounted during profile-changed, including our own commit.
  const [ready, open] = useState<Result | undefined>(() =>
    live.welcome !== 'pending' ? { initial } : undefined
  );
  useEffect(() => {
    if (ready) forgetDraft();
  }, [ready]);
  if (ready) return <App {...ready} />;
  return <FirstOpen initial={initial} live={live} open={open} />;
}

function FirstOpen({
  initial,
  live,
  open,
}: {
  initial: Workspace;
  live: Profile;
  open: (next: Result) => void;
}) {
  const [base] = useState(live);
  const [resume] = useState(() => resumeDraft(base));
  const [warning, setWarning] = useState(resume.warning);
  const [restore, setRestore] = useState<RestorePreview>();
  const example = useRef<Workspace | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<Request>();
  const [saved, setSaved] = useState<Result>();
  const readError = useProfileError();
  const conflict = !sameRevision(live, base);

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function finish(draft: WelcomeDraft, destination: Launch | 'skip') {
    void run(async () => {
      setRetry({ draft, destination });
      const skip = destination === 'skip';
      const { assistant, agents, ...options } = skip ? values(base) : draft.choices;
      options.name = options.name.trim();
      const device = { assistant, agents };
      let next = saved;
      if (!next) {
        const updated =
          destination === 'task'
            ? prepareQuickTask(initial, '', draft.task.trim(), draft.ids).append(initial)
            : undefined;
        // A retry can only acknowledge the same kind of write.
        const receipt = draft.id + (updated ? '-task' : '-profile');
        await finishWelcome(base, receipt, skip, options, device, initial, updated);
        next = { initial: updated ?? initial, launch: skip ? 'home' : destination };
        setSaved(next);
        forgetDraft();
      }
      if (!skip) await finishAssistance(base, device);
      open(next);
    });
  }
  function chooseRestore() {
    void run(async () => {
      setAck(false);
      if (desktop) {
        const inspected = await dataSettingsApi.chooseRestore();
        if (inspected) setRestore(inspected);
      } else {
        const ws = seed();
        example.current = ws;
        setRestore({
          path: 'Copia de ejemplo · Demo aislada',
          snapshotId: 'demo',
          projects: ws.projects.length,
          checklists: ws.checklists.length,
          customers: 0,
          expenses: 0,
          incomes: 0,
        });
      }
    });
  }
  function commitRestore() {
    if (!restore || !ack) return;
    void run(async () => {
      if (desktop) await dataSettingsApi.restore(restore, forgetDraft);
      else if (example.current) {
        await restoreExample(base, example.current);
        forgetDraft();
        location.reload();
      }
    });
  }
  function cancelRestore() {
    setRestore(undefined);
    setError('');
    setAck(false);
  }
  function dismissFailure() {
    if (saved && (live.generation !== base.generation || live.revision !== base.revision + 1))
      location.reload();
    else if (saved) open(saved);
    else {
      setError('');
      setRetry(undefined);
    }
  }
  const before = values(base),
    current = values(live);
  const changes = (Object.keys(tools) as Tool[])
    .filter((k) => current[k] !== before[k])
    .map((k) => tools[k][0]);
  if (base.options.name !== live.options.name) changes.unshift('Nombre');
  return (
    <>
      <Welcome
        base={base}
        first={{
          initial: resume.draft,
          saveDraft: (draft) => {
            if (!conflict) setWarning(remember(base, draft));
          },
          warning,
          restore: chooseRestore,
          busy,
          finish,
        }}
      />
      {restore ? (
        <Dialog title="Restaurar copia" onClose={cancelRestore} locked={busy}>
          <div className="data-confirm">
            {!desktop && (
              <p className="data-description">
                Simulación con datos ficticios. No se leerán archivos de tu equipo.
              </p>
            )}
            <RestoreDetails restore={restore} ack={ack} setAck={setAck} busy={busy} />
            {error && <p role="alert">{error}</p>}
            <footer className="dialog-actions">
              <DialogDismiss disabled={busy} />
              <button className="button primary" disabled={!ack || busy} onClick={commitRestore}>
                {busy ? 'Restaurando…' : 'Confirmar restauración'}
              </button>
            </footer>
          </div>
        </Dialog>
      ) : error ? (
        <Dialog
          title={
            saved
              ? 'Tu espacio ya se guardó'
              : retry
                ? 'No se pudo confirmar el guardado'
                : 'No se pudo abrir la copia'
          }
          locked={busy}
          onClose={dismissFailure}
        >
          <p role="alert" className="profile-confirm">
            {saved &&
              'Falta confirmar la asistencia en este equipo. Podés reintentar o revisarla después en Ajustes. '}
            {error}
          </p>
          <footer className="dialog-actions">
            <DialogDismiss disabled={busy}>{saved ? 'Continuar' : 'Volver'}</DialogDismiss>
            {retry && (
              <button
                className="button primary"
                disabled={busy}
                onClick={() => finish(retry.draft, retry.destination)}
              >
                Reintentar
              </button>
            )}
          </footer>
        </Dialog>
      ) : (
        !busy &&
        (conflict || readError) && (
          <Dialog title="Revisá tu espacio" locked onClose={() => {}}>
            <p role="alert" className="profile-confirm">
              {readError ||
                'Otra ventana actualizó el perfil. ' +
                  (changes.length ? 'Cambió la selección de ' + changes.join(', ') + '. ' : '') +
                  'Volvé a abrir el espacio para revisar la configuración guardada. No se sobrescribió ningún dato.'}
            </p>
            <footer className="dialog-actions">
              <button className="button primary" onClick={() => location.reload()}>
                Volver a abrir
              </button>
            </footer>
          </Dialog>
        )
      )}
    </>
  );
}
