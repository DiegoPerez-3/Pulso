import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Activity,
  AudioLines,
  Check,
  ChevronRight,
  FolderLock,
  LockKeyhole,
  MessageCircle,
  Plug,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { StateIcon } from './EmptyState';
import { useSettings, type SettingsTarget } from './SettingsHost';
import { useProfile } from './localProfile';
import { agentApi } from './pulsoAgentApi';
import { voiceApi, type VoiceStatus } from './voiceApi';
import './integration-hub.css';

type Summary = {
  signedIn: boolean;
  planEnabled: boolean;
  folders: number | null;
  google: {
    available: boolean;
    items: { id: string; connected: boolean; enabled: boolean; count: number }[];
  } | null;
};
type Read<T> = { value?: T; failed?: boolean };
function useSummary() {
  const [cloud, setCloud] = useState<Read<Summary>>({});
  const [voice, setVoice] = useState<Read<VoiceStatus>>({});
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let a = 0,
      b = 0;
    const account = () => {
      const id = ++a;
      void agentApi<Summary>('integrationSummary').then(
        (value) => {
          if (id === a) setCloud({ value });
        },
        () => {
          if (id === a) setCloud({ failed: true });
        }
      );
    };
    const dictation = () => {
      const id = ++b;
      void voiceApi.status().then(
        (value) => {
          if (id === b) setVoice({ value });
        },
        () => {
          if (id === b) setVoice((s) => ({ ...s, failed: true }));
        }
      );
    };
    const off = voiceApi.onStateChanged(dictation);
    const pending = listen('pulso-changed', account);
    account();
    dictation();
    return () => {
      ++a;
      ++b;
      off();
      void pending.then((clear) => clear());
    };
  }, [attempt]);
  return { cloud, voice, retry: () => retry((x) => x + 1) };
}

const checking = 'Consultando…';
const unknown = 'Sin verificar';
const pending = 'Falta elegir';
function googleStatus(data: Summary) {
  if (!data.google) return unknown;
  const connected = data.google.items.filter((s) => s.connected);
  if (!connected.length)
    return !data.google.available ? 'No disponible' : data.signedIn ? 'Sin conectar' : 'Requiere cuenta';
  const paused = connected.filter((s) => !s.enabled).length;
  const active = connected.length - paused;
  if (connected.some((s) => s.enabled && s.id !== 'gmail' && !s.count)) return pending;
  return [active ? (active === 1 ? '1 activo' : active + ' activos') : '', paused ? paused + ' en pausa' : '']
    .filter(Boolean)
    .join(' · ');
}
function voiceStatus(v: VoiceStatus) {
  if (v.settingsError) return 'Revisar ajustes';
  if (!v.runtimeAvailable) return 'Falta el motor';
  if (v.isDownloading) return 'Descargando…';
  if (!v.modelInstalled) return 'Falta el modelo';
  if (v.shortcutUnavailable) return 'Revisar atajo';
  return v.settings.enabled ? 'Activado' : 'Desactivado';
}
function useActivity() {
  const { agentsMonitor } = useSettings();
  const { snapshot, failed, loading } = agentsMonitor;
  const sources = snapshot.sources;
  const found = sources.codexPresent || sources.antigravityPresent;
  const status = failed ? unknown : loading ? checking : found ? 'Activo' : 'Sin fuentes';
  return { ...agentsMonitor, sources, found, status };
}

