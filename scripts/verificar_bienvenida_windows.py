"""Probar la primera apertura real, solo con Pulso Pruebas y SQLite descartable."""
from contextlib import contextmanager, closing, suppress
from pathlib import Path
import ctypes
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import time

from playwright.sync_api import Error as PlaywrightError, sync_playwright, expect
from verificar_pulso_windows import start, invoke, user32, windows, wait_for


@contextmanager
def opened(engine, folder, welcome=True, *, scale=None):
    folder.mkdir(exist_ok=True)
    before = time.monotonic()
    process, browser, page, *_ = start(engine, executable, folder, welcome=welcome, scale=scale)
    try:
        print(f"Arranque {time.monotonic()-before:.2f} s", flush=True)
        page.demo_pid = process.pid
        yield page
        try:
            invoke(page, "quit_weekora")
        except PlaywrightError:
            # WebView2 can close before the reply reaches the automation channel.
            if process.wait(timeout=12) != 0:
                raise
        else:
            exit_code = process.wait(timeout=12)
            assert exit_code == 0
    except BaseException:
        if process.poll() is None:
            with suppress(PlaywrightError):
                page.screenshot(path=str(folder / "error.png"))
            process.terminate()
            process.wait(timeout=10)
        raise
    finally:
        browser.close()
        assert not (folder / "no-debe-crearse").exists()


def click(page, label):
    page.get_by_role("button", name=label, exact=True).click()


def tasks(page):
    ws = json.loads(invoke(page, "load_workspace", today="2026-12-26"))
    return [t["text"] for c in ws["checklists"] for t in c["loose"]]


def walkthrough(engine, path):
    with opened(engine, path) as p:
        assert invoke(p, "read_profile")["welcome"] == "pending"
        assert invoke(p, "profile_assistance") == {"assistant": False, "agents": False}
        p.get_by_placeholder("Tu nombre").fill("Marina")
        click(p, "Continuar")
        p.get_by_role("radio", name="Profesional", exact=False).click()
        click(p, "Continuar")
        expect(p.get_by_role("switch", name="Clientes")).to_be_checked()
        p.get_by_role("switch", name="Agentes locales").click()
        click(p, "Continuar")
        p.get_by_label("Primera tarea").fill("Preparar material")
        assert tasks(p) == []
    with opened(engine, path) as p:
        field = p.get_by_label("Primera tarea")
        expect(field).to_have_value("Preparar material")
        # Force only the machine-local settings write to fail, after SQLite commits.
        blocked = path / "datos" / "pulso-windows.tmp"
        blocked.mkdir()
        field.press("Enter")
        expect(p.get_by_role("heading", name="Tu espacio ya se guardó")).to_be_visible()
        assert tasks(p) == ["Preparar material"]
        assert not invoke(p, "profile_assistance")["agents"]
        blocked.rmdir()
        click(p, "Reintentar")
        expect(p.locator(".floating-nav-pill")).to_be_visible()
        profile = invoke(p, "read_profile")
        assert profile["welcome"] == "completed" and profile["options"]["name"] == "Marina"
        assert invoke(p, "profile_assistance") == {"assistant": False, "agents": True}
        assert tasks(p) == ["Preparar material"]
        invoke(p, "backup_status")
        with closing(sqlite3.connect(path / "datos" / "backup-preferences.sqlite3")) as db:
            db.execute("UPDATE backup_settings SET folder=? WHERE id=1", (str(path),))
            db.commit()
        invoke(p, "run_backup", today="2026-12-26", force=True)
    with opened(engine, path, False) as p:
        assert tasks(p) == ["Preparar material"]
        assert invoke(p, "read_profile") == profile
        assert p.evaluate("localStorage.getItem('pulso.welcome-draft.v1')") is None


