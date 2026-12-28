// Solo contra la demo aislada. Cada ejecución crea un espacio y un registro financiero ficticios.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { waitForSavedWorkspace } from './profile-controls.mjs';

const baseURL = 'http://127.0.0.1:5174/';
const key = 'personal-workspace.preview.v1',
  profileKey = 'pulso.local-profile.v1',
  profile = randomUUID();
const today = '2026-12-26';
const school = {
  id: 'tesis',
  name: 'Tesis de grado',
  status: 'En curso',
  color: 'ice',
  groupId: 'uni',
  startOn: '2026-08-05',
  dueOn: '2026-12-28',
};
const shop = {
  id: 'atlas',
  name: 'Estudio Atlas',
  status: 'En mantenimiento',
  color: 'ice',
  groupId: 'studio',
  startOn: '2026-08-05',
  dueOn: '2026-11-02',
};
function list(id, name, projectId, total, done, sections, color = 'ice') {
  const tasks = Array.from({ length: total }, (_, i) => ({
    kind: 'task',
    id: id + i,
    done: i < done,
    text: id === 'bib' && i === 4 ? 'Revisar citas del capítulo 2' : 'Tarea ' + (i + 1),
  }));
  const groups = Array.from({ length: sections }, (_, i) => ({
    id: id + 's' + i,
    title: 'Etapa ' + (i + 1),
    blocks: tasks.slice(Math.floor((i * total) / sections), Math.floor(((i + 1) * total) / sections)),
  }));
  const loose = sections ? [] : tasks;
  loose.unshift({
    kind: 'paragraph',
    text: 'Referencia de prueba\nSegunda línea',
    id: id + 'n',
    done: false,
  });
  return { id, name, projectId, color, loose, sections: groups };
}
const seed = {
  version: 2,
  theme: 'orbital',
  projects: [
    school,
    shop,
    { ...shop, id: 'old', name: 'Proyecto anterior', status: 'Pausado', dueOn: undefined },
  ],
  groups: [
    { id: 'uni', name: 'Universidad', collapsed: false },
    { id: 'studio', name: 'Clientes', collapsed: false },
  ],
  checklists: [
    list('bib', 'Bibliografía', 'tesis', 6, 4, 2),
    list('camp', 'Trabajo de campo', 'tesis', 8, 5, 3, 'violet'),
    list('ent', 'Entrega final', 'tesis', 4, 1, 0, 'mint'),
    list('rev', 'Revisión final', 'atlas', 8, 6, 2),
    list('mat', 'Material del cliente', 'atlas', 3, 3, 0, 'mint'),
  ],
  lastProject: 'tesis',
  lastChecklist: 'bib',
  ungroupedCollapsed: false,
  reminders: [],
};
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const page = await browser.newPage({
  baseURL,
  viewport: { width: 1360, height: 800 },
  reducedMotion: 'reduce',
  timezoneId: 'America/Buenos_Aires',
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(15000);
const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = (name) => page.getByRole('dialog', { name, exact: true });
const nav = (name) => button(page.locator('.floating-nav-pill'), name);
const read = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
const row = (name) => page.locator('.project-line').filter({ hasText: name });
const open = async (name) => {
  await nav('Proyectos').click();
  await row(name).click();
  await page.getByRole('heading', { name, exact: true, level: 1 }).waitFor();
};
const options = async (name) => {
  await button(page, 'Opciones del proyecto').click();
  await button(dialog('Opciones del proyecto'), name).click();
};
const choose = async (field, value) => {
  await page.getByRole('combobox', { name: field, exact: true }).click();
  await page.getByRole('option', { name: value, exact: typeof value === 'string' }).click();
};
const ledger = async () => {
  const response = await page.request.post('/__weekora/finance', {
    data: { profile, today },
    timeout: 180000,
  });
  assert.ok(response.ok());
  return response.json();
};
async function shot(name) {
  if (!process.env.PROFILE_SCREENSHOTS) return;
  await page.locator('.save-feedback').waitFor({ state: 'hidden' });
  await page.mouse.move(3, 3);
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.querySelector('.workspace').scrollTop = 0;
  });
  await page.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/proyecto-' + name + '-real.png' });
}
async function layout() {
  for (const [width, height] of [
    [1360, 800],
    [1024, 720],
    [820, 710],
    [620, 760],
    [390, 670],
    [360, 520],
  ]) {
    await page.setViewportSize({ width, height });
    const over = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.workspace, .overview-content, .overview-row, .overview-details, .overview-actions,.project-work'
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.className, e.scrollWidth, e.clientWidth])
    );
    assert.deepEqual(over, [], 'Desborde en ' + width + ' px ' + JSON.stringify(over));
  }
  await page.setViewportSize({ width: 1360, height: 800 });
}
async function editStatus(value) {
  await button(page, 'Editar proyecto').click();
  await choose('Estado', value);
  await button(dialog('Editar proyecto'), 'Guardar cambios').click();
  await dialog('Editar proyecto').waitFor({ state: 'hidden' });
  assert.equal((await read()).projects.find((p) => p.id === 'tesis').status, value);
}
async function profileOptions(changes) {
  await waitForSavedWorkspace(page);
  await page.evaluate(
    ({ profileKey, changes }) => {
      const p = JSON.parse(localStorage.getItem(profileKey));
      Object.assign(p.options, changes);
      p.revision++;
      localStorage.setItem(profileKey, JSON.stringify(p));
    },
    { profileKey, changes }
  );
  await page.reload();
  await page.locator('.ph-companion').waitFor();
  await page.getByText('Cargando vencimientos…').waitFor({ state: 'hidden' });
}
try {
  await page.clock.setFixedTime(new Date(today + 'T15:00:00Z'));
  await page.addInitScript(
    ({ key, profileKey, seed, profile }) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, JSON.stringify(seed));
      localStorage.setItem('weekora.finance.demo-profile.v1', profile);
      localStorage.setItem(
        profileKey,
        JSON.stringify({
          version: 1,
          generation: profile,
          revision: 1,
          welcome: 'skipped',
          device: { assistant: false, agents: false },
          options: { name: 'Sofía', finance: false, domains: false, billing: false, clients: false },
        })
      );
    },
    { key, profileKey, seed, profile }
  );
  await ledger();
  await page.goto('/');
  await open(school.name);
  await page.getByRole('progressbar', { name: 'Tareas completadas' }).waitFor();
  assert.equal(await page.locator('.overview-track').getAttribute('aria-valuenow'), '56');
  assert.equal(await page.locator('.project-finance,.overview-details .overview-section').count(), 0);
  assert.equal(
    await page.locator('.overview-track > span').evaluate((el) => getComputedStyle(el).transitionDuration),
    '0s'
  );
  await shot('tesis');
  await page.setViewportSize({ width: 620, height: 760 });
  await shot('estrecho');
  assert.ok(
    await page.locator('.overview-details').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)
  );
  await layout();
  await button(page, 'Opciones del proyecto').click();
  assert.doesNotMatch(await dialog('Opciones del proyecto').innerText(), /cliente|dominio|económico/);
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    () => document.activeElement.getAttribute('aria-label') === 'Opciones del proyecto'
  );
  await page.locator('.overview-next button').click();
  await page.waitForFunction(() => document.activeElement.id === 'text-bib4');
  await page.locator('.wk-editor .wk-back').click();
  await page.waitForFunction(() => document.activeElement.closest('.overview-next') !== null);
  for (const status of [
    'Planificado',
    'En pausa',
    'Finalizado',
    'En desarrollo',
    'En mantenimiento',
    'Pausado',
    'En curso',
  ])
    await editStatus(status);
  assert.equal((await read()).projects[0].deliveredOn, undefined);
  await profileOptions({ finance: true, billing: true, clients: true, domains: true });
  await open(school.name);
  assert.equal(await page.locator('.project-finance,.overview-details .overview-section').count(), 0);
  await options('Añadir resumen económico');
  await page.locator('.project-finance').waitFor();
  await open(shop.name);
  await options('Asociar cliente');
  await choose('Cómo asociar cliente', 'Traer un servicio y su historial');
  await choose('Servicio sin proyecto', /Casa Norte/);
  await button(dialog('Asociar cliente'), 'Asociar cliente').click();
  await dialog('Asociar cliente').waitFor({ state: 'hidden' });
  await options('Asociar dominio');
  await choose('Dominio del proyecto', /estudioatlas/);
  await button(dialog('Asociar dominio'), 'Asociar dominio').click();
  await dialog('Asociar dominio').waitFor({ state: 'hidden' });
  await button(page, 'Definir presupuesto').click();
  await dialog('Presupuesto acordado').getByLabel('Importe (ARS)').fill('240000');
  await button(dialog('Presupuesto acordado'), 'Guardar').click();
  await dialog('Presupuesto acordado').waitFor({ state: 'hidden' });
  await page
    .locator('.overview-figures')
    .getByText(/240\.000/)
    .waitFor();
  const figures = await page
    .locator('.overview-figures strong')
    .evaluateAll((nodes) => nodes.map((n) => Number(n.dataset.cents)));
  const linked = await ledger();
  const due = linked.installments.filter(
    (i) =>
      linked.services.some((s) => s.id === i.serviceId && s.projectId === shop.id) &&
      !i.incomeId &&
      i.dueDate <= today
  );
  assert.deepEqual(figures, [24000000, 5000000, due.reduce((n, i) => n + i.remainingCents, 0)]);
  await shot('comercial');
  await layout();
  await options('Duplicar proyecto');
  await shot('duplicar');
  await page.keyboard.press('Escape');
  await dialog('Duplicar proyecto').waitFor({ state: 'hidden' });
  assert.equal((await read()).projects.length, 3);
  await button(page, 'Marcar como entregado').click();
  await button(dialog('Marcar proyecto como entregado'), 'Confirmar entrega').click();
  await button(page, 'Reabrir entrega').waitFor();
  const original = await read();
  const financial = await ledger();
  const originalProject = original.projects.find((p) => p.id === shop.id);
  assert.equal(originalProject.status, shop.status);
  assert.equal(originalProject.deliveredOn, today);
  await options('Archivar proyecto');
  await button(dialog('Archivar proyecto'), 'Archivar').click();
  await button(page, /Archivado · Recuperar/).waitFor();
  await page.waitForFunction(
    () => document.activeElement.getAttribute('aria-label') === 'Opciones del proyecto'
  );
  assert.deepEqual((await ledger()).installments, financial.installments);
  await waitForSavedWorkspace(page);
  await page.reload();
  await nav('Proyectos').click();
  await button(page, /Archivados · 1/).waitFor();
  assert.equal(await row(shop.name).count(), 0);
  await button(page, /Archivados · 1/).click();
  await row(shop.name).click();
  await button(page, 'Reabrir entrega').waitFor();
  assert.deepEqual(
    (await read()).projects.find((p) => p.id === shop.id),
    { ...originalProject, archived: true }
  );
  await button(page, /Archivado · Recuperar/).click();
  await button(dialog('Recuperar proyecto'), 'Recuperar').click();
  await dialog('Recuperar proyecto').waitFor({ state: 'hidden' });
  assert.deepEqual(
    (await read()).projects.find((p) => p.id === shop.id),
    originalProject
  );
  await options('Duplicar proyecto');
  const copyDialog = dialog('Duplicar proyecto');
  assert.equal(await copyDialog.getByLabel(/^Inicio/).inputValue(), '');
  assert.equal(await copyDialog.getByLabel(/^Entrega/).inputValue(), '');
  await copyDialog.getByLabel('Nombre del proyecto').fill('Atlas nuevo');
  await page.evaluate((k) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === k) {
        Storage.prototype.setItem = set;
        throw Error('Interrupción de prueba');
      }
      return set.call(this, key, value);
    };
  }, key);
  await button(copyDialog, 'Crear copia').click();
  await button(copyDialog, 'Reintentar').waitFor();
  assert.equal((await read()).projects.length, 3);
  await button(copyDialog, 'Reintentar').click();
  await page.getByRole('heading', { name: 'Atlas nuevo', exact: true }).waitFor();
  const after = await read();
  const copy = after.projects.find((p) => p.name === 'Atlas nuevo');
  assert.equal(after.projects.length, 4);
  assert.deepEqual(copy, {
    id: copy.id,
    name: 'Atlas nuevo',
    status: 'Planificado',
    groupId: shop.groupId,
    color: shop.color,
  });
  assert.notEqual(copy.id, shop.id);
  assert.deepEqual(after.checklists.slice(0, 5), original.checklists);
  const copied = after.checklists.filter((l) => l.projectId === copy.id);
  assert.equal(copied.length, 2);
  const allIds = after.checklists.flatMap((l) => [
    l.id,
    ...l.loose.map((b) => b.id),
    ...l.sections.flatMap((s) => [s.id, ...s.blocks.map((b) => b.id)]),
  ]);
  assert.equal(allIds.length, new Set(allIds).size);
  const withoutIds = (v) =>
    JSON.parse(
      JSON.stringify(v, (k, v) => (k === 'id' || k === 'projectId' ? undefined : k === 'done' ? false : v))
    );
  assert.deepEqual(
    withoutIds(copied),
    withoutIds(original.checklists.filter((l) => l.projectId === shop.id))
  );
  for (const list of copied)
    assert.ok([...list.loose, ...list.sections.flatMap((s) => s.blocks)].every((b) => !b.done));
  assert.equal(await page.locator('.project-finance,.overview-details .overview-section').count(), 0);
  await options('Duplicar proyecto');
  await copyDialog.getByRole('checkbox').uncheck();
  await button(copyDialog, 'Crear copia').click();
  await copyDialog.waitFor({ state: 'hidden' });
  assert.equal((await read()).checklists.length, 7);
  assert.equal((await read()).projects.length, 5);
  const saved = await ledger();
  for (const k of ['budgets', 'services', 'incomes', 'expenses', 'obligations', 'installments', 'domains'])
    assert.deepEqual(saved[k], financial[k], k);
  await profileOptions({ billing: false, finance: false, domains: false });
  await open(shop.name);
  await page.locator('.overview-row').filter({ hasText: 'Casa Norte' }).waitFor();
  assert.equal(await page.locator('.project-finance').count(), 0);
  assert.doesNotMatch(
    await page.locator('.overview-details').innerText(),
    /\$|Mensual|dominio|estudioatlas/i
  );
  await open(school.name);
  await options('Asociar cliente');
  const client = dialog('Asociar cliente');
  if (await client.getByRole('combobox', { name: 'Cómo asociar cliente' }).count())
    await choose('Cómo asociar cliente', 'Asociar un cliente');
  await client.getByLabel('Nombre del cliente').fill('Contacto sin cobro');
  assert.equal(await client.getByRole('combobox', { name: 'Modalidad del servicio' }).count(), 0);
  await button(client, 'Asociar cliente').click();
  await client.waitFor({ state: 'hidden' });
  const withContact = await ledger();
  assert.equal(withContact.services.find((s) => s.projectId === school.id).mode, 'none');
  assert.deepEqual(withContact.installments, financial.installments);
  assert.deepEqual(withContact.incomes, financial.incomes);
  await profileOptions({ billing: true, finance: true, domains: true });
  await open(school.name);
  await page.locator('.overview-row').filter({ hasText: 'Contacto sin cobro' }).waitFor();
  assert.equal(await page.locator('.project-finance').count(), 0);
  await open(shop.name);
  await page
    .locator('.overview-figures')
    .getByText(/240\.000/)
    .waitFor();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('.overview-back').click();
  await choose('Filtrar por estado', 'En mantenimiento');
  assert.equal(await page.locator('.project-line').count(), 1);
  await row(shop.name).click();
  await button(page, 'Reabrir entrega').waitFor();
  await button(page, 'Editar proyecto').click();
  const edit = dialog('Editar proyecto');
  await edit.getByLabel(/^Entrega/).fill('');
  await button(edit, 'Guardar cambios').click();
  await edit.waitFor({ state: 'hidden' });
  assert.equal((await read()).projects.find((p) => p.id === shop.id).deliveredOn, today);
  await button(page, 'Reabrir entrega').click();
  await page.waitForFunction(
    () => document.activeElement.getAttribute('aria-label') === 'Opciones del proyecto'
  );
  await nav('Proyectos').click();
  await button(page.getByRole('main'), 'Nuevo proyecto').click();
  const create = dialog('Nuevo proyecto');
  assert.match(await create.getByRole('combobox', { name: 'Estado' }).innerText(), /En curso/);
  await create.getByRole('combobox', { name: 'Grupo' }).click();
  assert.equal(await page.getByRole('option', { name: /Programas|Landings/ }).count(), 0);
  await page.keyboard.press('Escape');
  await button(create, 'Cancelar').click();
  await create.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log(
    'OK · Tesis y trabajo comercial, siete estados, entrega, archivo, copia sin duplicados, historial, perfiles y seis tamaños.'
  );
} catch (error) {
  console.error((await page.locator('body').innerText()).slice(-530));
  throw error;
} finally {
  await browser.close();
}
