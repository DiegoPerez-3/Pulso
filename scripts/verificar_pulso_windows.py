"""Ensayo local de las ventanas instaladas de Pulso con un perfil ficticio aislado."""
import argparse
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import urllib.request
from urllib.parse import urlsplit

from playwright.sync_api import Error as PlaywrightError, sync_playwright, expect

user32 = ctypes.WinDLL("user32", use_last_error=True)
callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user32.GetForegroundWindow.restype = wintypes.HWND
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.PostMessageW.argtypes = [wintypes.HWND, ctypes.c_uint, wintypes.WPARAM, wintypes.LPARAM]

def windows(pid):
    found = {}
    def visit(hwnd, _):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid:
            name = ctypes.create_unicode_buffer(512)
            user32.GetWindowTextW(hwnd, name, len(name))
            if name.value:
                found[name.value] = hwnd
        return True
    user32.EnumWindows(callback_type(visit), 0)
    return found

def wait_for(condition, message, timeout=12):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = condition()
        if value:
            return value
        time.sleep(.05)
    raise AssertionError(message)

def bounds(hwnd):
    rectangle = wintypes.RECT()
    assert user32.GetWindowRect(hwnd, ctypes.byref(rectangle))
    return rectangle.left, rectangle.top, rectangle.right, rectangle.bottom

def invoke(page, command, **args):
    return page.evaluate("([command,args])=>window.__TAURI_INTERNALS__.invoke(command,args)", [command, args])

def keychord(key, shift=False):
    keys = (0x11, 0x12, 0x10, key) if shift else (0x11, 0x12, key)
    for code in keys:
        user32.keybd_event(code, 0, 0, 0)
    for code in reversed(keys):
        user32.keybd_event(code, 0, 2, 0)

