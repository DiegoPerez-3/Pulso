import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 820 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(60000);
  const url = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/';
  await page.goto(url);
  const el = (selector) => page.locator(selector);
  const button = (name, parent = page) => parent.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, el('.floating-nav-pill')).click();
  const open = async (name) => {
    await nav('Checklists');
    await el('.project-line').filter({ hasText: name }).click();
    await el('.wk-block textarea').first().waitFor();
  };
  const panel = el('.pf-panel');
  const field = panel.locator('.pa-composer textarea');
  const primary = el('.pa-composer .pf-context');
  const request = async (text) => {
    await field.fill('Agregá una tarea para ' + text);
    await field.press('Enter');
    await panel.locator('.pa-stop').waitFor();
  };
  const confirm = async (text, project, id) => {
    const approve = button('Confirmar', panel);
    await approve.waitFor();
    assert.ok((await panel.locator('.pa-entry:has(.pa-buttons)').last().innerText()).includes(project));
    await approve.click();
    await approve.waitFor({ state: 'hidden' });
    const targets = await page.evaluate((text) => {
      const ws = JSON.parse(localStorage.getItem('personal-workspace.preview.v1'));
      return ws.checklists.filter((c) => c.loose.some((b) => b.text === text)).map((c) => c.projectId);
    }, text);
    assert.deepEqual(targets, [id]);
  };
  await open('Estudio Atlas');
  await el('.pf-device button').click();
  await button('Mostrar como barra lateral').click();
  await request('revisar costos');
  await confirm('revisar costos', 'Estudio Atlas', 'atlas');
  await field.fill('Agregá una tarea para preparar presupuesto');
  await open('Casa Norte');
  assert.match(await field.inputValue(), /preparar presupuesto/);
  assert.match(await panel.locator('.pf-top small').innerText(), /Estudio Atlas/);
  assert.match(await primary.innerText(), /Casa Norte/);
  await request('preparar presupuesto');
  await open('Estudio Atlas');
  await confirm('preparar presupuesto', 'Casa Norte', 'norte');
  assert.match(await primary.innerText(), /Estudio Atlas/);
  await open('Casa Norte');
  assert.match(await primary.innerText(), /Casa Norte/);
  await open('Estudio Atlas');
  await primary.click();
  await page.getByRole('textbox', { name: 'Buscar proyecto o checklist' }).fill('Casa Norte');
  await el('.pa-context-results button').filter({ hasText: 'Casa Norte' }).last().click();
  await nav('Proyectos');
  await open('Estudio Atlas');
  assert.match(await primary.innerText(), /Casa Norte/);
  await request('revisar propuesta');
  await confirm('revisar propuesta', 'Casa Norte', 'norte');
  assert.match(await primary.innerText(), /Estudio Atlas/);
  await nav('Finanzas');
  await page.getByRole('combobox',{name:'Espacio financiero'}).click();
  await page.getByRole('option',{name:'Personal',exact:true}).click();
  assert.match(await primary.innerText(), /Personal/);
  await nav('Agenda');
  assert.doesNotMatch(await primary.innerText(), /Personal|Estudio Atlas|Casa Norte/);
  await nav('Proyectos');
  assert.equal(await primary.innerText(), 'Proyectos');
  await open('Casa Norte');
  await button('Mostrar como flotante').click();
  await open('Estudio Atlas');
  await el('.pf-device button').click();
  assert.match(await primary.innerText(), /Estudio Atlas/);
  await request('verificar cotización');
  await confirm('verificar cotización', 'Estudio Atlas', 'atlas');
  // Simulate the main window publishing a new context without focusing the compact window.
  await page.route('**/pulso.html', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('<body>', `<body>
      <script type="module">
        import '/src/preview/PulsoWebDemo.tsx';
        const ipc = window.__TAURI_INTERNALS__;
        const invoke = ipc.invoke;
        const projects = [{id:'atlas', name:'Estudio Atlas'}, {id:'norte', name:'Casa Norte'}];
        const checklists = projects.map(({id}) => ({id:'list-'+id, name:'Checklist', projectId:id, blockIds:[]}));
        let current = {page:'Editor', checklistId:'list-atlas'};
        window.changeChecklist = () => {
          current = {page:'Editor', checklistId:'list-norte'};
          return invoke('plugin:event|emit', { event:'pulso-context-changed', payload:null });
        };
        ipc.invoke = async (cmd, payload) => {
          if (cmd === 'pulso_api' && payload.action === 'contextIndex') return {current, projects, checklists};
          if (cmd === 'pulso_start') {
            window.sentScreen = payload.screen;
            return;
          }
          return invoke(cmd, payload);
        };
      </script>`);
    await route.fulfill({ response, body });
  });
  await page.goto(new URL('pulso.html', url).href);
  await primary.filter({ hasText: 'Estudio Atlas' }).waitFor();
  await page.evaluate(() => window.changeChecklist());
  await primary.filter({ hasText: 'Casa Norte' }).waitFor();
  const compact = el('.pa-compact textarea');
  await compact.fill('Agregá una tarea para revisar precios');
  await compact.press('Enter');
  await page.waitForFunction(() => window.sentScreen);
  assert.equal(await page.evaluate(() => window.sentScreen.checklistId), 'list-norte');
  assert.deepEqual(errors, []);
  console.log('OK · Cambio de checklist, origen, envío en curso, contexto manual y destino guardado.');
} finally {
  await browser.close();
}
