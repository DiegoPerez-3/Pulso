import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotionPreference } from '../useReducedMotionPreference';
import { drawPulseFace, eyePose, pulseFaceSize, type EyePose, type PulseExpression } from './pulseFace';
import './pulseGesture.css';

const front = new URL('./pulse-front.webp', import.meta.url).href;
const calm = { x: 0, y: 0, left: 53, right: 53, smile: 0.35 };
const smile = { x: 0, y: -2, left: 34, right: 34, smile: 1.68 };
const shut = { x: 0, y: 5, left: 6, right: 6, smile: 0 };
const nod = { x: 0, y: 8, left: 24, right: 24, smile: 1.9 };
const lean = { x: -8, y: 0, left: 47, right: 70, smile: 0 };

function at(ms: number, pose: PulseExpression | EyePose, roll = 0, lift = 0, scale = 1) {
  const eyes = typeof pose === 'string' ? eyePose(pose, 0, 0, 0, false) : pose;
  return { ms, eyes, roll, lift, scale };
}

// Each sequence starts at the triggering event. The reveal offset controls when the face appears.
const gestures = {
  search: {
    size: 64,
    start: 0,
    reveal: 30,
    frames: [
      at(0, 'idle'),
      at(190, 'idle'),
      at(364, 'left', -2.6, -0.5),
      at(635, 'left', -2.6, -0.5),
      at(710, { x: -6, y: 1, left: 8, right: 8, smile: 0 }, -0.5, 0.5),
      at(831, 'right', 2.5, -0.5),
      at(1100, 'right', 2.5, -0.5),
      at(1330, 'idle'),
      at(1510, 'curious', -5.5, -1, 1.025),
      at(1740, 'curious', -3.2, -0.2),
      at(1900, 'curious', -3.2),
    ],
  },
  complete: {
    size: 32,
    start: 320,
    reveal: 440,
    frames: [
      at(320, 'idle'),
      at(485, 'curious', 0, -2, 1.025),
      at(655, 'happy', 0, -3, 1.035),
      at(816, nod, 1.4, 4.7, 0.98),
      at(1000, 'happy', -0.6, -1.8, 1.02),
      at(1160, 'happy'),
      at(1520, 'happy'),
      at(1840, smile),
    ],
  },
  clear: {
    size: 64,
    start: 480,
    reveal: 500,
    frames: [
      at(220, 'left', -1.8),
      at(510, 'left', -1.8),
      at(710, 'curious', 0, -2.6, 1.02),
      at(909, shut, 0, 1.7, 0.987),
      at(1090, shut, 0, 2.6, 0.98),
      at(1360, smile, 0, 1, 0.999),
      at(1710, smile),
      at(1960, calm),
      at(2160, calm),
    ],
  },
  error: {
    size: 32,
    start: 380,
    reveal: 390,
    frames: [
      at(300, 'writing'),
      at(433, 'idle', 0, -1.2, 1.01),
      at(535, shut),
      at(730, 'uncertain', 7, 1.1),
      at(920, 'uncertain', 4.2, 0.1),
      at(1080, lean, 5, 0.5),
      at(1320, 'uncertain', 5),
      at(1570, 'uncertain', 3.2),
      at(1750, 'uncertain', 3.2),
    ],
  },
};

type Gesture = keyof typeof gestures;
const completion = gestures.complete;
export const completionDuration = completion.frames[completion.frames.length - 1].ms - completion.start;

function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

export function PulseGesture({ kind, animate = true }: { kind: Gesture; animate?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotionPreference();
  const { frames, start, reveal, size } = gestures[kind];
  const finished = useRef(false);

  useLayoutEffect(() => {
    const surface = canvas.current!;
    const ctx = surface.getContext('2d');
    if (!ctx) return;
    const art = surface.parentElement!;
    const end = frames[frames.length - 1].ms;
    const paint = (ms: number, still = false) => {
      const i = Math.max(
        1,
        frames.findIndex((frame) => frame.ms >= ms)
      );
      const a = frames[i - 1],
        b = frames[i];
      const t = ease((ms - a.ms) / (b.ms - a.ms));
      const mix = (from: number, to: number) => from + (to - from) * t;
      const expression = {
        x: mix(a.eyes.x, b.eyes.x),
        y: mix(a.eyes.y, b.eyes.y),
        left: mix(a.eyes.left, b.eyes.left),
        right: mix(a.eyes.right, b.eyes.right),
        smile: mix(a.eyes.smile, b.eyes.smile),
      };
      drawPulseFace(ctx, { mode: 'idle', time: 0, paused: true, gazeX: 0, gazeY: 0, expression });
      let opacity = still ? 1 : ease((ms - reveal) / 160);
      if (!still && kind === 'complete') opacity *= 1 - ease((ms - 1490) / 230);
      const lift = mix(a.lift, b.lift);
      const roll = mix(a.roll, b.roll);
      const scale = mix(a.scale, b.scale);
      art.style.opacity = String(opacity);
      art.style.transform = `translateY(${(1 - opacity) * 3}px) scale(${0.91 + 0.09 * opacity}) translateY(${lift}%) rotate(${roll}deg) scale(${scale})`;
    };

    if (finished.current || reduced || !animate || document.hidden) {
      finished.current = true;
      paint(end, true);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) finish();
    });
    function stop() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', finish);
    }
    function finish() {
      stop();
      finished.current = true;
      paint(end, kind !== 'complete');
    }
    function tick(now: number) {
      const ms = start + Math.max(0, now - started);
      if (ms >= end || (kind === 'complete' && ms >= 1720)) return finish();
      paint(ms);
      frame = requestAnimationFrame(tick);
    }
    paint(start);
    observer.observe(art);
    document.addEventListener('visibilitychange', finish);
    frame = requestAnimationFrame(tick);
    return stop;
  }, [kind, animate, reduced, frames, reveal, start]);

  return (
    <span
      className="pulse-gesture"
      data-gesture={kind}
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      <span>
        <img src={front} alt="" draggable={false} width={1254} height={1254} />
        <canvas ref={canvas} width={pulseFaceSize.width * 2} height={pulseFaceSize.height * 2} />
      </span>
    </span>
  );
}

// The parent mounts this only for a genuine miss. Further keystrokes in the
// same empty result set may postpone the first look, never start another one.
export function SearchGesture({ query }: { query: string | Readonly<Record<string, string>> }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (settled) return;
    const timer = setTimeout(() => setSettled(true), 450);
    return () => clearTimeout(timer);
  }, [query, settled]);

  return (
    <span className="pulse-search-slot" aria-hidden="true">
      {settled && <PulseGesture kind="search" />}
    </span>
  );
}
