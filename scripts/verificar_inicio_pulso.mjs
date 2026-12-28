// Usa un espacio y un perfil financiero de prueba, independientes del perfil de escritorio.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { openProfile, waitForSavedWorkspace } from './profile-controls.mjs';

const browser = await chromium.launch({ channel: 'msedge', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] });
try {
  const page = await browser.newPage({
    baseURL: process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5173',
    timezoneId: 'America/Buenos_Aires',
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const reminder = 'Confirmar la reserva del telescopio de prueba';
  const task = 'Imprimir las cartas estelares';
  await page.addInitScript(reminder => {
    const key = 'personal-workspace.preview.v1';
    if (localStorage.getItem(key)) return;
    const now = new Date();
    const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    localStorage.setItem(key, JSON.stringify({
      version: 2, theme: 'orbital', groups: [], ungroupedCollapsed: false,
      lastProject: 'prueba', lastChecklist: 'turno',
      projects: [{ id: 'prueba', name: 'Planetario de prueba', color: 'ice', status: 'En desarrollo' }],
      checklists: [{ id: 'turno', name: 'Guardia nocturna', color: 'ice', projectId: 'prueba', loose: [], sections: [] }],
      reminders: [{ id: 'turno-sala', title: reminder, note: '', date }],
    }));
  }, reminder);
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  const profile = page.getByRole('button', { name: 'Mi perfil', exact: true });
  const destinations = ['Inicio', 'Proyectos', 'Checklists', 'Agenda', 'Finanzas'];
  await page.getByRole('heading', { name: 'Pulso', level: 1, exact: true }).waitFor();
  assert.equal(await nav.getByRole('button').count(), destinations.length);
  for (const name of destinations) assert.equal(await nav.getByRole('button', { name, exact: true }).count(), 1);

  const device = page.getByRole('button', { name: 'Despertar a Pulso' });
  const input = page.getByRole('textbox', { name: 'Mensaje para Pulso' });
  const log = page.getByRole('log', { name: 'Conversación con Pulso' });
  const history = page.getByRole('button', { name: 'Ver historial de conversación' });
  assert.equal(await page.getByRole('heading', { name: 'Última checklist' }).count(), 0);
  assert.equal(await log.count(), 0, 'El historial sólo aparece al abrirlo');
  assert.equal(await input.count(), 0, 'Halo abre con la conversación compacta');
  assert.equal(await page.getByRole('slider', { name: 'Giro del dispositivo' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: /Volver a vista frontal|Sonido de Pulso|Pausar movimiento de Pulso/ }).count(), 0);

  async function eyePosition() {
    const image = await device.screenshot({ scale: 'css' });
    return page.evaluate(async bytes => {
      const frame = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = frame.width;
      canvas.height = frame.height;
      const surface = canvas.getContext('2d');
      surface.drawImage(frame, 0, 0);
      frame.close();
      const { data } = surface.getImageData(0, 0, canvas.width, canvas.height);
      let x = 0, y = 0, count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 220 || data[i+1] < 220 || data[i+2] < 200) continue;
        x += (i / 4) % canvas.width;
        y += Math.floor(i / 4 / canvas.width);
        count++;
      }
      return count ? { x: x / count, y: y / count } : null;
    }, [...image]);
  }
  await page.mouse.move(28, 32);
  const upperLeft = await eyePosition();
  await page.mouse.move(1410, 870);
  const lowerRight = await eyePosition();
  assert.ok(upperLeft && lowerRight, 'Los ojos deben verse en ambos extremos');
  assert.ok(lowerRight.x - upperLeft.x > 25 && lowerRight.y - upperLeft.y > 25,
    'Los ojos deben seguir el puntero en ambos ejes fuera del dispositivo');

  await device.press('Enter');
  assert.ok(await input.evaluate(el => el === document.activeElement));
  await input.fill('¿Qué vence hoy?');
  await input.press('Enter');
  await history.click();
  await log.getByText(reminder, { exact: false }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Escribir a Pulso' }).click();
  await input.fill('Anotá ' + task);
  // Navigate in the same browser turn, before the asynchronous save can reply.
  await input.evaluate(field => {
    field.form.requestSubmit();
    document.querySelector('nav button[aria-label="Proyectos"]').click();
  });
  await page.getByRole('heading', { name: 'Proyectos', exact: true, level: 1 }).waitFor();
  assert.equal(await device.count(), 0, 'La escena se desmonta fuera de Inicio');
  await nav.getByRole('button', { name: 'Inicio', exact: true }).click();
  await history.click();
  const reply = log.locator('.pl-reply').filter({ hasText: task });
  await reply.waitFor();
  const draft = '¿Cuánto queda por recuperar?';
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Escribir a Pulso' }).click();
  await input.fill(draft);
  await history.click();
  await reply.getByRole('button', { name: 'Abrir checklist', exact: true }).click();
  await page.getByRole('heading', { name: 'Guardia nocturna', level: 1 }).waitFor();
  assert.equal(await page.getByRole('checkbox', { name: 'Completar ' + task, exact: true }).count(), 1);
  await nav.getByRole('button', { name: 'Inicio', exact: true }).click();
  assert.equal(await input.inputValue(), draft);
  await history.click();
  assert.equal(await log.locator('.pl-turn').count(), 2);
  await log.getByText(reminder, { exact: false }).waitFor();
  await page.keyboard.press('Escape');
  await waitForSavedWorkspace(page);
  await page.reload();
  await nav.getByRole('button', { name: 'Checklists', exact: true }).click();
  await page.getByRole('button', { name: /^Guardia nocturna/ }).click();
  await page.getByRole('heading', { name: 'Guardia nocturna', exact: true, level: 1 }).waitFor();
  assert.equal(await nav.getByRole('button', { name: 'Checklists' }).getAttribute('aria-current'), 'page');
  assert.equal(await page.getByRole('checkbox', { name: 'Completar ' + task, exact: true }).count(), 1);

  await profile.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Mi perfil', exact: true });
  await panel.waitFor();
  const profileBounds = await profile.boundingBox();
  const panelBounds = await panel.boundingBox();
  assert.ok(panelBounds.x >= profileBounds.x + profileBounds.width && panelBounds.x + panelBounds.width <= 1440,
    'El perfil debe abrirse hacia el interior de la ventana');
  await page.keyboard.press('Escape');
  assert.ok(await profile.evaluate(el => document.activeElement === el));
  await openProfile(page);
  await panel.getByRole('button', { name: 'Datos y copias', exact: true }).click();
  await page.getByRole('dialog', { name: 'Datos y copias' }).waitFor();
  await page.keyboard.press('Escape');
  for (const [width, height] of [[1440, 844], [780, 480], [390, 844], [320, 844]]) {
    await page.setViewportSize({ width, height });
    await nav.getByRole('button', { name: 'Inicio', exact: true }).click();
    const buttons = await nav.getByRole('button').all();
    const bounds = await Promise.all(buttons.map(b => b.boundingBox()));
    const avatar = await profile.boundingBox();
    assert.ok(avatar && avatar.x >= 0 && avatar.x <= 20 && avatar.y + avatar.height >= height - 20,
      'El perfil debe quedar en la esquina inferior izquierda');
    const deviceBounds = await device.boundingBox();
    assert.ok(deviceBounds && Math.abs(deviceBounds.x + deviceBounds.width / 2 - width / 2) <= 1,
      'Pulso debe quedar centrado incluso con la barra visible');
    for (let i = 0; i < bounds.length; i++) {
      const box = bounds[i];
      assert.ok(box && box.y >= 0 && box.x >= 0 && box.x + box.width <= width && box.height >= 24);
      assert.ok(Math.abs(box.x + box.width / 2 - avatar.x - avatar.width / 2) < 5);
      assert.ok(box.y + box.height <= (bounds[i + 1] || avatar).y + 1);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  assert.deepEqual(errors, []);
  console.log('OK: Pulso abre el espacio actual, consulta la agenda, guarda en la última checklist y permite navegar con las dos pills.');
} finally {
  await browser.close();
}
