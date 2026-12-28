"""Prueba de aceptación de Pulso. Ejecutar en Windows con Python y Playwright."""

import argparse
import ctypes
from ctypes import wintypes
from contextlib import contextmanager
import json
import os
import re
from pathlib import Path
import re
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import urllib.request
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
CHECKLIST = "Cuaderno de imprenta"
TASK_1 = "Revisar el boceto"
TASK_2 = "Enviar la propuesta"
NOTE = "El cliente prefiere papel mate."
FINAL_NOTE = "El cliente prefiere papel mate. Confirmado."


def check_docker_off(required=True):
    cli = shutil.which("docker")
    if cli is None:
        return "Docker CLI no está instalado"
    for pipe in ("dockerDesktopLinuxEngine", "docker_engine"):
        output = subprocess.run(
            [cli, "-H", f"npipe:////./pipe/{pipe}", "version", "--format", "{{.Server.Version}}"],
            capture_output=True, timeout=10,
        )
        if output.returncode == 0:
            if required:
                raise RuntimeError(f"Docker responde en {pipe}. Cerrá Docker Desktop y repetí la prueba.")
            return f"Docker responde en {pipe}. Pasada de aislamiento de red con el motor activo."
    return "Motor detenido (sin respuesta en dockerDesktopLinuxEngine ni docker_engine)"


def free_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def close_window(process, page):
    """Enviar WM_CLOSE sólo a la ventana de la instancia que abrió el ensayo."""
    if process.poll() is not None:
        raise RuntimeError(f"La app se cerró antes de lo esperado (salida {process.returncode}).")
    user32 = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def collect(handle, _):
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        if pid.value == process.pid and user32.IsWindowVisible(handle):
            cls = ctypes.create_unicode_buffer(64)
            title = ctypes.create_unicode_buffer(64)
            user32.GetClassNameW(handle, cls, len(cls))
            user32.GetWindowTextW(handle, title, len(title))
            if cls.value == "Tauri Window" and title.value == "Pulso":
                found.append(handle)
        return True

    user32.EnumWindows(collect, 0)
    if not found:
        raise RuntimeError("No se encontró la ventana nativa del proceso de prueba.")
    user32.PostMessageW(found[0], 0x0010, 0, 0)
    deadline = time.monotonic() + 15
    while process.poll() is None and time.monotonic() < deadline and not page.is_closed():
        try:
            page.wait_for_timeout(25)
        except Exception:
            if not page.is_closed():
                raise
    process.wait(timeout=max(1, deadline - time.monotonic()))
    assert process.returncode == 0, f"El ejecutable terminó con código {process.returncode}"


