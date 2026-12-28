import { PulseChat } from '../../PulseChat';
import { usePulseChatSession } from '../../usePulseChatSession';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Check,
  ChevronRight,
  CircleDollarSign,
  Flag,
  Globe2,
  ListChecks,
  Mic,
  Plus,
  Search,
} from 'lucide-react';
import { answerPulse } from '../pulseAssistant';
import type { PriorityKind, SectionId, ShowcaseState } from '../types';
import '../../pulse/pulse.css';

interface PulseProps {
  state: ShowcaseState;
  paused: boolean;
  onSelectSection: (section: SectionId) => void;
  onSelectProject: (id: string) => void;
  onOpenPriority: (id: string) => void;
  onToggleTask: (id: string) => void;
  onToggleVoice: () => void;
  onOpenPalette: () => void;
  onInteractionSound: (cue: 'navigate' | 'open' | 'send') => void;
  onReplySound: () => void;
  onNewProject: () => void;
  onOpenAgents: () => void;
  onQuickAddTask: (text: string) => void;
}

type Reply = ReturnType<typeof answerPulse>;
const navigation: SectionId[] = ['Inicio', 'Proyectos', 'Checklists', 'Vencimientos', 'Finanzas'];
const priorityKinds: PriorityKind[] = ['Dominio', 'Cobro', 'Entrega', 'Aviso'];
const priorityIcons = { Dominio: Globe2, Cobro: CircleDollarSign, Entrega: Flag, Aviso: Bell };
const dayPart = new Intl.DateTimeFormat('es-AR', { weekday: 'long' });
const datePart = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' });
function PulseGlyph({ face = false }: { face?: boolean }) {
  return (
    <span className={face ? 'pl-glyph pl-eyes' : 'pl-glyph'} aria-hidden="true">
      <i />
      <i />
      {!face && <i />}
    </span>
  );
}

