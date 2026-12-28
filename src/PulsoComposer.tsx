import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { ArrowUp, Mic, Square } from 'lucide-react';
import { PulsoContext, type ChatContext } from './PulsoContext';
import { useMentions } from './PulsoMentions';
import { PulsoQuotes } from './PulsoQuotes';
import './pulso-productivity.css';
import { AnimatePresence, motion } from 'motion/react';
import type { useAttachmentDraft } from './PulsoAttachments';
import type { usePulseDictation } from './usePulseDictation';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { webDemo } from './pulsoAgentApi';
import './pulso-composer.css';

const prompts = [
  'Preguntale algo a Pulso…',
  '¿Qué vence esta semana?',
  '¿Qué proyectos tengo activos?',
  '¿Por dónde empiezo hoy?',
];

function PromptHint({ fixed, reduced }: { fixed?: string; reduced: boolean }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (fixed || reduced) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % prompts.length), 3600);
    return () => window.clearInterval(timer);
  }, [fixed, reduced]);
  const hint = fixed || prompts[reduced ? 0 : index];
  return (
    <AnimatePresence>
      <motion.span
        className="pa-prompt-hint"
        aria-hidden="true"
        key={hint}
        initial={reduced ? false : { opacity: 0, y: 5, filter: 'blur(2px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        exit={{ opacity: 0, y: -5, filter: 'blur(2px)' }}
        transition={{ duration: reduced ? 0 : 0.22, ease: 'easeOut' }}
      >
        {hint}
      </motion.span>
    </AnimatePresence>
  );
}

type Props = {
  context: ChatContext;
  onPrevious: () => void;
  sending: boolean;
  input: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  sent: number;
  ready: boolean;
  busy: boolean;
  voice: ReturnType<typeof usePulseDictation>;
  attachments: ReturnType<typeof useAttachmentDraft>;
  onSubmit: (event?: FormEvent) => void;
  onStop: () => void;
};

export function PulsoComposer({
  input,
  draft,
  sent,
  ready,
  busy,
  voice,
  attachments,
  onSubmit,
  onStop,
  context,
  onPrevious,
  sending,
}: Props) {
  const reduced = useReducedMotionPreference();
  const previous = useRef({ sent, draft });
  const mentions = useMentions(input, context, attachments);
  const { quotes } = attachments.references;
  const [leaving, setLeaving] = useState('');
  const listening = voice.phase === 'listening';
  const dictationLabel = listening ? 'Terminar dictado' : 'Dictar mensaje';
  const dictationStatus =
    voice.error ||
    {
      idle: '',
      starting: 'Activando micrófono…',
      listening: webDemo ? 'Dictado de prueba · sin micrófono' : 'Escuchando…',
      working: 'Transcribiendo…',
    }[voice.phase];
  const canSend =
    ready &&
    !sending &&
    !context.missing &&
    !context.missingExtra &&
    !mentions.missing &&
    !attachments.reading &&
    (!!draft.trim() || !!attachments.files.length);

  // Only lift the text once Pulso has accepted it. A newer draft always wins.
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { sent, draft };
    if (draft || reduced) {
      setLeaving('');
      return;
    }
    if (last.sent === sent || !last.draft) return;
    setLeaving(last.draft.split('\n', 1)[0].slice(0, 160));
    const timer = window.setTimeout(() => setLeaving(''), 310);
    return () => window.clearTimeout(timer);
  }, [sent, draft, reduced]);

  const hint = busy
    ? 'Escribí tu próximo mensaje…'
    : attachments.files.length
      ? '¿Qué querés hacer con los archivos?'
      : context.active
        ? 'Preguntá sobre este contexto…'
        : undefined;
  function cancel() {
    if (attachments.reading || sending) return;
    voice.cancel();
    attachments.finishEdit();
    input.current?.focus({ preventScroll: true });
  }
  return (
    <form
      className="pa-composer"
      data-editing={!!attachments.edit}
      onSubmit={onSubmit}
      onPaste={attachments.onPaste}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          attachments.edit
        ) {
          event.preventDefault();
          cancel();
        }
      }}
    >
      <PulsoContext context={context} focus={() => input.current?.focus({ preventScroll: true })} />
      {mentions.picker}
      {mentions.warning}
      <PulsoQuotes
        key={attachments.edit?.id ?? 'draft'}
        items={quotes}
        disabled={sending}
        remove={(i) =>
          attachments.setReferences((prev) => ({ ...prev, quotes: prev.quotes.filter((_, j) => j !== i) }))
        }
      />
      {attachments.edit?.warning && (
        <div className="pa-context-warning" role="alert">
          {attachments.edit.warning}
        </div>
      )}
      {attachments.tray}
      <div className="pa-prompt-field">
        {mentions.overlay}
        <textarea
          ref={input}
          aria-label="Mensaje a Pulso"
          rows={1}
          maxLength={12000}
          value={draft}
          readOnly={sending && !!attachments.edit}
          aria-controls={mentions.controls}
          aria-activedescendant={mentions.active}
          aria-autocomplete="list"
          onScroll={mentions.sync}
          onBlur={(e) => {
            if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest('.pa-mention-menu')))
              mentions.close();
          }}
          onClick={mentions.close}
          onKeyDown={(event) => {
            if (mentions.key(event)) return;
            if (
              event.key === 'ArrowUp' &&
              !draft &&
              !quotes.length &&
              !attachments.files.length &&
              !attachments.edit &&
              !event.nativeEvent.isComposing &&
              !event.repeat &&
              !event.ctrlKey &&
              !event.altKey &&
              !event.shiftKey &&
              !event.metaKey &&
              ready &&
              !sending &&
              !busy &&
              !attachments.reading
            ) {
              event.preventDefault();
              onPrevious();
              return;
            }
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!event.repeat) onSubmit();
          }}
          onChange={(event) => mentions.change(event.target, event.nativeEvent)}
        />
        {!draft && !leaving && <PromptHint fixed={listening ? prompts[0] : hint} reduced={reduced} />}
        {!draft && leaving && (
          <span className="pa-prompt-lift" aria-hidden="true">
            {leaving.split(/(\s+)/).map((word, i) => (
              <span key={i} style={{ animationDelay: Math.min(90, i * 7) + 'ms' }}>
                {word}
              </span>
            ))}
          </span>
        )}
      </div>
      <div className="pa-compose-actions">
        {attachments.pick}
        <button
          type="button"
          className="icon-button"
          title={dictationLabel}
          aria-label={dictationLabel}
          aria-pressed={listening}
          disabled={voice.phase === 'working'}
          onClick={() => void voice.toggle()}
        >
          {listening ? <Square size={14} fill="currentColor" /> : <Mic size={18} />}
        </button>
        {dictationStatus && (
          <span
            className={voice.error ? 'pa-error' : 'pa-dictation-status'}
            role={voice.error ? 'alert' : 'status'}
          >
            {dictationStatus}
          </span>
        )}
        {attachments.edit && (
          <button
            type="button"
            className="pa-edit-cancel"
            onClick={cancel}
            disabled={attachments.reading || sending}
          >
            Cancelar
          </button>
        )}
        {busy ? (
          <button
            key="stop"
            type="button"
            className="pa-send pa-stop"
            aria-label="Detener"
            title="Detener respuesta"
            onClick={() => {
              onStop();
              input.current?.focus({ preventScroll: true });
            }}
          >
            <Square size={12} fill="currentColor" aria-hidden="true" />
          </button>
        ) : (
          <button
            key="send"
            type="submit"
            className="pa-send"
            disabled={!canSend}
            aria-label="Enviar mensaje"
            title="Enviar mensaje (Enter)"
          >
            {attachments.edit ? 'Enviar' : <ArrowUp size={18} strokeWidth={2.4} aria-hidden="true" />}
          </button>
        )}
      </div>
    </form>
  );
}
