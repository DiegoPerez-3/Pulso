import { useEffect, useRef } from 'react';
import { useAnimate } from 'motion/react';
import { listen } from '@tauri-apps/api/event';
import {
  drawPulseFace,
  eyePose,
  nextBlinkDelay,
  pulseFaceSize,
  type EyePose,
  type PulseExpression,
} from './pulseFace';
import './pulseHardware.css';

interface PulseDeviceProps {
  mode: PulseExpression;
  paused: boolean;
  onWake: () => void;
  label?: string;
  disabled?: boolean;
  dictationId?: string;
  simulateVoice?: boolean;
  reaction?: { kind: PulseReaction };
}

export type PulseReaction = 'sent' | 'reply' | 'saved' | 'error' | 'done';
const reactions = {
  sent: { scale: [1, 0.982, 1] },
  reply: { y: [0, -3, 0] },
  saved: { y: [0, 3, 0] },
  done: { y: [0, 5, 0], rotate: [0, 1.4, 0] },
  error: { x: [0, -2, 2, -2, 2, 0] },
} satisfies Record<PulseReaction, Record<string, number[]>>;

const front = new URL('./pulse-front.webp', import.meta.url).href;
const waveBars = Array.from({ length: 9 }, (_, index) => index);

type MicLevel = { id: string; levels: number[] };

function gazeOffset(point: number, center: number, viewport: number) {
  const offset = point - center;
  const range = offset < 0 ? center : viewport - center;
  return Math.max(-1, Math.min(1, offset / Math.max(1, range)));
}

