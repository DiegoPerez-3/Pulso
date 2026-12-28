import { useLayoutEffect, useRef, type ReactNode } from 'react';

// Measure the actual buttons so the marker follows wrapping labels, counts and zoom.
export function SelectionGroup({
  className,
  label,
  value,
  children,
}: {
  className: string;
  label?: string;
  value: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const group = ref.current!;
    const selected = group.querySelector<HTMLButtonElement>(
      ':scope > button:is([aria-pressed=true], [aria-current=page])'
    );
    if (!selected) return;
    function measure() {
      if (!selected?.offsetWidth) return;
      group.style.setProperty('--mark-x', selected.offsetLeft + 'px');
      group.style.setProperty('--mark-y', selected.offsetTop + 'px');
      group.style.setProperty('--mark-width', selected.offsetWidth + 'px');
      group.style.setProperty('--mark-height', selected.offsetHeight + 'px');
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    for (const button of group.children) observer.observe(button);
    return () => observer.disconnect();
  }, [value]);
  return (
    <div
      ref={ref}
      className={className + ' selection-group'}
      role={label ? 'group' : undefined}
      aria-label={label}
    >
      {children}
    </div>
  );
}
