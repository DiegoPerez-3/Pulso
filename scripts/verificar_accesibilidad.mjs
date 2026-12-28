// Solo demo de Pulso. Cada ventana usa almacenamiento descartable de Edge.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const url = 'http://127.0.0.1:5174/';
const browser = await chromium.launch({ channel: 'msedge', args: ['--mute-audio'] });
const errors = [];
async function page(width, height, reducedMotion = 'reduce') {
  const p = await browser.newPage({ viewport: { width, height }, reducedMotion });
  p.on('pageerror', (error) => errors.push(error.message));
  p.setDefaultTimeout(9000);
  await p.clock.setFixedTime(new Date('2028-01-31T15:00:00Z'));
  return p;
}
const button = (root, name) => root.getByRole('button', { name, exact: true });
const nav = (p, name) => button(p.locator('.floating-nav-pill'), name).press('Enter');
const focused = async (p, selector) => p.locator(selector + ':focus').waitFor({ state: 'attached' });
async function screenshot(p, name) {
  if (process.env.PROFILE_SCREENSHOTS)
    await p.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/accesibilidad-' + name + '.png' });
}

async function personal() {
  const p = await page(1120, 720);
  const key = (k) => p.keyboard.press(k);
  await p.goto(url + '?perfil-nuevo');
  await button(p, 'Continuar').press('Enter');
  await key('Tab');
  await key('ArrowRight');
  await key('Tab');
  await p.emulateMedia({ forcedColors: 'active' });
  const selected = p.locator('[role=radio][aria-checked=true] .radio');
  assert.notEqual(
    ...(await selected.evaluate((el) => [
      getComputedStyle(el).backgroundColor,
      getComputedStyle(el, '::after').backgroundColor,
    ]))
  );
  await button(p, 'Continuar').press('Enter');
  await key('Tab');
  await key('Space');
  await key('Tab');
  for (const colorScheme of ['light', 'dark']) {
    await p.emulateMedia({ forcedColors: 'active', colorScheme });
    const colors = await p.locator('.welcome .switch').evaluateAll((nodes) =>
      nodes.map((el) => {
        const mark = getComputedStyle(el, '::before');
        return [getComputedStyle(el).backgroundColor, mark.backgroundColor, mark.transform];
      })
    );
    assert.equal(colors.length, 6);
    for (const [bg, mark] of colors) assert.notEqual(bg, mark);
    assert.notEqual(colors[0][2], colors[2][2]);
    await screenshot(p, 'herramientas-' + colorScheme);
  }
  await p.emulateMedia({ forcedColors: 'none', colorScheme: 'dark' });
  await button(p, 'Continuar').press('Enter');
  await p.getByLabel('Primera tarea').fill('Buscar repuestos');
  await key('Enter');
  await focused(p, '#pulse-home-title');
  const input = p.locator('.ph-capture input');
  await input.fill('Segunda tarea');
  await key('Enter');
  const open = p.locator('.save-feedback button');
  await open.waitFor();
  await key('Tab');
  await focused(p, '.save-feedback button');
  await p
    .locator('.workspace-notices [role=status]')
    .filter({ hasText: 'Tarea guardada' })
    .waitFor({ state: 'attached' });
  assert.equal(await open.getAttribute('aria-description'), 'Tarea guardada · Bandeja de entrada');
  await p.waitForTimeout(6100);
  assert.equal(await open.isVisible(), true);
  await key('Shift+Tab');
  await focused(p, '.ph-capture input');
  await key('Tab');
  await key('Enter');
  await focused(p, '.wk-block textarea');
  assert.equal(await p.locator('textarea:focus').inputValue(), 'Segunda tarea');
  const block = p.locator('.wk-block').first();
  await block.locator('.wk-handle').press('Space');
  await focused(p, '.wk-menu button');
  await key('Escape');
  await focused(p, '.wk-handle');
  await block.locator('.wk-options').press('Enter');
  await focused(p, '.wk-menu button');
  await key('Escape');
  await focused(p, '.wk-options');
  await block.locator('.wk-delete').press('Enter');
  await p.locator('.undo-action').press('Enter');
  await focused(p, '.wk-block textarea');
  assert.equal(await p.locator('textarea:focus').inputValue(), 'Buscar repuestos');
  console.log('OK · Contraste claro y oscuro, primera tarea, Abrir, menú y Deshacer.');

  await nav(p, 'Agenda');
  const grid = p.getByRole('grid');
  const date = async (iso) => {
    await focused(p, '.due-day[data-date="' + iso + '"]');
    assert.equal(await grid.locator('button:not([tabindex="-1"])').count(), 1);
  };
  await p.locator('.due-filters button').last().press('Tab');
  await date('2028-01-31');
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await key('ArrowRight');
  await date('2028-02-01');
  assert.equal(await grid.evaluate((el) => el.closest('[data-page-motion]').getAnimations().length), 0);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await key('ArrowDown');
  await date('2028-02-08');
  await key('Home');
  await date('2028-02-07');
  await key('End');
  await date('2028-02-13');
  await key('ArrowUp');
  await key('ArrowLeft');
  await date('2028-02-05');
  await key('Enter');
  await p.getByRole('dialog').waitFor();
  await key('Escape');
  await date('2028-02-05');
  await p.emulateMedia({ forcedColors: 'active' });
  await p.locator('.due-filters button').nth(1).press('Enter');
  await key('Tab');
  const filter = p.locator('.due-filters button[aria-pressed=true]');
  assert.equal(await filter.evaluate((el) => getComputedStyle(el).textDecorationLine), 'underline');
  await screenshot(p, 'agenda');
  await p.emulateMedia({ forcedColors: 'none' });
  await p.locator('.due-filters button').last().press('Tab');
  await date('2028-02-05');
  await key('Tab');
  assert.equal(await grid.locator(':focus').count(), 0);
  await button(p, 'Hoy').press('Enter');
  await date('2028-01-31');
  console.log('OK · Calendario, cruce de mes, semana, detalle, filtro, salida y Hoy.');

  await nav(p, 'Finanzas');
  const dialog = p.getByRole('dialog');
  await button(p, 'Registrar').press('Enter');
  for (const kind of ['Gasto', 'Ingreso']) {
    await button(dialog, kind).press('Enter');
    const amount = dialog.getByRole('textbox', { name: /Importe/ });
    await dialog.getByRole('textbox', { name: 'Descripción' }).fill('Prueba de corrección');
    await amount.fill('0');
    await button(dialog, 'Registrar ' + kind.toLowerCase()).press('Enter');
    await focused(p, 'dialog input[aria-invalid=true]');
    assert.equal(
      await amount.getAttribute('aria-describedby'),
      await dialog.getByRole('alert').getAttribute('id')
    );
    await key('Control+a');
    await p.keyboard.type('123,45');
    assert.equal(await amount.inputValue(), '123,45');
    assert.equal(await amount.evaluate((el) => document.activeElement === el), true);
    assert.equal(await dialog.getByRole('alert').count(), 0);
  }
  await key('Escape');
  await p.setViewportSize({ width: 780, height: 480 });
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await p.locator('.finance-scopes button').first().press('ArrowRight');
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.waitForTimeout(80);
  for (let i = 0; i < 6; i++) await key('ArrowRight');
  await focused(p, '.finance-scopes button[aria-pressed=true]');
  assert.equal(
    await p
      .locator('.finance-scopes')
      .evaluate(
        (el) =>
          el
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === 'running' && a.effect.getTiming().duration > 1).length
      ),
    0
  );
  console.log('OK · Corrección dígito a dígito en gasto e ingreso y cambio a movimiento reducido.');
  await p.close();
}

