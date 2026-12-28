"""Ejecutar únicamente sobre Pulso Pruebas. Perfil, SQLite y WebView2 temporales."""
from datetime import date, timedelta
import json
import os
from pathlib import Path
import sys
import tempfile

import verificar_bienvenida_windows as demo
from verificar_bienvenida_windows import click, expect, invoke, opened, sync_playwright


def offline(p):
    p.context.set_offline(True)
    assert not p.evaluate("navigator.onLine")
    assert invoke(p, "profile_assistance") == {"assistant": False, "agents": False}
    assert not invoke(p, "pulso_api", action="integrationSummary", args={})["signedIn"]


def search(p, term):
    p.keyboard.press("Control+k")
    field = p.get_by_role("combobox", name="Buscar en Pulso")
    field.fill(term)
    rows = p.locator(".palette-item")
    expect(rows).to_have_count(1)
    field.press("Enter")


def capture(p, kind):
    p.keyboard.press("Control+k")
    for name in ["Anotar rápido", kind]:
        p.get_by_role("tab", name=name, exact=True).click()
    return p.locator(".palette-capture")


def save(form):
    click(form, "Guardar")
    expect(form).not_to_be_visible()


def evidence(p, name):
    if folder := os.environ.get("PROFILE_SCREENSHOTS"):
        p.mouse.move(2, 2)
        p.wait_for_timeout(280)
        p.screenshot(path=str(Path(folder) / ("local-" + name + ".png")))


def run(engine, path):
    today = date.today()
    with opened(engine, path) as p:
        offline(p)
        click(p, "Continuar")
        click(p, "Continuar")
        p.get_by_role("switch", name="Finanzas", exact=True).click()
        click(p, "Continuar")
        click(p, "Ir a Inicio")
        expect(p.locator(".ph-local")).to_be_visible()
        expect(p.locator(".pa-agent")).to_have_count(0)
        first = capture(p, "Nota")
        first.locator("textarea").fill("Descartar")
        click(first, "Cancelar")
        assert not json.loads(invoke(p, "load_workspace", today=today.isoformat()))["checklists"]
        p.locator(".ph-capture input").fill("Comprar cajas grandes")
        click(p, "Guardar tarea")
        expect(p.locator(".ph-undated")).to_contain_text("1 tarea sin fecha")
        click(p.locator(".ph-local"), "Nota")
        note = p.locator(".capture-fields textarea")
        note.fill("Medidas del ascensor para la mudanza")
        note.press("Enter")
        p.keyboard.insert_text("Ancho 1,10 m")
        evidence(p, "nota")
        note.press("Control+Enter")
        expect(note).not_to_be_visible()
        p.locator(".ph-undated").click()
        p.get_by_role("dialog").get_by_text("Comprar cajas grandes").click()
        task = p.get_by_label("Texto de la tarea", exact=True)
        expect(task).to_be_focused()
        task.fill("Comprar cajas reforzadas")
        click(p.locator(".floating-nav-pill"), "Inicio")
        form = capture(p, "Aviso")
        form.get_by_placeholder("Ej: Pagar hosting o enviar presupuesto").fill("Turno veterinaria Luna")
        form.get_by_placeholder("Detalle", exact=True).fill("Libreta sanitaria")
        form.locator('input[type="date"]').first.fill((today + timedelta(days=48)).isoformat())
        save(form)
        search(p, "libreta sanitaria")
        p.locator("#reminder-title").fill("Turno veterinaria actualizado")
        click(p.get_by_role("dialog"), "Guardar cambios")
        expect(p.locator("#reminder-title")).not_to_be_visible()
        for kind, concept, amount in [
            ("Gasto", "Flete de mudanza", "18500,75"),
            ("Ingreso", "Honorarios de mudanza", "30000,20"),
        ]:
            form = capture(p, kind)
            form.locator('input[type="text"]').first.fill(concept)
            form.locator('[inputmode="decimal"]').fill(amount)
            form.locator('input[type="date"]').fill((today - timedelta(days=36)).isoformat())
            save(form)
        evidence(p, "inicio")
        click(p.locator(".floating-nav-pill"), "Buscar o anotar")
        p.get_by_role("combobox", name="Buscar en Pulso").fill("mudanza")
        expect(p.locator(".palette-item")).to_have_count(3)
        evidence(p, "busqueda")
        p.keyboard.press("Escape")
        search(p, "flete")
        dialog = p.get_by_role("dialog", name="Editar gasto")
        field = dialog.get_by_label("Importe (ARS)", exact=True)
        field.fill("18400,35")
        evidence(p, "gasto")
        click(dialog, "Guardar cambios")
        expect(dialog).not_to_be_visible()
        search(p, "ascensor")
        text = p.get_by_label("Texto del párrafo", exact=True)
        expect(text).to_be_focused()
        assert "Ancho 1,10 m" in text.input_value()
        text.fill("Medidas del ascensor corregidas")
        text.blur()
        expect(p.locator(".floating-profile-button")).to_be_visible()
        # The helper quits directly through IPC, bypassing the tray's normal flush.
        demo.wait_for(lambda: "Medidas del ascensor corregidas" in demo.tasks(p),
                      "La última edición no se guardó en SQLite.")
        print("Captura, búsqueda, edición y operaciones fuera del mes", flush=True)

    for index in range(2):
        with opened(engine, path, False) as p:
            offline(p)
            ws = json.loads(invoke(p, "load_workspace", today=today.isoformat()))
            assert len(ws["checklists"]) == 1
            blocks = ws["checklists"][0]["loose"]
            assert [(b["kind"], b["text"]) for b in blocks] == [
                ("task", "Comprar cajas reforzadas"), ("paragraph", "Medidas del ascensor corregidas")
            ]
            assert [r["title"] for r in ws["reminders"]] == ["Turno veterinaria actualizado"]
            data = invoke(p, "get_finance", today=today.isoformat())
            assert [r["amountCents"] for r in data["expenses"]] == [1840035]
            assert [r["amountCents"] for r in data["incomes"]] == [3000020]
            assert data["expenses"][0]["spaceId"] == data["incomes"][0]["spaceId"] == "personal"
            search(p, "veterinaria")
            expect(p.locator("#reminder-title")).to_have_value("Turno veterinaria actualizado")
            p.keyboard.press("Escape")
            search(p, "ascensor" if index else "cajas")
            expect(p.locator(".wk-block textarea:focus")).to_have_count(1)
    print("OK · Dos reaperturas de SQLite sin sesión ni asistente, importes exactos y sin duplicados.")


if __name__ == "__main__":
    demo.executable = Path(sys.argv[1]).resolve(strict=True)
    if demo.executable.name != "pulso-pruebas.exe":
        raise SystemExit("Se requiere la compilación aislada de Pulso Pruebas.")
    os.environ["PULSO_DEMO_NEW_PROFILE"] = "1"
    # Block external HTTP(S) for this test process; keep the local automation channel.
    for variable in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        os.environ[variable] = "http://127.0.0.1:1"
    os.environ["NO_PROXY"] = "localhost,127.0.0.1"
    with sync_playwright() as engine:
        path = Path(tempfile.mkdtemp(prefix="pulso-local-"))
        print(f"Perfil temporal {path}", flush=True)
        run(engine, path)