@contextmanager
def launch(playwright, exe, folder, motion, run, *, demo=True):
    port = free_port()
    endpoint = f"http://127.0.0.1:{port}"
    # Cada arranque recibe una caché de WebView distinta. Sólo vuelve a usarse SQLite.
    environment = dict(os.environ, WEEKORA_DEMO="1" if demo else "0", WEEKORA_DATA_DIR=str(folder / "datos"),
                       WEBVIEW2_USER_DATA_FOLDER=str(folder / f"webview-{run}"),
                       WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={port}")
    process = subprocess.Popen([str(exe)], env=environment, cwd=folder)
    page = None
    try:
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError(f"No se pudo iniciar {exe} (salida {process.returncode}).")
            try:
                with urllib.request.urlopen(f"{endpoint}/json/version", timeout=1):
                    break
            except OSError:
                time.sleep(0.15)
        else:
            raise TimeoutError("WebView2 no publicó su puerto de prueba.")
        browser = playwright.chromium.connect_over_cdp(endpoint)
        context = browser.contexts[0]
        deadline = time.monotonic() + 10
        while page is None:
            page = next((candidate for candidate in context.pages
                         if urlsplit(candidate.url).hostname == "tauri.localhost"
                         and urlsplit(candidate.url).path in ("/", "/index.html")), None)
            if page is not None:
                break
            if time.monotonic() >= deadline:
                raise TimeoutError("WebView2 no abrió la ventana principal.")
            if context.pages:
                context.pages[0].wait_for_timeout(50)
            else:
                context.wait_for_event("page", timeout=1000)
        page.set_default_timeout(8000)
        page.wait_for_url("**/tauri.localhost/**")
        native_animation = wintypes.BOOL()
        if not ctypes.windll.user32.SystemParametersInfoW(0x1042, 0, ctypes.byref(native_animation), 0):
            raise ctypes.WinError()
        query = "matchMedia('(prefers-reduced-motion: reduce)').matches"
        assert page.evaluate(query) == (not bool(native_animation.value)), "WebView2 no refleja el ajuste de Windows"
        unexpected_urls = []

        def observe_request(request):
            url = urlsplit(request.url)
            if url.scheme in ("http", "https") and url.hostname not in ("tauri.localhost", "ipc.localhost"):
                unexpected_urls.append(request.url)

        page.on("request", observe_request)
        external = re.compile(r"^https?://(?!(?:tauri|ipc)\.localhost(?:[:/]|$))", re.I)
        page.route(external, lambda route: route.abort())
        protocol = context.new_cdp_session(page)
        protocol.send("Network.enable")
        protocol.send("Network.setBlockedURLs", {"urls": ["ws://*", "wss://*", "*://localhost:*", "*://127.0.0.1:*"]})
        page.emulate_media(reduced_motion=motion)
        page.reload(wait_until="domcontentloaded")
        expect(page.get_by_role("heading", name="Pulso", exact=True)).to_be_visible()
        assert page.evaluate(query) == (motion == "reduce")
        yield page
        close_window(process, page)
        assert not unexpected_urls, f"La app intentó acceder a servicios externos: {unexpected_urls}"
    except BaseException:
        if page and not page.is_closed():
            try:
                page.screenshot(path=folder / f"error-{run}.png", timeout=2500)
            except Exception:
                pass  # Conservar el error original aunque WebView2 ya se haya cerrado.
        raise
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)


def blocks(section):
    return section.locator("[data-block-id]")


def text_values(section):
    return blocks(section).locator("textarea").evaluate_all("(fields) => fields.map(f => f.value)")


def add_block(section, kind, text):
    section.get_by_role("button", name=f"Agregar {kind}", exact=True).click()
    field = section.locator("textarea").last
    expect(field).to_be_focused()
    field.press_sequentially(text)
    expect(field).to_have_value(text)
    expect(field).to_be_focused()


def check_navigation_motion(page, preference, keyboard=False):
    nav = page.get_by_role("navigation", name="Navegación principal")
    button = nav.get_by_role("button", name="Proyectos", exact=True)
    if keyboard:
        nav.get_by_role("button", name="Inicio", exact=True).focus()
        page.keyboard.press("Tab")
        expect(button).to_be_focused()
    button.evaluate("""(button, inputEvent) => {
      const position = () => document.querySelector('.floating-nav-marker').getBoundingClientRect().top;
      window.navigationFrames = new Promise(resolve => {
        const frames = [position()];
        button.addEventListener(inputEvent, () => {
          const start = performance.now();
          function measure() {
            frames.push(position());
            if (performance.now() - start < 380) requestAnimationFrame(measure);
            else resolve(frames);
          }
          requestAnimationFrame(measure);
        }, { once: true });
      });
    }""", "keydown" if keyboard else "pointerdown")
    if keyboard:
        page.keyboard.press("Enter")
    else:
        button.click()
    frames = page.evaluate("window.navigationFrames")
    start, finish = frames[0], frames[-1]
    assert finish > start + 8, frames
    intermediate = sum(start + 1 < y < finish - 1 for y in frames)
    assert (intermediate > 0) == (preference == "no-preference"), (preference, frames)
    nav.get_by_role("button", name="Inicio", exact=True).click()
    expect(nav.get_by_role("button", name="Inicio", exact=True)).to_have_attribute("aria-current", "page")
    page.wait_for_timeout(230)
    print(f"{preference}, {'teclado' if keyboard else 'mouse'}: indicador con {intermediate} cuadros intermedios.", flush=True)
    return intermediate


