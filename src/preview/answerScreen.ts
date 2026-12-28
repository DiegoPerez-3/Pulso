import { comparison } from '../reports';
import { answerWorkspacePulse, type PulseContext } from '../pulseAnswers';
import { parsePulseQuery } from '../pulseQuery';
import { dateLabel, fromISO, localDate, type Checklist } from '../model';
import { projectEconomy, distribution } from '../professional';
import { budgetUsage, projection } from '../planning';
import { ledger, selection, selectionSummary, offsetDay } from '../financeLedger';
import {
  managementEvents,
  availableToday,
  monthActivity,
  formatCents,
  outstandingDebt,
} from '../financeView';
import type { Mention, TurnContext } from '../pulsoAgentApi';

export type DemoChange = { title: string; destination: string } & (
  | { kind: 'task'; checklist: string }
  | { kind: 'reminder'; date: string }
);
export type DemoReply = { text: string; change?: DemoChange };

function pending(list: Checklist) {
  return [...list.loose, ...list.sections.flatMap((s) => s.blocks)].filter(
    (t) => t.kind === 'task' && !t.done
  );
}

export function answerScreen(
  text: string,
  screen: TurnContext,
  context: PulseContext,
  mentions: Mention[] = []
): DemoReply {
  const { ws, events, finance } = context;
  const { query, task } = parsePulseQuery(text);
  if (mentions.length) {
    const related = (m: Mention) =>
      ws.checklists.filter((list) => (m.kind === 'project' ? list.projectId === m.id : list.id === m.id));
    if (!task) {
      const unique = new Map(mentions.map((m) => [m.kind + '/' + m.id, m]));
      return {
        text: [...unique.values()]
          .map((m) => {
            const total = related(m).reduce((sum, list) => sum + pending(list).length, 0);
            return '• ' + m.name + ' · ' + total + (total === 1 ? ' tarea pendiente' : ' tareas pendientes');
          })
          .join('\n'),
      };
    }
    const here = /\b(aca|aqui|esta checklist|esta lista)\b/.test(query);
    const directed = mentions.filter((m) => /\b(en|a|para|hacia)\s+$/i.test(text.slice(0, m.start)));
    const targets = here
      ? ws.checklists.filter((c) =>
          screen.checklistId
            ? screen.checklistId === c.id
            : screen.projectId && screen.projectId === c.projectId
        )
      : (directed.length === 1 ? directed : mentions).flatMap(related);
    if (targets.length !== 1) return { text: '¿En qué checklist querés agregar la tarea?' };
    screen = { page: 'Editor', checklistId: targets[0].id };
  }
  const label = screen.label || screen.page;
  const lists = ws.checklists.filter((list) =>
    screen.checklistId
      ? list.id === screen.checklistId
      : screen.projectId
        ? list.projectId === screen.projectId
        : true
  );
  const reminder = text.match(
    /^(?:cre[aá]|agreg[aá]|anot[aá])(?:me)?\s+(?:un\s+)?(?:aviso|recordatorio)(?:\s+para)?[\s:]+(.+)/i
  );
  if (reminder) {
    if (!screen.date)
      return {
        text: 'Abrí el día del calendario y elegí «Consultar a Pulso» para indicar la fecha del aviso.',
      };
    return {
      text: 'Preparé este aviso. ¿Lo agendo?',
      change: {
        kind: 'reminder',
        title: reminder[1].trim(),
        destination: dateLabel(fromISO(screen.date), { dateStyle: 'long' }),
        date: screen.date,
      },
    };
  }
  if (task) {
    const list = (screen.checklistId || screen.projectId) && lists.length === 1 ? lists[0] : undefined;
    if (!list) return { text: 'Abrí la checklist de destino para agregar la tarea en esta demo.' };
    const title = task.replace(/^para\s+/i, '').trim();
    return {
      text: '¿Agrego esta tarea a la checklist?',
      change: {
        kind: 'task',
        title,
        checklist: list.id,
        destination: [ws.projects.find((p) => p.id === list.projectId)?.name, list.name]
          .filter(Boolean)
          .join(' · '),
      },
    };
  }
  if (query.includes('antes de publicar')) {
    return {
      text: 'Revisá estos puntos antes de publicar.\n\n1. Probar el **formulario** de contacto\n2. Revisar la portada\n   - Verificar la versión móvil\n3. Comprobar los enlaces del catálogo',
    };
  }
  if (screen.blockId) {
    const list = lists[0];
    const block =
      list && [...list.loose, ...list.sections.flatMap((s) => s.blocks)].find((b) => b.id === screen.blockId);
    if (!block) return { text: 'Ese bloque ya no está en la checklist.' };
    return {
      text:
        'Para «' +
        (block.text || 'Sin texto') +
        '» probaría estos pasos.\n\n1. Definí qué resultado esperás.\n2. Prepará una primera versión y revisala.\n3. Registrá los ajustes que queden pendientes.',
    };
  }
  if (
    screen.page === 'Proyecto' &&
    finance &&
    screen.projectId &&
    screen.spaceId &&
    screen.currency &&
    /\b(costo|costos|cuanto|resultado|cobra\w*|pagos?|gastos?|presupuesto)\b/.test(query)
  ) {
    const info = projectEconomy(
      finance,
      { spaceId: screen.spaceId, currency: screen.currency },
      screen.projectId
    );
    const money = (v: number) => formatCents(v, screen.currency);
    return {
      text: [
        label,
        finance.spaces.find((s) => s.id === screen.spaceId)?.name + ' · ' + screen.currency,
        info.budget !== null && 'Presupuesto acordado · ' + money(info.budget),
        'Cobrado · ' + money(info.collected),
        info.outstanding !== null && 'Pendiente del acuerdo · ' + money(info.outstanding),
        'Gastos pagados · ' + money(info.costs),
        'Resultado de caja · ' + money(info.result),
        'Por cobrar · ' + money(info.receivable),
        'Por pagar · ' + money(info.payable),
        info.unassigned > 0 && 'Gastos del espacio sin proyecto · ' + info.unassigned,
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
  }
  if (
    screen.financeView !== 'Informes' &&
    screen.financeView !== 'Gestión' &&
    screen.financeView !== 'Planificación' &&
    /\b(hoy|manana|semana|agentes|cuotas?)\b/.test(query)
  )
    return answerWorkspacePulse(text, context);
  if (screen.page === 'Finanzas' && screen.period && finance) {
    const month = screen.period;
    const space = finance.spaces.find((s) =>
      screen.spaceId ? s.id === screen.spaceId : s.name === screen.section
    );
    if (!space) return { text: 'Volvé a abrir el espacio financiero para consultar sus movimientos.' };
    const currency = screen.currency ?? space.currency;
    const scope = { spaceId: space.id, currency } as const;
    const { monthlyExpense, monthlyIncome, monthlyPayments } = monthActivity(finance, month, scope);
    const before = fromISO(month + '-01');
    before.setMonth(before.getMonth() - 1);
    const previous = monthActivity(finance, localDate(before).slice(0, 7), scope).monthlyExpense;
    const money = (value: number) => formatCents(value, currency);
    const available = availableToday(finance, scope);
    if (screen.financeView === 'Resumen' && /deuda|cuanto debo/.test(query)) {
      const { rows, total } = outstandingDebt(finance, scope);
      return {
        text: [
          space.name + ' · ' + currency,
          'Deuda pendiente · ' + (total === null ? 'Fuera del rango de importes' : money(total)),
          ...rows.map((d) => d.name + ' · ' + money(d.amountCents)),
        ].join('\n\n'),
      };
    }
    if (screen.financeView === 'Informes') {
      const s = screen.financeSelection;
      if (!s || !('query' in s)) return { text: 'Esperá a que se actualice el informe.' };
      const p = s.previous;
      const date = (day: string) => day.split('-').reverse().join('/');
      const lines = [space.name + ' · ' + date(s.from) + ' a ' + date(s.to) + ' · ' + currency];
      if (s.error || !p) {
        lines.push(s.error);
        for (const [label, group] of [
          ['Selección', s.originals],
          ['Anterior', s.previousOriginals],
        ] as const)
          for (const [unit, v] of Object.entries(group))
            lines.push(
              label +
                ' · ' +
                unit +
                ' · ' +
                v.count +
                ' movimientos · Ingresos ' +
                formatCents(v.incomeCents, unit as 'ARS' | 'USD') +
                ' · Gastos ' +
                formatCents(v.expenseCents, unit as 'ARS' | 'USD')
            );
      } else {
        lines.push(
          s.count + ' movimientos · Comparado con ' + date(s.previousFrom) + ' a ' + date(s.previousTo)
        );
        for (const [name, n, b] of [
          ['Ingresos', s.incomeCents, p.incomeCents],
          ['Gastos', s.expenseCents, p.expenseCents],
          ['Ahorro', s.incomeCents - s.expenseCents, p.netCents],
        ] as const)
          lines.push(
            name + ' · ' + money(n) + ' · anterior ' + money(b) + ' · variación ' + comparison(n, b, currency)
          );
      }
      for (const [unit, v] of Object.entries(s.undated))
        lines.push(
          'Fuera de la serie por falta de fecha · ' + formatCents(v.incomeCents, unit as 'ARS' | 'USD')
        );
      return { text: lines.join('\n\n') };
    }
    if (
      screen.financeView === 'Planificación' ||
      (space.id !== 'company' && /proyeccion|presupuestos?|cuanto me queda|saldo estimado/.test(query))
    ) {
      const end = /semana/.test(query)
        ? offsetDay(finance.asOf, 6)
        : /\bhoy\b/.test(query)
          ? finance.asOf
          : undefined;
      const p = projection(finance, scope, end?.slice(0, 7) ?? month, end);
      const budget = p.plans
        .filter((r) => r.kind === 'budget')
        .map((b) => {
          const usage = budgetUsage(finance, b);
          return b.name + ' · ' + money(usage.spent) + ' de ' + money(b.amountCents) + ' · ' + usage.label;
        });
      const goals = p.plans
        .filter((r) => r.kind === 'goal')
        .map(
          (r) =>
            r.name +
            ' · ' +
            money(r.amountCents - r.remainingCents) +
            ' reservados de ' +
            money(r.amountCents)
        );
      const debts = p.plans
        .filter((r) => ['card', 'loan', 'shared'].includes(r.kind))
        .map(
          (r) =>
            r.name +
            ' · ' +
            (r.remainingCents < 0 ? 'A favor ' : r.incoming ? 'Por cobrar ' : 'Por pagar ') +
            money(Math.abs(r.remainingCents))
        );
      const details = p.included.map(
        (r) => r.dueDate + ' · ' + r.name + ' · ' + (r.incoming ? '+ ' : '− ') + money(r.amountCents)
      );
      const pending = p.missing.map(
        (r) =>
          r.dueDate +
          ' · ' +
          r.name +
          ' · ' +
          formatCents(r.amountCents, r.currency) +
          ' sin conversión. Queda fuera del cálculo.'
      );
      return {
        text: [
          label + ' · ' + currency,
          end && 'Hasta el ' + end,
          'Disponible hoy · ' + (p.base === null ? 'Falta saldo inicial' : money(p.base)),
          ...(p.valid
            ? [
                'Ingresos previstos · ' + money(p.incoming),
                'Pagos previstos · ' + money(p.outgoing),
                p.balance === null
                  ? 'Variación prevista · ' + money(p.delta)
                  : 'Saldo estimado · ' + money(p.balance),
                ...details,
                ...pending,
              ]
            : [p.overflow ? 'La proyección supera el rango admitido.' : 'Fuera del período de proyección.']),
          ...budget,
          ...goals,
          ...debts,
        ]
          .filter(Boolean)
          .join('\n\n'),
      };
    }
    if (screen.financeView === 'Gestión') {
      const id = screen.financeFilters?.projectId;
      const info = id ? projectEconomy(finance, scope, id) : undefined;
      const pending = managementEvents(events ?? [], scope, finance.asOf, screen.financeFilters);
      const details = pending
        .filter((e) => !id || e.projectId === id)
        .map(
          (e) =>
            e.name +
            ' · ' +
            e.kind +
            ' · ' +
            money(e.amountCents!) +
            ' · ' +
            e.date.split('-').reverse().join('/')
        );
      const total = (kind: string) =>
        pending.filter((e) => e.kind === kind).reduce((n, e) => n + e.amountCents!, 0);
      return {
        text: [
          label,
          ...(info
            ? [
                ws.projects.find((p) => p.id === id)?.name,
                'Presupuesto acordado · ' + (info.budget === null ? 'Sin definir' : money(info.budget)),
                'Cobrado · ' + money(info.collected),
                'Gastos pagados · ' + money(info.costs),
                'Resultado de caja · ' + money(info.result),
                info.outstanding !== null && 'Pendiente del acuerdo · ' + money(info.outstanding),
                'Vencido · ' + money(info.overdue),
              ]
            : distribution(finance, scope).map(
                (r) =>
                  r.person +
                  ' · Ganancia ' +
                  money(r.profit) +
                  ' · Recuperado ' +
                  money(r.recovered) +
                  ' · Entregado ' +
                  money(r.delivered)
              )),
          'Por cobrar · ' + money(total('Cobro')),
          'Por pagar · ' + money(total('Pago')),
          ...details,
        ]
          .filter(Boolean)
          .join('\n\n'),
      };
    }
    if (screen.financeView === 'Movimientos') {
      const result =
        screen.financeSelection ??
        selectionSummary(selection(ledger(finance, ws.projects, scope), month, screen.financeFilters ?? {}));
      return {
        text:
          label +
          '\n\n' +
          (result.error ||
            [
              result.count + (result.count === 1 ? ' movimiento' : ' movimientos'),
              'Ingresos · ' + money(result.incomeCents),
              'Gastos · ' + money(result.expenseCents),
              'Diferencia · ' + money(result.incomeCents - result.expenseCents),
              'Transferencias · ' + money(result.transferCents),
            ].join('\n\n')),
      };
    }
    return {
      text:
        label +
        '\n\nDisponible hoy · ' +
        (available === null ? 'Falta saldo inicial' : money(available)) +
        '\n\nIngresos · ' +
        money(monthlyIncome) +
        '\n\nGastos · ' +
        money(monthlyExpense) +
        '\n\nDiferencia · ' +
        money(monthlyIncome - monthlyExpense) +
        '\n\nGastos del mes anterior · ' +
        money(previous) +
        (space.id === 'personal' && currency === 'ARS'
          ? '\n\nPagos registrados por ' +
            money(monthlyPayments) +
            ' · Suscripciones activas · ' +
            (finance.subscriptions
              .filter((s) => s.active)
              .map((s) => s.name)
              .join(', ') || 'Ninguna')
          : ''),
    };
  }
  if (screen.page === 'Vencimientos' && screen.period) {
    const due = (events ?? [])
      .filter((e) => (screen.date ? e.date === screen.date : e.date.startsWith(screen.period!)))
      .sort((a, b) => a.date.localeCompare(b.date));
    return {
      text:
        label +
        '\n\n' +
        (due.length
          ? due
              .slice(0, 10)
              .map(
                (e) => '- ' + dateLabel(fromISO(e.date), { day: 'numeric', month: 'short' }) + ' · ' + e.name
              )
              .join('\n')
          : 'Sin vencimientos en los datos disponibles.'),
    };
  }
  if (screen.page === 'Proyecto' || screen.page === 'Editor') {
    const tasks = lists.flatMap(pending);
    return {
      text:
        label +
        '\n\n' +
        (tasks.length
          ? (tasks.length === 1
              ? 'Queda 1 tarea pendiente.'
              : 'Quedan ' + tasks.length + ' tareas pendientes.') +
            '\n\n' +
            tasks
              .slice(0, 8)
              .map((t) => '- ' + (t.text || 'Tarea sin título'))
              .join('\n')
          : 'No hay tareas pendientes.'),
    };
  }
  if (query.includes('pendientes') && ['Proyectos', 'Checklists'].includes(screen.page)) {
    const rows =
      screen.page === 'Proyectos'
        ? ws.projects.map((p) => ({
            name: p.name,
            count: lists.filter((l) => l.projectId === p.id).flatMap(pending).length,
          }))
        : lists.map((l) => ({
            name: [ws.projects.find((p) => p.id === l.projectId)?.name, l.name].filter(Boolean).join(' · '),
            count: pending(l).length,
          }));
    return {
      text:
        rows
          .sort((a, b) => b.count - a.count)
          .map((r) => '- ' + r.name + ' · ' + r.count)
          .join('\n') || 'No hay pendientes.',
    };
  }
  return answerWorkspacePulse(text, context);
}
