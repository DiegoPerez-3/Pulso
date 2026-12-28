// npm.cmd run dev:pulso · Perfil descartable, sin tocar la instalación ni conectar servicios.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const errors = [];
const b = await chromium.launch({ channel: 'msedge', args: ['--mute-audio'] });
const url = 'http://127.0.0.1:5174/';
const ctx = await b.newContext({
  viewport: { width: 1360, height: 800 },
  timezoneId: 'America/Buenos_Aires',
  reducedMotion: 'reduce',
});
const p = await ctx.newPage();
p.setDefaultTimeout(14000);
p.on('pageerror', (e) => errors.push(e.message));
const bt = (name, root = p) => root.getByRole('button', { name, exact: true }),
  nav = (name) => bt(name, p.locator('.floating-nav-pill')).click(),
  text = () => p.locator('body').innerText(),
  wait = async (t = 180) => {
    await p.mouse.move(2, 2);
    await p.waitForTimeout(t);
    await p.evaluate(() => document.fonts.ready);
  };
await p.clock.setFixedTime(new Date('2026-12-26T16:00:00Z'));
const start = async (fresh = true) => {
  await p.goto(url + (fresh ? '?perfil-nuevo' : ''));
  if (fresh) {
    await bt('Continuar').click();
    await bt('Continuar').click();
    for (const name of ['Cobros y servicios', 'Dominios']) {
      await p.getByRole('switch', { name, exact: true }).click();
      if (name === 'Cobros y servicios') await bt('Mostrar herramientas').click();
    }
    await bt('Continuar').click();
    await bt('Ir a Inicio').click();
  }
  await p.locator('.floating-nav-pill').waitFor();
  await wait();
};

