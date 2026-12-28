"""Teclado y escalado por proceso. Solo Pulso Pruebas con perfil local descartable."""
import os
from pathlib import Path
import sys
import tempfile

import verificar_bienvenida_windows as demo
from verificar_bienvenida_windows import click, expect, invoke, opened, sync_playwright


def visible_focus(p):
    assert p.evaluate("""() => {
        const el = document.activeElement;
        const r = el.getBoundingClientRect();
        return el !== document.body && r.width && r.height &&
          el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }"""), "El control enfocado está oculto"


def verify(engine, folder, scale):
    with opened(engine, folder, scale=scale) as p:
        p.context.set_offline(True)
        p.emulate_media(reduced_motion="reduce" if scale in (1, 2) else "no-preference")
        assert not p.evaluate("navigator.onLine")
        assert abs(p.evaluate("devicePixelRatio") - scale) < 0.02
        size = p.evaluate("() => [innerWidth, innerHeight]")
        click(p, "Continuar")
        click(p, "Continuar")
        finance = p.get_by_role("switch", name="Finanzas", exact=True)
        finance.press("Space")
        expect(finance).to_be_checked()
        if scale == 2:
            p.get_by_role("switch", name="Asistente Pulso", exact=True).press("Space")
        click(p, "Continuar")
        first = p.get_by_label("Primera tarea")
        first.fill("Revisar el informe")
        first.press("Enter")
        expect(p.locator("#pulse-home-title")).to_be_focused()
        nav = p.locator(".floating-nav-pill")
        glyphs = nav.locator('svg.nav-glyph[aria-hidden="true"]')
        expect(glyphs).to_have_count(5)
        assert glyphs.evaluate_all("""icons => icons.every(icon => {
            const {width, height} = icon.getBoundingClientRect();
            return Math.abs(width - 20) < .1 && Math.abs(height - 20) < .1;
        })""")
        nav.get_by_role("button", name="Agenda").press("Enter")
        last = p.locator("button.due-day").last
        last.press("ArrowRight")
        current = p.locator('button.due-day[tabindex="0"]')
        expect(current).to_be_focused()
        assert current.get_attribute("data-date").endswith("-01")
        visible_focus(p)
        current.press("Enter")
        dialog = p.get_by_role("dialog")
        expect(dialog).to_be_visible()
        p.keyboard.press("Escape")
        expect(current).to_be_focused()
        nav.get_by_role("button", name="Finanzas").press("Enter")
        p.get_by_role("button", name="Registrar", exact=True).press("Enter")
        amount = dialog.get_by_role("textbox", name="Importe")
        dialog.get_by_role("textbox", name="Descripción").fill("Prueba de corrección")
        amount.fill("0")
        dialog.get_by_role("button", name="Registrar gasto", exact=True).press("Enter")
        expect(amount).to_be_focused()
        visible_focus(p)
        assert dialog.get_by_role("alert").evaluate("""el => {
            const r = el.getBoundingClientRect();
            const form = el.closest('form');
            return r.bottom <= form.querySelector('footer').getBoundingClientRect().top &&
              r.top >= el.closest('dialog').querySelector('.dialog-header').getBoundingClientRect().bottom;
        }"""), "El mensaje de validación quedó oculto"
        p.keyboard.press("Control+a")
        p.keyboard.type("123,45")
        expect(amount).to_have_value("123,45")
        expect(amount).to_be_focused()
        p.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()
        assert p.evaluate("document.body.scrollWidth <= innerWidth")
        print(f"OK · WebView2 {scale:.0%}, {size}. Bienvenida, calendario y corrección de importe.")
        if scale != 2:
            return
        compact = next(q for q in p.context.pages if "pulso.html" in q.url)
        compact.emulate_media(reduced_motion="reduce")
        invoke(p, "pulso_desktop", action="open")
        field = compact.locator("textarea").first
        expect(field).to_be_focused()
        field.fill("Borrador de accesibilidad")
        field.press("Tab")
        visible_focus(compact)
        compact.keyboard.press("Shift+Tab")
        expect(field).to_be_focused()
        compact.keyboard.press("Escape")
        invoke(p, "pulso_desktop", action="open")
        expect(field).to_be_focused()
        expect(field).to_have_value("Borrador de accesibilidad")
        compact.keyboard.press("Escape")
        print("OK · Ventana compacta sin conexión, foco, cierre y borrador.")


if __name__ == "__main__":
    demo.executable = Path(sys.argv[1]).resolve(strict=True)
    if demo.executable.name != "pulso-pruebas.exe":
        raise SystemExit("Se requiere la compilación aislada de Pulso Pruebas.")
    os.environ["PULSO_DEMO_NEW_PROFILE"] = "1"
    root = Path(tempfile.mkdtemp(prefix="pulso-accesibilidad-"))
    with sync_playwright() as engine:
        for factor in (1, 1.25, 1.5, 2):
            verify(engine, root / str(factor), factor)
