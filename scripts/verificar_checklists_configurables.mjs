// Demo web en 5174. Ninguna página comparte el almacenamiento del usuario.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { waitForSavedWorkspace } from './profile-controls.mjs';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const key = 'personal-workspace.preview.v1';
const blank = {
  theme: 'orbital',
  version: 2,
  groups: [],
  ungroupedCollapsed: false,
  projects: [],
  checklists: [],
  lastProject: '',
  lastChecklist: '',
  reminders: [],
};
const today = '2026-12-26';
const finance = {
  asOf: today,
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
const errors = [];
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
let p;
const nav = (name) => button(p.locator('.floating-nav-pill'), name);
const dialog = (name) => p.getByRole('dialog', { name, exact: true });
const command = () => dialog('Paleta rápida de Pulso');
const documentData = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
const block = (id) => p.locator('[data-block-id="' + id + '"]');
const focus = async (id) => p.waitForFunction((id) => document.activeElement.id === id, id);
const choose = async (label, option) => {
  await p.getByRole('combobox', { name: label, exact: true }).click();
  await p.getByRole('option', { name: option, exact: true }).click();
};
async function shot(name) {
  if (!process.env.PROFILE_SCREENSHOTS) return;
  await p.locator('.save-feedback').waitFor({ state: 'hidden' });
  await p.mouse.move(2, 2);
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).map((i) => i.decode().catch(() => {})));
  });
  await p.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/listas-' + name + '-real.png' });
}
async function open(data) {
  p = await browser.newPage({
    reducedMotion: 'reduce',
    viewport: { width: 1360, height: 800 },
    timezoneId: 'America/Buenos_Aires',
  });
  p.setDefaultTimeout(11000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.clock.setFixedTime(new Date(today + 'T15:00:00Z'));
  await p.addInitScript(
    ({ key, data, id }) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, JSON.stringify(data));
      localStorage.setItem('weekora.finance.demo-profile.v1', id);
      localStorage.setItem(
        'pulso.local-profile.v1',
        JSON.stringify({
          version: 1,
          generation: id,
          revision: 1,
          welcome: 'skipped',
          options: { name: '', finance: false, billing: false, clients: false, domains: false },
          device: { assistant: false, agents: false },
        })
      );
    },
    { key, data, id: randomUUID() }
  );
  await p.route('**/__weekora/finance', (route) => route.fulfill({ json: finance }));
  await p.goto('http://127.0.0.1:5174/');
  await p.locator('.ph-capture').waitFor();
  await p.getByText('Cargando vencimientos…').waitFor({ state: 'hidden' });
}
async function failOnce() {
  await p.evaluate((k) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === k) {
        Storage.prototype.setItem = original;
        throw new Error('Interrupción simulada');
      }
      return original.call(this, key, value);
    };
  }, key);
}
async function first(palette) {
  await open(blank);
  if (!palette) await shot('inicio');
  const message = 'Comprar cajas';
  async function start() {
    if (palette) {
      await p.keyboard.press('Control+k');
      await command()
        .getByRole('option', { name: /Anotar tarea rápida/ })
        .click();
    }
    const input = palette
      ? command().getByRole('textbox', { name: 'Tarea', exact: true })
      : p.locator('.ph-capture input');
    await input.fill(message);
    return input;
  }
  let input = await start();
  if (palette) await shot('captura');
  await input.press('Escape');
  if (palette) await command().waitFor({ state: 'hidden' });
  else assert.equal(await input.inputValue(), '');
  assert.deepEqual(await documentData(), blank);
  input = await start();
  await failOnce();
  await input.press('Enter');
  await p.getByRole('alert').filter({ hasText: 'Interrupción simulada' }).waitFor();
  assert.equal(await input.inputValue(), message);
  assert.deepEqual(await documentData(), blank);
  if (palette) await button(command(), 'Guardar').click();
  else await input.press('Enter');
  await p.locator('.ph-resume strong').waitFor();
  const once = await documentData();
  assert.equal(once.checklists.length, 1);
  const inbox = once.checklists[0];
  assert.equal(inbox.projectId, undefined);
  assert.equal(inbox.name, 'Bandeja de entrada');
  assert.equal(inbox.id, once.lastChecklist);
  assert.deepEqual(
    inbox.loose.map((b) => b.text),
    [message]
  );
  await p.reload();
  await p.locator('.ph-capture input').fill('Pedir presupuesto');
  await button(p, 'Guardar tarea').click();
  await p.waitForFunction(() => document.querySelector('.ph-capture input')?.value === '');
  const after = await documentData();
  assert.equal(after.checklists.length, 1);
  assert.deepEqual(
    after.checklists[0].loose.map((b) => b.text),
    [message, 'Pedir presupuesto']
  );
  await p.close();
}
const projects = ['Tesis de grado', 'Club de lectura'].map((name, i) => ({
  id: 'p' + i,
  name,
  color: 'ice',
  status: 'En curso',
}));
const lists = projects.map((project, i) => ({
  id: 'lista' + i,
  name: 'Bibliografía',
  projectId: project.id,
  color: i ? 'mint' : 'ice',
  loose: [
    { id: 'note' + i, kind: 'paragraph', text: 'Notas de investigación\nCapítulo 2 · Año 2026', done: false },
  ],
  sections: [
    {
      id: 's' + i,
      title: 'Lecturas pendientes',
      blocks: [
        { id: 'book' + i, kind: 'task', text: 'Revisar citas del capítulo 2', done: false },
        { id: 'end' + i, kind: 'task', text: 'Buscar edición original', done: true },
      ],
    },
    { id: 'review' + i, title: 'Revisión final', blocks: [] },
  ],
}));
const fixture = { ...blank, projects, checklists: lists, lastProject: 'p0', lastChecklist: 'lista0' };
const showMenu = async (id) => {
  await block(id).locator('.wk-options').click();
  await p.locator('.wk-menu').waitFor();
};
const goBack = async () => {
  await p.locator('.wk-editor .wk-back').click();
};
const search = async (q) => {
  await p.keyboard.press('Control+k');
  await command().getByRole('combobox', { name: 'Buscar en Pulso' }).fill(q);
};
const readBlock = async () => {
  await waitForSavedWorkspace(p);
  const l = (await documentData()).checklists[1];
  return [...l.loose, ...l.sections.flatMap((s) => s.blocks)].find((b) => b.id === 'book1');
};
try {
  await first(false);
  await first(true);
  console.log('OK · Primera tarea desde Inicio y Ctrl + K, cancelar, error, reintento, recarga.');
  await open(fixture);
  await nav('Checklists').click();
  const field = p.getByRole('textbox', { name: 'Buscar checklist' });
  await field.fill('investigacion');
  assert.equal(await p.locator('.checklist-hit').count(), 2);
  await p.locator('.checklist-hit').filter({ hasText: 'Club de lectura' }).click();
  await focus('text-note1');
  await goBack();
  assert.equal(await field.inputValue(), 'investigacion');
  await choose('Filtrar por proyecto', 'Tesis de grado');
  assert.equal(await p.locator('.checklist-hit').count(), 1);
  await choose('Filtrar por proyecto', 'Todos los proyectos');
  await field.fill('revision final');
  await p.locator('.checklist-hit').first().click();
  await focus('section-title-review0');
  await goBack();
  await field.fill('capitulo 2');
  await shot('busqueda');
  await field.fill('');
  await search('edicion original');
  await command()
    .getByRole('option', { name: /Tesis de grado/ })
    .click();
  await focus('text-end0');
  await search('citas capitulo');
  await shot('paleta');
  await command()
    .getByRole('option', { name: /Club de lectura/ })
    .click();
  await focus('text-book1');
  await showMenu('book1');
  await button(p.locator('.wk-menu'), 'Añadir aviso').click();
  const add = dialog('Nuevo aviso');
  assert.equal(await add.getByLabel('Título').inputValue(), 'Revisar citas del capítulo 2');
  await add.getByLabel('Título').fill('Revisar referencias');
  await add.getByLabel('Nota').fill('Comprobar autores y páginas.');
  await shot('aviso');
  await failOnce();
  await button(add, 'Crear aviso').click();
  await button(add, 'Reintentar').click();
  await add.waitFor({ state: 'hidden' });
  const reminder = (await readBlock()).reminder;
  assert.equal(reminder.date, today);
  assert.equal(reminder.title, 'Revisar referencias');
  const bell = block('book1').locator('.wk-reminder');
  const animationName = (el) => el.evaluate((node) => getComputedStyle(node).animationName);
  assert.equal(await animationName(bell), 'none');
  await showMenu('book1');
  await button(p.locator('.wk-menu'), 'Convertir en párrafo').click();
  assert.equal((await readBlock()).kind, 'paragraph');
  assert.equal(await bell.count(), 0);
  await nav('Inicio').click();
  assert.equal(await button(p, /Ver detalle de Revisar referencias/).count(), 0);
  await search('citas capitulo');
  await command()
    .getByRole('option', { name: /Club de lectura/ })
    .click();
  await focus('text-book1');
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await showMenu('book1');
  await button(p.locator('.wk-menu'), 'Convertir en tarea').click();
  assert.equal(await animationName(bell), 'task-bell');
  assert.deepEqual((await readBlock()).reminder, reminder);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await showMenu('book1');
  await choose('Mover a sección', 'Revisión final');
  await waitForSavedWorkspace(p);
  assert.equal((await documentData()).checklists[1].sections[1].blocks[0].reminder.id, reminder.id);
  await nav('Inicio').click();
  await button(p, /Ver detalle de Revisar referencias/).click();
  await button(dialog('Editar aviso'), 'Ir a la tarea').click();
  await focus('text-book1');
  await block('book1').getByRole('checkbox').click();
  await waitForSavedWorkspace(p);
  await nav('Inicio').click();
  assert.equal(await button(p, /Ver detalle de Revisar referencias/).count(), 0);
  await search('citas capitulo');
  await command()
    .getByRole('option', { name: /Club de lectura/ })
    .click();
  await focus('text-book1');
  await block('book1').getByRole('checkbox').click();
  await waitForSavedWorkspace(p);
  await p.reload();
  await button(p, /Ver detalle de Revisar referencias/).waitFor();
  await nav('Agenda').click();
  await button(p.getByRole('group', { name: 'Secciones de vencimientos' }), 'Avisos').click();
  await p
    .getByRole('button', { name: /Revisar referencias/ })
    .first()
    .click();
  await button(dialog('Editar aviso'), 'Ir a la tarea').click();
  await focus('text-book1');
  await block('book1').locator('.wk-reminder').click();
  await button(dialog('Editar aviso'), 'Eliminar aviso').click();
  await button(p, /Deshacer · Aviso eliminado/).click();
  assert.deepEqual((await readBlock()).reminder, reminder);
  await block('book1').locator('.wk-delete').click();
  await button(p, /Deshacer · Tarea eliminada/).click();
  assert.deepEqual((await readBlock()).reminder, reminder);
  console.log('OK · Búsqueda, foco, aviso, movimiento, completar, reabrir y deshacer.');
  await nav('Checklists').click();
  const source = p.locator('.checklist-library-row').filter({ hasText: 'Club de lectura' });
  await source.locator('.checklist-copy').click();
  const copy = dialog('Duplicar checklist');
  await button(copy, 'Cancelar').click();
  await copy.waitFor({ state: 'hidden' });
  const before = await documentData();
  assert.equal(before.checklists.length, 2);
  await source.locator('.checklist-copy').click();
  await copy.getByLabel('Nombre de la checklist').fill('Lecturas para el verano');
  await choose('Proyecto asociado', 'Sin proyecto');
  await shot('copia');
  await failOnce();
  await button(copy, 'Crear copia').click();
  assert.equal((await documentData()).checklists.length, 2);
  await button(copy, 'Reintentar').click();
  await copy.waitFor({ state: 'hidden' });
  const after = await documentData();
  assert.equal(after.checklists.length, 3);
  assert.deepEqual(after.checklists.slice(0, 2), before.checklists);
  const created = after.checklists[2];
  assert.equal(created.projectId, undefined);
  assert.equal(created.name, 'Lecturas para el verano');
  assert.equal(created.color, lists[1].color);
  const original = before.checklists[1];
  const strip = (l) =>
    JSON.parse(
      JSON.stringify({ loose: l.loose, sections: l.sections }, (k, v) =>
        k === 'id' || k === 'reminder' ? undefined : k === 'done' ? false : v
      )
    );
  assert.deepEqual(strip(created), strip(original));
  const ids = after.checklists.flatMap((l) => [
    l.id,
    ...l.loose.map((b) => b.id),
    ...l.sections.flatMap((s) => [s.id, ...s.blocks.map((b) => b.id)]),
  ]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(
    [...created.loose, ...created.sections.flatMap((s) => s.blocks)].every((b) => !b.reminder && !b.done)
  );
  await button(p, 'Editar checklist').click();
  const editing = dialog('Editar checklist');
  const duplicate = button(editing, 'Duplicar checklist');
  await editing.getByLabel('Nombre de la checklist').fill('Borrador');
  assert.ok(await duplicate.isDisabled());
  await editing.getByLabel('Nombre de la checklist').fill(created.name);
  await duplicate.click();
  assert.equal(await copy.getByLabel('Nombre de la checklist').inputValue(), created.name + ' · Copia');
  await choose('Proyecto asociado', 'Tesis de grado');
  await button(copy, 'Crear copia').click();
  await copy.waitFor({ state: 'hidden' });
  assert.equal((await documentData()).checklists[3].projectId, 'p0');
  await nav('Checklists').click();
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await field.fill('citas');
  for (const width of [1360, 940, 620, 390, 360]) {
    await p.setViewportSize({ width, height: 740 });
    assert.ok(await p.locator('.workspace').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (width === 390) {
      assert.equal(await animationName(p.locator('.checklist-hits')), 'checklist-found');
      await shot('estrecho');
    }
    await field.fill('');
    assert.ok(await p.locator('.workspace').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await field.fill('citas');
  }
  assert.deepEqual(errors, []);
  console.log('OK · Copias independientes y con proyecto, nuevos identificadores, cinco tamaños.');
} catch (e) {
  if (p && !p.isClosed()) console.error((await p.locator('body').innerText()).slice(-580));
  throw e;
} finally {
  await browser.close();
}
