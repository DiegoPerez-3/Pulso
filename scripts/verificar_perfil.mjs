// Ejecutar con npm.cmd run dev:pulso. Todos los contextos son descartables.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const url = 'http://127.0.0.1:5174/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const key = 'pulso.local-profile.v1';
const slot = 'personal-workspace.preview.v1';
const errors = [];
const button = (root, name) => root.getByRole('button', { name, exact: true });
const nav = (p, name) => button(p.locator('.floating-nav-pill'), name);
const dialog = (p) => p.getByRole('dialog', { name: 'Ajustes de Pulso', exact: true });
const sw = (p, name) => p.getByRole('switch', { name, exact: true });
const field = (p) => p.getByRole('textbox', { name: 'Nombre del perfil' });
const saved = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
const shot = async (p, name) => {
  if (!process.env.PROFILE_SCREENSHOTS) return;
  await p.mouse.move(2, 2);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/' + name + '.png' });
};
async function open(p) {
  await p.locator('.floating-profile-button').click();
  await button(p.locator('.floating-profile-panel'), 'Personalización').click();
  await field(p).waitFor();
}
async function done(p) {
  await button(dialog(p), 'Listo').click();
  await dialog(p).waitFor({ state: 'hidden' });
}
async function page(context, query = '') {
  const p = await context.newPage();
  p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-26T16:00:00Z'));
  await p.goto(url + query);
  if(query==='?perfil-nuevo')await button(p,'Omitir').click();
  await p.locator('.floating-nav-pill').waitFor();
  await p.getByText('Cargando vencimientos…').waitFor({ state: 'hidden', timeout: 60000 });
  return p;
}
try {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 800 },
    reducedMotion: 'reduce',
  });
  await context.addInitScript(
    (id) => localStorage.setItem('weekora.finance.demo-profile.v1', id),
    randomUUID()
  );
  const p = await page(context);
  const original = await p.evaluate((k) => localStorage.getItem(k), slot);
  assert.equal((await saved(p)).welcome, 'skipped');
  await open(p);
  await field(p).fill('Descartar');
  await p.keyboard.press('Escape');
  await dialog(p).waitFor({ state: 'hidden' });
  assert.equal((await saved(p)).options.name, '');
  await open(p);
  await field(p).fill('  Martina  ');
  await sw(p, 'Agentes locales').press('Space');
  await dialog(p).getByRole('heading', { name: 'Personalización', exact: true }).click();
  await shot(p, 'ajustes-perfil');
  await sw(p, 'Finanzas').click();
  await p.getByRole('heading', { name: '¿Ocultar Finanzas?' }).waitFor();
  assert.match(await p.locator('.profile-confirm').innerText(), /vencimientos? hasta hoy/);
  await shot(p, 'confirmar-perfil');
  await button(p, 'Cancelar').click();
  assert.equal(await sw(p, 'Finanzas').getAttribute('aria-checked'), 'true');
  await sw(p, 'Finanzas').click();
  await button(p, 'Ocultar').click();
  assert.equal(await sw(p, 'Cobros y servicios').getAttribute('aria-checked'), 'false');
  await done(p);
  await button(p, 'Perfil de Martina').waitFor();
  assert.equal(await nav(p, 'Finanzas').count(), 0);
  assert.equal(await p.getByText('Agentes locales · Demo').count(), 0);
  await p.reload();
  await button(p, 'Perfil de Martina').waitFor();
  assert.equal(await p.locator('.floating-profile-button strong').innerText(), 'M');
  assert.equal(await nav(p, 'Finanzas').count(), 0);
  await nav(p, 'Agenda').click();
  await button(p, 'Clientes').waitFor();
  await button(p.getByRole('group', { name: 'Secciones de vencimientos' }), 'Dominios').click();
  await p.locator('.due-register').getByText('casanorte.com.ar', { exact: true }).first().waitFor();
  await nav(p, 'Inicio').click();
  await p.locator('.ph-late').click();
  await p.locator('.ph-customer').filter({hasText:'Casa Norte'}).first().waitFor();
  await p.keyboard.press('Escape');
  await open(p);
  await sw(p, 'Cobros y servicios').click();
  await button(p, 'Mostrar herramientas').click();
  assert.equal(await sw(p, 'Finanzas').getAttribute('aria-checked'), 'true');
  await done(p);
  await nav(p, 'Finanzas').waitFor();
  assert.equal(await p.evaluate((k) => localStorage.getItem(k), slot), original);
  const q = await page(context);
  await open(q);
  await field(q).fill('Sofía');
  await open(p);
  await sw(p, 'Dominios').click();
  await button(p, 'Ocultar').click();
  await done(p);
  await button(q, 'Recuperar borrador').click();
  assert.equal(await sw(q, 'Dominios').getAttribute('aria-checked'), 'false');
  assert.equal(await field(q).inputValue(), 'Sofía');
  await done(q);
  await button(p, 'Perfil de Sofía').waitFor();
  await open(p);
  await field(p).fill('Paula');
  await p.evaluate((k) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === k) {
        Storage.prototype.setItem = original;
        throw Error('Escritura de prueba interrumpida');
      }
      return original.call(this, name, value);
    };
  }, key);
  await button(dialog(p), 'Listo').click();
  await p.getByText(/Escritura de prueba interrumpida/).waitFor();
  assert.equal((await saved(p)).options.name, 'Sofía');
  assert.equal(await field(p).inputValue(), 'Paula');
  await done(p);
  await button(q, 'Perfil de Paula').waitFor();
  const draft = q.locator('.pa-composer textarea');
  await q.locator('.pa-composer button[aria-label="Adjuntar archivos"]:enabled').waitFor();
  await draft.fill('Revisar mañana');
  await p.setViewportSize({ width: 620, height: 760 });
  await open(p);
  await shot(p, 'perfil-estrecho');
  await p.setViewportSize({ width: 390, height: 660 });
  assert.equal(await dialog(p).evaluate((d) => d.scrollWidth <= d.clientWidth + 1), true);
  await sw(p, 'Asistente Pulso').click();
  await done(p);
  await p.locator('.ph-local').waitFor();
  assert.equal(await p.locator('.pa-home').count(), 0);
  await q.locator('.ph-local').waitFor();
  await p.reload();
  await p.getByText('Hola, Paula').waitFor();
  await open(p);
  await sw(p, 'Asistente Pulso').click();
  await done(p);
  await p.locator('.pa-home').waitFor();
  await q.locator('.pa-composer button[aria-label="Adjuntar archivos"]:enabled').waitFor();
  assert.equal(await draft.inputValue(), 'Revisar mañana');

  await nav(q, 'Finanzas').click();
  await button(q, 'Registrar').click();
  const description = q.getByRole('dialog').getByLabel('Descripción', { exact: true });
  await description.fill('Borrador de gasto');
  await open(p);
  await field(p).fill('Lucía');
  await sw(p, 'Finanzas').click();
  await button(p, 'Ocultar').click();
  await done(p);
  await q.locator('.floating-profile-button[aria-label="Perfil de Lucía"]').waitFor();
  assert.equal(await description.inputValue(), 'Borrador de gasto');
  await q.keyboard.press('Escape');
  await q.locator('.floating-nav-pill [aria-label="Inicio"][aria-current="page"]').waitFor();
  assert.equal(await nav(q, 'Finanzas').count(), 0);
  assert.equal(await draft.inputValue(), 'Revisar mañana');

  const fresh = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const r = await page(fresh, '?perfil-nuevo');
  const initial = await saved(r);
  assert.equal(initial.welcome, 'skipped');
  assert.deepEqual(initial.device, { assistant: false, agents: false });
  assert.equal(await r.locator('.floating-nav-link').count(), 4);
  await r.getByRole('heading',{name:'Anotá tu primera tarea'}).waitFor();
  await nav(r, 'Agenda').click();
  assert.equal(await button(r, 'Clientes').count(), 0);
  assert.equal(
    await button(r.getByRole('group', { name: 'Secciones de vencimientos' }), 'Dominios').count(),
    0
  );
  await open(r);
  await field(r).fill('Ana');
  await sw(r, 'Clientes').click();
  await done(r);
  await button(r, 'Clientes').click();
  await button(r, 'Nuevo cliente').click();
  assert.equal(await r.getByText('Servicio inicial', { exact: true }).count(), 0);
  await r.keyboard.press('Escape');
  await r.reload();
  await button(r, 'Perfil de Ana').waitFor();
  assert.equal((await saved(r)).options.finance, false);
  const valid = await saved(r);
  await r.evaluate(
    ([k, profile]) => localStorage.setItem(k, JSON.stringify({ ...profile, version: 99 })),
    [key, valid]
  );
  await r.reload();
  await r.getByRole('alert').filter({hasText:'validar el perfil'}).waitFor();
  assert.equal((await saved(r)).version, 99);
  await r.evaluate(([k, profile]) => localStorage.setItem(k, JSON.stringify(profile)), [key, valid]);
  await button(r, 'Volver a intentar').click();
  await open(r);
  await field(r).waitFor();
  assert.equal(await field(r).inputValue(), 'Ana');
  await field(r).fill('   ');
  await done(r);
  await button(r, 'Mi perfil').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'OK · Perfil, nombre, opciones, pendientes, dos ventanas, reintentos, recarga y ancho reducido.'
  );
} finally {
  await browser.close();
}
