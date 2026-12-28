// Demo local de Pulso. El perfil de SQLite y el espacio del navegador son ficticios.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const profile = randomUUID();
  const today = '2026-12-12';
  const page = await browser.newPage({
    baseURL: process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/',
    timezoneId: 'America/Buenos_Aires',
    reducedMotion: 'no-preference',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(7500);
  await page.clock.setFixedTime(new Date(today + 'T15:00:00Z'));
  await page.addInitScript(
    ({ profile, today }) => {
      localStorage.setItem('weekora.finance.demo-profile.v1', profile);
      localStorage.setItem(
        'personal-workspace.preview.v1',
        JSON.stringify({
          version: 2,
          theme: 'mineral',
          projects: [],
          checklists: [],
          groups: [],
          ungroupedCollapsed: false,
          lastProject: '',
          lastChecklist: '',
          reminders: ['uno', 'dos'].map((id) => ({ id, title: 'Aviso duplicado', date: today, note: id })),
        })
      );
    },
    { profile, today }
  );
  const read = async () => {
    const response = await page.request.post('/__weekora/finance', { data: { profile, today } });
    assert.ok(response.ok());
    return response.json();
  };
  const main = page.locator('#workspace');
  const dialog = page.getByRole('dialog');
  const button = (name, scope = main) => scope.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, page.locator('.floating-nav-pill')).click();
  const focused = (el) => el.evaluate((node) => node === document.activeElement);
  const escape = async () => {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  };
  const settle = async (el) =>
    el.evaluate(async (node) => {
      const effects = node.getAnimations({ subtree: true }).filter((a) => a.effect.target === node);
      await Promise.allSettled(effects.map((a) => a.finished));
    });
  const heading = main.locator('.due-pagination h2');
  const prev = button('Mes anterior'),
    next = button('Mes siguiente');
  const layout = main.locator('.due-layout'),
    tabs = main.locator('.due-register-nav');
  const filter = (name) => button(name, main.locator('.due-filters'));
  const event = (id) => main.locator('[data-page-motion="calendar"] [data-event-id="' + id + '"]');
  const notice = (id) => main.locator('[data-notice-id="' + id + '"]');
  const day = (date) => main.locator('.due-day[data-date="' + date + '"]');
  const related = main.locator('[data-related]');
  const checkMarker = async (group) => {
    await settle(group);
    assert.ok(
      await group.evaluate((el) => {
        const selected = el.querySelector('[aria-pressed=true]');
        const marker = getComputedStyle(el, '::before');
        const matrix = new DOMMatrix(marker.transform);
        return (
          Math.abs(matrix.e - selected.offsetLeft) < 1 &&
          Math.abs(
            matrix.f +
              parseFloat(marker.top) +
              parseFloat(marker.height) -
              selected.offsetTop -
              selected.offsetHeight
          ) < 1 &&
          Math.abs(parseFloat(marker.width) - selected.offsetWidth) < 1 &&
          selected.offsetLeft + selected.offsetWidth <= el.clientWidth + 1
        );
      }),
      'La marca debe seguir al botón seleccionado'
    );
  };
  await page.goto('/');
  await nav('Agenda');
  const nube = 'subscription:sub-nube';
  await notice(nube).waitFor();
  await settle(main.locator('.due-workspace'));
  for (const [width, height] of [
    [1360, 768],
    [900, 650],
    [430, 680],
    [360, 700],
  ]) {
    await page.setViewportSize({ width, height });
    const positions = () =>
      main
        .locator('.due-arrows, .due-today, .due-filters, .due-layout')
        .evaluateAll((nodes) => nodes.map((n) => [n.offsetLeft, n.offsetTop, n.offsetWidth, n.offsetHeight]));
    const initial = await positions();
    await next.click();
    assert.match(await heading.innerText(), /Enero de 2027/);
    assert.deepEqual(await positions(), initial);
    await prev.click();
    assert.match(await heading.innerText(), /Diciembre de 2026/);
    assert.deepEqual(await positions(), initial);
    // Octubre y noviembre de 2026 tienen cinco y seis filas.
    await prev.press('Enter');
    assert.equal(await main.locator('.due-calendar tbody tr').count(), 6);
    await prev.press('Enter');
    assert.equal(await main.locator('.due-calendar tbody tr').count(), 5);
    assert.deepEqual(await positions(), initial);
    await button('Hoy').click();
    assert.equal(await day(today).getAttribute('aria-current'), 'date');
    assert.ok(await main.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  }
  for (const name of ['Clientes', 'Dominios', 'Suscripciones personales', 'Avisos', 'Calendario']) {
    const tab = button(name, tabs);
    await tab.click();
    assert.ok(await focused(tab));
    await checkMarker(tabs);
  }
  await page.setViewportSize({ width: 1360, height: 880 });
  await checkMarker(tabs);
  await next.focus();
  for (const key of [next, next, prev, next]) await key.press('Enter');
  assert.match(await heading.innerText(), /Febrero de 2027/);
  await notice(nube).hover();
  assert.equal(await related.count(), 0);
  assert.match(await heading.innerText(), /Febrero de 2027/);
  await button('Hoy').click();

  // Mismo título y día. El segundo aviso debe señalar únicamente su propia fila.
  await notice('reminder:dos').hover();
  assert.equal(await related.count(), 1);
  assert.equal(await related.getAttribute('data-event-id'), 'reminder:dos');
  await heading.hover();
  assert.equal(await related.count(), 0);
  await notice('reminder:dos').focus();
  await page.keyboard.press('Tab');
  assert.ok(await focused(notice(nube)));
  assert.equal(await related.locator('.due-day').getAttribute('data-date'), today);
  await page.keyboard.press('Tab');
  assert.equal(await related.getAttribute('data-event-id'), 'domain:domain-norte');
  await filter('Avisos').click();
  await notice(nube).hover();
  assert.equal(await related.count(), 0);
  assert.equal(await filter('Avisos').getAttribute('aria-pressed'), 'true');
  await button('Lista').click();
  assert.ok(await focused(button('Lista')));
  await checkMarker(layout);
  assert.equal(await main.locator('.due-list .due-event-row').count(), 2);
  await notice('reminder:uno').hover();
  assert.equal(await related.getAttribute('data-event-id'), 'reminder:uno');
  await event('reminder:uno').click();
  await escape();
  assert.ok(await focused(event('reminder:uno')));
  await button('Mes').click();
  await checkMarker(layout);
  assert.equal(await filter('Avisos').getAttribute('aria-pressed'), 'true');
  await filter('Todos').click();
  await day(today).press('Enter');
  await escape();
  assert.ok(await focused(day(today)));
  await main.locator('.due-overflow').first().click();
  await dialog.locator('[data-event-id="' + nube + '"]').click();
  await button('Confirmar débito', dialog).waitFor();
  await escape();
  assert.ok(await focused(day(today)));

  const initial = await read();
  await event('domain:domain-atlas').click();
  await button('Editar seguimiento', dialog).click();
  await dialog.getByLabel('Vencimiento', { exact: true }).fill('2026-12-19');
  await button('Guardar seguimiento', dialog).click();
  await dialog.getByRole('status').waitFor();
  assert.equal(await dialog.locator('[data-confirmed]').count(), 0);
  assert.equal((await read()).expenses.length, initial.expenses.length);
  await escape();
  assert.ok(await focused(event('domain:domain-atlas')));
  assert.equal(
    await event('domain:domain-atlas').evaluate(
      (el) => el.closest('td').querySelector('.due-day').dataset.date
    ),
    '2026-12-19'
  );

  // Un error de escritura no modifica la ficha ni consume el borrador.
  let reject = true;
  await page.route('**/__weekora/finance', (route) => {
    if (reject && route.request().postDataJSON().action?.type === 'paySubscription') {
      reject = false;
      return route.fulfill({ status: 500, json: { error: 'Fallo de prueba' } });
    }
    return route.continue();
  });
  await notice(nube).click();
  await button('Confirmar débito', dialog).click();
  const amount = dialog.getByLabel('Importe final en pesos (ARS)');
  await amount.fill('12345,67');
  const pay = button('Registrar pago', dialog);
  await pay.click();
  assert.match(await dialog.getByRole('alert').innerText(), /Fallo de prueba/);
  assert.equal(await amount.inputValue(), '12345,67');
  assert.equal(await dialog.locator('[data-confirmed]').count(), 0);
  assert.equal((await read()).personalPayments.length, initial.personalPayments.length);
  assert.equal(await notice(nube).count(), 1);
  await pay.click();
  const confirmed = dialog.locator('[data-confirmed]');
  assert.match(await dialog.getByRole('status').innerText(), /Pago personal registrado/);
  assert.match(await confirmed.innerText(), /12\.?345,67/);
  assert.equal((await read()).personalPayments.length, initial.personalPayments.length + 1);
  await escape();
  assert.ok(await focused(day(today)));
  assert.equal(await notice(nube).count(), 0);

  await event('domain:domain-norte').click();
  await button('Marcar como renovado', dialog).click();
  await dialog.getByLabel('Importe pagado (ARS)').fill('3500');
  await button('Confirmar renovación', dialog).click();
  assert.match(await dialog.getByRole('status').innerText(), /Renovación registrada/);
  assert.match(await confirmed.innerText(), /2027/);
  assert.equal((await read()).expenses.length, initial.expenses.length + 1);
  await escape();
  assert.ok(await focused(day('2026-12-13')));
  assert.equal(await notice('domain:domain-norte').count(), 0);

  await main.locator('.due-chip').filter({ hasText: 'Casa Norte' }).click();
  await button('Marcar como cobrada', dialog).click();
  assert.match(await dialog.getByRole('status').innerText(), /Cobro registrado/);
  assert.match(await confirmed.innerText(), /75\.?000/);
  assert.equal((await read()).incomes.length, initial.incomes.length + 1);
  await escape();
  assert.ok(await focused(day('2026-12-10')));
  assert.equal(await main.locator('.due-chip').filter({ hasText: 'Casa Norte' }).count(), 0);
  await nav('Inicio');
  await button('Ver todos los pendientes').click();
  const pending = await dialog.innerText();
  assert.doesNotMatch(pending, /casanorte\.com\.ar/);
  assert.match(pending, /estudioatlas\.com/);
  const client = dialog.locator('.ph-customer').filter({ hasText: 'Casa Norte' });
  await client.locator('summary').click();
  assert.doesNotMatch(await client.innerText(), /diciembre de 2026/i);
  await escape();

  await nav('Agenda');
  // Revisar los cuadros que recibió el navegador antes de que termine la transición.
  const monthMotion = (arrow) =>
    arrow.evaluate((el) => {
      const results = document.querySelector('[data-page-motion="calendar"]');
      el.click();
      return new Promise((resolve) =>
        requestAnimationFrame(() => {
          const frames = results.getAnimations().map((a) => a.effect.getKeyframes()[0]);
          resolve(frames.find((frame) => frame.transform)?.transform);
        })
      );
    });
  assert.equal(await monthMotion(next), 'translateX(12px)');
  assert.equal(await monthMotion(prev), 'translateX(-12px)');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calendar = main.locator('[data-page-motion="calendar"]');
  await page.waitForFunction(
    () => !document.querySelector('[data-page-motion="calendar"]').getAnimations().length
  );
  await next.click();
  assert.match(await heading.innerText(), /Enero de 2027/);
  assert.equal(await calendar.evaluate((el) => el.getAnimations().length), 0);
  await button('Lista').click();
  await checkMarker(layout);
  await button('Hoy').click();
  await event('reminder:uno').press('Enter');
  await dialog.getByLabel('Fecha', { exact: true }).fill('2027-01-28');
  await button('Guardar cambios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.match(await heading.innerText(), /Enero de 2027/);
  assert.ok(await focused(event('reminder:uno')));
  assert.equal(
    await main.locator('.due-list-day:has([data-event-id="reminder:uno"]) h3').getAttribute('data-date'),
    '2027-01-28'
  );
  assert.deepEqual(errors, []);
  console.log(
    'OK · Mes, Lista, filtros, pestañas, cuatro anchos, avisos duplicados, foco, edición de fecha, error y reintento, débito, renovación, cobro e Inicio.'
  );
} finally {
  await browser.close();
}
