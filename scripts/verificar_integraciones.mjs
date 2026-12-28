// El catálogo y las vistas previas se prueban sobre la UI real con IPC ficticio.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const baseURL = process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({
    baseURL,
    reducedMotion: 'reduce',
    viewport: { width: 430, height: 680 },
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8_000);
  await page.addInitScript(() => {
    const owner = 'fixture-owner';
    const creds = { id: owner, signedIn: true, email: 'prueba@example.test', planEnabled: true };
    const profile = { email: 'google@example.test' };
    const saved = JSON.parse(sessionStorage.getItem('google-testing') || 'null');
    const items =
      saved ||
      ['gmail', 'calendar', 'drive'].map((id) => ({
        id,
        connected: false,
        enabled: false,
        mode: 'read',
        selected: [],
      }));
    const preview = {
      cuenta: profile.email,
      para: ['cliente@example.test'],
      cc: ['equipo@example.test'],
      cco: ['copia@example.test'],
      asunto: 'Tu presupuesto',
      cuerpo: 'Hola Ana,\n\nRecibí los cambios.',
      operación: 'Enviar correo',
    };
    const history = [
      { id: 3, run: 'edit', role: 'user', status: '', text: 'Actualizá la checklist.', preview: null },
      { id: 4, run: 'edit', role: 'action', status: 'saved', text: 'Actualizar checklist', preview: null },
      {
        id: 5,
        run: 'edit',
        role: 'assistant',
        status: 'done',
        text: 'Checklist actualizada.',
        preview: null,
      },
      { id: 6, run: 'old', role: 'user', status: '', text: 'Buscá el presupuesto.', preview: null },
      { id: 7, run: 'old', role: 'assistant', status: 'done', text: 'Reviso Gmail.', preview: null },
      { id: 8, run: 'old', role: 'tool', status: 'read', text: 'Consultar cuenta', preview: null },
      {
        id: 10,
        run: 'old',
        role: 'tool',
        status: 'read',
        text: 'Buscar correo',
        preview: {
          links: [{ label: 'Abrir presupuesto', url: 'https://mail.google.com/mail/u/0/#all/0123' }],
        },
      },
      {
        id: 11,
        run: 'old',
        role: 'assistant',
        status: 'done',
        text: 'Encontré el presupuesto.',
        preview: null,
      },
      { id: 12, run: 'current', role: 'action', status: 'pending', text: 'Enviar respuesta', preview },
    ];
    let permission = null,
      nextId = 1,
      live = false,
      draft = '';
    const callbacks = new Map(),
      listeners = new Map();
    const emit = (event, payload = null) => {
      for (const [id, name] of listeners) if (name === event) callbacks.get(id)?.({ event, id, payload });
    };
    window.testGooglePrompt = (token) => {
      permission = {
        token,
        request: {
          service: 'gmail',
          tool: 'search_threads',
          email: profile.email,
          message: 'Permitir la búsqueda de **tres conversaciones**.',
        },
      };
      emit('pulso-changed');
    };
    window.testWorking = () => {
      live = true;
      history.push(
        { id: 13, run: 'live', role: 'user', status: '', text: 'Revisá la agenda.', preview: null },
        { id: 14, run: 'live', role: 'tool', status: 'read', text: 'Consultar agenda', preview: null },
        { id: 15, run: 'live', role: 'assistant', status: 'working', text: '', preview: null }
      );
      emit('pulso-changed');
    };
    window.testEdit = () => {
      history.at(-1).status = 'done';
      history.push(
        {
          id: 16,
          run: 'live',
          role: 'action',
          status: 'saved',
          text: 'Guardado',
          preview: {
            detail: { title: 'Agregar bloque', Elemento: 'Preparar bocetos' },
            target: { kind: 'checklist', id: 'brief', blockId: 'b1' },
          },
        },
        { id: 17, run: 'live', role: 'assistant', status: 'working', text: '', preview: null }
      );
      emit('pulso-changed');
    };
    window.testDone = () => {
      live = false;
      Object.assign(history.at(-1), { status: 'done', text: draft });
      draft = '';
      emit('pulso-changed');
    };
    window.testManyChanges = () => {
      const run = 'sections';
      const target = { kind: 'checklist', id: 'brief' };
      const reviews = ['Diseño', 'Contenido', 'Desarrollo', 'Pruebas', 'Entrega'].flatMap((title, i) => {
        const sectionId = 'section-' + i;
        return [
          {
            kind: 'section', id: sectionId, before: null, generation: 'demo',
            after: { target: { ...target, sectionId }, fields: { Título: title, Checklist: 'Web' } },
          },
          ...Array.from({ length: 5 }, (_, j) => {
            const blockId = sectionId + '-' + j;
            return {
              kind: 'block', id: blockId, before: null, generation: 'demo',
              after: {
                target: { ...target, blockId }, sectionId,
                fields: { Texto: title + ' paso ' + (j + 1), Estado: 'Pendiente', Sección: title, Checklist: 'Web' },
              },
            };
          }),
        ];
      });
      history.push(
        { id: 23, run, role: 'user', status: '', text: 'Armá el plan para la web.', preview: null },
        { id: 24, run, role: 'action', status: 'saved', text: 'Agregar secciones', preview: null, reviews },
        { id: 25, run, role: 'assistant', status: 'done', text: 'Ya organicé el plan de trabajo.', preview: null }
      );
      emit('pulso-changed');
    };
    window.testInterrupted = () => {
      history.splice(
        history.findIndex((e) => e.id === 12),
        1,
        {
          ...history.find((e) => e.id === 12),
          status: 'cancelled',
        }
      );
      history.push(
        {
          id: 18,
          run: 'partial',
          role: 'user',
          status: '',
          text: 'Agregá cinco tareas. @Anterior @Viejo',
          preview: {
            contextLabel: 'Pendientes',
            references: {
              mentions: [
                { kind: 'project', id: 'removed', name: 'Anterior', start: 21 },
                { kind: 'project', id: 'project', name: 'Viejo', start: 31 },
              ],
              quotes: [],
            },
          },
        },
        ...[19, 20, 21].map((id) => ({
          id,
          run: 'partial',
          role: 'action',
          status: 'saved',
          text: 'Agregar bloque',
          preview: null,
        })),
        {
          id: 22,
          run: 'partial',
          role: 'assistant',
          status: 'failed',
          text: 'Se interrumpió la conexión.',
          preview: null,
        }
      );
      emit('pulso-changed');
    };
    window.testReply = () => {
      draft = 'Tu agenda está al día.';
      emit('pulso-delta', { run: 'live', delta: draft, revision: 1 });
    };
    window.testCalls = [];
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      transformCallback(fn) {
        const id = nextId++;
        callbacks.set(id, fn);
        return id;
      },
      unregisterCallback(id) {
        callbacks.delete(id);
      },
      async invoke(command, payload = {}) {
        if (command === 'plugin:event|listen') {
          listeners.set(payload.handler, payload.event);
          return payload.handler;
        }
        if (command === 'plugin:event|unlisten') {
          listeners.delete(payload.eventId);
          return;
        }
        if (command.startsWith('plugin:')) return 1;
        if (command === 'pulso_desktop') window.testCalls.push({ command, ...payload });
        if (command === 'pulso_desktop') return { dot: true, shortcut: 'Ctrl+Alt+P', audioMode: 'silent' };
        if (command === 'pulso_decide') {
          window.testCalls.push({ command, ...payload });
          return;
        }
        if (command === 'pulso_start') {
          window.testCalls.push({ command, ...payload });
          throw Error('Falló el envío de prueba.');
        }
        if (command !== 'pulso_api') return null;
        const { action, args } = payload;
        if (action === 'currentElement') {
          window.testCalls.push({ action, args });
          return history.find((e) => e.id === args.id).reviews.find((r) => r.id === args.element).after;
        }
        if (action === 'contextIndex')
          return { generation:'fixture', financeScopes:[], projects: [{ id: 'project', name: 'Nuevo' }], checklists: [] };
        if (action === 'snapshot')
          return {
            owner,
            history,
            googlePermission: permission,
            model: null,
            account: { activeAccountId: owner, accounts: [creds] },
            memories: [],
            usage: { requests: 0, input: 0, output: 0 },
            busy: live,
            run: live ? 'live' : undefined,
            draft,
            draftRevision: draft ? 1 : 0,
          };
        if (action === 'googlePermission') {
          if (!permission || permission.token !== args.token) throw Error('Permiso vencido');
          window.testCalls.push({ action, args });
          permission = null;
          emit('pulso-changed');
          return;
        }
        if (action === 'folders') return [];
        if (action === 'models')
          return { models: [{ id: 'fixture', displayName: 'Modelo de prueba' }], suggested: 'fixture' };
        if (action === 'integrationSummary') return {signedIn:true,planEnabled:true,folders:0,google:{available:sessionStorage.getItem('build-without-google')!=='1',items:items.map(i=>({...i,count:i.selected.length}))}};
        if (action === 'integrations')
          return { items, available: sessionStorage.getItem('build-without-google') !== '1' };
        const item = items.find((i) => i.id === args.service);
        window.testCalls.push({ action, args });
        if (args.owner !== owner) throw Error('Cuenta incorrecta');
        if (action === 'integrationConnect')
          Object.assign(item, profile, { mode: args.mode, connected: true, enabled: true });
        if (action === 'integrationMode') item.mode = args.mode;
        if (action === 'integrationDisconnect')
          Object.assign(item, { mode: 'read', connected: false, enabled: false, selected: [] });
        if (action === 'integrationToggle') item.enabled = args.enabled;
        if (action === 'integrationChoices') {
          const names =
            item.id === 'calendar' ? ['Agenda del estudio', 'Cumpleaños'] : ['Landing demo', 'Facturas'];
          return {
            items: names
              .map((name, i) => ({ name, id: 'resource-' + i }))
              .filter((row) => row.name.includes(args.query)),
          };
        }
        if (action === 'integrationSelection')
          Object.assign(item, { selected: args.selected, selectedNames: args.selectedNames });
        sessionStorage.setItem('google-testing', JSON.stringify(items));
      },
    };
  });
  await page.goto('/pulso.html');
  const preview = page.getByRole('region', { name: 'Vista previa de Gmail' });
  for (const value of [
    'google@example.test',
    'cliente@example.test',
    'equipo@example.test',
    'copia@example.test',
    'Tu presupuesto',
    /Recibí los cambios/,
  ]) {
    await preview.getByText(value, { exact: typeof value === 'string' }).waitFor();
  }
  await page.getByRole('button', { name: 'Confirmar envío', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Descartar', exact: true }).click();
  const consulted = page.locator('.pa-turn-activity').filter({ hasText: 'Buscar correo' });
  assert.equal(await consulted.evaluate((el) => el.open), false);
  assert.equal(
    await page
      .locator('.pa-turn-activity > summary')
      .filter({ hasText: /^Listo/ })
      .count(),
    2
  );
  assert.ok(
    await consulted.evaluate(
      (el) =>
        el.previousElementSibling.dataset.role === 'user' &&
        el.nextElementSibling.dataset.role === 'assistant'
    )
  );
  assert.equal(await consulted.locator('[data-role="tool"]').count(), 2);
  assert.equal(await page.getByText('Reviso Gmail.', { exact: true }).isVisible(), false);
  await consulted.locator(':scope > summary').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Abrir presupuesto', exact: true }).click();
  await page.evaluate(() => window.testGooglePrompt('permitir'));
  const permission = page.getByRole('group', { name: 'Gmail pide permiso' });
  await permission.getByText('tres conversaciones', { exact: true }).waitFor();
  await permission.getByRole('button', { name: 'Permitir una vez' }).click();
  await permission.waitFor({ state: 'detached' });
  const initialCalls = await page.evaluate(() => window.testCalls);
  assert.equal(
    initialCalls.filter((call) => call.command === 'pulso_decide' && call.approve === false && call.id === 12)
      .length,
    1
  );
  assert.deepEqual(
    initialCalls.filter((call) => call.action === 'googlePermission').map((call) => call.args),
    [{ token: 'permitir', allow: true }]
  );
  assert.equal(
    initialCalls.filter((call) => call.action === 'integrationOpen' && call.args.owner === 'fixture-owner')
      .length,
    1
  );
  await page.evaluate(() => window.testWorking());
  const line = page.locator('.pa-progress[data-phase=work]');
  await line.filter({ hasText: 'Trabajando · consultando agenda' }).waitFor();
  const original = await line.elementHandle();
  await page.evaluate(() => window.testEdit());
  await line.filter({ hasText: 'Trabajando · agregando bloque' }).waitFor();
  assert.equal(await page.locator('[data-feedback-entry="16"]').count(), 0);
  await page.evaluate(() => window.testReply());
  await page.getByText('Tu agenda está al día.', { exact: true }).waitFor();
  await page.getByRole('status').filter({ hasText: 'Respondiendo…' }).waitFor();
  assert.equal(await original.evaluate((el) => el.isConnected && el.dataset.phase), 'reply');
  await page.evaluate(() => window.testDone());
  const completed = page.locator('.pa-turn-activity').filter({ hasText: 'Consultar agenda' });
  await completed.locator('summary').first().waitFor();
  assert.equal(await completed.evaluate((el) => el.open), false);
  const link = page.getByRole('button', { name: 'Abrir bloque · Preparar bocetos' });
  await link.click();
  const destination = await page.evaluate(() => window.testCalls.find((c) => c.action === 'workspace').value);
  assert.deepEqual(JSON.parse(destination), { kind: 'checklist', id: 'brief', blockId: 'b1' });
  await completed.locator(':scope > summary').click();
  assert.equal(await completed.locator('[data-phase="step"]:visible').count(), 2);
  await completed.getByText('Ver detalle').click();
  await completed.getByText('Preparar bocetos', { exact: true }).waitFor();
  await page.evaluate(() => window.testInterrupted());
  const field = page.getByRole('textbox', { name: 'Mensaje a Pulso' });
  await field.fill('Borrador previo');
  await page.getByRole('button', { name: 'Recuperar mensaje' }).last().click();
  assert.equal(await field.inputValue(), 'Agregá cinco tareas. @Anterior @Nuevo');
  await page.getByText(/ya guardó 3 cambios/).waitFor();
  const send = page.getByRole('button', { name: 'Enviar mensaje' });
  assert.ok(await send.isDisabled());
  await page.getByRole('button', { name: 'continuá sin contexto' }).click();
  assert.ok(await send.isDisabled());
  await page.getByRole('button', { name: 'Reemplazar', exact: true }).click();
  await page.locator('.pa-mention-menu [role=option]').first().click();
  assert.equal(await field.inputValue(), 'Agregá cinco tareas. @Nuevo @Nuevo');
  assert.ok(await send.isEnabled());
  assert.equal(
    await page.evaluate(() => window.testCalls.filter((c) => c.command === 'pulso_start').length),
    0
  );
  await field.fill('Agregá las dos tareas que faltan.');
  await send.click();
  await page.getByText('Falló el envío de prueba.', { exact: false }).waitFor();
  assert.equal(await field.inputValue(), 'Agregá las dos tareas que faltan.');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  assert.equal(await field.inputValue(), 'Borrador previo');
  await page.evaluate(() => window.testManyChanges());
  const changes = page.locator('.pa-message-list > .pa-changes');
  const summary = changes.locator(':scope > summary');
  await summary.getByText('5 secciones · 25 tareas').waitFor();
  assert.equal(await changes.locator('.pa-comparison:visible').count(), 0);
  await summary.click();
  assert.equal(await changes.locator('.pa-changes > summary:visible').count(), 5);
  const group = changes.locator('.pa-changes').filter({ hasText: 'Contenido' });
  await group.locator('summary').press('Enter');
  assert.equal(await changes.locator('.pa-comparison:visible').count(), 6);
  assert.equal(await page.evaluate(() => window.testCalls.some((c) => c.action === 'currentElement')), false);
  const task = group.locator('.pa-comparison').filter({ hasText: 'Contenido paso 3' });
  await task.getByRole('button', { name: /Tarea creada/ }).click();
  await task.getByText('Después de Pulso').waitFor();
  await task.getByRole('button', { name: 'Abrir bloque' }).click();
  const opened = await page.evaluate(() => window.testCalls.findLast((c) => c.action === 'workspace').value);
  assert.equal(JSON.parse(opened).blockId, 'section-1-2');
  await summary.click();
  assert.equal(await changes.locator('.pa-comparison:visible').count(), 0);
  const settings = page.getByRole('dialog', { name: 'Ajustes de Pulso' });
  async function openCatalog() {
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await settings.getByRole('combobox', { name: 'Sección de ajustes' }).click();
    await settings.getByRole('option', { name: 'Integraciones', exact: true }).click();
    await settings.locator('[data-subpage="google"]').click();
  }
  await openCatalog();
  await page.evaluate(() => window.testGooglePrompt('descartar'));
  const modalPermission = settings.getByRole('group', { name: 'Gmail pide permiso' });
  await modalPermission.getByRole('button', { name: 'Descartar' }).click();
  await modalPermission.waitFor({ state: 'detached' });
  assert.deepEqual(
    await page.evaluate(() =>
      window.testCalls.filter((call) => call.action === 'googlePermission').map((call) => call.args.allow)
    ),
    [true, false]
  );
  const gmail = settings.getByRole('region', { name: 'Gmail', exact: true });
  assert.equal(
    await settings.getByRole('button', { name: /^Conectar (Gmail|Google Calendar|Google Drive)$/ }).count(),
    3
  );
  assert.equal(await settings.getByText(/cliente de Google|Google Cloud|secreto del cliente/i).count(), 0);
  await gmail.getByRole('button', { name: 'Conectar Gmail', exact: true }).click();
  await settings.getByRole('button',{name:'Continuar con Google'}).click();
  await gmail.getByRole('button', { name: 'Habilitar borradores y envíos', exact: true }).click();
  await settings.getByRole('button',{name:'Continuar con Google'}).click();
  await gmail.getByText('Lectura y envío', { exact: true }).waitFor();
  await gmail.getByRole('button', { name: 'Pausar acceso', exact: true }).click();
  await gmail.getByText('En pausa', { exact: true }).waitFor();
  assert.ok(await gmail.getByRole('button', { name: 'Volver a solo lectura' }).isEnabled());
  await gmail.getByRole('button', { name: 'Reanudar acceso' }).click();
  await gmail.getByRole('button', { name: 'Volver a solo lectura' }).click();
  const back = settings.getByRole('button', { name: 'Volver a Servicios de Google' });
  await back.click();
  for (const [service, type, chosen] of [
    ['Google Calendar', 'calendarios', 'Agenda del estudio'],
    ['Google Drive', 'carpetas', 'Landing demo'],
  ]) {
    const area = settings.getByRole('region', { name: service, exact: true });
    await area.getByRole('button', { name: 'Conectar ' + service, exact: true }).click();
    await settings.getByRole('button',{name:'Continuar con Google'}).click();
    await area.getByRole('button', { name: 'Elegir ' + type, exact: true }).click();
    await area.getByRole('searchbox').fill(chosen);
    await area.getByRole('checkbox', { name: chosen }).check();
    await area.getByRole('button', { name: 'Guardar selección (1)' }).click();
    await area.getByText(/Acceso de lectura a 1/).waitFor();
    await back.click();
  }
  assert.ok(await settings.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.reload();
  await openCatalog();
  const drive = settings.getByRole('region', { name: 'Google Drive', exact: true });
  await drive.getByRole('button', { name: /^Google Drive/ }).click();
  await drive.getByRole('button', { name: 'Elegir carpetas' }).click();
  assert.ok(await drive.getByRole('checkbox', { name: 'Landing demo' }).isChecked());
  await drive.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await drive.getByRole('button', { name: 'Desconectar' }).click();
  await drive.getByRole('button', { name: 'Confirmar desconexión' }).click();
  await drive.getByRole('button', { name: 'Conectar Google Drive' }).waitFor();
  await page.evaluate(() => sessionStorage.setItem('build-without-google', '1'));
  await page.reload();
  await openCatalog();
  await settings.getByText('Esta versión de Pulso no admite nuevas conexiones con Google.').waitFor();
  assert.ok(await drive.getByRole('button', { name: 'Conectar Google Drive' }).isDisabled());
  assert.deepEqual(errors, []);
  console.log(
    'OK · Permiso de Google en el chat y en Ajustes, descarte, progreso unificado, pasos desplegables y acceso al bloque editado. Catálogo, selección, pausa y vista previa de envío verificados.'
  );
} finally {
  await browser.close();
}
