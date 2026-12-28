import { byDateAndTime, scheduleLabel } from './reminderSchedule';
import { codexRemainingPercent, formatWindowLabel, type AgentsSnapshot } from './agentsApi';
import type { FinanceData } from './finance';
import { monthActivity, formatCents } from './financeView';
import {
  isActiveProject,
  daysLeft,
  fromISO,
  localDate,
  type DueEvent,
  type EventKind,
  type Workspace,
} from './model';
import { normalizePulseText, parsePulseQuery } from './pulseQuery';

export interface PulseContext {
  financeEnabled?: boolean;
  agentsEnabled?: boolean;
  ws: Workspace;
  events: DueEvent[] | null;
  finance: FinanceData | null;
  loading: boolean;
  agentsSnapshot: AgentsSnapshot;
  agentsLoading: boolean;
}

export type WorkspaceAction =
  | { type: 'checklist' | 'project' | 'event'; id: string; label: string }
  | { type: 'agents' | 'finance' | 'agenda' | 'newChecklist'; label: string };

export interface WorkspaceReply {
  text: string;
  action?: WorkspaceAction;
  capture?: { checklistId: string; text: string };
}

const agenda: WorkspaceAction = { type: 'agenda', label: 'Abrir agenda' };
const financeAction: WorkspaceAction = { type: 'finance', label: 'Ver finanzas' };
const agentsAction: WorkspaceAction = { type: 'agents', label: 'Ver sesiones' };
const newChecklist: WorkspaceAction = { type: 'newChecklist', label: 'Crear checklist' };
const dateFormat = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' });

function describeEvent(event: DueEvent) {
  return [event.kind, event.name, dateFormat.format(fromISO(event.date)), scheduleLabel(event)]
    .filter(Boolean)
    .join(' · ');
}

function agentReply(
  query: string,
  { agentsSnapshot: snapshot, agentsLoading }: PulseContext
): WorkspaceReply {
  const { sources, limits, agents } = snapshot;
  if (
    !sources.antigravityPresent &&
    !sources.codexPresent &&
    !agents.length &&
    !limits.codex &&
    !limits.antigravity.quotas
  ) {
    return {
      text: agentsLoading
        ? 'Estoy leyendo las sesiones locales.'
        : 'El radar todavía no recibió datos de los agentes en este espacio.',
    };
  }
  if (/\b(limites?|uso|consumo|cuota)\b/.test(query)) {
    if (query.includes('antigravity') && !query.includes('codex')) {
      const usage = limits.antigravity;
      if (usage.quotas) {
        const groups = usage.quotas.groups.map(
          (group) =>
            group.name +
            '\n' +
            group.windows
              .map(
                (window) =>
                  formatWindowLabel(window.minutes) +
                  ' · ' +
                  Math.round(window.remainingPercent) +
                  '% restante'
              )
              .join('\n')
        );
        return { text: groups.join('\n\n'), action: agentsAction };
      }
      return {
        text: sources.antigravityPresent
          ? 'Antigravity registró ' + usage.todaySessions + ' sesiones hoy. ' + usage.quotaNote
          : 'Todavía no hay datos de Antigravity en este espacio.',
        action: agentsAction,
      };
    }
    const windows = limits.codex;
    if (!windows)
      return { text: 'Todavía no hay una lectura de los límites de Codex.', action: agentsAction };
    const usage = [
      formatWindowLabel(windows.primaryWindowMinutes) +
        ' · ' +
        Math.round(codexRemainingPercent(windows.primaryUsedPercent)) +
        '% restante',
    ];
    if (windows.secondaryUsedPercent != null) {
      const label =
        windows.secondaryWindowMinutes == null
          ? 'Otra ventana'
          : formatWindowLabel(windows.secondaryWindowMinutes);
      usage.push(
        label + ' · ' + Math.round(codexRemainingPercent(windows.secondaryUsedPercent)) + '% restante'
      );
    }
    return { text: 'Límites de Codex\n' + usage.join('\n'), action: agentsAction };
  }
  const providers = ['antigravity', 'codex'].filter((name) => query.includes(name));
  const sessions = agents.filter(
    (s) =>
      (s.status === 'running' || s.status === 'waiting') &&
      (!providers.length || providers.includes(s.provider))
  );
  if (!sessions.length)
    return {
      text: 'El radar no muestra sesiones en actividad ni en espera para esa consulta.',
      action: agentsAction,
    };
  const lines = sessions.slice(0, 5).map((s) => {
    const who = s.provider === 'antigravity' ? 'Antigravity' : s.provider === 'codex' ? 'Codex' : s.provider;
    return who + (s.status === 'running' ? ' está trabajando en «' : ' está en espera en «') + s.title + '».';
  });
  if (sessions.length > lines.length) lines.push('Hay más sesiones en el radar.');
  return { text: lines.join('\n'), action: agentsAction };
}