async function examples() {
  const p = await page(780, 480, 'no-preference');
  const key = (k) => p.keyboard.press(k);
  await p.goto(url);
  for (const section of ['Proyectos', 'Checklists']) {
    await nav(p, section);
    const field = p.locator('main .search-field input');
    await field.fill('inexistente');
    await p
      .locator('main [role=status]')
      .filter({ hasText: 'Sin resultados' })
      .waitFor({ state: 'attached' });
    assert.ok(await field.evaluate((el) => document.activeElement === el));
    await field.fill('');
  }
  const labels = await p
    .locator('.checklist-edit')
    .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('aria-label')));
  assert.ok(labels.length > 1);
  assert.equal(new Set(labels).size, labels.length);
  const search = p.locator('main .search-field input');
  await search.focus();
  await key('Alt+p');
  await focused(p, '.pf-panel textarea');
  await p.locator('.pf-panel textarea').fill('Borrador de prueba');
  for (let i = 0; i < 25 && (await p.locator('.pf-panel:visible').count()); i++) {
    await key('Shift+Tab');
    await p.waitForTimeout(60);
  }
  await p.locator('.pf-panel').waitFor({ state: 'hidden' });
  await focused(p, 'main button');
  assert.ok(
    await p.evaluate(() => {
      const el = document.activeElement;
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })
  );
  await screenshot(p, 'retorno');
  await key('Alt+p');
  await focused(p, '.pf-panel textarea');
  assert.equal(await p.locator('.pf-panel textarea').inputValue(), 'Borrador de prueba');
  await key('Escape');
  await focused(p, 'main button');
  console.log('OK · Búsquedas, listas homónimas y retorno desde el chat sin perder el borrador.');
}

try {
  await personal();
  await examples();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
