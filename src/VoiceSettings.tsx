import { useEffect, useRef, useState } from 'react';
import { StateIcon, LoadingState } from './EmptyState';
import { AudioLines, Cpu, Download, Mic, Square } from 'lucide-react';
import { SoundModeField } from './feedbackAudio';
import { DialogDismiss } from './Dialog';
import { SelectionGroup } from './SelectionGroup';
import { Select } from './Select';
import { desktop } from './storage';
import { pulsoDemo } from './pulsoAgentApi';
import {
  eventToShortcut,
  formatShortcutLabel,
  voiceApi,
  type OverlayPosition,
  type VoiceActivationMode,
  type VoiceDownloadProgress,
  type VoiceSettings as VoiceSettingsData,
  type VoiceStatus,
} from './voiceApi';
import './voice.css';

const DEFAULT_SYSTEM_MIC = '__system_default__';
const DEFAULT_VOICE_SHORTCUT = desktop && pulsoDemo ? 'CommandOrControl+Alt+Space' : 'CommandOrControl+Space';

export default function VoiceSettings({ focus }: { focus?: 'voice' | 'sound' }) {
  const root = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [mics, setMics] = useState<string[]>([]);
  const [download, setDownload] = useState<VoiceDownloadProgress | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [lastSample, setLastSample] = useState('');
  const [error, setError] = useState('');

  const [review, setReview] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mic, setMic] = useState<'checking' | 'missing' | 'denied' | 'ready'>('checking');
  const [readFailed, setReadFailed] = useState(false);
  const focused = useRef(false);
  useEffect(() => {
    if (!focus || !status || focused.current) return;
    const control = root.current?.querySelector<HTMLButtonElement>(
      focus === 'sound'
        ? '.pa-sound-field .select-trigger'
        : '.voice-power-card [role=switch]:enabled,.voice-engine .ih-detail button:enabled'
    );
    if (!control) return;
    focused.current = true;
    control.focus({ preventScroll: true });
    if (focus === 'sound') root.current?.querySelector('.ps-samples')?.scrollIntoView({ block: 'end' });
    else control.scrollIntoView({ block: 'nearest' });
  }, [focus, status, mic]);
  const revision = useRef(0);
  const micRevision = useRef(0);
  async function refresh() {
    const ticket = ++revision.current;
    try {
      const next = await voiceApi.status();
      if (ticket !== revision.current) return;
      setReadFailed(false);
      setStatus(next);
    } catch {
      if (ticket === revision.current) setReadFailed(true);
    }
  }
  async function checkMic() {
    const ticket = ++micRevision.current;
    setMic('checking');
    try {
      const devices = await voiceApi.listMicrophones();
      if (ticket !== micRevision.current) return;
      setMics(devices);
      setMic(devices.length ? 'ready' : 'missing');
    } catch (e) {
      if (ticket !== micRevision.current) return;
      setMics([]);
      setMic(e === 'microphonePermissionDenied' ? 'denied' : 'missing');
    }
  }
  const ready = !!status?.runtimeAvailable && status.modelInstalled;
  useEffect(() => {
    if (ready) void checkMic();
    return () => {
      micRevision.current++;
    };
  }, [ready]);

  useEffect(() => {
    const u1 = voiceApi.onStateChanged(() => void refresh());
    const u2 = voiceApi.onDownloadProgress((p) => {
      setDownload(p);
      if (p.status === 'error') setError(p.error || 'No se pudo descargar el modelo. Volvé a intentarlo.');
      if (p.status !== 'downloading') {
        setCancelling(false);
        setReview(false);
        void refresh();
      }
    });
    void refresh();
    const u3 = voiceApi.onLastTranscript((txt) => setLastSample(txt));
    const u4 = voiceApi.onError((msg) => setError(msg));
    return () => {
      revision.current++;
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  useEffect(() => {
    if (!capturing) return;
    void voiceApi.pauseShortcut(true);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturing(false);
        return;
      }
      const next = eventToShortcut(e);
      if (next) {
        window.removeEventListener('keydown', onKey, true);
        void savePatch({ shortcut: next }).finally(() => setCapturing(false));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      void voiceApi.pauseShortcut(false);
    };
  }, [capturing]);

  const savePatch = async (patch: Partial<VoiceSettingsData>) => {
    if (!status || saving) return;
    setSaving(true);
    setError('');
    const next: VoiceSettingsData = { ...status.settings, ...patch };

    try {
      const saved = await voiceApi.saveSettings(next);
      setStatus((prev) => (prev ? { ...prev, settings: saved } : prev));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      void refresh();
    } finally {
      setSaving(false);
    }
  };

  const settings = status?.settings;
  const enabled = Boolean(settings?.enabled);
  const micOptions = [
    { value: DEFAULT_SYSTEM_MIC, label: 'Predeterminado del sistema' },
    ...mics.map((name) => ({ value: name, label: name })),
  ];
  const selectedMic =
    settings?.deviceName && mics.includes(settings.deviceName) ? settings.deviceName : DEFAULT_SYSTEM_MIC;

  const isDownloading = Boolean(status?.isDownloading || download?.status === 'downloading');
  const downloadedMb = ((download?.downloadedBytes ?? 0) / (1024 * 1024)).toFixed(0);
  const totalMb = (
    (download?.totalBytes ?? status?.modelExpectedBytes ?? 739_508_576) /
    (1024 * 1024)
  ).toFixed(0);

  return (
    <div className="voice-settings" ref={root}>
      {readFailed && (
        <p role="alert">
          No se pudo consultar el dictado.{' '}
          <button className="text-link" onClick={() => void refresh()}>
            Volver a intentar
          </button>
        </p>
      )}
      {!status && !readFailed && <LoadingState label="Consultando motor…" />}
      {status?.settingsError && <p role="alert">{status.settingsError}</p>}
      {error && (
        <p role="alert" className="voice-error">
          {error}
        </p>
      )}
      <div className="voice-engine">
        {settings && (enabled || ready) && (
          <div className="voice-power-card">
            <div className="voice-power-copy">
              <strong>{enabled ? 'Dictado activado' : 'Dictado desactivado'}</strong>
              <small>Atajo global de Windows</small>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Activar dictado por voz"
              className="wk-toggle"
              disabled={saving || !!status?.settingsError || readFailed || (!enabled && mic !== 'ready')}
              onClick={() => {
                setCapturing(false);
                void savePatch({ enabled: !enabled });
              }}
            />
          </div>
        )}

        {status && !status.runtimeAvailable && (
          <div className="ih-detail">
            <StateIcon icon={AudioLines} tone="violet" />
            <h4>Falta el motor de dictado</h4>
            <p>
              Esta instalación necesita los componentes de voz para Windows. Podés seguir escribiendo y usar
              los sonidos.
            </p>
            <button className="text-link" onClick={() => void refresh()}>
              Volver a comprobar
            </button>
          </div>
        )}
        {status?.runtimeAvailable && (!status.modelInstalled || isDownloading) && (
          <section className="ih-detail" aria-label="Estado del motor">
            <StateIcon icon={AudioLines} tone="violet" />
            <h4>
              {isDownloading
                ? 'Descargando el modelo'
                : review
                  ? 'Descargar el modelo de voz'
                  : 'Dictá sin salir de tu equipo'}
            </h4>
            <p>
              {review
                ? 'Se descargará ' +
                  status.modelName +
                  ' desde Hugging Face. El audio se procesa en este equipo.'
                : 'Para convertir tu voz en texto, necesitás el modelo local. Podés usarlo sin una cuenta de ChatGPT.'}
            </p>
            {isDownloading ? (
              <div className="voice-progress">
                <div
                  className="voice-progress-bar"
                  role="progressbar"
                  aria-label="Descarga del modelo"
                  aria-valuenow={download ? Math.round(download.percent) : undefined}
                >
                  <div style={{ width: (download?.percent ?? 0) + '%' }} />
                </div>
                <div className="voice-progress-meta">
                  <span>{download ? downloadedMb + ' / ' + totalMb + ' MiB' : 'Descarga en curso…'}</span>
                  {download && <span>{Math.round(download.percent)}%</span>}
                </div>
                <button
                  className="button subtle"
                  disabled={cancelling}
                  onClick={() => {
                    setCancelling(true);
                    void voiceApi.cancelDownload().catch((e) => {
                      setError(String(e));
                      setCancelling(false);
                    });
                  }}
                >
                  {cancelling ? 'Cancelando…' : 'Cancelar descarga'}
                </button>
              </div>
            ) : (
              <>
                <div className="ps-row">
                  Modelo de voz <span>{totalMb} MiB</span>
                </div>
                <div className="ps-row">
                  Dictado <span>{enabled ? 'Activado' : 'Desactivado'}</span>
                </div>
                {download?.status === 'cancelled' && <p role="status">Descarga cancelada.</p>}
                <div className="pa-buttons" key={String(review)}>
                  {review ? (
                    <>
                      <button
                        className="button primary"
                        disabled={starting || readFailed}
                        onClick={async () => {
                          setStarting(true);
                          setError('');
                          setDownload(null);
                          try {
                            await voiceApi.downloadModel();
                            await refresh();
                          } catch (e) {
                            setError(String(e));
                          } finally {
                            setStarting(false);
                          }
                        }}
                      >
                        <Download size={15} />
                        Descargar modelo
                      </button>
                      <button className="text-link" disabled={starting} onClick={() => setReview(false)}>
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button className="button primary" onClick={() => setReview(true)}>
                      <Download size={15} />
                      Revisar descarga
                    </button>
                  )}
                </div>
                {!enabled && (
                  <p className="ps-note">Después de descargarlo, elegís si querés activar el dictado.</p>
                )}
              </>
            )}
          </section>
        )}
        {ready && mic !== 'ready' && (
          <div className="ih-detail">
            {mic === 'checking' ? (
              <LoadingState label="Consultando micrófonos…" />
            ) : (
              <>
                <h4>{mic === 'denied' ? 'Windows bloqueó el micrófono' : 'No se detectó un micrófono'}</h4>
                <p>
                  Revisá el dispositivo de entrada y el acceso de las aplicaciones de escritorio en Privacidad
                  y seguridad de Windows.
                </p>
                <button className="text-link" onClick={() => void checkMic()}>
                  Volver a comprobar
                </button>
              </>
            )}
          </div>
        )}
        {ready && !enabled && mic === 'ready' && (
          <p role="status">
            Modelo disponible. Activá el dictado para usar el atajo. La prueba de voz es opcional.
          </p>
        )}
        {status?.shortcutUnavailable && (
          <p role="alert">El atajo no está disponible. Elegí otra combinación de teclas.</p>
        )}
      </div>

      {settings && ready && (
        <fieldset className="voice-group" disabled={saving || !!status.settingsError || readFailed}>
          <div className="voice-row">
            <div className="voice-row-label">
              <strong>Combinación de teclas</strong>
            </div>
            <div className="voice-shortcut-wrap">
              <button
                type="button"
                aria-label="Cambiar atajo de dictado"
                className={`voice-shortcut-btn ${capturing ? 'capturing' : ''}`}
                onClick={() => setCapturing((prev) => !prev)}
                onBlur={() => setCapturing(false)}
              >
                {capturing ? 'Presioná una combinación…' : formatShortcutLabel(settings.shortcut)}
              </button>
              {settings.shortcut !== DEFAULT_VOICE_SHORTCUT && (
                <button
                  type="button"
                  className="text-link"
                  onClick={() => void savePatch({ shortcut: DEFAULT_VOICE_SHORTCUT })}
                >
                  Restablecer
                </button>
              )}
            </div>
          </div>

          <div className="voice-row">
            <div className="voice-row-label">
              <strong>Modo de uso</strong>
            </div>
            <SelectionGroup className="voice-segmented" value={settings.mode} label="Modo de uso">
              {(
                [
                  ['hold', 'Mantener presionado'],
                  ['toggle', 'Tocar para iniciar y detener'],
                ] as Array<[VoiceActivationMode, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={settings.mode === value}
                  onClick={() => void savePatch({ mode: value })}
                >
                  {label}
                </button>
              ))}
            </SelectionGroup>
          </div>

          <div className="voice-row">
            <div className="voice-row-label">
              <strong>Micrófono</strong>
            </div>
            <div className="voice-select-box">
              <Select
                label="Micrófono"
                value={selectedMic}
                options={micOptions}
                disabled={mic !== 'ready'}
                onValueChange={(val) =>
                  void savePatch({
                    deviceName: val === DEFAULT_SYSTEM_MIC ? null : val,
                  })
                }
              />
            </div>
          </div>

          <div className="voice-row">
            <div className="voice-row-label">
              <strong>Cápsula flotante</strong>
            </div>
            <SelectionGroup
              className="voice-segmented"
              value={settings.overlayPosition}
              label="Posición de la cápsula"
            >
              {(
                [
                  ['bottom', 'Abajo'],
                  ['top', 'Arriba'],
                ] as Array<[OverlayPosition, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={settings.overlayPosition === value}
                  onClick={() => void savePatch({ overlayPosition: value })}
                >
                  {label}
                </button>
              ))}
            </SelectionGroup>
          </div>

          <div className="voice-row">
            <div className="voice-row-label">
              <strong>Sonido al iniciar y terminar</strong>
            </div>
            <label className="voice-switch">
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => void savePatch({ soundEnabled: e.target.checked })}
              />
              Activado
            </label>
          </div>
        </fieldset>
      )}

      <SoundModeField />
      <details className="voice-advanced">
        <summary>Avanzado</summary>
        <div className="voice-card-head">
          <div className="voice-model-title">
            <Cpu size={18} aria-hidden="true" />
            <div>
              <strong>{status?.modelName ?? 'NVIDIA Parakeet TDT 0.6B v3'}</strong>
              <small>
                {status?.modelShared
                  ? 'Modelo local compartido con Pulso'
                  : 'Español, inglés y 23 idiomas automáticos · 100% local'}
              </small>
            </div>
          </div>
          <div className="voice-card-actions">
            {!status?.runtimeAvailable && status ? (
              <span className="voice-pill warn">Motor ausente</span>
            ) : status?.modelInstalled ? (
              <span className={`voice-pill ${enabled ? 'ready' : ''}`}>
                {enabled && <i aria-hidden="true" />}
                {!enabled
                  ? 'En reposo (apagado)'
                  : status.modelLoading
                    ? 'Cargando en GPU…'
                    : status.modelLoaded && status.activeBackend
                      ? `En GPU · ${status.activeBackend}`
                      : 'Listo en disco'}
              </span>
            ) : status ? (
              <span className="voice-pill warn">Falta descargar ({totalMb} MiB)</span>
            ) : (
              <span className="voice-pill">Consultando motor…</span>
            )}
            {enabled && status?.modelLoaded && desktop && (
              <button type="button" className="text-link" onClick={() => void voiceApi.unloadModel()}>
                Liberar GPU
              </button>
            )}
          </div>
        </div>
      </details>
      {lastSample && (
        <div className="voice-test-note" role="status">
          Último dictado: «{lastSample}»
        </div>
      )}

      <footer className="dialog-actions voice-foot-actions">
        {status?.modelInstalled ? (
          <button
            type="button"
            className="button subtle"
            disabled={!enabled || status.isTranscribing || !ready || mic !== 'ready'}
            onClick={() => {
              setError('');
              if (!desktop) {
                setLastSample('Prueba de dictado simulado');
                return;
              }
              void voiceApi
                .triggerDictation()
                .catch((e) => setError(e instanceof Error ? e.message : String(e)));
            }}
          >
            {status.isRecording ? (
              <>
                <Square size={14} /> Detener prueba
              </>
            ) : status.isTranscribing ? (
              'Transcribiendo…'
            ) : (
              <>
                <Mic size={15} /> Probar dictado
              </>
            )}
          </button>
        ) : (
          <span />
        )}
        <DialogDismiss className={status?.modelInstalled ? 'button primary' : 'button subtle'}>
          Listo
        </DialogDismiss>
      </footer>
    </div>
  );
}