export function IntegrationHub({
  open,
  close,
}: {
  open: (target: SettingsTarget) => void;
  close: () => void;
}) {
  const { cloud, voice, retry } = useSummary();
  const data = cloud.value;
  const activity = useActivity();
  const profile = useProfile();
  const fallback = cloud.failed ? unknown : checking;
  const rows = [
    {
      id: 'chat',
      title: 'Asistente Pulso',
      description: 'Consultá tus proyectos y tu agenda con ChatGPT.',
      icon: MessageCircle,
      tone: 'mint',
      status: !profile?.device.assistant
        ? 'Desactivado'
        : !data
          ? fallback
          : !data.signedIn
            ? 'Sin cuenta'
            : data.planEnabled
              ? 'Conectado'
              : 'Autorizar el plan',
    },
    {
      id: 'google',
      title: 'Servicios de Google',
      description: 'Gmail, Google Calendar y Drive.',
      icon: Plug,
      tone: 'ice',
      status: data ? googleStatus(data) : fallback,
    },
    {
      id: 'folders',
      title: 'Carpetas locales',
      description: 'Elegí qué archivos puede consultar Pulso.',
      icon: FolderLock,
      tone: 'sand',
      status: !data
        ? fallback
        : data.folders === null
          ? unknown
          : !data.folders
            ? 'Sin carpetas'
            : data.folders === 1
              ? '1 carpeta'
              : data.folders + ' carpetas',
    },
    {
      id: 'voice',
      title: 'Dictado por voz',
      description: 'Convertí tu voz en texto sin usar ChatGPT.',
      icon: AudioLines,
      tone: 'violet',
      status: voice.failed ? unknown : voice.value ? voiceStatus(voice.value) : checking,
    },
    {
      id: 'agents',
      title: 'Agentes locales',
      description: 'Actividad y límites de Codex y Antigravity.',
      icon: Activity,
      tone: 'mint',
      status: profile?.device.agents ? activity.status : 'Desactivados',
    },
  ] as const;
  return (
    <div className="ih-index">
      <p>Elegí qué querés usar. Podés cambiar los permisos en cualquier momento.</p>
      {['Con el asistente', 'En este equipo'].map((title, i) => (
        <section key={title}>
          <h4>{title}</h4>
          {rows.slice(i ? 3 : 0, i ? 5 : 3).map(({ id, icon, tone, title, description, status }) => {
            const ok = /^(Conectado|Activ[oa]|\d+ (activo|carpeta))/.test(status);
            const warn = [unknown, pending, 'Revisar atajo', 'Revisar ajustes'].includes(status);
            return (
              <button
                key={id}
                className="ih-entry"
                data-subpage={id}
                onClick={() =>
                  open(
                    id === 'voice' || id === 'folders'
                      ? { section: id }
                      : { section: 'connections', detail: id }
                  )
                }
              >
                <StateIcon icon={icon} tone={tone} size={19} />
                <span>
                  <strong>{title}</strong>
                  <small>{description}</small>
                </span>
                <span className="ih-status" data-kind={warn ? 'warn' : ok ? 'ok' : undefined}>
                  {ok && <Check size={13} />}
                  {status}
                </span>
                <ChevronRight className="ih-next" size={14} />
              </button>
            );
          })}
        </section>
      ))}
      {(cloud.failed || voice.failed || data?.folders === null || data?.google === null) && (
        <p role="alert">
          Hay datos sin verificar.{' '}
          <button className="text-link" onClick={retry}>
            Volver a consultar
          </button>
        </p>
      )}
      <footer>
        <button
          className="text-link"
          data-subpage="privacy"
          onClick={() => open({ section: 'connections', detail: 'privacy' })}
        >
          <ShieldCheck size={15} />
          Qué se comparte y cuándo
        </button>
        <button className="text-link" onClick={close}>
          Listo
        </button>
      </footer>
    </div>
  );
}

