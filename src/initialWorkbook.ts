import type { CollectionMode } from './finance';

export const collectionOptions = [
  { value: 'recurring', label: 'Mensual' },
  { value: 'once', label: 'Pago sin continuidad' },
  { value: 'paused', label: 'En pausa' },
] as const;

export interface InitialExpense {
  description: string;
  paidOn: string;
  amountCents: number;
  provider?: string;
  paymentMethod?: string;
  category?: string;
  advancedBy?: string;
}

export interface InitialIncome {
  collectionMode?: CollectionMode;
  firstReceiptCents?: number;
  customerName: string;
  firstPaidOn: string;
  amountCents: number;
  monthlyCents: number;
  paidThrough: string;
  nextDueDate: string;
  description?: string;
  paymentMethod?: string;
  category?: string;
  datePrecision?: 'effective' | 'accumulated';
}

export interface InitialImportPayload {
  expenses: InitialExpense[];
  incomes: InitialIncome[];
}

// The review keeps monthly settings while the user tries another mode. Only
// values that apply to their final choice are sent to the accounting engine.
export function confirmedImport(
  draft: InitialImportPayload
): InitialImportPayload {
  return {
    ...draft,
    expenses: draft.expenses.map((row) => ({ ...row, advancedBy: row.advancedBy?.trim() })),
    incomes: draft.incomes.map((row) => {
      const { firstReceiptCents, ...rest } = row;
      if (row.collectionMode === 'once') {
        return {
          ...rest,
          monthlyCents: 0,
          paidThrough: '',
          nextDueDate: '',
          datePrecision: 'effective',
        };
      }
      return row.datePrecision === 'effective' ? rest : row;
    }),
  };
}

const normalize = (value: unknown) =>
  String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

type WorkbookSheet = { sheet: string; data: unknown[][] };

const expenseDescriptions = [
  'descripcion',
  'concepto',
  'descripcion de elementos',
];
const incomeDescriptions = [
  'descripcion',
  'concepto',
  'descripcion del ingreso',
  'proyecto',
];
const expenseAmounts = ['importe', 'monto', 'importe ars'];
const incomeAmounts = ['importe', 'monto', 'total acumulado'];
const paymentDates = ['fecha del primer pago', 'primer pago', 'fecha'];
const totalLabels = ['total', 'totales', 'total general'];

function readTable(
  sheets: WorkbookSheet[],
  name: string,
  key: string,
  fields: string[]
) {
  const sheet = sheets.find(
    (item) => normalize(item.sheet) === normalize(name)
  );
  if (!sheet) throw new Error('Falta la hoja «' + name + '».');
  const start = sheet.data.findIndex((row) =>
    row.some((cell) => normalize(cell) === key)
  );
  if (start < 0)
    throw new Error('No se encontró la columna «' + key + '» en ' + name + '.');
  const header = sheet.data[start].map(normalize);
  // A workbook can continue its reimbursement calculations below the ledger.
  // Only cells belonging to the transaction identify another row to import.
  const keyColumn = header.indexOf(key);
  const ledgerColumns = header.flatMap((name, i) =>
    fields.includes(name) ? [i] : []
  );
  return sheet.data.slice(start + 1).flatMap((row, index) => {
    const populated = ledgerColumns
      .map((i) => normalize(row[i]))
      .filter(Boolean);
    if (!populated.length || totalLabels.includes(populated[0])) return [];
    // Some summaries put the label outside the table and only the sum under Importe.
    if (!normalize(row[keyColumn])) {
      const firstCell = row.find((value) => normalize(value));
      if (totalLabels.includes(normalize(firstCell))) return [];
    }
    function get(...names: string[]) {
      for (const col of names) {
        const at = header.indexOf(col);
        if (at >= 0 && normalize(row[at]) !== '') return row[at];
      }
    }
    return [{ get, where: name + ', fila ' + (start + index + 2) }];
  });
}

function textCell(value: unknown, field?: string): string {
  const text = String(value ?? '').trim();
  if (field && !text) throw new Error(field + ': falta el valor.');
  return text;
}

function cents(value: unknown, field: string) {
  let amount = value;
  if (typeof amount === 'string') {
    const s = amount.trim().replace(/^\$\s*/, '');
    if (/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(s))
      amount = Number(s.replaceAll('.', '').replace(',', '.'));
    else if (/^\d+\.\d{1,2}$/.test(s)) amount = Number(s);
  }
  if (typeof amount !== 'number' || !Number.isFinite(amount))
    throw new Error(field + ': ingresá un importe numérico en pesos.');
  const result = Math.round(amount * 100);
  if (
    !Number.isSafeInteger(result) ||
    result <= 0 ||
    Math.abs(amount * 100 - result) > 0.0001
  ) {
    throw new Error(
      field + ': el importe debe ser positivo y tener hasta dos decimales.'
    );
  }
  return result;
}

