import { useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Play, Square } from 'lucide-react';
import { Select } from './Select';
import { desktopAction } from './pulsoAgentApi';
import { previewAudioMode, savePreviewAudioMode, type AudioMode } from './feedbackSound';

const modes = [
  { value: 'complete', label: 'Completo' },
  { value: 'alerts', label: 'Solo avisos' },
  { value: 'silent', label: 'Silencio' },
];

export function SoundModeField() {
  const [mode, setMode] = useState<AudioMode | undefined>(() => (isTauri() ? undefined : previewAudioMode()));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const update = (value: AudioMode) => {
      if (active) setMode(value);
    };
    const subscription = listen<AudioMode>('pulso-audio-mode', (e) => update(e.payload));
    void desktopAction('status')
      .then((prefs) => update(prefs.audioMode))
      .catch((reason) => {
        if (active) setError(String(reason));
      });
    return () => {
      active = false;
      void subscription.then((unlisten) => unlisten());
    };
  }, []);

  async function select(value: AudioMode) {
    setError('');
    setSaving(true);
    try {
      if (isTauri()) setMode((await desktopAction('audioMode', value)).audioMode);
      else {
        savePreviewAudioMode(value);
        setMode(value);
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      setSaving(false);
    }
  }

  const audio = useRef<HTMLAudioElement | null>(null);
  const [sample, setSample] = useState('');
  useEffect(
    () => () => {
      audio.current?.pause();
    },
    []
  );
  function preview(id: string) {
    setError('');
    audio.current?.pause();
    if (sample === id) {
      setSample('');
      return;
    }
    const player = new Audio(import.meta.env.BASE_URL + 'sounds/' + id + '.wav');
    audio.current = player;
    setSample(id);
    player.onended = () => {
      if (audio.current === player) setSample('');
    };
    void player.play().catch(() => {
      if (audio.current === player) {
        setSample('');
        setError('No se pudo reproducir la muestra.');
      }
    });
  }
  return (
    <div className="pa-sound-field">
      <div className="voice-row">
        <div className="voice-row-label">
          <strong>Sonidos</strong>
        </div>
        <div className="voice-select-box">
          <Select
            label="Modo de sonido"
            options={modes}
            value={mode ?? ''}
            disabled={!mode || saving}
            onValueChange={(value) => {
              audio.current?.pause();
              setSample('');
              void select(value as AudioMode);
            }}
          />
        </div>
      </div>
      <div className="ps-samples" role="group" aria-label="Escuchar muestras de Órbita">
        <span>Órbita</span>
        {[
          ['send', 'Envío'],
          ['reply', 'Respuesta'],
          ['pending', 'Aviso'],
        ].map(([id, label]) => (
          <button
            key={id}
            className="text-link"
            type="button"
            aria-pressed={sample === id}
            aria-label={(sample === id ? 'Detener ' : 'Escuchar ') + label}
            onClick={() => preview(id)}
          >
            {sample === id ? <Square size={12} /> : <Play size={12} />}
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="pa-error">
          {error}
        </p>
      )}
    </div>
  );
}
