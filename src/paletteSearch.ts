import { taskReminders } from './checklistContent';
import type { FinanceData, FinanceScope } from './finance';
import { ledger, dayLabel, type Entry } from './financeLedger';
import { formatCents } from './financeView';
import type { Workspace } from './model';
import { nextDate } from './reminderSchedule';

export type LocalTarget =
  | { kind: 'reminder'; id: string }
  | { kind: Entry['kind'] | 'account'; id: string; scope: FinanceScope };

type RecordHit = {
  title: string;
  subtitle: string;
  group: string;
  keywords: string;
  target: LocalTarget;
};

export function reminderIndex(ws: Workspace, today: string): RecordHit[] {
  const linked = taskReminders(ws.checklists);
  const lists = new Map(ws.checklists.map((c) => [c.id, c.name]));
  const reminders = new Map((ws.reminders ?? []).map((r) => [r.id, r]));
  for (const [id, { reminder }] of linked) reminders.set(id, reminder);
  return [...reminders.values()].map((r) => {
    const task = linked.get(r.id)?.task;
    const date = nextDate(r, today);
    const moment = date ? [date, r.time].filter(Boolean).join(' · ') : 'Serie finalizada';
    return {
      title: r.title,
      subtitle: [task ? lists.get(task.listId) : 'Agenda', moment, r.note].filter(Boolean).join(' · '),
      group: 'Aviso',
      keywords: r.repeat ? 'repetición recurrente' : '',
      target: { kind: 'reminder', id: r.id },
    };
  });
}

// FinanceData already contains all months. Reuse the rows shown in Finanzas.
export function financialIndex(
  data: FinanceData,
  projects: Workspace['projects'],
  spaceId: string
): RecordHit[] {
  const space = data.spaces.find((s) => s.id === spaceId && !s.archived);
  if (!space) return [];
  const accounts = data.accounts.filter((a) => a.spaceId === spaceId);
  const results: RecordHit[] = accounts.map((a) => ({
    title: a.name,
    subtitle: [space.name, a.currency, a.archived && 'Archivada'].filter(Boolean).join(' · '),
    group: 'Cuenta',
    keywords: 'finanzas',
    target: { kind: 'account', id: a.id, scope: { spaceId, currency: a.currency } },
  }));
  const labels = {
    expense: 'Gasto',
    income: 'Ingreso',
    transfer: 'Transferencia',
    payout: 'Entrega',
    payment: 'Pago',
    plan: 'Planificación',
    exchange: 'Conversión',
  };
  const seen = new Set<string>();
  for (const currency of new Set([space.currency, ...accounts.map((a) => a.currency)])) {
    const scope = { spaceId, currency };
    for (const row of ledger(data, projects, scope)) {
      if (seen.has(row.key)) continue;
      seen.add(row.key);
      const { kind, item } = row;
      const sign = kind === 'income' ? '+' : kind === 'expense' || kind === 'payment' ? '−' : '';
      results.push({
        title: row.name,
        subtitle: [labels[kind], dayLabel(item.paidOn), row.context].filter(Boolean).join(' · '),
        group: sign + formatCents(item.amountCents, currency),
        keywords: 'finanzas ' + space.name + ' ' + currency + ' ' + row.search,
        target: { kind, id: item.id, scope },
      });
    }
  }
  return results;
}

export function pendingTasks(ws: Workspace) {
  return ws.checklists.flatMap((list) =>
    [...list.loose, ...list.sections.flatMap((section) => section.blocks)]
      .filter((b) => b.kind === 'task' && !b.done && !b.reminder?.date)
      .map((block) => ({ list, block }))
  );
}
