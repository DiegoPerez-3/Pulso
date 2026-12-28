"""Cierre nativo de Pulso. Usar exclusivamente la compilación de pruebas de Windows."""
import argparse
from ctypes import wintypes
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time

from verificar_pulso_windows import expect, invoke, start, sync_playwright, user32, wait_for, windows

user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowW.restype = wintypes.HWND
user32.ShowWindow.argtypes = [wintypes.HWND, wintypes.INT]


def stored(folder):
    with sqlite3.connect((folder / "datos" / "workspace.sqlite3").as_uri() + "?mode=ro", uri=True) as db:
        data = json.loads(db.execute("SELECT document FROM workspace WHERE id=1").fetchone()[0])
    blocks = (b for c in data["checklists"] for s in c["sections"] for b in s["blocks"])
    return next(b["text"] for b in blocks if b["id"] == "demo-task-photo")


def close(hwnd):
    assert user32.IsWindowVisible(hwnd)
    assert user32.PostMessageW(hwnd, 0x0010, 0, 0)
    wait_for(lambda: not user32.IsWindowVisible(hwnd), "La X no ocultó la ventana.", 2)


def reopen(compact, hwnd):
    invoke(compact, "pulso_desktop", action="workspace")
    wait_for(lambda: user32.IsWindowVisible(hwnd), "No volvió el espacio.")


