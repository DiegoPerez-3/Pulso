// Ejecutar con npm.cmd run dev:pulso. Usa la demo web y su dictado simulado.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 880 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(7000);
  const url = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/';
  // Aislar el reloj acelerado de las transiciones de la conversación.
  const idle = await browser.newPage();
  idle.setDefaultTimeout(7000);
  idle.on('pageerror', (e) => errors.push(e.message));
  await idle.clock.install();
  await idle.goto(url);
  const waitForMode = (tab, mode) =>
    tab.locator(`.pa-home .pulse-hardware-picture[data-mode="${mode}"]`).waitFor();
  await waitForMode(idle, 'idle');
  await idle.clock.fastForward(181000);
  await waitForMode(idle, 'sleeping');
  await idle.mouse.move(20, 20);
  await waitForMode(idle, 'waking');
  await waitForMode(idle, 'idle');
  await idle.close();

  await page.goto(url);
  await page.getByText('Agentes locales · Demo', { exact: true }).waitFor();
  const home = page.locator('.pa-home');
  const input = home.getByRole('textbox', { name: 'Mensaje a Pulso' });
  const button = (name) => home.getByRole('button', { name, exact: true });
  const expression = (mode) => waitForMode(page, mode);
  const transcript = home.getByRole('region', { name: 'Mensajes recientes' });
  const overview = page.locator('.ph-overview');
  await expression('idle');
  // Finance and the assistant load independently.
  await overview.locator('.ph-priorities li').first().waitFor();
  assert.ok((await overview.boundingBox()).y < 45);
  const resumeLists=page.locator('.ph-resume');
  assert.ok((await resumeLists.boundingBox()).y < 45);
  assert.ok((await page.locator('.ph-agents').boundingBox()).y > (await resumeLists.boundingBox()).y);
  assert.equal(await resumeLists.locator('li').count(),2);
  for (const group of await overview.locator('.ph-priorities').all()) assert.ok((await group.locator('li').count()) <= 2);
  assert.ok((await page.locator('#pulse-home-title').boundingBox()).height <= 1);
  await overview.hover();
  await expression('left');
  await page.getByRole('meter').first().focus();
  await expression('right');
  await button('Hablar con Pulso').hover();
  await expression('curious');

  await page.getByRole('button', { name: 'Ver todos los pendientes' }).click();
  const filter = page.getByRole('group', { name: 'Filtrar pendientes' });
  for (const label of ['Dominios a revisar', 'Cobros pendientes', 'Todos']) {
    const tab = filter.getByRole('button', { name: new RegExp('^' + label) });
    await tab.click();
    assert.equal(await tab.getAttribute('aria-pressed'), 'true');
    const count = Number(await tab.locator('span').innerText());
    assert.equal(await page.locator('.ph-attention-detail .ph-priorities button').count(), count);
  }
  await page.keyboard.press('Escape');
  assert.equal(await button('Mi día').count(), 0);
  assert.equal(await button('Proyectos').count(), 0);
  for (const link of await home.locator('.pa-toolbar-links .text-link').all()) {
    await link.hover();
    assert.equal(await link.evaluate((el) => getComputedStyle(el).textDecorationLine), 'none');
  }
  await input.fill('¿Por dónde empiezo hoy?');
  await expression('writing');
  await input.fill('');
  await button('Dictar mensaje').click();
  await expression('listening');
  const art = home.locator('.pulse-hardware-art');
  assert.equal(await art.locator('canvas').evaluate((el) => getComputedStyle(el).opacity), '1');
  assert.equal(await art.locator('.pulse-voice-wave i').count(), 9);
  assert.equal(
    await art
      .locator('.pulse-voice-wave i')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
    'pulse-demo-voice'
  );
  assert.equal(
    await home.locator('.pl-stage').evaluate((el) => getComputedStyle(el, '::before').backgroundImage),
    'none'
  );
  await button('Terminar dictado').click();
  assert.equal(await input.inputValue(), '¿Qué vence hoy?');
  const size = (await button('Hablar con Pulso').boundingBox()).height;
  await input.press('Enter');
  await expression('thinking');
  assert.equal(await button('Ocultar conversación').count(), 0);
  await expression('replying');
  await expression('happy');
  assert.ok((await button('Hablar con Pulso').boundingBox()).height < size);
  await transcript.getByText('¿Qué vence hoy?', { exact: true }).waitFor();

  const draft = 'Revisá este archivo';
  await input.fill(draft);
  await home.locator('input[type=file]').setInputFiles({
    name: 'agenda.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Turno de prueba'),
  });
  await button('Quitar agenda.txt').waitFor();
  await button('Ocultar conversación').click();
  await transcript.waitFor({ state: 'detached' });
  assert.equal(await input.inputValue(), draft);
  await overview.locator('.ph-projects').click();
  await home.waitFor({ state: 'detached' });
  await page
    .getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('button', { name: 'Inicio' })
    .click();
  const resume = button('Retomar charla');
  await resume.waitFor();
  const bar = await home.locator('.pa-toolbar').boundingBox();
  const left = await resume.boundingBox();
  const right = await button('Historial').boundingBox();
  assert.ok(left.x - bar.x < 8 && bar.x + bar.width - right.x - right.width < 8);
  assert.ok(Math.abs(left.y - right.y) < 3);
  await resume.press('Enter');
  await transcript.getByText('¿Qué vence hoy?', { exact: true }).waitFor();
  assert.equal(await input.inputValue(), draft);
  await button('Quitar agenda.txt').click();
  assert.deepEqual(errors, []);
  console.log('OK · Inicio, gestos, reposo, filtros, dictado, conversación y persistencia del borrador.');
} finally {
  await browser.close();
}
