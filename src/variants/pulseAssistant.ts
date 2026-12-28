import { formatArs } from './data';
import { normalizePulseText, parsePulseQuery } from '../pulseQuery';
import type { ShowcasePriority, ShowcaseState } from './types';

type PulseAction =
  | { type: 'priority' | 'project'; label: string; id: string }
  | { type: 'agents' | 'calendar' | 'finance' | 'checklist'; label: string };
export interface PulseAnswer {
  text: string;
  action?: PulseAction;
  /** An explicit request to append a task to the demo checklist. */
  task?: string;
}

const agenda: PulseAction = { type: 'calendar', label: 'Abrir agenda' };
const checklist: PulseAction = { type: 'checklist', label: 'Abrir checklist' };
const agents: PulseAction = { type: 'agents', label: 'Ver sesiones' };
const finance: PulseAction = { type: 'finance', label: 'Ver finanzas' };

function listDue(rows: ShowcasePriority[], timing: string, subscriptions: string[] = []): PulseAnswer {
  const items = [...rows.map(p => p.name), ...subscriptions];
  if (!items.length) return { text: 'No encontré vencimientos ' + timing + '.', action: agenda };
  const count = items.length;
  const subject = count === 1 ? '1 vencimiento' : count + ' vencimientos';
  const action: PulseAction = count === 1 && rows.length === 1
    ? { type: 'priority', label: 'Ver ' + rows[0].kind.toLowerCase(), id: rows[0].id }
    : subscriptions.length && !rows.length ? finance : agenda;
  return { text: 'Tenés ' + subject + ' ' + timing + '.\n' + items.join('\n'), action };
}