def reopen_from_shortcut(exe, folder, hwnd):
    # Repeat a Windows launch against this isolated demo, with its original mutex.
    assert user32.FindWindowW("Tauri Window", "Pulso · Pruebas") == hwnd
    subprocess.run(
        [str(exe)], cwd=folder, timeout=12, check=True,
        env=dict(os.environ, PULSO_DEMO_DATA_DIR=str(folder / "datos"),
                 WEEKORA_DATA_DIR=str(folder / "no-debe-crearse"),
                 WEBVIEW2_USER_DATA_FOLDER=str(folder / "webview")),
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    wait_for(lambda: user32.IsWindowVisible(hwnd), "El acceso directo no reabrió la ventana.")


def request_quit(compact):
    # The same event sent by the tray, scoped to this test process.
    invoke(compact, "plugin:event|emit", event="tray-quit-requested", payload=None)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    exe = parser.parse_args().executable.resolve(strict=True)
    folder = Path(tempfile.mkdtemp(prefix="pulso-cierre-ficticio-"))
    with sync_playwright() as pw:
        process, browser, page, compact, _ = start(pw, exe, folder)
        db = None
        try:
            hwnd = windows(process.pid)["Pulso · Pruebas"]
            assert not (folder / "no-debe-crearse").exists()
            assert stored(folder) == "Revisar las fotos del catálogo"
            draft = page.get_by_role("textbox", name="Mensaje a Pulso")
            # Wait for the initial account snapshot before creating its draft.
            expect(page.get_by_role("button", name="Adjuntar archivos")).to_be_enabled()
            draft.fill("Borrador de prueba")
            expect(draft).to_have_value("Borrador de prueba")
            for _ in range(2):
                close(hwnd)
                reopen_from_shortcut(exe, folder, hwnd)
                expect(draft).to_have_value("Borrador de prueba")
            close(hwnd)
            # Also cover a relaunch when Windows denies foreground activation.
            user32.ShowWindow(hwnd, 8)  # SW_SHOWNA
            close(hwnd)
            reopen(compact, hwnd)
            expect(draft).to_have_value("Borrador de prueba")
            print("OK · La X sigue funcionando tras reabrir desde el acceso directo.", flush=True)
            # Even without a running JavaScript event loop, native close must hide immediately.
            debugger = page.context.new_cdp_session(page)
            debugger.send("Debugger.enable")
            paused = []
            try:
                debugger.once("Debugger.paused", paused.append)
                page.evaluate("() => { setTimeout(() => { debugger; }, 20) }")
                for _ in range(50):
                    if paused:
                        break
                    compact.wait_for_timeout(50)
                assert paused, "No se detuvo el renderer de prueba."
                close(hwnd)
                assert process.poll() is None
            finally:
                if paused:
                    debugger.send("Debugger.resume")
                debugger.send("Debugger.disable")
                debugger.detach()
            reopen(compact, hwnd)
            expect(draft).to_have_value("Borrador de prueba")
            print("OK · Cierre con la interfaz detenida y recuperación del borrador.", flush=True)

            invoke(compact, "pulso_desktop", action="workspace",
                   value=json.dumps({"kind":"checklist","id":"demo-list-norte","blockId":"demo-task-photo"}))
            field = page.locator("#text-demo-task-photo")
            expect(field).to_be_visible()
            page.wait_for_timeout(300)
            # Use the demo DB's real writer lock, including a second edit while
            # the first write is blocked. Never touch a personal database.
            db = sqlite3.connect(folder / "datos" / "workspace.sqlite3", isolation_level=None)
            db.execute("BEGIN IMMEDIATE")
            field.fill("Primera escritura")
            page.wait_for_timeout(250)
            field.fill("Último texto antes de ocultar")
            close(hwnd)
            assert process.poll() is None
            db.execute("COMMIT")
            wait_for(lambda: stored(folder) == "Último texto antes de ocultar", "Faltó la última edición.")
            assert not user32.IsWindowVisible(hwnd)
            reopen(compact, hwnd)
            expect(field).to_have_value("Último texto antes de ocultar")
            print("OK · Cambios consecutivos durante un guardado lento.", flush=True)

            db.execute("""CREATE TRIGGER reject_write BEFORE UPDATE OF document ON workspace
                BEGIN SELECT RAISE(ABORT,'Fallo de escritura simulado'); END""")
            db.execute("BEGIN IMMEDIATE")
            field.fill("Texto que hay que recuperar")
            close(hwnd)
            db.execute("COMMIT")
            wait_for(lambda: user32.IsWindowVisible(hwnd), "El fallo dejó oculta la ventana.")
            warning = page.get_by_role("dialog", name="No se guardaron los últimos cambios")
            expect(warning).to_contain_text("Fallo de escritura simulado")
            assert stored(folder) == "Último texto antes de ocultar"
            warning.get_by_role("button", name="Seguir editando").click()
            expect(warning).to_have_count(0)
            expect(field).to_have_value("Texto que hay que recuperar")
            request_quit(compact)
            expect(warning).to_be_visible()
            assert process.poll() is None
            warning.get_by_role("button", name="Seguir editando").click()
            expect(warning).to_have_count(0)
            db.execute("DROP TRIGGER reject_write")
            close(hwnd)
            wait_for(lambda: stored(folder) == "Texto que hay que recuperar", "No reintentó el guardado.")
            reopen(compact, hwnd)
            print("OK · El fallo cancela la salida y el reintento guarda el texto.", flush=True)

            db.execute("BEGIN IMMEDIATE")
            field.fill("Guardado al salir")
            page.wait_for_timeout(250)
            close(hwnd)
            request_quit(compact)
            time.sleep(2)
            assert process.poll() is None, "La salida interrumpió una escritura lenta."
            db.execute("COMMIT")
            assert process.wait(timeout=10) == 0
            assert stored(folder) == "Guardado al salir"
            print("OK · Salir espera el guardado y termina el proceso.", flush=True)

            browser.close()
            process, browser, page, compact, _ = start(pw, exe, folder)
            hwnd = windows(process.pid)["Pulso · Pruebas"]
            assert stored(folder) == "Guardado al salir"
            invoke(compact, "pulso_desktop", action="workspace",
                   value=json.dumps({"kind": "finance", "id": ""}))
            page.get_by_role("button", name="Registrar gasto", exact=True).click()
            modal = page.get_by_role("dialog", name="Registrar gasto")
            modal.locator("#expense-description").fill("Gasto ficticio de cierre")
            modal.locator("input[inputmode=decimal]").fill("275,50")
            db.execute("BEGIN IMMEDIATE")
            modal.get_by_role("button", name="Registrar gasto", exact=True).click()
            expect(modal.locator("form")).to_have_attribute("aria-busy", "true")
            close(hwnd)
            request_quit(compact)
            time.sleep(2)
            assert process.poll() is None, "La salida interrumpió la operación financiera."
            db.execute("COMMIT")
            assert process.wait(timeout=10) == 0
            result = db.execute("SELECT amount_cents FROM finance_expenses WHERE description=?",
                                ("Gasto ficticio de cierre",)).fetchall()
            assert result == [(27550,)], result
            print("OK · Finanzas termina la operación una vez antes de salir.", flush=True)
        finally:
            if db is not None:
                db.close()
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=10)
            browser.close()


if __name__ == "__main__":
    main()
