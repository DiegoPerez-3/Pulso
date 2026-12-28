// Ejecutar con la demo local de Pulso. Todos los documentos viven en un perfil efímero.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 768 },
    reducedMotion: 'no-preference',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(6000);
  const main = page.locator('#workspace');
  const button = (name, root = main) => root.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, page.locator('.floating-nav-pill')).click();
  const search = main.locator('.search-field input');
  const lines = main.locator('.project-line');
  const editBack = main.locator('.wk-editor .wk-back');
  const projectBack = main.locator('.overview-back');
  const focused = (el) => el.evaluate((node) => node === document.activeElement);
  const complete = main.locator('.wk-completion');
  const settle = () =>
    main.evaluate(async (el) => {
      const motions = el
        .getAnimations({ subtree: true })
        .filter((a) => a.effect.getTiming().iterations === 1);
      await Promise.allSettled(motions.map((a) => a.finished));
    });
  const choose = async (name, value) => {
    await main.getByRole('combobox', { name }).click();
    await page.getByRole('option', { name: value, exact: true }).click();
  };
  const scroll = () => main.evaluate((el) => el.scrollTop);
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('personal-workspace.preview.v1')));
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  await nav('Proyectos');
  await search.waitFor();
  await settle();
  for (const [width, height] of [
    [1360, 768],
    [900, 650],
    [430, 680],
    [360, 700],
  ]) {
    await page.setViewportSize({ width, height });
    const box = () =>
      search.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      });
    const initial = await box();
    for (const term of ['A', 'Atlas', 'No hay coincidencias', '']) {
      await search.fill(term);
      assert.deepEqual(await box(), initial);
      assert.ok(await focused(search));
      assert.equal(await main.locator('.project-resume').count(), term ? 0 : 1);
      assert.ok(await main.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    }
  }
  await page.setViewportSize({ width: 1360, height: 1000 });
  await search.fill('Atlas');
  await choose('Filtrar por grupo', 'Sin grupo');
  await choose('Filtrar por estado', 'En desarrollo');
  assert.equal(await lines.count(), 1);
  await lines.first().press('Enter');
  const fromProject = main.locator('.overview-row[data-work-key]').first();
  await fromProject.click();
  await editBack.click();
  assert.ok(await focused(fromProject));
  await projectBack.click();
  assert.ok(await focused(lines.first()));
  assert.equal(await search.inputValue(), 'Atlas');
  assert.deepEqual(await main.getByRole('combobox').allInnerTexts(), ['Sin grupo', 'En desarrollo']);
  await lines.first().click();
  await nav('Proyectos');
  assert.equal(await search.inputValue(), '');
  const resume = main.locator('.resume-project button');
  await resume.click();
  await settle();
  const sections = main.locator('.wk-group:not([data-section-id="loose"])');
  const first = sections.first(),
    second = sections.last();
  const note = first.getByLabel('Texto del párrafo');
  await note.press('End');
  await page.keyboard.insertText(' Prueba');
  const text = await note.inputValue();
  assert.ok(text.endsWith(' Prueba'));
  assert.equal(await note.evaluate((el) => el.selectionStart), text.length);
  // Mover la nota con el asa y devolverla con el menú de teclado.
  const handle = await first.locator('.wk-handle').nth(1).boundingBox();
  const dest = await second.locator('.wk-block').first().boundingBox();
  const x = handle.x + handle.width / 2,
    y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 9, y, { steps: 3 });
  await page.mouse.move(dest.x + dest.width * 0.62, dest.y + dest.height * 0.2, { steps: 16 });
  await second.locator('.wk-gap.is-target').waitFor();
  await page.mouse.up();
  assert.equal(await second.locator('textarea').first().inputValue(), text);
  // dnd-kit descarta los clics durante 50 ms tras soltar. Espacio activa al soltar la tecla.
  await second.locator('.wk-options').first().press('Space', { delay: 65 });
  await page.getByRole('combobox', { name: 'Mover a sección' }).press('Enter');
  const activeOption = (name) =>
    page.getByRole('option', { name, exact: true }).and(page.locator(':focus')).waitFor();
  await activeOption('Media');
  await page.keyboard.press('ArrowUp');
  await activeOption('Alta');
  await page.keyboard.press('Enter');
  await note.waitFor();
  assert.ok(await focused(note));
  assert.equal(await first.locator('textarea').last().inputValue(), text);
  await page.waitForFunction((value) => {
    const data = JSON.parse(localStorage.getItem('personal-workspace.preview.v1'));
    return (
      data.checklists.find((list) => list.projectId === 'atlas').sections[0].blocks.at(-1).text === value
    );
  }, text);
  await editBack.click();
  assert.ok(await focused(resume));

  // Registrar las animaciones al crearse para no depender de la velocidad del navegador.
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    window.fills = [];
    Element.prototype.animate = function (frames, timing) {
      if (this.matches('[data-fraction]'))
        window.fills.push({
          key: this.closest('[data-work-key]').dataset.workKey,
          from: frames[0].transform,
          to: frames[1].transform,
        });
      return animate.call(this, frames, timing);
    };
  });
  const fills = () => page.evaluate(() => window.fills.splice(0));
  const group = main.locator('.group-toggle').first();
  await group.click();
  await settle();
  await group.click();
  await settle();
  assert.deepEqual(await fills(), []);
  await nav('Checklists');
  assert.equal((await fills()).length, 2);
  await search.fill('Check');
  await choose('Filtrar por proyecto', 'Casa Norte');
  assert.deepEqual(await fills(), []);
  await lines.first().click();
  const task = main.getByRole('checkbox', { name: /^Completar / }).first();
  await task.click();
  await complete.waitFor();
  assert.match(await main.locator('.wk-progress').innerText(), /2 de 2/);
  await editBack.click();
  assert.ok(await focused(lines.first()));
  assert.equal(await search.inputValue(), 'Check');
  assert.equal(await main.getByRole('combobox').innerText(), 'Casa Norte');
  const changed = await fills();
  assert.equal(changed.length, 1);
  assert.equal(changed[0].from, 'scaleX(0.5)');
  assert.equal(changed[0].to, 'scaleX(1)');
  await lines.first().click();
  assert.equal(await complete.count(), 0);
  await main.locator('.wk-disclosure').click();
  await main.getByRole('checkbox', { name: /^Reabrir Revisar el formulario/ }).click();
  assert.match(await main.locator('.wk-progress').innerText(), /1 de 2/);
  await task.click();
  await complete.waitFor();
  await complete.waitFor({ state: 'detached' });
  await editBack.click();
  assert.deepEqual(await fills(), []);
  await lines.first().click();
  await button('Editar checklist').click();
  await page.locator('#checklist-name').fill('Revisión de portada');
  await button('Guardar cambios', page.getByRole('dialog')).click();
  await editBack.click();
  assert.equal(await lines.count(), 0);
  assert.ok(await focused(search));

  // Una lista larga permite probar el lugar de vuelta y la eliminación del origen.
  const fixture = await stored();
  const lists = Array.from({ length: 45 }, (_, i) => ({
    id: 'list-' + i,
    name: 'Entrega ' + i,
    color: 'mint',
    projectId: 'atlas',
    sections: [],
    loose: [
      { kind: 'task', id: 'done-' + i, done: true, text: 'Revisión' },
      { kind: 'task', id: 'next-' + i, done: false, text: 'Publicar' },
    ],
  }));
  fixture.checklists.push(...lists);
  await page.evaluate(
    (value) => localStorage.setItem('personal-workspace.preview.v1', JSON.stringify(value)),
    fixture
  );
  await page.reload();
  await nav('Checklists');
  await search.fill('Entrega');
  await choose('Filtrar por proyecto', 'Estudio Atlas');
  const row = lines.nth(32);
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const scrollY = await scroll();
  assert.ok(scrollY > 1000);
  await row.click();
  await editBack.click();
  assert.ok(await focused(row));
  assert.equal(await scroll(), scrollY);
  await row.click();
  await button('Editar checklist').click();
  const dialog = page.getByRole('dialog');
  await button('Eliminar checklist', dialog).click();
  await button('Confirmar eliminación', dialog).click();
  assert.ok(await focused(row));
  assert.match(await row.innerText(), /Entrega 33/);
  assert.equal(await scroll(), scrollY);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nav('Proyectos');
  await lines.filter({ hasText: 'Estudio Atlas' }).click();
  const detailRow = main.locator('.overview-row[data-work-key]').nth(30);
  await detailRow.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const detailY = await scroll();
  await detailRow.click();
  await editBack.click();
  assert.ok(await focused(detailRow));
  assert.equal(await scroll(), detailY);
  assert.equal(
    await main.evaluate(
      (el) =>
        el.getAnimations({ subtree: true }).filter((a) => a.effect.target.hasAttribute('data-fraction'))
          .length
    ),
    0
  );
  assert.deepEqual(errors, []);
  console.log(
    'OK · Búsqueda en cuatro tamaños, filtros, Retomar, edición, arrastre y teclado, grupos, dos niveles de vuelta, progreso, última tarea, foco alternativo y listas largas.'
  );
} finally {
  await browser.close();
}
