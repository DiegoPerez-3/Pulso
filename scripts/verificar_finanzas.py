"""Recorrido de la segunda entrega con datos ficticios, en localhost o en la app Windows."""

import argparse
import calendar
from datetime import date, timedelta
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import tempfile

from verificar_escritorio import ROOT, check_docker_off, expect, launch, sync_playwright


MESES = ("", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
         "agosto", "septiembre", "octubre", "noviembre", "diciembre")
COSTO_DOMINIO = 1_234_567  # Centavos ARS. Los centavos permiten detectar redondeos accidentales.
DEBITO_PERSONAL = 987_654


def nav(page, nombre):
    button = page.get_by_role("navigation", name="Navegación principal").get_by_role("button", name=nombre, exact=True)
    button.click()
    expect(button).to_have_attribute("aria-current", "page")


def mes(page, fecha):
    label = f"{MESES[fecha.month].capitalize()} de {fecha.year}"
    trigger = page.get_by_role("combobox", name="Mes de consulta")
    if trigger.inner_text().lower().strip() != label.lower():
        trigger.click()
        option = page.get_by_role("option", name=re.compile(f"^{label}$", re.I))
        if option.count():
            option.click()
        else:
            # Un mes sin movimientos todavía se puede consultar con las flechas.
            page.keyboard.press("Escape")
            actual = trigger.inner_text().strip().lower().split(" de ")
            pasos = (fecha.year - int(actual[1])) * 12 + fecha.month - MESES.index(actual[0])
            button = page.get_by_role("group", name="Período de consulta").get_by_role(
                "button", name="Mes siguiente" if pasos > 0 else "Mes anterior")
            for _ in range(abs(pasos)):
                button.click()
    expect(trigger).to_contain_text(re.compile(label, re.I))


def sumar_meses(fecha, meses):
    anio, indice_mes = divmod(fecha.year * 12 + fecha.month - 1 + meses, 12)
    ultimo_dia = calendar.monthrange(anio, indice_mes + 1)[1]
    return date(anio, indice_mes + 1, min(ultimo_dia, fecha.day))


def centavos(locator):
    item = locator.locator("[data-cents]") if locator.get_attribute("data-cents") is None else locator
    return int(item.get_attribute("data-cents"))


def monto_etiquetado(region, etiqueta):
    definition = region.locator("dt").filter(has_text=re.compile(f"^{re.escape(etiqueta)}$", re.I))
    return centavos(definition.locator("xpath=following-sibling::dd[1]"))


def abrir_espacio(page, nombre, fecha):
    nav(page, "Finanzas")
    selector = page.get_by_role("combobox", name="Espacio financiero", exact=True)
    if selector.inner_text().strip() != nombre:
        selector.click()
        page.get_by_role("option", name=nombre, exact=True).click()
    expect(selector).to_have_text(nombre)
    mes(page, fecha)


def empresa(page, fecha):
    abrir_espacio(page, "Empresa", fecha)
    actividad = page.get_by_role("region", name="Actividad del mes", exact=True)
    reparto = page.locator(".finance-share")
    return {
        "saldo": centavos(page.get_by_role("region", name="Saldo por recuperar", exact=True).locator(".finance-amount")),
        "ingresos": monto_etiquetado(actividad, "Ingresos"),
        "gastos": monto_etiquetado(actividad, "Gastos"),
        # El resumen omite la sección hasta que hay ganancia para repartir.
        "primero": monto_etiquetado(reparto, "Participante A") if reparto.count() else 0,
        "segundo": monto_etiquetado(reparto, "Participante B") if reparto.count() else 0,
    }


def personal(page, fecha):
    abrir_espacio(page, "Personal", fecha)
    return monto_etiquetado(page.get_by_role("region", name="Actividad del mes", exact=True), "Gastos")


def delta(despues, antes, campo):
    return despues[campo] - antes[campo]


