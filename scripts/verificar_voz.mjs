// Prueba de interfaz de Dictado por voz y overlay flotante Live.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { openProfile } from './profile-controls.mjs';

const baseURL = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: 'msedge', headless: true });

try {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1390, height: 950 },
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);

  // El perfil mantiene el acceso al dictado desde cualquier sección.
  await page.goto('/');
  const profile = await openProfile(page);
  const voiceSwitch = profile.getByRole('switch', { name: 'Activar o desactivar dictado por voz' });
  await voiceSwitch.waitFor();
  assert.equal(await voiceSwitch.getAttribute('aria-checked'), 'true');
  await voiceSwitch.click();
  assert.equal(await voiceSwitch.getAttribute('aria-checked'), 'false');
  const voiceBtn = profile.getByRole('button', { name: 'Dictado por voz' });
  await voiceBtn.click();

  const dlg = page.getByRole('dialog', { name: 'Ajustes de Pulso' });
  await dlg.waitFor({ state: 'visible' });
  assert.ok(await dlg.getByText('NVIDIA Parakeet TDT 0.6B v3').isHidden());
  await dlg.getByText('Avanzado', { exact: true }).click();
  await dlg.getByText('NVIDIA Parakeet TDT 0.6B v3').waitFor();

  const dlgSwitch = dlg.getByRole('switch', { name: 'Activar dictado por voz' });
  const shortcutBtn = dlg.getByRole('button', { name: 'Cambiar atajo de dictado' });
  assert.equal(await dlgSwitch.getAttribute('aria-checked'), 'false');
  assert.equal(await shortcutBtn.isDisabled(), true);
  await dlgSwitch.click();
  assert.equal(await dlgSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(await shortcutBtn.isDisabled(), false);

  // Probar grabación de atajo personalizado y restablecer.
  assert.equal((await shortcutBtn.textContent())?.trim(), 'Ctrl + Espacio');
  await shortcutBtn.click();
  await page.keyboard.press('Control+Shift+KeyD');
  assert.equal((await shortcutBtn.textContent())?.trim(), 'Ctrl + Shift + D');
  await shortcutBtn.click();
  await shortcutBtn.dispatchEvent('keydown', { key: '|', code: 'Backquote', ctrlKey: true });
  await page.waitForFunction(
    () => document.querySelector('.voice-shortcut-btn')?.textContent?.trim() === 'Ctrl + |'
  );
  await dlg.getByRole('button', { name: 'Listo', exact: true }).click();
  await openProfile(page);
  await voiceBtn.click();
  assert.equal((await shortcutBtn.textContent())?.trim(), 'Ctrl + |');
  await dlg.getByRole('button', { name: 'Restablecer', exact: true }).click();
  assert.equal((await shortcutBtn.textContent())?.trim(), 'Ctrl + Espacio');

  // Probar cambio de modo y posición.
  const toggleBtn = dlg.getByRole('button', { name: 'Tocar para iniciar y detener' });
  await toggleBtn.click();
  assert.equal(await toggleBtn.getAttribute('aria-pressed'), 'true');

  const topBtn = dlg.getByRole('button', { name: 'Arriba' });
  await topBtn.click();
  assert.equal(await topBtn.getAttribute('aria-pressed'), 'true');

  await dlg.getByRole('button', { name: 'Listo', exact: true }).click();
  await dlg.waitFor({ state: 'hidden' });

  // La preferencia del motor sigue visible al volver al perfil.
  await openProfile(page);
  assert.equal(await voiceSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(await profile.getByRole('button', { name: 'Apariencia' }).count(), 0);
  await voiceBtn.click();
  await page.getByRole('dialog', { name: 'Ajustes de Pulso' }).waitFor({ state: 'visible' });
  await page
    .getByRole('dialog', { name: 'Ajustes de Pulso' })
    .getByRole('button', { name: 'Listo', exact: true })
    .click();

  // Los mensajes antiguos del motor nativo usan estos dos identificadores.
  let firstPalette;
  for (const theme of ['orbital', 'mineral']) {
    const overlayPage = await context.newPage();
    await overlayPage.goto(`/overlay.html?preview=streaming&theme=${theme}&position=bottom`);
    const card = overlayPage.locator('.scard.open');
    await card.waitFor({ state: 'visible' });
    const palette = await card.evaluate((el) => ({
      surface: getComputedStyle(el).backgroundColor,
      wave: getComputedStyle(el.querySelector('.swave i')).backgroundColor,
      text: getComputedStyle(el.querySelector('.stext-cap')).color,
    }));
    if (firstPalette) assert.deepEqual(palette, firstPalette);
    else firstPalette = palette;
    assert.equal(
      await overlayPage.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgba(0, 0, 0, 0)'
    );
    assert.equal(await overlayPage.locator('.swave i').count(), 9);
    assert.ok((await overlayPage.locator('.stext-cap').textContent())?.includes('Dictando nota rápida'));
    await overlayPage.getByRole('button', { name: 'Cancelar dictado' }).click();
    assert.equal(await overlayPage.locator('.scard.leaving').count(), 1);
    await overlayPage.close();
  }

  console.log('VOZ_UI:0');
} finally {
  await browser.close();
}