function accountReply({ finance, loading }: PulseContext, now: Date): WorkspaceReply {
  if (!finance)
    return {
      text: loading
        ? 'Las cuentas todavía se están cargando.'
        : 'Las cuentas no están disponibles en este momento.',
      action: financeAction,
    };
  const month = localDate(now).slice(0, 7);
  const recover = finance.expenses
    .filter((e) => e.spaceId === 'company' && e.currency === 'ARS' && e.advancedBy)
    .reduce((sum, e) => sum + e.amountCents - e.recoveredCents, 0);
  const { monthlyIncome, monthlyExpense } = monthActivity(finance, month);
  return {
    text:
      'Quedan ' +
      formatCents(recover) +
      ' por recuperar. Este mes se registraron ingresos por ' +
      formatCents(monthlyIncome) +
      ' y gastos por ' +
      formatCents(monthlyExpense) +
      ' en ' +
      (finance.spaces.find((s) => s.id === 'company')?.name ?? 'Empresa') +
      ' (ARS).',
    action: financeAction,
  };
}

const eventKinds: [RegExp, EventKind][] = [
  [/\bdominios?\b/, 'Dominio'],
  [/\bentregas?\b/, 'Entrega'],
  [/\bcobros?\b/, 'Cobro'],
  [/\b(proveedores?|pagos?)\b/, 'Pago'],
  [/\bavisos?\b|\brecordatorios?\b/, 'Aviso'],
  [/\bsuscripcion(?:es)?\b/, 'Suscripción'],
];

function agendaReply(
  query: string,
  events: DueEvent[],
  kind: EventKind | undefined,
  now: Date,
  missing: string
): WorkspaceReply {
  const overdue = /\b(atras\w*|vencid[oa]s?)\b/.test(query);
  const tomorrow = /\bmanana\b/.test(query);
  const week = /\b(semana|proxim\w*)\b/.test(query);
  const allOfKind = kind && !overdue && !tomorrow && !week && !/\bhoy\b/.test(query);
  const period = overdue
    ? 'con atraso'
    : tomorrow
      ? 'para mañana'
      : week
        ? 'en los próximos siete días'
        : allOfKind
          ? 'en la agenda'
          : 'para hoy';
  const matches = events.filter((event) => {
    if (kind && kind !== event.kind) return false;
    const days = daysLeft(event, now);
    if (overdue) return days < 0;
    if (tomorrow) return days === 1;
    if (week) return days >= 1 && days <= 7;
    return allOfKind || days === 0;
  });
  const note = kind === 'Entrega' || kind === 'Aviso' ? '' : missing;
  const count = matches.length;
  if (!count)
    return {
      text:
        (note
          ? 'No veo pendientes ' + period + ' entre los datos disponibles.'
          : 'No encontré pendientes ' + period + '.') + note,
      action: agenda,
    };
  const lines = matches.slice(0, 5).map(describeEvent);
  if (count > lines.length) lines.push('Podés ver el resto en la agenda.');
  return {
    text:
      'Tenés ' +
      count +
      (count === 1 ? ' vencimiento ' : ' vencimientos ') +
      period +
      '.\n' +
      lines.join('\n') +
      note,
    action: count === 1 ? { type: 'event', id: matches[0].id, label: 'Ver detalle' } : agenda,
  };
}