def comparar_cobro(antes, despues, abril_antes, abril_despues):
    assert antes["saldo"] == 6_000 and despues["saldo"] == 0, (antes, despues)
    assert delta(despues, antes, "ingresos") == 10_000, (antes, despues)
    assert delta(despues, antes, "primero") == 2_000, (antes, despues)
    assert delta(despues, antes, "segundo") == 2_000, (antes, despues)
    assert abril_despues["ingresos"] == abril_antes["ingresos"]
    assert antes["gastos"] == despues["gastos"]


def registro(page, seccion, nombre):
    nav(page, "Agenda")
    page.get_by_role("group", name="Secciones de vencimientos").get_by_role("button", name=seccion, exact=True).click()
    page.get_by_role("button", name=re.compile(re.escape(nombre), re.I)).filter(visible=True).last.click()
    dialog = page.get_by_role("dialog").last
    expect(dialog).to_be_visible()
    if seccion == "Clientes":
        dialog.get_by_role("button", name=re.compile(r"^Ver servicio de .* · Mensual$")).click()
    return dialog


def cerrar(dialog, page):
    if dialog.count() and dialog.is_visible():
        page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)


def abrir_pendientes(page):
    page.get_by_role("button", name="Ver todos los pendientes", exact=True).click()
    return page.get_by_role("dialog", name="Requiere atención", exact=True)


def aviso_de_cuota(region, periodo):
    grupo = region.locator("details.ph-customer:not([open]) > summary").filter(has_text="Meridiano")
    if grupo.count():
        grupo.first.click()
    return region.get_by_role("button", name=re.compile(
        f"Ver detalle de Meridiano(?: · [^,]+)?, Cuota de {MESES[periodo.month]} de {periodo.year}", re.I))


def pago_de_cuota(page, periodo, pago):
    nav(page, "Inicio")
    pendientes = abrir_pendientes(page)
    # Pausar el servicio frena cuotas futuras. La deuda vencida sigue visible.
    expect(aviso_de_cuota(pendientes, periodo)).to_be_visible()
    cerrar(pendientes, page)
    dialog = registro(page, "Clientes", "Meridiano")
    row = dialog.get_by_role("button", name=re.compile(f"Cobrar .*{MESES[periodo.month]}.*{periodo.year}", re.I))
    row.click()
    dialog.get_by_label("Fecha de cobro", exact=True).fill(pago.isoformat())
    dialog.get_by_role("button", name="Marcar como cobrada", exact=True).click()
    expect(dialog.get_by_role("status")).to_contain_text("Cobro registrado")
    expect(row).to_have_count(0)
    recibida = dialog.locator('li').filter(has=page.locator("strong", has_text=re.compile(
        f"^{MESES[periodo.month]} de {periodo.year}$", re.I)))
    expect(recibida).to_contain_text(f"Cobro del {pago.day} de {MESES[pago.month]} de {pago.year}")
    cerrar(dialog, page)
    nav(page, "Inicio")
    pendientes = abrir_pendientes(page)
    expect(aviso_de_cuota(pendientes, periodo)).to_have_count(0)
    cerrar(pendientes, page)


def importe(field, value):
    texto = f"{value // 100}.{value % 100:02}"
    field.fill(texto if field.get_attribute("type") == "number" else texto.replace(".", ","))


