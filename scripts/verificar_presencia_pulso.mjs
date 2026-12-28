// Prueba aislada de la presencia de Pulso y las consultas de la demo web.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 768 },
    reducedMotion: 'no-preference',
    timezoneId: 'America/Buenos_Aires',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.addInitScript(
    (profile) => localStorage.setItem('weekora.finance.demo-profile.v1', profile),
    randomUUID()
  );
  await page.clock.setFixedTime(new Date('2026-12-12T15:00:00Z'));
  const el = (selector) => page.locator(selector);
  const button = (name, root = page) => root.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, el('.floating-nav-pill')).click();
  const key = (name) => page.keyboard.press(name);
  const detached = (locator) => locator.waitFor({ state: 'detached' });
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('personal-workspace.preview.v1')));
  const panel = el('.pf-panel');
  const face = el('.pf-device');
  const home = el('.pa-home textarea');
  const input = panel.locator('textarea');
  const chip = panel.locator('.pf-context');
  const launch = async () => {
    await face.locator('button').click();
    await panel.waitFor();
  };
  const escape = async () => {
    await key('Escape');
    await detached(panel);
  };
  const send = async (text) => {
    if (text) await input.fill(text);
    await input.press('Enter');
    await panel.locator('.pa-stop').waitFor();
    assert.ok(await panel.isVisible());
  };
  const openList = async () => {
    await nav('Checklists');
    await el('.project-line').filter({ hasText: 'Estudio Atlas' }).click();
  };
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  await home.fill('Borrador de Inicio');
  assert.equal(await face.count(), 0);
  await openList();
  const field = el('.wk-block textarea').first();
  await field.focus();
  await field.evaluate((node) => node.setSelectionRange(2, 10, 'backward'));
  const f = await face.boundingBox(),
    n = await el('.floating-nav-pill').boundingBox();
  assert.ok(Math.abs(f.x + f.width / 2 - n.x - n.width / 2) < 1 && f.y + f.height < n.y);
  await launch();
  await page.waitForFunction(() => {
    const [a, b] = ['.pf-device', '.pf-space'].map((s) => document.querySelector(s)?.getBoundingClientRect());
    return a && b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && a.width === b.width;
  });
  assert.match(await chip.innerText(), /Estudio Atlas/);
  assert.equal(await input.inputValue(), '');
  await input.fill('Compará @casa');
  await panel.locator('.pa-mention-menu').waitFor();
  await input.press('Escape');
  assert.ok(await panel.isVisible());
  assert.equal(await input.inputValue(), 'Compará @casa');
  await input.pressSequentially(' nor');
  await input.press('Enter');
  await panel.locator('.pa-mention').waitFor();
  assert.equal(await input.inputValue(), 'Compará @Casa Norte ');
  await input.fill('');
  await button('Quitar contexto', panel).click();
  assert.equal(await chip.innerText(), 'Elegir contexto');
  await input.fill('Borrador de consulta');
  await escape();
  assert.deepEqual(
    await field.evaluate((n) => [
      n === document.activeElement,
      n.selectionStart,
      n.selectionEnd,
      n.selectionDirection,
    ]),
    [true, 2, 10, 'backward']
  );
  await el('.wk-focus-toggle').click();
  await key('Alt+p');
  await input.waitFor();
  assert.equal(await input.inputValue(), 'Borrador de consulta');
  assert.equal(await chip.innerText(), 'Elegir contexto');
  await chip.click();
  await panel.getByRole('button', { name: /Usar sección actual/ }).click();
  await input.fill('');
  await escape();
  assert.ok(await el('.wk-focus-bar').isVisible());
  await key('Escape');
  await detached(el('.wk-focus-bar'));
  await field.focus();
  await el('.wk-ask').first().click();
  assert.match(await chip.innerText(), /Tarea · Revisar la navegación/);
  await escape();
  await launch();
  assert.match(await chip.innerText(), /Tarea · Revisar la navegación/);
  await escape();
  console.log('OK · Posición, selección, atajo, modo concentración y contexto de tarea.');

  await openList();
  await launch();
  await panel.locator('.pf-suggestions button').first().click();
  await send();
  await button('Minimizar Pulso').click();
  await detached(panel);
  await nav('Finanzas');
  await el('.pf-device[data-badge=ready]').waitFor();
  await launch();
  assert.match(await chip.innerText(), /Empresa · diciembre/i);
  assert.match(await panel.locator('.pf-origin').innerText(), /Estudio Atlas/);
  assert.match(await panel.locator('.pa-rich-reply').innerText(), /Revisar la navegación principal/);
  await button('Historial', panel).click();
  const history = page.getByRole('dialog', { name: 'Conversación con Pulso' });
  await history.waitFor();
  await key('Escape');
  await detached(history);
  assert.ok(await panel.isVisible());
  await button('Continuar en Inicio').click();
  await home.waitFor();
  assert.equal(await home.inputValue(), 'Borrador de Inicio');
  assert.equal(await face.count(), 0);
  await el('.pa-home .pa-rich-reply').waitFor();
  console.log('OK · Respuesta en segundo plano, historial y borrador de Inicio.');

  await nav('Agenda');
  await el('button.due-day[data-date="2026-12-14"]').click();
  await button('Consultar a Pulso').click();
  assert.match(await chip.innerText(), /14 de diciembre/);
  const confirm = button('Confirmar', panel);
  const reminder = 'revisar los pendientes';
  await send('Creá un aviso para ' + reminder);
  await confirm.waitFor();
  const added = async () => (await stored())?.reminders?.find((r) => r.title === reminder);
  assert.ok(!(await added()));
  await confirm.click();
  await detached(confirm);
  assert.equal((await added()).date, '2026-12-14');
  await escape();
  await openList();
  await launch();
  const task = 'revisar los enlaces';
  await send('Agregá una tarea para ' + task);
  await confirm.waitFor();
  await nav('Proyectos');
  await detached(panel);
  await el('.pf-device[data-badge=review]').waitFor();
  await launch();
  const listWithTask = async () =>
    (await stored()).checklists.find((c) => c.loose.some((b) => b.text === task));
  assert.ok(!(await listWithTask()));
  await confirm.click();
  await detached(confirm);
  const target = await listWithTask();
  assert.ok((await stored()).projects.some((p) => p.id === target.projectId && p.name === 'Estudio Atlas'));
  console.log('OK · Aviso en el día elegido y tarea confirmada en la checklist original.');

  await send('¿Qué proyectos tengo activos?');
  await button('Detener', panel).click();
  await button('Recuperar mensaje', panel).click();
  assert.equal(await input.inputValue(), '¿Qué proyectos tengo activos?');
  await input.press('Escape');
  assert.equal(await input.inputValue(), '');
  assert.ok(await panel.isVisible());
  await input.fill('');
  await button('Dictar mensaje', panel).click();
  await input.fill('Prueba');
  assert.ok(await button('Enviar mensaje', panel).isDisabled());
  await input.fill('');
  await button('Terminar dictado', panel).click();
  await page.waitForFunction(() => document.querySelector('.pf-panel textarea')?.value.includes('vence'));
  await input.fill('');
  await panel
    .locator('input[type=file]')
    .setInputFiles({ name: 'demo.txt', mimeType: 'text/plain', buffer: Buffer.from('Demo') });
  await button('Quitar demo.txt').waitFor();
  await escape();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 710 });
  await key('Alt+p');
  await button('Quitar demo.txt').click();
  const bounds = await panel.boundingBox();
  assert.ok(
    bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 710
  );
  await escape();
  assert.deepEqual(errors, []);
  console.log('OK · Detener, recuperar, dictado simulado, adjuntos, ancho reducido y movimiento reducido.');
} finally {
  await browser.close();
}
