import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { X } from 'lucide-react';
import './RecordingOverlay.css';

type OverlayState = 'recording' | 'streaming' | 'transcribing' | 'processing';
type OverlayPosition = 'top' | 'bottom';

type ShowPayload =
  | OverlayState
  | {
      state: OverlayState;
      position?: OverlayPosition;
    };

type StreamTextPayload = {
  committed: string;
  tentative: string;
};

type StreamPhasePayload = {
  phase: 'listening' | 'working';
  kind?: 'transcribing' | 'polishing';
};

const WAVE_BARS = 9;

function initialPreviewState() {
  const params = new URLSearchParams(window.location.search);
  const preview = params.get('preview');
  const pos: OverlayPosition = params.get('position') === 'top' ? 'top' : 'bottom';
  if (!preview) return null;
  return {
    state: (preview === 'working' ? 'transcribing' : 'streaming') as OverlayState,
    position: pos,
    streamText:
      preview === 'streaming'
        ? { committed: 'Dictando nota rápida para', tentative: 'el cierre del día' }
        : { committed: '', tentative: '' },
    levels:
      preview === 'streaming'
        ? [0.22, 0.55, 0.85, 0.45, 0.92, 0.6, 0.35, 0.72, 0.3]
        : Array(WAVE_BARS).fill(0.15),
  };
}

export default function RecordingOverlay() {
  const [preview] = useState(initialPreviewState);
  const [isVisible, setIsVisible] = useState(Boolean(preview));
  const [state, setState] = useState<OverlayState>(preview?.state ?? 'streaming');
  const [levels, setLevels] = useState<number[]>(
    preview?.levels ?? Array(WAVE_BARS).fill(0)
  );
  const [streamText, setStreamText] = useState<StreamTextPayload>(
    preview?.streamText ?? { committed: '', tentative: '' }
  );
  const [phase, setPhase] = useState<'listening' | 'working'>('listening');
  const [workKind, setWorkKind] = useState<'transcribing' | 'polishing'>('transcribing');
  const [elapsed, setElapsed] = useState(0);
  const [session, setSession] = useState(0);
  const [position, setPosition] = useState<OverlayPosition>(preview?.position ?? 'bottom');
  const [overflowing, setOverflowing] = useState(false);

  const smoothedRef = useRef<number[]>(Array(16).fill(0));
  const capRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const unlisteners: Array<() => void> = [];

    const setup = async () => {
      unlisteners.push(
        await listen<ShowPayload>('show-overlay', (event) => {
          if (!active) return;
          const payload = event.payload;
          const nextState = typeof payload === 'string' ? payload : payload.state;
          if (typeof payload !== 'string') {
            if (payload.position) setPosition(payload.position);
          }
          setState(nextState);
          if (nextState === 'recording' || nextState === 'streaming') {
            setStreamText({ committed: '', tentative: '' });
          }
          if (nextState === 'streaming') {
            setPhase('listening');
            setWorkKind('transcribing');
            setElapsed(0);
            setSession((s) => s + 1);
          }
          setIsVisible(true);
        })
      );

      unlisteners.push(
        await listen('hide-overlay', () => {
          if (active) setIsVisible(false);
        })
      );

      unlisteners.push(
        await listen<number[]>('mic-level', (event) => {
          if (!active) return;
          const raw = event.payload;
          const smoothed = smoothedRef.current.map((prev, i) => {
            const target = raw[i] || 0;
            return prev * 0.65 + target * 0.35;
          });
          smoothedRef.current = smoothed;
          setLevels(smoothed.slice(0, WAVE_BARS));
        })
      );

      unlisteners.push(
        await listen<StreamTextPayload>('stream-text', (event) => {
          if (active) setStreamText(event.payload);
        })
      );

      unlisteners.push(
        await listen<StreamPhasePayload>('stream-phase', (event) => {
          if (!active) return;
          setPhase(event.payload.phase);
          if (event.payload.kind) setWorkKind(event.payload.kind);
        })
      );
    };

    void setup();
    return () => {
      active = false;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (state !== 'streaming' || !isVisible) return;
    const id = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(id);
  }, [state, isVisible]);

  useLayoutEffect(() => {
    const el = capRef.current;
    if (!el) return;
    setOverflowing(el.scrollHeight > el.clientHeight + 1);
    if (pinnedRef.current) el.scrollTop = el.scrollHeight;
  }, [streamText]);

  useEffect(() => {
    pinnedRef.current = true;
    setOverflowing(false);
  }, [session]);

  const handleStreamScroll = () => {
    const el = capRef.current;
    if (!el) return;
    pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 16;
  };

  const handleCancel = () => {
    if (isTauri()) {
      void invoke('cancel_voice_recording').catch(() => {});
    } else {
      setIsVisible(false);
    }
  };

  const fmtTime = (s: number) =>
    `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const waveform = (
    <div className="swave" aria-hidden="true">
      {levels.map((v, i) => (
        <i
          key={i}
          style={{
            height: `${Math.max(3, Math.min(18, 3 + Math.pow(v, 0.7) * 15))}px`,
          }}
        />
      ))}
    </div>
  );

  const cancelBtn = (
    <button
      type="button"
      className="sx"
      aria-label="Cancelar dictado"
      onClick={handleCancel}
    >
      <X size={11} strokeWidth={2.2} />
    </button>
  );

  const listeningRow = (showTimer: boolean) => (
    <div className="sbase">
      <div className="sbase-l">
        <span className="sdot" />
      </div>
      {waveform}
      <div className="sbase-r">
        {showTimer && <span className="stimer">{fmtTime(elapsed)}</span>}
        {cancelBtn}
      </div>
    </div>
  );

  const workingRow = (label: string) => (
    <div className="sbase">
      <div className="sbase-l">
        <span className="sspinner" />
      </div>
      <span className="swork-label">{label}</span>
      <div className="sbase-r">{cancelBtn}</div>
    </div>
  );

  if (state === 'streaming') {
    const hasText =
      streamText.committed.length > 0 || streamText.tentative.length > 0;
    const working = phase === 'working';
    const open = hasText;
    const collapsed = working && !hasText;

    return (
      <div className={`ov-stage ${position}`}>
        <div
          key={session}
          data-state={state}
          className={`scard ${open ? 'open' : ''} ${collapsed ? 'working' : ''} ${
            isVisible ? '' : 'leaving'
          }`}
        >
          <div className="stext">
            <div className="stext-clip">
              <div
                className={`stext-cap ${overflowing ? 'overflowing' : ''}`}
                ref={capRef}
                onScroll={handleStreamScroll}
              >
                <p>
                  <span className="committed">
                    {streamText.committed ? streamText.committed + ' ' : ''}
                  </span>
                  <span className="tentative">{streamText.tentative}</span>
                  {!working && <span className="scaret" />}
                </p>
              </div>
            </div>
          </div>
          {working
            ? workingRow(workKind === 'polishing' ? 'Procesando…' : 'Transcribiendo…')
            : listeningRow(open)}
        </div>
      </div>
    );
  }

  const working = state === 'transcribing' || state === 'processing';
  const workLabel = state === 'processing' ? 'Procesando…' : 'Transcribiendo…';

  return (
    <div className={`ov-stage ${position} ov-fade ${isVisible ? 'show' : ''}`}>
      <div
        data-state={state}
        className={`scard compact ${working && isVisible ? 'cworking' : ''}`}
      >
        {working ? workingRow(workLabel) : listeningRow(false)}
      </div>
    </div>
  );
}
