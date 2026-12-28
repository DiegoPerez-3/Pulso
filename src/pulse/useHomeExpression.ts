import { useEffect, useRef, useState } from 'react';
import type { PulseExpression } from './pulseFace';
import type { PulseReaction } from './PulseDevice';

const restDelay = 3 * 60 * 1000;

function attention(target: EventTarget | null): PulseExpression {
  if (!(target instanceof Element)) return 'idle';
  if (target.closest('.pa-home .pa-composer textarea, .ph-capture input')) return 'writing';
  if (target.closest('.ph-overview')) return 'left';
  if (target.closest('.ph-right')) return 'right';
  return 'idle';
}

// Only the main window has a companion. Keep the floating shortcut and the
// compact conversation independent of its attention and inactivity timers.
export function useHomeExpression(
  mode: PulseExpression,
  reaction: { kind: PulseReaction } | undefined,
  disabled: boolean,
  reduced: boolean
) {
  const [look, setLook] = useState<PulseExpression>('idle');
  const [gesture, setGesture] = useState<PulseExpression>();
  const last = useRef(reaction);
  useEffect(() => {
    if (disabled || reaction === last.current) return;
    last.current = reaction;
    const expression =
      reaction?.kind === 'error'
        ? 'uncertain'
        : reaction?.kind === 'saved' || reaction?.kind === 'done'
          ? 'happy'
          : undefined;
    setGesture(expression);
    if (!expression) return;
    const timer = window.setTimeout(() => setGesture(undefined), 1050);
    return () => clearTimeout(timer);
  }, [reaction, disabled]);

  const free = mode === 'idle' && !disabled && !gesture && !reduced;
  useEffect(() => {
    if (!free) {
      setLook('idle');
      return;
    }
    let sleep = 0,
      hover = 0,
      wake = 0;
    let lastActivity = performance.now();
    let resting = false;
    let pointer: EventTarget | null = null;
    let curious = false;
    const update = () => {
      if (resting || wake) return;
      const side = attention(pointer);
      setLook(curious ? 'curious' : side !== 'idle' ? side : attention(document.activeElement));
    };
    // Keep one timer alive even while the pointer is moving.
    function checkRest() {
      const remaining = restDelay - (performance.now() - lastActivity);
      if (remaining > 0) {
        sleep = window.setTimeout(checkRest, Math.ceil(remaining));
        return;
      }
      resting = true;
      setLook('sleeping');
    }
    function active() {
      lastActivity = performance.now();
      if (resting) {
        resting = false;
        sleep = window.setTimeout(checkRest, restDelay);
        setLook('waking');
        wake = window.setTimeout(() => {
          wake = 0;
          update();
        }, 580);
      }
    }
    function point(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      pointer = event.target;
      clearTimeout(hover);
      const overFace = pointer instanceof Element && pointer.closest('.pa-home .pulse-hardware-button');
      if (overFace) {
        hover = window.setTimeout(() => {
          curious = true;
          update();
        }, 300);
      } else curious = false;
      update();
    }
    function focus() {
      pointer = null;
      curious = false;
      clearTimeout(hover);
      active();
      update();
    }
    function leave() {
      pointer = null;
      curious = false;
      clearTimeout(hover);
      update();
    }
    sleep = window.setTimeout(checkRest, restDelay);
    update();
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, active, { capture: true, passive: true });
    document.addEventListener('pointerover', point);
    document.documentElement.addEventListener('pointerleave', leave);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', focus);
    return () => {
      clearTimeout(sleep);
      clearTimeout(hover);
      clearTimeout(wake);
      for (const name of events) window.removeEventListener(name, active, true);
      document.removeEventListener('pointerover', point);
      document.documentElement.removeEventListener('pointerleave', leave);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', focus);
    };
  }, [free]);

  if (disabled || mode === 'listening' || mode === 'review') return mode;
  return gesture ?? (free ? look : mode);
}
