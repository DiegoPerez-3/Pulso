// Con npm.cmd run dev:pulso. La demo de cada caso nace en un contexto descartable.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const url = 'http://127.0.0.1:5174/?perfil-nuevo';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const errors = [];
const key = 'pulso.local-profile.v1',
  slot = 'personal-workspace.preview.v1',
  draft = 'pulso.welcome-draft.v1';
const read = (p, k = key) => p.evaluate((key) => JSON.parse(localStorage.getItem(key)), k);
const bt = (p, name) => p.getByRole('button', { name, exact: true });
const sw = (p, name) => p.locator('.welcome').getByRole('switch', { name, exact: true });
const next = (p) => bt(p, 'Continuar').click();
const back = (p) => bt(p, 'Volver').click();
const home = (p) => p.locator('.floating-nav-pill').waitFor();
const checked = async (p, k, val) => assert.equal(await sw(p, k).getAttribute('aria-checked'), String(val));
async function fresh(context, motion = 'reduce') {
  const c =
    context ?? (await browser.newContext({ viewport: { width: 1360, height: 800 }, reducedMotion: motion }));
  const page = await c.newPage();
  page.setDefaultTimeout(9500);
  page.on('pageerror', (e) => errors.push(e.message));
  // En un clon nuevo Vite prepara las dependencias antes de la primera carga.
  await page.goto(url, { timeout: 60000 });
  await page.locator('.welcome-stage').waitFor();
  return page;
}
async function shot(page, name) {
  if (!process.env.PROFILE_SCREENSHOTS) return;
  await page.mouse.move(1, 1);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (i) => i.decode().catch(() => {})));
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.effect.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished)
    );
  });
  await page
    .locator('.welcome-stage')
    .screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/bienvenida-' + name + '.png' });
}
async function review(p) {
  await p.locator('.floating-profile-button').click();
  await bt(p.locator('.floating-profile-panel'), 'Personalización').click();
  await bt(p, 'Revisar bienvenida').click();
  await p.locator('.welcome-review').waitFor();
}
async function toolsAndTask() {
  let p = await fresh(undefined, 'no-preference');
  const ctx = p.context();
  assert.equal((await read(p)).welcome, 'pending');
  await p.keyboard.press('Control+k');
  assert.equal(await p.locator('dialog[open],.floating-nav-pill').count(), 0);
  await shot(p, 'inicio');
  await p.getByPlaceholder('Tu nombre').fill('  Martina  ');
  await p.keyboard.press('Enter');
  await p.getByRole('radio').first().waitFor();
  assert.equal(
    await p.locator('.welcome .details').evaluate((x) => getComputedStyle(x).animationDuration),
    '0.2s'
  );
  await p.getByRole('radio').first().press('ArrowRight');
  await p.keyboard.press('End');
  assert.match(await p.getByRole('radio', { checked: true }).innerText(), /Ambos/);
  assert.equal(await p.locator('.choices :focus-visible').count(), 1);
  await p.locator('#welcome-title').click();
  await shot(p, 'uso');
  const visuals = await p.evaluate(() => {
    const style = (sel) => {
      const s = getComputedStyle(document.querySelector(sel));
      return [s.backgroundImage, s.border, s.boxShadow, s.borderRadius];
    };
    const rows = Array.from(document.querySelectorAll('.choices .row'));
    return rows.map((r, i) => [
      style('.b' + [2, 1, 3][i]),
      style('.choices .row:nth-child(' + (i + 1) + ') .glyph'),
      getComputedStyle(r).paddingInline,
      getComputedStyle(r).borderRadius,
    ]);
  });
  for (const [floating, option, padding, radius] of visuals) {
    assert.deepEqual(option, floating);
    assert.notEqual(option[2], 'none');
    assert.equal(padding, '16px');
    assert.equal(radius, '0px');
  }
  await next(p);
  await checked(p, 'Clientes', true);
  await checked(p, 'Finanzas', false);
  await sw(p, 'Clientes').click();
  await sw(p, 'Cobros y servicios').click();
  await bt(p, 'Cancelar').click();
  await checked(p, 'Clientes', false);
  await sw(p, 'Cobros y servicios').click();
  await bt(p, 'Mostrar herramientas').click();
  await checked(p, 'Clientes', true);
  await checked(p, 'Finanzas', true);
  await checked(p, 'Cobros y servicios', true);
  await sw(p, 'Clientes').click();
  await bt(p, 'Ocultar').click();
  await checked(p, 'Cobros y servicios', false);
  await sw(p, 'Dominios').click();
  await back(p);
  await p.getByRole('radio', { name: /Profesional/ }).click();
  await next(p);
  await checked(p, 'Clientes', false);
  await checked(p, 'Dominios', true);
  await shot(p, 'herramientas');
  await next(p);
  await shot(p, 'empezar');
  const text = 'Reservar el taller';
  await p.getByLabel('Primera tarea').fill(text);
  await bt(p, 'Crear un proyecto').click();
  await bt(p, 'Cancelar').click();
  await back(p);
  await next(p);
  await p.close();
  p = await fresh(ctx);
  assert.equal(await p.getByLabel('Primera tarea').inputValue(), text);
  assert.equal((await read(p)).options.name, '');
  await p.evaluate((k) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === k) {
        Storage.prototype.setItem = original;
        throw Error('Escritura interrumpida');
      }
      return original.call(this, key, value);
    };
  }, key);
  await p.getByLabel('Primera tarea').press('Enter');
  await p.getByText('Escritura interrumpida').waitFor();
  assert.equal((await read(p, slot)).checklists.length, 0);
  assert.equal((await read(p)).welcome, 'pending');
  await bt(p, 'Reintentar').click();
  await home(p);
  const saved = await read(p);
  assert.equal(saved.welcome, 'completed');
  assert.equal(saved.revision, 2);
  assert.deepEqual(saved.options, {
    name: 'Martina',
    finance: true,
    clients: false,
    billing: false,
    domains: true,
  });
  assert.equal(await read(p, draft), null);
  await p.reload();
  await home(p);
  const doc = await read(p, slot);
  assert.equal(doc.checklists.length, 1);
  assert.equal(doc.checklists[0].name, 'Bandeja de entrada');
  assert.deepEqual(
    doc.checklists[0].loose.map((t) => t.text),
    [text]
  );
  await review(p);
  assert.equal(await p.getByPlaceholder('Tu nombre').inputValue(), 'Martina');
  await p.getByPlaceholder('Tu nombre').fill('Temporal');
  await p.keyboard.press('Escape');
  await p.locator('.welcome-review').waitFor({ state: 'hidden' });
  assert.equal(await p.getByLabel('Nombre del perfil').inputValue(), 'Martina');
  await bt(p, 'Revisar bienvenida').click();
  await next(p);
  await next(p);
  await checked(p, 'Dominios', true);
  await checked(p, 'Asistente Pulso', false);
  await sw(p, 'Finanzas').click();
  await bt(p, 'Ocultar').waitFor();
  await p.keyboard.press('Escape');
  await checked(p, 'Finanzas', true);
  await sw(p, 'Clientes').click();
  await bt(p, 'Usar selección').click();
  assert.deepEqual(await read(p), saved);
  await bt(p, 'Listo').click();
  await p.locator('.profile-form').waitFor({ state: 'hidden' });
  assert.equal((await read(p)).options.clients, true);
  assert.equal((await read(p)).welcome, 'completed');
  await ctx.close();
  console.log(
    'OK · Cuatro pasos, íconos, teclado, dependencias, borrador, reintento, primera tarea y revisión.'
  );
}

