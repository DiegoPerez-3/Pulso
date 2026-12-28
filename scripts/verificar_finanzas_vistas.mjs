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
const cents = (selector) =>
  main.locator(selector).evaluateAll((nodes) => nodes.map((n) => Number(n.dataset.cents)));
const activity = () => cents('.finance-activity dd');
const capture = async (name) => {
  if (process.env.PULSO_FINANCE_SCREENSHOTS) {
    await page.mouse.move(2, 2);
    await page.locator('.save-feedback').waitFor({ state: 'hidden' });
    await page.screenshot({ path: process.env.PULSO_FINANCE_SCREENSHOTS + '/' + name + '.png' });
  }
};
const space = (name) => select('Espacio financiero', name, main);
const tab = (name) => main.locator('.finance-scopes').getByRole('button', { name, exact: true });
const rows = main.locator('[data-row]');
const row = (name) => rows.filter({ hasText: name });
const money = async () => cents('.finance-amount');
const totals = async () => cents('.finance-selection b');
const resetScroll = () => main.evaluate((el) => (el.scrollTop = 0));
const noOverflow = async () =>
  assert.ok(await main.evaluate((root) => root.scrollWidth <= root.clientWidth + 1), 'El contenido desborda');
const open = async (kind) => {
  await click('Registrar');
  if (kind === 'income') await submit('Ingreso');
  if (kind === 'transfer') await submit('Transferencia');
};
const create = async (kind, name, amount, date, category) => {
  await open(kind);
  await field('Importe (ARS)', amount);
  await field(kind === 'income' ? 'Fecha efectiva de cobro' : 'Fecha de pago', date);
  await field('Descripción', name);
  if (category) await select('Categoría', category);
  if (name === 'Supermercado') {
    await dialog.locator('summary').click();
    await field('Proveedor', 'Mercado del Sur');
    await field('Medio de pago', 'Débito');
  }
  await submit(kind === 'income' ? 'Registrar ingreso' : 'Registrar gasto');
  await closed();
};
const opening = async (amount) => {
  await field('Fecha de cierre', '2026-04-10');
  await field('Saldo (ARS)', amount);
  await submit('Confirmar saldo');
  await closed();
};
try {
  await page.goto('/');
  await click('Finanzas', page.locator('.floating-nav-pill'));
  await space('Personal');
  await main.getByText('Saldo inicial pendiente').waitFor();
  await capture('etapa2-inicio');
  await click('Completar saldo');
  await opening('336020');
  let salaryWrites = 0;
  await page.route('**/__weekora/finance', async (route) => {
    if (route.request().postDataJSON().action?.description === 'Sueldo') {
      salaryWrites++;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    await route.continue();
  });
  await open('income');
  await field('Importe (ARS)', '850000');
  await field('Descripción', 'Sueldo');
  await field('Fecha efectiva de cobro', '2026-05-02');
  await select('Categoría', 'Trabajo');
  await submit('Registrar ingreso');
  const busy = dialog.getByRole('button', { name: 'Guardando…' });
  await busy.waitFor();
  assert.ok(await busy.isDisabled());
  await page.keyboard.press('Enter');
  await closed();
  assert.equal(salaryWrites, 1);
  await create('expense', 'Alquiler', '280000', '2026-05-05', 'Vivienda');
  await create('expense', 'Carga de SUBE', '18200', '2026-05-09', 'Transporte');
  await create('expense', 'Supermercado', '42500', today, 'Alimentación');
  assert.deepEqual(await activity(), [85000000, 34070000, 50930000]);
  assert.deepEqual(await money(), [84532000]);
  const chart = main.getByRole('slider');
  await chart.focus();
  await chart.press('Home');
  assert.match(await chart.getAttribute('aria-valuetext'), /336\.?020/);
  await chart.press('End');
  assert.match(await chart.getAttribute('aria-valuetext'), /845\.?320/);
  await chart.blur();
  await resetScroll();
  await capture('etapa2-personal');
  await click('Mes anterior');
  assert.deepEqual(await activity(), [0, 1250000, -1250000]);
  assert.deepEqual(await money(), [84532000]);
  await click('Mes siguiente');
  await click('Gastos');
  assert.deepEqual(await totals(), [0, 34070000, -34070000]);
  await click('Volver a Resumen');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Gastos');
  await click('Ver todos');
  assert.equal(await rows.count(), 4);
  const search = main.getByRole('searchbox');
  await search.fill('inexistente');
  await main.getByText('Sin coincidencias').waitFor();
  await search.fill('debito');
  assert.deepEqual(await totals(), [0, 4250000, -4250000]);
  await click('Filtros');
  await select('Filtrar por proveedor', 'Mercado del Sur', main);
  await select('Filtrar por categoría', 'Alimentación', main);
  await main.getByLabel('Importe mínimo').fill('42.500');
  await main.getByLabel('Importe máximo').fill('42.500,00');
  assert.equal(await rows.count(), 1);
  await select('Período de movimientos', 'Rango de fechas', main);
  await main.getByLabel('Desde', { exact: true }).fill('2026-05-01');
  await main.getByLabel('Hasta', { exact: true }).fill('2026-05-10');
  assert.equal(await rows.count(), 0);
  await main.getByLabel('Hasta', { exact: true }).fill(today);
  await row('Supermercado').click();
  assert.equal(await dialog.getByLabel('Proveedor').inputValue(), 'Mercado del Sur');
  await submit('Duplicar');
  assert.equal(await dialog.getByLabel('Fecha de pago').inputValue(), '');
  await submit('Registrar gasto');
  assert.ok(await dialog.isVisible());
  await field('Fecha de pago', '2026-05-10');
  await field('Descripción', 'Otra compra');
  await submit('Registrar gasto');
  await closed();
  assert.equal(await rows.count(), 2);
  await row('Otra compra').click();
  await submit('Anular gasto');
  await submit('Confirmar anulación');
  await closed();
  assert.equal(await rows.count(), 1);
  assert.ok(await row('Supermercado').evaluate((e) => e === document.activeElement));
  await space('Empresa');
  assert.deepEqual(await money(), [6000]);
  await select('Indicador principal', 'Resultado del mes', main);
  assert.deepEqual(await money(), [0]);
  await space('Personal');
  assert.equal(await search.inputValue(), 'debito');
  assert.deepEqual(await totals(), [0, 4250000, -4250000]);
  await click('Limpiar filtros');
  await resetScroll();
  await capture('etapa2-movimientos');
  await tab('Movimientos').press('ArrowRight');
  await click('Nueva cuenta');
  await field('Nombre', 'Banco');
  await submit('Guardar');
  await closed();
  await click('Definir saldo');
  await opening('0');
  await click('Transferir');
  await field('Importe (ARS)', '50000');
  await capture('etapa2-transferir');
  await submit('Transferir');
  await closed();
  assert.deepEqual(await cents('.finance-account .finance-money'), [79532000, 5000000]);
  await resetScroll();
  await capture('etapa2-cuentas');
  const bank = main.locator('.finance-account .finance-entry').filter({ hasText: 'Banco' });
  await bank.click();
  assert.deepEqual(await totals(), [0, 0, 0, 5000000]);
  assert.match(await rows.innerText(), /\+\s*\$\s*50\.?000/);
  await rows.click();
  await close();
  await page.keyboard.press('Control+k');
  await dialog.getByText('Registrar gasto rápido', { exact: true }).first().click();
  assert.match(await dialog.getByRole('combobox', { name: 'Cuenta del gasto' }).innerText(), /Banco/);
  await page.keyboard.press('Escape');
  if (await dialog.count()) await close();
  await click('Volver a Cuentas');
  assert.ok(await bank.evaluate((el) => document.activeElement === el));
  await click('Resumen');
  assert.deepEqual(await money(), [84532000]);
  assert.deepEqual(await activity(), [85000000, 34070000, 50930000]);
  await open('expense');
  await field('Descripción', 'Viaje');
  await field('Importe (ARS)', '15111,25');
  await select('Cuenta', 'Banco · ARS');
  await select('Categoría', 'Transporte');
  await capture('etapa2-registro');
  await select('Espacio', 'Empresa');
  assert.match(await dialog.getByRole('combobox', { name: 'Cuenta', exact: true }).innerText(), /General/);
  assert.match(await dialog.getByRole('combobox', { name: 'Categoría' }).innerText(), /Sin categoría/);
  await close();
  await space('Empresa');
  assert.equal(
    await main.getByRole('combobox', { name: 'Indicador principal' }).innerText(),
    'Resultado del mes'
  );
  await select('Indicador principal', 'Cobros pendientes', main);
  assert.deepEqual(await money(), [5020000]);
  await main.locator('.finance-amount').click();
  await dialog.getByText('Meridiano').first().waitFor();
  await close();
  await select('Indicador principal', 'Saldo por recuperar', main);
  await capture('etapa2-empresa');
  const original = await money();
  await space('Gestionar espacios');
  await dialog.getByLabel('Mostrar Gestión').uncheck();
  await submit('Editar Empresa');
  assert.equal(await dialog.getByLabel('Archivar y conservar el historial').count(), 0);
  await field('Nombre', 'Estudio Sur');
  await submit('Guardar');
  await closed();
  assert.equal(await tab('Gestión').count(), 0);
  assert.equal(await main.getByRole('combobox', { name: 'Espacio financiero' }).innerText(), 'Estudio Sur');
  assert.deepEqual(await money(), original);
  await space('Personal');
  assert.equal(await tab('Planificación').count(), 1);
  await space('Estudio Sur');
  assert.equal(await tab('Gestión').count(), 0);
  await space('Gestionar espacios');
  await dialog.getByLabel('Mostrar Gestión').check();
  await submit('Editar Estudio Sur');
  await field('Nombre', 'Empresa');
  await submit('Guardar');
  await closed();
  assert.equal(await tab('Gestión').count(), 1);
  // La ficha del proyecto devuelve la consulta y la fila que la abrió.
  await click('Registrar');
  await submit('Ingreso');
  await select('Cliente', 'Crear cliente nuevo');
  await field('Nombre del cliente', 'Cliente de diseño');
  await select('Proyecto', 'Estudio Atlas');
  await field('Descripción', 'Pago Atlas');
  await field('Importe (ARS)', '1500');
  await submit('Registrar ingreso');
  await closed();
  await click('Movimientos');
  await search.fill('atlas');
  const atlas = main.locator('[data-row]').filter({ hasText: 'Pago Atlas' });
  await atlas.click();
  await submit('Ver proyecto · Estudio Atlas');
  await click('Finanzas');
  await search.waitFor();
  assert.equal(await search.inputValue(), 'atlas');
  assert.ok(await atlas.evaluate((el) => el === document.activeElement));
  await tab('Resumen').click();
  await space('Personal');
  await click('Movimientos');
  await search.fill('Sueldo');
  await page.locator('.pf-device button').click();
  const panel = page.locator('.pf-panel');
  await page.getByRole('button', { name: 'Mostrar como barra lateral' }).click();
  await noOverflow();
  await resetScroll();
  await capture('etapa2-lateral');
  const input = panel.locator('textarea');
  await input.fill('¿Qué ingresos tuve en la selección?');
  await input.press('Enter');
  await panel.locator('.pa-stop').waitFor();
  await search.fill('Alquiler');
  await panel.locator('.pa-stop').waitFor({ state: 'hidden' });
  const reply = await panel.locator('.pa-rich-reply').last().innerText();
  assert.match(reply, /Ingresos · \$\s*850\.?000/);
  assert.match(reply, /Gastos · \$\s*0/);
  await page.reload();
  await click('Finanzas', page.locator('.floating-nav-pill'));
  await space('Personal');
  assert.deepEqual(await money(), [84532000]);
  for (const width of [900, 620, 430, 360]) {
    await page.setViewportSize({ width, height: 760 });
    await noOverflow();
    await resetScroll();
    if (width === 620) await capture('etapa2-estrecha');
    for (const name of ['Movimientos', 'Cuentas', 'Resumen']) {
      await tab(name).click();
      await noOverflow();
    }
  }
  await tab('Movimientos').click();
  await row('Transferencia').click();
  await submit('Anular transferencia');
  await submit('Confirmar anulación');
  await closed();
  await tab('Cuentas').click();
  assert.deepEqual(await cents('.finance-account .finance-money'), [84532000, 0]);
  await click('Cuentas y categorías');
  await submit('Editar Banco');
  await dialog.getByRole('checkbox').check();
  await submit('Guardar');
  await closed();
  assert.equal(await main.getByRole('button', { name: 'Transferir' }).count(), 0);
  await main.locator('.finance-accounts summary').click();
  await bank.click();
  assert.equal(await rows.count(), 0);
  await click('Volver a Cuentas');
  assert.ok(await bank.evaluate((el) => document.activeElement === el));
  await tab('Resumen').click();
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await tab('Resumen').press('ArrowRight');
  assert.equal(await tab('Movimientos').getAttribute('aria-pressed'), 'true');
  assert.equal(
    await main.locator('.finance-page').evaluate((el) => el.getAnimations({ subtree: true }).length),
    0
  );
  let fail = true;
  await page.route('**/__weekora/finance', (route) =>
    fail ? route.fulfill({ status: 503, json: { error: 'Sin conexión de prueba' } }) : route.continue()
  );
  await page.reload();
  await click('Finanzas', page.locator('.floating-nav-pill'));
  await main.getByText(/No se pudieron leer las cuentas/).waitFor();
  assert.deepEqual(await money(), []);
  fail = false;
  await click('Volver a intentar');
  await main.locator('.finance-page').waitFor();
  // Historial extenso de presentación. No se persiste la respuesta interceptada.
  const fixture = await (await page.request.post('/__weekora/finance', { data: { profile, today } })).json();
  const example = fixture.expenses.find((e) => e.description === 'Alquiler');
  fixture.expenses = Array.from({ length: 125 }, (_, i) => ({
    ...example,
    id: 'scroll-' + i,
    description: 'Fila de prueba ' + i,
    amountCents: 101,
  }));
  await page.route('**/__weekora/finance', (route) => route.fulfill({ json: fixture }));
  await page.reload();
  await click('Finanzas', page.locator('.floating-nav-pill'));
  await space('Personal');
  await tab('Movimientos').click();
  await search.fill('fila de prueba');
  assert.deepEqual(await totals(), [0, 12625, -12625]);
  const far = main.locator('[data-row="expense:scroll-40"]');
  await far.scrollIntoViewIfNeeded();
  const scroll = () => main.evaluate((el) => el.scrollTop);
  const top = await scroll();
  assert.ok(top > 500);
  await far.press('Enter');
  await dialog.waitFor();
  await close();
  assert.equal(await scroll(), top);
  assert.ok(await far.evaluate((el) => el === document.activeElement));
  await noOverflow();
  assert.deepEqual(errors, []);
  console.log(
    'OK · Resumen, evolución, filtros, duplicación, anulación, retorno, cuentas, transferencia, Pulso, cuatro anchos, contraste, movimiento reducido y error de lectura.'
  );
} catch (e) {
  console.error(errors, (await page.locator('body').innerText()).slice(-1100));
  throw e;
} finally {
  await browser.close();
}
