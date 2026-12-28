// Ejecutar con la demo local. Todas las escrituras usan un perfil nuevo de prueba.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
try {
  const profile = randomUUID(),
    today = '2026-12-12';
  const page = await browser.newPage({
    baseURL: process.env.WEEKORA_TEST_URL || 'http://127.0.0.1:5174/',
    viewport: { width: 1360, height: 768 },
    timezoneId: 'America/Buenos_Aires',
    reducedMotion: 'no-preference',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date(today + 'T15:00:00Z'));
  await page.addInitScript((id) => {
    localStorage.setItem('weekora.finance.demo-profile.v1', id);
    window.cues = [];
    HTMLMediaElement.prototype.play = async function () {
      window.cues.push(this.src.split('/').pop());
    };
    window.values = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, timing) {
      if (this.parentElement?.matches('.finance-value') && this.ariaHidden === 'true')
        window.values.push([this.textContent, this.nextElementSibling.textContent]);
      return animate.call(this, frames, timing);
    };
  }, profile);
  const read = async () => {
    const response = await page.request.post('/__weekora/finance', { data: { profile, today } });
    assert.ok(response.ok());
    return response.json();
  };
  const main = page.locator('#workspace');
  const dialog = page.getByRole('dialog');
  const button = (name, root = main) => root.getByRole('button', { name, exact: true });
  const nav = (name) => button(name, page.locator('.floating-nav-pill')).click();
  const close = async () => {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  };
  const cues = () => page.evaluate(() => window.cues.splice(0).filter((cue) => cue === 'saved.wav'));
  const changes = () => page.evaluate(() => window.values.splice(0));
  const period = main.getByRole('combobox', { name: 'Mes de consulta' });
  const choose = async (name) => {
    await period.click();
    await page.getByRole('option', { name, exact: true }).click();
  };
  const cents = (selector) =>
    main.locator(selector).evaluateAll((nodes) => nodes.map((n) => Number(n.dataset.cents)));
  const amount = () => cents('.finance-amount');
  const activity = () => cents('.finance-activity dd:nth-child(2)').then((a) => a.slice(0, 2));
  const share = () => cents('.finance-share dd');
  const entries = main.locator('.finance-movements .finance-entry');
  const track = main.locator('.finance-recovery-track span');
  const marked = main.locator('.finance-entry[data-saved]');
  const recovery = main.locator('.finance-recovery .finance-disclosure');
  const summary = recovery.locator('summary');
  const settle = (el) =>
    el.evaluate(async (node) => {
      await Promise.allSettled(node.getAnimations({ subtree: true }).map((a) => a.finished));
      if (node.tagName === 'DETAILS') {
        // Chromium omits ::details-content transitions from getAnimations().
        for (let i = 0; i < 45; i++) {
          const style = getComputedStyle(node, '::details-content');
          if (node.open ? style.opacity === '1' : style.contentVisibility === 'hidden') break;
          await new Promise(requestAnimationFrame);
        }
      }
    });
  const checkScope = async (name) => {
    const tabs = main.locator('.finance-scopes');
    await main.getByRole('combobox', { name: 'Espacio financiero' }).click();
    await page.getByRole('option', { name, exact: true }).click();
    const choice = button('Resumen', tabs);
    await choice.click();
    await settle(main.locator('.finance-page'));
    assert.ok(
      await choice.evaluate((el) => {
        const mark = getComputedStyle(el.parentElement, '::before');
        return (
          document.activeElement === el &&
          Number(mark.zIndex) > 0 &&
          mark.pointerEvents === 'none' &&
          Math.abs(new DOMMatrix(mark.transform).e - el.offsetLeft) <= 1 &&
          Math.abs(parseFloat(mark.width) - el.offsetWidth) <= 1
        );
      })
    );
  };
  await page.goto('/');
  await nav('Finanzas');
  await recovery.waitFor();
  await settle(main.locator('.finance-page'));
  assert.deepEqual(await amount(), [6000]);
  assert.deepEqual(await activity(), [0, 0]);
  const initialHistory = await entries.allInnerTexts();
  const fraction = () => track.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
  assert.ok(Math.abs((await fraction()) - 50000 / 50060) < 0.00001);
  const arrow = button('Mes anterior');
  const position = () => arrow.evaluate((el) => el.getBoundingClientRect().x);
  const x = await position();
  await choose('Febrero de 2026');
  assert.equal(await position(), x);
  assert.deepEqual(await activity(), [5000000, 0]);
  assert.notDeepEqual(await entries.allInnerTexts(), initialHistory);
  assert.deepEqual(await amount(), [6000]);
  assert.equal((await changes()).length, 2);
  await choose('Diciembre de 2026');
  await changes();
  await checkScope('Personal');
  await choose('Noviembre de 2026');
  assert.equal(await period.innerText(), 'Noviembre de 2026');
  assert.deepEqual(await activity(), [0, 1250000]);
  await changes();
  await button('Mes siguiente').click();
  assert.deepEqual(await activity(), [0, 0]);
  const roll = await changes();
  // El débito también modifica el gasto mensual y la diferencia del período.
  assert.equal(roll.length, 2);
  for (const [previous, next] of roll) {
    assert.match(previous, /12\.?500/);
    assert.match(next, /\$\s*0$/);
  }
  const history = main.locator('.finance-debits .finance-history');
  await history.locator('summary').press('Enter');
  await settle(history);
  assert.equal(await history.locator('.finance-empty').isVisible(), false);
  await history.locator('summary').press('Enter');
  await checkScope('Empresa');
  assert.equal(await period.innerText(), 'Diciembre de 2026');
  assert.deepEqual(await changes(), []);
  assert.equal(await track.evaluate((el) => el.getAnimations().length), 0);

  // Invertir la apertura cuando todavía hay altura por recorrer.
  const movement = await recovery.evaluate(async (details) => {
    const trigger = details.querySelector('summary');
    const ledger = document.querySelector('.finance-movements');
    const top = (el) => el.getBoundingClientRect().top;
    const start = top(ledger),
      y = top(trigger);
    trigger.click();
    const immediate = top(ledger);
    for (let i = 0; i < 12 && top(ledger) === start; i++) await new Promise(requestAnimationFrame);
    const mid = top(ledger);
    trigger.click();
    await Promise.allSettled(details.getAnimations({ subtree: true }).map((a) => a.finished));
    for (let i = 0; i < 45 && top(ledger) !== start; i++) await new Promise(requestAnimationFrame);
    return { start, immediate, mid, end: top(ledger), fixed: top(trigger) === y };
  });
  assert.equal(movement.start, movement.immediate);
  assert.ok(movement.mid > movement.start && movement.fixed);
  assert.equal(movement.start, movement.end);
  for (const [width, height] of [
    [1360, 768],
    [900, 650],
    [430, 680],
    [360, 700],
  ]) {
    await page.setViewportSize({ width, height });
    await summary.press('Enter');
    await settle(recovery);
    const metrics = await main.evaluate((el) => {
      const scroll = el.querySelector('.finance-scroll');
      scroll.scrollLeft = 160;
      return [el.scrollWidth - el.clientWidth, scroll.scrollLeft];
    });
    assert.ok(metrics[0] <= 1);
    if (width < 500) assert.ok(metrics[1] > 0);
    await summary.press('Enter');
    await settle(recovery);
    assert.ok(await summary.evaluate((el) => el === document.activeElement));
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('.finance-scroll')), false);
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  await nav('Inicio');
  await button('Ver todos los pendientes').click();
  await dialog.locator('.ph-customer summary').filter({ hasText: 'Meridiano' }).click();
  await dialog.getByRole('button', { name: /Meridiano, Cuota de abril de 2026/i }).click();
  await dialog.getByLabel('Fecha de cobro').fill('2026-05-03');
  await cues();
  await button('Marcar como cobrada', dialog).click();
  await dialog.getByRole('status').filter({ hasText: 'Cobro registrado' }).waitFor();
  assert.deepEqual(await cues(), ['saved.wav']);
  const paid = dialog.locator('.finance-history').filter({ hasText: 'Cuotas cobradas' });
  assert.match(await paid.innerText(), /abril de 2026/i);
  assert.match(await paid.innerText(), /3 de mayo de 2026/i);
  await paid.locator('summary').press('Enter');
  await settle(paid);
  assert.equal(await paid.locator('li').first().isVisible(), false);
  await close();
  await nav('Finanzas');
  await choose('Abril de 2026');
  assert.deepEqual(await activity(), [0, 0]);
  await choose('Mayo de 2026');
  assert.deepEqual(await activity(), [10000, 0]);
  assert.deepEqual(await share(), [2000, 2000]);
  assert.deepEqual(await amount(), [0]);
  assert.equal(await fraction(), 1);
  assert.equal(await marked.count(), 0);
  await summary.click();
  await settle(recovery);
  assert.deepEqual(await cents('.finance-table tbody tr:last-child [data-cents]'), [6000, 6000, 0]);
  await summary.click();
  await settle(recovery);
  // El recibo se pierde después de escribir en SQLite. El reintento debe
  // conservar los identificadores del borrador y la solicitud original.
  const snapshot = await read();
  const expense = button('Registrar');
  await expense.click();
  await dialog.getByLabel('Descripción').fill('Borrador cancelado');
  await button('Cancelar', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await read()).expenses.length, snapshot.expenses.length);
  const requests = [];
  await page.route('**/__weekora/finance', async (route) => {
    const { action, requestId } = route.request().postDataJSON();
    if (action?.type === 'createExpense') {
      requests.push([action.id, requestId]);
      if (requests.length === 1) {
        const response = await route.fetch();
        assert.ok(response.ok());
        return route.fulfill({ status: 503, json: { error: 'Se perdió la respuesta' } });
      }
    }
    return route.continue();
  });
  await expense.click();
  const expenseName = 'Licencia anual';
  await dialog.getByRole('combobox', { name: 'Tipo de gasto' }).click();
  await dialog.getByRole('option', { name: 'Adelanto de Participante A' }).click();
  await dialog.getByLabel('Descripción').fill(expenseName);
  await dialog.getByLabel('Fecha de pago').fill('2026-12-08');
  const input = dialog.getByLabel('Importe (ARS)');
  await input.fill('120,35');
  await button('Registrar gasto', dialog).click();
  assert.match(await dialog.getByRole('alert').innerText(), /Se perdió/);
  assert.equal(await dialog.locator('[data-gesture="error"]').evaluate((el) => el.offsetWidth), 32);
  assert.equal(await input.inputValue(), '120,35');
  assert.equal(await marked.count(), 0);
  await button('Registrar gasto', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal((await read()).expenses.length, snapshot.expenses.length + 1);
  assert.equal(await marked.count(), 0); // Fuera de mayo.
  assert.match(await page.locator('.save-feedback').innerText(), /Licencia anual/);
  assert.equal(await period.innerText(), 'Mayo de 2026');
  assert.deepEqual(await activity(), [10000, 0]);
  // El excedente repartido en mayo no se aplica al gasto posterior de diciembre.
  assert.deepEqual(await amount(), [12035]);
  assert.deepEqual(await share(), [2000, 2000]);
  await marked.waitFor({ state: 'detached' });
  await choose('Diciembre de 2026');
  assert.equal(await marked.count(), 0);
  assert.deepEqual(await activity(), [0, 12035]);
  assert.match(await entries.filter({ hasText: expenseName }).innerText(), /−\s*\$\s*120,35/);
  await entries.filter({ hasText: expenseName }).click();
  await input.fill('50000,25');
  await button('Guardar cambios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.match(await marked.innerText(), /50\.?000,25/);
  assert.deepEqual(await amount(), [5000025]);
  assert.deepEqual(await activity(), [0, 5000025]);
  await settle(track);
  assert.ok(Math.abs((await fraction()) - 5006000 / 10006025) < 0.00001);
  await checkScope('Personal');
  await checkScope('Empresa');
  assert.equal(await track.evaluate((el) => el.getAnimations().length), 0);
  assert.equal(await marked.count(), 0);
  await checkScope('Personal');

  await main.locator('.finance-debits .finance-disclosure summary').click();
  await settle(main.locator('.finance-debits .finance-disclosure'));
  const cloud = main.locator('.finance-debits .finance-category').filter({ hasText: 'Nube personal' });
  assert.match(await cloud.innerText(), /US\$\s*8/);
  await cloud.click();
  await button('Confirmar débito', dialog).click();
  await dialog.getByLabel('Importe final en pesos (ARS)').fill('9876,54');
  await dialog.getByLabel('Fecha del débito').fill('2026-12-10');
  await cues();
  await button('Registrar pago', dialog).click();
  await dialog.getByRole('status').filter({ hasText: 'Pago personal registrado' }).waitFor();
  assert.deepEqual(await cues(), ['saved.wav']);
  assert.equal(await marked.count(), 0);
  await close();
  assert.match(await marked.innerText(), /Nube personal/);
  assert.equal(await marked.locator('time').getAttribute('datetime'), '2026-12-10');
  assert.deepEqual(await activity(), [0, 987654]);
  assert.match(await cloud.innerText(), /US\$\s*8/);
  assert.match(await cloud.innerText(), /Último débito:.*9\.?876,54/);
  assert.equal((await read()).personalPayments.length, snapshot.personalPayments.length + 1);
  await cloud.click();
  await button('Editar', dialog).click();
  await dialog.getByLabel('Fecha del débito').fill('2026-11-30');
  await button('Guardar pago', dialog).click();
  await dialog.getByRole('status').filter({ hasText: 'Pago actualizado' }).waitFor();
  await close();
  assert.equal(await period.innerText(), 'Diciembre de 2026');
  assert.deepEqual(await activity(), [0, 0]);
  assert.equal(await marked.count(), 0);
  await arrow.click();
  assert.deepEqual(await activity(), [0, 2237654]);
  assert.equal(await marked.count(), 0);
  await cloud.click();
  await button('Dejar de seguir', dialog).click();
  await button('Confirmar baja del seguimiento', dialog).click();
  await button('Volver a seguir', dialog).waitFor();
  await close();
  const stopped = main.locator('.finance-debits .finance-disclosure');
  if (!(await stopped.evaluate((e) => e.open))) await stopped.locator('summary').press('Enter');
  await settle(stopped);
  assert.match(await stopped.innerText(), /Nube personal/);
  await checkScope('Empresa');
  assert.deepEqual(await amount(), [5000025]);
  await summary.click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => matchMedia('(prefers-reduced-motion:reduce)').matches);
  await recovery.locator('table').waitFor();
  await summary.click();
  await recovery.locator('table').waitFor({ state: 'hidden' });
  assert.equal(await recovery.evaluate((el) => el.open), false);
  assert.doesNotMatch(await recovery.ariaSnapshot(), /table/);
  await changes();
  await arrow.click();
  await button('Mes siguiente').click();
  assert.deepEqual(await changes(), []);
  assert.deepEqual(await activity(), [0, 5000025]);

  // Dos extremos de presentación, sin escribirlos en SQLite.
  const fixture = await read();
  fixture.incomes = [];
  fixture.expenses = [];
  await page.route('**/__weekora/finance', (route) => route.fulfill({ json: fixture }));
  await page.reload();
  await nav('Finanzas');
  await track.waitFor({ state: 'attached' });
  assert.equal(await fraction(), 0);
  assert.deepEqual(await amount(), [0]);
  assert.equal(await recovery.count(), 0);
  assert.match(await main.locator('.finance-primary p').innerText(), /no hay adelantos/);
  fixture.expenses = [
    { ...snapshot.expenses[0], amountCents: 12345678901234, paidOn: today, recoveredCents: 0 },
  ];
  await page.reload();
  await nav('Finanzas');
  await track.waitFor({ state: 'attached' });
  for (const [width, height] of [
    [1360, 768],
    [900, 650],
    [430, 680],
    [360, 700],
  ]) {
    await page.setViewportSize({ width, height });
    assert.deepEqual(await amount(), [12345678901234]);
    assert.ok(
      await main.evaluate(
        (root) =>
          root.scrollWidth <= root.clientWidth + 1 &&
          [...root.querySelectorAll('.finance-value > span:last-child, .finance-money')].every((el) => {
            const text = document.createRange();
            text.selectNodeContents(el);
            // The sign, space and formatted amount can be separate text nodes on the same line.
            const lines = new Set([...text.getClientRects()].map((rect) => Math.round(rect.top)));
            return lines.size === 1 && el.scrollWidth <= el.clientWidth + 1;
          })
      )
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    'OK · Finanzas, períodos, importes, desgloses, recuperación, pérdida de respuesta y reintento, cobros, débitos y movimiento reducido.'
  );
} finally {
  await browser.close();
}
