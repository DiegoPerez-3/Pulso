import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, X } from 'lucide-react';
import { StatusLabel } from './Dashboard';
import {
  dateLabel,
  fromISO,
  progress,
  projectProgress,
  type Block,
  type Checklist,
  type Project,
} from './model';

export function projectSummary(project: Project, checklists: Checklist[], lastChecklist: string) {
  const lists = checklists.filter((list) => list.projectId === project.id);
  const preferred = lists.find((list) => list.id === lastChecklist);
  const ordered = preferred ? [preferred, ...lists.filter((list) => list !== preferred)] : lists;
  const isPending = (block: Block) => block.kind === 'task' && !block.done;
  let pending: { list: Checklist; task: Block } | undefined;
  for (const list of ordered) {
    const task = list.loose.find(isPending) ?? list.sections.flatMap((s) => s.blocks).find(isPending);
    if (task) {
      pending = { list, task };
      break;
    }
  }
  return { lists, pending, ...projectProgress(project.id, lists) };
}

type Preview = { id: string; pinned: boolean };

export function useProjectPreview() {
  const root = useRef<HTMLDivElement>(null);
  const [inline, setInline] = useState(false);
  const [current, setCurrent] = useState<Preview>();
  const opening = useRef<number | undefined>(undefined);
  const closing = useRef<number | undefined>(undefined);
  const enterPanel = useRef(false);
  const panelId = useId();

  function cancel() {
    clearTimeout(opening.current);
    clearTimeout(closing.current);
  }
  function close() {
    cancel();
    setCurrent(undefined);
  }
  function row(id: string) {
    return root.current?.querySelector<HTMLElement>(`[data-preview-row="${CSS.escape(id)}"]`);
  }
  function dismiss() {
    if (current && document.getElementById(panelId)?.contains(document.activeElement)) {
      row(current.id)?.querySelector<HTMLButtonElement>('.project-eye')?.focus({ preventScroll: true });
    }
    close();
  }
  function plan(id: string) {
    cancel();
    if (inline || current?.pinned || current?.id === id) return;
    opening.current = window.setTimeout(() => {
      const el = row(id);
      if (!el || el.closest('[inert]') || document.querySelector('dialog[open]')) return;
      if (el.matches(':hover, :focus-within')) setCurrent({ id, pinned: false });
    }, 450);
  }
  function leave() {
    cancel();
    if (!current || current.pinned) return;
    closing.current = window.setTimeout(() => {
      const panel = document.getElementById(panelId);
      if (!panel?.matches(':focus-within,:hover') && !row(current.id)?.matches(':focus-within,:hover'))
        close();
    }, 190);
  }
  function pin(id: string, keyboard: boolean) {
    cancel();
    const unpin = current?.id === id && current.pinned;
    enterPanel.current = keyboard && !unpin;
    setCurrent(unpin ? undefined : { id, pinned: true });
  }
  useLayoutEffect(() => {
    if (enterPanel.current && current?.pinned) {
      document.getElementById(panelId)?.querySelector<HTMLButtonElement>('.button')?.focus();
    }
    enterPanel.current = false;
  }, [current, panelId]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setInline(entry.contentRect.width < 720));
    observer.observe(root.current!);
    return () => {
      observer.disconnect();
      cancel();
    };
  }, []);
  useLayoutEffect(() => {
    cancel();
    setCurrent((old) => (old?.pinned ? old : undefined));
  }, [inline]);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!(e.target instanceof Element) || !e.target.closest('.project-result, .project-preview')) close();
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) dismiss();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [current, panelId]);
  return { root, panelId, inline, current, row, close, dismiss, plan, pin, leave, cancel };
}

export function ProjectPreview({
  project,
  checklists,
  lastChecklist,
  onOpen,
  preview,
}: {
  project: Project;
  checklists: Checklist[];
  lastChecklist: string;
  onOpen: (id: string) => void;
  preview: ReturnType<typeof useProjectPreview>;
}) {
  const { done, total, pending, lists } = projectSummary(project, checklists, lastChecklist);
  const date = project.deliveredOn || project.dueOn;
  const ratio = total ? done / total : 0;
  function open() {
    // Restore focus to the list row when the temporary preview unmounts.
    preview
      .row(project.id)
      ?.querySelector<HTMLButtonElement>('.project-line')
      ?.focus({ preventScroll: true });
    preview.close();
    onOpen(project.id);
  }

  return (
    <section
      id={preview.panelId}
      className="project-preview"
      aria-label={'Vista previa de ' + project.name}
      data-color={project.color}
      onPointerEnter={preview.cancel}
      onPointerLeave={preview.leave}
      onFocus={preview.cancel}
      onBlur={preview.leave}
    >
      <div className="preview-heading">
        <h3>{project.name}</h3>
        <button
          type="button"
          className="icon-button"
          aria-label="Cerrar vista previa"
          onClick={preview.dismiss}
        >
          <X size={16} />
        </button>
      </div>
      <StatusLabel project={project} />
      <div className="preview-progress">
        <span>{total ? `${done} de ${total} tareas` : 'Sin tareas'}</span>
        {total > 0 && <strong>{Math.round(ratio * 100)} %</strong>}
      </div>
      <span className="index-progress-track" aria-hidden="true">
        <span style={{ transform: `scaleX(${ratio})` }} />
      </span>
      <div className="preview-next">
        <small>Próxima tarea</small>
        <p>{pending ? pending.task.text.trim() || 'Tarea sin título' : 'Sin tareas pendientes'}</p>
      </div>
      <div className="preview-date">
        <CalendarDays size={15} aria-hidden="true" />
        {date
          ? (project.deliveredOn ? 'Entregado' : 'Entrega') +
            ' · ' +
            dateLabel(fromISO(date), { day: 'numeric', month: 'short', year: 'numeric' })
          : 'Sin fecha de entrega'}
      </div>
      <div className="preview-lists">
        <small>{lists.length ? 'Checklists' : 'Sin checklists asociadas'}</small>
        {lists.map((list) => {
          const count = progress(list);
          return (
            <div key={list.id}>
              <span>{list.name}</span>
              <span>
                {count.done} / {count.total}
              </span>
            </div>
          );
        })}
      </div>
      <button type="button" className="button subtle" onClick={open}>
        Abrir proyecto <ArrowUpRight size={15} />
      </button>
    </section>
  );
}
