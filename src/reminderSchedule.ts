import type { DueEvent, Reminder, Repeat, Schedule } from './model';

export const frequencies: Record<Repeat, string> = {
  daily: 'Todos los días',
  weekly: 'Cada semana',
  monthly: 'Cada mes',
  yearly: 'Cada año',
};
const dayMs = 86400000;
const stamp = (s: string) => Date.parse(s + 'T00:00:00Z');
export function validDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = stamp(date);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().startsWith(date);
}

export function validSchedule(r: Schedule & { date: string }) {
  return (
    validDate(r.date) &&
    (r.time === undefined || (typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time))) &&
    (r.duration === undefined ||
      (!!r.time && Number.isInteger(r.duration) && r.duration >= 1 && r.duration <= 1440)) &&
    (r.repeat === undefined || (typeof r.repeat === 'string' && Object.hasOwn(frequencies, r.repeat))) &&
    (r.until === undefined || (!!r.repeat && validDate(r.until) && r.until >= r.date)) &&
    (r.skipped === undefined ||
      (!!r.repeat &&
        Array.isArray(r.skipped) &&
        r.skipped.every(validDate) &&
        new Set(r.skipped).size === r.skipped.length))
  );
}

export function timeLabel({ time, duration }: Schedule) {
  if (!time || !duration) return time ?? '';
  const [h, m] = time.split(':').map(Number);
  const end = h * 60 + m + duration;
  const at = (n: number) => String(n).padStart(2, '0');
  return time + '–' + at(Math.floor(end / 60) % 24) + ':' + at(end % 60) + (end >= 1440 ? ' (+1 día)' : '');
}
export const scheduleLabel = (s: Schedule) =>
  [timeLabel(s), s.repeat && frequencies[s.repeat]].filter(Boolean).join(' · ');
export const byDateAndTime = (a: DueEvent, b: DueEvent) =>
  a.date.localeCompare(b.date) ||
  (a.time ?? '24:00').localeCompare(b.time ?? '24:00') ||
  a.name.localeCompare(b.name, 'es-AR');

export function plusDays(date: string, n: number) {
  const d = new Date(stamp(date) + n * dayMs);
  return d.getUTCFullYear() > 9999 ? '9999-12-31' : d.toISOString().slice(0, 10);
}
const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
function monthDay(month: number, day: number) {
  const last = new Date(0);
  last.setUTCFullYear(Math.floor(month / 12), (month % 12) + 1, 0);
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}
export const monthEnd = (month: string) => monthDay(monthIndex(month), 31);

// Jump to the requested window. Always compute from the original day so Jan 31
// becomes Feb 28/29 and then Mar 31, even in local time zones with DST.
export function* datesFor(r: Reminder, from: string, to: string): Generator<string> {
  const last = r.until && r.until < to ? r.until : to;
  if (r.date > last || from > last) return;
  if (!r.repeat) {
    if (r.date >= from) yield r.date;
    return;
  }
  const omitted = new Set(r.skipped);
  if (r.repeat === 'daily' || r.repeat === 'weekly') {
    const start = stamp(r.date),
      step = dayMs * (r.repeat === 'weekly' ? 7 : 1),
      end = stamp(last);
    const first = start + Math.max(0, Math.ceil((stamp(from) - start) / step)) * step;
    for (let t = first; t <= end; t += step) {
      const key = new Date(t).toISOString().slice(0, 10);
      if (!omitted.has(key)) yield key;
    }
  } else {
    const start = monthIndex(r.date),
      step = r.repeat === 'monthly' ? 1 : 12,
      end = monthIndex(last);
    const first = start + Math.max(0, Math.ceil((monthIndex(from) - start) / step)) * step;
    for (let m = first; m <= end; m += step) {
      const key = monthDay(m, Number(r.date.slice(-2)));
      if (key >= from && key <= last && !omitted.has(key)) yield key;
    }
  }
}

export function nextDate(r: Reminder, from: string): string | undefined {
  return r.repeat ? datesFor(r, from, '9999-12-31').next().value : r.date;
}
export const reminderEventId = (r: Reminder, date: string) =>
  r.repeat ? 'occurrence:' + date + ':' + r.id : 'reminder:' + r.id;

export function reminderEvent(r: Reminder, date: string): DueEvent {
  return {
    id: reminderEventId(r, date),
    reminderId: r.id,
    kind: 'Aviso',
    name: r.title,
    detail: r.note,
    date,
    time: r.time,
    duration: r.duration,
    repeat: r.repeat,
  };
}
// Standalone dates retain overdue status. A past repetition stays in its month,
// and never turns a daily habit into a growing backlog on Home.
export function reminderEvents(reminders: Reminder[], from: string, to: string) {
  const result: DueEvent[] = [];
  for (const r of reminders) {
    if (!r.repeat) result.push(reminderEvent(r, r.date));
    else for (const date of datesFor(r, from, to)) result.push(reminderEvent(r, date));
  }
  return result;
}
export function resolveReminder(reminders: Reminder[], id: string) {
  const match = /^occurrence:(\d{4}-\d\d-\d\d):(.+)$/.exec(id);
  if (!match && !id.startsWith('reminder:')) return;
  const r = reminders.find((r) => r.id === (match?.[2] ?? id.slice(9)));
  if (!r) return;
  if (!match) return reminderEvent(r, r.date);
  const date = match[1];
  if (r.repeat && validDate(date) && nextDate(r, date) === date) return reminderEvent(r, date);
}