def choose(page, source=None):
    # Only address the demo process's own Windows file picker.
    click(page, "Restaurar una copia")
    hwnd = wait_for(lambda: windows(page.demo_pid).get("Restaurar copia de Pulso"), "Falta el selector de la demo.")
    if source is None:
        user32.PostMessageW(hwnd, 0x0010, 0, 0)
        wait_for(lambda: not user32.IsWindowVisible(hwnd), "No se cerró el selector.")
        return
    def edit():
        container = user32.FindWindowExW(hwnd, 0, "ComboBoxEx32", None)
        combo = user32.FindWindowExW(container, 0, "ComboBox", None) if container else None
        return user32.FindWindowExW(combo, 0, "Edit", None) if combo else None
    field = wait_for(edit, "Falta nombre de archivo.")
    ok = wait_for(lambda: user32.GetDlgItem(hwnd, 1), "Falta Abrir.")
    wait_for(lambda: user32.IsWindowVisible(field) and user32.IsWindowEnabled(ok), "Selector ocupado.")
    # Allow the shell to populate the directory before setting the file name.
    time.sleep(.45)
    assert user32.SendMessageW(field, 0x000C, 0, ctypes.c_wchar_p(str(source)))
    user32.PostMessageW(ok, 0x00F5, 0, 0)
    wait_for(lambda: not user32.IsWindowVisible(hwnd), "El selector quedó abierto.")


def recovery(engine, path, source, expected="completed"):
    with opened(engine, path) as p:
        old = invoke(p, "read_profile")["generation"]
        p.get_by_placeholder("Tu nombre").fill("Pendiente")
        choose(p)
        invalid = path / "invalida.sqlite3"
        invalid.write_bytes(b"Copia de prueba no valida")
        choose(p, invalid)
        expect(p.get_by_role("heading", name="No se pudo abrir la copia")).to_be_visible()
        click(p, "Volver")
        expect(p.get_by_placeholder("Tu nombre")).to_have_value("Pendiente")
        assert invoke(p, "read_profile")["generation"] == old
        choose(p, source)
        expect(p.get_by_role("button", name="Confirmar restauración")).to_be_disabled()
        p.get_by_role("checkbox").check()
        click(p, "Confirmar restauración")
        expect(p.locator(".floating-nav-pill")).to_be_visible()
        assert tasks(p) == ["Preparar material"]
        profile = invoke(p, "read_profile")
        assert profile["generation"] != old and profile["welcome"] == expected
        assert not invoke(p, "profile_assistance")["agents"]


def upgrade(engine, path, source):
    # Reproduce the previous stage's schema in a private copy, including a
    # pending profile with saved choices and a non-empty workspace.
    old = path / "anterior.sqlite3"
    shutil.copyfile(source, old)
    with closing(sqlite3.connect(old)) as db:
        db.execute("ALTER TABLE workspace_profile DROP COLUMN welcome_id")
        db.execute("UPDATE workspace_profile SET welcome='pending'")
        db.commit()
    recovery(engine, path / "anterior", old, "skipped")
    # The same migration must also skip the flow in an old empty workspace.
    empty = path / "vacio"
    with opened(engine, empty) as p:
        original = invoke(p, "read_profile")
    with closing(sqlite3.connect(empty / "datos" / "workspace.sqlite3")) as db:
        db.execute("ALTER TABLE workspace_profile DROP COLUMN welcome_id")
        db.commit()
    with opened(engine, empty, False) as p:
        assert invoke(p, "read_profile") == dict(original, welcome="skipped", revision=original["revision"]+1)
        assert tasks(p) == []


