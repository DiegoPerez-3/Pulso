// Prueba integral de alta, edición, reasignación y baja en la interfaz (perfil aislado).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { waitForSavedWorkspace } from './profile-controls.mjs';

const baseURL = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5173';
const profile = randomUUID();
const today = '2026-11-07';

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

  async function snapshot() {
    const response = await context.request.post('/__weekora/finance', {
      data: { profile, today },
      timeout: 180_000,
    });
    const data = await response.json();
    assert.ok(response.ok(), data.error || 'Falló la lectura de finanzas.');
    return data;
  }

  const nav = (name) =>
    page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name, exact: true });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const dialog = (name) => page.getByRole('dialog', { name, exact: true });
  const section = (name) => page.getByRole('region', { name, exact: true });

  async function choose(scope, field, option) {
    await scope.getByRole('combobox', { name: field, exact: true }).click();
    await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  }

  async function submitDialog(dlg, label) {
    await button(dlg, label).click();
    await Promise.race([
      dlg.waitFor({ state: 'hidden' }),
      dlg
        .getByRole('alert')
        .waitFor()
        .then(async () => {
          throw new Error(await dlg.getByRole('alert').innerText());
        }),
    ]);
  }

  await page.goto(baseURL);
  await page.getByRole('heading', { name: 'Pulso', level: 1, exact: true }).waitFor();
  const baseSnap = await snapshot();

  // 1. Finanzas -> Empresa: gasto manual crear, editar y eliminar; ingreso manual crear, editar y anular.
  await nav('Finanzas').click();
  await button(page, 'Registrar').click();
  const newExp = dialog('Registrar movimiento');
  await newExp.getByLabel('Descripción').fill('Servidor de pruebas');
  await newExp.getByLabel('Fecha de pago').fill('2026-11-05');
  await newExp.getByLabel('Importe (ARS)').fill('150,00');
  await submitDialog(newExp, 'Registrar gasto');

  let snap = await snapshot();
  assert.equal(snap.expenses.length, baseSnap.expenses.length + 1);
  const createdExp = snap.expenses.find((e) => e.description === 'Servidor de pruebas');
  assert.equal(createdExp.amountCents, 15000);

  await section('Últimos movimientos')
    .getByRole('button', { name: /Servidor de pruebas/ })
    .click();
  const editExp = dialog('Editar gasto');
  await editExp.getByLabel('Descripción').fill('Servidor corregido');
  await editExp.getByLabel('Importe (ARS)').fill('225,50');
  await submitDialog(editExp, 'Guardar cambios');
  snap = await snapshot();
  assert.equal(snap.expenses.find((e) => e.id === createdExp.id).amountCents, 22550);

  await section('Últimos movimientos')
    .getByRole('button', { name: /Servidor corregido/ })
    .click();
  const delExp = dialog('Editar gasto');
  await button(delExp, 'Anular gasto').click();
  await submitDialog(dialog('Anular gasto'), 'Confirmar anulación');
  snap = await snapshot();
  assert.equal(snap.expenses.length, baseSnap.expenses.length);

  await button(page, 'Registrar').click();
  const newInc = dialog('Registrar movimiento'); await button(newInc,'Ingreso').click();
  await choose(newInc, 'Cliente', 'Crear cliente nuevo');
  await newInc.getByLabel('Nombre del cliente').fill('Estudio Nuevo QA');
  await newInc.getByLabel('Descripción').fill('Consultoría inicial');
  await newInc.getByLabel('Fecha efectiva de cobro').fill('2026-11-06');
  await newInc.getByLabel('Importe (ARS)').fill('120,00');
  await submitDialog(newInc, 'Registrar ingreso');

  snap = await snapshot();
  const createdInc = snap.incomes.find((i) => i.description === 'Consultoría inicial');
  assert.ok(createdInc);
  assert.equal(createdInc.amountCents, 12000);

  await section('Últimos movimientos')
    .getByRole('button', { name: /Consultoría inicial/ })
    .click();
  const editInc = dialog('Editar ingreso');
  await editInc.getByLabel('Descripción').fill('Consultoría ajustada');
  await editInc.getByLabel('Importe (ARS)').fill('180,00');
  await submitDialog(editInc, 'Guardar cambios');
  snap = await snapshot();
  assert.equal(snap.incomes.find((i) => i.id === createdInc.id).amountCents, 18000);

  await section('Últimos movimientos')
    .getByRole('button', { name: /Consultoría ajustada/ })
    .click();
  const voidInc = dialog('Editar ingreso');
  await button(voidInc, 'Anular ingreso').click();
  await submitDialog(dialog('Anular ingreso'), 'Confirmar anulación');
  snap = await snapshot();
  assert.equal(snap.incomes.length, baseSnap.incomes.length);

  // 2. Finanzas -> Personal: suscripción crear, confirmar débito, editar/eliminar débito, detener, reactivar, editar, eliminar.
  await choose(page,'Espacio financiero','Personal');
  await button(section('Suscripciones'), 'Nueva suscripción').click();
  const newSub = dialog('Nueva suscripción personal');
  await newSub.getByLabel('Nombre del servicio').fill('Hosting Cloud QA');
  await choose(newSub, 'Moneda del plan', 'Dólares (USD)');
  await newSub.getByLabel('Precio del plan (USD)').fill('15,00');
  await newSub.getByLabel('Próximo vencimiento').fill('2026-11-07');
  await submitDialog(newSub, 'Crear suscripción');

  await section('Próximos compromisos')
    .getByRole('button', { name: /Hosting Cloud QA/ })
    .click();
  const subDlg = dialog('Hosting Cloud QA');
  await button(subDlg, 'Confirmar débito').click();
  await subDlg.getByLabel('Importe final en pesos (ARS)').fill('19500');
  await subDlg.getByLabel('Fecha del débito').fill('2026-11-07');
  await button(subDlg, 'Registrar pago').click();
  await subDlg
    .getByRole('status')
    .filter({ hasText: /Pago personal registrado/ })
    .waitFor();

  await button(subDlg, 'Editar').click();
  await subDlg.getByLabel('Importe en pesos (ARS)').fill('20100');
  await button(subDlg, 'Guardar pago').click();
  await subDlg
    .getByRole('status')
    .filter({ hasText: /Pago actualizado/ })
    .waitFor();

  await button(subDlg, 'Eliminar').click();
  await button(subDlg, 'Confirmar').click();
  await subDlg
    .getByRole('status')
    .filter({ hasText: /Pago eliminado/ })
    .waitFor();

  await button(subDlg, 'Dejar de seguir').click();
  await button(subDlg, 'Confirmar baja del seguimiento').click();
  await subDlg
    .getByRole('status')
    .filter({ hasText: /Se detuvo el seguimiento/ })
    .waitFor();
  await button(subDlg, 'Cerrar').click();

  await page.locator('details.finance-disclosure summary').click();
  await page
    .locator('details.finance-disclosure')
    .getByRole('button', { name: /Hosting Cloud QA/ })
    .click();
  const stoppedSubDlg = dialog('Hosting Cloud QA');
  await button(stoppedSubDlg, 'Volver a seguir').click();
  await stoppedSubDlg
    .getByRole('status')
    .filter({ hasText: /Seguimiento reactivado/ })
    .waitFor();

  await button(stoppedSubDlg, 'Editar suscripción').click();
  await stoppedSubDlg.getByLabel('Nombre del servicio').fill('Hosting Cloud Pro');
  await choose(stoppedSubDlg, 'Moneda', 'Pesos (ARS)');
  await stoppedSubDlg.getByLabel('Precio del plan (ARS)').fill('22000');
  await button(stoppedSubDlg, 'Guardar suscripción').click();
  const proSubDlg = dialog('Hosting Cloud Pro');
  await proSubDlg
    .getByRole('status')
    .filter({ hasText: /Suscripción actualizada/ })
    .waitFor();

  await button(proSubDlg, 'Eliminar suscripción').click();
  await submitDialog(proSubDlg, 'Confirmar eliminación');

  // 3. Vencimientos -> Clientes (alta independiente + edición de cliente y servicio + baja) y Dominios.
  await nav('Agenda').click();
  await button(page.getByRole('group', { name: 'Secciones de vencimientos' }), 'Clientes').click();
  await button(section('Clientes'), 'Nuevo cliente').click();
  const newCli = dialog('Nuevo cliente');
  await newCli.getByLabel('Nombre del cliente').fill('Cliente Independiente');
  await choose(newCli, 'Servicio inicial', 'Definir un servicio inicial');
  await newCli.getByLabel('Importe (ARS)').fill('10000');
  await newCli
    .getByLabel('Vencimiento del pago')
    .or(newCli.getByLabel('Primer vencimiento'))
    .fill('2026-11-10');
  await submitDialog(newCli, 'Crear cliente');

  await section('Clientes')
    .getByRole('button', { name: /Cliente Independiente/ })
    .click();
  const cliDlg = dialog('Cliente Independiente');
  await button(cliDlg, 'Editar cliente').click();
  await cliDlg.getByLabel('Nombre del cliente').fill('Cliente Editado');
  await button(cliDlg, 'Guardar nombre').click();
  const cliEditDlg = dialog('Cliente Editado');
  await cliEditDlg
    .getByRole('status')
    .filter({ hasText: /Nombre del cliente actualizado/ })
    .waitFor();

  await cliEditDlg.getByRole('button', { name: /Ver servicio/ }).click();
  await button(cliEditDlg, 'Editar servicio').click();
  await cliEditDlg.getByLabel('Cuota mensual (ARS)').fill('12500');
  await cliEditDlg.getByLabel('Día de cobro').fill('15');
  await button(cliEditDlg, 'Guardar servicio').click();
  await cliEditDlg
    .getByRole('status')
    .filter({ hasText: /Servicio actualizado/ })
    .waitFor();

  await button(cliEditDlg, 'Eliminar servicio').click();
  await button(cliEditDlg, 'Confirmar eliminación').click();
  await button(cliEditDlg, 'Eliminar cliente').click();
  await submitDialog(cliEditDlg, 'Confirmar eliminación');

  // Dominio independiente: alta, edición (nombre + tracking) y baja.
  await button(page.getByRole('group', { name: 'Secciones de vencimientos' }), 'Dominios').click();
  await button(section('Dominios'), 'Nuevo dominio').click();
  const newDom = dialog('Nuevo dominio');
  await newDom.getByLabel('Nombre del dominio').fill('crud-prueba.example');
  await newDom.getByLabel('Vencimiento', { exact: true }).fill('2026-11-09');
  await submitDialog(newDom, 'Crear dominio');

  await section('Dominios')
    .getByRole('button', { name: /crud-prueba\.example/ })
    .click();
  const domDlg = dialog('crud-prueba.example');
  await button(domDlg, 'Editar seguimiento').click();
  await domDlg.getByLabel('Nombre del dominio').fill('crud-editado.example');
  await button(domDlg, 'Guardar seguimiento').click();
  const domEditDlg = dialog('crud-editado.example');
  await domEditDlg
    .getByRole('status')
    .filter({ hasText: /Seguimiento del dominio actualizado/ })
    .waitFor();
  await button(domEditDlg, 'Eliminar dominio').click();
  await submitDialog(domEditDlg, 'Confirmar eliminación');

  // 4. Avisos: crear, verificar visibilidad en Inicio -> Requiere atención, eliminar desde Inicio.
  await button(page.getByRole('group', { name: 'Secciones de vencimientos' }), 'Avisos').click();
  await button(section('Avisos'), 'Nuevo aviso').click();
  const newRem = dialog('Nuevo aviso');
  await newRem.getByLabel('Título').fill('Renovar certificado SSL');
  await newRem.getByLabel('Fecha').fill(today);
  await submitDialog(newRem, 'Crear aviso');

  await nav('Inicio').click();
  await page.getByRole('button', { name: 'Ver todos los pendientes', exact: true }).click();
  const priority = dialog('Requiere atención');
  await priority.getByRole('button', { name: /Renovar certificado SSL/ }).click();
  const editRem = dialog('Editar aviso');
  await submitDialog(editRem, 'Eliminar aviso');
  await page.getByRole('button', { name: 'Ver todos los pendientes', exact: true }).click();
  assert.equal(await priority.getByRole('button', { name: /Renovar certificado SSL/ }).count(), 0);
  await button(priority, 'Cerrar').click();

  // 5. Checklists y Editor: crear checklist, secciones, reordenar sección, convertir bloque, borrar sección no vacía, borrar checklist.
  await nav('Checklists').click();
  await button(page, 'Nueva checklist').click();
  const newChk = dialog('Nueva checklist');
  await newChk.getByLabel('Nombre de la checklist').fill('Checklist CRUD');
  await submitDialog(newChk, 'Crear checklist');

  await button(page, 'Nueva sección').click();
  await page.getByLabel('Nombre de la sección').last().fill('Primera');
  await page.getByLabel('Nombre de la sección').last().press('Enter');
  await button(page, 'Nueva sección').click();
  await page.getByLabel('Nombre de la sección').last().fill('Segunda');
  await page.getByLabel('Nombre de la sección').last().press('Enter');

  const sec1 = page.locator('.wk-group').filter({ has: page.locator('input[value="Primera"]') });
  await button(sec1, 'Agregar tarea').click();
  await sec1.getByLabel('Texto de la tarea').fill('Bloque convertible');

  await button(sec1, 'Opciones del bloque').click();
  await button(sec1, 'Convertir en párrafo').click();
  await sec1.getByLabel('Texto del párrafo').waitFor();

  await button(page, 'Subir sección Segunda').click();
  assert.equal(
    await page.locator('.wk-group input[aria-label="Nombre de la sección"]').first().inputValue(),
    'Segunda'
  );

  await button(page, 'Eliminar sección Primera').click();
  const delSecDlg = dialog('Eliminar sección');
  await submitDialog(delSecDlg, 'Mover bloques a Sin sección');
  assert.equal(
    await section('Sin sección').getByLabel('Texto del párrafo').inputValue(),
    'Bloque convertible'
  );

  await button(page, 'Editar checklist').click();
  const editChk = dialog('Editar checklist');
  await button(editChk, 'Eliminar checklist').click();
  await submitDialog(editChk, 'Confirmar eliminación');

  // 6. Grupos y Proyectos: crear grupo, crear proyecto en grupo, asociar dominio, eliminar proyecto (desvinculando dominio) y eliminar grupo.
  await nav('Proyectos').click();
  await button(page, 'Nuevo grupo').click();
  const newGrp = dialog('Nuevo grupo');
  await newGrp.getByLabel('Nombre del grupo').fill('Grupo QA');
  await submitDialog(newGrp, 'Crear grupo');

  await button(page, 'Nuevo proyecto').click();
  const newProj = dialog('Nuevo proyecto');
  await newProj.getByLabel('Nombre del proyecto').fill('Proyecto Temporal');
  await choose(newProj, 'Grupo', 'Grupo QA');
  await submitDialog(newProj, 'Crear proyecto');

  await button(page, 'Opciones del proyecto').click();
  await button(dialog('Opciones del proyecto'), 'Asociar dominio').click();
  const linkDom = dialog('Asociar dominio');
  await linkDom.getByLabel('Nombre del dominio').fill('temporal-proyecto.example');
  await linkDom.getByLabel('Vencimiento', { exact: true }).fill('2026-12-01');
  await submitDialog(linkDom, 'Asociar dominio');

  await button(page, 'Editar proyecto').click();
  const editProj = dialog('Editar proyecto');
  await button(editProj, 'Eliminar proyecto').click();
  await submitDialog(editProj, 'Confirmar eliminación');

  snap = await snapshot();
  const unlinkedDom = snap.domains.find((d) => d.name === 'temporal-proyecto.example');
  assert.ok(unlinkedDom);
  assert.equal(unlinkedDom.projectId, null);

  await page.getByRole('button', { name: 'Renombrar grupo Grupo QA' }).click();
  const grpDlg = dialog('Renombrar grupo');
  await button(grpDlg, 'Eliminar grupo').click();
  await submitDialog(grpDlg, 'Confirmar eliminación');
  await waitForSavedWorkspace(page);

  console.log(
    'OK: CRUD completo verificado en gastos, ingresos, suscripciones, pagos, clientes, servicios, dominios, avisos, checklists, secciones, bloques, grupos y proyectos.'
  );
} finally {
  await browser.close();
}
