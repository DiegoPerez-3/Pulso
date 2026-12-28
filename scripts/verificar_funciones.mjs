// Prueba de las cuatro funciones en un perfil efímero de la demo local de Pulso.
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
  const main = page.locator('#workspace');
  const button = (name, root = main) => root.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, page.locator('.floating-nav-pill')).click();
  const focused = (el) => el.evaluate((node) => node === document.activeElement);
  const detached = (el) => el.waitFor({ state: 'detached' });
  const key = (name) => page.keyboard.press(name);
  const pause = (ms) => page.waitForTimeout(ms);
  const fits = () => main.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('personal-workspace.preview.v1')));
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');

  await nav('Proyectos');
  const rows = main.locator('.project-result');
  const atlas = rows.filter({ hasText: 'Estudio Atlas' }).first();
  const line = atlas.locator('.project-line');
  const eye = atlas.locator('.project-eye');
  const panel = main.locator('.project-preview');
  await line.hover();
  await pause(170);
  await main.locator('h1').hover();
  await pause(480);
  assert.equal(await panel.count(), 0);
  await line.hover();
  const before = await line.boundingBox();
  await pause(255);
  assert.equal(await panel.count(), 0);
  await panel.waitFor();
  assert.deepEqual(await line.boundingBox(), before);
  assert.match(await panel.innerText(), /3 de 6 tareas/);
  assert.match(await panel.innerText(), /50 %/);
  assert.match(await panel.innerText(), /Revisar la navegación principal/);
  assert.equal(await panel.locator('.preview-lists > div').count(), 1);
  await panel.hover();
  await pause(250);
  assert.ok(await panel.isVisible());
  await eye.click();
  await rows.nth(1).hover();
  await pause(510);
  assert.equal(await panel.locator('h3').innerText(), 'Estudio Atlas');
  await key('Escape');
  await detached(panel);
  await page.mouse.move(5, 5);
  await eye.focus();
  await key('Shift+Tab');
  assert.ok(await focused(line));
  await panel.waitFor();
  await key('Tab');
  await key('Enter');
  assert.ok(await focused(button('Abrir proyecto', panel)));
  await key('Enter');
  await main.locator('.overview-back').click();
  assert.ok(await focused(line));
  await page.setViewportSize({ width: 360, height: 740 });
  await line.hover();
  await pause(550);
  assert.equal(await panel.count(), 0);
  await eye.click();
  await atlas.locator('.project-preview').waitFor();
  assert.ok(await fits());
  await button('Cerrar vista previa', panel).click();
  await detached(panel);
  assert.ok(await focused(eye));
  await page.setViewportSize({ width: 1360, height: 768 });
  console.log('OK · Vista previa, espera, fijación, teclado, retorno y ancho reducido.');

  await nav('Checklists');
  const openAtlas = () => main.locator('.project-line').filter({ hasText: 'Estudio Atlas' }).click();
  await openAtlas();
  const blocks = main.locator('.wk-block');
  const first = blocks.first();
  const field = first.locator('textarea');
  const focusButton = main.locator('.wk-focus-toggle');
  const focusBar = main.locator('.wk-focus-bar');
  const ids = () => blocks.evaluateAll((items) => items.map((row) => row.dataset.blockId));
  const selection = () =>
    field.evaluate((node) => [
      node === document.activeElement,
      node.selectionStart,
      node.selectionEnd,
      node.selectionDirection,
    ]);
  // El foco de edición abarca toda la fila y no desplaza sus controles.
  for (const row of [first, main.locator('.wk-block.paragraph').first()]) {
    const area = row.locator('textarea');
    const before = await row.boundingBox();
    await area.click();
    await row.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((animation) => animation.finished));
    });
    assert.ok(await row.evaluate((el) => getComputedStyle(el).boxShadow.includes('inset')));
    assert.equal(await area.evaluate((el) => getComputedStyle(el).outlineStyle), 'none');
    const after = await row.boundingBox();
    assert.equal(after.width, before.width);
    assert.equal(after.height, before.height);
  }
  await field.focus();
  await field.evaluate((node) => node.setSelectionRange(2, 10, 'backward'));
  await focusButton.click();
  await focusBar.waitFor();
  assert.equal(await page.locator('.floating-nav-pill').count(), 0);
  assert.match(await focusBar.innerText(), /3 de 6/);
  assert.deepEqual(await selection(), [true, 2, 10, 'backward']);
  await key('Escape');
  await detached(focusBar);
  assert.deepEqual(await selection(), [true, 2, 10, 'backward']);
  await focusButton.click();
  await first.locator('.wk-options').click();
  await key('Escape');
  await detached(main.locator('.wk-menu'));
  assert.ok(await focusBar.isVisible());
  const original = await ids();
  await field.press('End');
  await key('Enter');
  assert.equal(await blocks.count(), original.length + 1);
  assert.match(await focusBar.innerText(), /3 de 7/);
  await page.setViewportSize({ width: 390, height: 520 });
  await main.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await pause(300);
  assert.ok((await focusBar.boundingBox()).y < 30);
  assert.ok(await fits());
  await focusButton.click();
  await page.setViewportSize({ width: 1360, height: 768 });
  await main.locator('.wk-back').click();
  await openAtlas();
  assert.equal(await focusBar.count(), 0);
  console.log('OK · Concentración, selección, menú, Enter, progreso fijo y regreso a la edición normal.');

  const notices = page.locator('.undo-notice');
  const undo = page.locator('.undo-action');
  const clock = () =>
    page.locator('.undo-countdown').evaluate((el) => {
      const anim = el.getAnimations()[0];
      return [anim.playState, anim.effect.getTiming().duration];
    });
  const initial = await ids();
  await first.hover();
  await first.locator('.wk-delete').click();
  await notices.waitFor();
  const popup = await notices.boundingBox();
  assert.ok(popup.x + popup.width > 1310 && popup.y + popup.height > 710);
  assert.match(await notices.innerText(), /Tarea eliminada/);
  assert.deepEqual(await clock(), ['running', 5000]);
  await undo.hover();
  await pause(120);
  assert.deepEqual(await clock(), ['paused', 5000]);
  await main.locator('.wk-block.paragraph .wk-options').first().click();
  await button('Eliminar bloque').click();
  assert.equal(await notices.count(), 1);
  assert.match(await notices.innerText(), /2 bloques eliminados/);
  assert.equal(await page.getByRole('dialog').count(), 0);
  await field.fill('Cambio posterior');
  await field.press('End');
  await page.keyboard.type('!');
  assert.equal(await field.inputValue(), 'Cambio posterior!');
  await key('Control+z');
  assert.equal(await field.inputValue(), 'Cambio posterior');
  assert.equal(await blocks.count(), initial.length - 2);
  await focusButton.focus();
  await key('Control+z');
  await detached(notices);
  assert.deepEqual(await ids(), initial);
  assert.equal(await blocks.nth(1).locator('textarea').inputValue(), 'Cambio posterior');

  await main.locator('.wk-disclosure').first().click();
  const done = main.locator('.wk-block.is-done').first();
  const doneId = await done.getAttribute('data-block-id');
  await done.locator('.wk-delete').press('Enter');
  await undo.focus();
  assert.deepEqual(await clock(), ['paused', 5000]);
  await key('Enter');
  await detached(notices);
  assert.equal(await done.getAttribute('data-block-id'), doneId);
  await first.locator('.wk-delete').press('Enter');
  assert.ok(await focused(first.locator('.wk-options')));
  await nav('Checklists');
  await main.locator('.project-line').filter({ hasText: 'Casa Norte' }).click();
  await first.locator('.wk-delete').press('Enter');
  assert.equal(await notices.count(), 2);
  await key('Control+z');
  await detached(notices.nth(1));
  await undo.click();
  await detached(notices);
  await nav('Checklists');
  await openAtlas();
  assert.deepEqual(await ids(), initial);
  await first.locator('.wk-delete').press('Enter');
  await button('Eliminar sección Alta').click();
  const confirm = page.getByRole('dialog', { name: 'Eliminar sección' });
  await confirm.waitFor();
  assert.deepEqual(await clock(), ['paused', 5000]);
  await button('Mover bloques a Sin sección', confirm).click();
  await detached(confirm);
  await undo.click();
  await detached(notices);
  assert.ok(
    await main
      .locator('.wk-group[data-section-id=loose] .wk-block')
      .evaluateAll((nodes, id) => nodes.some((node) => node.dataset.blockId === id), initial[0])
  );
  await focusButton.click();
  await key('Control+k');
  await page.locator('dialog input').first().fill('Casa Norte');
  await page
    .getByRole('option')
    .filter({ hasText: /tareas.*Casa Norte/ })
    .click();
  await detached(focusBar);
  await main.locator('.wk-document-meta').filter({ hasText: 'Casa Norte' }).waitFor();
  assert.ok(await page.locator('.floating-nav-pill').isVisible());
  console.log('OK · Papelera, menú, orden, tareas hechas, ediciones posteriores y grupos por checklist.');

  await nav('Agenda');
  const dialog = page.getByRole('dialog');
  const day = main.locator('button.due-day[data-date="2026-12-14"]');
  const add = day.locator('..').locator('.due-day-add');
  const date = page.locator('#reminder-date');
  await day.waitFor();
  await pause(480);
  await day.hover();
  const structure = await day.boundingBox();
  await add.hover();
  assert.deepEqual(await day.boundingBox(), structure);
  await add.click();
  assert.equal(await date.inputValue(), '2026-12-14');
  await key('Escape');
  await detached(dialog);
  await page.waitForFunction(() => document.activeElement.matches('.due-day-add'));
  await day.click();
  await button('Nuevo aviso', dialog).click();
  assert.equal(await date.inputValue(), '2026-12-14');
  await page.locator('#reminder-title').fill('Confirmar reunión');
  await date.fill('2027-01-14');
  await page.locator('#reminder-note').fill('Llevar notas');
  await button('Crear aviso', dialog).click();
  await detached(dialog);
  const chip = main.locator('.due-chip').filter({ hasText: 'Confirmar reunión' });
  await chip.waitFor();
  assert.equal(
    await chip.evaluate((el) => el.closest('td').querySelector('.due-day').dataset.date),
    '2027-01-14'
  );
  assert.ok(await focused(chip));
  const saved = (await stored()).reminders;
  await chip.click();
  await button('Eliminar aviso', dialog).click();
  await detached(dialog);
  await detached(chip);
  assert.match(await notices.innerText(), /Aviso eliminado/);
  await undo.click();
  await detached(notices);
  await chip.waitFor();
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('personal-workspace.preview.v1')).reminders?.length
  );
  assert.deepEqual((await stored()).reminders, saved);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await chip.click();
  assert.equal(await page.locator('#reminder-note').inputValue(), 'Llevar notas');
  await button('Eliminar aviso', dialog).click();
  await detached(dialog);
  await undo.hover();
  await pause(5100);
  assert.ok(await notices.isVisible());
  await page.mouse.move(5, 5);
  await detached(notices);
  await key('Control+z');
  assert.equal(await chip.count(), 0);
  assert.equal((await stored()).reminders.length, 0);
  assert.deepEqual(errors, []);
  console.log(
    'OK · Avisos del día, cancelación, cambio de mes, recuperación, pausa, vencimiento y movimiento reducido.'
  );
} finally {
  await browser.close();
}
