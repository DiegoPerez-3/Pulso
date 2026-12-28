import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check, ChevronDown, PencilLine, Sparkle } from 'lucide-react';
import { PulsoChanges } from './PulsoChanges';
import type { Destination } from './usePulsoWorkspaceBridge';
import { detailObject, type Entry } from './pulsoAgentApi';

function activity(entry: Entry | undefined) {
  if (!entry || entry.status === 'cancelled') return '';
  const preview = detailObject(entry.preview);
  const detail = detailObject(preview.detail ?? null);
  const receipt = detailObject(preview.receipt ?? null);
  const title = detail.title ?? preview.title ?? receipt.message ?? entry.text;
  if (typeof title !== 'string' || title.includes('_')) return '';
  const [verb, ...rest] = title.split(' ');
  const gerund =
    verb === 'Leer'
      ? 'leyendo'
      : verb === 'Corregir'
        ? 'corrigiendo'
        : verb.endsWith('ar')
          ? verb.slice(0, -2).toLowerCase() + 'ando'
          : verb.endsWith('er') || verb.endsWith('ir')
            ? verb.slice(0, -2).toLowerCase() + 'iendo'
            : '';
  return gerund ? [gerund, ...rest].join(' ') : '';
}

function TurnProgress({
  active,
  replying,
  hidden,
  current,
  steps,
  renderRow,
  interrupted,
}: {
  active: boolean;
  replying: boolean;
  hidden: boolean;
  current?: Entry;
  steps: Entry[];
  renderRow: (entry: Entry, step?: boolean) => ReactNode;
  interrupted: boolean;
}) {
  // Only time turns witnessed by this view. Don't invent durations for history.
  const [started] = useState(() => (active ? performance.now() : null));
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (started === null) return;
    const tick = () => setSeconds(Math.floor((performance.now() - started) / 1000));
    tick();
    if (!active) return;
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [active, started]);
  if (hidden || (started === null && !replying && !steps.length)) return null;
  const phase = replying ? 'reply' : active ? 'work' : 'done';
  const Icon = replying ? PencilLine : active ? Sparkle : Check;
  const task = active && !replying ? activity(current) : '';
  const label = replying
    ? 'Respondiendo…'
    : active
      ? 'Trabajando'
      : interrupted
        ? 'Pasos realizados'
        : seconds
          ? `Listo en ${seconds} s`
          : 'Listo';
  const line = (
    <span className="pa-progress" data-phase={phase}>
      <Icon key={phase} size={15} fill={phase === 'work' ? 'currentColor' : 'none'} aria-hidden="true" />
      <span role="status" aria-atomic="true">
        <span key={phase}>{label}</span>
        {task && (
          <span className="pa-activity" key={task} title={task}>
            {' '}
            · {task}
          </span>
        )}
      </span>
      {phase !== 'done' && (
        <span className="pa-elapsed" aria-hidden="true">
          {seconds} s
        </span>
      )}
      {phase === 'done' && !!steps.length && (
        <ChevronDown className="pa-expand" size={14} aria-hidden="true" />
      )}
    </span>
  );
  if (phase !== 'done' || !steps.length) return line;
  return (
    <details className="pa-turn-activity">
      <summary>{line}</summary>
      <div>{steps.map((entry) => renderRow(entry, true))}</div>
    </details>
  );
}

export function PulsoTurnEntries({
  owner,
  entries,
  openSource,
  renderRow,
  activeRun,
  streaming = false,
  replyHint,
  waiting,
}: {
  owner?: string;
  entries: Entry[];
  openSource: (target: Destination) => void;
  renderRow: (entry: Entry, step?: boolean, turn?: Entry[]) => ReactNode;
  activeRun?: string;
  streaming?: boolean;
  replyHint?: string;
  waiting?: boolean;
}) {
  const turns = new Map<string, Entry[]>();
  for (const entry of entries) {
    const turn = turns.get(entry.run);
    if (turn) turn.push(entry);
    else turns.set(entry.run, [entry]);
  }
  // A desktop turn can start before its first journal entry is available.
  if (activeRun && !turns.has(activeRun)) turns.set(activeRun, []);
  return (
    <>
      {Array.from(turns, ([run, turn]) => {
        const active = run === activeRun;
        const final = turn.at(-1);
        const reply = final?.role === 'assistant' ? final : undefined;
        const pending = final?.status === 'pending';
        const interrupted = !!reply && ['failed', 'cancelled', 'interrupted'].includes(reply.status);
        const replying =
          !!reply &&
          (reply.status === 'working'
            ? active && streaming
            : reply.status === 'done' && !!reply.text.trim() && (active || replyHint === run));
        const steps: Entry[] = [];
        const visible: Entry[] = [];
        const blocks = new Map<string, { target: Destination; name: string }>();
        let current: Entry | undefined;
        for (const entry of turn) {
          if (entry === reply) continue;
          if (
            entry.role === 'user' ||
            (pending && entry.role === 'assistant') ||
            ['pending', 'failed', 'interrupted'].includes(entry.status) ||
            (entry.status === 'executing' && !active)
          ) {
            visible.push(entry);
            continue;
          }
          if (entry.role === 'assistant' && !entry.text.trim()) continue;
          steps.push(entry);
          if (entry.role === 'tool' || entry.role === 'action') current = entry;
          if (active || entry.reviews || entry.role !== 'action' || entry.status !== 'saved') continue;
          const preview = detailObject(entry.preview);
          const target = detailObject(preview.target ?? null);
          if (
            target.kind !== 'checklist' ||
            typeof target.id !== 'string' ||
            typeof target.blockId !== 'string'
          )
            continue;
          const detail = detailObject(preview.detail ?? null);
          const name = detail.Elemento ?? detail.Texto ?? detail.Checklist;
          blocks.set(target.blockId, {
            target: target as Destination,
            name: typeof name === 'string' ? name : '',
          });
        }
        return (
          <Fragment key={run}>
            {visible.map((entry) => renderRow(entry, false, turn))}
            <TurnProgress
              active={active}
              replying={replying}
              hidden={
                pending || (active ? !!waiting || interrupted : !steps.length && (!reply || interrupted))
              }
              interrupted={interrupted}
              current={current}
              steps={steps}
              renderRow={renderRow}
            />
            {reply && renderRow(reply, false, turn)}
            {!active && owner && <PulsoChanges owner={owner} turn={turn} openSource={openSource} />}
            {!!blocks.size && (
              <div className="pa-history-links pa-block-links">
                {Array.from(blocks, ([id, { target, name }], index) => (
                  <button
                    key={id}
                    className="text-link"
                    title={name || undefined}
                    onClick={() => openSource(target)}
                  >
                    <span>Abrir bloque{name ? ` · ${name}` : blocks.size > 1 ? ` ${index + 1}` : ''}</span>
                    <ArrowUpRight size={13} />
                  </button>
                ))}
              </div>
            )}
          </Fragment>
        );
      })}
    </>
  );
}