export function VariantPulse({
  state,
  paused,
  onSelectSection,
  onSelectProject,
  onOpenPriority,
  onToggleTask,
  onToggleVoice,
  onOpenPalette,
  onInteractionSound,
  onNewProject,
  onOpenAgents,
  onQuickAddTask,
  onReplySound,
}: PulseProps) {
  const session = usePulseChatSession<NonNullable<Reply['action']>>();
  const now = new Date();
  const { checklist, agents } = state;
  const next = checklist.tasks.find((t) => !t.done);
  const done = checklist.tasks.filter((t) => t.done).length;
  const pct = checklist.tasks.length ? (done / checklist.tasks.length) * 100 : 0;
  const pending = state.priorities.filter(
    (p) => !p.resolved && p.daysLeft <= 7 && (p.kind !== 'Cobro' || p.daysLeft < 0)
  );
  const featured = priorityKinds.flatMap((kind) =>
    pending
      .filter((p) => p.kind === kind)
      .sort((a, b) => a.daysLeft - b.daysLeft)
      .slice(0, 1)
  );
  const currentDate = datePart.format(now);

  function navigate(section: SectionId) {
    onInteractionSound('navigate');
    onSelectSection(section);
  }
  function runAction(action: NonNullable<Reply['action']>) {
    switch (action.type) {
      case 'priority':
        if (action.id) onOpenPriority(action.id);
        break;
      case 'project':
        if (action.id) onSelectProject(action.id);
        break;
      case 'checklist':
        navigate('Checklists');
        break;
      case 'agents':
        onOpenAgents();
        break;
      case 'calendar':
        navigate('Vencimientos');
        break;
      case 'finance':
        navigate('Finanzas');
        break;
    }
  }

  return (
    <div className="pl-root">
      <header className="pl-header">
        <div className="pl-header-inner">
          <button className="pl-brand" onClick={() => navigate('Inicio')} aria-label="Pulso, ir a Inicio">
            <img src="/mark.svg" width="28" height="28" alt="" />
            Pulso
          </button>
          <nav aria-label="Secciones de Pulso" className="pl-nav">
            {navigation.map((s) => (
              <button key={s} aria-current={s === 'Inicio' ? 'page' : undefined} onClick={() => navigate(s)}>
                {s}
              </button>
            ))}
          </nav>
          <div className="pl-header-actions">
            <button
              className="pl-search"
              aria-label="Buscar o anotar (Ctrl+K)"
              onClick={onOpenPalette}
              title="Buscar o anotar"
            >
              <Search size={15} />
              <kbd>Ctrl K</kbd>
            </button>
            <button
              className="pl-voice"
              aria-label="Dictado por voz"
              title="Dictado por voz"
              aria-pressed={state.voice.listening}
              onClick={onToggleVoice}
            >
              <Mic size={16} />
            </button>
            <button className="pl-new" onClick={onNewProject}>
              <Plus size={15} />
              Nuevo proyecto
            </button>
          </div>
        </div>
      </header>
      <main className="pl-desk">
        <section className="pl-companion" aria-labelledby="pl-title">
          <div className="pl-companion-head">
            <div className="pl-companion-name">
              <span className="pl-device-brand">
                <PulseGlyph face />
              </span>
              <div>
                <h1 id="pl-title">Pulso</h1>
                <p>Asistente de tu espacio</p>
              </div>
            </div>
            <span className="pl-local">
              <i />
              Demo local
            </span>
          </div>
          <PulseChat
            session={session}
            paused={paused}
            listening={state.voice.listening}
            onAction={runAction}
            onInteractionSound={onInteractionSound}
            onReplySound={onReplySound}
            onAnswer={(question) => {
              const result = answerPulse(question, state);
              if (result.task) onQuickAddTask(result.task);
              return result;
            }}
          />
        </section>
        <aside className="pl-day" aria-labelledby="pl-day-title">
          <p className="pl-date">{dayPart.format(now)}</p>
          <h2 id="pl-day-title">{currentDate}</h2>
          <dl className="pl-metrics">
            {[
              [pending.filter((p) => p.kind === 'Dominio').length, 'Dominios a revisar'],
              [pending.filter((p) => p.kind === 'Cobro').length, 'Cobros atrasados'],
              [state.projects.filter((p) => p.status !== 'Pausado').length, 'Proyectos activos'],
            ].map(([value, label]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{String(value).padStart(2, '0')}</dd>
              </div>
            ))}
          </dl>
          <section className="pl-checklist" aria-labelledby="pl-checklist-title">
            <div className="pl-section-head">
              <h2 id="pl-checklist-title">Última checklist</h2>
              <ListChecks size={16} />
            </div>
            <button className="pl-check-name" onClick={() => navigate('Checklists')}>
              <span>{checklist.projectName}</span>
              <strong>{checklist.name}</strong>
            </button>
            <div className="pl-progress-label">
              <span>Completadas</span>
              <b>
                {done} / {checklist.tasks.length}
              </b>
            </div>
            <div
              className="pl-track"
              role="meter"
              aria-label="Progreso de checklist"
              aria-valuenow={Math.round(pct)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <i style={{ width: pct + '%' }} />
            </div>
            {next && (
              <button
                className="pl-next"
                aria-label={'Completar tarea: ' + next.text}
                onClick={() => onToggleTask(next.id)}
              >
                <span>
                  <Check size={10} />
                </span>
                {next.text}
              </button>
            )}
            <button className="pl-text-action" onClick={() => navigate('Checklists')}>
              Abrir checklist
              <ArrowRight size={13} />
            </button>
          </section>
        </aside>
        <aside className="pl-activity">
          <section aria-labelledby="pl-prio-title">
            <div className="pl-section-head">
              <h2 id="pl-prio-title">Prioridades</h2>
              <span className="pl-count">{String(pending.length).padStart(2, '0')}</span>
            </div>
            <ul className="pl-priorities">
              {featured.map((p) => {
                const Icon = priorityIcons[p.kind];
                return (
                  <li key={p.id}>
                    <button onClick={() => onOpenPriority(p.id)}>
                      <Icon size={15} />
                      <span>
                        <small>
                          {p.kind} · {p.timingLabel}
                        </small>
                        <strong>{p.name}</strong>
                      </span>
                      <ChevronRight size={12} />
                    </button>
                  </li>
                );
              })}
            </ul>
            {!pending.length && <p className="pl-empty">Todo al día.</p>}
            <button className="pl-text-action" onClick={() => navigate('Vencimientos')}>
              Abrir agenda <ArrowRight size={13} />
            </button>
          </section>
          <section className="pl-radar" aria-labelledby="pl-radar-title">
            <div className="pl-section-head">
              <h2 id="pl-radar-title">Agentes locales</h2>
              <button onClick={onOpenAgents} aria-label="Abrir radar de agentes">
                <ArrowUpRight size={16} />
              </button>
            </div>
            {(['antigravity', 'codex'] as const).map((provider) => {
              const sessions = agents.sessions.filter((s) => s.provider === provider);
              const running = sessions.some((s) => s.status === 'running');
              const waiting = sessions.some((s) => s.status === 'waiting');
              return (
                <button key={provider} className="pl-agent" onClick={onOpenAgents}>
                  <span className="pl-agent-mark" data-running={running} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <strong>{provider === 'codex' ? 'Codex' : 'Antigravity'}</strong>
                  <small>{running ? 'En actividad' : waiting ? 'En espera' : 'En reposo'}</small>
                </button>
              );
            })}
            <div className="pl-quota">
              {[
                [5, agents.codex5hPercent],
                [7, agents.codex7dPercent],
              ].map(([period, value]) => (
                <div key={period}>
                  <span>
                    Codex · {period === 5 ? '5 h' : '7 días'}
                    <b>{value}%</b>
                  </span>
                  <div className="pl-track">
                    <i style={{ width: value + '%' }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </main>
    </div>
  );
}
