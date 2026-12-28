import { useEffect, useMemo, useState } from 'react';
import type { Currency, FinanceData, FinanceScope } from './finance';
import { readReport } from './financeStorage';
import { formatCents } from './financeView';

export type ReportOptions = {
  range?: string;
  from?: string;
  to?: string;
  activity?: string;
  categoryId?: string;
  accountId?: string;
  projectId?: string;
  provider?: string;
  customerId?: string;
  consolidate?: boolean;
  recurrence?: string;
};
export type ReportQuery = FinanceScope & ReportOptions & { month: string };
export type Totals = { count: number; incomeCents: number; expenseCents: number; netCents: number };
export type Groups = Record<string, Totals>;
export type Fact = {
  key: string;
  paidOn: string;
  currency: Currency;
  originalIncomeCents: number;
  originalExpenseCents: number;
  incomeCents: number;
  expenseCents: number;
  rateMicros: number | null;
  quotedOn: string | null;
  projectId: string;
  categoryId: string;
  customerId: string;
  recurring: boolean;
};
export type Report = FinanceScope & {
  asOf: string;
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  consolidated: boolean;
  missingRates: Record<string, number>;
  originals: Groups;
  previousOriginals: Groups;
  undated: Groups;
  current?: Totals & {
    categories: Groups;
    series: Groups;
    recurring: Groups;
    customers: Groups;
    projects: Groups;
  };
  previous?: Totals;
  rows?: Fact[];
};
export function comparison(value: number, base: number, currency: Currency) {
  const delta = value - base;
  return (
    (delta > 0 ? '+' : '') +
    formatCents(delta, currency) +
    (base > 0
      ? ' · ' +
        (delta > 0 ? '+' : '') +
        ((100 * delta) / base).toLocaleString('es-AR', { maximumFractionDigits: 1 }) +
        ' %'
      : '')
  );
}
export function useReport(
  data: FinanceData,
  scope: FinanceScope,
  month: string,
  options: ReportOptions | undefined,
  active: boolean
) {
  const query = useMemo(
    () => ({ spaceId: scope.spaceId, currency: scope.currency, month, ...options }),
    [scope.spaceId, scope.currency, month, options]
  );
  const [attempt, retry] = useState(0);
  const [state, set] = useState<{ data: FinanceData; query: ReportQuery; report?: Report; error?: string }>();
  useEffect(() => {
    if (!active) return;
    let live = true;
    readReport(data.asOf, query).then(
      (report) => {
        if (live) set({ data, query, report });
      },
      (reason) => {
        if (live) set({ data, query, error: reason instanceof Error ? reason.message : String(reason) });
      }
    );
    return () => {
      live = false;
    };
  }, [data, query, active, attempt]);
  const valid = active && state?.query === query && state.data === data;
  const report = valid ? state.report : undefined;
  const summary = useMemo(() => {
    if (!report) return;
    const {
      from,
      to,
      previousFrom,
      previousTo,
      current,
      previous,
      undated,
      missingRates,
      originals,
      previousOriginals,
    } = report;
    return {
      query,
      from,
      to,
      previousFrom,
      previousTo,
      previous: previous ?? null,
      undated,
      originals,
      previousOriginals,
      missingRates: Object.keys(missingRates).length,
      transferCents: 0,
      count: current?.count ?? 0,
      incomeCents: current?.incomeCents ?? 0,
      expenseCents: current?.expenseCents ?? 0,
      error: current ? '' : 'Faltan cotizaciones para consolidar.',
    };
  }, [query, report]);
  return {
    query,
    summary,
    report: valid ? report : state?.report,
    loading: !valid,
    retry: () => {
      set(undefined);
      retry((n) => n + 1);
    },
    error: valid ? state.error : undefined,
  };
}
export type ReportSummary = NonNullable<ReturnType<typeof useReport>['summary']>;
