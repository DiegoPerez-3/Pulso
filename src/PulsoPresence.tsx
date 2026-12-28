import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, History, Minus, PanelLeftOpen, PanelsTopLeft } from 'lucide-react';
import { PulseDevice, type PulseReaction } from './pulse/PulseDevice';
import type { PulseExpression } from './pulse/pulseFace';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { webDemo } from './pulsoAgentApi';
import type { Presence } from './useWorkspacePresence';
import type { useAttachmentDrop } from './PulsoAttachments';
import './pulso-presence.css';

type Props = {
  workspace: Presence;
  dropEvents: ReturnType<typeof useAttachmentDrop>['events'];
  mode: PulseExpression;
  reaction?: { kind: PulseReaction };
  dictationId?: string;
  busy: boolean;
  review: boolean;
  failed: boolean;
  input: RefObject<HTMLTextAreaElement | null>;
  root: RefObject<HTMLElement | null>;
  onHistory: () => void;
  onContinue: () => void;
  children: ReactNode;
};

function blocked() {
  return !!document.querySelector(
    'dialog[open], #root[inert], [role=listbox], [role=menu], .wk-menu, :popover-open'
  );
}

function rememberField() {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || !el.closest('#workspace')) return;
  const selection =
    el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
      ? { start: el.selectionStart, end: el.selectionEnd, direction: el.selectionDirection }
      : undefined;
  return () => {
    if (!el.isConnected || blocked()) return;
    el.focus({ preventScroll: true });
    if (selection?.start != null && (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) {
      el.setSelectionRange(selection.start, selection.end, selection.direction ?? 'none');
    }
  };
}