def renovar(page, hoy):
    domain = "casanorte.com.ar"
    dialog = registro(page, "Dominios", domain)
    dialog.get_by_role("button", name="Marcar como renovado", exact=True).click()
    dialog.get_by_role("checkbox", name="Registrar adelanto en Empresa").check()
    amount = dialog.get_by_label("Importe pagado (ARS)", exact=True)
    importe(amount, COSTO_DOMINIO)
    dialog.get_by_label("Fecha de pago", exact=True).fill(hoy.isoformat())
    anterior = hoy + timedelta(days=1)
    plazo = dialog.get_by_label("Período renovado (meses)", exact=True)
    siguiente = dialog.get_by_label("Próximo vencimiento", exact=True)
    expect(siguiente).to_have_value(sumar_meses(anterior, int(plazo.input_value())).isoformat())
    plazo.fill("24")
    sugerida = sumar_meses(anterior, 24)
    expect(siguiente).to_have_value(sugerida.isoformat())
    corregida = sugerida + timedelta(days=3)
    siguiente.fill(corregida.isoformat())
    confirmar = dialog.get_by_role("button", name="Confirmar renovación", exact=True)
    confirmar.click()
    expect(dialog.get_by_role("status")).to_contain_text("Renovación registrada")
    expect(confirmar).to_have_count(0)
    cerrar(dialog, page)
    return corregida


def pagar_suscripcion(page, hoy):
    baseline = personal(page, hoy)
    proximas = page.get_by_role("region", name="Suscripciones", exact=True)
    desplegable = proximas.locator("details.finance-disclosure")
    if desplegable.get_attribute("open") is None:
        desplegable.locator("summary").click()
    lectura = proximas.get_by_role("button", name=re.compile("Lectura digital"))
    expect(lectura.locator("strong")).to_contain_text(re.compile(r"12[.\s]?500"))
    nube = proximas.get_by_role("button", name=re.compile("Nube personal"))
    expect(nube).not_to_contain_text("Último débito")
    cotizacion = nube.locator("strong").inner_text()
    assert re.search(r"US\$|USD|U\$S", cotizacion, re.I), cotizacion
    nube.click()
    dialog = page.get_by_role("dialog").last
    dialog.get_by_role("button", name="Confirmar débito", exact=True).click()
    importe(dialog.get_by_label("Importe final en pesos (ARS)", exact=True), DEBITO_PERSONAL)
    dialog.get_by_label("Fecha del débito", exact=True).fill(hoy.isoformat())
    registrar = dialog.get_by_role("button", name="Registrar pago", exact=True)
    registrar.click()
    expect(dialog.get_by_role("status")).to_contain_text(re.compile("registr|confirm", re.I))
    expect(registrar).to_have_count(0)
    cerrar(dialog, page)
    total = personal(page, hoy)
    assert total - baseline == DEBITO_PERSONAL
    expect(nube).to_contain_text(cotizacion)
    expect(nube).to_contain_text(re.compile(r"Último débito.*9[.\s]?876,54"))
    siguiente = sumar_meses(hoy, 1)
    expect(nube.locator(":scope > small")).to_contain_text(re.compile(
        rf"\b{siguiente.day}\b.*{MESES[siguiente.month][:3]}.*{siguiente.year}", re.I))
    pagos = page.locator(".finance-movements .finance-entry").filter(has_text="Nube personal")
    expect(pagos).to_have_count(1)
    expect(pagos).to_contain_text(re.compile(r"9[.\s]?876,54"))
    return total


def entradas_pendientes(dialog):
    return dialog.get_by_role("button", name=re.compile("^Cobrar ", re.I)).all_text_contents()


def prueba_pausa(page, hoy, vencida):
    nav(page, "Inicio")
    aviso_de_cuota(abrir_pendientes(page), vencida).click()
    detalle = page.get_by_role("dialog").last
    expect(detalle.get_by_label("Fecha de cobro", exact=True)).to_be_visible()
    cerrar(detalle, page)
    dialog = registro(page, "Clientes", "Meridiano")
    cuotas = entradas_pendientes(dialog)
    row = dialog.get_by_role("button", name=re.compile(f"Cobrar .*{MESES[vencida.month]}.*{vencida.year}", re.I))
    atraso = f"{(hoy - vencida).days} días de atraso"
    expect(row.locator("xpath=ancestor::li[1]")).to_contain_text(atraso)
    pausar = dialog.get_by_role("button", name="Pausar cobros", exact=True)
    pausar.click()
    dialog.get_by_role("button", name="Confirmar pausa").click()
    expect(dialog.get_by_role("button", name="Retomar cobros", exact=True)).to_be_visible()
    expect(row.locator("xpath=ancestor::li[1]")).to_contain_text(atraso)
    assert len(entradas_pendientes(dialog)) < len(cuotas), "Se siguen ofreciendo cuotas futuras al pausar"
    cerrar(dialog, page)


