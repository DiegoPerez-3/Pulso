// Demo web exclusivamente. Cada recorrido usa otro UUID de SQLite y otro contexto de Edge.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';

const baseURL = 'http://127.0.0.1:5174/';
const today = '2026-12-09';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const errors = [];
const button = (root, name) => root.getByRole('button', { name, exact: true });
let page, profile, main, dialog;
const nav = (name) => button(page.locator('.floating-nav-pill'), name).click();
const tab = (name) => button(main.locator('.finance-scopes'), name);
const select = async (name, option, root = main) => {
  await root.getByRole('combobox', { name, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};
const space = (name) => select('Espacio financiero', name);
const field = (name) => dialog.getByLabel(name, { exact: true });
const done = () => dialog.waitFor({ state: 'hidden' });
async function close() {
  await page.keyboard.press('Escape');
  await done();
}
async function api(request = {}) {
  const response = await page.request.post('/__weekora/finance', {
    data: { profile, today, requestId: randomUUID(), ...request },
  });
  assert.ok(response.ok(), await response.text());
  return response.json();
}
async function open(mode) {
  profile = randomUUID();
  page = await browser.newPage({
    baseURL,
    viewport: { width: 1360, height: 820 },
    timezoneId: 'America/Buenos_Aires',
    reducedMotion: mode === 'fresh' ? 'no-preference' : 'reduce',
  });
  main = page.locator('#workspace');
  dialog = page.getByRole('dialog');
  page.setDefaultTimeout(9500);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date(today + 'T15:00:00Z'));
  const data = await api({ startEmpty: mode !== 'legacy' });
  assert.equal(data.legacyDistribution, mode === 'legacy');
  assert.deepEqual(data.legacyParticipants, mode === 'legacy' ? ['Participante A', 'Participante B'] : null);
  if (mode === 'legacy')
    await api({
      action: {
        type: 'createAccount',
        id: 'other',
        name: 'Dólares',
        spaceId: 'company',
        currency: 'USD',
        kind: 'bank',
      },
    });
  if (mode === 'domain')
    await api({
      action: {
        type: 'createDomain',
        id: 'domain-new',
        name: 'equipo.example',
        dueDate: today,
        periodMonths: 12,
        clientPays: false,
      },
    });
  await page.addInitScript((id) => {
    localStorage.setItem('weekora.finance.demo-profile.v1', id);
    if (localStorage.getItem('pulso.local-profile.v1')) return;
    localStorage.setItem(
      'pulso.local-profile.v1',
      JSON.stringify({
        version: 1,
        generation: id,
        revision: 1,
        welcome: 'skipped',
        options: { name: '', finance: true, billing: true, clients: true, domains: true },
        device: { assistant: false, agents: false },
      })
    );
  }, profile);
  await page.goto('/');
  await page.locator('.ph-capture').waitFor();
  await page.getByText('Cargando vencimientos…').waitFor({ state: 'hidden' });
}
async function stable() {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getTiming().iterations))
        .map((a) => a.finished.catch(() => {}))
    );
  });
}
async function shot(name) {
  await page.mouse.move(2, 2);
  await page.locator('.save-feedback').waitFor({ state: 'hidden' });
  await stable();
  assert.ok(await main.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  if (process.env.PROFILE_SCREENSHOTS)
    await page.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/finanzas-' + name + '-real.png' });
}
async function toggle(option = 'Finanzas') {
  await page.locator('.floating-profile-button').click();
  await button(page.locator('.floating-profile-panel'), 'Personalización').click();
  await page.getByRole('switch', { name: option, exact: true }).click();
  if (option === 'Cobros y servicios') await button(page, 'Mostrar herramientas').click();
  const hide = button(page, 'Ocultar');
  if (await hide.isVisible()) await hide.click();
  await button(dialog, 'Listo').click();
  await done();
}
const scopeText = () => main.getByRole('combobox', { name: 'Espacio financiero' }).innerText();
const indicator = () => main.getByRole('combobox', { name: 'Indicador principal' }).innerText();
async function newProfile() {
  await open('fresh');
  await nav('Finanzas');
  await tab('Planificación').waitFor();
  assert.equal(await scopeText(), 'Personal');
  await space('Empresa');
  await tab('Gestión').waitFor();
  await stable();
  assert.equal(await indicator(), 'Dinero disponible');
  await tab('Gestión').click();
  await main
    .getByText(/Sin socios/)
    .first()
    .waitFor();
  assert.doesNotMatch(await main.innerText(), /Participante A|Participante B/i);
  await shot('gestion');
  await button(main, 'Nueva regla').click();
  assert.equal(await dialog.locator('.pro-person').count(), 0);
  await button(dialog, 'Agregar participante').click();
  const participant = dialog.locator('.pro-person');
  await participant.waitFor();
  assert.equal(await field('Participante 1').inputValue(), '');
  await field('Participante 1').fill('Vera');
  await field('Porcentaje 1').fill('100');
  await shot('regla');
  await close();
  await tab('Resumen').click();
  await button(main, 'Registrar').click();
  await select('Tipo de gasto', 'Adelanto de una persona', dialog);
  assert.equal(await field('Aportante').inputValue(), '');
  await field('Descripción').fill('Materiales');
  await select('Proyecto', 'Estudio Atlas', dialog);
  await field('Importe (ARS)').fill('60');
  await button(dialog, 'Registrar gasto').click();
  assert.equal((await api()).expenses.length, 0);
  await field('Aportante').fill('Vera');
  await shot('adelanto');
  assert.ok(await field('Aportante').evaluate((e) => e.offsetHeight >= 39 && e.offsetWidth >= 200));
  assert.equal(
    await dialog.locator('.finance-contributor').evaluate((e) => getComputedStyle(e).animationDuration),
    '0.16s'
  );
  await page.setViewportSize({ width: 680, height: 610 });
  await stable();
  assert.ok(await field('Aportante').evaluate((e) => e.offsetWidth <= e.closest('form').clientWidth));
  await page.setViewportSize({ width: 1360, height: 820 });
  await button(dialog, 'Registrar gasto').click();
  await done();
  await button(main, 'Registrar').click();
  await button(dialog, 'Ingreso').click();
  await field('Descripción').fill('Venta');
  await field('Importe (ARS)').fill('100,01');
  await button(dialog, 'Registrar ingreso').click();
  await done();
  const saved = await api();
  assert.equal(saved.incomes[0].recoveredCents, 6000);
  assert.equal(saved.incomes[0].allocations.length, 1);
  assert.equal(saved.incomes[0].allocations[0].person, 'Vera');
  assert.equal(await main.locator('.finance-share').count(), 0);
  await select('Indicador principal', 'Resultado del mes');
  await space('Gestionar espacios');
  await dialog.getByLabel('Mostrar Gestión').uncheck();
  await close();
  await tab('Gestión').waitFor({ state: 'hidden' });
  await space('Personal');
  await tab('Planificación').waitFor();
  assert.equal(await indicator(), 'Dinero disponible');
  await space('Empresa');
  await stable();
  await toggle();
  await button(page.locator('.floating-nav-pill'), 'Finanzas').waitFor({ state: 'hidden' });
  await toggle('Cobros y servicios');
  await nav('Finanzas');
  await tab('Resumen').waitFor();
  assert.equal(await scopeText(), 'Empresa');
  assert.equal(await indicator(), 'Resultado del mes');
  assert.equal(await tab('Gestión').count(), 0);
  await page.reload();
  await nav('Finanzas');
  await tab('Resumen').waitFor();
  assert.equal(await scopeText(), 'Empresa');
  assert.equal(await indicator(), 'Resultado del mes');
  assert.equal(await tab('Gestión').count(), 0);
  await nav('Proyectos');
  await page.locator('.project-line').filter({ hasText: 'Estudio Atlas' }).click();
  await main.locator('.overview-breakdown summary').click();
  await button(main, 'Ver en Finanzas').click();
  await tab('Gestión').waitFor();
  await main.locator('.project-economy').waitFor();
  await tab('Resumen').click();
  await tab('Gestión').waitFor({ state: 'hidden' });
  assert.deepEqual(await api(), saved);
  await page.close();
  console.log(
    'OK · Personal vacío, Empresa sin socios, $60 recuperados de $100,01, indicador, vistas, desactivación y recarga.'
  );
}
async function legacyProfile() {
  await open('legacy');
  const before = await api();
  await nav('Finanzas');
  await tab('Gestión').click();
  await main
    .getByText(/Participante A 50 % · Participante B 50 %/)
    .first()
    .waitFor();
  await button(main, 'Nueva regla').click();
  assert.equal(await field('Participante 1').inputValue(), 'Participante A');
  assert.equal(await field('Participante 2').inputValue(), 'Participante B');
  await close();
  await tab('Resumen').click();
  await button(main, 'Registrar').click();
  await select('Tipo de gasto', 'Adelanto de Participante A', dialog);
  assert.equal(await field('Aportante').inputValue(), 'Participante A');
  await close();
  await select('Moneda de consulta', 'USD');
  await tab('Gestión').click();
  assert.doesNotMatch(await main.innerText(), /Participante A|Participante B/i);
  await button(main, 'Nueva regla').click();
  assert.equal(await dialog.locator('.pro-person').count(), 0);
  await close();
  await toggle();
  await toggle();
  await nav('Finanzas');
  assert.equal(await main.getByRole('combobox', { name: 'Moneda de consulta' }).innerText(), 'USD');
  await button(main, 'Registrar').click();
  await select('Tipo de gasto', 'Adelanto de una persona', dialog);
  assert.equal(await field('Aportante').inputValue(), '');
  assert.equal(
    await dialog.locator('.finance-contributor').evaluate((e) => getComputedStyle(e).animationName),
    'none'
  );
  await close();
  assert.deepEqual(await api(), before);
  await page.close();
  console.log('OK · La demo histórica conserva aportante, socios, importes y cuotas.');
}
async function domainProfile() {
  await open('domain');
  await nav('Agenda');
  await page.locator('[data-notice-id="domain:domain-new"]').click();
  await button(dialog, 'Marcar como renovado').click();
  assert.equal(await field('Aportante').count(), 0);
  await field('Registrar adelanto en Empresa').check();
  assert.equal(await field('Aportante').inputValue(), '');
  assert.equal(
    await dialog.locator('.renewal-advance').evaluate((el) => getComputedStyle(el).animationName),
    'none'
  );
  await field('Aportante').fill('Sol');
  await field('Importe pagado (ARS)').fill('32,50');
  await shot('renovacion');
  await button(dialog, 'Confirmar renovación').click();
  await dialog.getByText(/Renovación registrada/).waitFor();
  const after = await api();
  assert.equal(after.expenses[0].advancedBy, 'Sol');
  assert.equal(after.expenses[0].amountCents, 3250);
  assert.equal(after.legacyDistribution, false);
  await page.close();
  console.log('OK · Renovación con adelanto opcional y aportante explícito, movimiento reducido.');
}
async function workbook() {
  await open('workbook');
  await page.locator('.floating-profile-button').click();
  await button(page.locator('.floating-profile-panel'), 'Datos y copias').click();
  await dialog
    .getByLabel('Elegir archivo Excel')
    .setInputFiles(fileURLToPath(new URL('../public/ejemplo-carga-inicial.xlsx', import.meta.url)));
  const first = field('Aportante · Hosting anual');
  await first.waitFor();
  assert.equal(await first.inputValue(), 'Vera');
  await first.fill('  ');
  await button(dialog, 'Revisar confirmación').click();
  assert.equal((await api()).expenses.length, 0);
  assert.equal(await first.evaluate((el) => el.validity.patternMismatch), true);
  await first.fill('Luz');
  await first.evaluate((el) => el.blur());
  await dialog.locator('.data-step-title').first().scrollIntoViewIfNeeded();
  await shot('carga');
  await button(dialog, 'Revisar confirmación').click();
  await dialog.getByLabel('Adelantos confirmados').getByText(/Luz/).waitFor();
  await dialog.getByRole('checkbox').check();
  await button(dialog, 'Confirmar carga inicial').click();
  await dialog.getByText(/Historial inicial importado|El historial inicial ya se guardó/).waitFor();
  const data = await api();
  assert.equal(data.expenses.length, 6);
  assert.equal(data.incomes.length, 6);
  assert.equal(data.legacyDistribution, false);
  assert.equal(data.expenses.find((e) => e.id === 'initial-expense-1').advancedBy, 'Luz');
  assert.ok(data.incomes.every((i) => i.firstShareCents === 0 && i.secondShareCents === 0));
  assert.deepEqual(await api(), data);
  console.log('OK · Planilla, edición, validación, confirmación y segunda lectura.');
}
try {
  for (const scenario of [newProfile, legacyProfile, domainProfile, workbook]) {
    if (!process.argv[2] || process.argv.slice(2).includes(scenario.name)) await scenario();
  }
  assert.deepEqual(errors, []);
} catch (e) {
  if (page && !page.isClosed()) console.error((await page.locator('body').innerText()).slice(-600));
  throw e;
} finally {
  await browser.close();
}
