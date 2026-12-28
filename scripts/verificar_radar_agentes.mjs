// Verificación UI del Radar de Agentes (Antigravity + Codex) y Paleta rápida (Ctrl+K).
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
  const now = Date.now();
  await context.addInitScript((ts) => {
    window.__WEEKORA_AGENTS_MOCK__ = {
      generatedAtMs: ts,
      activeCount: 1,
      waitingCount: 1,
      sources: { antigravityPresent: true, codexPresent: true },
      limits: {
        codex: {
          planType: 'prolite',
          primaryUsedPercent: 18,
          primaryWindowMinutes: 10080,
          primaryResetsAtMs: ts + 3 * 24 * 3600 * 1000,
          secondaryUsedPercent: 4,
          secondaryWindowMinutes: 300,
          secondaryResetsAtMs: ts + 2 * 3600 * 1000,
          creditsBalance: '0',
          creditsUnlimited: false,
          observedAtMs: ts - 60000,
        },
        antigravity: {
          todaySessions: 2,
          todayInputTokens: 14200,
          todayOutputTokens: 3800,
          todayCacheReadTokens: 120000,
          lastModel: 'gemini-4-neon-xhigh',
          quotaNote:
            'Consultá las cuotas en Antigravity con /usage. Los tokens de este equipo corresponden a las últimas 24 horas.',
          quotas: {
            observedAtMs: ts,
            groups: [
              {
                name: 'Gemini Models',
                windows: [
                  { minutes: 300, remainingPercent: 0, resetsAtMs: ts + 2 * 3600 * 1000 },
                  { minutes: 10080, remainingPercent: 42.4, resetsAtMs: ts + 2 * 86400 * 1000 },
                ],
              },
              {
                name: 'Claude and GPT models',
                windows: [{ minutes: 10080, remainingPercent: 100, resetsAtMs: null }],
              },
            ],
          },
        },
      },
      agents: [
        {
          id: 'antigravity:conv-1',
          provider: 'antigravity',
          title: 'Radar de agentes en Pulso',
          status: 'running',
          workspace: 'Pulso',
          workspacePath: 'd:/workspace/Pulso',
          model: 'gemini-4-neon-xhigh',
          updatedAtMs: ts - 15000,
          stepCount: 12,
          subagentCount: 2,
          tokensUsed: 18000,
        },
        {
          id: 'codex:cx-1',
          provider: 'codex',
          title: 'Auditoría de SQLite solo lectura',
          status: 'waiting',
          workspace: 'Pulso',
          workspacePath: 'd:/workspace/Pulso',
          model: 'gpt-5.4',
          updatedAtMs: ts - 90000,
          stepCount: 4,
          subagentCount: 0,
          tokensUsed: 5400,
        },
        {
          id: 'antigravity:conv-2',
          provider: 'antigravity',
          title: 'Revisión de dictado por voz',
          status: 'idle',
          workspace: 'Pulso',
          workspacePath: null,
          model: 'gemini-4-hydrogen-high',
          updatedAtMs: ts - 3600 * 1000,
          stepCount: 9,
          subagentCount: 0,
          tokensUsed: 6200,
        },
        {
          id: 'codex:cx-2',
          provider: 'codex',
          title: 'Cuarta sesión oculta en card compacta',
          status: 'idle',
          workspace: 'Estudio Atlas',
          workspacePath: null,
          model: 'gpt-5.4',
          updatedAtMs: ts - 7200 * 1000,
          stepCount: 2,
          subagentCount: 0,
          tokensUsed: 1200,
        },
      ],
    };
  }, now);

  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  // El perfil y el resumen de Inicio abren el mismo monitor real.
  const profile = await openProfile(page);
  await profile.getByRole('button', { name: 'Agentes locales' }).click();
  const agentsDlg = page.getByRole('dialog', { name: 'Agentes y límites' });
  await agentsDlg.getByRole('button', { name: 'Listo' }).click();

  const card = page.getByLabel('Agentes locales y límites');
  await card.waitFor({ state: 'visible' });
  assert.equal(await card.getByRole('meter', { name: /Cuota de Codex/ }).count(), 2);
  const codex5h = card.getByRole('meter', { name: 'Cuota de Codex · 5 h', exact: true });
  assert.equal(await codex5h.getAttribute('aria-valuenow'), '96');
  assert.match(await codex5h.getAttribute('aria-valuetext'), /^96% restante/);
  assert.equal(
    await card
      .getByRole('meter', { name: 'Cuota de Codex · 7 días', exact: true })
      .getAttribute('aria-valuenow'),
    '82'
  );
  const gemini5h = card.getByRole('meter', {
    name: 'Cuota de Antigravity · Gemini Models · 5 h',
    exact: true,
  });
  assert.equal(await gemini5h.getAttribute('aria-valuenow'), '0');
  assert.equal(await gemini5h.getAttribute('data-level'), 'high');
  assert.equal(
    await card
      .getByRole('meter', { name: 'Cuota de Antigravity · Gemini Models · Semanal', exact: true })
      .getAttribute('aria-valuenow'),
    '42'
  );
  assert.equal(
    await card
      .getByRole('meter', { name: 'Cuota de Antigravity · Claude and GPT models · 5 h', exact: true })
      .count(),
    0
  );
  assert.equal(await card.getByText('Tokens · 24 h', { exact: true }).count(), 0);
  const reset = card.locator('.ph-quota:has([aria-label="Cuota de Codex · 5 h"]) .ph-reset');
  assert.ok(await reset.isHidden());
  await codex5h.hover();
  await reset.waitFor();
  assert.match(await reset.innerText(), /Reinicia en/);
  await page.mouse.move(2, 2);
  await reset.waitFor({ state: 'hidden' });
  await gemini5h.focus();
  await card
    .locator('.ph-quota:has([aria-label="Cuota de Antigravity · Gemini Models · 5 h"]) .ph-reset')
    .waitFor();

  // 3. Abrir diálogo de detalle y comprobar información de Codex + Antigravity + filtros.
  await card.getByRole('button', { name: 'Detalle' }).click();
  await agentsDlg.waitFor({ state: 'visible' });
  assert.ok(await agentsDlg.getByText('82%', { exact: true }).isVisible());
  assert.ok(await agentsDlg.getByText('restante · 7 días', { exact: true }).isVisible());
  assert.ok(await agentsDlg.getByText('5 h · 96% restante', { exact: true }).isVisible());
  assert.ok(
    await agentsDlg
      .getByRole('meter', { name: 'Cuota de Antigravity · Claude and GPT models · Semanal', exact: true })
      .isVisible()
  );
  assert.ok(await agentsDlg.getByText('gemini-4-neon-xhigh').first().isVisible());
  assert.ok(await agentsDlg.getByText('tokens · últimas 24 h', { exact: true }).isVisible());
  assert.ok(await agentsDlg.getByText('Cuarta sesión oculta en card compacta').isVisible());

  // Filtrar por Codex y volver a Todos.
  await agentsDlg.getByRole('tab', { name: 'Codex' }).click();
  assert.equal(await agentsDlg.locator('.agent-detail-row').count(), 2);
  await agentsDlg.getByRole('tab', { name: 'Todos' }).click();
  assert.equal(await agentsDlg.locator('.agent-detail-row').count(), 4);

  await agentsDlg.getByRole('button', { name: 'Listo' }).click();
  await agentsDlg.waitFor({ state: 'hidden' });

  await page.evaluate(() => {
    const mock = window.__WEEKORA_AGENTS_MOCK__;
    window.__WEEKORA_AGENTS_MOCK__ = {
      ...mock,
      limits: { ...mock.limits, antigravity: { ...mock.limits.antigravity, quotas: null } },
    };
  });
  await card.getByRole('button', { name: 'Detalle' }).click();
  await agentsDlg.getByRole('button', { name: 'Actualizar' }).click();
  await agentsDlg.getByText('Cuotas no disponibles. Consultalas en Antigravity con /usage.').waitFor();
  await agentsDlg.getByRole('button', { name: 'Listo' }).click();
  await card.getByText('Cuotas no disponibles.', { exact: true }).waitFor();
  assert.equal(await card.getByText('Tokens · 24 h', { exact: true }).count(), 0);

  await agentsDlg.waitFor({ state: 'hidden' });
  // 4. Abrir Paleta rápida con Ctrl+K y probar Anotar rápido -> Tarea.
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Paleta rápida de Pulso' });
  await palette.waitFor({ state: 'visible' });

  await palette.getByRole('tab', { name: 'Anotar rápido' }).click();
  await palette
    .getByPlaceholder('¿Qué tenés que hacer?')
    .fill('Tarea rápida desde Ctrl+K');
  await palette.getByRole('button', { name: 'Guardar' }).click();
  await palette.waitFor({ state: 'hidden' });

  // 5. Probar Anotar rápido -> Gasto manual y verificar en Finanzas.
  await page.keyboard.press('Control+k');
  await palette.waitFor({ state: 'visible' });
  await palette.getByRole('tab', { name: 'Anotar rápido' }).click();
  await palette.getByRole('tab', { name: 'Gasto' }).click();
  await palette.getByPlaceholder('Ej: Café, Internet o Proveedor').fill('Café QA Ctrl+K');
  await palette.getByPlaceholder('Ej: 15000').fill('4500');
  await palette.getByRole('button', { name: 'Guardar' }).click();
  await palette.waitFor({ state: 'hidden' });

  // 6. Probar Ir a -> Finanzas desde la paleta.
  await page.keyboard.press('Control+k');
  await palette.waitFor({ state: 'visible' });
  await palette.getByLabel('Buscar en Pulso').fill('Finanzas');
  await page.keyboard.press('Enter');
  await palette.waitFor({ state: 'hidden' });

  await page.getByRole('heading', { name: 'Finanzas' }).waitFor({ state: 'visible' });
  await page
    .getByRole('region', { name: 'Últimos movimientos' })
    .getByText('Café QA Ctrl+K')
    .waitFor({ state: 'visible' });

  // Confirmar que la tarea rápida quedó en la última checklist.
  await page
    .getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('button', { name: 'Checklists', exact: true })
    .click();
  const lastChecklist = await page.evaluate(() => {
    const workspace = JSON.parse(localStorage.getItem('personal-workspace.preview.v1'));
    return workspace.checklists.find((checklist) => checklist.id === workspace.lastChecklist).name;
  });
  await page.locator('.project-line').filter({ hasText: lastChecklist }).first().click();
  await page.getByText('Tarea rápida desde Ctrl+K').waitFor({ state: 'visible' });

  assert.equal(errors.length, 0, `Errores de consola: ${errors.join(' | ')}`);
  console.log('RADAR_Y_PALETA:0');
} finally {
  await browser.close();
}
