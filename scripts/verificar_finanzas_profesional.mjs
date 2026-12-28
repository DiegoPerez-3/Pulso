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
try {
  await page.goto('/');
  await click('Finanzas', page.locator('.floating-nav-pill'));
  await main.locator('.finance-page').waitFor();
  const space = async (name) => select('Espacio financiero', name, main);

  const row = (text) => main.locator('button.finance-entry').filter({ hasText: text }).first();
  const save = async () => {
    await submit('Guardar');
    await closed();
  };
  const project = async (name) => select('Proyecto de gestión', name, main);
  const amount = async (value) => field('Importe (ARS)', value);
  const nav = async (name) => click(name, page.locator('.floating-nav-pill'));
  const filterPosition = () =>
    main.locator('.finance-nav .select-trigger').evaluate((button) => {
      const box = button.getBoundingClientRect();
      const bar = button.closest('.finance-nav');
      const bottom = bar.getBoundingClientRect().bottom - parseFloat(getComputedStyle(bar).borderBottomWidth);
      return [box.height, Math.round(bottom - box.bottom)];
    });
  const checkRow = async (selector) => {
    const row = main.locator(selector).first();
    await page.mouse.move(2, 2);
    const measure = () =>
      row.evaluate((el) => {
        const style = getComputedStyle(el);
        const inset = style.getPropertyValue('--list-row-inset').trim();
        return {
          inset,
          padding: [style.paddingLeft, style.paddingRight],
          radius: style.borderRadius,
          background: style.backgroundColor,
          positions: Array.from(el.children, (child) => child.getBoundingClientRect().left),
        };
      });
    const before = await measure();
    assert.deepEqual(before.padding, [before.inset, before.inset]);
    await row.hover();
    const after = await measure();
    assert.equal(after.radius, '0px', 'La fila debe tener esquinas rectas');
    assert.notEqual(after.background, before.background, 'El puntero debe iluminar la fila');
    assert.deepEqual(after.padding, before.padding);
    assert.deepEqual(after.positions, before.positions);
  };
  const period = await filterPosition();
  assert.ok(period[1] > 0);
  await checkRow('.finance-activity .finance-totals > div');
  await click('Gestión');
  assert.deepEqual(await filterPosition(), period);
  await checkRow('.pro-layout button.pro-balance');
  assert.deepEqual(await cents('.pro-sums dd'), [5020000, 0]);
  await row('Meridiano').click();
  await submit('Abono parcial o varias cuotas');
  const split = page.getByRole('dialog', { name: 'Aplicar cobro' });
  await split.getByLabel('Importe a cobrar').fill('40');
  await split.locator('summary').click();
  await split.getByRole('checkbox', { name: /2026-05/ }).check();
  await split.getByLabel('Abono de 2026-05').fill('20');
  await capture('etapa3-abono');
  await click('Confirmar cobro', split);
  await split.waitFor({ state: 'hidden' });
  await close();
  assert.deepEqual(await cents('.pro-sums dd'), [5014000, 0]);
  const data = await read();
  assert.equal(data.incomes.filter((i) => i.amountCents === 6000).length, 1);
  assert.deepEqual(
    data.installments.filter((i) => i.applications.length).map((i) => i.remainingCents),
    [6000, 8000]
  );
  await project('Estudio Atlas');
  await click('Definir presupuesto');
  await amount('850000');
  await save();
  await click('Por cobrar');
  await field('Cliente', 'Estudio Atlas');
  await field('Concepto', 'Sitio web');
  await field('Vencimiento', '2026-05-08');
  await amount('850000');
  await save();
  await row('Sitio web').click();
  await field('Importe a cobrar', '600000');
  await submit('Confirmar cobro');
  await closed();
  await click('Por pagar');
  await field('Proveedor', 'Imprenta');
  await field('Concepto', 'Identidad visual');
  await amount('120000');
  await save();
  await select('Cliente o proveedor', 'Imprenta', main);
  assert.deepEqual(await cents('.pro-sums dd'), [0, 12000000]);
  await row('Imprenta').click();
  await submit('Registrar pago');
  await closed();
  await click('Ver gastos de Imprenta');
  assert.equal(await main.locator('[data-row]').count(), 1);
  await click('Volver a Gestión');
  await select('Cliente o proveedor', 'Clientes y proveedores', main);
  assert.deepEqual(await cents('.pro-sums dd'), [25000000, 0]);
  const check = async () => {
    await main.locator('.project-economy').waitFor();
    assert.deepEqual(
      await cents('.project-economy dd'),
      [85000000, 60000000, 25000000, 12000000, 48000000, 25000000, 25000000, 0]
    );
  };
  await check();
  await capture('etapa3-gestion');
  await click('Abrir proyecto');
  await main.locator('.project-overview').waitFor();
  await main.locator('.overview-figures').waitFor();
  await main.locator('.overview-breakdown summary').click();
  await check();
  await page.setViewportSize({ width: 1360, height: 1000 });
  await main.evaluate((el) => (el.scrollTop = 0));
  await capture('etapa3-proyecto');
  await page.setViewportSize({ width: 1360, height: 768 });
  await main.locator('.project-economy button').filter({ hasText: 'Sitio web' }).click();
  assert.equal(await dialog.getByLabel('Importe a cobrar').inputValue(), '250000');
  await close();
  await click('Ver en Finanzas');
  await check();
  await click('Ver movimientos del proyecto');
  assert.equal(await main.locator('[data-row]').count(), 2);
  await click('Volver a Gestión');
  await check();
  await project('Todos los proyectos');
  await click('Nueva regla');
  await field('Vigente desde', '2026-05-12');
  await field('Participante 2', 'Ana');
  await field('Porcentaje 1', '60');
  await field('Porcentaje 2', '40');
  await capture('etapa3-regla');
  await save();
  await main.locator('.pro-allocation summary').filter({ hasText: 'Participante A' }).click();
  await click('Registrar entrega');
  await amount('20');
  await submit('Confirmar entrega');
  await closed();
  assert.equal((await read()).payouts[0].amountCents, 2000);
  await capture('etapa3-reparto');
  await nav('Inicio');
  await page.getByRole('button', { name: 'Ver todos los pendientes' }).click();
  const atlas = dialog.getByRole('button', { name: /Ver detalle de Estudio Atlas · Sitio web/ });
  await atlas.click();
  await dialog.getByLabel('Importe a cobrar').waitFor();
  assert.equal(await dialog.getByLabel('Importe a cobrar').inputValue(), '250000');
  await close();
  await nav('Agenda');
  await click('Lista');
  const bill = (await read()).obligations.find((o) => o.description === 'Sitio web');
  await main
    .locator('[data-event-id="obligation:' + bill.id + '"]')
    .first()
    .click();
  assert.equal(await dialog.getByLabel('Importe a cobrar').inputValue(), '250000');
  await close();
  await nav('Finanzas');
  await project('Estudio Atlas');
  await page.locator('.pf-device button').click();
  const panel = page.locator('.pf-panel');
  await page.getByRole('button', { name: 'Mostrar como barra lateral' }).click();
  const input = panel.locator('textarea');
  await input.fill('¿Cuál es el resultado de este proyecto?');
  await input.press('Enter');
  await panel.locator('.pa-stop').waitFor();
  await panel.locator('.pa-stop').waitFor({ state: 'hidden' });
  const reply = await panel.locator('.pa-rich-reply').last().innerText();
  assert.match(reply, /Resultado de caja · \$\s*480\.?000/);
  assert.match(reply, /Por cobrar · \$\s*250\.?000/);
  await page.reload();
  await nav('Finanzas');
  await click('Gestión');
  await project('Estudio Atlas');
  await check();
  for (const width of [1024, 820, 680]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(
      await main.locator('.finance-page').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Desborde en ' + width
    );
  }
  assert.equal(
    await main.locator('.finance-page').evaluate((el) => el.getAnimations({ subtree: true }).length),
    0
  );
  await page.setViewportSize({ width: 1360, height: 768 });
  await project('Todos los proyectos');
  await click('Movimientos');
  await select('Período de movimientos', 'Todo el historial', main);
  await row('Adelanto · febrero').click();
  await submit('Corregir importe aplicado');
  await amount('100');
  assert.match(await dialog.innerText(), /24\.900/);
  await submit('Confirmar corrección');
  await closed();
  const corrected = await read();
  assert.deepEqual(
    corrected.installments
      .filter((b) => b.serviceId === 'norte' && ['2026-02', '2026-03'].includes(b.period))
      .map((b) => b.remainingCents),
    [2490000, 2500000]
  );
  await space('Nuevo espacio');
  await field('Nombre', 'Estudio independiente');
  await select('Moneda', 'Dólares (USD)');
  await save();
  await click('Gestión');
  await project('Archivo Forma');
  await click('Registrar');
  await submit('Ingreso');
  await field('Descripción', 'Primera entrega');
  await field('Importe (USD)', '100,03');
  await submit('Registrar ingreso');
  await closed();
  await click('Registrar');
  await select('Tipo de gasto', 'Reintegro a cargo del cliente');
  await field('Cliente que reintegra', 'Forma');
  await field('Descripción', 'Traslado');
  await field('Importe (USD)', '20');
  await submit('Registrar gasto');
  await closed();
  const solo = await read(),
    sale = solo.incomes.find((i) => i.description === 'Primera entrega');
  assert.deepEqual(sale.allocations, []);
  assert.equal(sale.projectId, solo.obligations.find((o) => o.party === 'Forma').projectId);
  assert.equal(await main.locator('.project-economy dd[data-cents="8003"]').count(), 1);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await project('Todos los proyectos');
  await click('Nueva regla');
  await submit('Agregar participante');
  await field('Participante 1', 'Ana');
  await field('Porcentaje 1', '100');
  await close();
  await click('Resumen');
  await main.locator('.finance-scopes button[aria-pressed=true]').press('ArrowLeft');
  await main.locator('.report-controls').waitFor();
  await main.locator('.finance-scopes button[aria-pressed=true]').press('ArrowLeft');
  await main.locator('.plan-top').waitFor();
  assert.deepEqual(await cents('.plan-top .finance-amount'), [2000]);
  assert.match(await main.locator('.plan-top').innerText(), /Variación prevista[\s\S]*USD/);
  await main.locator('.finance-scopes button[aria-pressed=true]').press('ArrowLeft');
  await main.locator('.pro-layout').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'OK · Abonos, corrección de Casa Norte, Inicio, Vencimientos, proyecto, entrega, vigencias, Pulso lateral, USD sin socios, reintegro, teclado y movimiento reducido.'
  );
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-1200));
  throw e;
} finally {
  await browser.close();
}
