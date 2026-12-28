// Against the isolated Pulso web demo on port 5174.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const p = await browser.newPage({ viewport: { width: 1060, height: 760 }, reducedMotion: 'reduce' });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(12000);
  await p.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  const chat = p.locator('.pa-home'),
    f = chat.locator('.pa-composer textarea');
  const button = (name, el = chat) => el.getByRole('button', { name, exact: true });
  await f.waitFor();
  await chat.locator('.pf-context').click();
  const search = chat.getByRole('textbox', { name: 'Buscar proyecto o checklist' });
  await search.fill('estudio atlas');
  await search.press('ArrowDown');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  await f.fill('¿Qué reviso antes de publicar?');
  await f.press('Enter');
  const list = chat.locator('.pa-list-tasks');
  await list.waitFor();
  await f.fill('Borrador sin enviar');
  await list.click();
  const edit = chat.locator('.pa-task-editor');
  const names = edit.locator('textarea');
  await names.first().waitFor();
  assert.deepEqual(await names.evaluateAll((inputs) => inputs.map((el) => el.value)), [
    'Probar el formulario de contacto',
    'Revisar la portada',
    'Verificar la versión móvil',
    'Comprobar los enlaces del catálogo',
  ]);
  await button('Destino · Checklist', edit).waitFor();
  assert.ok(
    await names.first().evaluate((field) => {
      const style = getComputedStyle(field);
      const row = getComputedStyle(field.closest('.pa-task-row'));
      return (
        style.borderBottomWidth === '0px' && style.outlineStyle === 'none' && row.boxShadow.includes('inset')
      );
    })
  );
  const section = (root) => root.getByRole('combobox', { name: 'Sección de destino' });
  await section(edit).click();
  await p.getByRole('option', { name: 'Media' }).click();
  assert.equal(await section(edit).innerText(), 'Media');
  await section(edit).click();
  await p.keyboard.press('Escape');
  await section(edit).waitFor();
  await names.first().fill('Borrar esto');
  await names.first().press('Escape');
  await list.waitFor();
  assert.ok(await list.evaluate((el) => el === document.activeElement));
  assert.equal(await f.inputValue(), 'Borrador sin enviar');
  await chat.locator('[data-role=assistant] .pa-star').click();
  await button('Historial').click();
  const dialog = p.getByRole('dialog');
  async function checkSearch(input) {
    await input.click();
    assert.ok(
      await input.evaluate((el) => {
        const style = getComputedStyle(el.parentElement);
        return (
          getComputedStyle(el).outlineStyle === 'none' &&
          style.borderWidth === '1px' &&
          !style.boxShadow.includes('0px 0px 0px 6px') &&
          !!style.getPropertyValue('--field-shadow')
        );
      })
    );
  }
  await checkSearch(dialog.getByRole('searchbox'));
  await button('Favoritos', dialog).click();
  await checkSearch(dialog.getByRole('searchbox'));
  await button('Ver conversación', dialog).first().click();
  await button('Crear tareas', dialog).click();
  const tasks = dialog.locator('.pa-task-editor');
  await button('Destino · Checklist', tasks).waitFor();
  await section(tasks).click();
  await dialog.getByRole('option', { name: 'Alta' }).click();
  assert.equal(await section(tasks).innerText(), 'Alta');
  const first = tasks.locator('textarea').first();
  assert.equal(await first.inputValue(), 'Probar el formulario de contacto');
  await first.fill('');
  assert.ok(await button('Crear 4 tareas', tasks).isDisabled());
  await first.fill('Formulario revisado');
  await tasks.getByRole('checkbox').nth(1).uncheck();
  await tasks.getByRole('checkbox').nth(3).uncheck();
  // Simulate a concurrent deletion and an IPC reply lost after the subsequent save.
  await p.evaluate(() => {
    const ipc = window.__TAURI_INTERNALS__,
      invoke = ipc.invoke.bind(ipc);
    let removed,
      lost = false;
    ipc.invoke = async (cmd, payload) => {
      const action = payload?.action;
      if (action === 'saveTasks' && !removed) {
        removed = payload.args.checklistId;
        throw Error('Destino eliminado');
      }
      const result = await invoke(cmd, payload);
      if (action === 'contextIndex' && removed)
        result.checklists = result.checklists.filter((c) => c.id !== removed);
      if (action === 'saveTasks' && !lost) {
        lost = true;
        throw Error('Se perdió la respuesta');
      }
      return result;
    };
  });
  await button('Crear 2 tareas', tasks).click();
  await tasks.getByRole('alert').filter({ hasText: 'Destino eliminado' }).waitFor();
  await button('Destino · Elegir checklist', tasks).waitFor();
  assert.ok(await button('Crear 2 tareas', tasks).isDisabled());
  assert.equal(await first.inputValue(), 'Formulario revisado');
  await button('Destino · Elegir checklist', tasks).click();
  const search2 = tasks.getByRole('searchbox');
  await checkSearch(search2);
  await search2.fill('meridiano');
  await search2.press('Escape');
  await button('Destino · Elegir checklist', tasks).click();
  await search2.fill('meridiano');
  await search2.press('Enter');
  await button('Crear 2 tareas', tasks).dblclick();
  const groups = dialog.locator('.pa-task-group');
  await groups.first().locator('summary').click();
  assert.deepEqual(await groups.locator('button').allTextContents(), [
    'Formulario revisado',
    'Verificar la versión móvil',
  ]);
  await dialog
    .locator('.pa-rich-reply p')
    .first()
    .evaluate((el) => window.getSelection().selectAllChildren(el));
  await button('Crear tarea', dialog).click();
  await first.waitFor();
  assert.equal(await first.inputValue(), 'Revisá estos puntos antes de publicar.');
  await button('Destino · Elegir checklist', tasks).click();
  await search2.fill('meridiano');
  await search2.press('Enter');
  await button('Crear 1 tarea', tasks).click();
  await groups.nth(1).waitFor();
  await button('Cerrar', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await f.inputValue(), 'Borrador sin enviar');
  assert.equal(await chat.locator('.pa-task-group').count(), 2);
  await chat.locator('.pa-task-group').first().locator('summary').click();
  await button('Formulario revisado').click();
  await p.waitForFunction(() => document.activeElement?.value === 'Formulario revisado');
  assert.deepEqual(errors, []);
  console.log(
    'OK · Listas anidadas, foco, favoritos, selección, edición, destino, fragmentos, borrador y navegación.'
  );
} finally {
  await browser.close();
}
