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
const activity = () => cents('.finance-activity dd');
const space = (name) => select('Espacio financiero', name, main);
const manage = () => space('Gestionar espacios');
const start = async (kind) => {
  await click('Registrar');
  if (kind === 'ingreso') await submit('Ingreso');
};
const balance = (data, id) => data.accounts.find((a) => a.id === id).balanceCents;
const capture = async (name) => {
  if (process.env.PULSO_FINANCE_SCREENSHOTS) {
    await page.mouse.move(2, 2);
    await page.locator('.save-feedback').waitFor({ state: 'hidden' });
    await page.screenshot({ path: process.env.PULSO_FINANCE_SCREENSHOTS + '/' + name + '.png' });
  }
};
const movement = async (kind, name, amount) => {
  await start(kind);
  await field('Descripción', name);
  await field('Importe (ARS)', amount);
  await submit('Registrar ' + kind);
  await closed();
};
try {
  await page.goto('/');
  await click('Finanzas', page.locator('.floating-nav-pill'));
  await space('Personal');
  assert.equal(balance(await read(), 'personal:general'), null);
  await manage();
  await submit('Definir saldo');
  await field('Fecha de cierre', '2026-04-30');
  await field('Saldo (ARS)', '336020');
  await submit('Confirmar saldo');
  await closed();
  await movement('ingreso', 'Sueldo', '850000');
  const quick = [];
  await page.route('**/__weekora/finance', async (route) => {
    const { action, requestId } = route.request().postDataJSON();
    if (action?.description === 'Compra del mes') {
      quick.push([action.id, requestId]);
      if (quick.length === 1) {
        assert.ok((await route.fetch()).ok());
        return route.fulfill({ status: 503, json: { error: 'Respuesta perdida' } });
      }
    }
    return route.continue();
  });
  await page.keyboard.press('Control+k');
  await dialog.getByText('Registrar gasto rápido', { exact: true }).first().click();
  await field('Descripción del gasto', 'Compra del mes');
  await field('Monto (ARS)', '340700');
  await select('Categoría del gasto', 'Alimentación');
  await submit('Guardar');
  await dialog.getByText('Respuesta perdida').waitFor();
  await submit('Guardar');
  await closed();
  assert.equal(quick.length, 2);
  assert.deepEqual(quick[0], quick[1]);
  assert.equal(balance(await read(), 'personal:general'), 84532000);
  assert.deepEqual(await activity(), [85000000, 34070000, 50930000]);
  assert.deepEqual(await cents('.finance-amount'), [84532000]);
  const salary = (await read()).incomes.find((i) => i.description === 'Sueldo');
  assert.equal(salary.customerId, null);
  assert.equal(salary.serviceId, null);
  await capture('personal-apertura');
  await manage();
  await submit('Nueva cuenta');
  await field('Nombre', 'Banco');
  await submit('Guardar');
  await closed();
  await click('Cuentas');
  await click('Definir saldo');
  await field('Fecha de cierre', '2026-04-30');
  await field('Saldo (ARS)', '0');
  await submit('Confirmar saldo');
  await closed();
  await click('Transferir');
  await field('Importe (ARS)', '50000');
  await capture('transferencia');
  await submit('Transferir');
  await closed();
  await click('Resumen');
  const moved = await read();
  assert.equal(moved.transfers.length, 1);
  assert.equal(balance(moved, 'personal:general'), 79532000);
  assert.equal(balance(moved, moved.transfers[0].destinationAccountId), 5000000);
  assert.deepEqual(await activity(), [85000000, 34070000, 50930000]);
  await space('Empresa');
  assert.deepEqual(await cents('.finance-amount'), [6000]);
  await movement('gasto', 'Licencia de software', '55');
  assert.deepEqual(await cents('.finance-amount'), [6000]);
  await start('ingreso');
  await select('Cliente', 'Meridiano');
  await dialog.getByText(/Registrar un ingreso independiente/).click();
  await field('Descripción', 'Pago por transferencia');
  await field('Fecha efectiva de cobro', '2026-05-03');
  await field('Importe (ARS)', '100');
  await submit('Registrar ingreso');
  await closed();
  const before = await read();
  await start('ingreso');
  await select('Cliente', 'Meridiano');
  await dialog.getByRole('button', { name: /2026-04/ }).click();
  await page.keyboard.press('Escape');
  assert.equal(await dialog.getByRole('combobox', { name: 'Cliente', exact: true }).innerText(), 'Meridiano');
  await field('Descripción', 'Borrador que se conserva');
  await field('Fecha efectiva de cobro', '2026-05-03');
  await dialog.getByRole('button', { name: /2026-04/ }).click();
  await page.keyboard.press('Escape');
  assert.equal(
    await dialog.getByLabel('Descripción', { exact: true }).inputValue(),
    'Borrador que se conserva'
  );
  await dialog.getByRole('button', { name: /2026-04/ }).click();
  await select('Aplicar cobro', /Pago por transferencia/);
  await capture('vinculo');
  await submit('Vincular ingreso');
  await dialog.getByText(/Ingreso vinculado el/).waitFor();
  await close();
  const after = await read();
  assert.equal(after.incomes.length, before.incomes.length);
  assert.deepEqual(after.monthly, before.monthly);
  assert.equal(
    after.installments.find((i) => i.id === 'meridiano:2026-04').incomeId,
    before.incomes.find((i) => i.description === 'Pago por transferencia').id
  );
  assert.equal(after.installments.find((i) => i.id === 'meridiano:2026-05').incomeId, null);
  assert.deepEqual(await cents('.finance-amount'), [0]);
  assert.deepEqual(await cents('.finance-share dd'), [2000, 2000]);
  assert.deepEqual(await activity(), [10000, 5500, 4500]);
  await capture('empresa-cobro');
  await click('Movimientos');
  await select('Período de movimientos', 'Todo el historial', main);
  await main.locator('.finance-entry').filter({ hasText: 'Adelanto · febrero' }).click();
  assert.ok(await dialog.getByLabel('Importe (ARS)').isDisabled());
  await close();
  await main.locator('.finance-entry').filter({ hasText: 'Pago por transferencia' }).click();
  await submit('Desvincular cuotas');
  await submit('Confirmar desvinculación');
  await closed();
  assert.deepEqual((await read()).incomes, before.incomes);
  await main.locator('.finance-entry').filter({ hasText: 'Pago por transferencia' }).click();
  await dialog.getByRole('button', { name: /2026-04/ }).click();
  await submit('Vincular ingreso');
  await closed();
  assert.deepEqual((await read()).monthly, before.monthly);
  assert.deepEqual((await read()).incomes, after.incomes);
  await main.locator('.finance-entry').filter({ hasText: 'Pago por transferencia' }).click();
  await submit('Duplicar');
  assert.equal(
    await dialog.getByRole('combobox', { name: 'Cliente', exact: true }).innerText(),
    'Sin cliente'
  );
  assert.equal(await dialog.getByLabel('Fecha efectiva de cobro').inputValue(), '');
  await close();
  await manage();
  await submit('Nuevo espacio');
  await field('Nombre', 'Estudio');
  await select('Moneda', 'Dólares (USD)');
  await submit('Guardar');
  await closed();
  await manage();
  await submit('Nueva categoría');
  await field('Nombre', 'Consultoría');
  await submit('Guardar');
  await closed();
  await start('ingreso');
  await select('Categoría', 'Consultoría');
  await field('Descripción', 'Diseño');
  await field('Importe (USD)', '32,75');
  await submit('Registrar ingreso');
  await closed();
  assert.deepEqual(await activity(), [3275, 0, 3275]);
  for (const width of [900, 620]) {
    await page.setViewportSize({ width, height: 650 });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.ok(await main.locator('.finance-page').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await capture('estudio-' + width);
  }
  await page.reload();
  await click('Finanzas', page.locator('.floating-nav-pill'));
  await space('Estudio');
  assert.deepEqual(await activity(), [3275, 0, 3275]);
  await page.setViewportSize({ width: 1360, height: 768 });
  await page.locator('.pf-device button').click();
  const panel = page.locator('.pf-panel');
  await panel.locator('.pf-context').filter({ hasText: 'Estudio' }).waitFor();
  const input = panel.locator('textarea');
  await input.fill('¿Qué ingresos tuve este mes?');
  await input.press('Enter');
  await panel.locator('.pa-stop').waitFor();
  await space('Personal');
  await panel.locator('.pa-stop').waitFor({ state: 'hidden' });
  const reply = await panel.locator('.pa-rich-reply').last().innerText();
  assert.match(reply, /Ingresos · US\$\s*32,75/);
  assert.doesNotMatch(reply, /850\.?000/);
  assert.deepEqual(errors, []);
  console.log(
    'OK · Apertura, sueldo, Ctrl + K con respuesta perdida, transferencia, Empresa, vincular y desvincular, categoría en USD, recarga, tres anchos y consulta de Pulso al cambiar de espacio.'
  );
} catch (e) {
  console.error(errors, await dialog.allInnerTexts());
  throw e;
} finally {
  await browser.close();
}