def start(playwright, executable, folder, *, welcome=False, scale=None):
    with socket.socket() as endpoint:
        endpoint.bind(("127.0.0.1", 0))
        port = endpoint.getsockname()[1]
    env = dict(os.environ,
        PULSO_DEMO_DATA_DIR=str(folder / "datos"),
        WEEKORA_DATA_DIR=str(folder / "no-debe-crearse"),
        WEBVIEW2_USER_DATA_FOLDER=str(folder / "webview"),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={port}",
        DOCKER_HOST="tcp://127.0.0.1:1")
    if scale is not None:
        # Only the disposable WebView2 process changes scale, never the Windows desktop.
        env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] += f" --force-device-scale-factor={float(scale)}"
    process = subprocess.Popen([str(executable)], env=env, cwd=folder)
    url = f"http://127.0.0.1:{port}"
    def available():
        if process.poll() is not None:
            raise AssertionError("La demo terminó durante el arranque.")
        try:
            urllib.request.urlopen(url + "/json/version", timeout=.3).close()
            return True
        except OSError:
            return False
    wait_for(available, "WebView no inició.", 35)
    browser = playwright.chromium.connect_over_cdp(url)
    try:
        protocol = browser.new_browser_cdp_session()
        def all_pages():
            protocol.send("Target.getTargets")
            return browser.contexts[0].pages
        main = wait_for(lambda: next((p for p in all_pages() if urlsplit(p.url).hostname == "tauri.localhost" and urlsplit(p.url).path in ("/", "/index.html")), None), "Falta ventana principal.")
        compact = wait_for(lambda: next((p for p in all_pages() if "pulso.html" in p.url), None), "Falta conversación compacta.")
        dot = wait_for(lambda: next((p for p in all_pages() if "pulso-dot.html" in p.url), None), "Falta acceso flotante.")
        main.set_default_timeout(10000)
        expect(main.locator(".welcome-stage" if welcome else ".floating-nav-pill")).to_be_visible()
        return process, browser, main, compact, dot
    except BaseException:
        process.terminate()
        process.wait(timeout=10)
        browser.close()
        raise

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("executable", type=Path)
    parser.add_argument("--modelo-compartido", action="store_true",
                        help="Comprobar el modelo instalado en el perfil de Pulso personal.")
    args = parser.parse_args()
    executable = args.executable.resolve(strict=True)
    assert executable.name == "pulso-pruebas.exe"
    folder = Path(tempfile.mkdtemp(prefix="pulso-ventanas-ficticias-"))
    print(f"Evidencia {folder}", flush=True)
    with sync_playwright() as playwright:
        process, browser, page, compact, dot = start(playwright, executable, folder)
        try:
            handles = windows(process.pid)
            main_hwnd = handles["Pulso · Pruebas"]
            chat_hwnd = handles["Pulso · Conversación"]
            dot_hwnd = handles["Pulso · Acceso flotante"]
            initial = invoke(page, "pulso_desktop", action="status")
            assert initial["dot"] and not initial.get("shortcutError")
            default_shortcut = initial["shortcut"]
            assert default_shortcut in ("Ctrl+Alt+P", "Ctrl+Alt+Shift+P")
            shift = default_shortcut == "Ctrl+Alt+Shift+P"
            voice = invoke(page, "voice_status")
            assert voice["settings"]["enabled"] is False
            assert voice["settings"]["shortcut"] == "CommandOrControl+Alt+Space"
            if args.modelo_compartido:
                assert voice["modelInstalled"] and voice["modelShared"] and voice["runtimeAvailable"], voice
                page.get_by_role("button", name="Mi perfil", exact=True).click()
                page.get_by_role("button", name="Dictado por voz", exact=True).click()
                settings_dialog = page.get_by_role("dialog", name="Ajustes de Pulso")
                settings_dialog.get_by_text("Avanzado", exact=True).click()
                expect(settings_dialog.get_by_text("Modelo local compartido con Pulso", exact=True)).to_be_visible()
                expect(settings_dialog.get_by_role("button", name="Descargar modelo", exact=False)).to_have_count(0)
                settings_dialog.get_by_role("button", name="Listo", exact=True).click()
                invoke(page, "set_voice_enabled", enabled=True)
                wait_for(lambda: invoke(page, "voice_status")["modelLoaded"], "El motor no cargó el modelo compartido.", 25)
                invoke(page, "set_voice_enabled", enabled=False)
                assert not (folder / "datos" / "models").exists()
            radar = invoke(page, "get_agents_snapshot")
            assert radar["limits"]["codex"]["primaryUsedPercent"] == 20
            assert all(row["id"].startswith("demo:") and not row.get("workspacePath") for row in radar["agents"])
            quotas = invoke(page, "get_antigravity_quotas")
            assert all({bucket["minutes"] for bucket in group["windows"]} == {300, 10080} for group in quotas["groups"])
            expect(page.get_by_role("heading", name="Agentes locales · Demo")).to_be_visible()
            second = subprocess.Popen([str(executable)], env=dict(os.environ, PULSO_DEMO_DATA_DIR=str(folder / "datos")), cwd=folder)
            assert second.wait(timeout=5) == 0, "La segunda apertura debe enfocar la instancia ya abierta."
            assert process.poll() is None
            workspace = json.loads(invoke(page, "load_workspace", today="2026-11-30"))
            assert {p["id"] for p in workspace["projects"]} == {"demo-norte", "demo-meridiano"}
            ledger = invoke(page, "get_finance", today="2026-11-30")
            assert len(ledger["services"]) >= 2
            assert not (folder / "no-debe-crearse").exists()
            invoke(page, "pulso_desktop", action="open")
            wait_for(lambda: user32.IsWindowVisible(chat_hwnd), "El chat no aparece.")
            expect(compact.locator("textarea").first).to_be_focused()
            compact.locator("textarea").first.fill("Borrador ficticio que se conserva al ocultar")
            initial_profile = invoke(page, "read_profile")
            def configure(options):
                current = invoke(page, "read_profile")
                return invoke(page, "save_profile", generation=current["generation"],
                              revision=current["revision"], options=options)

            visible = dict(initial_profile["options"], finance=True)
            configure(visible)
            compact.get_by_role("button", name="Agregar referencia", exact=True).click()
            compact.locator(".pa-context-results button").filter(has_text="Finanzas · Personal ·").first.click()
            reference = compact.locator(".pa-extra-screens button")
            same_label = reference.inner_text()
            configure(dict(visible, finance=False, billing=False))
            notice = compact.locator(".pa-context-warning")
            expect(notice).to_contain_text("Reactivá Finanzas")
            expect(compact.locator("textarea").first).to_have_value("Borrador ficticio que se conserva al ocultar")
            expect(compact.get_by_role("button", name="Enviar mensaje", exact=True)).to_be_disabled()
            # Wait for the actual transition so evidence never captures an intermediate frame.
            notice.evaluate("el => Promise.all(el.getAnimations().map(a => a.finished))")
            expect(notice).to_have_css("opacity", "1")
            compact.screenshot(path=str(folder / "referencia-compacta.png"))
            compact.emulate_media(reduced_motion="reduce")
            expect(notice).to_have_css("animation-name", "none")
            compact.emulate_media(reduced_motion="no-preference")
            configure(visible)
            expect(notice).to_have_count(0)
            expect(reference).to_have_text(same_label)
            reference.click()
            configure(initial_profile["options"])
            print("OK · Referencia financiera conservada entre ventana principal y compacta.", flush=True)
            compact.keyboard.press("Escape")
            wait_for(lambda: not user32.IsWindowVisible(chat_hwnd), "Escape no ocultó el chat.")
            # Exercise the same device preferences as Personalización, with a private SQLite database.
            original = invoke(page, "profile_assistance")
            assert original == {"assistant": True, "agents": True}
            disabled = {"assistant": False, "agents": False}
            invoke(page, "save_assistance", previous=original, next=disabled)
            expect(page.locator(".ph-capture")).to_be_visible()
            expect(compact.locator(".pa-compact")).to_have_count(0)
            wait_for(lambda: not user32.IsWindowVisible(dot_hwnd), "El acceso flotante siguió visible.")
            assert not invoke(page, "get_agents_snapshot")["agents"]
            assert invoke(page, "get_antigravity_quotas") is None
            assert invoke(page, "voice_status")["settings"] == voice["settings"]
            modifiers = 0x0001 | 0x0002 | (0x0004 if shift else 0)
            assert user32.RegisterHotKey(None, 0x71A9, modifiers, 0x50), "El atajo sigue reservado."
            user32.UnregisterHotKey(None, 0x71A9)
            for command, data in [
                ("pulso_desktop", {"action": "open"}),
                ("pulso_api", {"action": "contextIndex", "args": {}}),
                ("pulso_start", {"text": "Prueba local con el asistente apagado"}),
            ]:
                try:
                    invoke(page, command, **data)
                except PlaywrightError as error:
                    assert "Activá el asistente" in str(error), error
                else:
                    raise AssertionError(f"{command} no respetó la preferencia.")
            invoke(page, "save_assistance", previous=disabled, next=original)
            expect(page.locator(".pa-home")).to_be_visible()
            wait_for(lambda: user32.IsWindowVisible(dot_hwnd), "No volvió el acceso flotante.")
            assert not invoke(page, "pulso_desktop", action="status").get("shortcutError")
            assert invoke(page, "get_agents_snapshot")["agents"]
            print("OK · Asistencia y agentes apagados, voz independiente, atajo liberado, comandos bloqueados y reactivación.", flush=True)
            keychord(0x50, shift)
            wait_for(lambda: user32.IsWindowVisible(chat_hwnd), f"{default_shortcut} no abrió Pulso.")
            expect(compact.locator("textarea").first).to_have_value("Borrador ficticio que se conserva al ocultar")
            invoke(page, "pulso_desktop", action="shortcut", value="Control+Alt+KeyO")
            invoke(page, "pulso_desktop", action="hide")
            keychord(0x4F)
            wait_for(lambda: user32.IsWindowVisible(chat_hwnd), "El atajo configurable no abrió Pulso.")
            invoke(page, "pulso_desktop", action="shortcut", value=default_shortcut)
            invoke(page, "pulso_desktop", action="hide")
            dot.get_by_role("button", name="Abrir Pulso").click()
            wait_for(lambda: user32.IsWindowVisible(chat_hwnd), "El dot no abrió Pulso.")
            compact.emulate_media(reduced_motion="reduce")
            assert compact.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")
            dot.emulate_media(reduced_motion="reduce")
            assert dot.locator("button").evaluate("el=>getComputedStyle(el).transitionDuration") == "0s"
            # Posiciones físicas sobre el segundo monitor real, cuando está presente.
            monitors = []
            monitor_callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)
            def monitor(_handle, _hdc, rect, _data):
                monitors.append((rect.contents.left, rect.contents.top, rect.contents.right, rect.contents.bottom))
                return True
            user32.EnumDisplayMonitors(None, None, monitor_callback(monitor), 0)
            target = next((m for m in monitors if m[0] != 0 or m[1] != 0), monitors[0])
            x, y = target[0] + 80, target[1] + 100
            assert user32.SetWindowPos(dot_hwnd, None, x, y, 0, 0, 0x0015)
            assert user32.SetWindowPos(chat_hwnd, None, x + 80, y + 40, 0, 0, 0x0015)
            wait_for(lambda: bounds(dot_hwnd)[:2] == (x, y), "No movió el acceso flotante.")
            invoke(page, "pulso_desktop", action="hide")
            invoke(page, "pulso_desktop", action="open")
            compact.screenshot(path=str(folder / "conversacion.png"))
            dot.screenshot(path=str(folder / "dot.png"), omit_background=True)
            user32.PostMessageW(main_hwnd, 0x0010, 0, 0)
            wait_for(lambda: not user32.IsWindowVisible(main_hwnd), "Cerrar main no lo dejó en la bandeja.")
            assert process.poll() is None
            invoke(compact, "pulso_desktop", action="workspace")
            wait_for(lambda: user32.IsWindowVisible(main_hwnd), "No volvió al espacio desde compacto.")
            page.screenshot(path=str(folder / "espacio-demo.png"))
            invoke(page, "quit_weekora")
            process.wait(timeout=10)
            modifiers = 0x0001 | 0x0002 | (0x0004 if shift else 0)
            assert user32.RegisterHotKey(None, 0x71A9, modifiers, 0x50), f"El proceso no liberó {default_shortcut}."
            user32.UnregisterHotKey(None, 0x71A9)
            stored = json.loads((folder / "datos" / "pulso-windows.json").read_text(encoding="utf-8"))
            assert stored["dotPosition"] == {"x": x, "y": y}
            browser.close()
            process, browser, page, compact, dot = start(playwright, executable, folder)
            handles = windows(process.pid)
            assert bounds(handles["Pulso · Acceso flotante"])[:2] == (x, y)
            invoke(page, "pulso_desktop", action="open")
            assert bounds(handles["Pulso · Conversación"])[:2] == (x + 80, y + 40)
            assert json.loads(invoke(page, "load_workspace", today="2026-11-30")) == workspace
            assert invoke(page, "get_finance", today="2026-11-30") == ledger
            invoke(page, "quit_weekora")
            process.wait(timeout=10)
            print(f"OK · IPC/SQLite propios, dictado apagado, atajo, dot, foco, Escape, bandeja, movimiento reducido y posiciones en {len(monitors)} monitores. Docker inaccesible para esta demo.", flush=True)
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=10)
            browser.close()

if __name__ == "__main__":
    main()
