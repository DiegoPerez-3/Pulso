"""Ensayo de NSIS, carga inicial y recuperación completa con perfiles temporales de Windows."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import date, timedelta
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import tempfile
import time
import urllib.request
from urllib.parse import urlsplit
import winreg

from qa_dialogos_windows import elegir_ruta
from verificar_escritorio import ROOT, check_docker_off, close_window, create_and_edit, expect, free_port, sync_playwright, verify_reopened
from verificar_finanzas import empresa, nav, registro, cerrar


UNINSTALL = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Pulso"
IDENTIFIER = "ar.deltanube.personalworkspace"
VIEWS = (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY)
CUSTOMERS = ("Taller Bruma", "Estudio Olmo", "Casa Arrayán", "Editorial Marea", "Archivo Cobre", "Luz de Río")


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def reg_values(hive, path, view):
    try:
        with winreg.OpenKey(hive, path, access=winreg.KEY_READ | view) as key:
            return {name: value for name, value, _ in (winreg.EnumValue(key, i) for i in range(winreg.QueryInfoKey(key)[1]))}
    except FileNotFoundError:
        return None


def reg_parents(view):
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Software", access=winreg.KEY_READ | view) as key:
        return {winreg.EnumKey(key, i) for i in range(winreg.QueryInfoKey(key)[0])}


def preflight():
    """NSIS usa HKCU aun con /D; no reemplazar una instalación, un atajo o una clave previos."""
    parents = {}
    shell_paths = reg_values(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders", VIEWS[0]) or {}
    for key in ("Desktop", "Programs"):
        path = shell_paths.get(key)
        if path and (Path(os.path.expandvars(path)) / "Pulso.lnk").exists():
            raise RuntimeError(f"Ya existe un acceso directo a Pulso en {key}. Usá otra cuenta para el ensayo.")
    for view in VIEWS:
        parents[view] = reg_parents(view)
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            if reg_values(hive, UNINSTALL, view) is not None:
                raise RuntimeError("Ya existe una instalación de Pulso. Usá otra cuenta de Windows para el ensayo.")
        for key in parents[view]:
            if reg_values(winreg.HKEY_CURRENT_USER, "Software\\" + key + "\\Pulso", view) is not None:
                raise RuntimeError("Ya existe una clave de instalación de Pulso en este perfil.")
        if reg_values(winreg.HKEY_CURRENT_USER, rf"Software\Classes\AppUserModelId\{IDENTIFIER}", view) is not None:
            raise RuntimeError("Ya existe un registro de aplicación de Pulso en este perfil.")
        run = reg_values(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", view) or {}
        if any(name.lower() == "pulso" for name in run):
            raise RuntimeError("Ya existe una entrada de inicio de Pulso en este perfil.")
    existing = subprocess.check_output(["tasklist", "/FI", "IMAGENAME eq pulso.exe", "/FO", "CSV", "/NH"], text=True)
    if '"pulso.exe"' in existing.lower():
        raise RuntimeError("Hay una ventana de Pulso abierta. Usá un entorno de ensayo sin otras instancias.")
    return parents


def real_databases():
    files = []
    for base in ("APPDATA", "LOCALAPPDATA"):
        root = Path(os.environ[base]) / IDENTIFIER
        if root.is_dir():
            files += [f for f in root.glob("*.sqlite*") if f.is_file()]
    return {str(f): (f.stat().st_size, f.stat().st_mtime_ns) for f in files}


@contextmanager
def instalacion(installer, folder):
    original = real_databases()
    parents = preflight()
    target = folder / "instalacion"
    assert not target.exists() and target.parent == folder and folder.parent == Path(tempfile.gettempdir())
    # NSIS interpreta /D incluso con espacios, como último argumento sin comillas.
    subprocess.run(f'"{installer}" /S /NS /D={target}', executable=str(installer), check=True, timeout=150)
    exe = target / "pulso.exe"
    assert exe.is_file(), f"El instalador no dejó el ejecutable en {target}"
    records = [(view, reg_values(winreg.HKEY_CURRENT_USER, UNINSTALL, view)) for view in VIEWS]
    records = [(view, values) for view, values in records if values is not None]
    assert records
    for _, value in records:
        assert Path(value["InstallLocation"].strip('"')).resolve() == target
    try:
        yield exe
    finally:
        remover = target / "uninstall.exe"
        assert remover.is_file() and remover.resolve().parent == target
        subprocess.run([str(remover), "/S"], check=True, timeout=90)
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline and (exe.exists() or any(reg_values(winreg.HKEY_CURRENT_USER, UNINSTALL, v) for v in VIEWS)):
            time.sleep(.1)
        assert not exe.exists() and not any(reg_values(winreg.HKEY_CURRENT_USER, UNINSTALL, v) for v in VIEWS)
        # Tauri recuerda el último /D para futuras instalaciones, incluso tras desinstalar.
        # Quitar sólo la clave creada por este ensayo y sólo si todavía apunta a su TEMP.
        for view, item in records:
            publisher = item["Publisher"]
            key = rf"Software\{publisher}\Pulso"
            values = reg_values(winreg.HKEY_CURRENT_USER, key, view)
            if values is not None:
                assert Path(values[""]).resolve() == target
                assert set(values) <= {"", "Installer Language", "Start Menu Folder"}
                winreg.DeleteKeyEx(winreg.HKEY_CURRENT_USER, key, view)
            parent = "Software\\" + publisher
            if publisher not in parents[view] and reg_values(winreg.HKEY_CURRENT_USER, parent, view) == {}:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, parent, access=winreg.KEY_READ | view) as opened:
                    empty = winreg.QueryInfoKey(opened)[0] == 0
                if empty:
                    winreg.DeleteKeyEx(winreg.HKEY_CURRENT_USER, parent, view)
        assert real_databases() == original, "Cambió algún archivo del perfil personal durante el ensayo."


@contextmanager
def abrir(playwright, exe, folder, profile, run):
    port = free_port()
    url = f"http://127.0.0.1:{port}"
    data_dir = folder / profile / "datos"
    cache = folder / profile / "webview"
    env = dict(os.environ, WEEKORA_DATA_DIR=str(data_dir), WEEKORA_DEMO="0",
               WEBVIEW2_USER_DATA_FOLDER=str(cache), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={port}")
    inicio = time.perf_counter()
    process = subprocess.Popen([str(exe)], env=env, cwd=folder)
    page = None
    try:
        while time.perf_counter() - inicio < 35:
            if process.poll() is not None:
                raise RuntimeError(f"El ejecutable terminó antes de mostrar Inicio: {process.returncode}")
            try:
                with urllib.request.urlopen(url + "/json/version", timeout=.4):
                    break
            except OSError:
                time.sleep(.02)
        browser = playwright.chromium.connect_over_cdp(url)
        context = browser.contexts[0]
        page = context.pages[0] if context.pages else context.wait_for_event("page")
        page.set_default_timeout(10000)
        page.wait_for_url("**/tauri.localhost/**")
        externos = []
        def observar(req):
            parsed = urlsplit(req.url)
            if parsed.scheme in ("http", "https") and parsed.hostname not in ("tauri.localhost", "ipc.localhost"):
                externos.append(req.url)
        page.on("request", observar)
        page.route(re.compile(r"^https?://(?!(?:tauri|ipc)\.localhost(?:[:/]|$))", re.I), lambda route: route.abort())
        cdp = context.new_cdp_session(page)
        cdp.send("Network.enable")
        cdp.send("Network.setBlockedURLs", {"urls": ["ws://*", "wss://*", "*://localhost:*", "*://127.0.0.1:*"]})
        # Esperar datos y probar el CTA desde el primer documento, sin reload ni navegación previa.
        expect(page.get_by_role("heading", name="Pulso", level=1, exact=True)).to_be_visible()
        expect(page.get_by_role("navigation", name="Navegación principal")).to_be_visible()
        nav(page, "Proyectos")
        page.get_by_role("button", name="Nuevo proyecto", exact=True).click()
        name = page.get_by_label("Nombre del proyecto", exact=True)
        name.fill("Prueba de apertura")
        expect(name).to_have_value("Prueba de apertura")
        duracion = round((time.perf_counter() - inicio) * 1000)
        page.keyboard.press("Escape")
        yield page, process.pid, duracion
        close_window(process, page)
        assert not externos, externos
    except BaseException:
        if page and not page.is_closed():
            try:
                page.screenshot(path=folder / f"error-{run}.png", timeout=2000)
            except Exception:
                pass
        raise
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=8)


def seleccionar(page, pid, nombre, path):
    with ThreadPoolExecutor(max_workers=1) as worker:
        picker = worker.submit(elegir_ruta, pid, path)
        page.get_by_role("button", name=nombre, exact=True).click()
        picker.result(timeout=15)


def volcado(path):
    """Comparar todos los registros funcionales, no los bytes físicos ni la identidad de instalación."""
    assert path.is_file(), path
    with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("pragma integrity_check").fetchone() == ("ok",)
        assert db.execute("pragma foreign_key_check").fetchall() == []
        names = [r[0] for r in db.execute("select name from sqlite_schema where type='table' order by name")]
        content = {}
        for name in names:
            if name.startswith("sqlite_") or name in ("workspace_identity", "weekora_backup_manifest"):
                continue
            assert re.fullmatch("[a-zA-Z_][a-zA-Z_0-9]*", name), name
            if name == "workspace":
                content[name] = json.loads(db.execute("select document from workspace where id=1").fetchone()[0])
            else:
                content[name] = sorted(db.execute(f'select * from "{name}"').fetchall(), key=repr)
        return content


def ajustes(page):
    page.get_by_role("button", name="Mi perfil", exact=True).click()
    page.get_by_role("dialog", name="Mi perfil").get_by_role("button", name="Datos y copias", exact=True).click()
    dialog = page.get_by_role("dialog", name="Datos y copias")
    expect(dialog).to_be_visible()
    return dialog


def totales(section):
    fields = {"Gastos": 400_000, "Ingresos": 325_000, "Reintegrado": 325_000, "Por recuperar": 75_000}
    for label, expected in fields.items():
        value = section.get_by_text(label, exact=True).locator("xpath=following-sibling::dd[1]").inner_text()
        assert int(re.sub(r"\D", "", value)) == expected, (label, value)


def vacio(page, path):
    if not page.get_by_role("dialog").count():
        nav(page, "Proyectos")
        expect(page.get_by_role("heading", name="Proyectos", level=1)).to_be_visible()
        expect(page.locator(".project-line")).to_have_count(0)
        nav(page, "Inicio")
    content = volcado(path)
    assert not content["workspace"]["projects"]
    for table in ("finance_customers", "finance_incomes", "finance_expenses", "finance_initial_import"):
        assert not content[table], table


def importar(page, folder, path):
    dialog = ajustes(page)
    expect(dialog.get_by_role("link", name="Descargar Excel de ejemplo")).to_have_attribute("href", "/ejemplo-carga-inicial.xlsx")
    dialog.locator("input[type=file]").set_input_files(ROOT / "public" / "ejemplo-carga-inicial.xlsx")
    expect(dialog.get_by_text(re.compile(r"6 gastos y 6 registros de ingresos"))).to_be_visible()
    expect(dialog.get_by_role("table", name="Gastos de la planilla").locator("tbody tr")).to_have_count(6)
    totales(dialog.locator(".data-metrics"))
    # Probar una corrección manual, incluyendo un mes inválido antes de la confirmación.
    expected = {}
    for customer in CUSTOMERS:
        group = dialog.get_by_role("group", name=customer, exact=True)
        covered = group.get_by_label("Pagado hasta · " + customer).input_value()
        due = group.get_by_label("Próximo cobro · " + customer)
        value = due.input_value()
        assert value[:7] > covered
        if customer == "Taller Bruma":
            due.fill(covered + "-12")
            dialog.get_by_role("button", name="Revisar confirmación").click()
            expect(dialog.get_by_role("alert")).to_contain_text("Taller Bruma")
            value = value[:8] + ("14" if value[-2:] != "14" else "15")
            due.fill(value)
        expected[customer] = [covered, value]
    page.screenshot(path=folder / "revision-importacion.png")
    dialog.get_by_role("button", name="Revisar confirmación").click()
    apply = dialog.get_by_role("button", name="Confirmar carga inicial", exact=True)
    expect(apply).to_be_disabled()
    assert not volcado(path)["finance_incomes"]
    dialog.get_by_role("checkbox", name="Confirmo los períodos y los totales de la carga inicial").check()
    apply.click()
    expect(dialog.get_by_text(re.compile("Historial inicial importado"))).to_be_visible()
    totales(dialog.locator(".data-metrics"))
    expect(dialog.get_by_role("button", name="Elegir archivo Excel")).to_have_count(0)
    cerrar(dialog, page)
    return expected


def revisar_cuentas(page, path, expected):
    assert empresa(page, date.today())["saldo"] == 7_500_000
    expect(page.get_by_text(re.compile(r"175\.000.*sin desglose mensual"))).to_be_visible()
    with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("select expense_cents,income_cents,recovered_cents,remaining_cents from finance_initial_import").fetchall() == [
            (40_000_000, 32_500_000, 32_500_000, 7_500_000)]
        assert db.execute("select count(*),sum(amount_cents) from finance_incomes").fetchone() == (6, 32_500_000)
        assert db.execute("select count(*),sum(amount_cents) from finance_expenses").fetchone() == (6, 40_000_000)
        joined = """from finance_initial_incomes o join finance_incomes i on o.income_id=i.id
                    join finance_customers c on c.id=i.customer_id"""
        months = db.execute("select c.name,o.paid_through,o.next_due_date " + joined).fetchall()
        assert {name: [covered, due] for name, covered, due in months} == expected
        for name, _, due in months:
            assert db.execute("""select min(due_date) from finance_installments s join finance_customers c
                              on c.id=s.customer_id where c.name=? and s.income_id is null""", (name,)).fetchone() == (due,)
        unknown = db.execute("select c.name,i.amount_cents " + joined + " where date_precision='accumulated' order by c.name").fetchall()
        assert unknown == [("Casa Arrayán", 7_500_000), ("Editorial Marea", 10_000_000)]
        pairs = db.execute("""select c.name, count(s.id), count(distinct s.income_id) from finance_installments s
            join finance_customers c on c.id=s.customer_id where c.name in ('Taller Bruma','Estudio Olmo')
            and s.income_id is not null group by c.name order by c.name""").fetchall()
        assert pairs == [("Estudio Olmo", 2, 1), ("Taller Bruma", 2, 1)]
        by_month = db.execute("""select substr(i.paid_on,1,7),
                              sum(case when o.date_precision='effective' then i.amount_cents else 0 end) """
                              + joined + " group by 1").fetchall()
    for month, amount in by_month:
        assert empresa(page, date.fromisoformat(month + "-01"))["ingresos"] == amount
    customer = registro(page, "Clientes", "Taller Bruma")
    expect(customer.get_by_text("Primer pago", exact=True)).to_be_visible()
    expect(customer.get_by_text("Período confirmado al cargar", exact=True)).to_be_visible()
    cerrar(customer, page)


def esperar_archivo(path, changed=None):
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        if path.is_file() and (changed is None or path.stat().st_mtime_ns != changed):
            return
        time.sleep(.05)
    raise AssertionError(f"No se publicó la copia esperada en {path}")


def recorrido(playwright, exe, folder, report):
    source = folder / "origen" / "datos" / "workspace.sqlite3"
    destination = folder / "destino" / "datos" / "workspace.sqlite3"
    backup_folder = folder / "copias"
    backup_folder.mkdir()
    backup = backup_folder / "pulso-backup.sqlite3"
    timings = report["inicioUtilizableMs"] = {}
    with abrir(playwright, exe, folder, "origen", "origen") as (page, pid, duration):
        timings["origenNuevo"] = duration
        vacio(page, source)
        expected = importar(page, folder, source)
        revisar_cuentas(page, source, expected)
        nav(page, "Inicio")
        create_and_edit(page)
        dlg = ajustes(page)
        seleccionar(page, pid, "Elegir carpeta", backup_folder)
        expect(dlg.get_by_text(re.compile("Carpeta de copias actualizada"))).to_be_visible()
        guardar = dlg.get_by_role("button", name="Crear copia ahora")
        guardar.click()
        expect(dlg.get_by_text(re.compile("Copia guardada y verificada"))).to_be_visible()
        esperar_archivo(backup)
        original_hash = sha256(backup)
        with backup.open("rb"):
            guardar.click()
            expect(dlg.get_by_role("alert")).to_be_visible()
            assert sha256(backup) == original_hash, "Se alteró la copia previa al fallar el reemplazo"
        guardar.click()
        expect(dlg.get_by_text(re.compile("Copia guardada y verificada"))).to_be_visible()
        assert list(backup_folder.iterdir()) == [backup]
        assert volcado(source) == volcado(backup)
        cerrar(dlg, page)
    timestamp = backup.stat().st_mtime_ns
    with abrir(playwright, exe, folder, "origen", "origen-mismo-dia") as (page, _, duration):
        timings["origenMismoDia"] = duration
        verify_reopened(page)
        assert backup.stat().st_mtime_ns == timestamp
    # Simular que la app estuvo cerrada ayer, sin tocar el reloj de Windows.
    prefs = source.with_name("backup-preferences.sqlite3")
    with sqlite3.connect(prefs) as db:
        assert db.execute("select last_day from backup_settings").fetchone() == (date.today().isoformat(),)
        db.execute("update backup_settings set last_day=? where id=1", ((date.today() - timedelta(days=1)).isoformat(),))
    with abrir(playwright, exe, folder, "origen", "origen-pendiente") as (page, _, duration):
        timings["origenCopiaPendiente"] = duration
        esperar_archivo(backup, timestamp)
        with sqlite3.connect(prefs) as db:
            assert db.execute("select last_day from backup_settings").fetchone() == (date.today().isoformat(),)
    assert volcado(source) == volcado(backup)
    with abrir(playwright, exe, folder, "destino", "restauracion") as (page, pid, duration):
        timings["destinoNuevo"] = duration
        vacio(page, destination)
        dlg = ajustes(page)
        seleccionar(page, pid, "Restaurar copia", backup)
        preview = dlg.get_by_role("region", name="Restauración de copia")
        for label, number in (("Proyectos", 1), ("Clientes", 6), ("Gastos", 6), ("Ingresos", 6)):
            expect(preview.get_by_text(label, exact=True).locator("xpath=following-sibling::dd[1]")).to_have_text(str(number))
        assert not volcado(destination)["finance_incomes"]
        preview.get_by_role("button", name="Cancelar").click()
        vacio(page, destination)
        seleccionar(page, pid, "Restaurar copia", backup)
        confirm = dlg.get_by_role("button", name="Confirmar restauración")
        expect(confirm).to_be_disabled()
        dlg.get_by_role("checkbox", name="Entiendo que se reemplazarán los datos de esta instalación").check()
        page.screenshot(path=folder / "confirmacion-restauracion.png")
        confirm.click()
        expect(page.get_by_role("heading", name="Pulso", exact=True)).to_be_visible()
        verify_reopened(page)
        revisar_cuentas(page, destination, expected)
        dlg = ajustes(page)
        expect(dlg.get_by_text("Sin configurar", exact=True)).to_be_visible()
        expect(dlg.get_by_text(re.compile("Historial inicial importado"))).to_be_visible()
        totales(dlg.locator(".data-metrics"))
        cerrar(dlg, page)
    with abrir(playwright, exe, folder, "destino", "restaurado-reabierto") as (page, _, duration):
        timings["destinoRestauradoReabierto"] = duration
        verify_reopened(page)
        revisar_cuentas(page, destination, expected)
        page.screenshot(path=folder / "destino-restaurado.png")
    original = volcado(source)
    restored = volcado(destination)
    assert original == volcado(backup) == restored, [name for name in original if original[name] != restored.get(name)]
    report.update({"carpeta": str(folder), "copiaSHA256": sha256(backup),
                   "tablasComparadas": list(original), "periodosConfirmados": expected,
                   "totalesCentavos": {"gastos": 40_000_000, "ingresos": 32_500_000, "reintegro": 32_500_000, "pendiente": 7_500_000}})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--instalador", type=Path, help="Ruta del instalador NSIS de Windows")
    parser.add_argument("--permitir-docker-activo", action="store_true", help="Sólo para una pasada preliminar")
    args = parser.parse_args()
    if args.instalador:
        installer = args.instalador.resolve(strict=True)
    else:
        candidates = list((ROOT / "src-tauri/target/release/bundle/nsis").glob("*-setup.exe"))
        if len(candidates) != 1:
            parser.error("Indicá --instalador y la ruta del instalador de Pulso.")
        installer = candidates[0].resolve(strict=True)
    folder = Path(tempfile.mkdtemp(prefix="weekora-instalador-")).resolve()
    print(f"Evidencia en {folder}", flush=True)
    report = {"fecha": date.today().isoformat(), "instalador": installer.name, "instaladorSHA256": sha256(installer),
              "motorAntes": check_docker_off(not args.permitir_docker_activo)}
    try:
        with instalacion(installer, folder) as exe, sync_playwright() as playwright:
            report["exeInstaladoSHA256"] = sha256(exe)
            print("NSIS instalado. Inicio del recorrido.", flush=True)
            recorrido(playwright, exe, folder, report)
        report["motorDespues"] = check_docker_off(not args.permitir_docker_activo)
        report["resultado"] = "aprobado"
    finally:
        (folder / "resultado.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
