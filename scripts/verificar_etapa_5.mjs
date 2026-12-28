// Con npm.cmd run dev:pulso. El espacio y los errores simulados se aíslan en este navegador.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 768 },
    reducedMotion: 'no-preference',
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, page.locator('.floating-nav-pill')).click();
  const overview = page.locator('.ph-overview');
  const dialog = page.getByRole('dialog');
  const gesture = (name, scope = page) => scope.locator('[data-gesture="' + name + '"]');
  const size = async (loc, px) => {
    await loc.waitFor();
    assert.deepEqual(await loc.evaluate((el) => [el.offsetWidth, el.offsetHeight, el.ariaHidden]), [
      px,
      px,
      'true',
    ]);
    assert.ok(
      await loc.locator('img').evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth > 0;
      })
    );
  };
  // Count actual changes on each illustration, independently of the main face on Inicio.
  await page.addInitScript(() => {
    const counts = new WeakMap();
    new MutationObserver((changes) => {
      for (const { target } of changes) {
        const host = target.parentElement;
        if (host?.hasAttribute('data-gesture')) counts.set(host, (counts.get(host) || 0) + 1);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
    window.moves = (el) => counts.get(el) || 0;
  });
  const moved = async (loc) => {
    await page.waitForFunction((el) => window.moves(el) > 4, await loc.elementHandle());
  };
  const still = async (loc, ms = 240) => {
    const previous = await loc.evaluate((el) => window.moves(el));
    await page.waitForTimeout(ms);
    assert.equal(await loc.evaluate((el) => window.moves(el)), previous);
  };
  const empty = {
    canImport: false,
    initialImport: null,
    customers: [],
    services: [],
    installments: [],
    domains: [],
    subscriptions: [],
    spaces:[{id:'personal',name:'Personal',currency:'ARS',archived:false}],
    accounts:[{id:'personal:general',name:'General',spaceId:'personal',currency:'ARS',archived:false,balanceCents:null}],
    categories:[],transfers:[],monthly:[],available:[],
    personalPayments: [],
    incomes: [],
    expenses: [],
  };
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let offline = true;
  await page.route('**/__weekora/finance', async (route) => {
    await gate;
    if (offline) return route.fulfill({ status: 503, json: { error: 'Lectura simulada' } });
    return route.fulfill({ json: empty });
  });
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  await overview.getByText('Cargando vencimientos…').waitFor();
  assert.equal(await gesture('clear').count(), 0);
  release();
  await overview.getByText('No se pudieron verificar todos los pendientes.').waitFor();
  assert.equal(await gesture('clear').count(), 0);
  offline = false;
  await button('Volver a intentar').click();
  const clear = gesture('clear', overview);
  await size(clear, 64);
  await still(clear);

  await page.evaluate(() => {
    const key = 'personal-workspace.preview.v1';
    const ws = JSON.parse(localStorage.getItem(key));
    ws.reminders = [{ id: crypto.randomUUID(), title: 'Enviar propuesta', date: '2026-01-01', note: '' }];
    localStorage.setItem(key, JSON.stringify(ws));
  });
  await page.reload();
  await overview.locator('#pulse-priorities-title span').getByText('1', { exact: true }).waitFor();
  await button('Ver todos los pendientes').click();
  await dialog.getByRole('button', { name: /^Dominios a revisar/ }).click();
  await dialog.getByText('No hay dominios por revisar.').waitFor();
  assert.equal(await gesture('clear').count(), 0);
  await page.keyboard.press('Escape');
  await overview.locator('.ph-late').click();
  await dialog.getByRole('button', {name:/Ver detalle de Enviar propuesta/}).click();
  const title = dialog.locator('#reminder-title');
  await title.fill('   ');
  assert.ok(await button('Guardar cambios', dialog).isDisabled());
  assert.equal(await gesture('error').count(), 0);
  await title.fill('Propuesta para Atlas');
  await dialog.locator('#reminder-date').fill('2099-01-01');
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'personal-workspace.preview.v1') {
        Storage.prototype.setItem = write;
        throw new Error('Fallo de escritura simulado');
      }
      return write.call(this, key, value);
    };
  });
  await button('Guardar cambios', dialog).click();
  await size(gesture('error'), 32);
  await moved(gesture('error'));
  assert.equal(await title.inputValue(), 'Propuesta para Atlas');
  assert.ok(await dialog.getByRole('alert').evaluate((el) => el === document.activeElement));
  assert.equal(await clear.count(), 0);
  await button('Reintentar', dialog).click();
  await dialog.waitFor({ state: 'detached' });
  await size(clear, 64);
  await moved(clear);
  await overview.getByText('Sin vencimientos para hoy').waitFor();
  await button('Ver todos los pendientes').click();
  await size(gesture('clear', dialog), 64);
  await still(gesture('clear', dialog));
  await page.keyboard.press('Escape');

  await nav('Proyectos');
  const search = page.getByRole('textbox', { name: 'Buscar proyecto' });
  await search.fill('Pampa');
  await page.waitForTimeout(125);
  await search.fill('Pampas');
  assert.equal(await gesture('search').count(), 0);
  const look = gesture('search');
  await size(look, 64);
  await moved(look);
  // The head finishes lowering after it has reached its final angle.
  await page.waitForFunction(() =>
    document
      .querySelector('[data-gesture=search] > span')
      ?.style.transform.includes('translateY(0%) rotate(-3.2deg)')
  );
  const first = await look.elementHandle();
  await search.fill('Pampas 2');
  assert.ok(await first.evaluate((el) => el.isConnected));
  await still(look, 550);
  assert.ok(await search.evaluate((el) => el === document.activeElement));
  await search.fill('Atlas');
  assert.equal(await look.count(), 0);
  await nav('Inicio');
  await size(clear, 64);
  await still(clear);

  await nav('Checklists');
  const filter = page.getByRole('textbox', { name: 'Buscar checklist' });
  await filter.fill('Pampa');
  await size(look, 64);
  await filter.fill('');
  const line = page.locator('.project-line').filter({ hasText: 'Casa Norte' });
  await line.click();
  const task = page.getByRole('checkbox', { name: /^Completar / });
  await task.press('Space');
  const complete = gesture('complete');
  await size(complete, 32);
  await moved(complete);
  assert.match(await page.locator('.wk-progress').innerText(), /2 de 2/);
  assert.equal(await page.locator('.wk-completion svg').count(), 0);
  await complete.waitFor({ state: 'detached' });
  await page.locator('.wk-editor .wk-back').click();
  await line.click();
  assert.equal(await complete.count(), 0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.wk-disclosure').click();
  await page.getByRole('checkbox', { name: /^Reabrir Revisar el formulario/ }).click();
  await task.click();
  await size(complete, 32);
  await still(complete);
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar en Pulso', { exact: true }).fill('Pampa 12345');
  await size(look, 64);
  await still(look);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await still(look);
  await page.keyboard.press('Escape');
  await nav('Proyectos');
  await page.setViewportSize({ width: 360, height: 680 });
  await search.fill('Pampa');
  await size(look, 64);
  assert.ok(await page.locator('#workspace').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await search.fill('');
  await page.evaluate(() => {
    const key = 'personal-workspace.preview.v1';
    const ws = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(
      key,
      JSON.stringify({ ...ws, projects: [], groups: [], checklists: [], lastProject: '', lastChecklist: '' })
    );
  });
  await page.reload();
  await nav('Checklists');
  await page.getByText('Tu primera checklist').waitFor();
  assert.equal(await filter.count(),0);
  assert.equal(await page.locator('.pulse-search-slot').count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'OK · Cuatro gestos, tamaños, carga, error de lectura, filtros, borrador y reintento, búsquedas, teclado y movimiento reducido.'
  );
} finally {
  await browser.close();
}
