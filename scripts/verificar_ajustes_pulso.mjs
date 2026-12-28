// Ejecutar con npm.cmd run dev:pulso. Perfil efímero y conexiones simuladas.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 768 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' });
  const settings = page.getByRole('dialog', { name: 'Ajustes de Pulso' });
  const click = (name) => button(name, settings).click();
  const escape = () => page.keyboard.press('Escape');
  const focused = (locator) => locator.evaluate((el) => el === document.activeElement);
  const combo = (name) => settings.getByRole('combobox', { name });
  async function choose(name, label) {
    await combo(name).click();
    await settings.getByRole('option', { name: label, exact: true }).click();
  }
  async function fits() {
    const layout = await settings.evaluate((dialog) => {
      const regions = [dialog, ...dialog.querySelectorAll('.ps-nav, .ps-content')];
      return {
        width: Math.max(...regions.map((box) => box.scrollWidth - box.clientWidth)),
        height: dialog.scrollHeight - dialog.clientHeight,
      };
    });
    assert.deepEqual(layout, { width: 0, height: 0 });
  }
  await button('Ajustes', page.locator('.pa-home')).click();
  await settings.getByText('Cuenta de ejemplo').waitFor();
  const size = await settings.boundingBox();
  assert.deepEqual([size.width, size.height], [780, 646]);
  assert.equal(await settings.locator('.ps-links button').count(), 7);
  assert.equal(await settings.evaluate((el) => getComputedStyle(el).animationName), 'none');
  await choose('Modelo de conversación', 'Rápido');
  await click(/^Actividad en Pulso/);
  await settings.getByText('Tokens de entrada', { exact: false }).waitFor();
  await escape();
  assert.ok(await focused(button(/^Actividad en Pulso/, settings)));
  await combo('Modelo de conversación').getByText('Rápido').waitFor();
  await click('Integraciones');
  await click(/^Servicios de Google/);
  await settings.getByText('Google Calendar', { exact: true }).waitFor();
  const icons = settings.locator('svg.ps-service-icon[aria-hidden="true"]');
  assert.equal(await icons.count(), 3);
  for (const icon of await icons.all()) {
    const box = await icon.boundingBox();
    assert.equal(box?.width, 23);
    assert.equal(box?.height, 23);
  }
  assert.equal((await settings.innerText()).match(/demo@example\.test/g)?.length, 1);
  await click(/^Google Calendar/);
  await click('Elegir calendarios');
  await settings.getByRole('checkbox', { name: 'Cumpleaños' }).check();
  await click('Guardar selección (3)');
  await settings.getByText('Selección guardada.').waitFor();
  await escape();
  assert.ok(await focused(button(/^Google Calendar.*3 calendarios/, settings)));
  await click(/^Google Drive/);
  await click('Reanudar acceso');
  await click('Elegir carpetas');
  await settings.getByRole('searchbox').fill('fact');
  await settings.getByRole('checkbox', { name: 'Facturas' }).check();
  await click('Guardar selección (2)');
  await settings.getByText('Selección guardada.').waitFor();
  await click('Volver a Servicios de Google');
  await click(/^Gmail/);
  await click('Habilitar borradores y envíos');
  await click('Continuar con Google');
  await click('Volver a solo lectura');
  await click('Desconectar');
  await click('Confirmar desconexión');
  await click('Conectar Gmail');
  await click('Continuar con Google');
  await click('Pausar acceso');
  await click('Reanudar acceso');
  await click('Carpetas');
  await click('Agregar carpeta');
  const add = button('Conectar ejemplos ficticios', settings);
  assert.ok(await add.isDisabled());
  await settings.getByRole('checkbox').check();
  await add.click();
  const folder = settings.locator('.ps-row').filter({ hasText: 'Ejemplo' });
  await button('Revocar', folder).click();
  await click('Confirmar revocación');
  await folder.waitFor({ state: 'detached' });
  await click('Memoria');
  const memory = settings.locator('.ps-memory').filter({ hasText: 'Preferencia de prueba' });
  await settings.getByRole('textbox').fill('Preferencia de prueba');
  await click('Guardar preferencia');
  await button('Editar', memory).click();
  await settings.getByRole('textbox').fill('Preferencia de prueba editada');
  await click('Guardar preferencia');
  await memory.getByText('Preferencia de prueba editada').waitFor();
  await button('Olvidar', memory).click();
  await memory.waitFor({ state: 'detached' });
  await click('Escritorio');
  const dot = settings.getByRole('switch');
  const before = await dot.isChecked();
  await dot.click();
  assert.notEqual(await dot.isChecked(), before);
  assert.deepEqual(await settings.boundingBox(), size);
  await click('Cuenta');
  await click('Administrar cuenta');
  await click('Desconectar');
  await click('Confirmar desconexión');
  await click('Iniciar sesión con ChatGPT');
  await combo('Modelo de conversación').waitFor();
  await escape();
  await settings.waitFor({ state: 'hidden' });
  await button('Detalle').click();
  await button('Ajustes', page.getByRole('dialog')).click();
  await settings.waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 1);
  await escape();
  await button('Ajustes', page.getByRole('dialog')).waitFor();
  await escape();

  for (const [width, height] of [
    [1360, 768],
    [780, 480],
    [360, 460],
  ]) {
    await page.setViewportSize({ width, height });
    await button('Mi perfil').click();
    await button('Sonidos').click();
    await settings.locator('.pa-sound-field .select-trigger:focus').waitFor();
    await fits();
    const samples = settings.locator('.ps-samples');
    assert.ok(
      await samples.evaluate(
        (el) => el.getBoundingClientRect().bottom <= el.closest('dialog').getBoundingClientRect().bottom
      )
    );
    if (width === 1360) {
      for (const [name, wav] of [
        ['Envío', 'send'],
        ['Respuesta', 'reply'],
        ['Aviso', 'pending'],
      ]) {
        const response = page.waitForResponse((r) => r.url().endsWith('/sounds/' + wav + '.wav') && r.ok());
        await click('Escuchar ' + name);
        await response;
      }
      await choose('Modo de sonido', 'Solo avisos');
    }
    await combo('Modo de sonido').getByText('Solo avisos').waitFor();
    if (width < 660) {
      for (const label of ['Cuenta', 'Carpetas', 'Memoria', 'Escritorio', 'Integraciones']) {
        await choose('Sección de ajustes', label);
        await settings.getByRole('heading', { name: label, exact: true }).waitFor();
        await fits();
      }
      await click(/^Servicios de Google/);
      await click(/^Google Calendar/);
      await click('Elegir calendarios');
      await settings.getByRole('checkbox', { name: 'Cumpleaños' }).waitFor();
      await fits();
      await escape();
      await settings.locator('[data-subpage="calendar"]:focus').waitFor();
      await escape();
      await settings.locator('[data-subpage="google"]:focus').waitFor();
    }
    await escape();
    await settings.waitFor({state:'hidden'});
    await button('Mi perfil').click();
    await button('Dictado por voz').click();
    await settings.locator('.voice-power-card [role=switch]:focus').waitFor();
    await fits();
    await click('Listo');
  }

  await page.setViewportSize({ width: 780, height: 480 });
  const cents = (text) => Math.round(Number(text.replace(/[^0-9,]/g, '').replace(',', '.')) * 100);
  await button('Ver todos los pendientes').click();
  const groups = page.locator('.ph-customer');
  await groups.first().waitFor();
  const checks = [];
  for (const group of await groups.all()) {
    const customer = await group.locator('summary strong').innerText();
    const total = cents(await group.locator('summary .ph-charge-value').innerText());
    await group.locator('summary').click();
    const rows = await group.locator('li button').evaluateAll((items) =>
      items.map((item) => ({
        period: item.querySelector('strong').innerText,
        amount: item.querySelector('.ph-charge-value').innerText,
      }))
    );
    assert.equal(
      total,
      rows.reduce((sum, row) => sum + cents(row.amount), 0)
    );
    rows.forEach((row) => checks.push({ customer, ...row }));
    await group.locator('summary').click();
  }
  assert.ok(checks.length > 1);
  for (const { customer, period, amount } of checks) {
    const group = groups.filter({ has: page.getByText(customer, { exact: true }) });
    await group.locator('summary').click();
    await group.getByText(period, { exact: true }).click();
    const charge = page.locator('dialog[open]');
    await charge.locator('.charge-heading').waitFor();
    assert.equal(await charge.locator('h2').innerText(), customer);
    assert.equal(await charge.locator('.charge-heading h3').innerText(), period);
    assert.equal(await charge.locator('.charge-heading strong').innerText(), amount);
    await escape();
    await button('Ver todos los pendientes').click();
  }
  await escape();
  assert.deepEqual(errors, []);
  console.log(
    'OK · Ajustes, permisos simulados, navegación, sonido, tamaños y ' + checks.length + ' cuotas agrupadas.'
  );
} finally {
  await browser.close();
}