def empty_states(engine, path):
    with opened(engine, path) as p:
        click(p, "Continuar")
        click(p, "Continuar")
        finance = p.get_by_role("switch", name="Finanzas", exact=True)
        expect(finance).not_to_be_checked()
        finance.click()
        click(p, "Continuar")
        click(p, "Ir a Inicio")
        nav = p.locator(".floating-nav-pill")
        click(nav, "Proyectos")
        expect(p.get_by_text("Tu primer proyecto", exact=True)).to_be_visible()
        # Inspect capabilities only. Never start a browser, file picker, download or microphone.
        assert not invoke(p, "voice_status")["settings"]["enabled"]
        before = invoke(p, "pulso_api", action="integrationSummary", args={})
        assert not before["signedIn"] and not before["folders"]
        assert set(before) == {"signedIn", "planEnabled", "folders", "google"}
        assert all(not i["connected"] for i in before["google"]["items"])
        assert not invoke(p, "pulso_api", action="cancelAuthorization", args={"attempt":"obsolete"})
        p.locator(".floating-profile-button").click()
        click(p.locator(".floating-profile-panel"), "Personalización")
        dialog = p.get_by_role("dialog", name="Ajustes de Pulso")
        click(dialog, "Integraciones")
        expect(dialog.locator(".ih-entry")).to_have_count(5)
        for key in ("chat", "google", "folders", "voice", "agents", "privacy"):
            row = dialog.locator(f'[data-subpage="{key}"]')
            row.click()
            expect(dialog.get_by_role("button",name="Volver a Integraciones")).to_be_visible()
            expect(dialog.locator(".ps-page")).not_to_be_empty()
            p.keyboard.press("Escape")
            expect(row).to_be_focused()
        click(dialog, "Listo")
        assert invoke(p, "pulso_api", action="integrationSummary", args={}) == before
        assert invoke(p, "profile_assistance") == {"assistant":False,"agents":False}
        print("Integraciones · estados, foco y permisos iniciales en Pulso Pruebas", flush=True)
        click(p, "Nuevo grupo")
        p.keyboard.press("Escape")
        click(nav, "Agenda")
        click(p, "Lista")
        expect(p.locator(".due-list .ev-state h2")).to_contain_text("sin eventos")
        click(nav, "Finanzas")
        click(p, "Informes")
        expect(p.get_by_text("Todavía no hay actividad para informar")).to_be_visible()
        click(p, "Ver movimientos")
        expect(p.get_by_label("Buscar movimientos")).to_be_visible()
        click(nav, "Checklists")
        expect(p.get_by_text("Tu primera checklist", exact=True)).to_be_visible()
        click(p, "Anotar una tarea")
        field = p.get_by_placeholder("¿Qué tenés que hacer?")
        field.fill("Cancelar esta tarea")
        p.keyboard.press("Escape")
        expect(field).not_to_be_visible()
        assert tasks(p) == []
        click(p, "Anotar una tarea")
        field.fill("Preparar las llaves")
        click(p.locator(".palette-capture"), "Guardar")
        expect(p.locator(".save-feedback")).to_be_visible()
        assert tasks(p) == ["Preparar las llaves"]
    with opened(engine, path, False) as p:
        click(p.locator(".floating-nav-pill"), "Checklists")
        field = p.get_by_label("Buscar checklist")
        field.fill("Vacaciones")
        click(p, "Limpiar búsqueda")
        expect(field).to_be_focused()
        expect(field).to_have_value("")
        assert tasks(p) == ["Preparar las llaves"]
    print("OK · Estados vacíos, cancelación, tarea única, reinicio y foco.", flush=True)


def timer(engine, path, skip):
    with opened(engine, path) as p:
        before = time.monotonic()
        if skip:
            click(p, "Omitir")
            field = p.get_by_role("textbox", name="Tarea rápida")
        else:
            for _ in range(3):
                click(p, "Continuar")
            field = p.get_by_label("Primera tarea")
        field.fill("Organizar la semana")
        field.press("Enter")
        expect(p.locator(".save-feedback")).to_be_visible()
        elapsed = time.monotonic() - before
        print(f"{'Omitir' if skip else 'Completar'} hasta confirmación {elapsed:.2f} s", flush=True)
        assert elapsed < 60
    with opened(engine, path, False) as p:
        assert invoke(p, "read_profile")["welcome"] == ("skipped" if skip else "completed")
        assert tasks(p) == ["Organizar la semana"]
        p.locator(".ph-resume").get_by_text("Bandeja de entrada", exact=True).click()
        expect(p.get_by_text("Organizar la semana", exact=True).or_(p.locator('textarea').filter(has_text="Organizar la semana")).first).to_be_visible()


if __name__ == "__main__":
    executable = Path(sys.argv[1]).resolve(strict=True)
    if executable.name != "pulso-pruebas.exe":
        raise RuntimeError("Usá exclusivamente Pulso Pruebas.")
    root = Path(tempfile.mkdtemp(prefix="pulso-bienvenida-"))
    print(root, flush=True)
    os.environ["PULSO_DEMO_NEW_PROFILE"] = "1"
    with sync_playwright() as engine:
        empty_states(engine, root / "estados")
        walkthrough(engine, root / "borrador")
        recovery(engine, root / "copia", root / "borrador" / "pulso-backup.sqlite3")
        upgrade(engine, root, root / "borrador" / "pulso-backup.sqlite3")
        timer(engine, root / "completa", False)
        timer(engine, root / "omitida", True)
    print("OK · Bienvenida, preferencias, reanudación, tarea y copia real en SQLite aislado.")
