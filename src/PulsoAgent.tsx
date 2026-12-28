import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { listen } from '@tauri-apps/api/event';
import { createPortal } from 'react-dom';
import { PulsoPresence } from './PulsoPresence';
import { suggestionsFor, type Presence } from './useWorkspacePresence';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Check, ChevronUp, X, History, MessageCircle, Settings2 } from 'lucide-react';
import { PulsoHistory } from './PulsoHistory';
import { destinationLabel } from './pulsoReplySources';
import type { Destination } from './usePulsoWorkspaceBridge';
import { PulseDevice, type PulseReaction } from './pulse/PulseDevice';
import { useHomeExpression } from './pulse/useHomeExpression';
import { playCue } from './feedbackSound';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { usePulseDictation } from './usePulseDictation';
import { useSettings } from './SettingsHost';
import { PulsoDestinationChoice } from './PulsoDestinationChoice';
import { PulsoGooglePermission } from './PulsoGooglePermission';
import { Transcript } from './PulsoTranscript';
import { PulsoTurnEntries } from './PulsoTurnEntries';
import { GmailPreview, gmailPreview, GoogleResultLinks, VerifyGmail } from './PulsoGoogleResult';
import { ReplyTasks } from './PulsoTasks';
import { PulsoReply, ReplyNavigation } from './PulsoReply';
import { MessageAttachments, useAttachmentDraft, useAttachmentDrop } from './PulsoAttachments';
import { originalContext, PulsoOrigin, screenKey, usePulsoContext } from './PulsoContext';
import { PulsoMessageActions } from './PulsoMessageActions';
import { PulsoQuotes, useQuoteSelection } from './PulsoQuotes';
import { MentionText, mentionName } from './PulsoMentions';
import { PulsoComposer } from './PulsoComposer';
import {
  agentApi,
  emptyReferences,
  referencesOf,
  decide,
  desktopAction,
  detailObject,
  sendTurn,
  stopTurn,
  webDemo,
  type Detail,
  type Entry,
  type Snapshot,
} from './pulsoAgentApi';
import './pulso-agent.css';

const statusName: Record<string, string> = {
  working: 'Consultando',
  pending: 'Esperando confirmación',
  executing: 'Guardando',
  saved: 'Guardado',
  read: 'Consultado',
  cancelled: 'Cancelado',
  failed: 'Falló',
  interrupted: 'Interrumpido',
};

const labels: Record<string, string> = {
  title: 'Operación',
  summary: 'Resumen',
  action: 'Acción',
  changes: 'Cambios',
  before: 'Antes',
  after: 'Después',
  totalsBefore: 'Totales anteriores',
  totalsAfter: 'Totales resultantes',
  path: 'Archivo',
  amountCents: 'Importe en centavos',
  paidOn: 'Fecha efectiva',
  dueDate: 'Vencimiento',
  period: 'Cuota',
  target: 'Destino',
  kind: 'Tipo',
  message: 'Resultado',
  receipt: 'Comprobante',
  detail: 'Detalle',
  diff: 'Diferencias',
  text: 'Texto',
  type: 'Operación',
};
const previewOrder = [
  'title',
  'Cliente',
  'Servicio',
  'Importe',
  'Períodos cubiertos',
  'Fecha efectiva',
  'Vencimiento',
];
function previewPriority(key: string) {
  const index = previewOrder.indexOf(key);
  return index < 0 ? previewOrder.length : index;
}
function Preview({ value }: { value: Detail }) {
  if (value == null) return null;
  if (typeof value !== 'object')
    return <span>{typeof value === 'boolean' ? (value ? 'Sí' : 'No') : String(value)}</span>;
  if (Array.isArray(value))
    return (
      <ul>
        {value.map((item, i) => (
          <li key={i}>
            <Preview value={item} />
          </li>
        ))}
      </ul>
    );
  return (
    <dl>
      {Object.entries(value)
        .filter(
          ([key, item]) =>
            item != null && !['key', 'beforeHash', 'afterHash', 'target', 'canRestore'].includes(key)
        )
        .sort(([a], [b]) => previewPriority(a) - previewPriority(b))
        .map(([key, item]) => (
          <div key={key}>
            <dt>{labels[key] ?? key}</dt>
            <dd>
              <Preview value={item} />
            </dd>
          </div>
        ))}
    </dl>
  );
}

