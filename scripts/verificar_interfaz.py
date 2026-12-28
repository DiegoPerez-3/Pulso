"""Matriz visual y de interacción en WebView2. Reutiliza el ensayo de persistencia."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import tempfile

from verificar_escritorio import (
    CHECKLIST, ROOT, check_docker_off, check_navigation_motion, create_checklist, edit_checklist, expect,
    launch, sync_playwright, verify_database, verify_reopened,
)


STORED_THEMES = ("orbital", "mineral")
MODES = ("no-preference", "reduce")
LONG_PROJECT = "Archivo de pruebas"
WEB_KEY = "personal-workspace.preview.v1"


def nav(page, name):
    return page.get_by_role("navigation", name="Navegación principal").get_by_role("button", name=name, exact=True)


def check_pulse(page):
    expect(page.locator("html")).to_have_attribute("data-theme", "pulso")
    page.get_by_role("button", name="Mi perfil", exact=True).click()
    profile = page.get_by_role("dialog", name="Mi perfil")
    expect(profile).to_be_visible()
    expect(profile.get_by_role("button", name="Apariencia")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(page.get_by_role("button", name="Mi perfil", exact=True)).to_be_focused()
    return page.locator("html").evaluate("""el => {
      const style = getComputedStyle(el);
      return ['--bg', '--surface', '--accent', '--text'].map(key => style.getPropertyValue(key).trim());
    }""")


def open_combo(trigger, page):
    trigger.focus()
    handle = trigger.element_handle()
    page.keyboard.press("Space")
    box = page.get_by_role("listbox")
    expect(box).to_be_visible()
    assert handle.get_attribute("aria-expanded") == "true"
    return box


def test_filter_and_modal(page):
    nav(page, "Proyectos").click()
    trigger = page.get_by_role("combobox", name="Filtrar por estado", exact=True)
    box = open_combo(trigger, page)
    page.keyboard.press("End")
    expect(box.get_by_role("option", name="Pausado")).to_be_focused()
    page.keyboard.press("Enter")
    expect(trigger).to_contain_text("Pausado")
    expect(trigger).to_be_focused()
    for row in page.locator(".project-line").all():
        expect(row).to_contain_text("Pausado")
    trigger.click()
    page.get_by_role("option", name="Todos los estados").click()
    expect(trigger).to_contain_text("Todos los estados")
    nav(page, "Inicio").click()

    nav(page, "Proyectos").click()
    page.get_by_role("button", name="Nuevo proyecto", exact=True).click()
    modal = page.get_by_role("dialog", name="Nuevo proyecto")
    modal.get_by_label("Nombre del proyecto").fill(CHECKLIST)
    page.keyboard.press("Tab")
    expect(modal.get_by_label("Descripción", exact=False)).to_be_focused()
    page.keyboard.press("Tab")
    status = modal.get_by_role("combobox", name="Estado", exact=True)
    expect(status).to_be_focused()
    box = open_combo(status, page)
    assert box.evaluate("b => !!b.closest('dialog[open]')"), "El popup quedó fuera del diálogo nativo"
    page.keyboard.press("Escape")
    expect(modal).to_be_visible()
    expect(status).to_be_focused()
    box = open_combo(status, page)
    page.keyboard.press("p")
    expect(box.get_by_role("option", name="Pausado")).to_be_focused()
    page.keyboard.press("Enter")
    expect(status).to_contain_text("Pausado")
    modal.get_by_role("button", name="Crear proyecto", exact=True).click()
    page.get_by_role("button", name="Editar proyecto", exact=True).click()
    modal = page.get_by_role("dialog", name="Editar proyecto")
    status = modal.get_by_role("combobox", name="Estado", exact=True)
    expect(status).to_contain_text("Pausado")
    box = open_combo(status, page)
    page.keyboard.press("Home")
    expect(box.get_by_role("option", name="En desarrollo")).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(box.get_by_role("option", name="En mantenimiento")).to_be_focused()
    page.keyboard.press("Enter")
    expect(status).to_contain_text("En mantenimiento")
    expect(status).to_be_focused()
    modal.get_by_role("button", name="Guardar cambios").click()
    create_checklist(page)


def live_motion_and_typing(page, mode):
    # Cambiar la preferencia sin recargar comprueba la suscripción al SO y el teclado
    # con el editor recién montado. Sólo el perfil de prueba recibe este texto.
    opposite = next(candidate for candidate in MODES if candidate != mode)
    original_document = page.evaluate("performance.timeOrigin")
    page.emulate_media(reduced_motion=opposite)
    check_navigation_motion(page, opposite, keyboard=True)
    page.emulate_media(reduced_motion="no-preference")
    nav(page, "Proyectos").click()
    page.wait_for_function("""() => [...document.querySelectorAll('[data-page-motion]')]
      .some(el => el.getAnimations().some(a => a.playState === 'running'))""")
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_function("""() => [...document.querySelectorAll('[data-page-motion]')].every(el =>
      !el.getAnimations().some(a => a.playState === 'running') && getComputedStyle(el).opacity === '1'
      && getComputedStyle(el).transform === 'none')""")
    nav(page, "Inicio").click()
    page.emulate_media(reduced_motion=mode)
    assert page.evaluate("performance.timeOrigin") == original_document
    nav(page, "Proyectos").click()
    page.locator(".project-line").filter(has_text="Estudio Atlas").click()
    project = page.locator(".overview-row").filter(has_text="Checklist").first
    project.evaluate("""button => {
      window.entryProbe = {};
      button.addEventListener('click', () => {
        window.entryProbe.start = performance.now();
        document.addEventListener('input', () => {
          window.entryProbe.elapsed = performance.now() - window.entryProbe.start;
          window.entryProbe.entries = [...document.querySelectorAll('[data-page-motion]')].map(el => ({
            stage: el.dataset.pageMotion, opacity: getComputedStyle(el).opacity,
            running: el.getAnimations().filter(a => a.playState === 'running').length
          }));
        }, {once: true, capture: true});
      }, {once: true});
    }""")
    project.click()
    field = page.locator(".wk-editor textarea").first
    bounds = field.bounding_box()
    page.mouse.click(bounds["x"] + 12, bounds["y"] + bounds["height"] / 2)
    page.keyboard.press("End")
    page.keyboard.insert_text(" · prueba")
    expect(field).to_be_focused()
    expect(field).to_have_value(re.compile(" · prueba$"))
    caret = field.evaluate("el => [el.selectionStart,el.selectionEnd,el.value.length]")
    probe = page.evaluate("window.entryProbe")
    moving = any(el["running"] for el in probe["entries"])
    assert moving == (mode == "no-preference"), probe
    page.wait_for_timeout(280)
    after = field.evaluate("el => [el.selectionStart,el.selectionEnd,el.value.length]")
    assert caret == after, {"antes": caret, "después": after, "texto": field.input_value()}
    expect(field).to_be_focused()
    nav(page, "Inicio").click()
    return round(probe["elapsed"])


def long_fixture(data):
    """Añadir contenido únicamente en el perfil temporal, tras comprobar la reapertura normal."""
    def project(i):
        return {"name": f"Archivo ficticio {i:02}", "id": f"qa-archive-{i}",
                "status": "Pausado", "color": "ice"}
    large = project(0)
    large["name"] = LONG_PROJECT
    data["checklists"].append({"id": "qa-long-list", "projectId": large["id"], "color": "ice", "name": "Lista extensa",
        "sections": [{"id": f"qa-section-{i}", "title": f"Grupo {i:02}", "blocks": []} for i in range(1, 39)],
        "loose": [{"id": "qa-move", "kind": "paragraph", "done": False, "text": "Página de referencia"}]})
    data["projects"].extend([large] + [project(i) for i in range(1, 36)])
    return data


def scrollbar(element, forced=False):
    style = element.evaluate("""el => {
      const style = getComputedStyle(el);
      const arrow = getComputedStyle(el, '::-webkit-scrollbar-button');
      const thumb = getComputedStyle(el, '::-webkit-scrollbar-thumb');
      return {width:style.scrollbarWidth, color:style.scrollbarColor, arrow:arrow.display,
        aw:arrow.width, ah:arrow.height, thumb:thumb.backgroundColor,
        room:el.scrollHeight - el.clientHeight};
    }""")
    if forced:
        assert style["width"] == "auto" and style["color"] == "auto", style
    else:
        assert style["arrow"] == "none" or (style["aw"] == style["ah"] == "0px"), style
        assert style["thumb"] not in ("transparent", "rgba(0, 0, 0, 0)"), style
    return style


def wheel(page, element):
    assert element.evaluate("el => el.scrollHeight - el.clientHeight") > 25
    box = element.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + min(box["height"] / 2, 120))
    before = element.evaluate("el => el.scrollTop")
    direction = element.evaluate("el => el.scrollTop < (el.scrollHeight - el.clientHeight)/2 ? 1 : -1")
    page.mouse.wheel(0, direction * 575)
    page.wait_for_function("([selector,prev]) => document.querySelector(selector).scrollTop !== prev",
                           arg=[element.evaluate("el => '.' + el.classList[0]"), before])


def drag_thumb(page, element):
    element.evaluate("el => el.scrollTo(0, 0)")
    metrics = element.evaluate("""el => {
      const rect = el.getBoundingClientRect(), gutter = el.offsetWidth - el.clientWidth;
      return { x:rect.right - gutter / 2, y:rect.top + el.clientHeight**2 / el.scrollHeight / 2, gutter };
    }""")
    assert metrics["gutter"] > 1, metrics
    x, y = metrics["x"], metrics["y"]
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y + 60, steps=8)
    page.mouse.up()
    assert element.evaluate("el => el.scrollTop") > 5, metrics


def long_lists(page, folder, mode):
    nav(page, "Proyectos").click()
    workspace = page.get_by_role("main")
    scrollbar(workspace)
    wheel(page, workspace)
    page.locator(".project-line").filter(has_text=LONG_PROJECT).click()
    page.locator(".overview-row").filter(has_text="Lista extensa").click()
    scrollbar(workspace)
    dock = page.get_by_role("navigation", name="Navegación principal")
    profile = page.get_by_role("button", name="Mi perfil", exact=True)
    dock_before, profile_before = dock.bounding_box(), profile.bounding_box()
    wheel(page, workspace)
    drag_thumb(page, workspace)
    workspace.evaluate("el => el.scrollTo(0, el.scrollHeight)")
    page.mouse.move(500, 200)
    page.mouse.wheel(0, 850)
    assert page.evaluate("""() => {
      const root = document.scrollingElement;
      return root.scrollHeight === root.clientHeight && root.scrollTop === 0;
    }"""), "La checklist desplazó el documento o la navegación"
    assert (dock.bounding_box(), profile.bounding_box()) == (dock_before, profile_before)
    options = page.locator('[data-block-id="qa-move"]').get_by_role("button", name="Opciones del bloque")
    options.focus()
    options.press("Enter")
    move = page.get_by_role("combobox", name="Mover a sección")
    box = open_combo(move, page)
    viewport = page.locator(".select-viewport")
    style = scrollbar(viewport)
    assert style["room"] > 80, style
    wheel(page, viewport)
    page.keyboard.press("End")
    last = box.get_by_role("option", name="Grupo 38")
    expect(last).to_be_focused()
    page.screenshot(path=folder / "selector-largo.png")
    page.keyboard.press("Escape")
    expect(move).to_be_focused()
    expect(options).to_have_attribute("aria-expanded", "true")
    box = open_combo(move, page)
    page.keyboard.press("End")
    expect(box.get_by_role("option", name="Grupo 38")).to_be_focused()
    page.keyboard.press("Enter")
    moved = page.locator('[data-section-id="qa-section-38"] textarea')
    expect(moved).to_be_focused()
    expect(moved).to_have_value("Página de referencia")
    assert page.evaluate("document.scrollingElement.scrollHeight === innerHeight")

    page.emulate_media(reduced_motion=mode, forced_colors="active")
    assert page.evaluate("matchMedia('(forced-colors: active)').matches")
    scrollbar(workspace, forced=True)
    wheel(page, workspace)
    page.get_by_role("button", name="Editar checklist").click()
    status = page.get_by_role("combobox", name="Proyecto asociado")
    box = open_combo(status, page)
    scrollbar(page.locator(".select-viewport"), forced=True)
    option = box.get_by_role("option", name=LONG_PROJECT)
    expect(option).to_be_focused()
    assert option.evaluate("el => getComputedStyle(el).color !== getComputedStyle(el.closest('[role=listbox]')).backgroundColor")
    page.screenshot(path=folder / "colores-forzados.png")
    page.keyboard.press("Escape")
    expect(status).to_be_focused()
    page.keyboard.press("Escape")
    page.emulate_media(reduced_motion=mode, forced_colors="none")
    nav(page, "Inicio").click()
    # Un viewport corto hace que el diálogo de alta necesite su propia barra.
    page.set_viewport_size({"width": 900, "height": 300})
    nav(page, "Proyectos").click()
    page.get_by_role("button", name="Nuevo proyecto", exact=True).click()
    modal = page.get_by_role("dialog", name="Nuevo proyecto")
    scrollbar(modal)
    wheel(page, modal)
    page.emulate_media(reduced_motion=mode, forced_colors="active")
    scrollbar(modal, forced=True)
    wheel(page, modal)
    page.keyboard.press("Escape")
    expect(modal).to_have_count(0)


def first_pass(page, folder, theme, mode):
    palette = check_pulse(page)
    assert all(palette), palette
    page.screenshot(path=folder / "inicio.png")
    frames = [check_navigation_motion(page, mode, keyboard=k) for k in [False, True]]
    elapsed = live_motion_and_typing(page, mode)
    test_filter_and_modal(page)
    edit_checklist(page)
    return {"tema_guardado": theme, "paleta": palette, "movimiento": mode, "cuadros_mouse_teclado": frames,
            "primera_escritura_ms": elapsed}


def desktop_pass(playwright, folder, theme, mode, exe):
    # Recrear una preferencia guardada por una versión anterior en la base temporal.
    with launch(playwright, exe, folder, mode, run=0):
        pass
    database = folder / "datos" / "workspace.sqlite3"
    with sqlite3.connect(database) as db:
        data = json.loads(db.execute("select document from workspace where id=1").fetchone()[0])
        data["theme"] = theme
        db.execute("update workspace set document=? where id=1", (json.dumps(data, ensure_ascii=False),))
        expected = db.execute("select document, revision from workspace where id=1").fetchone()
    with launch(playwright, exe, folder, mode, run=1) as page:
        with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True) as db:
            assert db.execute("select document, revision from workspace where id=1").fetchone() == expected
        result = first_pass(page, folder, theme, mode)
    ident = verify_database(folder)
    with launch(playwright, exe, folder, mode, run=2) as page:
        assert check_pulse(page) == result["paleta"]
        verify_reopened(page)
        nav(page, "Proyectos").click()
        page.locator(".project-line").filter(has_text=CHECKLIST).click()
        expect(page.locator(".project-overview .project-status")).to_contain_text("En mantenimiento")
        page.screenshot(path=folder / "reabierto.png")
    assert verify_database(folder) == ident

    with sqlite3.connect(folder / "datos" / "workspace.sqlite3") as db:
        data = json.loads(db.execute("select document from workspace where id=1").fetchone()[0])
        assert data["theme"] == theme
        db.execute("update workspace set document=?, revision=revision+1 where id=1",
                   (json.dumps(long_fixture(data), ensure_ascii=False),))
    with launch(playwright, exe, folder, mode, run=3) as page:
        long_lists(page, folder, mode)
    return result


def browser_pass(browser, folder, theme, mode, url):
    context = browser.new_context(viewport={"width": 1360, "height": 880}, reduced_motion=mode)
    try:
        page = context.new_page()
        page.set_default_timeout(8000)
        page.goto(url, wait_until="domcontentloaded")
        page.get_by_role("heading", name="Pulso", exact=True).wait_for()
        expected = page.evaluate("""([key,theme]) => {
          const data = JSON.parse(localStorage.getItem(key));
          data.theme = theme;
          const raw = JSON.stringify(data);
          localStorage.setItem(key, raw);
          return raw;
        }""", [WEB_KEY, theme])
        page.reload()
        expect(page.get_by_role("heading", name="Pulso", exact=True)).to_be_visible()
        assert page.evaluate("key => localStorage.getItem(key)", WEB_KEY) == expected
        result = first_pass(page, folder, theme, mode)
        page.reload()
        assert check_pulse(page) == result["paleta"]
        verify_reopened(page)
        page.screenshot(path=folder / "reabierto.png")
        data = page.evaluate("(key) => JSON.parse(localStorage.getItem(key))", WEB_KEY)
        assert data["theme"] == theme
        page.evaluate("([key,data]) => localStorage.setItem(key, JSON.stringify(data))", [WEB_KEY, long_fixture(data)])
        page.reload()
        long_lists(page, folder, mode)
        return result
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exe", type=Path, default=ROOT / "src-tauri/target/release/pulso.exe")
    parser.add_argument("--web", help="Repetir esta matriz contra Vite con Edge y un perfil de navegador vacío.")
    parser.add_argument("--tema", choices=STORED_THEMES, help="Identificador guardado por una versión anterior.")
    parser.add_argument("--motion", choices=MODES)
    parser.add_argument("--permitir-docker-activo", action="store_true")
    args = parser.parse_args()
    profile = Path(tempfile.mkdtemp(prefix="weekora-matriz-"))
    print(f"Evidencia en {profile}", flush=True)
    result = {"entorno": "Edge en localhost" if args.web else "WebView2 de Tauri", "casos": []}
    if not args.web:
        with args.exe.open("rb") as binary:
            result["sha256"] = hashlib.file_digest(binary, "sha256").hexdigest()
        result["docker_inicio"] = check_docker_off(not args.permitir_docker_activo)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", ignore_default_args=["--hide-scrollbars"]) if args.web else None
        for theme in [args.tema] if args.tema else STORED_THEMES:
            for mode in [args.motion] if args.motion else MODES:
                folder = profile / f"{theme}-{mode}"
                folder.mkdir()
                print(f"{theme} / {mode}", flush=True)
                row = (browser_pass(browser, folder, theme, mode, args.web) if browser else
                       desktop_pass(playwright, folder, theme, mode, args.exe.resolve()))
                result["casos"].append(row)
                print(row, flush=True)
        if browser:
            browser.close()
    assert len({tuple(row["paleta"]) for row in result["casos"]}) == 1, "La apariencia depende del perfil anterior."
    if not args.web:
        result["docker_fin"] = check_docker_off(not args.permitir_docker_activo)
    (profile / "resultado.json").write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf8")


if __name__ == "__main__":
    main()
