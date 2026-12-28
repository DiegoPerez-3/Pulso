export const statuses = [
  'Planificado',
  'En curso',
  'En pausa',
  'Finalizado',
  'En desarrollo',
  'En mantenimiento',
  'Pausado',
] as const;
export type Status = (typeof statuses)[number];
export function isActiveProject(p: Project) {
  return !p.archived && ['En curso', 'En desarrollo', 'En mantenimiento'].includes(p.status);
}
export type Block = {
  id: string;
  kind: 'task' | 'paragraph';
  text: string;
  done: boolean;
  reminder?: Reminder;
};
export type Section = { id: string; title: string; blocks: Block[] };
export type Project = {
  id: string;
  name: string;
  status: Status;
  color: string;
  groupId?: string;
  description?: string;
  startOn?: string;
  dueOn?: string;
  deliveredOn?: string;
  archived?: boolean;
};
export type Checklist = {
  id: string;
  name: string;
  color: string;
  projectId?: string;
  sections: Section[];
  loose: Block[];
};
export type ProjectGroup = { id: string; name: string; collapsed: boolean };
import { defaultTheme, type Theme } from './themes';
export type EventKind = 'Dominio' | 'Pago' | 'Cobro' | 'Suscripción' | 'Entrega' | 'Aviso';
export type Repeat = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type Schedule = {
  time?: string;
  duration?: number;
  repeat?: Repeat;
  until?: string;
  skipped?: string[];
};
export type Reminder = Schedule & { id: string; title: string; date: string; note: string };
export type DueEvent = Pick<Schedule, 'time' | 'duration' | 'repeat'> & {
  reminderId?: string;
  planId?: string;
  spaceId?: string;
  id: string;
  name: string;
  detail: string;
  kind: EventKind;
  date: string;
  customerId?: string;
  serviceId?: string;
  projectId?: string;
  amount?: number;
  amountCents?: number;
  party?: string;
  currency?: 'ARS' | 'USD';
};
export type Workspace = {
  version: 2;
  projects: Project[];
  checklists: Checklist[];
  groups: ProjectGroup[];
  ungroupedCollapsed: boolean;
  lastProject: string;
  lastChecklist: string;
  theme: Theme;
  reminders?: Reminder[];
};
export const uid = () => crypto.randomUUID();
export const localDate = (d: Date) =>
  [
    String(d.getFullYear()).padStart(4, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
export const fromISO = (d: string) => new Date(d + 'T12:00:00');
export const daysLeft = (event: DueEvent, now = new Date()) =>
  Math.round((Date.parse(event.date + 'T00:00:00Z') - Date.parse(localDate(now) + 'T00:00:00Z')) / 86400000);
export const dateLabel = (d: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-AR', options).format(d);
export const money = (amount: number, currency: string = 'ARS') =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
export function progress(p: Checklist) {
  const tasks = [...p.loose, ...p.sections.flatMap((s) => s.blocks)].filter((b) => b.kind === 'task');
  return { total: tasks.length, done: tasks.filter((b) => b.done).length };
}
// A copy has its own identifiers. Progress and reminders stay with the original.
export function copyChecklist(list: Checklist, projectId?: string): Checklist {
  const copyBlock = (b: Block): Block => ({ id: uid(), kind: b.kind, text: b.text, done: false });
  return {
    id: uid(),
    name: list.name,
    color: list.color,
    projectId,
    loose: list.loose.map(copyBlock),
    sections: list.sections.map((s) => ({ id: uid(), title: s.title, blocks: s.blocks.map(copyBlock) })),
  };
}
export function duplicateProjectLists(lists: Checklist[], source: string, target: string): Checklist[] {
  return lists.filter((list) => list.projectId === source).map((list) => copyChecklist(list, target));
}
export function projectProgress(projectId: string, lists: Checklist[]) {
  const result = { total: 0, done: 0 };
  for (const list of lists) {
    if (list.projectId === projectId) {
      const count = progress(list);
      result.total += count.total;
      result.done += count.done;
    }
  }
  return result;
}
export const projectColors = [
  { value: 'ice', label: 'Hielo' },
  { value: 'violet', label: 'Lavanda' },
  { value: 'mint', label: 'Menta' },
  { value: 'sand', label: 'Arena' },
  { value: 'sky', label: 'Celeste' },
  { value: 'teal', label: 'Turquesa' },
  { value: 'lime', label: 'Lima' },
  { value: 'amber', label: 'Ámbar' },
  { value: 'orange', label: 'Naranja' },
  { value: 'coral', label: 'Coral' },
  { value: 'rose', label: 'Rosa' },
  { value: 'slate', label: 'Pizarra' },
] as const;
export const colors = projectColors.map((c) => c.value);
export const normalizeGroup = (name: string) => name.trim().replace(/\s+/g, ' ');
export const groupKey = (name: string) => normalizeGroup(name).toLowerCase();
export function projectGroups(projects: Project[], groups: ProjectGroup[], ungroupedCollapsed = false) {
  return [...groups, { id: '', name: 'Sin grupo', collapsed: ungroupedCollapsed }].map((g) => ({
    ...g,
    projects: projects.filter((p) => (p.groupId ?? '') === g.id),
  }));
}

type LegacyProject = Omit<Project, 'groupId'> & Pick<Checklist, 'sections' | 'loose'> & { group?: string };
export type LegacyWorkspace = {
  version: 1;
  projects: LegacyProject[];
  lastProject: string;
  theme: Theme;
};
export function migrateWorkspace(old: LegacyWorkspace): Workspace {
  const groups: ProjectGroup[] = [];
  const projects: Project[] = [];
  const checklists: Checklist[] = [];
  for (const {
    group,
    loose,
    sections,
    id,
    name,
    status,
    color,
    description,
    startOn,
    dueOn,
    deliveredOn,
  } of old.projects) {
    const title = normalizeGroup(group ?? '');
    let groupId: string | undefined;
    if (title) {
      const existing = groups.find((g) => groupKey(g.name) === groupKey(title));
      groupId = existing?.id ?? 'legacy-group:' + id;
      if (!existing) groups.push({ id: groupId, name: title, collapsed: false });
    }
    projects.push({ id, name, status, color, groupId, description, startOn, dueOn, deliveredOn });
    checklists.push({
      id: 'legacy-checklist:' + id,
      name: 'Checklist',
      color,
      projectId: id,
      sections,
      loose,
    });
  }
  const lastProject = projects.some((p) => p.id === old.lastProject) ? old.lastProject : '';
  return {
    version: 2,
    projects,
    groups,
    checklists,
    ungroupedCollapsed: false,
    theme: old.theme,
    lastProject,
    lastChecklist: lastProject ? 'legacy-checklist:' + lastProject : '',
  };
}
const task = (text: string, done = false): Block => ({
  id: uid(),
  kind: 'task',
  text,
  done,
});
const para = (text: string): Block => ({
  id: uid(),
  kind: 'paragraph',
  text,
  done: false,
});
const section = (title: string, blocks: Block[]): Section => ({
  id: uid(),
  title,
  blocks,
});

export function seed(): Workspace {
  const projects: LegacyProject[] = [
    {
      id: 'atlas',
      name: 'Estudio Atlas',
      status: 'En desarrollo',
      color: 'ice',
      loose: [],
      sections: [
        section('Alta', [
          task('Revisar la navegación principal'),
          para('La portada tiene que funcionar bien en pantallas pequeñas.'),
          task('Ajustar la portada en móvil'),
          task('Preparar el mapa del sitio', true),
        ]),
        section('Media', [
          task('Ordenar el archivo de imágenes'),
          task('Definir la paleta', true),
          task('Revisar la tipografía', true),
        ]),
      ],
    },
    {
      id: 'norte',
      name: 'Casa Norte',
      status: 'En mantenimiento',
      color: 'mint',
      loose: [task('Revisar el formulario de contacto'), task('Actualizar el pie de página', true)],
      sections: [],
    },
    {
      id: 'meridiano',
      name: 'Meridiano',
      status: 'En desarrollo',
      color: 'violet',
      loose: [
        para('Sitio de la nueva colección.'),
        task('Preparar las fotografías'),
        task('Verificar la portada'),
      ],
      sections: [],
    },
    {
      id: 'forma',
      name: 'Archivo Forma',
      status: 'Pausado',
      color: 'sand',
      loose: [task('Catalogar las piezas de la primera serie')],
      sections: [],
    },
  ];
  return migrateWorkspace({
    version: 1,
    projects,
    lastProject: 'atlas',
    theme: defaultTheme,
  });
}
