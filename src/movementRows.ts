import type { Entry } from './financeLedger';
import type { FinanceScope, ImportRow } from './finance';
import type { Project } from './model';
import { toCents } from './financeView';
export const columns = {
  paidOn: 'Fecha',
  description: 'Descripción',
  amount: 'Importe',
  kind: 'Tipo',
  currency: 'Moneda',
  category: 'Categoría',
  payer: 'Aportante',
  paymentMethod: 'Medio de pago',
  provider: 'Proveedor',
  customer: 'Cliente',
  project: 'Proyecto',
};
export type Column = keyof typeof columns;
export const keys = Object.keys(columns) as Column[];
export type Mapping = Partial<Record<Column, number>>;
export type Raw = Record<Column, string> & { line: number; include?: boolean };
const normalize = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const content = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim());
export function header(first: unknown[]) {
  const labels = first.map((v) => normalize(content(v)));
  const out: Mapping = {};
  for (const k of keys) {
    const i = labels.indexOf(normalize(columns[k]));
    if (i >= 0) out[k] = i;
  }
  if (out.currency === undefined && labels.includes('moneda original'))
    out.currency = labels.indexOf('moneda original');
  if (out.amount === undefined && labels.includes('monto')) out.amount = labels.indexOf('monto');
  if (out.payer === undefined && labels.includes('aportado por')) out.payer = labels.indexOf('aportado por');
  return out;
}
function localISO(text: string) {
  const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  return match ? [match[3], match[2].padStart(2, '0'), match[1].padStart(2, '0')].join('-') : text;
}
export function parseRows(rows: unknown[][], map: Mapping) {
  return rows.slice(1).flatMap((record, i) => {
    if (!record.some((v) => content(v))) return [];
    const raw = Object.fromEntries(keys.map((k) => [k, content(record[map[k] ?? -1])])) as Record<
      Column,
      string
    >;
    raw.paidOn = localISO(raw.paidOn);
    if (map.kind === undefined) raw.kind = raw.amount.startsWith('-') ? 'Gasto' : 'Ingreso';
    return [{ ...raw, line: i + 2 }];
  });
}
type Checked = { raw: Raw; row: ImportRow; error: string; matches: string[]; include: boolean };
export function review(
  raw: Raw[],
  entries: Entry[],
  projects: Project[],
  scope: FinanceScope,
  today: string
) {
  const index = new Map<string, Entry[]>(),
    seen = new Map<string, number>();
  const key = (incoming: boolean, day: string, n: number) => [incoming, day, n].join(':');
  for (const e of entries) {
    const incoming =
      e.kind === 'income' ||
      (e.kind === 'exchange' && e.item.incoming) ||
      (e.kind === 'plan' && (e.item.cashCents > 0 || e.item.expenseCents < 0));
    const record = (credit: boolean, amount: number) => {
      const k = key(credit, e.item.paidOn, amount);
      const bucket = index.get(k) ?? [];
      bucket.push(e);
      index.set(k, bucket);
    };
    record(incoming, e.item.amountCents);
    if (e.kind === 'transfer') record(true, e.item.amountCents);
    if (e.kind === 'income' && e.effective && e.effective !== e.item.amountCents) record(true, e.effective);
  }
  return raw.map((r): Checked => {
    const type = normalize(r.kind);
    const income = ['ingreso', 'income', 'credito', 'cobro'].includes(type);
    const expense = ['gasto', 'expense', 'egreso', 'debito', 'pago'].includes(type);
    const amountCents = toCents(r.amount.trim().replace(/^[-+]/, '')) ?? 0;
    const paidOn = r.paidOn.trim(),
      description = r.description.trim();
    const k = key(income, paidOn, amountCents);
    const found = index.get(k) ?? [],
      earlier = seen.get(k);
    const matches = [...found.map((e) => e.name), ...(earlier ? ['Fila ' + earlier] : [])];
    const jobs = r.project.trim() ? projects.filter((p) => normalize(p.name) === normalize(r.project)) : [];
    const day = new Date(paidOn + 'T00:00:00Z');
    const error =
      !income && !expense
        ? 'Indicá Ingreso o Gasto.'
        : income && r.amount.trim().startsWith('-')
          ? 'Un ingreso no puede ser negativo.'
          : !amountCents
            ? 'Revisá el importe.'
            : !description
              ? 'Falta la descripción.'
              : !/^\d{4}-\d\d-\d\d$/.test(paidOn) ||
                  !Number.isFinite(+day) ||
                  day.toISOString().slice(0, 10) !== paidOn ||
                  paidOn > today
                ? 'Revisá la fecha efectiva.'
                : r.currency.trim() && r.currency.trim().toUpperCase() !== scope.currency
                  ? 'Moneda distinta a ' + scope.currency + '.'
                  : income && (r.payer.trim() || r.provider.trim())
                    ? 'Aportante y proveedor solo se usan para gastos.'
                    : expense && r.customer.trim()
                      ? 'Cliente solo se usa para ingresos.'
                      : r.customer.trim() && (scope.spaceId !== 'company' || scope.currency !== 'ARS')
                        ? 'Clientes disponibles en Empresa ARS.'
                        : (r.payer.trim() || r.project.trim()) && scope.spaceId === 'personal'
                          ? 'Aportantes y proyectos requieren un espacio profesional.'
                          : r.project.trim() && jobs.length !== 1
                            ? 'Revisá el nombre del proyecto.'
                            : '';
    const include = !error && (r.include ?? !matches.length);
    if (include) seen.set(k, r.line);
    const row: ImportRow = {
      line: r.line,
      kind: income ? 'income' : 'expense',
      paidOn,
      amountCents,
      description,
      category: r.category.trim() || undefined,
      provider: r.provider.trim() || undefined,
      customer: r.customer.trim() || undefined,
      payer: r.payer.trim() || undefined,
      paymentMethod: r.paymentMethod.trim() || undefined,
      projectId: jobs[0]?.id,
      expectedIds: found.map((e) => e.key),
      allowDuplicate: include && matches.length > 0,
    };
    return { raw: r, row, error, matches, include };
  });
}
