import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Bot, CalendarDays, CheckSquare, FolderOpen, Mic, Plus, Search, Wallet, X } from 'lucide-react';
import type { SectionId, ShowcaseState } from '../types';

interface VariantCommandPaletteProps {
  open: boolean;
  state: ShowcaseState;
  onClose: () => void;
  onNavigateSection: (section: SectionId) => void;
  onSelectProject: (projectId: string) => void;
  onToggleVoice: () => void;
  onOpenAgents: () => void;
  onNewProject: () => void;
  onData: () => void;
  onQuickAddTask: (text: string) => void;
  onQuickAddReminder: (title: string) => void;
  onQuickAddExpense: (desc: string, amountPesos: number) => void;
}

export function VariantCommandPalette({
  open,
  state,
  onClose,
  onNavigateSection,
  onSelectProject,
  onToggleVoice,
  onOpenAgents,
  onNewProject,
  onData,
  onQuickAddTask,
  onQuickAddReminder,
  onQuickAddExpense,
}: VariantCommandPaletteProps) {
  const [tab, setTab] = useState<'jump' | 'capture'>('jump');
  const [captureKind, setCaptureKind] = useState<'task' | 'reminder' | 'expense'>('task');
  const [query, setQuery] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draftAmount, setDraftAmount] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLUListElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setDraftText('');
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [open, tab, captureKind]);

  const items = useMemo(() => {
    const base = [
      {
        id: 'sec-inicio',
        group: 'Secciones',
        label: 'Inicio · Resumen del día',
        icon: 'home',
        action: () => onNavigateSection('Inicio'),
      },
      {
        id: 'sec-proy',
        group: 'Secciones',
        label: 'Proyectos',
        icon: 'folder',
        action: () => onNavigateSection('Proyectos'),
      },
      {
        id: 'sec-chk',
        group: 'Secciones',
        label: 'Checklists',
        icon: 'check',
        action: () => onNavigateSection('Checklists'),
      },
      {
        id: 'sec-ven',
        group: 'Secciones',
        label: 'Vencimientos',
        icon: 'cal',
        action: () => onNavigateSection('Vencimientos'),
      },
      {
        id: 'sec-fin',
        group: 'Secciones',
        label: 'Finanzas · Saldo FIFO',
        icon: 'wallet',
        action: () => onNavigateSection('Finanzas'),
      },
      {
        id: 'tool-voice',
        group: 'Herramientas',
        label: 'Dictado por voz local (Parakeet TDT)',
        icon: 'mic',
        action: onToggleVoice,
      },
      {
        id: 'tool-agents',
        group: 'Herramientas',
        label: 'Radar de agentes · Antigravity y Codex',
        icon: 'bot',
        action: onOpenAgents,
      },
      {
        id: 'new-project',
        group: 'Proyectos',
        label: 'Nuevo proyecto',
        icon: 'folder',
        action: onNewProject,
      },
      { id: 'tool-data', group: 'Herramientas', label: 'Datos y copias', icon: 'folder', action: onData },
      ...state.projects.map((p) => ({
        id: `proj-${p.id}`,
        group: `Proyectos · ${p.group}`,
        label: `${p.name} (${p.status})`,
        icon: 'folder',
        action: () => onSelectProject(p.id),
      })),
    ];
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter((it) => it.label.toLowerCase().includes(q) || it.group.toLowerCase().includes(q));
  }, [
    onNavigateSection,
    onSelectProject,
    onToggleVoice,
    onNewProject,
    onOpenAgents,
    onData,
    query,
    state.projects,
  ]);

  if (!open) return null;

  const submitCapture = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draftText.trim();
    if (!clean) return;
    if (captureKind === 'task') {
      onQuickAddTask(clean);
    } else if (captureKind === 'reminder') {
      onQuickAddReminder(clean);
    } else {
      const pesos = Number(draftAmount);
      if (!Number.isFinite(pesos) || pesos <= 0) return;
      onQuickAddExpense(clean, pesos);
    }
    setDraftText('');
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="vp-backdrop"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-label="Paleta rápida de Pulso"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="vp-panel">
        <div className="vp-header">
          <div className="vp-mode-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'jump'}
              className={`vp-mode-tab${tab === 'jump' ? ' active' : ''}`}
              onClick={() => setTab('jump')}
            >
              Ir a
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'capture'}
              className={`vp-mode-tab${tab === 'capture' ? ' active' : ''}`}
              onClick={() => setTab('capture')}
            >
              Anotar rápido
            </button>
          </div>
          <button type="button" className="vp-close" onClick={onClose} aria-label="Cerrar paleta">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {tab === 'jump' ? (
          <div
            className="vp-body"
            onKeyDown={(e) => {
              const results = Array.from(
                resultsRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []
              );
              if (!results.length) return;
              const current = results.indexOf(document.activeElement as HTMLButtonElement);
              if (e.key === 'Enter' && e.target === inputRef.current) {
                e.preventDefault();
                results[0].click();
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const next =
                  e.key === 'ArrowDown' ? current + 1 : current < 0 ? results.length - 1 : current - 1;
                results[(next + results.length) % results.length].focus();
              }
            }}
          >
            <div className="vp-search-row">
              <Search size={16} aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar sección, proyecto, agente o herramienta…"
                aria-label="Buscar en Pulso"
              />
              <kbd>ESC</kbd>
            </div>
            <ul className="vp-results" ref={resultsRef}>
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="vp-result-btn"
                    onClick={() => {
                      onClose();
                      item.action();
                    }}
                  >
                    <span className="vp-result-icon" aria-hidden="true">
                      {item.icon === 'folder' ? <FolderOpen size={15} /> : null}
                      {item.icon === 'check' ? <CheckSquare size={15} /> : null}
                      {item.icon === 'cal' ? <CalendarDays size={15} /> : null}
                      {item.icon === 'wallet' ? <Wallet size={15} /> : null}
                      {item.icon === 'mic' ? <Mic size={15} /> : null}
                      {item.icon === 'bot' ? <Bot size={15} /> : null}
                      {item.icon === 'home' ? <Search size={15} /> : null}
                    </span>
                    <span className="vp-result-label">{item.label}</span>
                    <span className="vp-result-group">{item.group}</span>
                  </button>
                </li>
              ))}
              {items.length === 0 ? <li className="vp-empty">No hay coincidencias para «{query}».</li> : null}
            </ul>
          </div>
        ) : (
          <form className="vp-body vp-capture" onSubmit={submitCapture}>
            <div className="vp-capture-kinds">
              <button
                type="button"
                className={captureKind === 'task' ? 'active' : ''}
                onClick={() => setCaptureKind('task')}
              >
                <CheckSquare size={14} aria-hidden="true" />
                <span>Tarea</span>
              </button>
              <button
                type="button"
                className={captureKind === 'reminder' ? 'active' : ''}
                onClick={() => setCaptureKind('reminder')}
              >
                <Bell size={14} aria-hidden="true" />
                <span>Aviso</span>
              </button>
              <button
                type="button"
                className={captureKind === 'expense' ? 'active' : ''}
                onClick={() => setCaptureKind('expense')}
              >
                <Wallet size={14} aria-hidden="true" />
                <span>Gasto</span>
              </button>
            </div>

            <label className="vp-field">
              <span>
                {captureKind === 'task'
                  ? `Nueva tarea en ${state.checklist.projectName}`
                  : captureKind === 'reminder'
                    ? 'Nuevo aviso para hoy'
                    : 'Gasto adelantado de empresa'}
              </span>
              <input
                ref={inputRef}
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder={
                  captureKind === 'task'
                    ? 'Ej.: Validar deploy en producción'
                    : captureKind === 'reminder'
                      ? 'Ej.: Llamar por renovación de dominio'
                      : 'Ej.: Licencia anual de fuentes'
                }
              />
            </label>

            {captureKind === 'expense' ? (
              <label className="vp-field">
                <span>Importe en ARS</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={draftAmount}
                  onChange={(e) => setDraftAmount(e.target.value)}
                  inputMode="decimal"
                />
              </label>
            ) : null}

            <div className="vp-capture-actions">
              <button type="submit" className="vp-submit">
                <Plus size={14} aria-hidden="true" />
                <span>Guardar en la demo</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
