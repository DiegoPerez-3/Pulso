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

const nav = (s) => click(s, page.locator('.floating-nav-pill'));
const save = async (s) => {
  await submit(s);
  await closed();
};
const amount = (n) => field('Importe · ARS', String(n));
const row = (s, selector = '.finance-ledger .plan-line') =>
  main.locator(selector).filter({ hasText: s }).first();
const item = (s) => row(s, 'button.pro-balance').click();
const plan = async () => {
  await nav('Finanzas');
  await select('Espacio financiero', 'Personal', main);
  await click('Planificación');
};
const projection = async (n) => assert.deepEqual(await cents('.plan-top .finance-amount'), [n]);
const add = async (title, n, date, income = false) => {
  await click('Nueva previsión');
  await field('Nombre', title);
  if (income) await select('Tipo de operación', 'Ingreso previsto');
  else await select('Categoría', 'Vivienda');
  await field('Importe previsto · ARS', String(n));
  await field('Próxima fecha', date);
  await save('Guardar recurrencia');
};
try {
  await page.goto('/');
  await plan();
  await main.getByText('Variación prevista').waitFor();
  await click('Resumen');
  await click('Completar saldo');
  await field('Fecha de cierre', '2026-05-01');
  await field('Saldo (ARS)', '350000');
  await save('Confirmar saldo');
  await click('Planificación');
  await add('Sueldo', 700000, today, true);
  await add('Alquiler', 200000, '2026-05-10');
  await click('Nuevo objetivo');
  await field('Nombre', 'Fondo de emergencia');
  await field('Importe objetivo · ARS', '600000');
  await save('Guardar objetivo');
  await row('Fondo de emergencia', '.plan-meter button').click();
  await amount(150000);
  const retries = [];
  await page.route('**/__weekora/finance', async (route) => {
    const { action, requestId } = route.request().postDataJSON();
    if (action?.change?.op === 'reserve') {
      retries.push([action.id, requestId]);
      if (retries.length === 1) {
        assert.ok((await route.fetch()).ok());
        await new Promise((resolve) => setTimeout(resolve, 420));
        return route.fulfill({ status: 503, json: { error: 'Respuesta perdida' } });
      }
    }
    return route.continue();
  });
  await submit('Guardar aporte');
  await dialog.getByText('Guardando…').waitFor();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await dialog.getByRole('alert').evaluate((el) => document.activeElement === el), true);
  assert.equal(await dialog.getByLabel('Importe · ARS').inputValue(), '150000');
  await save('Guardar aporte');
  assert.equal(retries.length, 2);
  assert.deepEqual(retries[0], retries[1]);
  assert.equal((await read()).planEntries.filter((e) => e.op === 'reserve').length, 1);
  await click('Nuevo presupuesto');
  await select('Categoría', 'Vivienda');
  await field('Límite del mes · ARS', '240000');
  await save('Guardar presupuesto');
  await click('Nuevo presupuesto');
  await select('Categoría', 'Trabajo');
  await field('Límite del mes · ARS', '140000');
  await save('Guardar presupuesto');
  await click('Nueva tarjeta');
  await field('Nombre', 'Visa personal');
  await field('Límite de crédito · ARS', '500000');
  await field('Día de cierre', '20');
  await field('Día de vencimiento', '28');
  await save('Crear tarjeta');
  await item('Visa personal');
  await field('Nombre', 'Monitor');
  await select('Categoría', 'Trabajo');
  await amount(150000);
  await field('Cuotas mensuales', '3');
  await save('Registrar compra');
  await projection(78750000);
  await row('Alquiler').click();
  await save('Confirmar movimiento');
  await projection(78750000);
  await main.getByText(/Excedido en/).waitFor();
  await main.getByText(/Aviso del 80/).waitFor();
  await main.locator('.plan-meter').filter({ hasText: 'Trabajo' }).getByText('Ver gastos').click();
  assert.equal(await main.locator('[data-row]').count(), 1);
  await click('Volver a Planificación');
  await main.evaluate((el) => (el.scrollTop = 0));
  await capture('etapa4-planificacion');
  await main.locator('.plan-top .finance-amount').click();
  await main.locator('#plan-calculation[open]').waitFor();
  assert.equal(await main.locator('#plan-calculation .plan-line').count(), 3);
  await main.locator('.plan-top .finance-amount').click();
  await main.locator('#plan-calculation[open]').waitFor({ state: 'detached' });
  await row('Visa personal').click();
  await amount(20000);
  await capture('etapa4-tarjeta');
  await save('Registrar pago');
  await projection(78750000);
  await click('Mes siguiente');
  await projection(122500000);
  await capture('etapa4-junio');
  await click('Mes anterior');
  await nav('Agenda');
  await click('Lista');
  await row('Sueldo', '[data-event-id]').click();
  await save('Confirmar movimiento');
  assert.equal(await row('Sueldo', '[data-event-id]').count(), 0);
  await nav('Finanzas');
  await projection(78750000);
  await item('Alquiler');
  await select('Acción', 'Pausar');
  await save('Pausar');
  assert.equal(
    (await read()).forecasts.some((r) => r.name === 'Alquiler'),
    false
  );
  await item('Alquiler');
  await save('Reanudar');
  await row('Nube personal').click();
  await submit('Confirmar débito');
  await dialog.getByLabel('Importe final en pesos (ARS)').fill('10500');
  await submit('Registrar pago');
  await dialog.getByRole('status').filter({ hasText: 'Pago personal registrado' }).waitFor();
  await close();
  await projection(77700000);
  await click('Nuevo préstamo');
  await field('Nombre', 'Equipo');
  await field('Persona o entidad', 'Ana');
  await field('Capital · ARS', '30000');
  await field('Primera cuota', '2026-06-15');
  await field('Cuotas mensuales', '3');
  await save('Registrar préstamo');
  await item('Equipo');
  await field('Capital · ARS', '5000');
  await field('Intereses o cargos · ARS', '500');
  await save('Registrar cobro');
  await click('Compartir gasto');
  await field('Nombre', 'Cena');
  await field('Total del gasto · ARS', '8000');
  await field('Persona 2', 'Nico');
  await submit('Dividir por igual');
  await capture('etapa4-compartido');
  await save('Registrar gasto compartido');
  await item('Cena');
  await amount(1500);
  await save('Registrar compensación');
  await item('Visa personal');
  await select('Acción', 'Devolver compra');
  await amount(20000);
  await save('Registrar devolución');
  const state = await read();
  assert.equal(state.plans.find((p) => p.kind === 'card').remainingCents, 11000000);
  assert.equal(state.plans.find((p) => p.kind === 'shared').remainingCents, 250000);
  assert.equal(state.plans.find((p) => p.kind === 'loan').remainingCents, 2500000);
  const debit = state.personalPayments.find((r) => r.subscriptionId === 'sub-nube');
  assert.deepEqual([debit.priceCurrency, debit.priceCents, debit.amountCents], ['USD', 800, 1050000]);
  const totals = state.monthly.find((m) => m.spaceId === 'personal' && m.month === '2026-05');
  assert.deepEqual([totals.incomeCents, totals.expenseCents], [70050000, 34450000]);
  await projection(74850000);
  // El préstamo otorgado y el reintegro de la cena son créditos, solo debemos la tarjeta.
  await click('Resumen');
  await select('Indicador principal', 'Deuda pendiente', main);
  assert.deepEqual(await cents('.finance-amount'), [11000000]);
  await main.locator('.finance-amount').click();
  assert.equal(await dialog.locator('.finance-category').count(), 1);
  assert.match(await dialog.innerText(), /Visa personal/);
  await close();
  await select('Indicador principal', 'Dinero disponible', main);
  await click('Informes');
  await main.locator('.report-main').waitFor();
  assert.deepEqual(await cents('.report-main [data-cents]'), [35600000, 70050000, 34450000]);
  assert.match(await main.locator('.report-status').innerText(), /Fondo de emergencia/);
  await click('Recurrencias', main.locator('.report-tabs'));
  assert.match(await main.locator('.report-ranking').innerText(), /Alquiler/);
  await click('Movimientos');
  assert.deepEqual(await cents('.finance-selection b'), [70050000, 34450000, 35600000]);
  await row('Monitor', 'button[data-row]').click();
  assert.equal(await dialog.getByRole('combobox', { name: 'Acción' }).innerText(), 'Ver historial');
  assert.equal(await dialog.getByRole('button', { name: 'Confirmar anulación' }).count(), 0);
  await close();
  await click('Planificación');
  await main.evaluate((el) => (el.scrollTop = 0));
  await capture('etapa4-cierre');
  await page.reload();
  await plan();
  await projection(74850000);
  for (const width of [1024, 900, 820, 680]) {
    await page.setViewportSize({ width, height: width === 900 ? 650 : 800 });
    assert.ok(
      await main.locator('.finance-page').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Desborde ' + width
    );
  }
  assert.equal(
    await main.locator('.finance-page').evaluate((el) => el.getAnimations({ subtree: true }).length),
    0
  );
  await main.getByRole('button', { name: 'Planificación', exact: true }).focus();
  await page.keyboard.press('ArrowLeft');
  await main.getByText('Cuentas de Personal').waitFor();
  await page.keyboard.press('ArrowRight');
  await main.locator('.plan-top').waitFor();
  await page.emulateMedia({ forcedColors: 'active' });
  assert.ok(
    await main
      .getByText(/Aviso del 80/)
      .first()
      .isVisible()
  );
  await page.emulateMedia({ forcedColors: 'none' });
  await page.setViewportSize({ width: 1360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('.pf-device button').click();
  const panel = page.locator('.pf-panel');
  await page.getByRole('button', { name: 'Mostrar como barra lateral' }).click();
  const input = panel.locator('textarea');
  await input.fill('¿Cuánto me queda después de los pagos previstos?');
  await input.press('Enter');
  await panel.locator('.pa-stop').waitFor();
  await panel.locator('.pa-stop').waitFor({ state: 'hidden' });
  assert.match(await panel.locator('.pa-rich-reply').last().innerText(), /Saldo estimado · \$\s*748\.?500/);
  assert.ok(await main.locator('.finance-page').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.setViewportSize({ width: 900, height: 650 });
  await item('Visa personal');
  await dialog.locator('.dialog-actions').waitFor();
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await close();
  await page.clock.setFixedTime(new Date('2026-06-01T15:00:00Z'));
  await page.reload();
  await plan();
  await projection(119100000);
  await row('Sueldo').click();
  await save('Confirmar movimiento');
  await projection(119100000);
  assert.equal(await main.locator('.finance-ledger .plan-line').filter({ hasText: 'Sueldo' }).count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'Planificación personal verificada · ' +
      state.plans.length +
      ' registros, cobros, tarjeta, ahorro, préstamo, compensaciones, recarga y Pulso.'
  );
} catch (e) {
  console.error(errors, await dialog.allTextContents(), (await main.innerText()).slice(-850));
  await capture('error-plan');
  throw e;
} finally {
  await browser.close();
}
