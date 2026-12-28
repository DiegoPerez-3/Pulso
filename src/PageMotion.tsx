import { createElement, useLayoutEffect, useRef, type HTMLAttributes } from 'react';
import { useAnimate } from 'motion/react-mini';
import { useReducedMotionPreference } from './useReducedMotionPreference';

const timing = {
  title: { distance: 6, duration: 0.16, delay: 0 },
  subtitle: { distance: 4, duration: 0.16, delay: 0.03 },
  content: { distance: 4, duration: 0.2, delay: 0.06 },
  calendar: { distance: 0, duration: 0.14, delay: 0 },
} as const;

type Props = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'section' | 'article' | 'header' | 'h1' | 'h2' | 'p' | 'span' | 'aside';
  stage: keyof typeof timing;
  /** Calendar results animate on a change of month/view, not on initial render. */
  changeKey?: string;
  monthKey?: string;
  immediate?: boolean;
};

export function PageMotion({ as = 'div', stage, changeKey, monthKey, immediate, ...props }: Props) {
  const reduced = useReducedMotionPreference();
  const [scope, animate] = useAnimate<HTMLElement>();
  const active = useRef<ReturnType<typeof animate> | null>(null);
  const skipMotion = useRef(reduced);
  const previousKey = useRef(changeKey);
  const previousMonth = useRef(monthKey);

  useLayoutEffect(() => {
    skipMotion.current = reduced;
    // Cancel restores the underlying DOM, which is always in its final state.
    if (reduced) active.current?.cancel();
  }, [reduced]);

  useLayoutEffect(() => {
    const changed = previousKey.current !== changeKey;
    previousKey.current = changeKey;
    const from = previousMonth.current;
    previousMonth.current = monthKey;
    // YYYY-MM also orders December and January correctly across a year boundary.
    const direction = from && monthKey && from !== monthKey ? (monthKey > from ? 1 : -1) : 0;
    if (immediate || skipMotion.current || (stage === 'calendar' && !changed && !direction)) return;
    if (scope.current.closest('[data-work-return]')) return;
    if (
      document.activeElement?.matches(':focus-visible') &&
      (scope.current.closest('.ev-start') || scope.current.querySelector('.ev-state'))
    )
      return;

    const { distance, duration, delay } = timing[stage];
    const animation = animate(
      scope.current,
      {
        opacity: [direction ? 0.35 : 0, 1],
        ...(direction
          ? { transform: [`translateX(${direction * 12}px)`, 'none'] }
          : distance && { transform: [`translateY(${distance}px)`, 'none'] }),
      },
      { duration: direction ? 0.18 : duration, delay, ease: [0.22, 0.8, 0.22, 1] }
    );
    active.current = animation;
    return () => {
      animation.cancel();
      active.current = null;
    };
  }, [animate, scope, stage, changeKey, monthKey, immediate]);

  return createElement(as, { ...props, ref: scope, 'data-page-motion': stage });
}
