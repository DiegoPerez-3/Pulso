import { useCallback, useEffect, useRef, useState } from 'react';
import { desktop } from './storage';
import { webDemo } from './pulsoAgentApi';
import { voiceApi } from './voiceApi';

type Phase = 'idle' | 'starting' | 'listening' | 'working';
type Attempt = {
  id: string;
  phase: Exclude<Phase, 'idle'>;
  stopRequested?: boolean;
  unlisten?: () => void;
};

export function usePulseDictation(onTranscript: (text: string) => void, onSettings: () => void) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState('');
  const [transcription, setTranscription] = useState(0);
  const attempt = useRef<Attempt | null>(null);
  const transcript = useRef(onTranscript);
  transcript.current = onTranscript;

  const release = useCallback(() => {
    const current = attempt.current;
    if (!current) return;
    attempt.current = null;
    current.unlisten?.();
    void voiceApi.cancelPulseDictation(current.id).catch(() => {});
  }, []);
  useEffect(() => release, [release]);
  const cancel = useCallback(() => {
    release();
    setPhase('idle');
    setError('');
  }, [release]);

  function settle(current: Attempt, errorMessage = '') {
    if (attempt.current !== current) return false;
    attempt.current = null;
    current.unlisten?.();
    setError(errorMessage);
    setPhase('idle');
    return true;
  }

  async function finish(current: Attempt) {
    current.phase = 'working';
    setPhase('working');
    try {
      await voiceApi.setPulseDictation(current.id, true);
    } catch (problem) {
      settle(current, String(problem));
    }
  }

  async function toggle() {
    if (webDemo) {
      const stop = phase === 'listening';
      setPhase(stop ? 'idle' : 'listening');
      if (stop) transcript.current('¿Qué vence hoy?');
      return;
    }
    if (!desktop) return;
    const active = attempt.current;
    if (active) {
      if (active.phase === 'starting') active.stopRequested = true;
      if (active.phase === 'listening') await finish(active);
      return;
    }

    const current: Attempt = { id: crypto.randomUUID(), phase: 'starting' };
    attempt.current = current;
    setError('');
    setPhase('starting');
    try {
      const voice = await voiceApi.status();
      if (attempt.current !== current) return;
      if (!voice.settings.enabled || !voice.modelInstalled || !voice.runtimeAvailable) {
        settle(current);
        onSettings();
        return;
      }
      const unlisten = await voiceApi.onPulseDictationResult((result) => {
        if (result.id === current.id && settle(current, result.error ?? '') && result.text) {
          transcript.current(result.text);
          setTranscription((count) => count + 1);
        }
      });
      if (attempt.current !== current) {
        unlisten();
        return;
      }
      current.unlisten = unlisten;
      await voiceApi.setPulseDictation(current.id, false);
      if (attempt.current !== current) {
        await voiceApi.cancelPulseDictation(current.id);
      } else if (current.stopRequested) {
        await finish(current);
      } else {
        current.phase = 'listening';
        setPhase('listening');
      }
    } catch (problem) {
      settle(current, String(problem));
    }
  }

  const dictationId = phase === 'listening' ? attempt.current?.id : undefined;
  return {
    available: desktop,
    phase,
    error,
    transcription,
    dictationId,
    toggle,
    cancel,
    clearError: () => setError(''),
  };
}
