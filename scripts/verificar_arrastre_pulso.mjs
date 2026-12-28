// Exercise Chromium's file drag events in the isolated Pulso demo.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const url = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/';
const fixture = (name) => fileURLToPath(new URL('../' + name, import.meta.url));
const image = fixture('src-tauri/icons/icon.png');
const note = fixture('DESIGN.md');
const invalid = fixture('package.json');
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(6000);
  page.setDefaultNavigationTimeout(30000);
  const session = await page.context().newCDPSession(page);
  const composer = page.locator('.pa-composer');
  const input = composer.locator('textarea');
  const hint = page.locator('.pa-file-drop');
  const tray = composer.locator('.pa-attachments');
  const button = (name, parent = page) => parent.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, page.locator('.floating-nav-pill')).click();
  async function drag(type, target, files) {
    const { x, y, width, height } = await target.boundingBox();
    await session.send('Input.dispatchDragEvent', {
      type,
      x: x + width / 2,
      y: y + height / 2,
      data: { items: [], files, dragOperationsMask: 1 },
    });
  }
  async function enter(target, files) {
    await drag('dragEnter', target, files);
    await drag('dragOver', target, files);
    await hint.waitFor();
  }
  async function drop(target, files) {
    await enter(target, files);
    await drag('drop', target, files);
    await hint.waitFor({ state: 'hidden' });
  }
  await page.goto(url);
  await composer.locator('button[aria-label="Adjuntar archivos"]:enabled').waitFor();
  await input.fill('Borrador de prueba');
  const text = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', 'Solo texto');
    return transfer;
  });
  await input.dispatchEvent('dragover', { dataTransfer: text });
  assert.equal(await hint.count(), 0);
  await enter(input, [image]);
  await drag('dragOver', button('Adjuntar archivos'), [image]);
  assert.match(await hint.innerText(), /Soltá para adjuntar/);
  await drag('dragCancel', input, [image]);
  await hint.waitFor({ state: 'hidden' });
  assert.equal(await tray.count(), 0);
  await enter(input, [image]);
  await drag('dragOver', page.locator('.floating-nav-pill'), [image]);
  await hint.waitFor({ state: 'hidden', timeout: 900 });
  await drag('drop', page.locator('.floating-nav-pill'), [image]);
  assert.equal(await tray.count(), 0);
  await drop(input, [image, note]);
  await tray.locator('img').waitFor();
  assert.match(await tray.innerText(), /2 archivos adjuntados/);
  assert.doesNotMatch(await tray.innerText(), /icon\.png/);
  assert.match(await tray.innerText(), /DESIGN\.md/);
  const thumbnail = button('Ampliar icon.png', tray);
  const removeImage = button('Quitar icon.png', tray);
  const square = await thumbnail.boundingBox();
  assert.equal(square.width, square.height);
  await input.hover();
  const pointerEvents = () => removeImage.evaluate((el) => getComputedStyle(el).pointerEvents);
  assert.equal(await pointerEvents(), 'none');
  await thumbnail.hover();
  assert.equal(await pointerEvents(), 'auto');
  const corner = await removeImage.boundingBox();
  assert.ok(corner.x > square.x + square.width / 2 && corner.y < square.y + 6);
  await thumbnail.click();
  await page.getByRole('dialog', { name: 'icon.png' }).locator('img').waitFor();
  await page.keyboard.press('Escape');
  await input.hover();
  await thumbnail.focus();
  await page.keyboard.press('Tab');
  assert.ok(await removeImage.evaluate((el) => el === document.activeElement));
  assert.equal(await pointerEvents(), 'auto');
  assert.equal(await input.inputValue(), 'Borrador de prueba');
  await drop(composer, [note, invalid]);
  await composer.getByRole('alert').filter({ hasText: 'package.json' }).waitFor();
  assert.equal(await tray.locator('li').count(), 2);
  await drop(input, [note, note, note]);
  await composer.getByRole('alert').filter({ hasText: 'cuatro archivos' }).waitFor();
  assert.equal(await tray.locator('li').count(), 2);
  await thumbnail.hover();
  await removeImage.click();
  await thumbnail.waitFor({ state: 'detached' });
  assert.equal(await tray.locator('li').count(), 1);
  await button('Quitar DESIGN.md').click();
  await input.fill('');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nav('Proyectos');
  await page.locator('.pf-device button').click();
  await drop(page.locator('.pf-top strong'), [note]);
  await button('Quitar DESIGN.md').waitFor();
  await button('Mostrar como barra lateral').click();
  await page.setViewportSize({ width: 390, height: 710 });
  const sidebar = page.locator('.pf-panel[data-sidebar]');
  await enter(sidebar, [image]);
  assert.match(await hint.innerText(), /Hasta 3 archivos/);
  assert.equal(await hint.evaluate((node) => getComputedStyle(node).animationName), 'none');
  await drag('drop', sidebar, [image]);
  await button('Quitar icon.png').waitFor();
  await nav('Inicio');
  await page.locator('.pa-home').waitFor();
  assert.equal(await tray.locator('li').count(), 2);
  await input.fill('Revisá la captura adjunta');
  await input.press('Enter');
  async function checkSentImage(root) {
    const photo = button('Abrir icon.png', root);
    const img = photo.locator('img');
    await img.waitFor();
    const box = await img.boundingBox();
    assert.equal(box.width, square.width);
    assert.equal(box.height, square.height);
    assert.equal(await photo.innerText(), '');
    assert.equal(await button('Quitar icon.png', root).count(), 0);
    assert.equal(await button('Abrir DESIGN.md', root).innerText(), 'DESIGN.md');
  }
  await checkSentImage(page.locator('.pa-home'));
  await button('Historial').click();
  const history = page.getByRole('dialog', { name: 'Conversación con Pulso' });
  await checkSentImage(history);
  await history.getByRole('searchbox').fill('captura adjunta');
  await button('Ver conversación', history).click();
  await checkSentImage(history.locator('.pa-exchange'));
  await button('Abrir icon.png', history).click();
  await page.getByRole('dialog', { name: 'icon.png' }).locator('img').waitFor();
  // Only the main demo entry loads the in-memory desktop bridge by default.
  await page.route('**/pulso.html', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      '<body>',
      '<body><script type="module" src="/src/preview/PulsoWebDemo.tsx"></script>'
    );
    await route.fulfill({ response, body });
  });
  await page.goto(new URL('pulso.html', url).href);
  await page.locator('.pa-compact button[aria-label="Adjuntar archivos"]:enabled').waitFor();
  await drop(input, [note]);
  await button('Quitar DESIGN.md').waitFor();
  assert.deepEqual(errors, []);
  console.log('Arrastre de adjuntos verificado en Inicio, flotante, barra lateral y ventana compacta.');
} finally {
  await browser.close();
}
