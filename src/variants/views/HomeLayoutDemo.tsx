import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Bell,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Clock3,
  Flag,
  FolderOpen,
  Globe2,
  House,
  Keyboard,
  Mic,
  Square,
  Wallet,
  X,
} from 'lucide-react';
import { PulseDevice } from '../../pulse/PulseDevice';
import type { PulseMode } from '../../pulse/pulseFace';
import { usePulseChatSession } from '../../usePulseChatSession';
import type { Panel } from '../components/WorkspaceInspector';
import { formatCompactTokens } from '../data';
import { answerPulse } from '../pulseAssistant';
import type { ShowcaseAgentsState, ShowcasePriority, ShowcaseState } from '../types';
import '../styles/home-layout-demo.css';

const layouts = [
  { id: 'halo', label: 'Halo' },
  { id: 'horizonte', label: 'Horizonte' },
  { id: 'a-demanda', label: 'A demanda' },
] as const;
type Layout = (typeof layouts)[number]['id'];
type Action = NonNullable<ReturnType<typeof answerPulse>['action']>;
type Dictation = 'idle' | 'listening' | 'review';

const priorityIcons = { Dominio: Globe2, Cobro: CircleDollarSign, Entrega: Flag, Aviso: Bell };
const speechExample = '¿Qué vence hoy?';
const formatDate = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
const sessionStatus = { running: 'En actividad', waiting: 'En espera', idle: 'En reposo' };

export function getHomeLayout(value: string | null) {
  return layouts.find((layout) => layout.id === value)?.id;
}

function DemoDialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      className="pd-dialog"
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="pd-icon" aria-label="Cerrar" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

