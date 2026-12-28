import { useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ArrowUpRight,
  Bell,
  ChevronRight,
  FileCheck2,
  ListTodo,
  NotebookPen,
  MessageCircle,
  Inbox,
  Plus,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { pendingTasks } from './paletteSearch';
import { Dialog } from './Dialog';
import type { Presence } from './useWorkspacePresence';
import { PulseDevice, type PulseReaction } from './pulse/PulseDevice';
import { useHomeExpression } from './pulse/useHomeExpression';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { useSettings } from './SettingsHost';
import { checklistOptions, inboxName } from './checklistContent';
import { Select } from './Select';
import { progress, type Workspace, dateLabel, fromISO } from './model';
import { formatCents, monthActivity } from './financeView';
import type { FinanceData, FinanceScope } from './finance';

export type HomeDraft = { text: string; destination?: string };

export function LocalCapture({
  ws,
  name,
  draft,
  edit,
  save,
  onNewChecklist,
  onReminder,
  onNote,
  availability,
  onChat,
}: {
  ws: Workspace;
  name?: string;
  draft: HomeDraft;
  edit: (draft: HomeDraft) => void;
  save: (id: string, text: string) => Promise<void>;
  onNewChecklist: () => void;
  onReminder: () => void;
  onNote: () => void;
  availability?: Presence['availability'];
  onChat: () => void;
}) {
  const { openSettings } = useSettings();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reaction, react] = useState<{ kind: PulseReaction }>();
  const reduced = useReducedMotionPreference();
  const mode = useHomeExpression('idle', reaction, false, reduced);
  const first = ws.checklists.length === 0;
  const choices = useMemo(() => checklistOptions(ws.checklists, ws.projects), [ws.checklists, ws.projects]);
  const destination =
    draft.destination ??
    (choices.some((c) => c.value === ws.lastChecklist) ? ws.lastChecklist : (choices[0]?.value ?? ''));
  const valid = first ? !destination : choices.some((c) => c.value === destination);
  const clean = draft.text.trim();
  async function submit() {
    if (!clean || !valid || busy) return;
    setBusy(true);
    setError('');
    try {
      await save(destination, clean);
      edit({ text: '' });
      react({ kind: 'saved' });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      react({ kind: 'error' });
    } finally {
      setBusy(false);
      input.current?.focus({ preventScroll: true });
    }
  }
  return (
    <div className="ph-local">
      <div className="ph-local-face">
        <PulseDevice
          mode={mode}
          paused={reduced}
          reaction={reaction}
          label="Enfocar tarea"
          onWake={() => input.current?.focus()}
        />
      </div>
      <h2>{first ? 'Anotá tu primera tarea' : name ? 'Hola, ' + name : 'Anotá una tarea'}</h2>
      <form
        className="ph-capture"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          ref={input}
          value={draft.text}
          readOnly={busy}
          aria-label="Tarea rápida"
          autoComplete="off"
          placeholder="¿Qué tenés que hacer?"
          onChange={(e) => {
            setError('');
            edit({ text: e.target.value, destination: destination || undefined });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !busy && !e.nativeEvent.isComposing) {
              edit({ text: '' });
              setError('');
            }
          }}
        />
        <div>
          {first ? (
            <span className="ph-inbox">
              <Inbox size={15} /> {inboxName}
            </span>
          ) : (
            <>
              <ListTodo size={16} aria-hidden="true" />
              <Select
                label="Guardar tarea en"
                options={choices}
                value={valid ? destination : ''}
                disabled={busy}
                onValueChange={(id) => {
                  edit({ ...draft, destination: id });
                  setError('');
                }}
              />
            </>
          )}
          <button
            className="ph-add-task"
            type="submit"
            disabled={!valid || !clean || busy}
            aria-label="Guardar tarea"
          >
            <ArrowUp size={19} />
          </button>
        </div>
        {(!valid || error) && (
          <p role="alert">
            {!valid ? (
              first ? (
                <button type="button" className="text-link" onClick={() => edit({ text: draft.text })}>
                  La lista ya no está disponible. Usar Bandeja de entrada
                </button>
              ) : (
                'La checklist ya no está disponible. Elegí otra para guardar.'
              )
            ) : (
              error
            )}
          </p>
        )}
      </form>
      <div className="ph-local-actions">
        <button onClick={onNewChecklist}>
          <Plus size={15} /> Nueva checklist
        </button>
        <button onClick={onNote}>
          <NotebookPen size={14} /> Nota
        </button>
        <button onClick={onReminder}>
          <Bell size={14} /> Crear aviso
        </button>
        <button onClick={() => openSettings({ section: 'profile' })}>
          <SlidersHorizontal size={14} /> Ajustes
        </button>
      </div>
      {availability && (
        <div className="ph-local-actions">
          {availability === 'ready' ? (
            <button type="button" onClick={onChat}>
              <MessageCircle size={15} /> Volver al chat
            </button>
          ) : (
            <button type="button" onClick={() => openSettings({ section: 'connections', detail: 'chat' })}>
              {availability === 'plan' ? 'Autorizar plan' : 'Conectar ChatGPT'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function ResumeLists({
  ws,
  recent,
  onChecklist,
  onLists,
}: {
  ws: Workspace;
  recent: string[];
  onChecklist: (id: string, block?: string) => void;
  onLists: () => void;
}) {
  const [showPending, setShowPending] = useState(false);
  const pending = useMemo(() => pendingTasks(ws), [ws.checklists]);
  const count = new Set(pending.map((p) => p.list.id)).size;
  const visible = useMemo(() => {
    const lookup = new Map(ws.checklists.map((c) => [c.id, c]));
    const ids = new Set([ws.lastChecklist, ...recent, ...lookup.keys()]);
    return Array.from(ids)
      .filter((id) => lookup.has(id))
      .slice(0, 2)
      .map((id) => lookup.get(id)!);
  }, [ws.checklists, ws.lastChecklist, recent]);
  if (!visible.length) return null;
  return (
    <section className="ph-resume" aria-labelledby="resume-lists">
      <div className="ph-section-heading">
        <h2 id="resume-lists">Retomar</h2>
        <button
          type="button"
          className="ph-detail icon-button"
          aria-label="Ver todas las checklists"
          onClick={onLists}
        >
          <ArrowUpRight size={16} />
        </button>
      </div>
      <ul className="ph-priorities">
        {visible.map((list) => {
          const counts = progress(list);
          const owner = ws.projects.find((p) => p.id === list.projectId);
          return (
            <li key={list.id}>
              <button type="button" data-work-key={'resume:' + list.id} onClick={() => onChecklist(list.id)}>
                <span className="ph-priority-icon" data-color={list.color}>
                  <FileCheck2 size={16} />
                </span>
                <span>
                  <strong>{list.name}</strong>
                  <small>
                    {owner?.name ?? 'Sin proyecto'}
                    {counts.total > 0 && ' · ' + counts.done + ' de ' + counts.total}
                  </small>
                </span>
                <ChevronRight size={13} />
              </button>
            </li>
          );
        })}
      </ul>
      {!!pending.length && (
        <button
          className="ph-projects ph-undated"
          type="button"
          data-work-key="pending:undated"
          onClick={() => setShowPending(true)}
        >
          <ListTodo size={15} />
          {pending.length} {pending.length === 1 ? 'tarea' : 'tareas'} sin fecha en {count}{' '}
          {count === 1 ? 'checklist' : 'checklists'}
          <ChevronRight size={13} />
        </button>
      )}
      {showPending && (
        <Dialog variant="pending" title="Tareas sin fecha" onClose={() => setShowPending(false)}>
          <ul className="ph-priorities ph-pending-scroll">
            {pending.map(({ list, block }) => (
              <li key={list.id + ':' + block.id}>
                <button
                  type="button"
                  onClick={() => {
                    setShowPending(false);
                    onChecklist(list.id, block.id);
                  }}
                >
                  <ListTodo size={16} />
                  <span>
                    <strong>{block.text || 'Tarea sin título'}</strong>
                    <small>{list.name}</small>
                  </span>
                  <ChevronRight size={13} />
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </section>
  );
}

// Show one period in one currency. Other spaces are never included in these amounts.
export function HomeFinance({
  data,
  scope,
  onOpen,
}: {
  data: FinanceData;
  scope: FinanceScope;
  onOpen: () => void;
}) {
  if (!data.asOf || !data.monthly?.length) return null;
  const space = data.spaces.find((s) => s.id === scope.spaceId && !s.archived);
  const period = data.asOf.slice(0, 7);
  const { monthlyIncome, monthlyExpense } = monthActivity(data, period, scope);
  if (!space || !(monthlyIncome || monthlyExpense)) return null;
  return (
    <details className="ph-finance">
      <summary>
        <Wallet size={15} /> {space.name} ·{' '}
        {dateLabel(fromISO(period + '-01'), { month: 'short', year: 'numeric' })} · {scope.currency}
        <ChevronRight size={14} />
      </summary>
      <button onClick={onOpen}>
        <span>
          Ingresos <b>{formatCents(monthlyIncome, scope.currency)}</b>
        </span>
        <span>
          Gastos <b>{formatCents(monthlyExpense, scope.currency)}</b>
        </span>
        <span>
          Ver resumen <ArrowUpRight size={14} />
        </span>
      </button>
    </details>
  );
}