def empresa_con_reintegro(page, fecha, costo):
    estado = empresa(page, fecha)
    details = page.locator(".finance-primary details.finance-disclosure")
    if details.get_attribute("open") is None:
        details.locator("summary").click()
    table = page.get_by_role("table", name="Reintegros por gasto")
    rows = table.locator("tbody tr")
    valores = rows.evaluate_all("rows => rows.map(r => [...r.querySelectorAll('[data-cents]')].map(el => +el.dataset.cents))")
    assert sum(pendiente for _, _, pendiente in valores) == estado["saldo"], valores
    assert [costo, 0, costo] in valores, valores
    expect(table.locator(f'[data-cents="{costo}"]').first).to_contain_text(re.compile(r"12[.\s]?345,67"))
    return estado


def datos_finales(page, recibo):
    hoy = date.fromisoformat(recibo["hoy"])
    assert empresa(page, hoy) == recibo["empresa_final"]
    assert personal(page, hoy) == recibo["personal_final"]
    dialog = registro(page, "Clientes", "Meridiano")
    expect(dialog.get_by_role("button", name="Retomar cobros", exact=True)).to_be_visible()
    cerrar(dialog, page)
    nav(page, "Proyectos")
    meridiano = page.locator(".project-line").filter(has_text="Meridiano")
    expect(meridiano).to_contain_text("En desarrollo")
    meridiano.click()
    page.get_by_role("region", name="Checklists", exact=True).locator(".overview-row").first.click()
    assert page.locator(".wk-editor textarea").evaluate_all("(rows) => rows.map(el => el.value)") == recibo["checklist"]


def avisos_y_checklist(page):
    nav(page, "Inicio")
    region = abrir_pendientes(page)
    region.get_by_text("Cargando vencimientos…").wait_for(state="hidden", timeout=90000)
    expect(region.get_by_role("button", name=re.compile("Ver detalle de casanorte.com.ar"))).to_be_visible()
    expect(region.get_by_role("button", name=re.compile("Ver detalle de meridiano.studio"))).to_have_count(0)
    atraso = re.compile(r"(\d+) d[ií]as? de atraso")
    valores = []
    for fila in region.locator(".ph-priorities > li").all():
        grupo = fila.locator("details.ph-customer > summary")
        if grupo.count():
            grupo.click()
        cuotas = fila.get_by_role("button", name=atraso).all()
        dias = [int(atraso.search(cuota.get_attribute("aria-label"))[1]) for cuota in cuotas]
        if dias:
            assert dias == sorted(dias, reverse=True), dias
            valores.append(dias[0])
    cerrar(region, page)
    assert valores and valores == sorted(valores, reverse=True), valores
    nav(page, "Agenda")
    avisos = page.get_by_role("complementary", name="Avisos de hoy y mañana")
    expect(avisos.get_by_role("button", name=re.compile("Vence hoy.*Nube personal"))).to_be_visible()
    expect(avisos.get_by_role("button", name=re.compile("Vence mañana.*casanorte.com.ar"))).to_be_visible()
    nav(page, "Proyectos")
    page.locator(".project-line").filter(has_text="Meridiano").click()
    page.get_by_role("region", name="Checklists", exact=True).locator(".overview-row").first.click()
    campos = page.locator(".wk-editor textarea")
    campos.first.fill("Nota de la checklist ficticia antes de operar las cuentas.")
    return campos.evaluate_all("(rows) => rows.map(el => el.value)")


