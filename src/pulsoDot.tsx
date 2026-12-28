import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ArrowUpRight, MessageCircle } from 'lucide-react';
import { drawPulseFace, nextBlinkDelay } from './pulse/pulseFace';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { pulsoDemo } from './pulsoAgentApi';
import './pulso-windows.css';

function PulsoDot() {
  const point = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const [error, setError] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const name = pulsoDemo ? 'Pulso Pruebas' : 'Pulso';
  const reduced = useReducedMotionPreference();
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    let timer = 0;
    const started = performance.now();
    function paint() {
      const time = (performance.now() - started) / 1000;
      drawPulseFace(context!, { mode: 'idle', time, paused: reduced, gazeX: 0, gazeY: 0 });
      if (!reduced) timer = window.setTimeout(paint, Math.max(25, nextBlinkDelay(time)));
    }
    paint();
    return () => window.clearTimeout(timer);
  }, [reduced]);
  async function open() {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    if (!isTauri()) {
      window.location.href = '/pulso.html';
      return;
    }
    try {
      await invoke('pulso_desktop', { action: 'open' });
      setError(false);
    } catch {
      setError(true);
    }
  }
  return (
    <button
      className="pulso-floating-dot"
      aria-label={error ? `Reintentar abrir ${name}` : `Abrir ${name}`}
      title={error ? `No se pudo abrir ${name}. Volvé a intentar.` : `Abrir ${name} · arrastrá para mover`}
      onClick={() => void open()}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        point.current = { x: event.screenX, y: event.screenY };
        dragged.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = point.current;
        if (!start || dragged.current || Math.hypot(event.screenX - start.x, event.screenY - start.y) < 5)
          return;
        dragged.current = true;
        point.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
        if (isTauri())
          void getCurrentWindow()
            .startDragging()
            .catch(() => setError(true));
      }}
      onPointerUp={() => {
        point.current = null;
      }}
      onPointerCancel={() => {
        point.current = null;
      }}
    >
      <canvas ref={canvas} width={168} height={126} aria-hidden="true" />
      {pulsoDemo && (
        <span className="pulso-dot-edition" aria-hidden="true">
          P
        </span>
      )}
    </button>
  );
}
type Notice = { kind: 'reply' | 'pending' | 'error'; id?: number };
const noticeText = { reply: 'Pulso respondió', pending: 'Revisar acción', error: 'Pulso necesita atención' };

function PulsoNotice() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const sub = listen<Notice | null>('pulso-notice', (e) => {
      setError(false);
      setNotice(e.payload);
    });
    void sub.then(() => emit('pulso-notice-ready'));
    return () => {
      void sub.then((unlisten) => unlisten());
    };
  }, []);
  if (!notice) return null;
  return (
    <button
      type="button"
      className="pulso-desktop-notice"
      key={notice.id ?? notice.kind}
      onClick={() => void invoke('pulso_desktop', { action: 'reviewNotice' }).catch(() => setError(true))}
    >
      <MessageCircle size={15} aria-hidden="true" />
      <span>{error ? 'Reintentar abrir Pulso' : noticeText[notice.kind]}</span>
      <ArrowUpRight size={14} aria-hidden="true" />
    </button>
  );
}

const isNotice = isTauri() && getCurrentWindow().label === 'pulso-notice';
document.documentElement.className = isNotice ? 'pulso-notice-document' : 'pulso-dot-document';
createRoot(document.getElementById('root')!).render(isNotice ? <PulsoNotice /> : <PulsoDot />);
