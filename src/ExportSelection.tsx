import { useState } from 'react';
import { Download } from 'lucide-react';
import type { FinanceData, FinanceScope } from './finance';
import type { Project } from './model';
import { exportFinance } from './financeStorage';
import type { Entry } from './financeLedger';
import type { Fact } from './reports';
import { rateText } from './CurrencyDialog';

type Props = {
  data: FinanceData;
  projects: Project[];
  scope: FinanceScope;
  rows: Entry[];
  facts?: Fact[];
  all?: boolean;
  activityOnly?: boolean;
  period: string;
};
const headers = [
  'Espacio',
  'Período',
  'Fecha',
  'Tipo',
  'Descripción',
  'Cuenta',
  'Categoría',
  'Cliente',
  'Proyecto',
  'Proveedor',
  'Aportante',
  'Medio de pago',
  'Moneda original',
  'Importe',
  'Ingreso original',
  'Gasto original',
  'Moneda del informe',
  'Ingresos',
  'Gastos',
  'Resultado',
  'ARS por USD',
  'Fecha de cotización',
  'Destino',
  'Moneda destino',
  'Recibido',
  'Identificador',
];
const types = {
  income: 'Ingreso',
  expense: 'Gasto',
  plan: 'Planificación',
  payment: 'Débito',
  transfer: 'Transferencia',
  payout: 'Entrega',
  exchange: 'Conversión',
};
function values({ rows, data, projects, scope, period, all, activityOnly, facts }: Props) {
  const names = (list: { id: string; name: string }[]) => new Map(list.map((i) => [i.id, i.name]));
  const categories = names(data.categories),
    clients = names(data.customers),
    jobs = names(projects),
    accounts = names(data.accounts);
  const space = data.spaces.find((s) => s.id === scope.spaceId)!.name;
  return rows.map((r, index) => {
    const { item, kind } = r;
    const fact = facts?.[index];
    const nominal = all ? item.amountCents : r.effective!;
    const originalIncome =
      fact?.originalIncomeCents ?? (kind === 'plan' ? item.incomeCents : kind === 'income' ? nominal : 0);
    const originalExpense =
      fact?.originalExpenseCents ??
      (kind === 'plan' ? item.expenseCents : kind === 'expense' || kind === 'payment' ? nominal : 0);
    const income = fact?.incomeCents ?? originalIncome,
      expense = fact?.expenseCents ?? originalExpense;
    const exchange = kind === 'exchange' ? item.exchange : null;
    const amount =
      kind === 'plan' && !fact && (activityOnly || (item.op === 'shared' && !item.cashCents))
        ? Math.abs(item.expenseCents || item.incomeCents)
        : nominal;
    const rate = exchange?.rateMicros ?? fact?.rateMicros;
    const dest = kind === 'transfer' ? item.destinationAccountId : exchange?.destinationAccountId;
    return [
      space,
      period,
      item.paidOn,
      types[kind],
      r.name,
      accounts.get(exchange?.accountId ?? item.accountId ?? '') ?? '',
      categories.get(r.categoryId) ?? '',
      clients.get(fact?.customerId ?? r.customerId) ?? '',
      jobs.get(fact?.projectId ?? r.projectId) ?? '',
      r.provider,
      kind === 'expense' ? item.advancedBy : null,
      'paymentMethod' in item ? item.paymentMethod : null,
      exchange?.currency ?? item.currency,
      exchange?.amountCents ?? amount,
      originalIncome,
      originalExpense,
      scope.currency,
      income,
      expense,
      income - expense,
      rate ? rateText(rate) : null,
      exchange?.paidOn ?? fact?.quotedOn ?? null,
      accounts.get(dest ?? '') ?? '',
      exchange?.destinationCurrency ?? (kind === 'transfer' ? item.currency : null),
      exchange?.receivedCents ?? (kind === 'transfer' ? amount : null),
      r.key,
    ];
  });
}
export function ExportSelection(props: Props) {
  const [busy, setBusy] = useState(false);
  const [message, set] = useState('');
  async function download(format: 'csv' | 'xlsx') {
    setBusy(true);
    set('');
    try {
      const ok = await exportFinance(
        props.data.asOf,
        'Pulso-' + props.scope.currency + '-' + props.data.asOf,
        { format, headers, rows: values(props) }
      );
      if (ok) set('Exportación · ' + props.rows.length + ' filas');
    } catch (err) {
      set(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  if (!props.rows.length) return null;
  return (
    <div className="report-export" role="group" aria-label="Exportar selección">
      <Download size={14} />
      {(['csv', 'xlsx'] as const).map((format) => (
        <button
          type="button"
          className="text-link"
          key={format}
          disabled={busy}
          onClick={() => download(format)}
        >
          {format === 'csv' ? 'CSV' : 'Excel'}
        </button>
      ))}
      {message && <small role="status">{message}</small>}
    </div>
  );
}
