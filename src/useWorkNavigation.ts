import { useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotionPreference } from './useReducedMotionPreference';

const empty = { collection: 'current', query: '', group: 'all', status: 'all', owner: 'all' };
export type IndexControls = {
  filters: typeof empty;
  change: (patch: Partial<typeof empty>) => void;
};

type Place = {
  top: number;
  key?: string;
  position: number;
  progress: Map<string, number>;
};

function rows(main: HTMLElement) {
  return Array.from(main.querySelectorAll<HTMLButtonElement>('button[data-work-key]')).filter(
    (row) => !row.closest('[inert]')
  );
}

function capture(main: HTMLElement): Place {
  const list = rows(main);
  const position = list.findIndex((row) => row === document.activeElement);
  const progress = new Map<string, number>();
  for (const row of list) {
    const bar = row.querySelector<HTMLElement>('[data-fraction]');
    if (bar) progress.set(row.dataset.workKey!, Number(bar.dataset.fraction));
  }
  return {
    top: main.scrollTop,
    key: list[position]?.dataset.workKey,
    position,
    progress,
  };
}

function restore(main: HTMLElement, place: Place, reduced: boolean) {
  main.scrollTop = place.top;
  const list = rows(main);
  const original = list.find((row) => row.dataset.workKey === place.key);
  const neighbor = list[Math.min(place.position, list.length - 1)];
  const target =
    original ?? neighbor ?? main.querySelector<HTMLElement>('.search-field input, .overview-back');
  if (!target) return false;
  target.focus({ preventScroll: true });
  const bounds = main.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  if (rect.top < bounds.top || rect.bottom > bounds.bottom) target.scrollIntoView({ block: 'nearest' });
  if (target.dataset.workKey && !reduced) {
    target.dataset.returned = 'true';
    const clearHighlight = (event: AnimationEvent) => {
      if (event.animationName !== 'work-return') return;
      delete target.dataset.returned;
      target.removeEventListener('animationend', clearHighlight);
      target.removeEventListener('animationcancel', clearHighlight);
    };
    target.addEventListener('animationend', clearHighlight);
    target.addEventListener('animationcancel', clearHighlight);
  }
  return true;
}

// Each visit has at most two parents (index → project → editor). Keep them
// outside the persisted workspace and discard them on a new section visit.
export function useWorkNavigation() {
  const [filters, setFilters] = useState(empty);
  const parents = useRef(new Map<string, Place>());
  const [returnPoint, setReturnPoint] = useState<Place>();
  const reduced = useReducedMotionPreference();
  const fills = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    if (reduced) fills.current.forEach((fill) => fill.cancel());
  }, [reduced]);

  function leave(main: HTMLElement | null, from: string, to: string, back: boolean) {
    if (from === to) return;
    const point = back ? parents.current.get(to) : undefined;
    setReturnPoint(point);
    if (point) {
      parents.current.delete(to);
    } else if (main && (to === 'Proyecto' || to === 'Editor')) {
      if (from === 'Inicio' || from === 'Proyectos' || from === 'Checklists' || from === 'Proyecto')
        parents.current.set(from, capture(main));
    } else {
      parents.current.clear();
      setFilters(empty);
    }
  }

  function enter(main: HTMLElement) {
    fills.current.forEach((fill) => fill.cancel());
    fills.current = [];
    const restored = returnPoint && restore(main, returnPoint, reduced);
    if (!restored) main.scrollTop = 0;
    if (reduced) return restored;

    // Measure only at route entry. Filtering, scrolling and unfolding a group
    // must show their real values immediately, even if rows just mounted.
    const bars = main.querySelectorAll<HTMLElement>('[data-fraction]');
    if (!bars.length) return restored;
    const viewport = main.getBoundingClientRect();
    const visible: { bar: HTMLElement; start: number; end: number }[] = [];
    for (const bar of bars) {
      const row = bar.closest<HTMLElement>('[data-work-key]');
      if (!row || row.closest('[inert]')) continue;
      const end = Number(bar.dataset.fraction);
      const start = returnPoint ? returnPoint.progress.get(row.dataset.workKey!) : 0;
      if (start === undefined || start === end) continue;
      const rect = bar.getBoundingClientRect();
      if (!rect.height || rect.top >= viewport.bottom || rect.bottom <= viewport.top) continue;
      visible.push({ bar, start, end });
    }
    fills.current = visible.map(({ bar, start, end }) =>
      bar.animate([{ transform: `scaleX(${start})` }, { transform: `scaleX(${end})` }], {
        duration: 210,
        delay: returnPoint ? 0 : 70,
        fill: 'backwards',
        easing: 'cubic-bezier(.22,.8,.22,1)',
      })
    );
    return restored;
  }

  const index: IndexControls = {
    filters,
    change: (patch) => setFilters((current) => ({ ...current, ...patch })),
  };
  return { index, leave, enter, returning: !!returnPoint };
}
