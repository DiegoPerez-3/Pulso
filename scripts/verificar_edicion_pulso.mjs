// npm run dev:pulso. Isolated demo only, including an in-memory clipboard.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  ignoreDefaultArgs: ['--hide-scrollbars'],
  args: ['--mute-audio'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1070, height: 730 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(9500);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    });
  });
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  const chat = page.locator('.pa-home');
  const field = chat.locator('textarea');
  const chip = chat.locator('.pf-context');
  const search = chat.getByRole('textbox', { name: 'Buscar proyecto o checklist' });
  const button = (name) => chat.getByRole('button', { name, exact: true });
  const attach = (name) =>
    chat.locator('input[type=file]').setInputFiles({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from('Material de prueba'),
    });
  const type = async (text) => {
    await field.fill(text);
    await field.press('Enter');
    await button('Detener').waitFor();
    await button('Enviar mensaje').waitFor();
  };
  const original = 'Revisá el documento.\nResumí los puntos clave.';
  const draft = 'Conservar este borrador';
  await chip.click();
  await search.waitFor();
  const results = chat.locator('.pa-context-menu:popover-open .pa-context-results');
  const thumb = await results.evaluate(async (list) => {
    await Promise.all(list.closest('[popover]').getAnimations().map((a) => a.finished));
    const box = list.getBoundingClientRect();
    const width = list.offsetWidth - list.clientWidth;
    return {
      x: box.right - width / 2,
      y: box.top + 12,
      width,
      overflow: list.scrollHeight > list.clientHeight,
      arrows: getComputedStyle(list, '::-webkit-scrollbar-button').display,
      track: getComputedStyle(list, '::-webkit-scrollbar-track').backgroundColor,
    };
  });
  assert.ok(thumb.overflow && thumb.width > 0);
  assert.equal(thumb.arrows, 'none');
  assert.equal(thumb.track, 'rgba(0, 0, 0, 0)');
  await page.mouse.move(thumb.x, thumb.y);
  await page.mouse.down();
  await page.mouse.move(thumb.x, thumb.y + 65, { steps: 8 });
  await page.mouse.up();
  assert.ok(await search.isVisible());
  assert.ok(await search.evaluate((el) => el === document.activeElement));
  assert.ok(await results.evaluate((list) => list.scrollTop > 0));
  await field.click();
  await search.waitFor({ state: 'hidden' });
  await chip.click();
  await search.fill('checklist');
  await chat.locator('[data-option]').nth(1).waitFor();
  assert.ok((await chat.locator('[data-option]').count()) > 1);
  await search.fill('cása nórte');
  await search.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.match(await chip.innerText(), /Casa Norte · Checklist/);
  await attach('original.txt');
  await button('Quitar original.txt').waitFor();
  await type(original);
  assert.equal(await chip.innerText(), 'Elegir contexto');
  await button('Copiar mensaje').click();
  assert.equal(await page.evaluate(() => window.copied), original);
  await button('Copiar respuesta').click();
  assert.equal(await page.evaluate(() => window.copied), await chat.locator('.pa-rich-reply').innerText());
  await chip.click();
  await search.fill('meridiano');
  await chat
    .locator('[data-option]')
    .filter({ hasText: /^Meridiano$/ })
    .waitFor();
  await search.press('Enter');
  assert.equal(await chip.innerText(), 'Meridiano');
  await field.fill(draft);
  await attach('borrador.txt');
  await button('Quitar borrador.txt').waitFor();
  await button('Editar mensaje').click();
  await button('Quitar original.txt').waitFor();
  assert.equal(await field.inputValue(), original);
  assert.equal(await button('Quitar borrador.txt').count(), 0);
  assert.match(await chip.innerText(), /Casa Norte/);
  await chip.click();
  await search.press('Escape');
  assert.ok(await button('Cancelar').isVisible());
  await field.press('Escape');
  assert.equal(await field.inputValue(), draft);
  assert.equal(await chip.innerText(), 'Meridiano');
  await button('Quitar borrador.txt').waitFor();
  await button('Editar mensaje').click();
  await button('Quitar original.txt').click();
  await button('Quitar contexto').click();
  await type('¿Qué vence hoy?');
  assert.equal(await field.inputValue(), draft);
  assert.equal(await chip.innerText(), 'Meridiano');
  assert.equal(await chat.locator('[data-role=user]').count(), 2);
  await field.press('ArrowUp');
  assert.equal(await field.inputValue(), draft);
  await field.fill('');
  await field.press('ArrowUp');
  assert.equal(await field.inputValue(), '');
  await button('Quitar borrador.txt').click();
  await field.press('ArrowUp');
  assert.equal(await field.inputValue(), '¿Qué vence hoy?');
  await field.press('ArrowUp');
  assert.equal(await field.inputValue(), '¿Qué vence hoy?');
  await button('Cancelar').click();
  assert.equal(await chip.innerText(), 'Meridiano');
  await button('Editar mensaje').first().click();
  await button('Quitar original.txt').waitFor();
  await button('Cancelar').click();
  await button('Historial').click();
  const history = page.getByRole('dialog', { name: 'Conversación con Pulso' });
  await history.getByRole('searchbox').fill('documento');
  await history.getByRole('button', { name: 'Ver conversación' }).last().click();
  await history.getByRole('button', { name: 'Editar mensaje' }).click();
  await history.waitFor({ state: 'hidden' });
  await button('Quitar original.txt').waitFor();
  assert.equal(await field.inputValue(), original);
  await button('Quitar original.txt').click();
  await type('¿Qué me falta para terminar?');
  const list = chat.locator('.pa-rich-reply').last().locator('ul li');
  await list.first().waitFor();
  await button('Copiar respuesta').last().click();
  const copied = await page.evaluate(() => window.copied);
  for (const task of await list.allInnerTexts()) assert.ok(copied.includes('• ' + task));
  assert.doesNotMatch(copied, /Trabajando|Respondiendo|Listo en|Copiar respuesta/);
  assert.deepEqual(errors, []);
  console.log('OK · Copia, contexto, adjuntos, borrador, edición desde historial, envío y teclado.');
} finally {
  await browser.close();
}
