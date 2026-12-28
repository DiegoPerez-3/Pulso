import { useEffect, useState } from 'react';
import { Check, Mic, X } from 'lucide-react';
import type { ShowcaseVoiceState } from '../types';

interface VoiceLivePillProps {
  voice: ShowcaseVoiceState;
  paused: boolean;
  onCommitAsTask: (text: string) => void;
  onStop: () => void;
}

export function VoiceLivePill({ voice, paused, onCommitAsTask, onStop }: VoiceLivePillProps) {
  const [elapsed, setElapsed] = useState(1);

  useEffect(() => {
    if (!voice.listening) {
      setElapsed(1);
      return;
    }
    const id = window.setInterval(() => {
      setElapsed((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [voice.listening]);

  if (!voice.listening) return null;

  const fullText = `${voice.committedText} ${voice.tentativeText}`.trim();
  const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const secs = String(elapsed % 60).padStart(2, '0');

  return (
    <aside
      className={`voice-pill${paused ? ' reduced' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Cápsula de dictado por voz activa"
    >
      <div className="voice-pill-left">
        <span className="voice-pill-mic" aria-hidden="true">
          <Mic size={14} />
        </span>
        <div className="voice-eq" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} style={{ animationDelay: `${i * 70}ms` }} />
          ))}
        </div>
        <span className="voice-timer">
          {mins}:{secs}
        </span>
      </div>

      <p className="voice-transcript">
        <span>{voice.committedText} </span>
        <em>{voice.tentativeText}</em>
      </p>

      <div className="voice-pill-actions">
        <button
          type="button"
          className="voice-pill-commit"
          onClick={() => onCommitAsTask(fullText)}
          title="Agregar transcripción como tarea"
        >
          <Check size={13} aria-hidden="true" />
          <span>Anotar tarea</span>
        </button>
        <button type="button" className="voice-pill-stop" onClick={onStop} aria-label="Detener dictado">
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