def calendario(page, fecha, tipo):
    nav(page, "Agenda")
    page.get_by_role("group", name="Secciones de vencimientos").get_by_role("button", name="Calendario", exact=True).click()
    page.get_by_role("group", name="Vista del calendario").get_by_role("button", name="Mes", exact=True).click()
    filtros = page.get_by_role("group", name="Filtrar por tipo de vencimiento")
    filtros.get_by_role("button", name=tipo, exact=True).click()
    cabecera = page.locator(".due-pagination h2")
    anio_mes = cabecera.inner_text().strip().lower().split(" de ")
    pasos = (fecha.year - int(anio_mes[1])) * 12 + fecha.month - MESES.index(anio_mes[0])
    direction = "Mes siguiente" if pasos > 0 else "Mes anterior"
    for _ in range(abs(pasos)):
        page.get_by_role("button", name=direction, exact=True).click()
    expect(cabecera).to_have_text(re.compile(f"{MESES[fecha.month]} de {fecha.year}", re.I))


def agenda_confirmada(page, fecha):
    calendario(page, fecha, "Dominios")
    chip = page.get_by_role("button", name="Dominio: casanorte.com.ar", exact=True)
    expect(chip).to_be_visible()
    expect(chip.locator("xpath=ancestor::td[1]").locator(".due-day").first).to_have_text(str(fecha.day))
    page.get_by_role("group", name="Vista del calendario").get_by_role("button", name="Lista").click()
    filtros = page.get_by_role("group", name="Filtrar por tipo de vencimiento")
    expect(filtros.get_by_role("button", name="Dominios", exact=True)).to_have_attribute("aria-pressed", "true")
    expect(page.locator(".due-event-row").filter(has_text="casanorte.com.ar")).to_be_visible()


def calendario_cliente(page):
    dialog = registro(page, "Clientes", "Casa Norte")
    total = dialog.locator("dt").filter(has_text="Total cobrado").locator("xpath=following-sibling::dd[1]").inner_text()
    assert re.search(r"50[.\s]?000", total), total
    pagadas = dialog.get_by_role("heading", name="Cuotas cobradas").locator("xpath=ancestor::section[1]").locator("li")
    assert pagadas.count() == 2
    feb_mar = pagadas.all_text_contents()
    assert any("febrero" in row.lower() for row in feb_mar) and any("marzo" in row.lower() for row in feb_mar)
    assert all(re.search(r"25[.\s]?000", row) for row in feb_mar), feb_mar
    pendientes = dialog.locator("li").filter(has=page.get_by_role("button", name=re.compile("^Cobrar "))).all_text_contents()
    cerrar(dialog, page)
    return pendientes


def adelanto(page, hoy):
    primero = hoy.replace(day=10)
    if primero <= hoy:
        primero = sumar_meses(primero, 1)
    segundo = sumar_meses(primero, 1)
    dialog = registro(page, "Clientes", "Casa Norte")
    dialog.get_by_role("button", name=re.compile(f"Cobrar {MESES[primero.month]} de {primero.year}", re.I)).click()
    dialog.get_by_role("checkbox", name=re.compile(f"Incluir también {MESES[segundo.month]} de {segundo.year}", re.I)).check()
    total = dialog.locator("dt").filter(has_text="Total a cobrar").locator("xpath=following-sibling::dd[1]")
    expect(total).to_contain_text(re.compile(r"50[.\s]?000"))
    dialog.get_by_role("button", name="Marcar como cobrada").click()
    expect(dialog.get_by_role("status")).to_contain_text("Cobro registrado")
    total = dialog.locator("dt").filter(has_text="Total cobrado").locator("xpath=following-sibling::dd[1]")
    expect(total).to_contain_text(re.compile(r"100[.\s]?000"))
    cerrar(dialog, page)
    return [primero.strftime("%Y-%m"), segundo.strftime("%Y-%m")]


