// Con npm.cmd run dev:pulso. El perfil y todas las escrituras son de prueba.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const dialog = page.getByRole('dialog');
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, page.locator('.floating-nav-pill')).click();
  const escape = () => page.keyboard.press('Escape');
  const top = (locator) => locator.evaluate((el) => el.getBoundingClientRect().top);
  const focused = (locator) => locator.evaluate((el) => el === document.activeElement);
  const settle = (locator) =>
    locator.evaluate(async (el) => {
      // Include the marker and backdrop pseudo-elements, not child animations.
      const effects = el.getAnimations({ subtree: true }).filter((a) => a.effect.target === el);
      await Promise.allSettled(effects.map((a) => a.finished));
    });
  async function checkMarker(group) {
    await settle(group);
    assert.ok(
      await group.evaluate((el) => {
        const choice = el.querySelector('button:is([aria-pressed=true],[aria-current=page])');
        const marker = getComputedStyle(el, '::before');
        const transform = new DOMMatrix(marker.transform);
        return (
          Math.abs(transform.e - choice.offsetLeft) < 1 &&
          Math.abs(transform.f - choice.offsetTop) < 1 &&
          Math.abs(parseFloat(marker.width) - choice.offsetWidth) < 1 &&
          Math.abs(parseFloat(marker.height) - choice.offsetHeight) < 1
        );
      }),
      'El indicador debe coincidir con la opción activa'
    );
  }
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  for (const [width, height] of [
    [1360, 768],
    [900, 650],
    [430, 680],
  ]) {
    await page.setViewportSize({ width, height });
    const open = button('Ver todos los pendientes');
    await open.click();
    const filters = dialog.locator('.ph-filters');
    const summary = dialog.locator('.ph-customer summary').first();
    await summary.waitFor();
    await settle(dialog);
    const y = await top(filters);
    await summary.click();
    await page.waitForFunction(() => {
      const group = document.querySelector('.ph-customer[open]');
      return group && group.clientHeight >= group.querySelector('ul').clientHeight;
    });
    assert.equal(await top(filters), y);
    const last = dialog.locator('.ph-customer[open] li button').last();
    await last.focus();
    assert.ok((await top(last)) > (await top(summary)));
    assert.ok(
      await last.evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <=
          el.closest('.ph-pending-scroll').getBoundingClientRect().bottom + 1
      )
    );
    await summary.click();
    await page.keyboard.press('Tab');
    assert.equal(
      await page.evaluate(() => !!document.activeElement.closest('details:not([open]) ul')),
      false
    );
    for (const i of [1, 2, 0]) {
      await filters.locator('button').nth(i).click();
      await checkMarker(filters);
      assert.equal(await top(filters), y);
      assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    }
    await summary.click();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await summary.click();
    assert.equal(await dialog.locator('.ph-customer[open]').count(), 0);
    await escape();
    assert.ok(await focused(open));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }

  await page.setViewportSize({ width: 1360, height: 768 });
  const settings = button('Ajustes');
  await settings.click();
  await button('Integraciones', dialog).click();
  await dialog.locator('[data-subpage="google"]').click();
  await checkMarker(dialog.locator('.ps-links'));
  const calendar = dialog.locator('[data-subpage="calendar"]');
  await calendar.click();
  assert.equal(await dialog.locator('.ps-page').getAttribute('data-direction'), 'enter');
  await escape();
  assert.ok(await focused(calendar));
  assert.equal(await dialog.locator('.ps-page').getAttribute('data-direction'), 'return');
  await button('Voz y sonidos', dialog).click();
  const placement = dialog.getByRole('group', { name: 'Posición de la cápsula' });
  await button('Arriba', placement).click();
  await placement.locator('[aria-pressed=true]').filter({ hasText: 'Arriba' }).waitFor();
  await checkMarker(placement);
  await button('Cerrar', dialog).click();
  await dialog.waitFor({ state: 'detached' });
  assert.ok(await focused(settings));
  await settings.click();
  await settle(dialog);
  await page.mouse.click(5, 5);
  await dialog.waitFor({ state: 'detached' });
  assert.ok(await focused(settings));

  // Fallar una escritura local. Reintentar y verificar también los datos al recargar.
  await nav('Checklists');
  const create = button('Nueva checklist');
  await create.click();
  await dialog.getByRole('combobox').click();
  await escape();
  assert.ok(await focused(dialog.getByRole('combobox')));
  await button('Cancelar', dialog).click();
  await dialog.waitFor({ state: 'detached' });
  assert.ok(await focused(create));
  await create.click();
  const name = 'Lista de prueba única';
  const field = dialog.locator('#checklist-name');
  await field.fill(name);
  const failOnce = () =>
    page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'personal-workspace.preview.v1') {
          Storage.prototype.setItem = write;
          throw new Error('Fallo simulado');
        }
        return write.call(this, key, value);
      };
    });
  const save = button('Crear checklist', dialog);
  await failOnce();
  await save.click();
  await dialog.getByRole('alert').waitFor();
  await escape();
  await page.reload();
  await nav('Checklists');
  assert.equal(await page.getByText(name, { exact: true }).count(), 0);
  await create.click();
  await field.fill(name);
  await failOnce();
  await save.click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await field.inputValue(), name);
  assert.equal(await page.locator('.save-feedback').count(), 0);
  await button('Reintentar', dialog).click();
  await page.locator('.save-feedback').filter({ hasText: name }).waitFor();
  await page.reload();
  await nav('Checklists');
  await page.getByText(name, { exact: true }).waitFor();
  assert.equal(await page.getByText(name, { exact: true }).count(), 1);

  // Retener la respuesta para comprobar el bloqueo, incluso con Esc o doble clic.
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let writes = 0;
  await page.route('**/__weekora/finance', async (route) => {
    if (route.request().postDataJSON().action?.type === 'createExpense') {
      writes++;
      await gate;
    }
    await route.continue();
  });
  await nav('Finanzas');
  await button('Registrar gasto').click();
  await dialog.locator('#expense-description').fill('Guardado demorado');
  await dialog.getByPlaceholder('0,00').fill('37');
  await button('Registrar gasto', dialog).dblclick();
  await button('Guardando…', dialog).waitFor();
  await escape();
  assert.ok(await button('Cerrar', dialog).isDisabled());
  assert.equal(await page.locator('.save-feedback').count(), 0);
  release();
  await page.locator('.save-feedback').filter({ hasText: 'Guardado demorado' }).waitFor();
  assert.equal(writes, 1);
  assert.deepEqual(errors, []);
  console.log(
    'OK · Pendientes en tres tamaños, movimiento reducido, foco, cierre, fallo local, reintento y guardado demorado sin duplicados.'
  );
} finally {
  await browser.close();
}
