import { uid, type Workspace, type Checklist, type Block } from './model';
import { inboxName } from './checklistContent';

export function prepareQuickTask(
  ws: Workspace,
  destination: string,
  text: string,
  ids?: { list: string; task: string },
  kind: Block['kind'] = 'task'
) {
  const first = !destination && ws.checklists.length === 0;
  const id = first ? (ids?.list ?? uid()) : destination;
  const list = ws.checklists.find((c) => c.id === id);
  if (!first && !list) throw new Error('La checklist ya no está disponible.');
  const task: Block = { id: ids?.task ?? uid(), kind, text, done: false };
  function append(w: Workspace): Workspace {
    const target = w.checklists.find((c) => c.id === id);
    if (first && !target) {
      const inbox: Checklist = { id, name: inboxName, color: 'ice', loose: [task], sections: [] };
      return { ...w, lastChecklist: id, checklists: [...w.checklists, inbox] };
    }
    if (!target) throw new Error('La checklist ya no está disponible.');
    if (target.loose.some((b) => b.id === task.id)) return w;
    return {
      ...w,
      lastChecklist: id,
      checklists: w.checklists.map((c) => (c.id === id ? { ...c, loose: [...c.loose, task] } : c)),
    };
  }
  return { id, blockId: task.id, name: list?.name ?? inboxName, append };
}
