// Demo only. Feed the same snapshot shape that the desktop journal returns.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ viewport: { width: 1120, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  const chat = page.locator('.pa-home');
  const field = chat.locator('.pa-composer textarea');
  await field.waitFor();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => (window.copied = text) },
    });
    const ipc = window.__TAURI_INTERNALS__;
    const invoke = ipc.invoke.bind(ipc);
    window.opened = [];
    ipc.invoke = async (cmd, payload) => {
      if (cmd === 'pulso_desktop' && payload.action === 'workspace') {
        window.opened.push(JSON.parse(payload.value));
        return;
      }
      const result = await invoke(cmd, payload);
      if (payload?.action !== 'snapshot' || result.busy || !result.history.length) return result;
      const rows = [];
      function exchange(prompt, text, sources = []) {
        const run = 'qa-' + rows.length;
        rows.push({ id: rows.length + 1, run, role: 'user', text: prompt, status: 'done', preview: null });
        rows.push({
          id: rows.length + 1,
          run,
          role: 'assistant',
          text,
          status: 'done',
          preview: { sources },
        });
      }
      const first = '- **06/01** · Cliente Norte — **$25.000 ARS**.';
      const second = '- **10/01** · Cliente Norte — **$30.000 ARS**.';
      const text =
        '📆 Cobros\n\n' +
        first +
        '\n' +
        second +
        '\n\nEn **Correcciones** de Proyecto Sur queda revisar permisos.';
      const source = (label, kind, id, after) => ({
        label,
        target: { kind, id },
        offset: after ? text.indexOf(after) + after.length : undefined,
      });
      const block = { label: 'Revisar permisos', target: { kind: 'checklist', id: 'c', blockId: 'b' } };
      exchange('¿Qué pendientes tengo?', text, [
        source('Cliente Norte', 'installment', '2', second),
        source('Cliente Norte', 'installment', '1', first),
        source('Correcciones', 'checklist', 'c', '**Correcciones**'),
        source('Proyecto Sur', 'project', 'p', 'Proyecto Sur'),
        { ...block, offset: text.length },
      ]);
      exchange(
        'Resumen',
        '- Lunes · Cliente Este $120\n- Martes · Cliente Oeste $140\n\n[Enlace](https://example.org)',
        [source('Cliente Este', 'income', '3'), source('Cliente Oeste', 'income', '4')]
      );
      exchange('¿Dónde está la tarea?', 'Revisar permisos', [block]);
      exchange('Saldos', '- Cliente Norte $10\n- Cliente Norte $20', [
        source('Cliente Norte', 'income', '5'),
        source('Cliente Norte', 'income', '6'),
      ]);
      exchange(
        'Listas',
        '- Marzo · $600\n- Abril · $900\n\nPasos\n\n- Preparar el informe\n- Enviar al equipo'
      );
      const grouped = '- Norte $700\n- Sur $800\n\nResumen.';
      exchange('Cobros', grouped, [
        { ...source('Sur', 'installment', '8'), offset: grouped.length },
        { ...source('Norte', 'installment', '7'), offset: grouped.length },
      ]);
      exchange('Lista mixta', '- Revisar la agenda\n- 30/01: $450\n\n- Omar — $100 ARS');
      return { ...result, history: rows };
    };
  });
  await field.fill('¿Qué vence hoy?');
  await field.press('Enter');
  const reply = chat.locator('[data-role=assistant]');
  await reply.nth(4).waitFor();
  const first = reply.first();
  assert.equal(await chat.locator('.pa-list-tasks').count(), 1);
  assert.equal(await first.locator('.pa-history-links').count(), 0);
  assert.equal(await first.locator('li .pa-source-view').count(), 2);
  assert.equal(await first.locator('.pa-source-view').count(), 2);
  assert.deepEqual(await first.locator('.pa-source-name').allTextContents(), [
    'Correcciones',
    'Proyecto Sur',
  ]);
  for (const link of await first.locator('.pa-rich-reply button').all()) await link.click();
  assert.deepEqual(await page.evaluate(() => window.opened.map((item) => item.id)), ['1', '2', 'c', 'p']);
  await first.getByRole('button', { name: 'Copiar respuesta' }).click();
  const copied = await page.evaluate(() => window.copied);
  assert.match(copied, /En Correcciones de Proyecto Sur/);
  assert.doesNotMatch(copied, /Ver|Abrir|\[\[P/);
  assert.equal(await reply.nth(1).locator('li .pa-source-view').count(), 2);
  assert.equal(await chat.locator('.pa-rich-reply a').count(), 0);
  await reply
    .nth(2)
    .getByRole('button', { name: /Abrir bloque/ })
    .click();
  assert.equal(await page.evaluate(() => window.opened.at(-1).blockId), 'b');
  assert.equal(await reply.nth(3).locator('.pa-source-view').count(), 0);
  assert.equal(await reply.nth(4).locator('ul + .pa-list-tasks').count(), 1);
  assert.equal(await reply.nth(5).locator('li .pa-source-view').count(), 2);
  assert.equal(await reply.nth(5).locator('p button').count(), 0);
  assert.equal(await reply.nth(6).locator('.pa-list-tasks').count(), 0);
  await page.setViewportSize({ width: 460, height: 730 });
  assert.ok(await first.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(errors, []);
  console.log('OK · Referencias en línea, homónimos, mensajes anteriores, copiado y listas accionables.');
} finally {
  await browser.close();
}
