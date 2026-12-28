// Reproduce el índice con documentos locales ficticios, incluidos perfiles guardados antes de Pulso.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const baseURL = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5173';
const storageKey = 'personal-workspace.preview.v1';
const task = (id, done = false) => ({ id, kind: 'task', done, text: id });
const project = { id: 'atlas', name: 'Estudio Atlas', color: 'ice', status: 'En desarrollo', groupId: 'grupo' };
const lists = [
  { id: 'entrega', name: 'Entrega', projectId: 'atlas', color: 'ice',
    loose: [task('Preparar archivos')], sections: [] },
  { id: 'revision', name: 'Revisión', projectId: 'atlas', color: 'mint',
    loose: [task('Tomar notas', true)], sections: [{ id: 'visual', title: 'Visual', blocks: [task('Revisar contraste')] }] },
  { id: 'diario', name: 'Diario', color: 'rose', loose: [task('Leer')], sections: [] },
];
const fixture = { version: 2, theme: 'mineral', lastProject: project.id, lastChecklist: 'revision',
  ungroupedCollapsed: false, groups: [{ id: 'grupo', name: 'Estudio', collapsed: true }],
  projects: [project], checklists: lists };

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  const main = page.getByRole('main');
  const resume = main.getByRole('region', { name: 'Retomar', exact: true });
  const action = name => resume.getByRole('button', { name, exact: true });
  async function openIndex(data) {
    await page.evaluate(([key, doc]) => localStorage.setItem(key, JSON.stringify(doc)), [storageKey, data]);
    await page.reload();
    await nav.getByRole('button', { name: 'Proyectos', exact: true }).click();
    await main.getByRole('heading', { name: 'Proyectos', exact: true, level: 1 }).waitFor();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), JSON.stringify(data));
  }

  await openIndex(fixture);
  await resume.getByText('Revisar contraste', { exact: true }).waitFor();
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1360, height: 880 }, { width: 780, height: 480 }]) {
    await page.setViewportSize(viewport);
    await action('Abrir checklist').scrollIntoViewIfNeeded();
    assert.ok(await action('Abrir checklist').evaluate(button => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }), 'El acceso para retomar debe quedar libre de las cápsulas');
    assert.ok(await main.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  const search = main.getByRole('textbox', { name: 'Buscar proyecto' });
  await search.fill('atlas');
  await resume.waitFor({ state: 'hidden' });
  await main.getByRole('region', { name: 'Estudio', exact: true }).getByRole('button', { name: /^Estudio Atlas/ }).waitFor();
  await search.fill('');
  await action('Abrir checklist').focus();
  await page.keyboard.press('Enter');
  await main.getByRole('heading', { name: 'Revisión', exact: true, level: 1 }).waitFor();
  await main.getByRole('button', { name: 'Proyectos', exact: true }).click();
  await action('Abrir checklist').waitFor();

  const groupFilter = main.getByRole('combobox', { name: 'Filtrar por grupo' });
  await groupFilter.click();
  await page.getByRole('option', { name: 'Estudio', exact: true }).click();
  await resume.waitFor({ state: 'hidden' });
  await groupFilter.click();
  await page.getByRole('option', { name: 'Todos los grupos', exact: true }).click();
  await action('Abrir checklist').waitFor();

  await openIndex({ ...fixture, theme: 'orbital', lastChecklist: 'diario' });
  await resume.getByText('Preparar archivos', { exact: true }).waitFor();
  await action('Abrir checklist').click();
  await main.getByRole('heading', { name: 'Entrega', exact: true, level: 1 }).waitFor();
  // Abrir la checklist anterior cambia la última usada. Esperar el guardado antes de cambiar la muestra.
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).lastChecklist === 'entrega', storageKey);
  const finished = { ...lists[0], loose: [task('Preparar archivos', true)] };
  await openIndex({ ...fixture, checklists: [finished, lists[1]], lastChecklist: finished.id });
  await resume.getByText('Revisar contraste', { exact: true }).waitFor();
  await openIndex({ ...fixture, checklists: [finished], lastChecklist: finished.id });
  await action('Abrir proyecto').click();
  await main.getByRole('heading', { name: project.name, exact: true, level: 1 }).waitFor();
  await openIndex({ ...fixture, lastChecklist: '', checklists: [] });
  await action('Abrir proyecto').waitFor();
  await openIndex({ ...fixture, lastProject: '' });
  await resume.waitFor({ state: 'hidden' });
  await openIndex({ ...fixture, lastChecklist: '', lastProject: '', checklists: [], projects: [], groups: [] });
  await main.getByRole('button', { name: 'Nuevo proyecto', exact:true }).click();
  await page.getByRole('dialog', { name: 'Nuevo proyecto', exact: true }).waitFor();
  console.log('OK: Retomar selecciona la checklist y tarea esperadas, admite filtros y teclado y vuelve al índice.');
} finally {
  await browser.close();
}