export function PulseDevice({
  mode,
  paused,
  onWake,
  label = 'Despertar a Pulso',
  disabled,
  dictationId,
  reaction,
  simulateVoice,
}: PulseDeviceProps) {
  const [art, animate] = useAnimate<HTMLSpanElement>();
  const pictureRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const waveRef = useRef<HTMLSpanElement>(null);
  const latest = useRef({ mode, paused });
  const reacted = useRef<typeof reaction>(undefined);
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    if (!reaction || reacted.current === reaction) return;
    reacted.current = reaction;
    if (paused || !art.current || document.visibilityState === 'hidden') return;
    const layer = art.current;
    const motion = animate(
      layer,
      { x: [0, 0], y: [0, 0], scale: [1, 1], ...reactions[reaction.kind] },
      {
        duration: reaction.kind === 'done' ? 0.36 : reaction.kind === 'sent' ? 0.12 : 0.18,
        ease: 'easeOut',
      }
    );
    return () => {
      motion.stop();
      layer.style.transform = '';
    };
  }, [animate, art, paused, reaction]);

  useEffect(() => {
    latest.current = { mode, paused };
    refresh.current();
  }, [mode, paused]);

  useEffect(() => {
    const wave = waveRef.current;
    if (mode !== 'listening' || paused || !dictationId || !wave) return;
    const bars = wave.querySelectorAll<HTMLElement>('i');
    let active = true;
    let timeout = 0;
    const clear = () => bars.forEach((bar) => bar.style.removeProperty('--voice-level'));
    const subscription = listen<MicLevel>('pulse-mic-level', ({ payload }) => {
      if (!active || payload.id !== dictationId) return;
      bars.forEach((bar, index) => {
        const level = payload.levels[index];
        const clamped = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
        bar.style.setProperty('--voice-level', String(clamped ** 0.7));
      });
      window.clearTimeout(timeout);
      timeout = window.setTimeout(clear, 180);
    }).catch(() => undefined);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      clear();
      void subscription.then((unlisten) => unlisten?.());
    };
  }, [dictationId, mode, paused]);

  useEffect(() => {
    const picture = pictureRef.current!;
    const button = buttonRef.current!;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const surface = ctx;

    let visible = !document.hidden;
    let frameId = 0;
    let timerId = 0;
    let started = performance.now();
    let lastFrame = 0;
    let previousMode = latest.current.mode;
    let previousPaused = latest.current.paused;
    let point: { x: number; y: number } | undefined;
    const eyes = eyePose(previousMode, 0, 0, 0, previousPaused);
    const fields: (keyof EyePose)[] = ['x', 'y', 'left', 'right', 'smile'];
    let targetX = 0;
    let targetY = 0;
    let needsTarget = false;

    function stop() {
      cancelAnimationFrame(frameId);
      window.clearTimeout(timerId);
      frameId = timerId = 0;
    }

    function schedule() {
      if (!visible || frameId) return;
      window.clearTimeout(timerId);
      timerId = 0;
      frameId = requestAnimationFrame(paint);
    }

    function paint(now: number) {
      frameId = 0;
      const { mode, paused } = latest.current;
      if (mode !== previousMode || paused !== previousPaused) {
        started = now;
        previousMode = mode;
        previousPaused = paused;
      }
      if (needsTarget && point) {
        // The button stays still while its artwork levitates.
        const bounds = button.getBoundingClientRect();
        targetX = gazeOffset(point.x, bounds.left + bounds.width / 2, window.innerWidth);
        targetY = gazeOffset(point.y, bounds.top + bounds.height * 0.506, window.innerHeight);
        needsTarget = false;
      }
      const time = Math.max(0, now - started) / 1000;
      const follow = paused
        ? 1
        : 1 - Math.exp(-Math.min(40, now - lastFrame) * (mode === 'sleeping' ? 0.008 : 0.022));
      lastFrame = now;
      // A tiny shift on the existing blink schedule, without a continuous idle render loop.
      const drift = mode === 'idle' && !paused ? 0.12 * Math.sin(Math.floor(time / 3) * 2.2) : 0;
      const target = eyePose(
        mode,
        time,
        paused ? 0 : targetX + drift,
        paused ? 0 : targetY - drift * 0.5,
        paused
      );
      let moving = false;
      for (const key of fields) {
        const delta = target[key] - eyes[key];
        if (paused || Math.abs(delta) < 0.04) eyes[key] = target[key];
        else {
          eyes[key] += delta * follow;
          moving = true;
        }
      }
      drawPulseFace(surface, { mode, paused, time, gazeX: targetX, gazeY: targetY, expression: eyes });
      if (paused || (mode === 'sleeping' && !moving)) return;

      const untilBlink = nextBlinkDelay(time);
      if (
        moving ||
        mode === 'replying' ||
        mode === 'thinking' ||
        untilBlink === 0 ||
        ((mode === 'waking' || mode === 'curious') && time < 0.58)
      )
        schedule();
      else timerId = window.setTimeout(schedule, untilBlink);
    }

    function track(event: PointerEvent) {
      if (event.pointerType === 'touch' || !event.isPrimary || latest.current.paused) return;
      point = { x: event.clientX, y: event.clientY };
      updateTarget();
    }

    function updateTarget() {
      if (!point) return;
      needsTarget = true;
      schedule();
    }

    let inView = true;
    function updateVisibility() {
      const next = inView && !document.hidden;
      if (visible === next) return;
      visible = next;
      picture.toggleAttribute('data-offscreen', !visible);
      if (visible) {
        started = performance.now();
        updateTarget();
        schedule();
      } else stop();
    }

    const intersection = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      updateVisibility();
    });
    const resize = new ResizeObserver(updateTarget);
    intersection.observe(picture);
    resize.observe(button);
    document.addEventListener('visibilitychange', updateVisibility);
    window.addEventListener('pointermove', track, { capture: true, passive: true });
    window.addEventListener('scroll', updateTarget, { capture: true, passive: true });
    window.addEventListener('resize', updateTarget);
    refresh.current = schedule;
    schedule();
    return () => {
      stop();
      resize.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', updateVisibility);
      window.removeEventListener('pointermove', track, true);
      window.removeEventListener('scroll', updateTarget, true);
      window.removeEventListener('resize', updateTarget);
      refresh.current = () => {};
    };
  }, []);

  return (
    <div className="pulse-hardware">
      <div className="pulse-hardware-picture" ref={pictureRef} data-paused={paused} data-mode={mode}>
        <button
          type="button"
          className="pulse-hardware-button"
          ref={buttonRef}
          aria-label={label}
          disabled={disabled}
          onClick={onWake}
        >
          <span ref={art} className="pulse-hardware-reaction" aria-hidden="true">
            <span className="pulse-hardware-art">
              <img src={front} alt="" width={1254} height={1254} draggable={false} />
              <canvas ref={canvasRef} width={pulseFaceSize.width * 2} height={pulseFaceSize.height * 2} />
              <span className="pulse-voice-wave" data-simulated={simulateVoice || undefined} ref={waveRef}>
                {waveBars.map((index) => (
                  <i key={index} />
                ))}
              </span>
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
