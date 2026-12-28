// Con npm.cmd run dev:pulso. Los dos clientes de la demo tienen cuotas el día 10.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ timezoneId: 'America/Buenos_Aires', reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install({ time: new Date('2026-12-09T23:59:30-03:00') });
  // Dos avisos anteriores al primer cliente en orden alfabético compiten por las dos filas de Hoy.
  await page.addInitScript(() => {
    localStorage.setItem(
      'personal-workspace.preview.v1',
      JSON.stringify({
        version: 2,
        theme: 'orbital',
        projects: [],
        checklists: [],
        groups: [],
        ungroupedCollapsed: false,
        lastChecklist: '',
        lastProject: '',
        reminders: [
          { id: 'a', title: 'Aviso A', date: '2026-12-10', note: '' },
          { id: 'b', title: 'Aviso B', date: '2026-12-10', note: '' },
        ],
      })
    );
  });
  await page.goto(process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/');
  const home = page.locator('.ph-attention');
  const total = home.locator('#pulse-priorities-title span');
  const dialog = page.getByRole('dialog');
  const today = home.getByRole('button', { name: /Casa Norte.*diciembre.*Vence hoy/ });
  await home.locator('.ph-late').waitFor();
  assert.equal(await today.count(), 0);
  await home.getByRole('button', { name: /Aviso A/ }).waitFor();
  await page.clock.fastForward(61000);
  await today.waitFor();
  assert.equal(await today.locator('svg[data-late=true]').count(), 0);
  await home.getByRole('button', { name: /Aviso A/ }).waitFor();
  assert.equal(Number(await total.innerText()), 5); // Dos avisos, dos cobros y la renovación de Casa Norte.
  await home.getByRole('button', { name: 'Ver todos los pendientes' }).click();
  await dialog.getByRole('button', { name: /casanorte\.com\.ar.*Vence hoy/ }).waitFor();
  await dialog.getByRole('button', { name: /Aviso B.*Vence hoy/ }).waitFor();
  await dialog.getByRole('button', { name: /^Cobros pendientes/ }).click();
  const client = dialog.locator('.ph-customer').filter({ hasText: 'Casa Norte' });
  assert.match(await client.locator('summary').innerText(), /1 para hoy · \d+ atrasados/);
  await client.locator('summary').click();
  assert.equal(await client.getByText(/Vence hoy/).count(), 1);
  assert.equal(await client.getByText(/enero de 2027/).count(), 0);
  await page.keyboard.press('Escape');
  await today.click();
  await dialog
    .locator('.charge-heading h3')
    .getByText(/diciembre de 2026/)
    .waitFor();
  await dialog.getByRole('button', { name: 'Marcar como cobrada' }).click();
  await dialog
    .getByText(/Cobro registrado/)
    .first()
    .waitFor();
  await page.keyboard.press('Escape');
  await home.getByRole('button', { name: /Meridiano.*diciembre.*Vence hoy/ }).waitFor();
  assert.equal(Number(await total.innerText()), 4);
  await page.clock.fastForward(86400000);
  await home.getByRole('button', { name: 'Ver todos los pendientes' }).click();
  const other = dialog.locator('.ph-customer').filter({ hasText: 'Meridiano' });
  await other.locator('summary').click();
  await other.getByRole('button', { name: /diciembre.*1 día de atraso/ }).waitFor();
  await client.locator('summary').click();
  assert.equal(await client.getByText(/diciembre de 2026/).count(), 0);
  assert.deepEqual(errors, []);
  console.log('OK · Cobros de hoy, cambio de día, atrasos, cuotas agrupadas y registro desde Inicio.');
} finally {
  await browser.close();
}
