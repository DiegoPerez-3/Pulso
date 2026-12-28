import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import readExcel from 'read-excel-file/node';
import { confirmedImport, parseWorkbookSheets } from '../src/initialWorkbook.ts';

function fictitiousLedger() {
  return [
    { sheet: 'Gastos', data: [
      ['Reintegro', 'Fecha', 'Descripción de elementos', 'Importe', 'Tipo de pago', 'Categoría de gastos de IA', 'Pagado Por'],
      ['Total', '01/02/2025', 'Prueba de voces', '1.245,50', 'Tarjeta', 'Audio', 'Persona ficticia'],
      ['', '', '', '', '', '', ''],
      ['Restante', '  ', '', '', '', '', ''],
      [999, '', '', '', '', '', ''],
      ['Total general', '', '', 1245.5],
    ] },
    { sheet: 'Ingresos', data: [
      ['Cliente', 'Descripción del Ingreso', 'Fecha del primer pago', 'Total acumulado', 'Categoría de Ingreso', 'Saldo por reintegrar'],
      ['Taller ficticio', 'Sitio de muestra', '2025-03-02', 1500, 'Desarrollo', 27],
      ['', '', '', '', '', 89],
      ['Totales', '', '', 1500],
    ] },
    { sheet: 'Resumen', data: [['Importe'], [99999]] },
  ];
}

test('lee encabezados descriptivos e ignora celdas auxiliares y totales', () => {
  const { expenses, incomes } = parseWorkbookSheets(fictitiousLedger());
  assert.deepEqual(expenses, [{
    description: 'Prueba de voces', paidOn: '2025-02-01', amountCents: 124550,
    provider: '', paymentMethod: 'Tarjeta', category: 'Audio', advancedBy: 'Persona ficticia',
  }]);
  assert.equal(incomes.length, 1);
  assert.equal(incomes[0].customerName, 'Taller ficticio');
  assert.equal(incomes[0].description, 'Sitio de muestra');
  assert.equal(incomes[0].category, 'Desarrollo');
  assert.equal(incomes[0].amountCents, 150000);
});

test('la revisión no completa nombres ni cuotas que faltan en el archivo', () => {
  const sheets = fictitiousLedger();
  sheets[0].data[1][6] = '';
  const draft = parseWorkbookSheets(sheets);
  assert.equal(draft.expenses[0].advancedBy, '');
  assert.equal(draft.incomes[0].monthlyCents, 0);
  draft.expenses[0].advancedBy = '  Alex  ';
  assert.equal(confirmedImport(draft).expenses[0].advancedBy, 'Alex');
});

test('una fila de datos sin descripción sigue requiriendo revisión', () => {
  const sheets = fictitiousLedger();
  sheets[0].data[1][2] = '';
  assert.throws(() => parseWorkbookSheets(sheets), /Gastos, fila 2 · descripción/);
});

test('la planilla ficticia descargable conserva sus doce movimientos', async () => {
  const file = fileURLToPath(new URL('../public/ejemplo-carga-inicial.xlsx', import.meta.url));
  const { expenses, incomes } = parseWorkbookSheets(await readExcel(file));
  assert.equal(expenses.length, 6);
  assert.deepEqual([...new Set(expenses.map((row) => row.advancedBy))], ['Vera', 'Alex']);
  assert.equal(incomes.length, 6);
});

test('el modo de cobro decide qué fechas y qué importe se confirman', () => {
  const sheets = fictitiousLedger();
  const [header, row] = sheets[1].data;
  header.push('Modo de cobro', 'Importe del primer cobro', 'Pagado hasta', 'Próximo cobro');
  row.push('En pausa', 200, '2025-06', '2025-07-10');
  const draft = parseWorkbookSheets(sheets);
  const income = draft.incomes[0];
  const [paused] = confirmedImport(draft).incomes;
  assert.equal(paused.collectionMode, 'paused');
  assert.equal(paused.nextDueDate, '2025-07-10');
  assert.equal(paused.firstReceiptCents, 20000);

  const [once] = confirmedImport({
    ...draft, incomes: [{ ...income, collectionMode: 'once' }],
  }).incomes;
  assert.equal(once.datePrecision, 'effective');
  assert.equal(once.monthlyCents, 0);
  assert.equal(once.nextDueDate, '');
  assert.equal(once.paidThrough, '');
  assert.equal(Object.hasOwn(once, 'firstReceiptCents'), false);
  assert.equal(once.amountCents, income.amountCents);

  const [effective] = confirmedImport({
    ...draft, incomes: [{ ...income, datePrecision: 'effective' }],
  }).incomes;
  assert.equal(Object.hasOwn(effective, 'firstReceiptCents'), false);
  assert.equal(effective.nextDueDate, income.nextDueDate);
});

test('el primer cobro conocido no puede superar el total del acumulado', () => {
  const sheets = fictitiousLedger();
  sheets[1].data[0].push('Importe del primer cobro');
  sheets[1].data[1].push(1501);
  assert.throws(() => parseWorkbookSheets(sheets), /supera el importe acumulado/);
});
