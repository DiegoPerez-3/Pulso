// Ejecutar con Vite en localhost. Cada corrida crea un perfil de demo SQLite independiente.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { waitForSavedWorkspace } from './profile-controls.mjs';

const baseURL = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5173';
const profile = randomUUID();
const today = '2026-11-07';
const firstProject = 'Taller de prueba · Catálogo';
const secondProject = 'Taller de prueba · Archivo';
const sharedClient = 'Cooperativa ficticia de diseño';
const domainName = 'catalogo-ficticio.example';
const capture = process.argv.includes('--capturas');
const browser = await chromium.launch({ channel: 'msedge', headless: true });

try {
  const context = await browser.newContext({
    baseURL,
    timezoneId: 'America/Buenos_Aires',
    reducedMotion: 'reduce',
    viewport: { width: 1390, height: 950 },
  });
  await context.addInitScript((id) => {
    localStorage.setItem('weekora.finance.demo-profile.v1', id);
  }, profile);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.clock.setFixedTime(new Date(today + 'T15:00:00Z'));

  // Sólo lectura. Las altas, asociaciones, cobros y renovaciones se hacen en la interfaz.
  async function snapshot() {
    const response = await context.request.post('/__weekora/finance', {
      data: { profile, today },
      timeout: 180_000,
    });
    const ledger = await response.json();
    assert.ok(response.ok(), ledger.error || 'No se pudo leer la demo en localhost.');
    assert.ok(Array.isArray(ledger.services), 'La API debe usar el esquema de servicios por proyecto.');
    return ledger;
  }
  const nav = (name) =>
    page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name, exact: true });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const dialog = (name) => page.getByRole('dialog', { name, exact: true });
  const section = (name) => page.getByRole('region', { name, exact: true });
  async function associate(what) {
    await button(page, 'Opciones del proyecto').click();
    await button(dialog('Opciones del proyecto'), 'Asociar ' + what).click();
  }
  async function choose(scope, field, name) {
    await scope.getByRole('combobox', { name: field, exact: true }).click();
    await page.getByRole('option', { name, exact: typeof name === 'string' }).click();
  }
  async function submitDialog(form, label) {
    await button(form, label).click();
    await Promise.race([
      form.waitFor({ state: 'hidden' }),
      form
        .getByRole('alert')
        .waitFor()
        .then(async () => {
          throw Error(await form.getByRole('alert').innerText());
        }),
    ]);
  }
  async function createProject(name, due) {
    await nav('Proyectos').click();
    await button(page.getByRole('main'), 'Nuevo proyecto').click();
    const form = dialog('Nuevo proyecto');
    await form.getByLabel('Nombre del proyecto').fill(name);
    if (due) {
      await form
        .getByLabel(/^Descripción/)
        .fill('Diseño de un catálogo digital de muestra para el taller de cerámica.');
      await form.getByLabel(/^Inicio/).fill('2026-10-01');
      await form.getByLabel(/^Entrega/).fill(due);
    }
    await submitDialog(form, 'Crear proyecto');
    await page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
  }
  async function openProject(name) {
    await nav('Proyectos').click();
    await page.locator('.project-line').filter({ hasText: name }).click();
    await page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
  }
  async function createService({ name, existing = false, mode, amount, due }) {
    await associate('cliente');
    const form = dialog('Asociar cliente');
    await choose(form, 'Cómo asociar cliente', 'Definir un servicio nuevo');
    if (existing) await choose(form, 'Cliente del servicio', name);
    else await form.getByLabel('Nombre del cliente').fill(name);
    await choose(form, 'Modalidad del servicio', mode);
    if (mode !== 'Sin cobro') await form.getByLabel('Importe (ARS)').fill(amount);
    if (mode === 'Mensual') {
      await form.getByLabel('Primera cuota pendiente').fill(due.slice(0, 7));
      await form.getByLabel('Día acordado').fill(String(Number(due.slice(-2))));
      await form.getByLabel('Primer vencimiento').fill(due);
    } else if (mode === 'Pago único') {
      await form.getByLabel('Vencimiento del pago').fill(due);
    }
    await submitDialog(form, 'Asociar cliente');
  }
  async function filteredAgenda(filter) {
    await nav('Agenda').click();
    await button(section('Calendario de vencimientos'), 'Lista').click();
    await button(page.getByRole('group', { name: 'Filtrar por tipo de vencimiento' }), filter).click();
    return page.locator('.due-list .due-event-row');
  }
  const total = (rows) => rows.reduce((sum, row) => sum + row.amountCents, 0);
  const forService = (rows, id) =>
    rows.filter((row) => row.serviceId === id).sort((a, b) => a.id.localeCompare(b.id));
  const baseline = await snapshot();
  await page.goto('/');
  await createProject(firstProject, today);
  await createService({ name: sharedClient, mode: 'Mensual', amount: '3210.25', due: '2026-11-06' });
  await createProject(secondProject);
  await button(section('Fechas del proyecto'), 'Añadir fechas').click();
  const noDates = dialog('Editar proyecto');
  assert.equal(await noDates.getByLabel(/^Inicio/).inputValue(), '');
  assert.equal(await noDates.getByLabel(/^Entrega/).inputValue(), '');
  await button(noDates, 'Cancelar').click();
  await noDates.waitFor({ state: 'hidden' });
  await createService({
    name: sharedClient,
    existing: true,
    mode: 'Mensual',
    amount: '4865',
    due: '2026-11-15',
  });
  await createService({
    name: 'Cliente de pago único ficticio',
    mode: 'Pago único',
    amount: '1720',
    due: '2026-11-20',
  });
  await createService({ name: 'Contacto informativo ficticio', mode: 'Sin cobro' });

  const configured = await snapshot();
  const shared = configured.customers.filter((row) => row.name === sharedClient);
  assert.equal(shared.length, 1);
  const services = configured.services.filter((row) => row.customerId === shared[0].id);
  assert.equal(services.length, 2);
  const a = services.find((service) => service.amountCents === 321025);
  const b = services.find((service) => service.amountCents === 486500);
  assert.ok(a.projectId && b.projectId && a.projectId !== b.projectId);
  const newServices = configured.services.filter(
    (s) => !baseline.services.some((before) => before.id === s.id)
  );
  assert.deepEqual(newServices.map((s) => s.mode).sort(), ['monthly', 'monthly', 'none', 'oneoff']);
  assert.equal(forService(configured.installments, newServices.find((s) => s.mode === 'none').id).length, 0);
  assert.equal(
    forService(configured.installments, newServices.find((s) => s.mode === 'oneoff').id).length,
    1
  );
  assert.deepEqual(configured.incomes, baseline.incomes);

  await openProject(firstProject);
  await section('Clientes')
    .getByRole('button', { name: new RegExp(sharedClient) })
    .click();
  const serviceDialog = dialog(sharedClient);
  await serviceDialog.getByRole('button', { name: /Cobrar noviembre/ }).click();
  await serviceDialog.getByLabel('Fecha de cobro').fill('2026-11-05');
  await button(serviceDialog, 'Marcar como cobrada').click();
  await serviceDialog
    .getByRole('status')
    .filter({ hasText: /Cobro registrado/ })
    .waitFor();
  await button(serviceDialog, 'Cerrar').click();
  const collected = await snapshot();
  const payments = forService(collected.incomes, a.id);
  assert.equal(payments.length, 1);
  assert.equal(payments[0].paidOn, '2026-11-05');
  assert.equal(payments[0].amountCents, 321025);
  assert.equal(
    forService(collected.installments, a.id).find((i) => i.period === '2026-11').incomeId,
    payments[0].id
  );
  assert.deepEqual(forService(collected.installments, b.id), forService(configured.installments, b.id));
  assert.equal(total(collected.incomes) - total(configured.incomes), 321025);
  await nav('Finanzas').click();
  const effectiveInMonth = baseline.incomes
    .filter((i) => i.paidOn.startsWith('2026-11'))
    .reduce(
      (sum, i) => sum + (i.datePrecision === 'accumulated' ? (i.firstReceiptCents ?? 0) : i.amountCents),
      0
    );
  const monthlyIncome = section('Actividad del mes')
    .getByRole('button', { name: 'Ingresos', exact: true })
    .locator('../..')
    .locator('dd');
  assert.equal(Number(await monthlyIncome.getAttribute('data-cents')), effectiveInMonth + 321025);

  // El servicio demostrativo con pagos ya tiene historia antes de tener proyecto.
  const legacy = baseline.services.find(
    (s) => !s.projectId && baseline.incomes.some((i) => i.serviceId === s.id)
  );
  assert.ok(legacy, 'Se esperaba un servicio de muestra con ingresos previos.');
  const legacyClient = baseline.customers.find((c) => c.id === legacy.customerId);
  await openProject(firstProject);
  await associate('cliente');
  const linkService = dialog('Asociar cliente');
  await choose(linkService, 'Cómo asociar cliente', 'Traer un servicio y su historial');
  await choose(linkService, 'Servicio sin proyecto', new RegExp(legacyClient.name));
  await submitDialog(linkService, 'Asociar cliente');
  const linked = await snapshot();
  assert.equal(linked.services.length, configured.services.length);
  assert.equal(linked.services.find((s) => s.id === legacy.id).projectId, a.projectId);
  assert.deepEqual(forService(linked.installments, legacy.id), forService(baseline.installments, legacy.id));
  // El informe deriva el proyecto del servicio. El resto del ingreso histórico debe seguir intacto.
  assert.deepEqual(
    forService(linked.incomes, legacy.id),
    forService(baseline.incomes, legacy.id).map((income) => ({ ...income, projectId: a.projectId }))
  );

  const legacyDomain = baseline.domains.find((row) => !row.projectId);
  assert.ok(legacyDomain, 'Se esperaba un dominio demostrativo sin asociar.');
  await associate('dominio');
  const linkDomain = dialog('Asociar dominio');
  await choose(linkDomain, 'Dominio del proyecto', legacyDomain.name);
  await submitDialog(linkDomain, 'Asociar dominio');
  await associate('dominio');
  await linkDomain.getByLabel('Nombre del dominio').fill(domainName);
  await linkDomain.getByLabel('Vencimiento', { exact: true }).fill(today);
  await linkDomain.getByLabel('Período de renovación (meses)').fill('3');
  await submitDialog(linkDomain, 'Asociar dominio');
  const domains = await snapshot();
  assert.equal(domains.domains.length, baseline.domains.length + 1);
  assert.equal(domains.domains.find((d) => d.id === legacyDomain.id).projectId, a.projectId);
  assert.equal(domains.domains.find((d) => d.name === domainName).projectId, a.projectId);
  assert.deepEqual(domains.expenses, collected.expenses);
  if (capture) {
    await button(section('Checklists'), 'Asociar existente').click();
    await submitDialog(dialog('Asociar checklist'), 'Asociar checklist');
    const directory = await mkdtemp(join(tmpdir(), 'weekora-proyectos-demo-'));
    async function captureOverview(file, width, height) {
      await page.setViewportSize({ width, height });
      await waitForSavedWorkspace(page);
      const main = page.getByRole('main');
      const clipped = await main.evaluate((element) => element.scrollHeight - element.clientHeight);
      await page.setViewportSize({ width, height: height + Math.max(0, clipped) });
      await main.evaluate((element) => element.scrollTo(0, 0));
      await page.screenshot({ path: join(directory, file) });
    }
    await captureOverview('pulso-escritorio.png', 1360, 880);
    await captureOverview('pulso-movil.png', 390, 844);
    await page.setViewportSize({ width: 1390, height: 950 });
    console.log('Capturas ficticias', directory);
  }
  await section('Dominios')
    .getByRole('button', { name: new RegExp(domainName.replaceAll('.', '\\.')) })
    .click();
  const renewal = dialog(domainName);
  await button(renewal, 'Marcar como renovado').click();
  await renewal.getByLabel('Importe pagado (ARS)').fill('987.65');
  await renewal.getByLabel('Fecha de pago').fill('2026-11-06');
  assert.equal(await renewal.getByLabel('Próximo vencimiento').inputValue(), '2027-02-07');
  await button(renewal, 'Confirmar renovación').click();
  await renewal
    .getByRole('status')
    .filter({ hasText: /Renovación registrada/ })
    .waitFor();
  await button(renewal, 'Cerrar').click();
  const renewed = await snapshot();
  const newExpenses = renewed.expenses.filter((e) => !baseline.expenses.some((old) => old.id === e.id));
  assert.equal(newExpenses.length, 1);
  assert.equal(newExpenses[0].paidOn, '2026-11-06');
  assert.equal(newExpenses[0].amountCents, 98765);
  assert.equal(renewed.domains.find((d) => d.name === domainName).dueDate, '2027-02-07');
  const domainEvents = await filteredAgenda('Dominios');
  assert.equal(await domainEvents.filter({ hasText: domainName }).count(), 0);

  let deliveries = await filteredAgenda('Entregas');
  assert.equal(await deliveries.filter({ hasText: firstProject }).count(), 1);
  assert.equal(await deliveries.filter({ hasText: secondProject }).count(), 0);
  await deliveries.filter({ hasText: firstProject }).click();
  await page.getByRole('heading', { level: 1, name: firstProject }).waitFor();
  await button(section('Fechas del proyecto'), 'Marcar como entregado').click();
  const delivery = dialog('Marcar proyecto como entregado');
  await delivery.getByLabel('Fecha real de entrega').fill('2026-11-06');
  await submitDialog(delivery, 'Confirmar entrega');
  await button(section('Fechas del proyecto'), 'Reabrir entrega').waitFor();
  deliveries = await filteredAgenda('Entregas');
  assert.equal(await deliveries.filter({ hasText: firstProject }).count(), 0);
  await openProject(firstProject);
  await button(section('Fechas del proyecto'), 'Reabrir entrega').click();
  deliveries = await filteredAgenda('Entregas');
  assert.equal(await deliveries.filter({ hasText: firstProject }).count(), 1);
  assert.equal(await deliveries.filter({ hasText: secondProject }).count(), 0);
  console.log(
    'OK · Dos proyectos, tres modalidades, cobro independiente, historial asociado, renovación con un único gasto y entrega reversible en Agenda.'
  );
} finally {
  await browser.close();
}