def recorrido(page, folder):
    hoy = date.fromisoformat(page.evaluate("""() => {
      const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    }"""))
    abril = date(hoy.year if hoy >= date(hoy.year, 5, 3) else hoy.year - 1, 4, 10)
    mayo = date(abril.year, 5, 3)
    assert hoy >= mayo, "Este caso requiere un perfil de demostración con un 3 de mayo ya transcurrido."
    checklist = avisos_y_checklist(page)
    calendario_original = calendario_cliente(page)
    inicial_abril = empresa(page, abril)
    inicial_mayo = empresa(page, mayo)
    prueba_pausa(page, hoy, abril)
    assert empresa(page, mayo) == inicial_mayo, "La pausa alteró las cuentas de la empresa"
    pago_de_cuota(page, abril, mayo)
    cobrado_abril = empresa(page, abril)
    cobrado_mayo = empresa(page, mayo)
    comparar_cobro(inicial_mayo, cobrado_mayo, inicial_abril, cobrado_abril)
    page.screenshot(path=folder / "reparto.png")
    antes_dominio = empresa(page, hoy)
    nueva_fecha = renovar(page, hoy)
    assert calendario_cliente(page) == calendario_original
    agenda_confirmada(page, nueva_fecha)
    renovado = empresa_con_reintegro(page, hoy, COSTO_DOMINIO)
    assert delta(renovado, antes_dominio, "saldo") == COSTO_DOMINIO
    assert delta(renovado, antes_dominio, "gastos") == COSTO_DOMINIO
    assert renovado["ingresos"] == antes_dominio["ingresos"]
    assert (renovado["primero"], renovado["segundo"]) == (antes_dominio["primero"], antes_dominio["segundo"])
    total_personal = pagar_suscripcion(page, hoy)
    page.screenshot(path=folder / "debito-personal.png")
    assert empresa(page, hoy) == renovado, "Un débito personal modificó la cuenta de la empresa"
    anticipos = adelanto(page, hoy)
    final = empresa(page, hoy)
    assert final["saldo"] == 0 and delta(final, renovado, "ingresos") == 5_000_000
    ganancias = [delta(final, renovado, col) for col in ("primero", "segundo")]
    assert sum(ganancias) == 5_000_000 - COSTO_DOMINIO and abs(ganancias[0] - ganancias[1]) <= 1
    return {"hoy": hoy.isoformat(), "periodo_cubierto": abril.strftime("%Y-%m"), "fecha_cobro": mayo.isoformat(),
            "mayo_antes": inicial_mayo, "mayo_despues": cobrado_mayo, "renovacion_confirmada": nueva_fecha.isoformat(),
            "periodos_del_adelanto": anticipos, "empresa_final": final, "personal_final": total_personal,
            "checklist": checklist}


