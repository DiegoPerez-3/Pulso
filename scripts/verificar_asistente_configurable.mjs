// Solo demo de Vite. Perfil efímero compartido entre las ventanas de esta prueba.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const url = 'http://127.0.0.1:5174/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const errors = [];
const button = (root, name) => root.getByRole('button', { name, exact: true });
const shot = async (p, name) => {
  if (!process.env.PROFILE_SCREENSHOTS) return;
  await p.mouse.move(1, 1);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/asistente-' + name + '.png' });
};
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 800 }, reducedMotion: 'reduce' });
  ctx.setDefaultTimeout(8000);
  ctx.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)));
  await ctx.addInitScript((id) => {
    if (location.origin !== 'http://127.0.0.1:5174') return;
    const key = 'pulso.local-profile.v1';
    if (localStorage.getItem(key)) return;
    localStorage.setItem('weekora.finance.demo-profile.v1', id);
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        generation: id,
        revision: 1,
        welcome: 'skipped',
        options: { name: '', finance: true, billing: true, clients: true, domains: true },
        device: { assistant: true, agents: false },
      })
    );
  }, randomUUID());
  const p = await ctx.newPage();
  const q = await ctx.newPage();
  await p.goto(url);
  const home = p.locator('.pa-home');
  const field = home.locator('.pa-composer textarea');
  await field.waitFor();
  await p.getByText('Cargando vencimientos…').waitFor({ state: 'hidden', timeout: 60000 });
  await q.goto(url);
  await q.locator('.pa-home').waitFor();
  async function change(options, device = {}) {
    await q.evaluate(
      ({ options, device }) => {
        const key = 'pulso.local-profile.v1';
        const v = JSON.parse(localStorage.getItem(key));
        Object.assign(v.options, options);
        Object.assign(v.device, device);
        v.revision++;
        localStorage.setItem(key, JSON.stringify(v));
      },
      { options, device }
    );
  }
  const nav = (name) => button(p.locator('.floating-nav-pill'), name);
  const palette = p.getByRole('dialog', { name: 'Paleta rápida de Pulso' });
  async function ask(enabled = true) {
    await p.keyboard.press('Control+k');
    const input = palette.getByLabel('Buscar en Pulso');
    await input.fill('Consultar a Pulso');
    const action = palette.getByRole('option').filter({ hasText: 'Consultar a Pulso' });
    if (enabled) await action.click();
    else {
      assert.equal(await action.count(), 0);
      for (const term of ['Dominios', 'Finanzas', 'Agentes']) {
        await input.fill(term);
        assert.equal(await palette.getByRole('option').filter({ hasText: term }).count(), 0);
      }
      await p.keyboard.press('Escape');
    }
    await palette.waitFor({ state: 'hidden' });
  }
  await ask();
  await home.locator('textarea:focus').waitFor();
  const draft = 'Compará los movimientos del mes.';
  await field.fill(draft);
  const picker = p.getByRole('dialog', { name: 'Agregar referencia' });
  await button(home, 'Agregar referencia').click();
  const personal = picker.getByRole('button', { name: /Finanzas · Personal ·/ }).first();
  await personal.waitFor();
  await shot(p, 'referencias');
  await personal.click();
  const chip = home.locator('.pa-extra-screens button');
  const label = await chip.innerText();
  const send = button(home, 'Enviar mensaje');
  assert.equal(await send.isEnabled(), true);
  const basic = { finance: false, clients: false, billing: false, domains: false };
  await change(basic);
  const warning = home.locator('.pa-context-warning');
  await warning.getByText(/Finanzas/).waitFor();
  assert.equal(await field.inputValue(), draft);
  assert.equal(await send.isDisabled(), true);
  await shot(p, 'borrador');
  await button(warning, 'Personalización').click();
  await p.getByRole('textbox', { name: 'Nombre del perfil' }).waitFor();
  await p.keyboard.press('Escape');
  await p.getByRole('dialog', { name: 'Ajustes de Pulso' }).waitFor({ state: 'hidden' });
  await button(home, 'Agregar referencia').click();
  await picker.getByText('Pantallas').waitFor();
  assert.doesNotMatch(await picker.innerText(), /Finanzas ·|Dominios|Clientes|Suscripciones personales/);
  await button(picker, 'Cerrar buscador').click();
  await change({ finance: true });
  await warning.waitFor({ state: 'hidden' });
  assert.equal(await chip.innerText(), label);
  assert.equal(await send.isEnabled(), true);
  await chip.click();
  await change(basic, { assistant: false });
  await p.locator('.ph-capture').waitFor();
  await ask(false);
  await p.locator('.floating-profile-button').click();
  await p.locator('.floating-profile-panel').getByText('Dictado por voz').waitFor();
  await p.keyboard.press('Escape');
  await change({}, { assistant: true });
  await field.waitFor();
  assert.equal(await field.inputValue(), draft);
  await field.fill('');
  // Un contexto automático del panel debe seguir al borrador aunque se desmonte el chat.
  await change({ finance: true });
  await nav('Finanzas').click();
  await ask();
  const floating = p.locator('.pf-panel');
  const selected = floating.locator('.pa-context-line button').first();
  await selected.getByText(/Personal|Empresa/).waitFor();
  const target = await selected.innerText();
  await floating.locator('textarea').fill(draft);
  await change(basic, { assistant: false });
  await p.locator('.ph-capture').waitFor();
  await change({}, { assistant: true });
  await warning.getByText(/Finanzas/).waitFor();
  assert.equal(await field.inputValue(), draft);
  assert.equal(await send.isDisabled(), true);
  await change({ finance: true });
  await warning.waitFor({ state: 'hidden' });
  assert.equal(await home.locator('.pa-context-line button').first().innerText(), target);
  await field.fill('');
  await change(basic);
  await nav('Finanzas').waitFor({ state: 'hidden' });
  console.log('OK · Ctrl + K, dictado, referencias y conservación del borrador entre ventanas.');
  const reference = (id) =>
    p.evaluate(
      (id) =>
        window.__TAURI_INTERNALS__.invoke('pulso_desktop', {
          action: 'workspace',
          value: JSON.stringify({ kind: 'domain', id }),
        }),
      id
    );
  await reference('domain-norte');
  const hidden = p.getByRole('dialog', { name: 'Dominios está oculto' });
  await hidden.getByText('Dominios', { exact: true }).waitFor();
  await shot(p, 'destino');
  await button(hidden, 'Abrir Personalización').click();
  const settings = p.getByRole('dialog', { name: 'Ajustes de Pulso' });
  await settings.getByRole('switch', { name: 'Dominios', exact: true }).click();
  await button(settings, 'Listo').click();
  await button(p, 'Marcar como renovado').waitFor();
  await p.keyboard.press('Escape');
  await reference('dominio-eliminado');
  await p.getByRole('dialog', { name: 'Registro no disponible' }).waitFor();
  await p.keyboard.press('Escape');
  await nav('Agenda').click();
  await ask();
  await p.locator('.pf-panel textarea:focus').waitFor();
  await p.keyboard.press('Escape');
  await nav('Inicio').click();
  console.log('OK · Referencia oculta, reactivación, destino inexistente y acceso flotante.');
  await field.fill('Borrador sin conexión');
  await button(home, 'Ajustes').click();
  for (const name of ['Administrar cuenta', 'Desconectar', 'Confirmar desconexión'])
    await button(settings, name).click();
  await button(settings, 'Iniciar sesión con ChatGPT').waitFor();
  await p.keyboard.press('Escape');
  await settings.waitFor({ state: 'hidden' });
  const local = p.locator('.ph-local');
  const connect = button(local, 'Conectar ChatGPT');
  await connect.waitFor();
  assert.equal(await field.count(), 0);
  await local.locator('input').fill('Tarea sin conexión');
  await shot(p, 'cuenta');
  await connect.click();
  await button(settings, 'Iniciar sesión con ChatGPT').click();
  await button(settings, 'Ir a Cuenta').waitFor();
  await p.keyboard.press('Escape');
  await settings.locator('[data-subpage="chat"]').waitFor();
  await p.keyboard.press('Escape');
  await settings.waitFor({ state: 'hidden' });
  await connect.waitFor({ state: 'hidden' });
  assert.equal(await local.locator('input').inputValue(), 'Tarea sin conexión');
  await button(local, 'Volver al chat').click();
  assert.equal(await field.inputValue(), 'Borrador sin conexión');
  assert.equal(await send.isEnabled(), true);
  await button(home, 'Anotar una tarea').click();
  assert.equal(await local.locator('input').inputValue(), 'Tarea sin conexión');
  await p.reload();
  await field.waitFor();
  assert.equal(await nav('Finanzas').count(), 0);
  assert.deepEqual(errors, []);
  console.log('OK · Cuenta desconectada, recuperación y preferencias al reiniciar la demo.');
} finally {
  await browser.close();
}