type DeviceProps = { enabled: boolean; locked: boolean; toggle: () => void; back: () => void };
export function AssistantSetup({
  enabled,
  locked,
  toggle,
  back,
  account,
  plan,
  login,
  manage,
}: { account?: string; plan: boolean; login: React.ReactNode; manage: () => void } & DeviceProps) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="ih-detail">
      <StateIcon icon={MessageCircle} tone="mint" />
      <h4 role="status">{enabled ? 'Asistente activado' : 'Consultá a Pulso desde tu espacio'}</h4>
      <p>
        {!enabled
          ? 'Activá el asistente para ver el chat y consultar una pantalla. Podés conectar tu cuenta de ChatGPT después.'
          : !account
            ? 'Iniciá sesión para consultar a Pulso. Podés seguir usando tu espacio sin conectar una cuenta.'
            : !plan
              ? 'Autorizá el plan de esta cuenta para usar el chat.'
              : 'Podés consultar desde Inicio, el lateral, el acceso flotante o la ventana compacta.'}
      </p>
      <div className="ps-row">
        Asistente en este equipo<span>{enabled ? 'Activado' : 'Desactivado'}</span>
      </div>
      <div className="ps-row">
        Cuenta de ChatGPT<span>{account || 'Sin cuenta'}</span>
      </div>
      {confirm && (
        <p>
          Al desactivar el asistente se ocultan el chat y los accesos. Conservás la sesión y los permisos.
        </p>
      )}
      <div className="pa-buttons">
        {!enabled ? (
          <>
            <button className="button primary" disabled={locked} onClick={toggle}>
              <MessageCircle size={15} />
              Activar asistente
            </button>
            <button className="text-link" onClick={back}>
              Ahora no
            </button>
          </>
        ) : confirm ? (
          <>
            <button
              className="button subtle"
              disabled={locked}
              onClick={() => {
                setConfirm(false);
                toggle();
              }}
            >
              Confirmar desactivación
            </button>
            <button className="text-link" onClick={() => setConfirm(false)}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            {!account || !plan ? (
              login
            ) : (
              <button className="button subtle" data-subpage="account" onClick={manage}>
                Ir a Cuenta
              </button>
            )}
            <button className="text-link" disabled={locked} onClick={() => setConfirm(true)}>
              Desactivar asistente
            </button>
          </>
        )}
      </div>
      <p className="ps-note">
        <LockKeyhole size={14} />
        Al consultar, se comparten con ChatGPT tu mensaje y el contexto que elijas.
      </p>
    </div>
  );
}
export function AgentsSetup({ enabled, locked, toggle, back }: DeviceProps) {
  const { sources, found, snapshot, refresh, failed, loading } = useActivity();
  const [checkingNow, setChecking] = useState(false);
  const hasRead = found || snapshot.agents.length > 0;
  return (
    <div className="ih-detail">
      <StateIcon icon={Activity} tone="mint" />
      <h4 role="status">
        {!enabled
          ? 'Seguí la actividad de tus agentes'
          : failed
            ? 'No se pudo verificar la actividad'
            : loading
              ? checking
              : !found
                ? 'No se detectaron fuentes'
                : 'Monitor activado'}
      </h4>
      <p>
        {!enabled
          ? 'Pulso lee la actividad, los títulos y los proyectos de los registros locales de Codex y Antigravity. Para consultar cuotas puede ejecutar /usage en Antigravity. Podés activarlo sin conectar ChatGPT.'
          : failed
            ? 'La consulta falló. Volvé a intentar para actualizar el estado de los agentes.'
            : !found && !loading
              ? 'Abrí Codex o Antigravity en este equipo y volvé a comprobar.'
              : 'Se consulta la actividad de este equipo mientras el monitor está activo.'}
      </p>
      {enabled && (
        <>
          {(['codex', 'antigravity'] as const).map((id) => {
            const present = id === 'codex' ? sources.codexPresent : sources.antigravityPresent;
            const quota = id === 'codex' ? snapshot.limits.codex : snapshot.limits.antigravity.quotas;
            return (
              <div className="ps-row" key={id}>
                {id === 'codex' ? 'Codex' : 'Antigravity'}
                <span>
                  {loading
                    ? checking
                    : snapshot.unreadable?.includes(id) || (failed && !hasRead)
                      ? unknown
                      : !present
                        ? 'Sin detectar'
                        : quota
                          ? 'Detectado · Cuota disponible'
                          : 'Detectado · Cuota sin informar'}
                </span>
              </div>
            );
          })}
          {hasRead && (
            <p>
              {failed ? 'Última lectura sin verificar' : 'Actividad'} · {snapshot.activeCount} en curso ·{' '}
              {snapshot.waitingCount} en espera
            </p>
          )}
        </>
      )}
      <div className="pa-buttons">
        {enabled && (
          <button
            className="button subtle"
            disabled={checkingNow || loading}
            onClick={() => {
              setChecking(true);
              void refresh().finally(() => setChecking(false));
            }}
          >
            <RefreshCw size={14} />
            {checkingNow ? checking : failed ? 'Volver a intentar' : 'Volver a comprobar'}
          </button>
        )}
        <button className={enabled ? 'text-link' : 'button primary'} disabled={locked} onClick={toggle}>
          {enabled ? 'Desactivar monitor' : 'Activar monitor'}
        </button>
        {!enabled && (
          <button className="text-link" onClick={back}>
            Ahora no
          </button>
        )}
      </div>
      <p className="ps-note">Al desactivarlo se detienen las consultas y los avisos de actividad.</p>
    </div>
  );
}

export function ScopeGuide() {
  return (
    <div className="ih-detail">
      <StateIcon icon={ShieldCheck} tone="ice" />
      {[
        [
          'ChatGPT',
          'Al enviar una consulta, se comparten tu mensaje, los adjuntos y el contexto de la conversación. Revisá las referencias antes de enviar.',
        ],
        [
          'Google',
          'Elegí los permisos en el navegador y los recursos en Pulso. El asistente puede consultar esos datos. Cada envío de Gmail requiere tu aprobación.',
        ],
        [
          'Carpetas',
          'Pulso puede compartir con ChatGPT fragmentos de los archivos autorizados. Cada escritura requiere una confirmación.',
        ],
        [
          'Dictado',
          'El modelo se descarga una vez. La voz se procesa en este equipo cuando iniciás el dictado.',
        ],
        [
          'Agentes',
          'El monitor consulta la actividad local y los límites disponibles de Codex y Antigravity mientras está activo.',
        ],
      ].map(([title, copy]) => (
        <section key={title}>
          <h4>{title}</h4>
          <p>{copy}</p>
        </section>
      ))}
    </div>
  );
}
