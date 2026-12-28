import { useId, type ReactNode } from 'react';
import './navigation-icons.css';

function Glyph({ name, children }: { name: string; children: ReactNode }) {
  return (
    <svg
      className={`nav-glyph nav-glyph-${name}`}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      strokeWidth="1.65"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function House() {
  return (
    <Glyph name="home">
      <path d="M3.3 10.7Q3.3 9.35 4.35 8.5L10.5 3.45Q12 2.2 13.5 3.45L19.65 8.5Q20.7 9.35 20.7 10.7V18.6Q20.7 21 18.3 21H5.7Q3.3 21 3.3 18.6Z" />
      <path className="nav-doorframe" d="M9 21v-7.1q0-1.3 1.3-1.3h3.4q1.3 0 1.3 1.3V21" />
      <path className="nav-door" d="M9 21v-7.1q0-1.3 1.3-1.3h3.4q1.3 0 1.3 1.3V21Z" />
    </Glyph>
  );
}

export function FolderOpen() {
  return (
    <Glyph name="projects">
      <path d="M2.55 17.85V6.3q0-2.2 2.2-2.2h4q.85 0 1.45.7l1.35 1.5q.55.6 1.35.6h5.65q2 0 2 2v2.35" />
      <path className="nav-sheet" d="M6 12.9V11.45q0-1 1-1h9.5q1 0 1 1v1.45" />
      <path className="nav-fold" d="M2.55 17.85 4 12q.35-1.4 1.9-1.4h14.3q1.8 0 1.4 1.8l-1.4 5.75q-.45 1.8-2.45 1.8H4.5q-2.1 0-1.95-2.1Z" />
    </Glyph>
  );
}

export function ClipboardList() {
  return (
    <Glyph name="tasks">
      <path d="M8.45 4.8H6.6q-2 0-2 2v12.6q0 2 2 2h10.8q2 0 2-2V6.8q0-2-2-2h-1.85" />
      <rect x="8.45" y="2.4" width="7.1" height="4.3" rx="1.6" />
      <path d="m7.6 11.5 1.05 1.1 2.2-2.4M13.2 11.55h3.1M13.2 16.45h3.1" />
      <circle className="nav-dot" cx="9" cy="16.45" r="1" fill="currentColor" stroke="none" />
      <path className="nav-done" pathLength="1" d="m7.6 16.4 1.05 1.1 2.2-2.4" />
    </Glyph>
  );
}

export function CalendarDays() {
  return (
    <Glyph name="agenda">
      <rect x="3" y="4.6" width="18" height="16.4" rx="3" />
      <path d="M7.6 2.4v4.3m8.8-4.3v4.3M3 9.5h18" />
      <g stroke="none" fill="currentColor">
        <circle cx="6.65" cy="15.25" r="1.08" />
        <circle cx="12" cy="15.25" r="1.08" />
        <circle cx="17.4" cy="15.25" r="1.08" />
        <rect className="nav-day" x="9.85" y="13.1" width="4.3" height="4.3" rx="1.15" />
      </g>
    </Glyph>
  );
}

export function Wallet() {
  const pocket = useId();
  return (
    <Glyph name="finance">
      <defs>
        <clipPath id={pocket}>
          <rect width="24" height="7.8" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${pocket})`}>
        <path className="nav-card" d="M3 9.8V8.25Q3 6.1 5.15 5.65L16.2 3.5q2.3-.4 2.3 1.85v5.2" />
      </g>
      <path d="M20.6 11.6V9.8q0-2.25-2.25-2.25H5.25Q3 7.55 3 9.8v8.5q0 2.25 2.25 2.25h13.1q2.25 0 2.25-2.25v-1.65" />
      <g className="nav-snap">
        <path d="M21.5 11.65h-4.6a2.5 2.5 0 0 0 0 5h4.6z" />
        <circle cx="17.4" cy="14.15" r=".8" stroke="none" fill="currentColor" />
      </g>
    </Glyph>
  );
}
