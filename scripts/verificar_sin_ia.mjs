// Únicamente la demo local. La prueba de SQLite y reinicio está en verificar_sin_ia_windows.py.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const url = 'http://127.0.0.1:5174/';
const browser = await chromium.launch({ channel: 'msedge', args: ['--mute-audio'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1360, height: 800 }, reducedMotion: 'reduce' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
p.setDefaultTimeout(9000);
const button = (name, root = p) => root.getByRole('button', { name, exact: true });
const key = (k) => p.keyboard.press(k);
const tab = (name) => p.getByRole('tab', { name, exact: true }).click();
const field = p.getByRole('combobox', { name: 'Buscar en Pulso' });
const nav = p.locator('.floating-nav-pill');
const shot = async (name) => {
  if (!process.env.PROFILE_SCREENSHOTS) return;
  await p.mouse.move(1, 1);
  await p.waitForTimeout(230);
  await p.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/local-' + name + '.png' });
};
async function checkFocus(input, wrapper) {
  await input.focus();
  await p.waitForTimeout(200);
  const actual = await input.evaluate((el, selector) => {
    const node = selector ? el.closest(selector) : el;
    const s = getComputedStyle(node);
    return {
      gap: parseFloat(s.outlineOffset),
      width: parseFloat(s.outlineWidth),
      inner: selector ? getComputedStyle(el).outlineStyle : 'none',
      color: s.borderTopColor,
      outline: s.outlineColor,
    };
  }, wrapper);
  assert.ok(actual.gap <= 0 && actual.width <= 1, JSON.stringify(actual));
  assert.equal(actual.inner, 'none');
  assert.equal(actual.outline, actual.color);
}
async function change(peer, enabled) {
  await peer.evaluate((enabled) => {
    const k = 'pulso.local-profile.v1',
      profile = JSON.parse(localStorage.getItem(k));
    profile.options.finance = enabled;
    profile.revision++;
    localStorage.setItem(k, JSON.stringify(profile));
  }, enabled);
  await button('Finanzas', nav).waitFor({ state: enabled ? 'visible' : 'hidden' });
}
try {
  await p.goto(url + '?perfil-nuevo');
  await checkFocus(p.getByPlaceholder('Tu nombre'));
  await button('Continuar').click();
  await button('Continuar').click();
  await p.getByRole('switch', { name: 'Finanzas', exact: true }).click();
  await button('Continuar').click();
  await button('Ir a Inicio').click();
  await p.locator('.ph-local').waitFor();
  await p.getByText('Cargando vencimientos…').waitFor({ state: 'hidden', timeout: 60000 });
  const task = p.locator('.ph-capture input');
  await checkFocus(task, '.ph-capture');
  await button('Buscar o anotar', nav).click();
  await field.fill('Mudanza compartida');
  await checkFocus(field, '.palette-search-row');
  await button('Crear nota').click();
  const note = p.locator('.capture-fields textarea');
  assert.equal(await note.inputValue(), 'Mudanza compartida');
  await checkFocus(note);
  await tab('Ir a');
  await field.fill('Otro texto');
  await button('Crear nota').click();
  await button('Conservar').click();
  assert.equal(await note.inputValue(), 'Mudanza compartida');
  await tab('Ingreso');
  const number = p.locator('.capture-fields [inputmode=decimal]');
  const desc = p.locator('.capture-fields input[type=text]').first();
  await desc.fill('Honorarios puntuales');
  await number.fill('159,05');
  await tab('Gasto');
  assert.equal(await number.inputValue(), '');
  await desc.fill('Flete de mudanza');
  await number.fill('120,20');
  const peer = await ctx.newPage();
  await peer.goto(url);
  await peer.locator('.floating-nav-pill').waitFor();
  await change(peer, false);
  assert.equal(await p.getByRole('tab', { name: 'Gasto' }).count(), 0);
  await change(peer, true);
  await tab('Ingreso');
  assert.equal(await number.inputValue(), '159,05');
  await tab('Gasto');
  assert.equal(await desc.inputValue(), 'Flete de mudanza');
  assert.equal(await number.inputValue(), '120,20');
  await button('Guardar', p.locator('.palette-capture')).click();
  await field.waitFor({ state: 'hidden' });
  await p.locator('.palette-backdrop').waitFor({ state: 'hidden' });
  await key('Control+k');
  await field.fill('flete');
  await p.locator('.palette-item').filter({ hasText: 'Flete de mudanza' }).waitFor();
  await change(peer, false);
  await p.locator('.palette-item').filter({ hasText: 'Flete de mudanza' }).waitFor({ state: 'hidden' });
  await change(peer, true);
  await p.locator('.palette-item').filter({ hasText: 'Flete de mudanza' }).waitFor();
  await key('Escape');
  await peer.close();
  console.log('OK · Foco integrado, borradores por tipo y Finanzas oculta durante captura y búsqueda.');

  // Linked, paused and recurring reminders use distinct identities, including homonyms.
  await p.evaluate(() => {
    const k = 'personal-workspace.preview.v1',
      ws = JSON.parse(localStorage.getItem(k));
    const reminder = (title, note) => ({
      id: crypto.randomUUID(),
      date: '2030-05-25',
      repeat: 'monthly',
      title,
      note,
    });
    ws.reminders = [
      reminder('Control mensual', 'Primera serie'),
      reminder('Control mensual', 'Segunda serie'),
    ];
    ws.checklists = [
      {
        id: crypto.randomUUID(),
        name: 'Revisión',
        color: 'ice',
        loose: [],
        sections: [
          {
            id: crypto.randomUUID(),
            title: 'Compras',
            blocks: [
              {
                id: crypto.randomUUID(),
                kind: 'task',
                text: 'Buscar repuestos',
                done: false,
                reminder: reminder('Hablar con taller', 'Ver presupuesto'),
              },
              {
                id: crypto.randomUUID(),
                kind: 'task',
                text: 'Reparar bicicleta',
                done: true,
                reminder: reminder('Aviso suspendido', 'Control de frenos'),
              },
              { id: crypto.randomUUID(), kind: 'task', text: 'Pedir factura', done: false },
            ],
          },
        ],
      },
    ];
    ws.lastChecklist = ws.checklists[0].id;
    localStorage.setItem(k, JSON.stringify(ws));
  });
  await p.reload();
  await p.locator('.ph-undated').waitFor();
  assert.match(await p.locator('.ph-undated').innerText(), /1 tarea sin fecha/);
  await key('Control+k');
  await field.fill('CONTROL   mensual');
  assert.equal(await p.locator('.palette-item').count(), 2);
  await key('ArrowDown');
  const original = await p.locator('.palette-item[data-active]').innerText();
  await key('Enter');
  await p.locator('#reminder-title').waitFor();
  await key('Escape');
  await p.locator('#reminder-title').waitFor({state:'hidden'});
  await key('Control+k');
  await field.waitFor();
  assert.equal(await field.inputValue(),'CONTROL   mensual');
  assert.equal(await p.locator('.palette-item[data-active]').innerText(),original);
  await field.fill('taller');
  await key('Enter');
  await button('Ir a la tarea').click();
  await p.locator('.wk-block textarea:focus').waitFor();
  assert.equal(await p.locator('.wk-block textarea:focus').inputValue(), 'Buscar repuestos');
  await key('Control+k');
  await field.fill('aviso suspendido');
  await p.locator('.palette-item').filter({ hasText: 'Aviso pausado' }).waitFor();
  await key('Escape');
  await button('Inicio', nav).click();
  for (const motion of ['no-preference', 'reduce']) {
    await p.emulateMedia({ reducedMotion: motion });
    for (const width of [320, 390, 780, 1024, 1360]) {
      await p.setViewportSize({ width, height: width === 780 ? 480 : 760 });
      await button('Buscar o anotar', nav).click();
      await tab('Anotar rápido');
      await tab('Nota');
      await checkFocus(note);
      const spill = await p
        .locator('.palette-capture,.capture-fields,.capture-kinds,.palette-modal')
        .evaluateAll((nodes) =>
          nodes.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className)
        );
      assert.deepEqual(spill, [], String(width));
      if (width === 390 && motion === 'reduce') await shot('estrecha');
      await key('Escape');
      await p.locator('.palette-backdrop').waitFor({ state: 'hidden' });
    }
  }
  console.log(
    'OK · Series homónimas, avisos vinculados y pausados, cinco anchos y dos preferencias de movimiento.'
  );
  // Keep the simulated send inside this demo tab. No external request is made.
  await p.evaluate(() => {
    const k = 'pulso.local-profile.v1';
    const profile = JSON.parse(localStorage.getItem(k));
    profile.device.assistant = true;
    profile.revision++;
    localStorage.setItem(k, JSON.stringify(profile));
  });
  await p.reload();
  const chat = p.locator('.pa-home .pa-composer textarea');
  await chat.waitFor();
  await p.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const invoke = api.invoke;
    window.attempts = 0;
    api.invoke = (cmd, ...args) => {
      if (cmd !== 'pulso_start') return invoke.call(api, cmd, ...args);
      window.attempts++;
      return Promise.reject(new Error('No pudimos conectar.'));
    };
  });
  await chat.fill('¿Qué puedo preparar para la mudanza?');
  await button('Enviar mensaje').click();
  await button('Revisar borrador').waitFor();
  await shot('interrupcion');
  await button('Anotar una tarea',p.locator('.pa-home')).click();
  assert.equal(await task.inputValue(),'');
  await task.fill('Comprar cajas');
  await button('Volver al chat').click();
  assert.equal(await chat.inputValue(),'¿Qué puedo preparar para la mudanza?');
  assert.equal(await p.evaluate(() => window.attempts),1);
  await button('Anotar una tarea',p.locator('.pa-home')).click();
  assert.equal(await task.inputValue(),'Comprar cajas');
  console.log('OK · Envío interrumpido sin reenvío automático ni cruce de borradores.');
  assert.deepEqual(errors, []);
} catch (e) {
  console.error((await p.locator('body').innerText()).slice(-650));
  throw e;
} finally {
  await browser.close();
}