function iso(value: unknown, field: string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  let text = textCell(value, field);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (local)
    text =
      local[3] +
      '-' +
      local[2].padStart(2, '0') +
      '-' +
      local[1].padStart(2, '0');
  const d = new Date(text + 'T00:00:00Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
    Number.isNaN(d.getTime()) ||
    d.toISOString().slice(0, 10) !== text
  ) {
    throw new Error(
      field + ': usá una fecha de Excel, DD/MM/AAAA o AAAA-MM-DD.'
    );
  }
  return text;
}

export async function readWorkbook(file: File): Promise<InitialImportPayload> {
  const { default: readExcel } = await import('read-excel-file/browser');
  let sheets;
  try {
    sheets = await readExcel(file);
  } catch {
    throw new Error(
      'No se pudo leer el archivo. Elegí un libro de Excel .xlsx.'
    );
  }
  return parseWorkbookSheets(sheets);
}

export function parseWorkbookSheets(
  sheets: WorkbookSheet[]
): InitialImportPayload {
  const expenseRows = readTable(sheets, 'Gastos', 'fecha', [
    'fecha',
    ...expenseDescriptions,
    ...expenseAmounts,
  ]);
  const expenses = expenseRows.map(({ get, where }) => ({
    description: textCell(
      get(...expenseDescriptions),
      where + ' · descripción'
    ),
    paidOn: iso(get('fecha'), where + ' · fecha'),
    amountCents: cents(get(...expenseAmounts), where + ' · importe'),
    provider: textCell(get('proveedor')),
    paymentMethod: textCell(get('medio de pago', 'tipo de pago')),
    category: textCell(get('categoria', 'categoria de gastos de ia')),
    advancedBy: textCell(get('adelantado por', 'quien adelanto', 'pagado por', 'aportante')),
  }));
  const incomeRows = readTable(sheets, 'Ingresos', 'cliente', [
    'cliente',
    ...paymentDates,
    ...incomeDescriptions,
    ...incomeAmounts,
  ]);
  const incomes = incomeRows.map(({ get, where }): InitialIncome => {
    const state = normalize(get('estado', 'estado de cobro'));
    if (state && !['cobrado', 'cobrada', 'pagado', 'pagada'].includes(state)) {
      throw new Error(
        where +
          ': revisá el estado. La carga inicial sólo incorpora ingresos cobrados.'
      );
    }
    const precision = normalize(get('detalle de fechas', 'tipo de ingreso'));
    if (
      precision &&
      !['pago unico', 'acumulado', 'adelanto'].includes(precision)
    ) {
      throw new Error(
        where + ': en Detalle de fechas usá «Pago único» o «Acumulado».'
      );
    }
    const monthly = get('cuota mensual');
    const covered = get('pagado hasta', 'mes cubierto');
    const next = get('proximo cobro', 'proximo vencimiento');
    const modeText = normalize(get('modo de cobro'));
    const mode = modeText
      ? collectionOptions.find((option) => normalize(option.label) === modeText)
          ?.value
      : 'recurring';
    if (!mode) throw new Error(where + ' · modo de cobro desconocido.');
    const effective =
      mode === 'once' || precision === 'pago unico' || precision === 'adelanto';
    const firstReceipt = get(
      'importe del primer cobro',
      'importe del primer pago'
    );
    const amountCents = cents(get(...incomeAmounts), where + ' · importe');
    const firstReceiptCents =
      !effective && firstReceipt != null
        ? cents(firstReceipt, where + ' · importe del primer cobro')
        : undefined;
    if (firstReceiptCents !== undefined && firstReceiptCents > amountCents)
      throw new Error(
        where + ' · el primer cobro supera el importe acumulado.'
      );
    return {
      collectionMode: mode,
      ...(firstReceiptCents !== undefined ? { firstReceiptCents } : {}),
      customerName: textCell(get('cliente'), where + ' · cliente'),
      firstPaidOn: iso(get(...paymentDates), where + ' · primer pago'),
      amountCents,
      description: textCell(get(...incomeDescriptions)),
      paymentMethod: textCell(get('medio de pago', 'tipo de pago')),
      category: textCell(get('categoria', 'categoria de ingreso')),
      datePrecision: effective ? 'effective' : 'accumulated',
      monthlyCents:
        mode === 'once' || monthly == null || monthly === ''
          ? 0
          : cents(monthly, where + ' · cuota mensual'),
      paidThrough:
        mode === 'once'
          ? ''
          : covered instanceof Date
            ? covered.toISOString().slice(0, 7)
            : textCell(covered),
      nextDueDate:
        mode === 'once' || next == null || next === ''
          ? ''
          : iso(next, where + ' · próximo cobro'),
    };
  });
  if (!expenses.length || !incomes.length)
    throw new Error(
      'El libro debe contener gastos e ingresos para conciliar la carga.'
    );
  return { expenses, incomes };
}