def drag(page, handle, destination, lower=False):
    """Arrastre real: agarrar, subir/bajar la vista si hace falta y soltar."""
    row_offset = """row => row.getBoundingClientRect().top
      - row.closest('section').getBoundingClientRect().top"""
    before = destination.evaluate(row_offset)
    handle.scroll_into_view_if_needed()
    origin = handle.bounding_box()
    x = origin["x"] + origin["width"] / 2
    y = origin["y"] + origin["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 9, y, steps=3)
    try:
        height = page.evaluate("innerHeight")
        for _ in range(12):
            box = destination.bounding_box()
            ty = box["y"] + box["height"] * (0.8 if lower else 0.2)
            tx = box["x"] + box["width"] * 0.62
            if 60 < ty < height - 42:
                page.mouse.move(tx, ty, steps=16)
                # Dar a Motion y al sensor un fotograma estable antes de soltar.
                page.wait_for_timeout(220)
                expect(page.locator(".wk-gap.is-target")).to_be_visible()
                assert destination.evaluate(row_offset) > before + 8, "Los bloques vecinos no dejaron espacio."
                break
            page.mouse.move(tx, min(height-60, max(70, ty)), steps=8)
            page.mouse.wheel(0, max(-300, min(300, ty-height/2)))
            page.wait_for_timeout(150)
        else:
            raise RuntimeError("El destino del arrastre no entró en la ventana.")
    finally:
        page.mouse.up()
    # PointerSensor consume el click sintetizado al terminar el gesto durante 50 ms.
    page.wait_for_timeout(65)


def create_and_edit(page):
    page.get_by_role("navigation", name="Navegación principal").get_by_role("button", name="Proyectos", exact=True).click()
    page.get_by_role("button", name="Nuevo proyecto").first.click()
    page.get_by_label("Nombre del proyecto").fill(CHECKLIST)
    page.get_by_role("button", name="Crear proyecto", exact=True).click()
    create_checklist(page)
    edit_checklist(page)


def create_checklist(page):
    page.get_by_role("button", name="Nueva checklist", exact=True).click()
    form = page.get_by_role("dialog", name="Nueva checklist")
    form.get_by_label("Nombre de la checklist").fill("Control de entrega")
    form.get_by_role("button", name="Crear checklist", exact=True).click()


def edit_checklist(page):
    for name in ("Bocetos", "Entrega"):
        page.get_by_role("button", name="Nueva sección", exact=True).click()
        title = page.get_by_label("Nombre de la sección").last
        title.fill(name)
        title.press("Enter")
    sections = page.locator("section[data-section-id]:not([data-section-id=loose])")
    first, second = sections.nth(0), sections.nth(1)
    add_block(first, "tarea", TASK_1)
    add_block(first, "párrafo", NOTE)
    add_block(first, "tarea", TASK_2)
    assert text_values(first) == [TASK_1, NOTE, TASK_2]
    add_block(second, "tarea", "Archivar los archivos")

    drag(page, blocks(first).nth(1).get_by_role("button", name="Arrastrar", exact=False),
         blocks(second).first)
    assert text_values(first) == [TASK_1, TASK_2], text_values(first)
    expect(second.locator("textarea")).to_have_count(2)
    drag(page, blocks(first).first.get_by_role("button", name="Arrastrar", exact=False),
         blocks(second).first)
    assert text_values(first) == [TASK_2], text_values(first)
    assert text_values(second) == [TASK_1, NOTE, "Archivar los archivos"], text_values(second)

    first.get_by_role("checkbox", name=f"Completar {TASK_2}").click()
    done = first.get_by_role("button", name="Hechas", exact=False)
    expect(done).to_contain_text("1")
    expect(done).to_have_attribute("aria-expanded", "false")
    done.click()
    first.locator(".wk-finished").get_by_role("checkbox", name=f"Reabrir {TASK_2}").click()
    expect(first.locator("textarea").first).to_have_value(TASK_2)
    second.get_by_role("checkbox", name="Completar Archivar los archivos").click()
    expect(second.get_by_role("button", name="Hechas", exact=False)).to_contain_text("1")

    # La última edición se cierra con la X inmediatamente, sin desenfocar ni esperar un debounce.
    note = second.get_by_role("textbox", name="Texto del párrafo")
    note.fill(FINAL_NOTE)
    expect(note).to_be_focused()


def verify_database(folder):
    database = folder / "datos" / "workspace.sqlite3"
    assert database.is_file(), database
    with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("pragma integrity_check").fetchone() == ("ok",)
        document = json.loads(db.execute("select document from workspace where id=1").fetchone()[0])
    project = next(p for p in document["projects"] if p["name"] == CHECKLIST)
    assert document["version"] == 2
    checklist = next(c for c in document["checklists"] if c.get("projectId") == project["id"] and c["name"] == "Control de entrega")
    assert [s["title"] for s in checklist["sections"]] == ["Bocetos", "Entrega"]
    actual = [[(b["kind"], b["text"], b["done"]) for b in s["blocks"]] for s in checklist["sections"]]
    assert actual == [[("task", TASK_2, False)], [
        ("task", TASK_1, False), ("paragraph", FINAL_NOTE, False), ("task", "Archivar los archivos", True),
    ]], actual
    return project["id"]


def verify_reopened(page):
    page.get_by_role("navigation", name="Navegación principal").get_by_role("button", name="Checklists", exact=True).click()
    page.locator(".checklist-library-row .project-line").filter(has_text="Control de entrega").first.click()
    sections = page.locator("section[data-section-id]:not([data-section-id=loose])")
    first, second = sections.nth(0), sections.nth(1)
    assert text_values(first) == [TASK_2], text_values(first)
    assert text_values(second) == [TASK_1, FINAL_NOTE], text_values(second)
    expect(first.get_by_role("checkbox", name=f"Completar {TASK_2}")).not_to_be_checked()
    done = second.get_by_role("button", name="Hechas", exact=False)
    expect(done).to_contain_text("1")
    done.click()
    expect(second.get_by_role("checkbox", name="Reabrir Archivar los archivos")).to_be_checked()


def verify_group_motion(page, preference):
    page.get_by_role("navigation", name="Navegación principal").get_by_role("button", name="Proyectos", exact=True).click()
    group = page.get_by_role("region", name="Sin grupo", exact=True)
    toggle = group.get_by_role("button", name="Plegar grupo Sin grupo", exact=True)
    expect(group.get_by_role("button", name=re.compile(re.escape(CHECKLIST)))).to_be_visible()
    frames = toggle.evaluate("""async button => {
        const list = document.getElementById(button.getAttribute('aria-controls'));
        const heights = [list.getBoundingClientRect().height];
        button.click();
        await new Promise(resolve => queueMicrotask(resolve));
        if (!list.inert || list.getAttribute('aria-hidden') !== 'true') throw Error('Grupo plegado enfocable');
        const start = performance.now();
        while (performance.now() - start < 340) {
            await new Promise(requestAnimationFrame);
            heights.push(list.getBoundingClientRect().height);
        }
        return heights;
    }""")
    assert frames[-1] == 0, frames
    assert any(0.2 < h < frames[0] - 0.2 for h in frames) == (preference == "no-preference"), frames
    expect(group.get_by_role("button", name="Desplegar grupo Sin grupo", exact=True)).to_have_attribute("aria-expanded", "false")
    expect(group.get_by_role("button", name=re.compile(re.escape(CHECKLIST)))).to_have_count(0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exe", type=Path, default=ROOT / "src-tauri/target/release/pulso.exe")
    parser.add_argument("--motion", choices=["no-preference", "reduce", "ambos"], default="ambos")
    parser.add_argument("--permitir-docker-activo", action="store_true",
                        help="Repetir el recorrido aislado sin exigir que el motor local esté detenido.")
    args = parser.parse_args()
    exe = args.exe.resolve(strict=True)
    profile = Path(tempfile.mkdtemp(prefix="weekora-aceptacion-"))
    print(f"Evidencia en {profile}", flush=True)
    print(check_docker_off(not args.permitir_docker_activo), flush=True)
    with sync_playwright() as playwright:
        modes = ("no-preference", "reduce") if args.motion == "ambos" else (args.motion,)
        for motion in modes:
            folder = profile / motion
            folder.mkdir()
            with launch(playwright, exe, folder, motion, run=1) as page:
                page.screenshot(path=folder / "inicio.png")
                check_navigation_motion(page, motion)
                create_and_edit(page)
            project_id = verify_database(folder)
            with launch(playwright, exe, folder, motion, run=2) as page:
                verify_reopened(page)
                verify_group_motion(page, motion)
                page.screenshot(path=folder / "reabierto.png")
            assert verify_database(folder) == project_id
            print(f"{motion}: pasó el recorrido y la reapertura con SQLite íntegra.", flush=True)
    print(check_docker_off(not args.permitir_docker_activo))


if __name__ == "__main__":
    main()
