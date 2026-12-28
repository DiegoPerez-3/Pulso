// Requiere Vite en ejecución. Cada prueba abre un contexto de navegador aislado.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const baseURL = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5173';
const baseOrigin = new URL(baseURL).origin;
const browser = await chromium.launch({ channel: 'msedge', headless: true });

try {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1390, height: 950 },
    timezoneId: 'America/Buenos_Aires',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [];
  const network = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await context.route(/^https?:\/\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      url.origin !== baseOrigin ||
      request.method() !== 'GET' ||
      /^\/(?:api|__weekora)\//.test(url.pathname)
    ) {
      network.push(request.method() + ' ' + url.href);
      await route.abort();
      return;
    }
    await route.continue();
  });
  page.on('websocket', (socket) => {
    const url = new URL(socket.url());
    if (url.host !== new URL(baseURL).host) network.push('WebSocket ' + url.href);
  });

  const controls = page.getByLabel('Controles de la demo', { exact: true });
  const heading = page.getByRole('heading', { name: 'Pulso', exact: true });
  const device = page.getByRole('button', { name: 'Despertar a Pulso', exact: true });
  const input = page.getByRole('textbox', { name: 'Mensaje para Pulso' });
  const transcript = page.getByRole('log');
  const turns = transcript.locator('.pl-turn');

  async function checkFrontView() {
    const turnCount = await turns.count();
    await device.scrollIntoViewIfNeeded();
    const box = await device.boundingBox();
    assert.ok(box, 'El dispositivo debe estar visible');
    const x = box.x + box.width * 0.45;
    const y = box.y + box.height * 0.44;
    await page.mouse.move(x, y);
    const art = device.locator('.pulse-hardware-art');
    const pose = () =>
      art.evaluate((element) => ({
        source: element.querySelector('img').currentSrc,
        transform: getComputedStyle(element).transform,
      }));
    const before = await pose();
    await page.mouse.down();
    await page.mouse.move(x + Math.min(88, box.width * 0.25), y + 8, { steps: 8 });
    await page.mouse.up();
    await page.mouse.move(x, y);
    assert.deepEqual(await pose(), before, 'El dispositivo debe seguir de frente después de un arrastre');
    assert.equal(await turns.count(), turnCount, 'Arrastrar el dispositivo no debe enviar un mensaje');
  }

  for (const path of ['/variants.html?v=pulse', '/variants.html?v=singularity', '/variants.html']) {
    await page.goto(path);
    await heading.waitFor();
    await controls.waitFor();
    assert.equal(await page.getByRole('navigation', { name: 'Variantes de Inicio' }).count(), 0);
    assert.equal(
      await page.getByRole('combobox', { name: 'Variante de Inicio', includeHidden: true }).count(),
      0
    );
  }
  assert.equal(
    await controls.getByRole('button', { name: 'Movimiento reducido del sistema' }).isDisabled(),
    true
  );
  const sound = controls.getByRole('button', { name: 'Sonido', exact: true });
  await sound.click();
  assert.equal(await sound.getAttribute('aria-pressed'), 'false');
  await checkFrontView();
  await device.click();
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === 'Mensaje para Pulso'
  );
  await device.focus();
  await device.press('Enter');
  assert.ok(
    await input.evaluate((el) => document.activeElement === el),
    'Enter en el dispositivo debe enfocar el mensaje'
  );

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Paleta rápida de Pulso' });
  await palette.getByRole('tab', { name: 'Anotar rápido' }).click();
  await palette.getByRole('button', { name: 'Aviso', exact: true }).click();
  const reminder = 'Confirmar turno del observatorio';
  await palette.getByRole('textbox', { name: 'Nuevo aviso para hoy' }).fill(reminder);
  await palette.getByRole('button', { name: 'Guardar en la demo' }).click();
  await palette.waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: '¿Qué vence hoy?', exact: true }).click();
  await transcript.getByText(new RegExp(reminder)).first().waitFor();
  const dueText = await turns.last().locator('.pl-reply').innerText();
  assert.match(dueText, /3 vencimientos/);
  assert.match(dueText, /Nube personal/);
  assert.match(dueText, /Confirmar DNS y renovación SSL/);
  await page.getByRole('button', { name: '¿Qué hacen mis agentes?', exact: true }).click();
  const agentReply = turns.last().locator('.pl-reply');
  await agentReply
    .getByText(/Antigravity/i)
    .first()
    .waitFor();
  const agentText = await agentReply.innerText();
  assert.match(agentText, /Antigravity está trabajando/);
  assert.match(agentText, /Codex está en espera/);
  await agentReply.getByRole('button', { name: 'Ver sesiones' }).click();
  await page.getByRole('dialog', { name: 'Agentes' }).waitFor();
  await page.keyboard.press('Escape');

  const task = 'Preparar turnos de observación';
  await input.fill('Anotá ' + task);
  await input.press('Enter');
  await input.press('Enter');
  await page.locator('.pl-user').filter({ hasText: task }).waitFor();
  const openChecklist = page
    .getByRole('navigation', { name: 'Secciones de Pulso' })
    .getByRole('button', { name: 'Checklists', exact: true });
  await openChecklist.click();
  const checklist = page.getByRole('dialog', { name: 'Checklist principal' });
  const createdTask = checklist.getByRole('button', { name: task, exact: true });
  await createdTask.waitFor();
  assert.equal(await createdTask.count(), 1);
  await page.keyboard.press('Escape');
  await controls.getByRole('button', { name: 'Restablecer demo', exact: true }).click();
  await transcript.getByText('Hola. ¿Qué querés revisar hoy?').waitFor();
  assert.equal(await turns.count(), 0, 'Restablecer debe borrar la conversación de prueba');
  await openChecklist.click();
  await checklist.waitFor();
  assert.equal(await createdTask.count(), 0, 'Restablecer debe devolver la checklist a sus datos iniciales');
  await page.keyboard.press('Escape');

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await controls.getByRole('combobox').count(), 0);
    const overflow = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('button, input, textarea, select, canvas')].filter(
        (el) => {
          const bounds = el.getBoundingClientRect();
          return bounds.width > 0 && (bounds.left < -1 || bounds.right > innerWidth + 1);
        }
      );
      return {
        page: document.documentElement.scrollWidth > innerWidth,
        controls: controls.map((el) => el.getAttribute('aria-label') || el.textContent),
      };
    });
    assert.deepEqual(
      overflow,
      { page: false, controls: [] },
      'Contenido fuera del viewport a ' + width + ' px'
    );
  }
  await context.close();
  assert.deepEqual(network, [], 'La demo solicitó una API o un recurso externo');
  assert.deepEqual(errors, []);

  // La vista 2D conserva el toque para enfocar el chat en pantallas táctiles.
  const touch = await browser.newContext({
    baseURL,
    viewport: { width: 375, height: 780 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  await touch.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.includes('webgl') ? null : getContext.call(this, type, ...args);
    };
  });
  const mobile = await touch.newPage();
  mobile.setDefaultTimeout(12_000);
  await mobile.goto('/variants.html');
  const mobileDevice = mobile.getByRole('button', { name: 'Despertar a Pulso' });
  await mobileDevice.locator('img').evaluate((image) => image.decode());
  await mobileDevice.tap();
  await mobile.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === 'Mensaje para Pulso'
  );
  await touch.close();
  console.log(
    'OK: Pulso queda de frente, funciona sin WebGL y permite abrir el chat con ratón, teclado y toque.'
  );
} finally {
  await browser.close();
}