function mergeEntries(earlier: Entry[], newer: Entry[]) {
  return [...new Map([...earlier, ...newer].map((row) => [row.id, row])).values()].sort(
    (a, b) => a.id - b.id
  );
}

type Props = { compact?: boolean; onVoiceSettings?: () => void; workspace?: Presence };
function hasDraft(value: ReturnType<typeof useAttachmentDraft>) {
  return !!(
    value.draft ||
    value.edit ||
    value.files.length ||
    value.reading ||
    value.references.quotes.length ||
    value.references.screens.length ||
    value.context
  );
}
type FeedbackEvent = { run: string; phase: PulseReaction | 'pending'; id?: number };

export function PulsoAgent({ compact = false, onVoiceSettings, workspace }: Props) {
  const [state, setState] = useState<Snapshot>();
  const [sending, setSending] = useState(false);
  const homeDraft = useAttachmentDraft(state?.owner, false, sending);
  const floatingDraft = useAttachmentDraft(state?.owner, true, sending);
  const floating = workspace?.active ? workspace : undefined;
  const [showHomeDraft, setShowHomeDraft] = useState(false);
  const bothDrafts = !!workspace && !floating && hasDraft(homeDraft) && hasDraft(floatingDraft);
  const continuing =
    !!workspace &&
    !floating &&
    !(bothDrafts && showHomeDraft) &&
    (hasDraft(floatingDraft) || (!!workspace.request && !hasDraft(homeDraft)));
  const attachments = floating || continuing ? floatingDraft : homeDraft;
  const drop = useAttachmentDrop(
    attachments,
    !sending && (!floating || (floating.expanded && (floating.sidebar || !state?.busy)))
  );
  // Keep the draft while consulting other screens. Entering another checklist
  // changes the automatic destination, never an explicit selection or a sent turn.
  const { draftScreen, setDraftScreen } = floatingDraft;
  const composing = hasDraft(floatingDraft);
  const autoContext =
    attachments === floatingDraft && composing && draftScreen
      ? draftScreen
      : continuing
        ? workspace?.anchor
        : undefined;
  const context = usePulsoContext(
    workspace,
    state?.owner,
    attachments.context === undefined ? autoContext : attachments.context,
    attachments.setContext,
    attachments.references.screens,
    (screens) => attachments.setReferences((prev) => ({ ...prev, screens }))
  );
  useLayoutEffect(() => {
    if (floating || !bothDrafts) setShowHomeDraft(false);
  }, [!!floating, bothDrafts]);
  useLayoutEffect(() => {
    if (!floating?.expanded || floatingDraft.edit) return;
    if (floating.request?.blockId || floating.request?.date) {
      // A block belongs to the visible editor. A specific calendar day can
      // also be used from other sections before starting the message.
      const target = { ...floating.screen, label: floating.label };
      floatingDraft.setContext(floating.request.date ? target : undefined);
      setDraftScreen(composing ? target : undefined);
    }
  }, [workspace?.request]);
  useLayoutEffect(() => {
    if (!state?.owner || floatingDraft.edit) return;
    if (!composing || floatingDraft.context !== undefined) setDraftScreen(undefined);
    else {
      const current = workspace?.anchor;
      setDraftScreen((previous) =>
        current?.checklistId && current.checklistId !== previous?.checklistId
          ? current
          : (previous ?? current)
      );
    }
  }, [composing, state?.owner, floatingDraft.edit, floatingDraft.context, workspace?.anchor, setDraftScreen]);
  const accepted = useRef<{ ticket: string; clear: () => void } | undefined>(undefined);
  const [entries, setEntries] = useState<Entry[]>([]);
  const loadingBefore = useRef<symbol | null>(null);
  const [engaged, setEngaged] = useState(false);
  useLayoutEffect(() => {
    if (workspace && !workspace.active && workspace.request && entries.length) setEngaged(true);
  }, [workspace?.active, workspace?.sidebar, workspace?.request]);
  const [sent, setSent] = useState(0);
  const [end, setEnd] = useState(false);
  const [showHistory, setHistory] = useState(false);
  const [historyFocus, setHistoryFocus] = useState<number | null>(null);
  const { target: settings, openSettings } = useSettings();
  const { draft, setDraft } = attachments;
  const quote = useQuoteSelection();
  const { mentions, quotes } = attachments.references;
  const favoriteIds = useMemo(() => new Set(state?.favorites), [state?.favorites]);
  const [error, setError] = useState('');
  const [delta, setDelta] = useState('');
  const [reaction, setReaction] = useState<{ kind: PulseReaction }>();
  const [replyHint, setReplyHint] = useState<string>();
  const [thinking, setThinking] = useState(false);
  const [review, setReview] = useState<{ id: number | null }>();
  const agentRoot = useRef<HTMLElement>(null);
  const activeRun = useRef<string | undefined>(undefined);
  const revision = useRef(0);
  const streamedText = useDeferredValue(delta);
  const request = useRef(0);
  const owner = useRef('');
  const input = useRef<HTMLTextAreaElement>(null);
  const submitting = useRef(false);
  const reduced = useReducedMotionPreference();
  const refresh = useCallback(async () => {
    const ticket = ++request.current;
    const next = await agentApi<Snapshot>('snapshot');
    if (ticket !== request.current) return;
    const switched = owner.current !== next.owner;
    if (switched) {
      setHistoryFocus(null);
      setHistory(false);
      owner.current = next.owner;
      loadingBefore.current = null;
      setEnd(false);
      setEngaged(false);
    }
    if (
      (next.busy && next.history.some((entry) => entry.run === next.run)) ||
      next.googlePermission ||
      next.destinationChoice ||
      next.history.some((e) => e.status === 'pending')
    )
      setEngaged(true);
    const last = next.history.at(-1);
    if (
      !switched &&
      !next.busy &&
      activeRun.current &&
      last?.run === activeRun.current &&
      last.role === 'assistant'
    ) {
      if (last.status === 'done') setReaction({ kind: 'done' });
      if (last.status === 'cancelled' || last.status === 'interrupted') setReplyHint(undefined);
    }
    setEntries((rows) => mergeEntries(switched ? [] : rows, next.history));
    if (next.history.length < 40) setEnd(true);
    setState(next);
    if (next.draftRevision >= revision.current) {
      activeRun.current = next.run;
      revision.current = next.draftRevision;
      setDelta(next.draft);
    }
  }, []);
  useEffect(() => {
    let active = true;
    let hintTimer = 0;
    const subscriptions = [
      listen<string>('pulso-turn-accepted', ({ payload }) => {
        if (active && accepted.current?.ticket === payload) {
          accepted.current.clear();
          accepted.current = undefined;
        }
      }),
      listen('pulso-changed', () => {
        if (active) void refresh().catch((e) => setError(String(e)));
      }),
      listen<{ run: string; delta: string; revision: number }>('pulso-delta', ({ payload }) => {
        if (!active || payload.revision <= revision.current) return;
        if (activeRun.current === payload.run && payload.revision === revision.current + 1) {
          revision.current = payload.revision;
          setDelta((t) => t + payload.delta);
        } else {
          void refresh().catch((e) => setError(String(e)));
        }
      }),
      listen<FeedbackEvent>('pulso-feedback', ({ payload }) => {
        if (!active) return;
        if (payload.phase === 'sent') {
          setEngaged(true);
          activeRun.current = payload.run;
          setReplyHint(undefined);
        }
        if (payload.phase !== 'pending') setReaction({ kind: payload.phase });
        if (payload.phase === 'reply') {
          setReplyHint(payload.run);
          window.clearTimeout(hintTimer);
          hintTimer = window.setTimeout(() => setReplyHint(undefined), 950);
        }
      }),
      listen<number | null>('pulso-review-notice', ({ payload }) => {
        if (active) {
          setHistory(false);
          openSettings(undefined);
          setEngaged(true);
          setReview({ id: payload });
        }
      }),
      listen('pulso-focus', () => {
        if (active) input.current?.focus();
      }),
    ];
    void refresh().catch((e) => setError(String(e)));
    return () => {
      active = false;
      request.current++;
      window.clearTimeout(hintTimer);
      subscriptions.forEach((s) => void s.then((f) => f()));
    };
  }, [refresh]);
  useEffect(() => {
    if (!state?.busy || streamedText) {
      setThinking(false);
      return;
    }
    const timer = window.setTimeout(() => setThinking(true), 180);
    return () => window.clearTimeout(timer);
  }, [state?.busy, state?.run, Boolean(streamedText)]);
  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      await refresh().catch((e) => setError(String(e)));
    }
  };
  const voice = usePulseDictation(
    (t) => {
      setDraft((d) => [d.trimEnd(), t].filter(Boolean).join(' '));
      input.current?.focus({ preventScroll: true });
    },
    onVoiceSettings ?? (() => openSettings({ section: 'voice', focus: 'voice' }))
  );
  const listening = voice.phase === 'listening';
  useLayoutEffect(() => {
    voice.cancel();
    setError('');
    setHistory(false);
    setReview(undefined);
  }, [workspace?.expanded, state?.owner, voice.cancel]);
  useEffect(() => {
    if (voice.error) {
      setReaction({ kind: 'error' });
      playCue('error');
    }
  }, [voice.error]);
  const text = draft.trim();
  const favorites = {
    ids: favoriteIds,
    toggle: (id: number) =>
      void run(() => agentApi('favorite', { owner: state?.owner, id, value: !favoriteIds.has(id) })),
  };
  const pending = entries.filter((entry) => entry.status === 'pending').at(-1);
  const needsReview = !!(pending || state?.googlePermission || state?.destinationChoice);
  const current = state?.account.accounts.find((a) => a.id === state.account.activeAccountId);
  const disconnected = !!state && (!current?.signedIn || !current.planEnabled);
  const availability = !state
    ? undefined
    : !current?.signedIn
      ? 'guest'
      : !current.planEnabled
        ? 'plan'
        : 'ready';
  const reportAvailability = workspace?.setAvailability;
  useLayoutEffect(() => {
    reportAvailability?.(availability);
  }, [availability, reportAvailability]);
  const ready = !!state && !disconnected && !needsReview && voice.phase === 'idle';
  const connectionHint = disconnected && !needsReview && (
    <p className="pa-connection" role="status">
      {current?.signedIn ? 'La cuenta no tiene acceso al chat.' : 'ChatGPT está desconectado.'}{' '}
      <button className="text-link" type="button" onClick={() => openSettings({ section: 'account' })}>
        {current?.signedIn ? 'Revisar cuenta' : 'Conectar con ChatGPT'}
      </button>
    </p>
  );
  const [unconfirmed, setUnconfirmed] = useState(false);
  useEffect(() => setUnconfirmed(false), [state?.owner, attachments.draft, workspace?.active]);
  const retryDraft = error && unconfirmed && hasDraft(attachments) && (
    <button className="text-link" type="button" onClick={() => input.current?.focus()}>
      Revisar borrador
    </button>
  );
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (
      (!text && !attachments.files.length) ||
      attachments.reading ||
      submitting.current ||
      context.missing ||
      context.missingExtra ||
      mentions.some((m) => !mentionName(context, m)) ||
      !ready ||
      state.busy
    )
      return;
    submitting.current = true;
    setUnconfirmed(false);
    setSending(true);
    input.current?.focus({ preventScroll: true });
    const ticket = crypto.randomUUID();
    const ids = attachments.files.map((f) => f.id);
    const clear = () => {
      if (owner.current !== state.owner) return;
      setSending(false);
      if (attachments.edit) attachments.finishEdit();
      else {
        setDraft((current) => (current === draft ? '' : current));
        attachments.clear(ids);
        attachments.setContext(undefined);
        attachments.setReferences((prev) => (prev === attachments.references ? emptyReferences : prev));
      }
      setEngaged(true);
      setSent((n) => n + 1);
    };
    accepted.current = { ticket, clear };
    const screens = context.extras.flatMap((item) =>
      item && screenKey(item) !== screenKey(context.active) ? [item] : []
    );
    const origin = attachments === floatingDraft ? workspace?.origin : undefined;
    const openedFrom =
      context.active && origin && !context.hidden(origin) && screenKey(origin) !== screenKey(context.active)
        ? origin
        : undefined;
    const sentFrom =
      context.active &&
      workspace &&
      !context.hidden(workspace.screen) &&
      screenKey(workspace.screen) !== screenKey(context.active)
        ? { ...workspace.screen, label: workspace.label }
        : undefined;
    void run(async () => {
      await sendTurn(
        text || 'Revisá los archivos adjuntos.',
        attachments.files.map(({ name, base64 }) => ({ name, base64 })),
        state.owner,
        ticket,
        context.screen,
        mentions.length || quotes.length || screens.length || openedFrom || sentFrom
          ? {
              mentions: mentions.map((m) => ({
                ...m,
                start: m.start - (draft.length - draft.trimStart().length),
              })),
              quotes,
              screens,
              openedFrom,
              sentFrom,
            }
          : undefined
      );
      if (accepted.current?.ticket === ticket) {
        clear();
        accepted.current = undefined;
      }
    }).finally(() => {
      if (accepted.current?.ticket === ticket && owner.current === state.owner) {
        setUnconfirmed(true);
        if (mentions.length) void context.refresh();
      }
      submitting.current = false;
      setSending(false);
      accepted.current = undefined;
    });
  };
  const inChat = compact || engaged || needsReview;
  const canToggleChat = !compact && entries.length > 0 && !needsReview && !state?.busy;
  const expression = useHomeExpression(
    listening
      ? 'listening'
      : needsReview
        ? 'review'
        : voice.phase !== 'idle'
          ? 'thinking'
          : replyHint || (state?.busy && streamedText)
            ? 'replying'
            : thinking
              ? 'thinking'
              : state?.busy
                ? 'attentive'
                : 'idle',
    reaction,
    compact || !!floating,
    reduced
  );
  function suggest(question: string) {
    setDraft((value) => (value.trim() ? value : question));
    input.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!review || !agentRoot.current) return;
    const row =
      review.id != null
        ? agentRoot.current.querySelector<HTMLElement>(`[data-feedback-entry="${review.id}"]`)
        : Array.from(agentRoot.current.querySelectorAll<HTMLElement>('.pa-entry[data-role="assistant"]')).at(
            -1
          );
    if (!row) return;
    const group = row.closest('details.pa-turn-activity');
    if (group instanceof HTMLDetailsElement) group.open = true;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    setReview(undefined);
  }, [review, state]);
  async function previous(beforeInsert: () => void) {
    const first = entries[0]?.id;
    if (!first || loadingBefore.current || end) return;
    const attempt = Symbol();
    loadingBefore.current = attempt;
    try {
      const next = await agentApi<Snapshot>('snapshot', { before: first });
      if (next.owner !== owner.current || loadingBefore.current !== attempt) return;
      beforeInsert();
      setEntries((rows) => mergeEntries(next.history, rows));
      if (next.history.length < 40) setEnd(true);
    } catch (e) {
      if (loadingBefore.current === attempt) setError(String(e));
    } finally {
      if (loadingBefore.current === attempt) loadingBefore.current = null;
    }
  }

  function openSource(dest: Destination) {
    if (dest.kind === 'message') {
      setHistoryFocus(Number(dest.id));
      setHistory(true);
      return;
    }
    setHistory(false);
    void run(() => desktopAction('workspace', JSON.stringify(dest)));
  }

  const editDisabled = !ready || !!state?.busy || sending || attachments.reading || !!attachments.edit;
  function editMessage(turn: Entry[]) {
    const entry = turn.find((item) => item.role === 'user');
    if (!entry || editDisabled) return;
    const saved = turn.filter((item) => item.role === 'action' && item.status === 'saved').length;
    const warning = saved
      ? 'Pulso ya guardó ' +
        (saved === 1 ? 'un cambio' : saved + ' cambios') +
        ' en este pedido. Revisalo para evitar duplicados.'
      : '';
    setHistory(false);
    setError('');
    void context.refresh();
    attachments.beginEdit(entry, originalContext(entry), warning);
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }

  function previousMessage() {
    const last = entries.filter((item) => item.role === 'user').at(-1);
    if (last) editMessage(entries.filter((item) => item.run === last.run));
  }

  const interrupted = entries.at(-1);
  // Reopen for review. A lost response can follow an already committed tool call.
  const recovery = ((!inChat && !floating) || !interrupted?.text) &&
    interrupted?.role === 'assistant' &&
    (interrupted.status === 'failed' || interrupted.status === 'interrupted') &&
    entries.some((e) => e.run === interrupted.run && e.role === 'user') &&
    !editDisabled && (
      <button
        type="button"
        className="text-link pa-retry"
        onClick={() => editMessage(entries.filter((e) => e.run === interrupted.run))}
      >
        Revisar y reintentar
      </button>
    );
  function row(entry: Entry, step = false, turn: Entry[] = []) {
    const isWorking = entry.role === 'assistant' && entry.status === 'working' && entry.run === state?.run;
    if (entry.role === 'assistant' && !entry.text && !(isWorking && streamedText.trim())) return null;
    const preview = detailObject(entry.preview),
      target = detailObject(preview.target ?? null);
    const detail = detailObject(preview.detail ?? null),
      mail = gmailPreview(preview);
    const label = preview.title ?? preview.resumen ?? detail.title ?? detail.resumen ?? entry.text;
    const content = (
      <>
        {!step && entry.role !== 'user' && entry.role !== 'assistant' && (
          <small>{statusName[entry.status] ?? 'Acción'}</small>
        )}
        {entry.role === 'user' ? (
          <div className="pa-user-body">
            <PulsoOrigin entry={entry} />
            <PulsoQuotes
              items={referencesOf(entry).quotes}
              open={(id) => openSource({ kind: 'message', id: String(id) })}
            />
            <p>
              <MentionText items={referencesOf(entry).mentions} text={entry.text} />
            </p>
            {state && <MessageAttachments key={state.owner} preview={entry.preview} owner={state.owner} />}
          </div>
        ) : step ? (
          <div className="pa-progress" data-phase="step">
            {entry.status === 'cancelled' ? (
              <X size={15} aria-hidden="true" />
            ) : (
              <Check size={15} aria-hidden="true" />
            )}
            <span>
              {entry.status === 'cancelled' && 'Descartado · '}
              {entry.role === 'action' && typeof label === 'string' ? label : entry.text}
            </span>
          </div>
        ) : entry.role === 'assistant' ? (
          <ReplyNavigation.Provider value={openSource}>
            <PulsoReply
              text={isWorking ? streamedText.replace(/\[\[P\d+(?:\]\]|\]?$)/g, '') : entry.text}
              sources={preview.sources}
              prompt={turn.find((item) => item.role === 'user')?.text}
            />
          </ReplyNavigation.Provider>
        ) : (
          <p>{entry.role === 'action' && typeof label === 'string' ? label : entry.text}</p>
        )}
        {(entry.role === 'action' || entry.role === 'tool') &&
          entry.preview != null &&
          (mail && entry.status === 'pending' ? (
            <GmailPreview fields={mail} />
          ) : (
            <details open={entry.status === 'pending'}>
              <summary>Ver detalle</summary>
              {mail ? <GmailPreview fields={mail} /> : <Preview value={entry.preview} />}
            </details>
          ))}
        {entry.status === 'pending' && (
          <div className="pa-buttons">
            <button className="button primary" onClick={() => void run(() => decide(entry.id, true))}>
              {mail && /envi|respond/i.test(String(mail['operación'])) ? 'Confirmar envío' : 'Confirmar'}
            </button>
            <button className="button" onClick={() => void run(() => decide(entry.id, false))}>
              Descartar
            </button>
          </div>
        )}
        {entry.status === 'executing' && !state?.busy && (
          <button className="button" onClick={() => void run(() => decide(entry.id, true))}>
            Comprobar resultado
          </button>
        )}
        {typeof target.kind === 'string' &&
          entry.status !== 'pending' &&
          !(step && (entry.reviews?.length || target.blockId) && entry.status === 'saved') && (
            <button className="text-link" onClick={() => openSource(target as Destination)}>
              {destinationLabel(target as Destination)} <ArrowUpRight size={14} />
            </button>
          )}
        {(entry.role === 'action' || entry.role === 'tool') && state && (
          <GoogleResultLinks preview={preview} owner={state.owner} onError={setError} />
        )}
        {state && mail && entry.status === 'failed' && preview.checkGoogle === true && (
          <VerifyGmail owner={state.owner} id={entry.id} onError={setError} />
        )}
        {preview.canRestore === true && (
          <button
            className="text-link"
            onClick={() => void run(() => agentApi('restoreFile', { id: entry.id }))}
          >
            Recuperar versión anterior
          </button>
        )}
        {!step && (entry.role === 'user' || (entry.role === 'assistant' && entry.status === 'done')) && (
          <PulsoMessageActions
            favorites={favorites}
            entry={entry}
            edit={() => editMessage(turn)}
            disabled={editDisabled}
            cite={
              quote?.id === entry.id && !sending
                ? () => {
                    attachments.setReferences((prev) => ({ ...prev, quotes: [...prev.quotes, quote] }));
                    window.getSelection()?.removeAllRanges();
                    setHistory(false);
                    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
                  }
                : undefined
            }
          />
        )}
        {!step &&
          entry.role === 'assistant' &&
          ['failed', 'interrupted', 'cancelled'].includes(entry.status) &&
          turn.at(-1) === entry &&
          turn.some((item) => item.role === 'user') && (
            <button
              className="text-link pa-recover"
              disabled={editDisabled}
              onClick={() => editMessage(turn)}
            >
              {entry.status === 'cancelled' ? 'Recuperar mensaje' : 'Revisar y reintentar'}
            </button>
          )}
      </>
    );
    return (
      <article
        key={entry.id}
        className="pa-entry"
        data-role={entry.role}
        data-feedback-entry={entry.id}
        tabIndex={-1}
        data-current={entry.run === state?.run || undefined}
        aria-label={entry.role === 'user' ? 'Vos' : entry.role === 'assistant' ? 'Pulso' : undefined}
      >
        {!step &&
        entry.role === 'assistant' &&
        entry.status === 'done' &&
        state &&
        entry.run !== state.run ? (
          <ReplyTasks
            owner={state.owner}
            entry={entry}
            count={state.taskCounts?.[entry.id] ?? 0}
            prompt={turn.find((e) => e.role === 'user')}
            openSource={openSource}
            fragment={quote?.id === entry.id ? quote.text : undefined}
          >
            {content}
          </ReplyTasks>
        ) : (
          content
        )}
      </article>
    );
  }
  const chatPermission = state?.googlePermission && !settings && !showHistory && (
    <PulsoGooglePermission key={state.googlePermission.token} permission={state.googlePermission} />
  );
  const latestRun = pending?.run ?? state?.run ?? entries.at(-1)?.run;
  const transcript = (recent = false, latest = false) => (
    <Transcript
      key={state?.owner}
      recent={recent}
      sent={sent}
      expand={recent && !reduced}
      first={entries[0]?.id}
      previous={!latest && !end && entries.length ? previous : undefined}
    >
      <PulsoTurnEntries
        owner={state?.owner}
        entries={latest ? entries.filter((e) => e.run === latestRun) : entries}
        openSource={openSource}
        renderRow={row}
        activeRun={state?.run}
        streaming={!!streamedText.trim()}
        replyHint={replyHint}
        waiting={
          !!((pending && pending.run === state?.run) || state?.googlePermission || state?.destinationChoice)
        }
      />
      {chatPermission}
      {!latest && !entries.length && !recent && !state?.busy && (
        <p className="pa-empty">Tu conversación con Pulso empieza acá.</p>
      )}
    </Transcript>
  );
  const status = state?.googlePermission ? 'Esperando tu permiso' : pending ? 'Revisar acción' : '';
  const bubble = (
    <AnimatePresence initial={false}>
      {status && (
        <motion.div
          key={pending ? pending.id : status}
          className="pa-feedback-bubble"
          initial={reduced ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.16 }}
        >
          <MessageCircle size={14} aria-hidden="true" />
          <button type="button" onClick={() => setReview({ id: state?.googlePermission ? -1 : pending!.id })}>
            {status}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
  const composer = (
    <PulsoComposer
      input={input}
      draft={draft}
      sent={sent}
      ready={ready}
      busy={!!state?.busy}
      context={context}
      sending={sending}
      onPrevious={previousMessage}
      voice={voice}
      attachments={attachments}
      onSubmit={submit}
      onStop={() => void run(stopTurn)}
    />
  );
  const choice = state?.destinationChoice && (
    <PulsoDestinationChoice
      key={state.destinationChoice.token}
      choice={state.destinationChoice}
      onError={setError}
    />
  );
  const dialogs = (
    <>
      {showHistory && state && (
        <PulsoHistory
          favorites={favorites}
          key={state.owner}
          owner={state.owner}
          focus={historyFocus}
          onFocus={setHistoryFocus}
          onOpen={openSource}
          onClose={() => setHistory(false)}
          renderRow={row}
          permission={state.googlePermission}
        >
          {transcript()}
        </PulsoHistory>
      )}
      {attachments.preview}
    </>
  );
  if (floating) {
    const last = entries.at(-1);
    const lastUser = entries.find((e) => e.run === latestRun && e.role === 'user');
    const newContext =
      !!context.active && detailObject(lastUser?.preview ?? null).contextLabel !== context.active.label;
    const failed = last?.status === 'failed' || last?.status === 'interrupted';
    return (
      <PulsoPresence
        workspace={floating}
        dropEvents={drop.events}
        onContinue={() => {
          setEngaged(entries.length > 0);
          floating.onHome();
          floating.showChat();
        }}
        root={agentRoot}
        input={input}
        mode={expression}
        reaction={reaction}
        busy={!!state?.busy}
        review={needsReview}
        failed={failed || !!error}
        dictationId={voice.dictationId}
        onHistory={() => {
          setHistoryFocus(null);
          setHistory(true);
        }}
      >
        {drop.hint}
        <div className="pa-chat" data-busy={!!state?.busy}>
          {(!!latestRun || needsReview) && transcript(false, !floating.sidebar)}
          {choice}
          {connectionHint}
          {recovery}
          {!disconnected &&
            !context.missing &&
            (!entries.length || newContext) &&
            !needsReview &&
            !state?.busy &&
            !draft &&
            !quotes.length &&
            !context.screens.length &&
            !attachments.files.length && (
              <div className="pf-suggestions">
                {suggestionsFor(context.active ?? { page: 'Inicio' }).map((question) => (
                  <button type="button" key={question} onClick={() => suggest(question)}>
                    <ArrowUpRight size={14} />
                    {question}
                  </button>
                ))}
              </div>
            )}
          {error && (
            <p className="pa-error" role="alert">
              {error} {retryDraft}
            </p>
          )}
          {composer}
        </div>
        {dialogs}
      </PulsoPresence>
    );
  }
  const agent = (
    <section
      ref={agentRoot}
      className={`pa-agent ${compact ? 'pa-compact' : 'pa-home'}`}
      aria-label="Asistente Pulso"
      data-engaged={inChat}
      {...drop.events}
    >
      {!compact && (
        <div className="pl-stage" data-listening={listening}>
          <PulseDevice
            mode={expression}
            simulateVoice={webDemo}
            reaction={reaction}
            paused={reduced}
            label={listening ? 'Terminar dictado con Pulso' : 'Hablar con Pulso'}
            disabled={voice.phase === 'working'}
            dictationId={voice.dictationId}
            onWake={() => void voice.toggle()}
          />
          {bubble}
        </div>
      )}
      {compact && <div className="pa-feedback-strip">{bubble}</div>}
      <div className="pa-chat">
        {drop.hint}
        {compact ? (
          transcript()
        ) : (
          <AnimatePresence key={state?.owner} initial={false}>
            {inChat && transcript(true)}
          </AnimatePresence>
        )}
        {choice}
        {bothDrafts && (
          <button
            type="button"
            className="text-link pa-switch-draft"
            disabled={sending || attachments.reading}
            onClick={() => setShowHomeDraft(!showHomeDraft)}
          >
            {showHomeDraft ? 'Retomar borrador de otra pestaña' : 'Retomar borrador de Inicio'}
          </button>
        )}
        {connectionHint}
        {recovery}
        {composer}
        <div className="pa-toolbar">
          {!compact && canToggleChat && (
            <button
              type="button"
              className="pa-resume"
              onClick={() => {
                setEngaged(!inChat);
                input.current?.focus({ preventScroll: true });
              }}
            >
              {inChat ? <ChevronUp size={14} /> : <MessageCircle size={14} />}
              {inChat ? 'Ocultar conversación' : 'Retomar charla'}
            </button>
          )}
          {workspace && !compact && (
            <button
              type="button"
              className="text-link pa-local"
              disabled={sending || listening || needsReview}
              onClick={workspace.showLocal}
            >
              Anotar una tarea
            </button>
          )}
          <div className="pa-toolbar-links">
            <button className="text-link" onClick={() => openSettings({ section: 'account' })}>
              <Settings2 size={15} />
              Ajustes
            </button>
            {current?.planEnabled && !webDemo && (
              <button className="text-link" onClick={() => void run(() => desktopAction('usage'))}>
                Uso en ChatGPT ↗
              </button>
            )}
            <button
              className="text-link"
              onClick={() => {
                setHistoryFocus(null);
                setHistory(true);
              }}
            >
              <History size={15} /> Historial
            </button>
          </div>
        </div>
        {error && (
          <p className="pa-error" role="alert">
            {error} {retryDraft}{' '}
            {error.includes('compatibilidad con imágenes') && (
              <button
                type="button"
                className="text-link"
                onClick={() => openSettings({ section: 'account' })}
              >
                Elegir modelo
              </button>
            )}
          </p>
        )}
      </div>
      {dialogs}
    </section>
  );
  if (!workspace) return agent;
  return workspace.host && !workspace.localMode ? createPortal(agent, workspace.host) : null;
}
