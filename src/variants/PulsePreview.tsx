import { useCallback, useEffect, useState } from 'react';
import { VOICE_SAMPLE_PHRASES, createInitialShowcaseState, formatArs } from './data';
import { sound } from '../pulse/sound';
import { useReducedMotionPreference } from '../useReducedMotionPreference';
import { VariantCommandPalette } from './components/VariantCommandPalette';
import { PreviewControls } from './components/PreviewControls';
import { VoiceLivePill } from './components/VoiceLivePill';
import { WorkspaceInspector, type Panel } from './components/WorkspaceInspector';
import { VariantPulse } from './views/VariantPulse';
import { HomeLayoutDemo, getHomeLayout } from './views/HomeLayoutDemo';
import type { ProjectColor, SectionId, ShowcaseProject, ShowcaseState } from './types';

export function PulsePreview() {
  const homeLayout = getHomeLayout(new URLSearchParams(window.location.search).get('inicio'));
  const systemReduced = useReducedMotionPreference();
  const [session, setSession] = useState(0);
  const [state, setState] = useState<ShowcaseState>(() => createInitialShowcaseState());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [muted, setMuted] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const paused = systemReduced || userPaused;

  const pushToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (homeLayout) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPanel(null);
        sound.palette(!paletteOpen);
        setPaletteOpen(!paletteOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [homeLayout, paletteOpen]);

  const handleSelectSection = useCallback((section: SectionId) => {
    setPanel(section === 'Inicio' ? null : { kind: section });
  }, []);

  const handleSelectProject = useCallback((projectId: string) => {
    sound.click();
    setState((prev) => ({ ...prev, activeProjectId: projectId }));
    setPanel({ kind: 'Proyecto', id: projectId });
  }, []);

  const handleResolvePriority = useCallback(
    (id: string) => {
      sound.resolve();
      setState((prev) => {
        const target = prev.priorities.find((p) => p.id === id);
        if (!target || target.resolved) return prev;
        let nextFinance = prev.finance;
        if (target.kind === 'Cobro' && target.amountCents) {
          const applied = Math.min(prev.finance.toRecoverCents, target.amountCents);
          const newToRecover = prev.finance.toRecoverCents - applied;
          const newRecovered = prev.finance.recoveredCents + applied;
          const surplus = target.amountCents - applied;
          nextFinance = {
            ...prev.finance,
            toRecoverCents: newToRecover,
            recoveredCents: newRecovered,
            monthIncomeCents: prev.finance.monthIncomeCents + target.amountCents,
            firstProfitCents: prev.finance.firstProfitCents + Math.ceil(surplus / 2),
            secondProfitCents: prev.finance.secondProfitCents + Math.floor(surplus / 2),
          };
        }
        return {
          ...prev,
          priorities: prev.priorities.map((p) => (p.id === id ? { ...p, resolved: true } : p)),
          finance: nextFinance,
        };
      });
      pushToast('Prioridad atendida en la demo');
    },
    [pushToast]
  );

  const handleToggleTask = useCallback((taskId: string) => {
    sound.check();
    setState((prev) => ({
      ...prev,
      checklist: {
        ...prev.checklist,
        tasks: prev.checklist.tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t)),
      },
    }));
  }, []);

  const handleToggleVoice = useCallback(() => {
    sound.voice(!state.voice.listening);
    const phrase = VOICE_SAMPLE_PHRASES[Math.floor(Math.random() * VOICE_SAMPLE_PHRASES.length)];
    setState((prev) => {
      const nextListening = !prev.voice.listening;
      return {
        ...prev,
        voice: {
          ...prev.voice,
          listening: nextListening,
          committedText: phrase.committed,
          tentativeText: phrase.tentative,
        },
      };
    });
  }, [state.voice.listening]);

  const handleQuickAddTask = useCallback(
    (text: string) => {
      sound.check();
      setState((prev) => ({
        ...prev,
        checklist: {
          ...prev.checklist,
          tasks: [{ id: `t-${Date.now()}`, text, section: 'Alta', done: false }, ...prev.checklist.tasks],
        },
      }));
      pushToast(`Tarea agregada: «${text}»`);
    },
    [pushToast]
  );

  const handleQuickAddReminder = useCallback(
    (title: string) => {
      sound.resolve();
      setState((prev) => ({
        ...prev,
        priorities: [
          {
            id: `prio-${Date.now()}`,
            kind: 'Aviso',
            name: title,
            detail: 'Anotado rápido · Hoy',
            projectId: prev.activeProjectId,
            projectName: prev.projects.find((p) => p.id === prev.activeProjectId)?.name ?? 'Personal',
            projectColor: 'ice',
            daysLeft: 0,
            timingLabel: 'Vence hoy',
            urgency: 'today',
            resolved: false,
          },
          ...prev.priorities,
        ],
      }));
      pushToast(`Aviso creado: «${title}»`);
    },
    [pushToast]
  );

  const handleQuickAddExpense = useCallback(
    (desc: string, amountPesos: number) => {
      sound.resolve();
      const cents = Math.round(amountPesos * 100);
      setState((prev) => ({
        ...prev,
        finance: {
          ...prev.finance,
          toRecoverCents: prev.finance.toRecoverCents + cents,
          monthExpenseCents: prev.finance.monthExpenseCents + cents,
        },
      }));
      pushToast(`Gasto registrado: ${desc} (${formatArs(cents)})`);
    },
    [pushToast]
  );

  function createProject(name: string, color: ProjectColor, group: string) {
    const project: ShowcaseProject = { id: crypto.randomUUID(), name, color, group, status: 'En desarrollo' };
    setState((prev) => ({ ...prev, activeProjectId: project.id, projects: [...prev.projects, project] }));
    setPanel({ kind: 'Proyecto', id: project.id });
    sound.check();
    pushToast('Proyecto creado');
  }

  const commonProps = {
    state,
    paused,
    onSelectSection: handleSelectSection,
    onSelectProject: handleSelectProject,
    onToggleTask: handleToggleTask,
    onToggleVoice: handleToggleVoice,
    onOpenPalette: () => {
      sound.palette(true);
      setPaletteOpen(true);
    },
    onInteractionSound: (cue: 'navigate' | 'open' | 'send') => sound.play(cue),
    onNewProject: () => {
      sound.click();
      setPanel({ kind: 'Nuevo proyecto' });
    },
    onOpenAgents: () => {
      sound.click();
      setPanel({ kind: 'Agentes' });
    },
    onOpenPriority: (id: string) => {
      sound.click();
      setPanel({ kind: 'Prioridad', id });
    },
  };

  const openInspector = (inspector: Panel) => setPanel(inspector);
  const inspector = panel && (
    <WorkspaceInspector
      panel={panel}
      state={state}
      onClose={() => setPanel(null)}
      onOpen={openInspector}
      onSelectProject={handleSelectProject}
      onCreate={createProject}
      onToggleTask={handleToggleTask}
      onResolve={handleResolvePriority}
    />
  );

  if (homeLayout)
    return (
      <HomeLayoutDemo
        layout={homeLayout}
        state={state}
        paused={paused}
        onOpen={openInspector}
        onQuickAddTask={handleQuickAddTask}
        inspector={inspector}
      />
    );

  return (
    <div className="pulse-stage" data-paused={paused}>
      <PreviewControls
        muted={muted}
        paused={paused}
        systemReduced={systemReduced}
        onToggleMute={() => {
          setMuted(!muted);
          sound.setMuted(!muted);
          if (muted) sound.toggle(true);
        }}
        onTogglePause={() => {
          sound.toggle(userPaused);
          setUserPaused(!userPaused);
        }}
        onReset={() => {
          sound.reset();
          setState(createInitialShowcaseState());
          setSession((current) => current + 1);
          setPanel(null);
          setPaletteOpen(false);
          pushToast('Demo restablecida');
        }}
      />
      <VariantPulse
        key={session}
        {...commonProps}
        onQuickAddTask={handleQuickAddTask}
        onReplySound={() => sound.pulseReply()}
      />

      <VoiceLivePill
        voice={state.voice}
        paused={paused}
        onCommitAsTask={(text) => {
          handleQuickAddTask(text);
          setState((prev) => ({ ...prev, voice: { ...prev.voice, listening: false } }));
        }}
        onStop={handleToggleVoice}
      />

      <VariantCommandPalette
        open={paletteOpen}
        state={state}
        onClose={() => {
          sound.palette(false);
          setPaletteOpen(false);
        }}
        onNavigateSection={handleSelectSection}
        onSelectProject={handleSelectProject}
        onToggleVoice={handleToggleVoice}
        onNewProject={commonProps.onNewProject}
        onOpenAgents={commonProps.onOpenAgents}
        onData={() => setPanel({ kind: 'Datos y copias' })}
        onQuickAddTask={handleQuickAddTask}
        onQuickAddReminder={handleQuickAddReminder}
        onQuickAddExpense={handleQuickAddExpense}
      />

      {inspector}

      {toast ? (
        <div className="vs-toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