const slot = 'personal-workspace.preview.v1';
const workspace = () => p.evaluate((key) => JSON.parse(localStorage.getItem(key)), slot);
const d = p.getByRole('dialog');
const visible = async (value) => p.getByText(value, { exact: true }).first().waitFor();
const shot = async (name) => {
  await wait(240);
  const clipped = await p
    .locator(
      '.ev-state:visible,.ev-notice:visible,.ev-main:visible,.ev-inline:visible,.ev-actions:visible,.ev-bare:visible'
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.left < -1 || r.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1;
        })
        .map((el) => el.className)
    );
  assert.deepEqual(clipped, [], name);
  if (process.env.PROFILE_SCREENSHOTS)
    await p.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/vacio-' + name + '.png' });
};
const cancel = async () => {
  await p.keyboard.press('Escape');
  await d.waitFor({ state: 'hidden' });
};
const readURL = '**/__weekora/finance';
const fail = (route) => route.fulfill({ status: 503, json: { error: 'Prueba de lectura: ruta privada' } });
const openSettings = async () => {
  await p.locator('.floating-profile-button').click();
  await bt('Personalización', p.locator('.floating-profile-panel')).click();
};
async function firstSteps() {
  await start();
  await nav('Proyectos');
  await visible('Tu primer proyecto');
  await shot('projects');
  assert.equal(await p.locator('.ev-main').evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
  for (const width of [780, 390, 360]) {
    await p.setViewportSize({ width, height: width === 780 ? 560 : 690 });
    await shot('projects-' + width);
  }
  await p.setViewportSize({ width: 1360, height: 800 });
  for (const label of ['Nuevo grupo', 'Nuevo proyecto']) {
    await bt(label).click();
    await d.waitFor();
    await cancel();
  }
  await nav('Checklists');
  await visible('Tu primera checklist');
  await shot('lists');
  await bt('Anotar una tarea').click();
  await p.getByPlaceholder('¿Qué tenés que hacer?').fill('Borrador');
  await cancel();
  assert.equal((await workspace()).checklists.length, 0);
  await nav('Proyectos');
  await bt('Nuevo proyecto').click();
  await p.getByLabel('Nombre del proyecto', { exact: true }).fill('Mudanza');
  await bt('Crear proyecto', d).click();
  await d.waitFor({ state: 'hidden' });
  await wait();
  if (!(await p.locator('.project-overview').count()) && (await p.locator('.project-line').count()))
    await p.locator('.project-line').first().click();
  await visible('Tareas y notas del proyecto');
  assert.equal(await p.locator('.overview-progress').count(), 0);
  await shot('detail');
  await nav('Proyectos');
  await search('projects');
  await nav('Checklists');
  await bt('Nueva checklist').click();
  await p.getByLabel('Nombre de la checklist', { exact: true }).fill('Compras del mes');
  await bt('Crear checklist', d).click();
  await d.waitFor({ state: 'hidden' });
  await wait();
  if (await p.locator('.checklist-library-row').count()) await p.locator('.project-line').first().click();
  await p.locator('.ev-editor-note').waitFor();
  assert.equal(await p.locator('.wk-progress').count(), 0);
  await shot('editor');
  await bt('Agregar párrafo').click();
  await p.locator('.ev-editor-note').waitFor({ state: 'hidden' });
  await nav('Checklists');
  await search('lists');
  await p.keyboard.press('Control+k');
  const jump = p.getByLabel('Buscar en Pulso');
  await jump.fill('Vacaciones 2027');
  await bt('Anotar rápido', p.locator('.palette-empty')).click();
  assert.equal(await p.getByPlaceholder('¿Qué tenés que hacer?').inputValue(), 'Vacaciones 2027');
  await cancel();
  console.log('✓ Primeras acciones, editor, cancelación, paleta, búsquedas y foco');
}
async function search(page) {
  const field = p.locator('.search-field input').first();
  await field.fill('Vacaciones');
  await visible('Sin resultados para «Vacaciones»');
  await wait(570);
  await shot('search' + page);
  await bt('Limpiar búsqueda').focus();
  await p.keyboard.press('Enter');
  assert.equal(await field.inputValue(), '');
  assert.ok(await field.evaluate((el) => document.activeElement === el));
}
async function registers() {
  await nav('Agenda');
  await bt('Lista').click();
  await visible('Diciembre sin eventos');
  await shot('listmonth');
  await p.setViewportSize({ width: 390, height: 770 });
  await shot('listmonth-390');
  await p.setViewportSize({ width: 1360, height: 800 });
  assert.equal(await bt('Nuevo aviso').count(), 1);
  await bt('Mes siguiente').click();
  await visible('Enero sin eventos');
  await bt('Nuevo aviso').click();
  await d.waitFor();
  await cancel();
  await visible('Enero sin eventos');
  for (const [name, id] of [
    ['Clientes', 'clients'],
    ['Dominios', 'domains'],
    ['Avisos', 'reminders'],
    ['Suscripciones personales', 'subs'],
  ]) {
    await bt(name, p.locator('.due-register-nav')).click();
    const register = p.locator('.due-register');
    await register.locator('.ev-state').waitFor();
    await shot(id);
    await register.locator('button').click();
    await d.waitFor();
    await cancel();
  }
  console.log('✓ Mes vacío, cambio de año y las cuatro altas de Agenda');
}
async function recovery() {
  await p.evaluate((k) => {
    const ws = JSON.parse(localStorage.getItem(k));
    ws.reminders = [{ id: crypto.randomUUID(), title: 'Retirar las llaves', date: '2026-12-28', note: '' }];
    localStorage.setItem(k, JSON.stringify(ws));
  }, slot);
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await p.route(readURL, async (route) => {
    await gate;
    await fail(route);
  });
  await p.reload();
  await nav('Agenda');
  await bt('Lista').click();
  await visible('Consultando vencimientos…');
  await visible('Retirar las llaves');
  await shot('agloading');
  assert.equal(await p.locator('.due-list .ev-state').count(), 0);
  await nav('Finanzas');
  await visible('Consultando cuentas…');
  await p.locator('.ev-ghosts').waitFor();
  await shot('finloading');
  release();
  await visible('No se pudieron leer las cuentas');
  await shot('finerror');
  await nav('Agenda');
  await bt('Lista').click();
  await visible('Agenda incompleta');
  await visible('Retirar las llaves');
  await shot('agpartial');
  assert.ok(!(await text()).includes('ruta privada'));
  await bt('Mes siguiente').click();
  await visible('Faltan vencimientos por verificar');
  await shot('agerror');
  await bt('Hoy').click();
  await bt('Entregas').click();
  await visible('No hay entregas en diciembre');
  await shot('agendafilter');
  await bt('Ver todo diciembre').click();
  assert.ok(await bt('Todos').evaluate((el) => document.activeElement === el));
  await visible('Retirar las llaves');
  await bt('Clientes', p.locator('.due-register-nav')).click();
  await visible('No se pudieron actualizar los registros');
  assert.equal(await bt('Nuevo cliente').count(), 0);
  await bt('Calendario', p.locator('.due-register-nav')).click();
  await p.unroute(readURL);
  await bt('Volver a intentar').click();
  await p.locator('.ev-notice').first().waitFor({ state: 'hidden' });
  await visible('Retirar las llaves');
  assert.equal((await workspace()).reminders.length, 1);
  console.log('✓ Consulta demorada, fallo total y parcial, filtro local y reintento');
}

async function reports() {
  await nav('Finanzas');
  await bt('Informes').click();
  await visible('Todavía no hay actividad para informar');
  await shot('reports');
  assert.equal(await p.locator('.report-summary').count(), 0);
  await bt('Ver movimientos').click();
  await p.getByLabel('Buscar movimientos').waitFor();
  await p.route(readURL, (r) => (r.request().postDataJSON().analysis ? fail(r) : r.continue()));
  await bt('Informes').click();
  await visible('No se pudo calcular el informe');
  await p.unroute(readURL);
  await bt('Volver a intentar').click();
  await visible('Todavía no hay actividad para informar');
  await p.route(readURL, (r) => fail(r));
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await visible('No se pudieron actualizar las cuentas');
  await bt('Movimientos').waitFor();
  await p.unroute(readURL);
  await bt('Volver a intentar').click();
  await p.locator('.ev-notice.elevated').waitFor({ state: 'hidden' });
  await visible('Todavía no hay actividad para informar');
  // The previous read fails after the next one succeeds. Its error must be ignored.
  let hit, release;
  const pending = new Promise((resolve) => (hit = resolve)),
    gate = new Promise((resolve) => (release = resolve));
  const focus = () => p.evaluate(() => window.dispatchEvent(new Event('focus')));
  const isRead = (r) => r.url().endsWith('/__weekora/finance') && !r.request().postDataJSON().analysis;
  let first = true;
  await p.route(readURL, async (r) => {
    if (!first || r.request().postDataJSON().analysis) return r.continue();
    first = false;
    hit();
    await gate;
    await fail(r);
  });
  await focus();
  await pending;
  const fresh = p.waitForResponse((r) => isRead(r) && r.ok());
  await focus();
  await fresh;
  const old = p.waitForResponse((r) => isRead(r) && r.status() === 503);
  release();
  await old;
  await wait();
  assert.equal(await p.locator('.ev-notice.elevated').count(), 0);
  await p.unroute(readURL);
  console.log('✓ Comparativo vacío, navegación y actualización fallida con datos previos');
}
async function balancedMonth() {
  const profile = await p.evaluate(() => localStorage.getItem('weekora.finance.demo-profile.v1'));
  const rows = ['income', 'expense'].map((kind, i) => ({
    line: i + 2,
    kind,
    paidOn: '2026-12-03',
    description: i ? 'Compra' : 'Ingreso',
    amountCents: 120000,
    category: i ? 'Hogar' : 'Sueldo',
    expectedIds: [],
    allowDuplicate: false,
  }));
  const response = await p.request.post(url + '__weekora/finance', {
    data: {
      profile,
      today: '2026-12-26',
      requestId: crypto.randomUUID(),
      action: {
        type: 'importMovements',
        id: 'example',
        spaceId: 'personal',
        accountId: 'personal:general',
        currency: 'ARS',
        rows,
      },
    },
  });
  assert.ok(response.ok(), (await response.json()).error);
  await p.reload();
  await nav('Finanzas');
  await bt('Informes').click();
  await p.locator('.report-main [data-cents="0"]').first().waitFor();
  assert.equal(await p.locator('.report-details [data-row]').count(), 2);
  const next = p.locator('.finance-period').getByRole('button', { name: /siguiente/i });
  await next.click();
  await visible('Sin actividad fechada en esta selección.');
  await p.locator('.report-summary').waitFor();
  await next.click();
  await visible('Sin actividad en estos períodos');
  assert.equal(await p.locator('.report-summary').count(), 0);
  console.log('✓ Dos movimientos que se compensan, período anterior útil y dos períodos sin operaciones');
}
async function permissions() {
  await nav('Proyectos');
  await openSettings();
  const click = async (name) => {
    await bt(name, d).click();
    await wait();
  };
  await click('Integraciones');
  await d.locator('[data-subpage="google"]').click();
  await d.getByRole('button', { name: /^Google Drive/ }).click();
  await d.locator('.ev-paused').waitFor();
  await shot('paused');
  await click('Carpetas');
  await click('Revocar');
  await click('Confirmar revocación');
  await visible('Todavía no compartiste carpetas');
  await shot('nofolder');
  await click('Agregar carpeta');
  assert.equal(await d.getByRole('checkbox').first().isChecked(), false);
  await click('Memoria');
  await click('Olvidar');
  await shot('nomemory');
  await click('Cuenta');
  await click('Administrar cuenta');
  await click('Desconectar');
  await click('Confirmar desconexión');
  await visible('Usá el chat con tu cuenta');
  await shot('noaccount');
  await click('Integraciones');
  await d.locator('[data-subpage="google"]').click();
  await visible('Conectá tus servicios cuando quieras');
  await shot('noconnect');
  await click('Ir a Cuenta');
  await visible('Usá el chat con tu cuenta');
  await p.keyboard.press('Escape');
  await d.locator('[data-subpage="account"]:focus').waitFor();
  await p.keyboard.press('Escape');
  await d.locator('[data-subpage="google"]:focus').waitFor();
  await cancel();
  console.log('✓ Conexiones ficticias, cuenta, memoria y carpeta sin consentimiento');
}
async function motion() {
  await nav('Agenda');
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await p.evaluate(() => {
    window.stateEntries = [];
    document.addEventListener('animationstart', (e) => {
      if (e.animationName === 'ev-appear') window.stateEntries.push(e.target.className);
    });
  });
  const tab = (name) => bt(name, p.locator('.due-register-nav'));
  await tab('Clientes').click();
  await wait(350);
  assert.deepEqual(await p.evaluate(() => window.stateEntries), ['ev-state small']);
  await tab('Dominios').press('Enter');
  await visible('Tu primer dominio');
  await wait(230);
  assert.equal(await p.evaluate(() => window.stateEntries.length), 1);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await tab('Clientes').click();
  await visible('Tu primer cliente');
  assert.equal(
    await p.locator('.due-register').evaluate((el) => el.getAnimations({ subtree: true }).length),
    0
  );
  console.log('✓ Entrada única con puntero, teclado y movimiento reducido');
}
try {
  await firstSteps();
  await registers();
  await recovery();
  await reports();
  await balancedMonth();
  await motion();
  await permissions();
  assert.deepEqual(errors, []);
} catch (e) {
  console.log((await text()).slice(-420), errors);
  throw e;
} finally {
  await b.close();
}
