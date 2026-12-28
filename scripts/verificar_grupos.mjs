// Datos ficticios en un contexto de navegador nuevo; no abre el perfil personal.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { waitForSavedWorkspace } from './profile-controls.mjs';
const browser = await chromium.launch({ channel: 'msedge', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.setDefaultTimeout(10000);
  const key = 'personal-workspace.preview.v1';
  const legacy = {version:1, lastProject:'atlas',theme:'mineral',projects:[{
    id:'atlas',name:'Estudio Atlas',status:'En desarrollo',color:'ice',group:' Estudios ',
    loose:[{id:'antigua',kind:'paragraph',text:'Nota de ejemplo',done:false}],sections:[],
  }]};
  await page.addInitScript(({key, legacy}) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(legacy));
  }, {key,legacy});
  const nav = (name) => page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name, exact: true });
  const choose = async (dialog, field, name) => {
    await dialog.getByRole('combobox', { name: field, exact: true }).click();
    await page.getByRole('option', { name, exact: true }).click();
  };
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174');
  await nav('Proyectos').click();
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'Nuevo proyecto' });
  await create.getByLabel('Nombre del proyecto').fill('Prueba de grupos');
  assert.equal(await create.getByRole('radio').count(), 12);
  await create.getByRole('radio', { name: 'Coral', exact: true }).check();
  await choose(create, 'Grupo', 'Crear otro grupo…');
  await create.getByLabel('Nombre del grupo', { exact: true }).fill('Programas');
  await create.getByRole('button', { name: 'Crear proyecto', exact: true }).click();
  await page.getByRole('button', { name: 'Editar proyecto', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Editar proyecto' });
  await choose(edit, 'Grupo', 'Crear otro grupo…');
  await edit.getByLabel('Nombre del grupo', { exact: true }).fill('  Tiendas   online  ');
  await edit.getByRole('radio', { name: 'Turquesa', exact: true }).check();
  await edit.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
  await nav('Proyectos').click();
  await page.getByRole('region', { name: 'Tiendas online', exact: true }).waitFor();
  await choose(page, 'Filtrar por grupo', 'Tiendas online');
  assert.equal(await page.locator('.project-line').count(), 1);
  // Esperar a que termine el guardado antes de simular la reapertura.
  await waitForSavedWorkspace(page);
  await page.reload();
  await nav('Proyectos').click();
  await page.getByRole('region', { name: 'Tiendas online', exact: true }).waitFor();
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('personal-workspace.preview.v1')));
  const original = await read();
  const project = original.projects.find((p) => p.name === 'Prueba de grupos');
  assert.equal(project.color, 'teal');
  assert.equal(original.version, 2);
  assert.equal(original.theme, legacy.theme);
  assert.equal(original.groups.find((g) => g.id === project.groupId).name, 'Tiendas online');
  assert.equal(await page.getByRole('button', { name: 'Plegar grupo Tiendas online' }).count(), 1);
  assert.equal(original.checklists.length, 1);
  assert.deepEqual(original.checklists[0].loose,legacy.projects[0].loose);
  await page.locator('.project-line').filter({ hasText: 'Estudio Atlas' }).click();
  await page.getByRole('button', { name: 'Editar proyecto', exact: true }).click();
  await choose(edit, 'Grupo', 'Programas');
  await edit.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
  await waitForSavedWorkspace(page);
  const updated = await read();
  const after = updated.projects.find((p) => p.id === 'atlas');
  assert.deepEqual(updated.checklists,original.checklists);
  assert.equal(updated.groups.find((g) => g.id === after.groupId).name, 'Programas');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'pulso');
  await page.getByRole('button', { name: 'Editar proyecto', exact: true }).click();
  for (const width of [1360, 780, 390]) {
    await page.setViewportSize({ width, height: width === 780 ? 480 : 900 });
    assert.equal(await edit.evaluate((e) => e.scrollWidth > e.clientWidth), false);
    const palette = await edit.locator('.swatch > span').evaluateAll((es) => es.map((e) => getComputedStyle(e).backgroundColor));
    assert.equal(new Set(palette).size, 12);
  }
  await edit.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await page.setViewportSize({ width: 1360, height: 900 });
  await nav('Proyectos').click();
  const programGroup = page.getByRole('region', { name: 'Programas', exact: true });
  const toggle = programGroup.getByRole('button', { name: /^(Plegar|Desplegar) grupo Programas$/ });
  const probeCollapse = (trigger) => trigger.evaluate(async (button) => {
    const list = document.getElementById(button.getAttribute('aria-controls'));
    const heights = [list.getBoundingClientRect().height];
    button.click();
    const inertAtClick = await new Promise((resolve) => queueMicrotask(() => resolve(list.inert)));
    const start = performance.now();
    while (performance.now() - start < 320) {
      await new Promise(requestAnimationFrame);
      heights.push(list.getBoundingClientRect().height);
    }
    return {inertAtClick, mid:heights.some((h) => h > 0.2 && h < heights[0] - 0.2), end:heights.at(-1)};
  });
  await page.emulateMedia({reducedMotion:'no-preference'});
  const normal = await probeCollapse(toggle);
  assert(normal.inertAtClick && normal.mid && normal.end === 0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await toggle.click();
  const reduced = await probeCollapse(toggle);
  assert(reduced.inertAtClick && !reduced.mid && reduced.end === 0);
  await waitForSavedWorkspace(page);
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.equal(await programGroup.getByRole('button', { name: /Estudio Atlas/ }).count(), 0);
  await page.getByRole('button',{name:'Renombrar grupo Programas'}).click();
  const rename = page.getByRole('dialog',{name:'Renombrar grupo'});
  await rename.getByLabel('Nombre del grupo').fill(' tiendas online ');
  assert.equal(await rename.getByRole('button',{name:'Guardar nombre'}).isDisabled(),true);
  await rename.getByLabel('Nombre del grupo').fill('Laboratorio');
  await rename.getByRole('button',{name:'Guardar nombre'}).click();
  await waitForSavedWorkspace(page);
  await page.reload();
  const renamed = (await read()).groups.find((g) => g.id === after.groupId);
  assert.equal(renamed.name,'Laboratorio');
  assert.equal(renamed.collapsed,true);
  await nav('Checklists').click();
  await page.getByRole('button',{name:'Nueva checklist',exact:true}).click();
  const addList = page.getByRole('dialog',{name:'Nueva checklist'});
  await addList.getByLabel('Nombre de la checklist').fill('Lista independiente');
  await addList.getByRole('button',{name:'Crear checklist'}).click();
  await page.getByRole('heading',{name:'Lista independiente'}).waitFor();
  await page.getByRole('button',{name:'Editar checklist',exact:true}).click();
  const listForm=page.getByRole('dialog',{name:'Editar checklist'});
  await choose(listForm,'Proyecto asociado','Estudio Atlas');
  await listForm.getByRole('button',{name:'Guardar cambios'}).click();
  await nav('Checklists').click();
  await choose(page,'Filtrar por proyecto','Estudio Atlas');
  assert.equal(await page.locator('.checklist-library-row').count(),2);
  await page.getByRole('button',{name:'Editar checklist Lista independiente'}).click();
  await choose(listForm,'Proyecto asociado','Sin proyecto');
  await listForm.getByRole('button',{name:'Guardar cambios'}).click();
  await choose(page,'Filtrar por proyecto','Sin proyecto');
  await page.getByLabel('Buscar checklist').fill('independiente');
  assert.equal(await page.locator('.checklist-library-row').count(),1);
  await waitForSavedWorkspace(page);
  assert.deepEqual((await read()).checklists.find((c) => c.id==='legacy-checklist:atlas').loose,legacy.projects[0].loose);
  const longGroup = 'grupo-con-scroll';
  const longProjects = Array.from({ length: 30 }, (_, index) => ({
    id: 'proyecto-scroll-' + index, name: 'Proyecto ficticio ' + index,
    status: 'En desarrollo', color: 'ice', groupId: longGroup,
  }));
  await page.evaluate(([key, group, projects]) => {
    const workspace = JSON.parse(localStorage.getItem(key));
    workspace.groups = [{ id: group, name: 'Grupo largo', collapsed: true }];
    workspace.projects = projects;
    workspace.checklists = [];
    workspace.lastProject = '';
    workspace.lastChecklist = '';
    localStorage.setItem(key, JSON.stringify(workspace));
  }, [key, longGroup, longProjects]);
  await page.reload();
  await nav('Proyectos').click();
  const main = page.getByRole('main');
  const layout = () => main.evaluate(element => ({
    scrollbar: element.scrollHeight > element.clientHeight,
    width: element.clientWidth,
    filterX: element.querySelector('[aria-label="Filtrar por estado"]').getBoundingClientRect().x,
  }));
  const collapsed = await layout();
  assert.equal(collapsed.scrollbar, false);
  await page.getByRole('button', { name: 'Desplegar grupo Grupo largo' }).click();
  assert.deepEqual(await layout(), { ...collapsed, scrollbar: true }, 'Al aparecer el scroll, el ancho y el filtro deben conservar su posición');
  await page.getByRole('button', { name: 'Plegar grupo Grupo largo' }).click();
  assert.deepEqual(await layout(), collapsed, 'Al desaparecer el scroll, el contenido debe seguir en el mismo lugar');
  console.log('OK: migración v1 idempotente, grupos plegables y renombrables, asociación de checklists, paleta, filtros y reapertura.');
} finally {
  await browser.close();
}