def auditoria_sqlite(folder, recibo):
    with sqlite3.connect((folder / "datos" / "workspace.sqlite3").as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("pragma integrity_check").fetchone() == ("ok",)
        assert db.execute("pragma foreign_key_check").fetchall() == []
        pagadas = db.execute("""select i.period, i.due_date, r.paid_on, r.amount_cents
            from finance_installments i join finance_incomes r on r.id=i.income_id
            where i.customer_id='meridiano' order by i.period""").fetchall()
        assert pagadas == [(recibo["periodo_cubierto"], recibo["periodo_cubierto"] + "-10",
                            recibo["fecha_cobro"], 10_000)], pagadas
        assert db.execute("select count(*) from finance_incomes where customer_id='meridiano'").fetchone() == (1,)
        assert db.execute("select paused from finance_customers where id='meridiano'").fetchone() == (1,)
        assert db.execute("""select count(*) from finance_installments where customer_id='meridiano'
            and due_date > ? and income_id is null""", (recibo["hoy"],)).fetchone() == (0,)
        assert db.execute("""select count(*),count(distinct income_id),sum(amount_cents)
            from finance_installments where customer_id='norte' and income_id is not null""").fetchone() == (4, 2, 10_000_000)
        anticipo = db.execute("""select i.period, i.income_id, r.amount_cents from finance_installments i
            join finance_incomes r on r.id=i.income_id where i.customer_id='norte' and i.period in (?,?) order by i.period""",
            recibo["periodos_del_adelanto"]).fetchall()
        assert len(anticipo) == 2 and anticipo[0][1] == anticipo[1][1] and anticipo[0][2] == 5_000_000
        renovaciones = db.execute("""select d.due_date, r.period_months, e.paid_on, e.amount_cents
            from finance_renewals r join finance_domains d on r.domain_id=d.id
            join finance_expenses e on r.expense_id=e.id where d.id='domain-norte'""").fetchall()
        assert renovaciones == [(recibo["renovacion_confirmada"], 24, recibo["hoy"], COSTO_DOMINIO)], renovaciones
        assert db.execute("select count(*) from finance_expenses where amount_cents=?", (COSTO_DOMINIO,)).fetchone() == (1,)
        debitos = db.execute("""select due_date,paid_on,amount_cents from finance_personal_payments
            where subscription_id='sub-nube'""").fetchall()
        assert debitos == [(recibo["hoy"], recibo["hoy"], DEBITO_PERSONAL)], debitos
        assert db.execute("select count(*) from finance_expenses where amount_cents=?", (DEBITO_PERSONAL,)).fetchone() == (0,)
        return {"cuotas_cobradas": pagadas, "renovaciones": renovaciones, "debitos_personales": debitos}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web", help="Pasar una URL de localhost para probar la demo en Edge.")
    parser.add_argument("--exe", type=Path, default=ROOT / "src-tauri/target/release/pulso.exe")
    parser.add_argument("--permitir-docker-activo", action="store_true")
    args = parser.parse_args()
    folder = Path(tempfile.mkdtemp(prefix="weekora-cuentas-"))
    print(f"Evidencia en {folder}", flush=True)
    with sync_playwright() as playwright:
        if args.web:
            with playwright.chromium.launch(channel="msedge") as browser:
                ctx = browser.new_context(viewport={"width": 1360, "height": 880}, reduced_motion="reduce")
                page = ctx.new_page()
                page.set_default_timeout(8000)
                page.goto(args.web, wait_until="domcontentloaded")
                try:
                    recibo = recorrido(page, folder)
                    page.reload(wait_until="domcontentloaded")
                    datos_finales(page, recibo)
                    agenda_confirmada(page, date.fromisoformat(recibo["renovacion_confirmada"]))
                except BaseException:
                    page.screenshot(path=folder / "error.png")
                    raise
                recibo["entorno"] = "Edge en localhost"
        else:
            motor = check_docker_off(not args.permitir_docker_activo)
            print(motor, flush=True)
            exe = args.exe.resolve(strict=True)
            with launch(playwright, exe, folder, "reduce", run=1) as page:
                recibo = recorrido(page, folder)
            auditoria = auditoria_sqlite(folder, recibo)
            with launch(playwright, exe, folder, "reduce", run=2) as page:
                datos_finales(page, recibo)
                agenda_confirmada(page, date.fromisoformat(recibo["renovacion_confirmada"]))
            assert auditoria_sqlite(folder, recibo) == auditoria
            with exe.open("rb") as binary:
                recibo["sha256"] = hashlib.file_digest(binary, "sha256").hexdigest()
            recibo.update(entorno="Tauri WebView2 con red externa y Vite bloqueados", sqlite=auditoria,
                          docker_inicio=motor, docker_fin=check_docker_off(not args.permitir_docker_activo))
    (folder / "resultado.json").write_text(json.dumps(recibo, ensure_ascii=False, indent=2), encoding="utf8")
    print(json.dumps(recibo, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