async function sizes() {
  const p = await fresh();
  for (const [width, height] of [
    [1360, 800],
    [780, 480],
    [390, 660],
    [360, 520],
  ]) {
    await p.setViewportSize({ width, height });
    for (let i = 0; i < 4; i++) {
      if (i === 0) await p.getByPlaceholder('Tu nombre').fill('A'.repeat(41));
      if (i === 2 && width === 780) await shot(p, 'baja');
      if (i === 1 && width === 390) await shot(p, 'estrecha');
      const ok = await p.evaluate(() => {
        const el = document.querySelector('.welcome .content'),
          bottom = document.querySelector('.welcome .bottom');
        return (
          el.scrollWidth <= el.clientWidth + 1 &&
          bottom.getBoundingClientRect().bottom <= innerHeight &&
          document.documentElement.scrollWidth <= innerWidth &&
          document.getAnimations().filter((a) => a.playState === 'running').length === 0
        );
      });
      assert.ok(ok, [width, height, i].join(' '));
      if (i !== 3) await next(p);
    }
    await back(p);
    await back(p);
    await back(p);
  }
  await bt(p, 'Omitir').click();
  await bt(p, 'Cancelar').click();
  assert.equal((await p.getByPlaceholder('Tu nombre').inputValue()).length, 40);
  await bt(p, 'Omitir').click();
  await bt(p.getByRole('dialog'), 'Omitir').click();
  await home(p);
  const profile = await read(p);
  assert.equal(profile.welcome, 'skipped');
  assert.equal(profile.options.name, '');
  assert.equal(await read(p, draft), null);
  await p.evaluate((k) => {
    const old = JSON.parse(localStorage.getItem(k));
    delete old.welcomeVersion;
    old.welcome = 'pending';
    old.options.name = 'Paula';
    localStorage.setItem(k, JSON.stringify(old));
  }, key);
  await p.reload();
  await home(p);
  assert.equal((await read(p)).options.name, 'Paula');
  assert.equal((await read(p)).welcome, 'skipped');
  await p.context().close();
  console.log('OK · Ventanas bajas, anchos reducidos, movimiento reducido, omisión y actualización.');
}
async function destinations() {
  for (const [action, title] of [
    ['Crear un proyecto', 'Nuevo proyecto'],
    ['Crear mi primera checklist', 'Nueva checklist'],
    ['Ir a Inicio', null],
  ]) {
    const p = await fresh();
    await next(p);
    await p.getByRole('radio', { name: /Profesional/ }).click();
    await next(p);
    await checked(p, 'Clientes', true);
    await sw(p, 'Agentes locales').click();
    await next(p);
    await bt(p, action).click();
    await home(p);
    if (title) {
      await p.getByRole('dialog', { name: title, exact: true }).waitFor();
      await p.keyboard.press('Escape');
    }
    assert.equal((await read(p)).device.agents, true);
    assert.equal((await read(p, slot)).checklists.length, 0);
    assert.equal((await read(p, slot)).projects.length, 0);
    await p.context().close();
  }
  const p = await fresh();
  const original = await read(p);
  await bt(p, 'Restaurar una copia').click();
  assert.ok(await bt(p, 'Confirmar restauración').isDisabled());
  await bt(p, 'Cancelar').click();
  await next(p);
  await next(p);
  await next(p);
  await bt(p, 'Restaurar una copia').click();
  await p.getByRole('checkbox').check();
  await bt(p, 'Confirmar restauración').click();
  await home(p);
  assert.notEqual((await read(p)).generation, original.generation);
  assert.ok((await read(p, slot)).checklists.length);
  assert.equal(await read(p, draft), null);
  await p.context().close();
  console.log('OK · Proyecto, checklist, Inicio y restauración simulada.');
}
async function conflict() {
  const p = await fresh(),
    q = await fresh(p.context());
  await next(p);
  await next(p);
  await next(p);
  await p.getByLabel('Primera tarea').fill('Conservar');
  await bt(q, 'Omitir').click();
  await home(q);
  await p.getByRole('dialog', { name: 'Revisá tu espacio' }).waitFor();
  assert.equal((await read(p)).welcome, 'skipped');
  assert.equal((await read(p, slot)).checklists.length, 0);
  await bt(p, 'Volver a abrir').click();
  await home(p);
  await p.context().close();
  console.log('OK · Segunda ventana sin sobrescritura.');
}
try {
  await toolsAndTask();
  await sizes();
  await destinations();
  await conflict();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
