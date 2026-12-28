// npm.cmd run dev:pulso. El perfil y el documento del navegador son descartables.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const profile = randomUUID(),
  today = '2026-05-11';
const page = await browser.newPage({
  baseURL: 'http://127.0.0.1:5174/',
  timezoneId: 'America/Buenos_Aires',
  viewport: { width: 1360, height: 768 },
  reducedMotion: 'reduce',
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(8000);
await page.clock.setFixedTime(new Date(today + 'T15:00:00Z'));
await page.addInitScript((id) => localStorage.setItem('weekora.finance.demo-profile.v1', id), profile);
const dialog = page.getByRole('dialog');
const main = page.locator('#workspace');
const click = (name, root = main) => root.getByRole('button', { name, exact: true }).click();
const submit = (name) => click(name, dialog);
const field = (name, value) => dialog.getByLabel(name, { exact: true }).fill(value);
const closed = () => dialog.waitFor({ state: 'hidden' });
const close = async () => {
  await page.keyboard.press('Escape');
  await closed();
};
const select = async (name, option, root = dialog) => {
  await root.getByRole('combobox', { name, exact: true }).click();
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
};
const read = async () => {
  const response = await page.request.post('/__weekora/finance', { data: { profile, today } });
  assert.ok(response.ok());
  return response.json();
};
const cents = (selector) =>
  main.locator(selector).evaluateAll((nodes) => nodes.map((n) => Number(n.dataset.cents)));
const capture = async (name) => {
  if (process.env.PULSO_FINANCE_SCREENSHOTS) {
    await page.mouse.move(2, 2);
    await page.locator('.save-feedback').waitFor({ state: 'hidden' });
    await page.screenshot({ path: process.env.PULSO_FINANCE_SCREENSHOTS + '/' + name + '.png' });
  }
};
import { readFile } from 'node:fs/promises';
import readExcel from 'read-excel-file/node';
const post = async (body) => {
  const r = await page.request.post('/__weekora/finance', { data: { profile, today, ...body } });
  const value = await r.json();
  assert.ok(r.ok(), JSON.stringify(value.error));
  return value;
};
const action = (action) => post({ action, requestId: randomUUID() });
const nav = async () => {
  await page.goto('/');
  await click('Finanzas', page.locator('.floating-nav-pill'));
};
const sample = async () => {
  const spaceId = 'company',
    currency = 'ARS',
    accountId = 'company:general';
  const data = await read();
  const account = await action({
    type: 'createAccount',
    spaceId,
    currency: 'USD',
    name: 'Caja USD',
    kind: 'cash',
    id: 'dollars',
  });
  const rows = Array.from({ length: 16 }, (_, i) => ({
    line: i + 2,
    kind: i % 3 === 0 ? 'income' : 'expense',
    paidOn: '2026-05-' + String(1 + (i % 11)).padStart(2, '0'),
    description: ['Sitio web', 'Impresiones', 'Correo', 'Identidad visual', 'Diseño', 'Materiales'][i % 6],
    amountCents: (i % 3 === 0 ? 8500000 : 500000) + i * 123456,
    category: i % 3 === 0 ? 'Servicios' : i % 2 ? 'Oficina' : 'Herramientas',
    expectedIds: [],
    allowDuplicate: false,
  }));
  rows.push({ ...rows[0], line: 30, paidOn: '2026-04-22', amountCents: 47000000 });
  return action({ type: 'importMovements', id: 'example', spaceId, currency, accountId, rows });
};
const save = async (name) => {
  await submit(name);
  await closed();
};
const ready = () => main.locator('[aria-busy=false] .report-main').waitFor();
const download = async (name) => {
  const done = page.waitForEvent('download');
  await click(name);
  const file = await done;
  const buf = await readFile(await file.path());
  if (name === 'CSV') return post({ csv: [buf.toString('utf8'), ';'] });
  return (await readExcel(buf))[0].data;
};
function totals(records) {
  const [headers, ...rows] = records;
  const index = headers.indexOf('Resultado');
  assert.ok(index > 0);
  const n = (row) => Math.round(Number(String(row[index]).replace(',', '.')) * 100);
  return [rows.length, rows.reduce((sum, row) => sum + n(row), 0)];
}
const noOverflow = async () =>
  assert.ok(await main.locator('.finance-page').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
try {
  await sample();
  await nav();
  await click('Informes');
  await ready();
  assert.deepEqual(await cents('.report-main [data-cents]'), [42296320, 56555520, 14259200]);
  await capture('etapa5-informes');
  const graph = main.getByRole('slider');
  await graph.press('Home');
  await graph.press('ArrowRight');
  assert.equal(await graph.getAttribute('aria-valuenow'), '1');
  await graph.press('Enter');
  await ready();
  assert.match(await main.locator('.report-period').innerText(), /02\/05\/2026.*02\/05\/2026/);
  await click('Volver al desglose');
  await ready();
  await main.getByText('Tabla de evolución', { exact: true }).click();
  const series = await cents('.report-graph tbody tr td:nth-child(4)');
  assert.equal(series.length, 31);
  assert.equal(
    series.reduce((s, n) => s + n, 0),
    42296320
  );
  await main.getByText('Tabla de evolución', { exact: true }).click();
  await select('Período del informe', 'Trimestre', main);
  await ready();
  assert.match(await main.locator('.report-period').innerText(), /01\/04\/2026.*30\/06\/2026/);
  await click('Trimestre anterior');
  await ready();
  assert.match(await main.locator('.report-period').innerText(), /01\/01\/2026.*31\/03\/2026/);
  await click('Trimestre siguiente');
  await ready();
  await select('Período del informe', 'Año', main);
  await ready();
  assert.equal(await main.locator('.report-bars div').count(), 12);
  await select('Período del informe', 'Rango personalizado', main);
  await main.getByLabel('Desde', { exact: true }).fill('2026-05-10');
  await ready();
  assert.match(await main.locator('.report-period').innerText(), /08\/05\/2026.*09\/05\/2026/);
  await select('Período del informe', 'Mes', main);
  await ready();
  await click('Oficina', main.locator('.report-ranking'));
  await ready();
  const filtered = await cents('.report-details [data-cents]');
  assert.ok(filtered.length > 0 && filtered.length < 16);
  const expected = [filtered.length, filtered.reduce((s, n) => s + n, 0)];
  assert.deepEqual(await cents('.report-main .finance-amount'), expected.slice(1));
  const row = main.locator('.report-details [data-row]').first();
  await row.click();
  await dialog.waitFor();
  await close();
  assert.ok(await row.evaluate((el) => el === document.activeElement));
  assert.deepEqual(totals(await download('CSV')), expected);
  assert.deepEqual(totals(await download('Excel')), expected);
  await click('Volver al desglose');
  await ready();
  await click('Movimientos');
  const sheet =
    'Día;Descripción;Tipo;Importe;Cliente;Aportante;Categoría;Medio de pago;Proveedor;Moneda;Proyecto\n11/05/2026;Trabajo puntual;Ingreso;100,01;Estudio Sol;;Fotografía;Transferencia;;ARS;Estudio Atlas\n11/05/2026;Trabajo puntual;Ingreso;100,01;Estudio Sol;;Fotografía;Transferencia;;ARS;Estudio Atlas\n10/05/2026;Trabajo extra;Ingreso;90;Estudio Sol;;Fotografía;Transferencia;;ARS;Estudio Atlas\n11/05/2026;Luces;Gasto;10,50;;Ana;Fotografía;Efectivo;Tienda;ARS;Estudio Atlas\n11/05/2026;Viaje;Gasto;5;;;Fotografía;;;USD';
  async function upload() {
    await click('Importar movimientos');
    await dialog
      .locator('[type=file]')
      .setInputFiles({ name: 'ejemplo.csv', mimeType: 'text/csv', buffer: Buffer.from(sheet) });
    await select('Columna de Fecha', '1 · Día');
    await submit('Revisar filas');
    await dialog.locator('.load-item').first().waitFor();
  }
  await upload();
  assert.equal(await dialog.locator('.load-item input:checked').count(), 3);
  assert.match(await dialog.innerText(), /cliente repetido/);
  assert.match(await dialog.innerText(), /Posible duplicado/);
  await capture('etapa5-importacion');
  await save('Importar selección');
  const data = await read();
  assert.equal(data.customers.filter((c) => c.name === 'Estudio Sol').length, 1);
  assert.equal(data.expenses.find((e) => e.description === 'Luces').advancedBy, 'Ana');
  await upload();
  assert.equal(await dialog.locator('.load-item input:checked').count(), 0);
  await close();
  const search = main.getByLabel('Buscar movimientos');
  await search.fill('Trabajo puntual');
  assert.deepEqual(totals(await download('CSV')), [1, 10001]);
  assert.deepEqual(totals(await download('Excel')), [1, 10001]);
  const book = await post({
    export: {
      format: 'xlsx',
      headers: ['Fecha', 'Descripción', 'Importe', 'Moneda'],
      rows: [[today, 'Prueba Excel', -211, 'ARS']],
    },
  });
  await click('Importar movimientos');
  await dialog.locator('[type=file]').setInputFiles({
    name: 'movimientos.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(book.base64, 'base64'),
  });
  await submit('Revisar filas');
  await dialog.locator('.load-item').first().waitFor();
  assert.match(await dialog.innerText(), /Gasto · .*2,11/);
  await close();
  await search.fill('');
  await click('Cuentas');
  await click('Convertir');
  await field('Importe de origen · ARS', '1250,50');
  await field('ARS por 1 USD', '1250,50');
  await capture('etapa5-conversion');
  await save('Registrar conversión');
  const exchange = (await read()).exchanges[0];
  assert.equal(exchange.receivedCents, 100);
  await click('Movimientos');
  await select('Tipo de movimiento', 'Conversiones', main);
  await main.locator('[data-row^="exchange:"]').click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /1250,5/);
  await close();
  await action({
    type: 'createIncome',
    spaceId: 'company',
    currency: 'USD',
    amountCents: 4001,
    description: 'Honorarios USD',
    accountId: 'dollars',
    paidOn: today,
    id: 'extra',
  });
  await page.reload();
  if (!(await main.locator('.finance-scopes').count()))
    await click('Finanzas', page.locator('.floating-nav-pill'));
  await click('Informes');
  await ready();
  await main.getByLabel('Consolidar en ARS').check();
  await click('Cargar cotización');
  await field('ARS por 1 USD', '1250,50');
  await save('Guardar cotización');
  await ready();
  await main
    .locator('.report-main')
    .getByText(/Consolidado/)
    .waitFor();
  const net = 42296320 + 10001 + 9000 - 1050 + Math.round(4001 * 1250.5);
  assert.deepEqual(await cents('.report-main .finance-amount'), [net]);
  const csv = await download('CSV');
  const xlsx = await download('Excel');
  for (const records of [csv, xlsx]) {
    assert.deepEqual(totals(records), [20, net]);
    const foreign = records.find((r) => r[4] === 'Honorarios USD');
    assert.equal(foreign[12], 'USD');
    assert.equal(foreign[20], '1250,5');
    assert.equal(foreign[21], today);
  }
  await main.locator('[data-row="income:extra"]').click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /USD/);
  await close();
  await click('Filtros');
  await select('Todos los proyectos', 'Estudio Atlas', main);
  await ready();
  await select('Todas las categorías', 'Fotografía', main);
  await ready();
  assert.deepEqual(await cents('.report-main .finance-amount'), [17951]);
  for (const format of ['CSV', 'Excel']) assert.deepEqual(totals(await download(format)), [3, 17951]);
  assert.equal(
    (await cents('.report-graph tbody tr td:nth-child(4)')).reduce((s, n) => s + n, 0),
    17951
  );
  await click('Clientes', main.locator('.report-tabs'));
  await main.getByRole('table', { name: 'Clientes' }).getByText('Estudio Sol').waitFor();
  await click('Proyectos', main.locator('.report-tabs'));
  await main.getByRole('table', { name: 'Proyectos' }).getByText('Estudio Atlas').waitFor();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('.pf-device button').click();
  const panel = page.locator('.pf-panel');
  await page.getByRole('button', { name: 'Mostrar como barra lateral' }).click();
  const input = panel.locator('textarea');
  await input.fill('Compará esta selección con el período anterior');
  await input.press('Enter');
  await panel.locator('.pa-stop').waitFor();
  await panel.locator('.pa-stop').waitFor({ state: 'hidden' });
  const response = await panel.locator('.pa-rich-reply').last().innerText();
  assert.match(response, /179,51/);
  assert.match(response, /3 movimientos/);
  await noOverflow();
  await click('Filtros');
  await main.evaluate((el) => (el.scrollTop = 0));
  await panel.evaluate((el) =>
    Promise.all(
      el
        .getAnimations({ subtree: true })
        .filter((a) => Number.isFinite(a.effect?.getTiming().iterations))
        .map((a) => a.finished.catch(() => {}))
    )
  );
  await capture('etapa5-pulso');
  for (const width of [1024, 900, 680]) {
    await page.setViewportSize({ width, height: 650 });
    await noOverflow();
    await main
      .locator('.finance-scopes')
      .evaluate((el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})))
      );
    await noOverflow();
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await select('Período del informe', 'Año', main);
  await ready();
  assert.equal(
    await main.locator('.report-bars').evaluate((el) => el.getAnimations({ subtree: true }).length),
    0
  );
  assert.deepEqual(errors, []);
  console.log(
    'OK · meses, trimestre, año, rango, tabla, detalle, retorno, archivos, revisión, duplicados, adelanto, cambio, cotización, consolidación, Pulso, 1360/1024/900/680 y movimiento reducido.',
    { expected, net }
  );
} catch (err) {
  console.error(
    'Demo',
    errors,
    ((await dialog.count()) ? await dialog.innerText() : await main.innerText()).slice(0, 850)
  );
  await capture('fallo');
  throw err;
} finally {
  await browser.close();
}
