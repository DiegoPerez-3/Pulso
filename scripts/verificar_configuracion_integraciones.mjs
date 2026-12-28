// Solo la demo web. Cada recorrido usa un perfil efímero y evita proveedores externos.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', args: ['--mute-audio'] });
const errors = [];
const base = 'http://127.0.0.1:5174/';
async function scenario(name, body, reducedMotion = 'reduce') {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 800 },
    reducedMotion,
    serviceWorkers: 'block',
  });
  try {
    const p = await context.newPage();
    p.setDefaultTimeout(8500);
    p.on('pageerror', (e) => errors.push(e.message));
    await context.route(/^https?:/, (route) => {
      if (!route.request().url().startsWith(base)) {
        errors.push('Solicitud externa');
        return route.abort();
      }
      return route.continue();
    });
    await p.goto(base + '?perfil-nuevo&integraciones=' + name);
    const button = (root, name) => root.getByRole('button', { name, exact: true });
    await button(p, 'Omitir').click();
    await button(p.locator('.floating-nav-pill'), 'Proyectos').click();
    await p.locator('.floating-profile-button').click();
    await button(p.locator('.floating-profile-panel'), 'Personalización').click();
    const d = p.getByRole('dialog', { name: 'Ajustes de Pulso' });
    const click = (label) => button(d, label).click();
    const visible = (text) =>
      d
        .getByText(text, { exact: typeof text === 'string' })
        .first()
        .waitFor();
    const row = (id) => d.locator('[data-subpage="' + id + '"]');
    const detail = (id) => row(id).click();
    const back = async (id) => {
      await p.keyboard.press('Escape');
      await d.locator('[data-subpage="' + id + '"]:focus').waitFor();
    };
    await d.waitFor();
    await p.evaluate(() => {
      window.calls = [];
      const ipc = window.__TAURI_INTERNALS__;
      const invoke = ipc.invoke;
      ipc.invoke = async (command, payload) => {
        if (command === 'pulso_api') {
          window.calls.push(payload);
          if (payload.action === 'folderSample' && window.cancelPicker) return null;
          if (payload.action === 'integrationSummary' && window.failIndex) throw Error('lectura simulada');
        }
        return invoke(command, payload);
      };
    });
    await click('Integraciones');
    await visible('Carpetas locales');
    await visible(name === 'faltan' ? 'No disponible' : name === 'nuevas' ? 'Requiere cuenta' : '1 carpeta');
    assert.equal(await d.locator('.ih-entry').count(), 5);
    const calls = await p.evaluate(() => window.calls);
    assert.ok(calls.some((c) => c.action === 'integrationSummary'));
    assert.ok(
      !calls.some((c) =>
        ['login', 'integrationConnect', 'folders', 'integrationChoices', 'integrations'].includes(c.action)
      )
    );
    assert.equal(
      await d
        .locator('.ih-entry')
        .first()
        .evaluate((el) => getComputedStyle(el).borderRadius),
      '0px'
    );
    await body({ p, d, button, click, visible, row, detail, back });
  } finally {
    await context.close();
  }
}
try {
  await scenario('nuevas', async ({ p, d, click, visible, detail, back, button }) => {
    await detail('google');
    await click('Ir a Cuenta');
    await visible('Usá el chat con tu cuenta');
    await back('account');
    await back('google');
    await detail('chat');
    await click('Activar asistente');
    await click('Iniciar sesión con ChatGPT');
    await click('Cancelar autorización');
    await visible('Autorización cancelada.');
    const first = await p.evaluate(() => window.calls.find((c) => c.action === 'login').args.attempt);
    await click('Iniciar sesión con ChatGPT');
    assert.equal(
      await p.evaluate(
        (attempt) =>
          window.__TAURI_INTERNALS__.invoke('pulso_api', {
            action: 'cancelAuthorization',
            args: { attempt },
          }),
        first
      ),
      false
    );
    await click('Autorizar el plan');
    await visible('Plan autorizado.');
    await click('Desactivar asistente');
    await click('Confirmar desactivación');
    await visible('Activar asistente');
    await visible('Alex');
    await back('chat');
    await detail('google');
    await d.locator('svg.ps-service-icon').nth(2).waitFor();
    assert.equal(await d.locator('svg.ps-service-icon[aria-hidden="true"]').count(), 3);
    for (const icon of await d.locator('svg.ps-service-icon').all()) {
      const box = await icon.boundingBox();
      assert.deepEqual([box.width, box.height], [23, 23]);
    }
    if (process.env.PROFILE_SCREENSHOTS) {
      await p.mouse.move(1, 1);
      await p.screenshot({ path: process.env.PROFILE_SCREENSHOTS + '/demo-integraciones-google.png' });
    }
    await detail('drive');
    await click('Continuar con Google');
    await click('Cancelar autorización');
    await visible('Autorización cancelada.');
    await click('Continuar con Google');
    await visible('Sin selección');
    await click('Elegir carpetas');
    await d.getByRole('checkbox', { name: 'Clientes' }).check();
    await click('Guardar selección (1)');
    await visible('Selección guardada.');
    await click('Pausar acceso');
    await visible(/Tu selección de carpetas se conserva/);
    await click('Reanudar acceso');
    await visible('Acceso de lectura a 1 carpeta.');
    await back('drive');
    await back('google');
    await detail('folders');
    await click('Agregar carpeta');
    await p.evaluate(() => (window.cancelPicker = true));
    await d.getByRole('checkbox').check();
    await click('Conectar ejemplos ficticios');
    await visible('No se eligió ninguna carpeta.');
    assert.ok(await button(d, 'Conectar ejemplos ficticios').isDisabled());
    await back('add');
    await back('folders');
    await detail('voice');
    await visible('705 MiB');
    await click('Revisar descarga');
    await click('Descargar modelo');
    await click('Cancelar descarga');
    await visible('Descarga cancelada.');
    await click('Revisar descarga');
    await click('Descargar modelo');
    await back('voice');
    await visible('Descargando…');
    await detail('voice');
    await visible('Cancelar descarga');
    await visible('Dictado desactivado');
    const power = d.getByRole('switch', { name: 'Activar dictado por voz' });
    assert.equal(await power.getAttribute('aria-checked'), 'false');
    await power.click();
    await visible('Dictado activado');
    await click('Probar dictado');
    await visible(/Prueba de dictado simulado/);
    await back('voice');
    await visible('Activado');
    await click('Personalización');
    const field = d.getByLabel('Nombre del perfil');
    await field.fill('Nombre pendiente');
    await click('Integraciones');
    await detail('agents');
    await click('Activar monitor');
    await visible(/cambios pendientes en Personalización/);
    await click('Personalización');
    assert.equal(await field.inputValue(), 'Nombre pendiente');
    console.log(
      'OK · Activación, cancelación acotada, plan, permisos, selección, descarga voluntaria y borrador.'
    );
  });
  await scenario('faltan', async ({ p, d, click, visible, detail, back }) => {
    await detail('google');
    await visible('Google no está disponible en esta versión');
    assert.equal(await d.getByText('Ir a Cuenta').count(), 0);
    await back('google');
    await detail('voice');
    await visible('Falta el motor de dictado');
    assert.equal(await d.getByText('Revisar descarga').count(), 0);
    await back('voice');
    await p.evaluate(() => {
      const m = window.__WEEKORA_AGENTS_MOCK__;
      m.agents = [];
      m.sources = { codexPresent: false, antigravityPresent: false };
    });
    await detail('agents');
    await click('Activar monitor');
    await visible('No se detectaron fuentes');
    await click('Volver a comprobar');
    await click('Desactivar monitor');
    await visible('Activar monitor');
    await p.evaluate(() => (window.failIndex = true));
    await back('agents');
    await visible('Volver a consultar');
    await p.evaluate(() => (window.failIndex = false));
    await click('Volver a consultar');
    await visible('No disponible');
    console.log('OK · Google sin cliente, motor ausente, monitor sin fuentes y reintento parcial.');
  });
  await scenario('recuperar', async ({ p, d, click, visible, detail, back }) => {
    await detail('google');
    await detail('drive');
    await click('Elegir carpetas');
    await visible(/Google no pudo renovar/);
    await click('Volver a autorizar');
    await visible('Autorización actualizada.');
    await back('drive');
    await back('google');
    await detail('voice');
    await visible('Windows bloqueó el micrófono');
    await click('Volver a comprobar');
    const toggle = d.getByRole('switch', { name: 'Activar dictado por voz' });
    await toggle.click();
    await visible(/El atajo está ocupado/);
    assert.equal(await toggle.getAttribute('aria-checked'), 'false');
    await d.locator('.voice-shortcut-wrap button').first().click();
    await p.keyboard.press('Control+Alt+KeyD');
    await toggle.click();
    await visible('Dictado activado');
    await back('voice');
    await p.evaluate(() => {
      window.healthyAgents = window.__WEEKORA_AGENTS_MOCK__;
      window.__WEEKORA_AGENTS_MOCK__ = {
        ...window.healthyAgents,
        unreadable: ['codex'],
        agents: window.healthyAgents.agents.filter((a) => a.provider !== 'codex'),
      };
    });
    await detail('agents');
    await click('Activar monitor');
    await visible('No se pudo verificar la actividad');
    await visible('Sin verificar');
    await p.evaluate(() => {
      window.__WEEKORA_AGENTS_MOCK__ = window.healthyAgents;
    });
    await click('Volver a intentar');
    await visible('Monitor activado');
    await click('Desactivar monitor');
    console.log('OK · Recuperación de Drive, micrófono, atajo ocupado y lectura de agentes.');
  });
  for (const motion of ['reduce', 'no-preference'])
    await scenario(
      'microfono',
      async ({ p, d, detail, visible, back }) => {
        for (const width of [1024, 736, 680, 660, 560, 390, 320]) {
          await p.setViewportSize({ width, height: 540 });
          for (const key of ['voice', 'privacy', 'google', 'chat', 'agents', 'folders']) {
            await detail(key);
            if (key === 'voice') await visible('No se detectó un micrófono');
            const panel = d.locator('.ps-page');
            assert.equal(
              await panel.evaluate((el) => getComputedStyle(el).animationName),
              motion === 'reduce' ? 'none' : 'ps-enter'
            );
            await back(key);
            assert.equal(
              await panel.evaluate((el) => getComputedStyle(el).animationName),
              motion === 'reduce' ? 'none' : 'ps-return'
            );
            assert.ok(
              await d.evaluate((el) =>
                [el, ...el.querySelectorAll('.ps-main,.ps-content')].every(
                  (n) => n.scrollWidth <= n.clientWidth + 1
                )
              ),
              'desborde ' + width + ' ' + key
            );
          }
        }
        console.log('OK · Foco, regreso y anchos de 320 a 1024 px · ' + motion);
      },
      motion
    );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
