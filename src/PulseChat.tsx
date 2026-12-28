import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowUpRight, Clock3, Keyboard, Mic, Square } from 'lucide-react';
import { agentsApi } from './agentsApi';
import { useProfile } from './localProfile';
import { Dialog } from './Dialog';
import { HomeReply, PulsoReply } from './PulsoReply';
import { PulseDevice, type PulseReaction } from './pulse/PulseDevice';
import type { PulseMode } from './pulse/pulseFace';
import type { AnswerQuestion, PulseChatSession } from './usePulseChatSession';
import type { usePulseDictation } from './usePulseDictation';

interface ChatProps<Action> {
  paused: boolean;
  listening?: boolean;
  session: PulseChatSession<Action>;
  onAnswer: AnswerQuestion<Action>;
  onAction: (action: Action) => void;
  onInteractionSound?: (cue: 'open' | 'send') => void;
  onReplySound?: () => void;
  voice?: ReturnType<typeof usePulseDictation>;
}

const modeLabels: Record<PulseMode, string> = {
  idle: 'En reposo',
  attentive: 'Atento',
  thinking: 'Pensando',
  replying: 'Respondiendo',
  listening: 'Escuchando',
};

export function PulseChat<Action extends { label: string }>({
  paused,
  listening = false,
  session,
  onAnswer,
  onAction,
  onInteractionSound,
  onReplySound,
  voice,
}: ChatProps<Action>) {
  const titleId = useId();
  const profile = useProfile();
  const name = profile?.options.name;
  const suggestions = [
    '¿Qué vence hoy?',
    'Retomar checklist',
    profile?.device.agents && agentsApi.hasLiveSource()
      ? '¿Qué hacen mis agentes?'
      : '¿Qué proyectos tengo activos?',
  ];
  const composerId = useId();
  const { draft, setDraft, turns } = session;
  const [focused, setFocused] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [reaction, setReaction] = useState<{ kind: PulseReaction }>();
  const [history, setHistory] = useState(false);
  const [writerOpen, setWriterOpen] = useState(() => Boolean(draft));
  const [showVoiceHint, setShowVoiceHint] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const mounted = useRef(false);
  const replyTimer = useRef<number | undefined>(undefined);
  const replySound = useRef(onReplySound);
  useEffect(() => {
    replySound.current = onReplySound;
  }, [onReplySound]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(replyTimer.current);
    };
  }, []);
  useLayoutEffect(() => {
    if (follow.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history, turns]);
  const transcription = voice?.transcription;
  useEffect(() => {
    if (transcription) setWriterOpen(true);
  }, [transcription]);

  const recording = voice?.phase === 'listening';
  const processing = voice?.phase === 'working' || voice?.phase === 'starting';
  const mode: PulseMode =
    listening || recording
      ? 'listening'
      : turns.some((turn) => !turn.reply) || voice?.phase === 'working'
        ? 'thinking'
        : speaking
          ? 'replying'
          : focused
            ? 'attentive'
            : 'idle';

  useLayoutEffect(() => {
    if (voice && writerOpen && !recording && !processing) input.current?.focus({ preventScroll: true });
  }, [Boolean(voice), writerOpen, recording, processing, transcription]);

  function focusMessage() {
    const field = input.current;
    if (!field) return;
    field.focus({ preventScroll: true });
    const box = field.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight)
      field.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  function wake() {
    if (processing) return;
    if (voice?.available) {
      void voice.toggle();
      return;
    }
    onInteractionSound?.('open');
    if (voice) {
      setWriterOpen(true);
      setShowVoiceHint(true);
    }
    focusMessage();
  }

  function submit(text: string) {
    const question = text.trim();
    if (!question) return;
    voice?.clearError();
    if (voice) setWriterOpen(false);
    setShowVoiceHint(false);
    follow.current = true;
    setSpeaking(false);
    setReaction({ kind: 'sent' });
    window.clearTimeout(replyTimer.current);
    onInteractionSound?.('send');
    void session.send(question, onAnswer, paused, () => {
      if (!mounted.current) return;
      replySound.current?.();
      setReaction({ kind: 'reply' });
      setSpeaking(true);
      window.clearTimeout(replyTimer.current);
      replyTimer.current = window.setTimeout(() => setSpeaking(false), 1300);
    });
  }

  const composer = (
    <form
      id={composerId}
      className="pl-compose"
      onSubmit={(event) => {
        event.preventDefault();
        if (!recording && !processing) submit(draft);
      }}
    >
      <input
        ref={input}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        aria-label="Mensaje para Pulso"
        maxLength={500}
        autoComplete="off"
        placeholder="Preguntale a Pulso o anotá una tarea…"
      />
      <button
        type="submit"
        disabled={!draft.trim() || recording || processing}
        aria-label="Enviar mensaje"
        title="Enviar mensaje"
      >
        <ArrowUp size={18} />
      </button>
    </form>
  );
  const transcript = (
    <div
      ref={log}
      className="pl-transcript"
      role="log"
      aria-label="Conversación con Pulso"
      aria-live="polite"
      aria-relevant="additions text"
      onScroll={(e) => {
        const box = e.currentTarget;
        follow.current = box.scrollHeight - box.clientHeight - box.scrollTop < 32;
      }}
    >
      {!turns.length && (
        <p className="pl-greeting">
          <span className="pl-glyph pl-eyes" aria-hidden="true">
            <i />
            <i />
          </span>
          {name ? 'Hola, ' + name + '.' : 'Hola.'} ¿Qué querés revisar hoy?
        </p>
      )}
      {turns.map(({ id, question, reply }) => {
        const action = reply?.action;
        return (
          <div key={id} className="pl-turn">
            <p className="pl-user">
              <span>Vos</span>
              {question}
            </p>
            {reply ? (
              <div className="pl-reply">
                <span>Pulso</span>
                <PulsoReply text={reply.text} />
                {action && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistory(false);
                      onAction(action);
                    }}
                  >
                    {action.label}
                    <ArrowUpRight size={13} />
                  </button>
                )}
              </div>
            ) : (
              <div className="pl-reply pl-typing">
                <span>Pulso</span>
                <i />
                <i />
                <i />
                <span className="pl-sr">Pensando</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
  const stage = (
    <div className="pl-stage" data-listening={Boolean(listening || recording)} data-replying={speaking}>
      <PulseDevice
        mode={mode}
        paused={paused}
        reaction={reaction}
        dictationId={voice?.dictationId}
        onWake={wake}
      />
    </div>
  );

  if (voice) {
    const last = turns.at(-1);
    const actionLabel = recording
      ? 'Terminar dictado'
      : processing
        ? voice.phase === 'starting'
          ? 'Activando micrófono…'
          : 'Transcribiendo…'
        : 'Hablar con Pulso';
    const message = voice.error || (showVoiceHint ? 'El dictado está disponible en la app de Windows.' : '');
    return (
      <>
        {stage}
        <section className="ph-conversation" aria-label="Conversación">
          <div className="ph-chat-actions">
            <button
              type="button"
              className="ph-talk"
              aria-pressed={recording}
              disabled={processing}
              onClick={wake}
            >
              {recording ? <Square size={13} /> : <Mic size={16} />}
              {actionLabel}
            </button>
            <button
              type="button"
              className="ph-history icon-button"
              aria-label="Escribir a Pulso"
              title="Escribir a Pulso"
              disabled={recording || processing}
              aria-expanded={writerOpen}
              aria-controls={writerOpen ? composerId : undefined}
              onClick={() => setWriterOpen((open) => !open)}
            >
              <Keyboard size={17} />
            </button>
            <button
              type="button"
              className="ph-history icon-button"
              aria-label="Ver historial de conversación"
              title="Historial"
              onClick={() => setHistory(true)}
            >
              <Clock3 size={17} />
            </button>
          </div>
          <div className="ph-chat-slot">
            {writerOpen && !recording && !processing && composer}
            <div className="ph-chat-feedback" aria-live="polite">
              {message ? (
                <p role={voice.error ? 'alert' : undefined}>{message}</p>
              ) : recording ? (
                <p className="ph-listening">
                  <span aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  Escuchando…
                </p>
              ) : processing ? (
                <p>{actionLabel}</p>
              ) : last ? (
                <HomeReply key={last.id} text={last.reply?.text ?? 'Pensando…'} />
              ) : (
                !writerOpen && <p>Tocá a Pulso para hablar.</p>
              )}
            </div>
          </div>
        </section>
        {history && (
          <Dialog title="Conversación con Pulso" onClose={() => setHistory(false)}>
            <div className="ph-transcript-dialog">{transcript}</div>
          </Dialog>
        )}
      </>
    );
  }

  return (
    <>
      {stage}
      <section className="pl-chat" aria-labelledby={titleId}>
        <div className="pl-chat-head">
          <h2 id={titleId}>Conversación</h2>
          <span className="pl-mode" data-mode={mode}>
            <i />
            {modeLabels[mode]}
          </span>
        </div>
        {composer}
        <div className="pl-suggestions" role="group" aria-label="Consultas rápidas">
          {suggestions.map((question) => (
            <button type="button" key={question} onClick={() => submit(question)}>
              {question}
              <ArrowUpRight size={11} />
            </button>
          ))}
        </div>
        {transcript}
      </section>
    </>
  );
}