export function PulsoPresence({
  workspace,
  dropEvents,
  busy,
  review,
  failed,
  input,
  root,
  mode,
  reaction,
  dictationId,
  onHistory,
  onContinue,
  children,
}: Props) {
  const { expanded, keyboard, request, route, close, open, sidebar, origin } = workspace;
  const switchLabel = sidebar ? 'Mostrar como flotante' : 'Mostrar como barra lateral';
  const reduced = useReducedMotionPreference();
  const [hover, setHover] = useState(false);
  const [writing, setWriting] = useState(false);
  const [unread, setUnread] = useState(false);
  const [peek, setPeek] = useState(false);
  const previous = useRef({ busy, review });
  const restore = useRef<(() => void) | undefined>(undefined);
  const face = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  const previousPosition = useRef<'dock' | 'sidebar' | 'floating'>('dock');
  const [smile, setSmile] = useState(false);
  const [typing, setTyping] = useState(0);
  const returnFromStop = useRef(false);
  useEffect(() => {
    const finished = previous.current.busy && !busy;
    const pending = review && !previous.current.review;
    previous.current = { busy, review };
    if (expanded) {
      setUnread(false);
      setPeek(false);
    }
    if (finished && !failed && !review && reaction?.kind !== 'error') setSmile(true);
    if (!expanded && (finished || pending)) {
      setUnread(true);
      setPeek(true);
    }
  }, [expanded, busy, review, failed, reaction]);
  useEffect(() => {
    if (!smile) return;
    const timer = window.setTimeout(() => setSmile(false), 2100);
    return () => clearTimeout(timer);
  }, [smile]);
  useEffect(() => {
    if (!peek) return;
    const timer = window.setTimeout(() => setPeek(false), 3800);
    return () => clearTimeout(timer);
  }, [peek]);
  useEffect(() => {
    if (!typing) return;
    setWriting(true);
    const timer = window.setTimeout(() => setWriting(false), 650);
    return () => clearTimeout(timer);
  }, [typing]);

  function launch(byKey: boolean) {
    restore.current = rememberField();
    open({}, byKey);
  }
  function minimize(byKey: boolean) {
    close(byKey);
    const back = restore.current;
    restore.current = undefined;
    if (document.activeElement?.closest('#workspace')) return;
    if (back) back();
    else face.current?.querySelector('button')?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    restore.current = undefined;
  }, [route]);
  useEffect(() => {
    if (!expanded || sidebar) return;
    // The floating conversation is non-modal. Let Tab return to the workspace,
    // then measure the focused control after the browser has scrolled it into view.
    let frame = 0;
    function reveal(event: FocusEvent) {
      cancelAnimationFrame(frame);
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.closest('#workspace') || target.closest('dialog'))
        return;
      frame = requestAnimationFrame(() => {
        const panel = root.current;
        if (!panel || document.activeElement !== target || !target.matches(':focus-visible')) return;
        const a = target.getBoundingClientRect();
        const b = panel.getBoundingClientRect();
        if (
          a.width &&
          a.height &&
          a.bottom > b.top &&
          a.top < b.bottom &&
          a.right > b.left &&
          a.left < b.right
        ) {
          restore.current = undefined;
          close(true);
        }
      });
    }
    document.addEventListener('focusin', reveal);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('focusin', reveal);
    };
  }, [expanded, sidebar, close, root]);
  useLayoutEffect(() => {
    if (!request || !expanded) return;
    if (request.blockId || request.date) {
      const origin = request.blockId
        ? document.getElementById('text-' + request.blockId)
        : document.querySelector<HTMLElement>('.due-day[data-date="' + request.date + '"]');
      restore.current = () => origin?.focus({ preventScroll: true });
    }
    const id = requestAnimationFrame(() => {
      if (blocked()) return;
      const stop = root.current?.querySelector<HTMLButtonElement>('.pa-stop');
      returnFromStop.current = !!stop;
      (stop ?? input.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [request, expanded, input, root]);
  useLayoutEffect(() => {
    if (!expanded) {
      returnFromStop.current = false;
      return;
    }
    if (busy && input.current === document.activeElement) {
      returnFromStop.current = true;
      root.current?.querySelector<HTMLButtonElement>('.pa-stop')?.focus({ preventScroll: true });
    } else if (!busy && returnFromStop.current) {
      returnFromStop.current = false;
      // The stop button just unmounted. Leave focus alone if the user resumed editing.
      if (document.activeElement !== document.body || blocked()) return;
      const action = review && root.current?.querySelector<HTMLElement>('.pa-entry:has(.pa-buttons)');
      (action || input.current)?.focus({ preventScroll: true });
    }
  }, [busy, expanded, input, review, root]);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.isComposing || blocked()) return;
      const toggle = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyP';
      if (
        !toggle &&
        !(
          e.key === 'Escape' &&
          expanded &&
          (!sidebar ||
            root.current?.contains(document.activeElement) ||
            face.current?.contains(document.activeElement))
        )
      )
        return;
      e.preventDefault();
      if (expanded) minimize(true);
      else launch(true);
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [expanded, open, close, sidebar, root]);

  // A single animated device travels between the navigation column and the composer.
  useLayoutEffect(() => {
    const node = face.current!;
    const destination = expanded ? head.current! : dock.current!;
    const before = node.getBoundingClientRect();
    const position = expanded ? (sidebar ? 'sidebar' : 'floating') : 'dock';
    const moved = previousPosition.current !== position;
    previousPosition.current = position;
    function place() {
      // Use layout coordinates during the panel's scale-in animation.
      const panel = expanded ? root.current : null;
      const left = destination.offsetLeft + (panel ? panel.offsetLeft + panel.clientLeft : 0);
      const top = destination.offsetTop + (panel ? panel.offsetTop + panel.clientTop : 0);
      node.style.transform =
        'translate3d(' + left + 'px,' + top + 'px,0) scale(' + destination.offsetWidth / 60 + ')';
    }
    place();
    let travel: Animation | undefined;
    if (moved && !reduced && !keyboard) {
      travel = node.animate(
        [
          {
            transform:
              'translate3d(' + before.x + 'px,' + before.y + 'px,0) scale(' + before.width / 60 + ')',
          },
          { transform: node.style.transform },
        ],
        { duration: 285, easing: 'cubic-bezier(.36,.06,.15,1)' }
      );
    }
    const observer = new ResizeObserver(place);
    observer.observe(destination);
    if (expanded && root.current) observer.observe(root.current);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      travel?.cancel();
      window.removeEventListener('resize', place);
    };
  }, [expanded, keyboard, reduced, root, sidebar]);

  const label = review
    ? 'Revisar acción'
    : mode === 'listening'
      ? 'Escuchando'
      : busy
        ? mode === 'replying'
          ? 'Respondiendo…'
          : 'Trabajando…'
        : failed
          ? 'Revisar error'
          : unread
            ? 'Respuesta lista'
            : 'Preguntale a Pulso';
  const badge = review ? 'review' : busy ? 'busy' : failed ? 'error' : unread ? 'ready' : undefined;
  const expression =
    mode !== 'idle'
      ? mode
      : expanded && writing
        ? 'writing'
        : failed
          ? 'uncertain'
          : smile || unread
            ? 'happy'
            : !expanded && hover
              ? 'curious'
              : 'idle';
  const immediate = reduced || keyboard;

  return (
    <>
      <div className="pf-dock" ref={dock} aria-hidden="true" />
      <div
        className="pf-device"
        {...(expanded && dropEvents)}
        ref={face}
        data-expanded={expanded}
        data-badge={!expanded ? badge : undefined}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        onPointerDown={(event) => {
          if (!expanded) event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          if (!event.repeat) expanded ? minimize(true) : launch(true);
        }}
      >
        <PulseDevice
          mode={expression}
          paused={reduced}
          reaction={reaction}
          simulateVoice={webDemo}
          dictationId={dictationId}
          label={expanded ? 'Minimizar conversación' : 'Preguntale a Pulso'}
          onWake={() => (expanded ? minimize(false) : launch(false))}
        />
        {!expanded && (
          <span className="pf-tip" data-visible={peek} aria-hidden="true">
            {label}
            {!badge && <kbd>Alt + P</kbd>}
          </span>
        )}
      </div>
      <span role="status" className="wk-visually-hidden">
        {!expanded && badge ? label : ''}
      </span>
      <div inert={!expanded} hidden={!expanded && (keyboard || reduced) && !sidebar}>
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.section
              key="conversation"
              ref={root}
              className="pa-agent pf-panel"
              {...dropEvents}
              data-sidebar={sidebar || undefined}
              data-keyboard={keyboard || undefined}
              aria-label={sidebar ? 'Barra lateral de Pulso' : 'Conversación flotante con Pulso'}
              initial={immediate || sidebar ? false : { opacity: 0 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: immediate || sidebar ? 0 : 8 }}
              transition={{
                duration: reduced ? 0 : sidebar ? 0.285 : keyboard ? 0 : 0.2,
                ease: sidebar ? 'linear' : [0.22, 0.8, 0.22, 1],
              }}
              onInput={(event) => {
                if (event.target === input.current) setTyping((n) => n + 1);
              }}
            >
              <header className="pf-top">
                <span className="pf-space" ref={head} />
                <div>
                  <strong>Pulso</strong>
                  <small title={origin?.label}>
                    {origin?.label
                      ? 'Desde ' + origin.label
                      : badge || mode === 'listening'
                        ? label
                        : webDemo
                          ? 'Demo local'
                          : 'Asistente personal'}
                  </small>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  onClick={workspace.toggleSidebar}
                  aria-label={switchLabel}
                  title={switchLabel}
                >
                  {sidebar ? <PanelsTopLeft size={16} /> : <PanelLeftOpen size={16} />}
                </button>
                <button
                  type="button"
                  className="icon-button"
                  onClick={onHistory}
                  title="Historial"
                  aria-label="Historial"
                >
                  <History size={16} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  onClick={onContinue}
                  title="Continuar en Inicio"
                  aria-label="Continuar en Inicio"
                >
                  <ArrowUpRight size={17} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  onClick={(e) => minimize(e.detail === 0)}
                  aria-label="Minimizar Pulso"
                  title="Minimizar · Esc"
                >
                  <Minus size={17} />
                </button>
              </header>
              {children}
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