/** This function only reads data. The caller commits an explicit task capture. */
export function answerWorkspacePulse(input: string, context: PulseContext, now = new Date()): WorkspaceReply {
  const { ws, finance, loading } = context;
  const { query, task, help } = parsePulseQuery(input);
  if (help) return { text: help };
  const last = ws.checklists.find((c) => c.id === ws.lastChecklist) ?? ws.checklists[0];
  const checklist: WorkspaceAction = last
    ? { type: 'checklist', id: last.id, label: 'Abrir checklist' }
    : newChecklist;
  if (task) {
    if (!last)
      return { text: 'Creá tu primera checklist para poder anotar «' + task + '».', action: newChecklist };
    return {
      text: 'Anoté «' + task + '» en ' + last.name + '.',
      action: checklist,
      capture: { checklistId: last.id, text: task },
    };
  }
  if (/\b(agentes?|codex|antigravity|limites?|sesiones?)\b/.test(query))
    return context.agentsEnabled === false
      ? { text: 'El monitor de agentes está desactivado o no hay una fuente disponible en este equipo.' }
      : agentReply(query, context);
  const nextTask =
    last &&
    [...last.loose, ...last.sections.flatMap((s) => s.blocks)].find((b) => b.kind === 'task' && !b.done);
  if (/\b(checklists?|tareas?|retomar|continuar)\b/.test(query)) {
    if (!last) return { text: 'Tu espacio todavía no tiene una checklist.', action: newChecklist };
    return {
      text: nextTask
        ? 'Tu siguiente tarea en ' + last.name + ' es «' + (nextTask.text || 'Tarea sin título') + '».'
        : 'No hay tareas pendientes en ' + last.name + '.',
      action: checklist,
    };
  }
  if (/\b(saldos?|finanzas|recuperar|ingresos?|gastos?)\b/.test(query))
    return context.financeEnabled === false
      ? { text: 'Para consultar movimientos y saldos, activá Finanzas en Personalización.' }
      : accountReply(context, now);
  const events = [...(context.events ?? [])].sort(byDateAndTime);
  const missing =
    finance || context.financeEnabled === false
      ? ''
      : loading
        ? ' Los vencimientos de Finanzas todavía se están cargando.'
        : ' Los vencimientos de Finanzas no están disponibles.';
  if (/\b(primero|empezar|arrancar|por donde|que hago)\b/.test(query)) {
    const first = events[0];
    if (first)
      return {
        text: 'El primer pendiente de tu agenda es ' + describeEvent(first) + '.' + missing,
        action: { type: 'event', id: first.id, label: 'Revisar pendiente' },
      };
    return {
      text:
        (nextTask
          ? 'Podés retomar «' + (nextTask.text || 'Tarea sin título') + '».'
          : 'No veo pendientes en los datos disponibles.') + missing,
      action: checklist,
    };
  }
  const words = ' ' + query.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  const project = ws.projects
    .filter((p) => {
      const name = normalizePulseText(p.name)
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
      return name ? words.includes(' ' + name + ' ') : query.trim() === normalizePulseText(p.name);
    })
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (project) {
    const description = project.description ? '\n' + project.description : '';
    const delivery =
      project.dueOn && !project.deliveredOn
        ? '\nEntrega prevista para el ' + dateFormat.format(fromISO(project.dueOn)) + '.'
        : '';
    return {
      text: project.name + ' · ' + project.status + description + delivery,
      action: { type: 'project', id: project.id, label: 'Abrir proyecto' },
    };
  }
  if (/\bproyectos?\b/.test(query)) {
    const active = ws.projects.filter(isActiveProject);
    return {
      text: active.length
        ? 'Tus proyectos activos son ' + active.map((p) => p.name).join(', ') + '.'
        : 'Tu espacio todavía no tiene proyectos activos.',
    };
  }
  const kind = eventKinds.find(([pattern]) => pattern.test(query))?.[1];
  if (kind || /\b(hoy|manana|semana|venc\w*|proxim\w*|atras\w*|agenda|pendientes?|dia)\b/.test(query)) {
    return agendaReply(query, events, kind, now, missing);
  }
  if (/^(?:hola|buenas|hey)[!.¿? ]*$/.test(query))
    return { text: 'Hola. ¿Vemos la agenda o retomamos tu checklist?' };
  return {
    text: 'Puedo consultar tu agenda, proyectos y checklists. Probá «¿Qué vence hoy?» o «Anotá revisar la portada».',
  };
}
