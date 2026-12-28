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
const today = '2028-01-31';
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
  await p.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/agenda-' + name + '-real.png' });
}
async function open(data, domainProfile) {
  p = await browser.newPage({
    reducedMotion: 'reduce',
    viewport: { width: 1360, height: 800 },
    timezoneId: 'America/Buenos_Aires',
  });
  p.setDefaultTimeout(11000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.clock.setFixedTime(new Date(today + 'T15:00:00Z'));
  await p.addInitScript(
    ({ key, data, id, domains }) => {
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
          options: { name: '', finance: false, billing: false, clients: false, domains },
          device: { assistant: false, agents: false },
        })
      );
    },
    { key, data, id: domainProfile ?? randomUUID(), domains: !!domainProfile }
  );
  if (!domainProfile) await p.route('**/__weekora/finance', (route) => route.fulfill({ json: finance }));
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
const filters = () => p.getByRole('group', { name: 'Filtrar por tipo de vencimiento' });
const filter = (name) => button(filters(), name);
const tab = (name) => button(p.getByRole('group', { name: 'Secciones de vencimientos' }), name);
const at = (id) => p.locator('[data-event-id="' + id + '"]');
const listing = () => p.locator('.due-list');
const add = () => dialog('Nuevo aviso');
const edit = () => dialog('Editar aviso');
const saved = async () => {
  await waitForSavedWorkspace(p);
  return (await documentData()).reminders;
};
const closed = async (form) => form.waitFor({ state: 'hidden' });
const time = async (form, hour, length) => {
  await button(form, 'Añadir hora').click();
  await form.getByLabel('Hora', { exact: true }).fill(hour);
  if (length) await form.getByLabel('Duración (min)').fill(String(length));
};
const newReminder = async (title, date = today) => {
  await button(p, 'Nuevo aviso').click();
  await add().getByLabel('Título').fill(title);
  await add().locator('#reminder-date').fill(date);
};
const create = async () => {
  await button(add(), 'Crear aviso').click();
  await closed(add());
};
const move = async (next = true) => button(p, next ? 'Mes siguiente' : 'Mes anterior').click();
const widthCheck = async (w, h) => {
  await p.setViewportSize({ width: w, height: h });
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  for (const item of await p
    .locator('.workspace, .reminder-fields:visible, .dialog[open], .palette-capture:visible')
    .all()) {
    const measure = await item.evaluate((el) => [el.scrollWidth, el.clientWidth, el.className]);
    assert.ok(measure[0] <= measure[1] + 1, JSON.stringify({ w, measure }));
  }
};
const finish = async () => {
  assert.deepEqual(errors, []);
  await p.close();
};
try {
  await open({
    ...blank,
    projects: [
      { id: 'tesis', name: 'Entrega del informe', color: 'ice', status: 'En curso', dueOn: '2028-02-01' },
    ],
    reminders: [{ id: 'doc', date: today, title: 'Renovar pasaporte', note: 'Llevar la documentación' }],
  });
  await nav('Agenda').click();
  await p.getByRole('heading', { name: 'Agenda', exact: true }).waitFor();
  for (const label of [
    'Con hora',
    'Recurrentes',
    'Cobros a clientes',
    'Dominios',
    'Suscripciones',
    'Pagos a proveedores',
  ])
    assert.equal(await filter(label).count(), 0);
  await newReminder('Turno de control');
  await time(add(), '09:30', 45);
  await add().getByLabel('Nota').fill('Consultorio 3');
  await shot('turno');
  await button(add(), 'Cancelar').click();
  await closed(add());
  assert.equal((await saved()).length, 1);
  await newReminder('Turno de control');
  await time(add(), '09:30', 1441);
  assert.ok(await button(add(), 'Crear aviso').isDisabled());
  await add().getByLabel('Duración (min)').fill('45');
  await add().getByLabel('Nota').fill('Consultorio 3');
  await failOnce();
  await button(add(), 'Crear aviso').click();
  await button(add(), 'Reintentar').click();
  await closed(add());
  const turn = (await saved())[1];
  assert.equal(turn.time, '09:30');
  assert.equal(turn.duration, 45);
  await newReminder('Encuentro de lectura');
  await choose('Repetir', 'Cada mes');
  await add().getByLabel('Hasta (opcional)').fill('2028-01-30');
  assert.ok(await button(add(), 'Crear aviso').isDisabled());
  await add().getByLabel('Hasta (opcional)').fill('2028-04-30');
  await time(add(), '18:00', 90);
  await add().getByLabel('Nota').fill('Preparar el próximo capítulo');
  await shot('serie');
  await create();
  const series = (await saved())[2];
  const occur = (date) => at('occurrence:' + date + ':' + series.id);
  await p.keyboard.press('Control+k');
  await command()
    .getByRole('option', { name: /Crear aviso rápido/ })
    .click();
  await command().getByLabel('Aviso', { exact: true }).fill('Llamada de equipo');
  await choose('Repetir', 'Cada semana');
  await time(command(), '23:45', 30);
  assert.match(await command().innerText(), /00:15 \(\+1 día\)/);
  await shot('paleta');
  await failOnce();
  await button(command(), 'Guardar').click();
  await command().getByRole('alert').waitFor();
  assert.equal((await documentData()).reminders.length, 3);
  await button(command(), 'Guardar').click();
  await closed(command());
  const weekly = (await saved())[3];
  assert.equal(weekly.repeat, 'weekly');
  assert.equal((await saved()).length, 4);
  await p.reload();
  await button(p, /Ver detalle de Turno de control/).waitFor();
  assert.match(await button(p, /Ver detalle de Turno de control/).innerText(), /09:30–10:15/);
  await shot('inicio');
  await nav('Agenda').click();
  await button(p, 'Lista').click();
  assert.equal(await listing().locator('[data-event-id]').count(), 4);
  assert.match(await listing().innerText(), /09:30–10:15[\s\S]*18:00–19:30[\s\S]*23:45–00:15/);
  await shot('lista');
  await filter('Con hora').click();
  assert.equal(await listing().locator('[data-event-id]').count(), 3);
  await filter('Recurrentes').click();
  assert.equal(await listing().locator('[data-event-id]').count(), 2);
  await button(p, 'Mes').click();
  await move();
  assert.equal(await filter('Recurrentes').getAttribute('aria-pressed'), 'true');
  assert.equal(await occur('2028-02-29').count(), 1);
  assert.equal(await at('delivery:tesis').count(), 0);
  await filter('Todos').click();
  await at('delivery:tesis').waitFor();
  await shot('mes');
  await move();
  await occur('2028-03-31').waitFor();
  await move();
  await occur('2028-04-30').waitFor();
  await move();
  assert.equal(await occur('2028-05-31').count(), 0);
  for (let i = 0; i < 3; i++) await move(false);
  await occur('2028-02-29').click();
  await button(edit(), 'Omitir solo esta fecha').click();
  await button(edit(), 'Guardar serie').click();
  await closed(edit());
  assert.equal(await occur('2028-02-29').count(), 0);
  await move();
  await occur('2028-03-31').click();
  await edit().getByLabel('Título').fill('Club de lectura');
  await shot('edicion');
  await button(edit(), 'Guardar serie').click();
  await closed(edit());
  assert.match(await occur('2028-03-31').innerText(), /Club de lectura/);
  const data = await saved();
  assert.equal(data.length, 4);
  assert.deepEqual(data[2].skipped, ['2028-02-29']);
  console.log('OK · Día completo, turno, Ctrl + K, guardado fallido, cambio de mes, filtros y omisión.');
  await p.reload();
  await nav('Agenda').click();
  await move();
  await filter('Recurrentes').click();
  assert.equal(await occur('2028-02-29').count(), 0);
  await move();
  await occur('2028-03-31').click();
  await edit().getByText('Fechas omitidas').click();
  await button(edit(), /Recuperar el/).click();
  await button(edit(), 'Guardar serie').click();
  await closed(edit());
  await move(false);
  await occur('2028-02-29').waitFor();
  await occur('2028-02-29').click();
  await button(edit(), 'Eliminar serie').click();
  assert.equal((await documentData()).reminders.length, 4);
  await button(edit(), 'Confirmar eliminación').click();
  await button(p, /Deshacer · Aviso eliminado/).click();
  assert.equal((await saved()).length, 4);
  await occur('2028-02-29').waitFor();
  await tab('Avisos').click();
  assert.equal(await p.locator('.due-register-row').count(), 4);
  await shot('avisos');
  await tab('Calendario').click();
  await button(p, 'Lista').click();
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  for (const width of [1360, 960, 700, 510, 390, 360]) {
    await widthCheck(width, 740);
    if (width === 390) await shot('estrecho');
  }
  await newReminder('Revisión anual', '2028-02-29');
  await choose('Repetir', 'Cada año');
  await time(add(), '14:20', 30);
  const animation = () =>
    add()
      .locator('.reminder-clock')
      .evaluate((el) => getComputedStyle(el).animationName);
  assert.equal(await animation(), 'reminder-show');
  await widthCheck(360, 520);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await animation(), 'none');
  await widthCheck(1360, 800);
  await create();
  for (let i = 0; i < 12; i++) await move();
  assert.match(await listing().innerText(), /Revisión anual/);
  assert.match(
    await listing()
      .locator('.due-list-day')
      .filter({ hasText: 'Revisión anual' })
      .locator('h3')
      .getAttribute('data-date'),
    /2029-02-28/
  );
  await nav('Inicio').click();
  await nav('Agenda').click();
  await button(p, 'Hoy').click();
  await p.clock.setFixedTime(new Date('2028-02-01T03:01:00Z'));
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.locator('.due-day[data-date="2028-02-01"][aria-current=date]').waitFor();
  await nav('Inicio').click();
  await button(p, /Ver detalle de Entrega del informe/).waitFor();
  await nav('Agenda').click();
  assert.equal(await p.locator('[data-notice-id="reminder:doc"]').count(), 0);
  assert.equal(await p.locator('[data-notice-id="delivery:tesis"]').count(), 1);
  await finish();
  console.log(
    'OK · Recuperar una fecha, eliminar y deshacer serie, fin inclusivo, 29/2, medianoche, movimiento y seis anchos.'
  );
  const linked = {
    id: 'linked',
    title: 'Revisar el borrador',
    date: '2027-01-01',
    note: '',
    time: '08:00',
    repeat: 'daily',
    until: '2028-02-02',
    skipped: ['2028-02-01'],
  };
  await open({
    ...blank,
    lastChecklist: 'personal',
    checklists: [
      {
        id: 'personal',
        name: 'Lectura',
        color: 'ice',
        sections: [],
        loose: [{ id: 'book', kind: 'task', text: 'Revisar el borrador', done: false, reminder: linked }],
      },
    ],
  });
  await nav('Agenda').click();
  await button(p, 'Lista').click();
  assert.equal(await listing().locator('[data-event-id]').count(), 31);
  await at('occurrence:2028-01-31:linked').click();
  await button(edit(), 'Ir a la tarea').click();
  const task = p.locator('[data-block-id="book"]').getByRole('checkbox');
  await task.click();
  await waitForSavedWorkspace(p);
  await nav('Agenda').click();
  assert.equal(await filter('Recurrentes').count(), 0);
  await nav('Checklists').click();
  await p.locator('.checklist-library-row .project-line').click();
  await button(p, /Hechas/).click();
  await task.click();
  await waitForSavedWorkspace(p);
  await nav('Agenda').click();
  await button(p, 'Lista').click();
  await move();
  assert.equal(await listing().locator('[data-event-id]').count(), 1);
  await at('occurrence:2028-02-02:linked').click();
  await button(edit(), 'Quitar horario').click();
  await choose('Repetir', 'No repetir');
  await edit().locator('#reminder-date').fill('2028-02-02');
  await button(edit(), 'Guardar serie').click();
  await closed(edit());
  assert.deepEqual((await documentData()).checklists[0].loose[0].reminder, {
    id: linked.id,
    title: linked.title,
    date: '2028-02-02',
    note: '',
  });
  await finish();
  console.log('OK · Aviso diario vinculado a una tarea, pausa, reactivación y vuelta a día completo.');
  const domainProfile = randomUUID();
  await open(blank, domainProfile);
  const readFinance = async () => {
    const response = await p.request.post('http://127.0.0.1:5174/__weekora/finance', {
      data: { profile: domainProfile, today },
    });
    assert.ok(response.ok());
    return response.json();
  };
  const before = await readFinance();
  const domain = before.domains.find((d) => d.id === 'domain-norte');
  await nav('Agenda').click();
  const notice = p.locator('[data-notice-id="domain:domain-norte"]');
  await notice.click();
  const renewal = p.getByRole('dialog');
  await button(renewal, 'Marcar como renovado').click();
  assert.equal(await renewal.getByLabel('Importe pagado (ARS)').count(), 0);
  assert.doesNotMatch(await renewal.innerText(), /Participante A|Empresa/);
  const target = await renewal.getByLabel('Próximo vencimiento').inputValue();
  assert.ok(target > domain.dueDate);
  await shot('dominio');
  await button(renewal, 'Confirmar renovación').click();
  await renewal.getByText('Vencimiento actualizado sin registrar un gasto.').waitFor();
  await p.keyboard.press('Escape');
  await closed(renewal);
  assert.equal(await notice.count(), 0);
  const after = await readFinance();
  assert.equal(after.domains.find((d) => d.id === domain.id).dueDate, target);
  assert.deepEqual(before.expenses, after.expenses);
  await finish();
  console.log('OK · Seguimiento de dominio sin gasto en el auxiliar SQLite de la demo.');
} catch (error) {
  if (p && !p.isClosed()) console.error((await p.locator('body').innerText()).slice(-620));
  throw error;
} finally {
  await browser.close();
}
