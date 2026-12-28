export type PulseMode = 'idle' | 'attentive' | 'thinking' | 'replying' | 'listening';
export type PulseExpression =
  | PulseMode
  | 'review'
  | 'writing'
  | 'left'
  | 'right'
  | 'curious'
  | 'sleeping'
  | 'waking'
  | 'happy'
  | 'uncertain';

interface PulseFacePose {
  mode: PulseExpression;
  /** Elapsed animation time in seconds. */
  time: number;
  /** Pointer direction in screen space, from -1 to 1. Positive Y is down. */
  gazeX: number;
  gazeY: number;
  paused: boolean;
  expression?: EyePose;
}

// Crop around the eyes in the original 320-unit display coordinates.
export const pulseFaceSize = { width: 224, height: 168 } as const;
const eyeWidth = 47;
const eyeHeight = 70;
const blinkCycle = 37;
const blinkDuration = 0.21;
const blinkBeats = [3.5, 9.88, 16.14, 16.52, 25.28, 32.1];

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const ease = (n: number) => n * n * (3 - 2 * n);
const mix = (a: number, b: number, amount: number) => a + (b - a) * amount;

export function nextBlinkDelay(time: number) {
  const phase = time % blinkCycle;
  for (const beat of blinkBeats) {
    if (phase < beat + blinkDuration) return Math.max(0, beat - phase) * 1000;
  }
  return (blinkCycle - phase + blinkBeats[0]) * 1000;
}

function blinkClosure(time: number, mode: PulseExpression) {
  const extra = mode === 'curious' ? [0.06] : mode === 'waking' ? [0.09, 0.34] : null;
  const phase = extra ? time : time % blinkCycle;
  for (const beat of extra ?? blinkBeats) {
    const age = phase - beat;
    if (age >= 0 && age < blinkDuration) {
      return age < 0.068 ? ease(age / 0.068) : 1 - ease(clamp((age - 0.082) / 0.128));
    }
  }
  return 0;
}

export type EyePose = { x: number; y: number; left: number; right: number; smile: number };

export function eyePose(
  mode: PulseExpression,
  time: number,
  gazeX: number,
  gazeY: number,
  paused: boolean
): EyePose {
  const pose = (x: number, y: number, left = eyeHeight, right = left, smile = 0) => ({
    x,
    y,
    left,
    right,
    smile,
  });
  const t = paused ? 0 : time;
  switch (mode) {
    case 'writing':
      return pose(0, 20, 64);
    case 'left':
      return pose(-31, -9);
    case 'right':
      return pose(31, -9);
    case 'listening':
      return pose(0, -15, 67);
    case 'review':
      return pose(0, 12, 60);
    case 'curious':
      return pose(0, -3, 68, 76);
    case 'sleeping':
      return pose(0, 8, 6);
    case 'waking':
      return pose(0, -2, 73);
    case 'happy':
      return pose(0, -3, 31, 31, 2.1);
    case 'uncertain':
      return pose(-7, 3, 44, 66);
    case 'thinking': {
      const shift = Math.tanh(2 * Math.cos(t * 1.7));
      return pose(16 * shift, -16, 55 + 11 * shift, 55 - 11 * shift);
    }
    case 'replying': {
      const syllable = Math.sin(t * 19) * 0.65 + Math.sin(t * 31) * 0.35;
      return pose(0, -3, 46 + syllable * 4, 46 + syllable * 4, 1);
    }
    default:
      return pose(gazeX * 34, gazeY * 27);
  }
}

function eyePath(x: number, y: number, height: number, speaking: number, blink: number) {
  const left = x - eyeWidth / 2,
    right = x + eyeWidth / 2;
  const top = y - height / 2,
    bottom = y + height / 2;
  const upperRadius = Math.min(18, height * 0.5);
  const lowerRadius = Math.min(mix(18, 2, clamp(speaking)), height * 0.5);
  const arch = Math.min(height, speaking * (1 - blink) * 11);
  const path = new Path2D();
  path.moveTo(left + upperRadius, top);
  path.lineTo(right - upperRadius, top);
  path.quadraticCurveTo(right, top, right, top + upperRadius);
  path.lineTo(right, bottom - lowerRadius);
  path.quadraticCurveTo(right, bottom, right - lowerRadius, bottom);
  path.quadraticCurveTo(x, bottom - arch, left + lowerRadius, bottom);
  path.quadraticCurveTo(left, bottom, left, bottom - lowerRadius);
  path.lineTo(left, top + upperRadius);
  path.quadraticCurveTo(left, top, left + upperRadius, top);
  return path;
}

/** Paint the eyes over the black glass in the front render. */
export function drawPulseFace(ctx: CanvasRenderingContext2D, pose: PulseFacePose): void {
  const { mode, paused } = pose;
  const time = paused ? 0 : pose.time;
  const eyes = pose.expression ?? eyePose(mode, time, pose.gazeX, pose.gazeY, paused);
  const blink = paused || mode === 'sleeping' ? 0 : blinkClosure(time, mode);
  const x = pulseFaceSize.width / 2 + eyes.x;
  const y = pulseFaceSize.height / 2 + eyes.y + blink * 5;

  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  const scale = ctx.canvas.width / pulseFaceSize.width;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.shadowColor = 'rgba(255, 255, 255, .25)';
  ctx.shadowBlur = (Math.min(16, eyes.left) + eyes.smile * 2) * scale;
  const open = mix(1, 0.075, blink);
  ctx.fill(eyePath(x - 32, y, eyes.left * open, eyes.smile, blink));
  ctx.fill(eyePath(x + 32, y, eyes.right * open, eyes.smile, blink));
  ctx.restore();
}
