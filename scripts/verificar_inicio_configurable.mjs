// npm.cmd run dev:pulso. This test only uses disposable browser contexts and fictional records.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { randomUUID } from 'node:crypto';

const url = 'http://127.0.0.1:5174/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const workspaceKey = 'personal-workspace.preview.v1';
const localKey = 'pulso.local-profile.v1';
const errors = [];
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
const nav = (p, name) => button(p.locator('.floating-nav-pill'), name);
const lists = (name, n, done, color, projectId) => ({
  id: name,
  name,
  color,
  projectId,
  sections: [],
  loose: Array.from({ length: n }, (_, i) => ({
    id: name + i,
    text: 'Tarea ' + i,
    kind: 'task',
    done: i < done,
  })),
});
const empty = {
  version: 2,
  theme: 'orbital',
  projects: [],
  checklists: [],
  lastProject: '',
  lastChecklist: '',
  groups: [],
  ungroupedCollapsed: false,
  reminders: [],
};
const study = {
  ...empty,
  projects: [
    { id: 'tesis', name: 'Tesis de grado', status: 'En desarrollo', color: 'ice', dueOn: '2026-12-28' },
  ],
  checklists: [lists('Lista de compras', 8, 3, 'mint'), lists('Bibliografía', 6, 4, 'ice', 'tesis')],
  lastChecklist: 'Bibliografía',
  reminders: [{ id: 'examen', title: 'Rendir Historia', date: '2026-12-26', note: 'Aula 4' }],
};
const finance = {
  asOf: '2026-12-26',
  canImport: false,
  initialImport: null,
  customers: [],
  services: [],
  installments: [],
  domains: [],
  subscriptions: [],
  spaces: [{ id: 'personal', name: 'Personal', currency: 'ARS', archived: false }],
  accounts: [],
  categories: [],
  transfers: [],
  monthly: [],
  available: [],
  personalPayments: [],
  incomes: [],
  expenses: [],
  forecasts: [],
  plans: [],
  obligations: [],
  payouts: [],
  budgets: [],
  rules: [],
};
const snapshot = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), workspaceKey);
async function shot(page, name) {
  if (!process.env.PROFILE_SCREENSHOTS) return;
  await page.mouse.move(3, 3);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).map((i) => i.decode().catch(() => {})));
  });
  await page.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/' + name + '.png' });
}
async function open(ws, name = '', data = finance, motion = 'reduce') {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 800 },
    timezoneId: 'America/Buenos_Aires',
    reducedMotion: motion,
  });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-26T16:00:00Z'));
  await page.addInitScript(
    ({ ws, name, id, localKey, workspaceKey }) => {
      if (localStorage.getItem(workspaceKey)) return;
      localStorage.setItem('weekora.finance.demo-profile.v1', id);
      if (!ws) return;
      localStorage.setItem(workspaceKey, JSON.stringify(ws));
      localStorage.setItem(
        localKey,
        JSON.stringify({
          version: 1,
          generation: id,
          revision: 1,
          welcome: 'skipped',
          options: { name, finance: false, domains: false, billing: false, clients: false },
          device: { assistant: false, agents: false },
        })
      );
    },
    { ws, name, id: randomUUID(), localKey, workspaceKey }
  );
  if (ws) await page.route('**/__weekora/finance', (route) => route.fulfill({ json: data }));
  await page.goto(url);
  await page.locator('.ph-companion .pulse-hardware').waitFor();
  await page.getByText('Cargando vencimientos…').waitFor({ state: 'hidden', timeout: 60000 });
  return page;
}
try {
  const p = await open(study, 'Sofía');
  await shot(p, 'inicio-estudio-real');
  await p.setViewportSize({ width: 390, height: 660 });
  await shot(p, 'inicio-estrecho-real');
  await p.setViewportSize({ width: 1360, height: 800 });
  await p.locator('.floating-profile-button').click();
  await shot(p, 'inicio-menu-real');
  await p.keyboard.press('Escape');
  const fresh = await open(empty);
  await shot(fresh, 'inicio-vacio-real');
  const pro = await open();
  await pro.locator('.ph-agents').waitFor();
  await shot(pro, 'inicio-demo-real');
  const task = p.getByRole('textbox', { name: 'Tarea rápida' });
  const select = p.getByRole('combobox', { name: 'Guardar tarea en' });
  await p.getByRole('heading', { name: /Hoy 1/ }).waitFor();
  assert.equal(
    await p.locator('.ph-overview .ph-priorities button strong').first().innerText(),
    'Rendir Historia'
  );
  assert.equal(await p.locator('.ph-resume li').count(), 2);
  assert.equal(await p.locator('.ph-agents,.pa-home').count(), 0);
  assert.equal(await p.locator('.ph-overview').evaluate((el) => getComputedStyle(el).animationName), 'none');
  await button(p, 'Enfocar tarea').click();
  assert.equal(await task.evaluate((el) => el === document.activeElement), true);
  await task.fill('Borrador');
  await task.press('Escape');
  assert.equal(await task.inputValue(), '');
  await select.click();
  await p.getByRole('option', { name: 'Lista de compras' }).click();
  await task.fill('Buscar harina');
  await p.evaluate((k) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === k) {
        Storage.prototype.setItem = original;
        throw Error('Escritura interrumpida');
      }
      return original.call(this, key, value);
    };
  }, workspaceKey);
  await task.press('Enter');
  await p.locator('.ph-capture [role=alert]').waitFor();
  assert.equal(await task.inputValue(), 'Buscar harina');
  assert.equal((await snapshot(p)).checklists[0].loose.length, 8);
  await task.press('Enter');
  await p.waitForFunction(() => document.querySelector('.ph-capture input')?.value === '');
  assert.equal((await snapshot(p)).checklists[0].loose.filter((b) => b.text === 'Buscar harina').length, 1);
  assert.equal((await snapshot(p)).lastChecklist, 'Lista de compras');
  assert.equal(await task.evaluate((el) => el === document.activeElement), true);
  await p.reload();
  await p.locator('.ph-resume strong').first().waitFor();
  assert.equal(await p.locator('.ph-resume strong').first().innerText(), 'Lista de compras');
  await task.fill('Conservar este borrador');
  await p.locator('.ph-resume button').filter({ hasText: 'Bibliografía' }).click();
  await p.locator('.wk-editor').waitFor();
  await p.locator('.wk-editor .wk-back').click();
  assert.ok(
    await p
      .locator('.ph-resume button')
      .filter({ hasText: 'Bibliografía' })
      .evaluate((el) => el === document.activeElement)
  );
  assert.equal(await task.inputValue(), 'Conservar este borrador');
  assert.match(await select.innerText(), /Lista de compras/);
  await button(p, 'Crear aviso').click();
  await p.locator('#reminder-title').fill('Llamar a la facultad');
  await button(p.getByRole('dialog'), 'Crear aviso').click();
  await button(p, /Ver detalle de Llamar a la facultad/).waitFor();
  await nav(p, 'Inicio').focus();
  await p.keyboard.press('End');
  assert.ok(await nav(p, 'Agenda').evaluate((el) => el === document.activeElement));
  await p.keyboard.press('Enter');
  await p.locator('.due-agenda-layout').waitFor();
  await nav(p, 'Inicio').click();
  await p.keyboard.press('Control+k');
  const search = p.getByRole('combobox', { name: 'Buscar en Pulso' });
  await search.fill('Vencimientos');
  await p.getByRole('option', { name: /Agenda/ }).click();
  await p.locator('.due-agenda-layout').waitFor();
  await nav(p, 'Inicio').click();
  assert.equal(await fresh.locator('.ph-band section').count(), 0);
  await fresh.getByRole('heading',{name:'Anotá tu primera tarea'}).waitFor();
  await button(fresh, 'Nueva checklist').click();
  await fresh.getByRole('dialog', { name: 'Nueva checklist' }).waitFor();
  await fresh.keyboard.press('Escape');
  assert.equal((await snapshot(fresh)).checklists.length, 0);
  await pro.locator('.ph-late').click();
  await pro.locator('.ph-customer').first().waitFor();
  await pro.keyboard.press('Escape');
  await pro.locator('.floating-profile-button').click();
  await button(pro.locator('.floating-profile-panel'), 'Personalización').click();
  await pro.getByRole('switch', { name: 'Dominios' }).click();
  await button(pro, 'Ocultar').click();
  await button(pro, 'Listo').click();
  await button(pro, /Ver detalle de casanorte/).click();
  await pro.locator('.ph-origin').waitFor();
  await shot(pro, 'inicio-recuperar-real');
  await button(pro.getByRole('dialog', { name: 'casanorte.com.ar' }), 'Personalización').click();
  await pro.getByRole('switch', { name: 'Dominios' }).click();
  await button(pro, 'Listo').click();
  await pro.locator('.ph-origin').waitFor({ state: 'hidden' });
  await pro.getByRole('dialog', { name: 'casanorte.com.ar' }).waitFor();
  await pro.keyboard.press('Escape');
  await pro.route('**/__weekora/finance', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const base = {
      month: '2026-12',
      spaceId: 'company',
      currency: 'ARS',
      incomeCents: 8123400,
      expenseCents: 25700,
      paymentCents: 0,
    };
    data.monthly = [
      base,
      { ...base, currency: 'USD', incomeCents: 500000 },
      { ...base, spaceId: 'personal', incomeCents: 1000000 },
      { ...base, month: '2026-11', incomeCents: 700000 },
    ];
    await route.fulfill({ response, json: data });
  });
  await pro.reload();
  await pro.locator('.ph-finance summary').click();
  const totals = await pro.locator('.ph-finance b').allTextContents();
  assert.deepEqual(
    totals.map((v) => Number(v.replace(/[^0-9]/g, ''))),
    [81234, 257]
  );
  await button(pro, /Ver resumen/).click();
  await pro.locator('.finance-activity').waitFor();
  assert.match(await pro.locator('.finance-activity').innerText(), /81\.?234/);
  await nav(pro, 'Inicio').click();
  const many = await open(
    {
      ...study,
      reminders: [
        ...study.reminders,
        { id: 'r', title: 'Aviso para hoy', note: '', date: '2026-12-26' },
        { id: 'a', title: 'Aviso anterior', note: '', date: '2026-12-10' },
        { id: 'b', title: 'Llamada', note: '', date: '2026-12-27' },
      ],
    },
    'Nombre de perfil bien largo de 40 letras',
    finance,
    'no-preference'
  );
  for (const [width, height] of [
    [1560, 970],
    [1360, 800],
    [1280, 720],
    [1030, 768],
    [942, 775],
    [920, 720],
    [660, 620],
    [620, 760],
    [390, 660],
    [360, 520],
  ]) {
    await many.setViewportSize({ width, height });
    const metrics = await many.evaluate(() => {
      const main = document.querySelector('.workspace');
      const dock = document.querySelector('.floating-nav-pill').getBoundingClientRect();
      const overlap = Array.from(
        main.querySelectorAll('.ph-band button,.ph-local button,.ph-local input')
      ).some((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width && rect.left < dock.right && rect.bottom > dock.top && rect.top < dock.bottom;
      });
      return { overflow: main.scrollWidth - main.clientWidth, overlap };
    });
    assert.ok(metrics.overflow <= 1 && !metrics.overlap, JSON.stringify({ width, height, metrics }));
  }
  assert.deepEqual(errors, []);
  console.log(
    'OK · Inicio, captura local y reintento, Retomar, avisos, Agenda, navegación, recuperación y tamaños.'
  );
} finally {
  await browser.close();
}
