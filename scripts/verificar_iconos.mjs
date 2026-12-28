// Ejecutar contra la demo aislada. Contextos descartables sin cuentas.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = 'http://127.0.0.1:5174/';
const names = ['Inicio', 'Proyectos', 'Checklists', 'Agenda', 'Finanzas'];
const parts = ['door', 'fold', 'done', 'day', 'card'];
const durations = [220, 240, 250, 200, 240];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const errors = [];
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 820 }, reducedMotion: 'no-preference' });
  p.on('pageerror', error => errors.push(error.message));
  await p.goto(base, { timeout: 90000 });
  const nav = p.locator('.floating-nav-pill');
  const button = name => nav.getByRole('button', { name, exact: true });
  const state = i => button(names[i]).locator('.nav-' + parts[i]).evaluate(el => {
    const css = getComputedStyle(el);
    return [css.transform, css.opacity, css.strokeDashoffset];
  });
  await nav.waitFor();
  await p.getByText('Cargando vencimientos…').waitFor({ state: 'hidden', timeout: 90000 });
  const marker = nav.locator('.floating-nav-marker');
  assert.equal(await marker.evaluate(el => getComputedStyle(el).transitionDuration), '0.18s');
  assert.equal(await nav.locator('svg.nav-glyph[aria-hidden="true"]').count(), 5);
  assert.equal((await nav.boundingBox()).width, 56);
  const rest = await Promise.all(names.map((_, i) => state(i)));
  if (process.env.PROFILE_SCREENSHOTS) {
    await nav.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/navegacion.png' });
  }
  const settle = link => link.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const animations = el.getAnimations({ subtree: true });
    await Promise.allSettled(animations.map(animation => animation.finished));
  });
  for (const [i, name] of names.entries()) {
    const link = button(name);
    const box = await link.boundingBox();
    assert.deepEqual([box.width, box.height], [44, 44]);
    const svg = link.locator('svg');
    assert.equal((await svg.boundingBox()).width, 20);
    assert.equal(await svg.getAttribute('stroke-width'), '1.65');
    await link.hover();
    await link.locator('.floating-nav-tip').waitFor();
    await settle(link);
    assert.notDeepEqual(await state(i), rest[i], name);
    assert.equal(await svg.evaluate(el => getComputedStyle(el).getPropertyValue('--gesture-time').trim()),
      durations[i] + 'ms');
    assert.deepEqual(await link.boundingBox(), box);
    await link.click();
    await nav.locator('[aria-current="page"][aria-label="' + name + '"]').waitFor();
    await p.mouse.move(1050, 10);
    await nav.locator('[data-hovered]').waitFor({ state: 'detached' });
    await settle(link);
    assert.deepEqual(await state(i), rest[i]);
  }
  // Cortar una transición y cambiar la preferencia con el puntero sobre la barra.
  await button('Inicio').hover();
  await button('Agenda').hover();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await settle(nav);
  for (const [i, name] of names.entries()) {
    await button(name).hover();
    assert.deepEqual(await state(i), rest[i]);
    assert.equal(await nav.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  }
  await p.mouse.move(1000, 10);
  await nav.locator('[data-hovered]').waitFor({ state: 'detached' });
  await p.emulateMedia({ forcedColors: 'active' });
  assert.equal(await marker.evaluate(el => getComputedStyle(el).borderTopWidth), '2px');
  assert.ok(await nav.locator('svg.nav-glyph').evaluateAll(icons => icons.every(icon => {
    const css = getComputedStyle(icon);
    return css.stroke !== 'none' && css.visibility === 'visible' && css.opacity === '1';
  })));
  await p.emulateMedia({ forcedColors: 'none', reducedMotion: 'no-preference' });
  // Separar el cambio de preferencias del primer evento de teclado.
  await settle(nav);
  await button('Inicio').focus();
  for (const [i, name] of names.entries()) {
    await p.keyboard.press(i === 0 ? 'Home' : 'ArrowDown');
    await button(name).locator('.floating-nav-tip').waitFor();
    assert.ok(await button(name).evaluate(el => el.matches(':focus-visible')));
    assert.equal(await button(name).locator('svg').evaluate(el => el.getAnimations({ subtree: true }).length), 0, name);
    assert.deepEqual(await state(i), rest[i]);
  }
  await p.keyboard.press('End');
  assert.ok(await button('Buscar o anotar').evaluate(el => el === document.activeElement));
  await p.keyboard.press('Enter');
  await p.locator('.palette-search-row').waitFor({ timeout: 5000 });
  await p.keyboard.press('Escape');
  await p.locator('.floating-profile-button').click();
  await p.locator('.floating-profile-panel:popover-open').waitFor();
  await p.keyboard.press('Escape');
  const fresh = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true });
  fresh.on('pageerror', error => errors.push(error.message));
  await fresh.goto(base + '?perfil-nuevo');
  await fresh.getByRole('button', { name: 'Omitir' }).click();
  const rail = fresh.locator('.floating-nav-pill');
  await rail.waitFor();
  assert.equal(await rail.locator('svg.nav-glyph').count(), 4);
  assert.equal(await rail.getByRole('button', { name: 'Finanzas' }).count(), 0);
  await rail.getByRole('button', { name: 'Agenda' }).tap();
  await rail.locator('[aria-label="Agenda"][aria-current="page"]').waitFor();
  assert.equal(await rail.locator('[data-hovered]').count(), 0);
  assert.deepEqual(errors, []);
  console.log('OK · Cinco gestos, medidas, navegación, teclado, búsqueda, perfil, movimiento reducido y táctil sin Finanzas.');
} finally {
  await browser.close();
}