/** Local demo commands. Answers and links use the current Pulso session. */
export function answerPulse(input: string, state: ShowcaseState): PulseAnswer {
  const { query, task, help } = parsePulseQuery(input);
  const pending = state.priorities.filter(p => !p.resolved).sort((a, b) => a.daysLeft - b.daysLeft);
  const book = state.checklist;
  const nextTask = book.tasks.find(t => !t.done);

  if (help) return { text: help };
  if (task) {
    return { text: 'Anoté «' + task + '» en ' + book.name + ' de ' + book.projectName + '.', task, action: checklist };
  }

  if (/\b(agentes?|codex|antigravity|limites?|sesiones?)\b/.test(query)) {
    const radar = state.agents;
    if (/\b(limites?|cuota|consumo|uso|disponible)\b/.test(query)) return {
      text: 'Codex usó el ' + radar.codex5hPercent + '% de la ventana de 5 horas y el ' + radar.codex7dPercent +
        '% de la semanal. La primera se reinicia en ' + radar.codex5hReset + ' y la segunda en ' + radar.codex7dReset + '.',
      action: agents,
    };
    const providers = ['antigravity', 'codex'].filter(name => query.includes(name));
    const sessions = radar.sessions.filter(s => s.status !== 'idle' &&
      (!providers.length || providers.includes(s.provider)));
    return {
      text: sessions.length ? sessions.map(s =>
        (s.provider === 'codex' ? 'Codex' : 'Antigravity') + (s.status === 'running' ? ' está trabajando en «' : ' está en espera en «') +
        s.title + '».').join('\n') : 'Las sesiones están en reposo.',
      action: agents,
    };
  }
  if (/\b(primer[oa]?|empezar|arrancar|que hago|por donde)\b/.test(query)) {
    const first = pending[0];
    return first ? { text: 'Empezaría por «' + first.name + '». ' + first.timingLabel + (first.amountLabel ? ' · ' + first.amountLabel : '') + '.',
      action: { type: 'priority', id: first.id, label: 'Revisar pendiente' } }
      : { text: nextTask ? 'Tu agenda está al día. Podés retomar «' + nextTask.text + '».' : 'Tu agenda y tu checklist están al día.', action: checklist };
  }
  if (/\b(checklists?|tareas?|retomar|continuar)\b/.test(query)) {
    const remaining = book.tasks.filter(t => !t.done).length;
    return { text: nextTask ? 'Tu siguiente tarea en ' + book.projectName + ' es «' + nextTask.text + '». ' +
      (remaining === 1 ? 'Es la última pendiente.' : 'Quedan ' + remaining + ' pendientes.') :
      'Completaste todas las tareas de ' + book.name + '.', action: checklist };
  }
  if (/\b(saldo|finanzas|recuperar|ingresos?|gastos?)\b/.test(query)) {
    return { text: 'Te quedan ' + formatArs(state.finance.toRecoverCents) + ' por recuperar. Este mes entraron ' +
      formatArs(state.finance.monthIncomeCents) + ' y salieron ' + formatArs(state.finance.monthExpenseCents) + '.', action: finance };
  }
  const project = state.projects.find(p => query.includes(normalizePulseText(p.name)));
  if (project) {
    const next = pending.find(p => p.projectId === project.id);
    return { text: project.name + ' · ' + project.status + '. ' + (next ? 'Tenés pendiente «' + next.name + '» (' + next.timingLabel.toLowerCase() + ').' : 'Tenés la agenda al día para este proyecto.'),
      action: { type: 'project', label: 'Abrir proyecto', id: project.id } };
  }
  if (/\b(proyectos?)\b/.test(query)) {
    const names = state.projects.filter(p => p.status !== 'Pausado').map(p => p.name);
    return { text: names.length ? 'Tus proyectos activos son ' + names.join(', ') + '. Podés preguntarme por uno de ellos.' : 'Todavía no hay proyectos activos en este espacio.' };
  }
  const kind = /\bdominios?\b/.test(query) ? 'Dominio' : /\bentregas?\b/.test(query) ? 'Entrega'
    : /\bcobros?\b/.test(query) ? 'Cobro' : /\bavisos?\b/.test(query) ? 'Aviso' : null;
  const subscriptionsOnly = /\bsuscripcion(?:es)?\b/.test(query) && !kind;
  const entries = subscriptionsOnly ? [] : pending.filter(p => !kind || p.kind === kind);
  const subscriptions = kind ? [] : state.finance.subscriptions;
  if (/\b(atras\w*|vencid[oa]s?)\b/.test(query)) return listDue(entries.filter(p => p.daysLeft < 0), 'con atraso');
  if (/\bmanana\b/.test(query)) return listDue(entries.filter(p => p.daysLeft === 1), 'para mañana',
    subscriptions.filter(s => s.dueLabel === 'En 1 día').map(s => s.name));
  if (/\b(semana|proxim\w*)\b/.test(query)) return listDue(entries.filter(p => p.daysLeft >= 1 && p.daysLeft <= 7), 'en los próximos siete días',
    subscriptions.filter(s => /^En [1-7] d[ií]as?$/i.test(s.dueLabel)).map(s => s.name));
  if (/\bhoy\b/.test(query)) return listDue(entries.filter(p => p.daysLeft === 0), 'para hoy',
    subscriptions.filter(s => s.dueLabel === 'Vence hoy').map(s => s.name));
  if (subscriptionsOnly) return { text: subscriptions.length ? subscriptions.map(s => s.name + ' · ' + s.dueLabel).join('\n') : 'No tenés suscripciones registradas.', action: finance };
  if (kind) {
    const rows = entries.filter(p => p.daysLeft <= 7);
    return rows.length ? { text: rows.map(p => p.name + ' · ' + p.timingLabel).join('\n'), action: agenda }
      : { text: 'No encontré pendientes de ese tipo en la agenda de esta semana.', action: agenda };
  }
  if (/\b(venc\w*|agenda|pendientes?|dia)\b/.test(query)) return listDue(pending.filter(p => p.daysLeft === 0), 'para hoy',
    state.finance.subscriptions.filter(s => s.dueLabel === 'Vence hoy').map(s => s.name));
  if (/^(?:hola|buenas|hey)[!.¿? ]*$/.test(query)) return { text: 'Hola, Alex. ¿Vemos la agenda o retomamos tu última checklist?' };
  return { text: 'Esta demo local reconoce consultas sobre tu agenda, proyectos, checklist, agentes y saldo. Probá «¿Qué vence hoy?» o pedime «Anotá revisar el dominio».' };
}