function Quota({ label, value, reset }: { label: string; value: number; reset: string }) {
  return (
    <div className="pd-quota" title={`Reinicio en ${reset}`}>
      <div className="pd-quota-label">
        <span>{label}</span>
        <strong>{value}%</strong>
      </div>
      <div
        className="pd-quota-track"
        role="meter"
        aria-label={`Cuota de Codex · ${label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-valuetext={`${value}% usado. Reinicio en ${reset}`}
      >
        <span style={{ '--quota-fill': `${value}%` } as CSSProperties}>
          <i />
          <b />
        </span>
      </div>
      <small className="pd-quota-reset">Reinicio en {reset}</small>
    </div>
  );
}

function Agents({ agents, onOpen }: { agents: ShowcaseAgentsState; onOpen: () => void }) {
  function status(provider: 'codex' | 'antigravity') {
    const sessions = agents.sessions.filter((session) => session.provider === provider);
    if (sessions.some((session) => session.status === 'running')) return 'running';
    if (sessions.some((session) => session.status === 'waiting')) return 'waiting';
    return 'idle';
  }
  const codex = status('codex');
  const antigravity = status('antigravity');
  const tokens = agents.agInputTokens + agents.agOutputTokens;
  const inputShare = tokens ? (agents.agInputTokens / tokens) * 100 : 0;

  return (
    <section className="pd-agents" aria-label="Agentes locales">
      <div className="pd-section-heading">
        <h2>Agentes locales</h2>
        <button
          type="button"
          className="pd-icon"
          title="Abrir detalle de agentes"
          aria-label="Abrir detalle de agentes"
          onClick={onOpen}
        >
          <ArrowUpRight size={16} />
        </button>
      </div>
      <div className="pd-providers">
        <div className="pd-provider pd-provider-codex">
          <div className="pd-provider-name">
            <strong>Codex</strong>
            <span className="pd-provider-state" data-status={codex}>
              <i />
              {sessionStatus[codex]}
            </span>
          </div>
          <div className="pd-quotas">
            <Quota label="5 h" value={agents.codex5hPercent} reset={agents.codex5hReset} />
            <Quota label="7 días" value={agents.codex7dPercent} reset={agents.codex7dReset} />
          </div>
        </div>
        <div className="pd-provider pd-provider-antigravity">
          <div className="pd-provider-name">
            <strong>Antigravity</strong>
            <span className="pd-provider-state" data-status={antigravity}>
              <i />
              {sessionStatus[antigravity]}
            </span>
          </div>
          <div className="pd-quota-label">
            <span>Tokens · 24 h</span>
            <strong>{formatCompactTokens(tokens)}</strong>
          </div>
          <div
            className="pd-token-track"
            style={{ '--token-input': `${inputShare}%` } as CSSProperties}
            aria-hidden="true"
          >
            <i />
            <b />
          </div>
          <p
            className="pd-token-footnote"
            title={`Entrada: ${agents.agInputTokens} · Salida: ${agents.agOutputTokens}`}
          >
            <span>
              <i />
              Entrada
            </span>
            <span>
              <i />
              Salida
            </span>
            <span>Sin cuota visible</span>
          </p>
        </div>
      </div>
    </section>
  );
}

function Summary({
  pending,
  state,
  onSelect,
}: {
  pending: ShowcasePriority[];
  state: ShowcaseState;
  onSelect: (section: 'Proyectos' | 'Vencimientos' | 'Finanzas') => void;
}) {
  return (
    <section className="pd-summary" aria-label="Resumen del día">
      <h2>{formatDate.format(new Date())}</h2>
      <div className="pd-metrics">
        <button type="button" onClick={() => onSelect('Vencimientos')}>
          <Globe2 size={15} />
          <strong>{pending.filter((item) => item.kind === 'Dominio').length}</strong>
          <span>Dominios a revisar</span>
        </button>
        <button type="button" onClick={() => onSelect('Finanzas')}>
          <CircleDollarSign size={15} />
          <strong>{pending.filter((item) => item.kind === 'Cobro').length}</strong>
          <span>Cobros atrasados</span>
        </button>
        <button type="button" onClick={() => onSelect('Proyectos')}>
          <FolderOpen size={15} />
          <strong>{state.projects.filter((project) => project.status !== 'Pausado').length}</strong>
          <span>Proyectos activos</span>
        </button>
      </div>
    </section>
  );
}

function PriorityRows({ items, onOpen }: { items: ShowcasePriority[]; onOpen: (id: string) => void }) {
  return items.length ? (
    <ul className="pd-priorities">
      {items.map((item) => {
        const Icon = priorityIcons[item.kind];
        return (
          <li key={item.id}>
            <button type="button" onClick={() => onOpen(item.id)}>
              <Icon size={16} data-urgency={item.urgency} aria-hidden="true" />
              <span>
                <strong>{item.name}</strong>
                <small>{item.timingLabel}</small>
              </span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  ) : (
    <p className="pd-empty">Todo al día.</p>
  );
}

function DemoDock({ onOpen, onTalk }: { onOpen: (panel: Panel) => void; onTalk: () => void }) {
  const profileId = useId();
  return (
    <div className="pd-dock">
      <nav aria-label="Navegación de Pulso">
        <button
          type="button"
          aria-current="page"
          aria-label="Inicio"
          title="Inicio"
          onClick={() => window.scrollTo(0, 0)}
        >
          <House size={19} />
        </button>
        <button
          type="button"
          aria-label="Proyectos"
          title="Proyectos"
          onClick={() => onOpen({ kind: 'Proyectos' })}
        >
          <FolderOpen size={19} />
        </button>
        <button
          type="button"
          aria-label="Checklists"
          title="Checklists"
          onClick={() => onOpen({ kind: 'Checklists' })}
        >
          <ClipboardList size={19} />
        </button>
        <button
          type="button"
          aria-label="Vencimientos"
          title="Vencimientos"
          onClick={() => onOpen({ kind: 'Vencimientos' })}
        >
          <CalendarDays size={19} />
        </button>
        <button
          type="button"
          aria-label="Finanzas"
          title="Finanzas"
          onClick={() => onOpen({ kind: 'Finanzas' })}
        >
          <Wallet size={19} />
        </button>
      </nav>
      <button
        type="button"
        className="pd-profile"
        aria-label="Perfil de Alex"
        title="Perfil de Alex"
        popoverTarget={profileId}
      >
        A
      </button>
      <div className="pd-profile-menu" id={profileId} popover="auto" aria-label="Perfil de Alex">
        <strong>Alex</strong>
        <button type="button" popoverTarget={profileId} popoverTargetAction="hide" onClick={onTalk}>
          <Mic size={15} /> Dictado de prueba
        </button>
        <button
          type="button"
          popoverTarget={profileId}
          popoverTargetAction="hide"
          onClick={() => onOpen({ kind: 'Agentes' })}
        >
          <ArrowUpRight size={15} /> Agentes locales
        </button>
        <button
          type="button"
          popoverTarget={profileId}
          popoverTargetAction="hide"
          onClick={() => onOpen({ kind: 'Datos y copias' })}
        >
          <FolderOpen size={15} /> Datos y copias
        </button>
      </div>
    </div>
  );
}

export function HomeLayoutDemo({
  layout,
  state,
  paused,
  onOpen,
  onQuickAddTask,
  inspector,
}: {
  layout: Layout;
  state: ShowcaseState;
  paused: boolean;
  onOpen: (panel: Panel) => void;
  onQuickAddTask: (text: string) => void;
  inspector: ReactNode;
}) {
  const session = usePulseChatSession<Action>();
  const [dictation, setDictation] = useState<Dictation>('idle');
  const [transcript, setTranscript] = useState('');
  const [writerOpen, setWriterOpen] = useState(false);
  const [detail, setDetail] = useState<'attention' | 'history'>();
  const [replying, setReplying] = useState(false);
  const writer = useRef<HTMLInputElement>(null);
  const talk = useRef<HTMLButtonElement>(null);
  const replyTimer = useRef<number | undefined>(undefined);
  const composer = useId();
  const latestTurn = session.turns.at(-1);
  const pending = state.priorities.filter(
    (item) => !item.resolved && item.daysLeft <= 7 && (item.kind !== 'Cobro' || item.daysLeft < 0)
  );
  const featured = [...pending].sort((a, b) => Math.abs(a.daysLeft) - Math.abs(b.daysLeft));
  const composerOpen = dictation === 'review' || layout === 'horizonte' || writerOpen;
  const editingTranscript = dictation === 'review';
  const draft = editingTranscript ? transcript : session.draft;
  const mode: PulseMode =
    dictation === 'listening'
      ? 'listening'
      : latestTurn && !latestTurn.reply
        ? 'thinking'
        : replying
          ? 'replying'
          : 'idle';

  useEffect(() => () => window.clearTimeout(replyTimer.current), []);
  useEffect(() => {
    if (dictation !== 'listening') return;
    const partial = window.setTimeout(() => setTranscript('¿Qué vence…'), 450);
    const final = window.setTimeout(() => {
      setTranscript(speechExample);
      setDictation('review');
    }, 1520);
    return () => {
      window.clearTimeout(partial);
      window.clearTimeout(final);
    };
  }, [dictation]);
  useEffect(() => {
    if (dictation === 'review' || writerOpen) writer.current?.focus({ preventScroll: true });
  }, [dictation, writerOpen]);

  function startOrStop() {
    setWriterOpen(false);
    if (dictation === 'listening') {
      setTranscript(speechExample);
      setDictation('review');
    } else {
      setTranscript('');
      setDictation('listening');
    }
  }

  function cancelDictation() {
    setDictation('idle');
    talk.current?.focus({ preventScroll: true });
  }

  function send() {
    const question = draft.trim();
    if (!question) return;
    setDictation('idle');
    setWriterOpen(false);
    setReplying(false);
    window.clearTimeout(replyTimer.current);
    void session.send(
      question,
      (text) => {
        const result = answerPulse(text, state);
        if (result.task) onQuickAddTask(result.task);
        return result;
      },
      paused,
      () => {
        setReplying(true);
        replyTimer.current = window.setTimeout(() => setReplying(false), 1400);
      }
    );
  }

  function openPriority(id: string) {
    setDetail(undefined);
    onOpen({ kind: 'Prioridad', id });
  }

  function runAction(action: Action) {
    setDetail(undefined);
    switch (action.type) {
      case 'priority':
        if (action.id) openPriority(action.id);
        break;
      case 'project':
        if (action.id) onOpen({ kind: 'Proyecto', id: action.id });
        break;
      case 'checklist':
        onOpen({ kind: 'Checklists' });
        break;
      case 'agents':
        onOpen({ kind: 'Agentes' });
        break;
      case 'calendar':
        onOpen({ kind: 'Vencimientos' });
        break;
      case 'finance':
        onOpen({ kind: 'Finanzas' });
        break;
    }
  }

  return (
    <div className="pd-root" data-layout={layout} data-paused={paused}>
      <header className="pd-preview-bar">
        <span className="pd-brand">
          <img src="/mark.svg" width="24" height="24" alt="" />
          <strong>Pulso</strong>
          <span>Demo de Inicio</span>
        </span>
        <nav aria-label="Comparar variantes de Inicio">
          {layouts.map((item) => (
            <a
              key={item.id}
              aria-current={layout === item.id ? 'page' : undefined}
              href={`?inicio=${item.id}`}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <a className="pd-app-link" href="/">
          Inicio actual <ArrowUpRight size={14} />
        </a>
      </header>

      <main className="pd-layout">
        <section className="pd-companion" aria-labelledby="pd-title">
          <h1 id="pd-title">Pulso</h1>
          <div className="pd-scene" data-listening={dictation === 'listening'} data-replying={replying}>
            <PulseDevice mode={mode} paused={paused} onWake={startOrStop} />
          </div>

          <div className="pd-conversation">
            <div className="pd-talk-controls">
              <button
                type="button"
                className="pd-talk"
                ref={talk}
                onClick={startOrStop}
                aria-pressed={dictation === 'listening'}
              >
                {dictation === 'listening' ? <Square size={13} /> : <Mic size={16} />}
                {dictation === 'listening' ? 'Terminar dictado' : 'Hablar con Pulso'}
              </button>
              {layout !== 'horizonte' && (
                <button
                  type="button"
                  className="pd-icon pd-write"
                  aria-expanded={composerOpen}
                  aria-controls={composerOpen ? composer : undefined}
                  aria-label="Escribir a Pulso"
                  title="Escribir a Pulso"
                  onClick={() => {
                    setDictation('idle');
                    setWriterOpen((open) => !open);
                  }}
                >
                  <Keyboard size={17} />
                </button>
              )}
              <button
                type="button"
                className="pd-icon pd-history"
                title="Historial"
                aria-label="Ver historial de conversación"
                onClick={() => setDetail('history')}
              >
                <Clock3 size={17} />
              </button>
            </div>
            <div className="pd-response-slot">
              {dictation === 'listening' ? (
                <div className="pd-listening" role="status">
                  <span className="pd-wave" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>
                    <strong>Dictado simulado</strong>
                    <small>{transcript || 'Escuchando…'}</small>
                  </span>
                  <button
                    type="button"
                    className="pd-icon"
                    aria-label="Cancelar dictado"
                    onClick={cancelDictation}
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : composerOpen ? (
                <form
                  className="pd-composer"
                  id={composer}
                  data-review={editingTranscript}
                  onSubmit={(event) => {
                    event.preventDefault();
                    send();
                  }}
                >
                  {editingTranscript && (
                    <label htmlFor={`${composer}-input`}>Revisá la transcripción de prueba</label>
                  )}
                  <div>
                    <input
                      id={`${composer}-input`}
                      ref={writer}
                      aria-label={editingTranscript ? undefined : 'Mensaje para Pulso'}
                      placeholder="Escribí un mensaje…"
                      maxLength={500}
                      value={draft}
                      onChange={(event) =>
                        editingTranscript
                          ? setTranscript(event.target.value)
                          : session.setDraft(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Escape' && editingTranscript) cancelDictation();
                      }}
                    />
                    {editingTranscript && (
                      <button
                        type="button"
                        className="pd-icon"
                        aria-label="Descartar transcripción"
                        onClick={cancelDictation}
                      >
                        <X size={16} />
                      </button>
                    )}
                    <button
                      type="submit"
                      className="pd-send"
                      aria-label="Enviar a Pulso"
                      title="Enviar"
                      disabled={!draft.trim()}
                    >
                      <ArrowUp size={17} />
                    </button>
                  </div>
                </form>
              ) : null}
              {dictation === 'idle' && latestTurn && (
                <div className="pd-answer" role="status">
                  <p>{latestTurn.reply?.text.split('\n')[0] ?? 'Pensando…'}</p>
                  {latestTurn.reply && (
                    <button
                      type="button"
                      aria-label="Leer respuesta completa"
                      title="Leer respuesta completa"
                      className="pd-icon"
                      onClick={() => setDetail('history')}
                    >
                      <ArrowDownRight size={16} />
                    </button>
                  )}
                </div>
              )}
              {dictation === 'idle' && !latestTurn && !composerOpen && (
                <p className="pd-hint">Tocá a Pulso para probar el dictado.</p>
              )}
            </div>
          </div>
        </section>

        <div className="pd-context">
          <Summary pending={pending} state={state} onSelect={(kind) => onOpen({ kind })} />
          <section className="pd-attention" aria-label="Requiere atención">
            <div className="pd-section-heading">
              {layout === 'a-demanda' ? (
                <button className="pd-attention-trigger" type="button" onClick={() => setDetail('attention')}>
                  <Bell size={16} />
                  <strong>Requiere atención</strong>
                  <span>{pending.length}</span>
                  <ArrowUpRight size={15} />
                </button>
              ) : (
                <>
                  <h2>
                    Requiere atención <span>{pending.length}</span>
                  </h2>
                  <button
                    type="button"
                    className="pd-icon"
                    title="Ver todos los pendientes"
                    aria-label="Ver todos los pendientes"
                    onClick={() => setDetail('attention')}
                  >
                    <ArrowRight size={16} />
                  </button>
                </>
              )}
            </div>
            {layout !== 'a-demanda' && <PriorityRows items={featured.slice(0, 2)} onOpen={openPriority} />}
          </section>
          <Agents agents={state.agents} onOpen={() => onOpen({ kind: 'Agentes' })} />
        </div>
      </main>

      <DemoDock onOpen={onOpen} onTalk={startOrStop} />
      {detail === 'attention' && (
        <DemoDialog title="Requiere atención" onClose={() => setDetail(undefined)}>
          <PriorityRows items={featured} onOpen={openPriority} />
        </DemoDialog>
      )}
      {detail === 'history' && (
        <DemoDialog title="Conversación con Pulso" onClose={() => setDetail(undefined)}>
          {!session.turns.length && <p className="pd-empty">Todavía no hay mensajes en esta demo.</p>}
          <div className="pd-history-list" role="log">
            {session.turns.map((turn) => (
              <article key={turn.id}>
                <small>Vos</small>
                <p>{turn.question}</p>
                <small>Pulso</small>
                <p>{turn.reply?.text ?? 'Pensando…'}</p>
                {turn.reply?.action && (
                  <button
                    type="button"
                    className="pd-history-action"
                    onClick={() => runAction(turn.reply!.action!)}
                  >
                    {turn.reply.action.label} <ArrowUpRight size={14} />
                  </button>
                )}
              </article>
            ))}
          </div>
        </DemoDialog>
      )}
      {inspector}
    </div>
  );
}
