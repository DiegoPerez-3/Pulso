// Con npm.cmd run dev:pulso en ejecución. Solo interactúa con la demo web.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.goto('http://127.0.0.1:5174/');
  await page.getByText('Agentes locales · Demo', { exact: true }).waitFor();
  const input = page.getByRole('textbox', { name: 'Mensaje a Pulso' });
  const send = page.getByRole('button', { name: 'Enviar mensaje' });
  const stop = page.getByRole('button', { name: 'Detener', exact: true });
  const working = page.locator('.pa-progress[data-phase=work]');
  const replying = page.locator('.pa-progress[data-phase=reply]');
  const done = page.locator('.pa-progress[data-phase=done]');
  const messages = page.locator('.pa-entry[data-role=user]');
  await send.waitFor();
  assert.ok(await send.isDisabled());
  const initial = await input.evaluate((el) => el.clientHeight);
  await input.fill('¿Qué proyectos tengo activos?');
  await input.press('Shift+Enter');
  assert.ok((await input.evaluate((el) => el.clientHeight)) > initial);
  assert.equal(await messages.count(), 0);
  await input.press('Enter');
  await working.waitFor();
  await stop.waitFor();
  assert.equal(await input.inputValue(), '');
  assert.equal(await messages.count(), 1);
  assert.equal(await stop.evaluate((el) => getComputedStyle(el, '::after').animationName), 'pa-orbit');

  const next = '¿Qué vence esta semana?';
  await input.fill(next);
  await input.press('Enter');
  await replying.waitFor();
  assert.equal(await messages.count(), 1);
  await done.waitFor();
  assert.match(await done.innerText(), /Listo en \d+ s/);
  assert.match(await page.locator('.pa-rich-reply').innerText(), /proyectos activos/i);
  assert.equal(await input.inputValue(), next);

  await send.click();
  await working.waitFor();
  await input.fill('¿Qué vence hoy?');
  await stop.click();
  await page.getByText('Se detuvo la respuesta.', { exact: true }).waitFor();
  assert.equal(await input.inputValue(), '¿Qué vence hoy?');
  assert.ok(await input.evaluate((el) => el === document.activeElement));
  await input.press('Enter');
  await replying.waitFor();
  await stop.click();
  await page.getByText('Se detuvo la respuesta.', { exact: true }).nth(1).waitFor();
  assert.equal(await done.count(), 1);
  assert.equal(await messages.count(), 3);
  assert.equal(await replying.count(), 0);

  await page.getByRole('button', { name: 'Historial', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Conversación con Pulso' });
  const search = history.getByRole('searchbox');
  await search.fill('proyectos');
  const hit = history.getByRole('button', { name: 'Ver conversación' }).last();
  await hit.click();
  await history.locator('.pa-exchange .pa-entry').first().waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await search.inputValue(), 'proyectos');
  assert.ok(await hit.evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Escape');
  await history.waitFor({ state: 'hidden' });

  const small = await browser.newPage({ viewport: { width: 360, height: 700 }, reducedMotion: 'reduce' });
  small.setDefaultTimeout(8000);
  small.on('pageerror', (error) => errors.push(error.message));
  await small.goto('http://127.0.0.1:5174/');
  const field = small.locator('.pa-composer textarea');
  await field.fill('Línea de prueba\n'.repeat(12));
  assert.ok(await field.evaluate((el) => el.scrollHeight > el.clientHeight));
  await field.fill('Hola');
  await field.press('Enter');
  await small.locator('.pa-progress[data-phase=work]').waitFor();
  assert.equal(await small.locator('.pa-prompt-lift').count(), 0);
  assert.equal(
    await small.locator('.pa-stop').evaluate((el) => getComputedStyle(el, '::after').animationName),
    'none'
  );
  assert.ok(await small.locator('.pa-composer').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await small.locator('.pa-progress[data-phase=done]').waitFor();
  assert.deepEqual(errors, []);
  console.log('OK · Envío, respuesta progresiva, borrador, cancelación, teclado y movimiento reducido.');
} finally {
  await browser.close();
}
