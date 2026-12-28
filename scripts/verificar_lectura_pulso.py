"""Prueba del chat en el ejecutable personal con un perfil temporal y conversaciones ficticias."""
from pathlib import Path
import sqlite3
import sys
import tempfile

from playwright.sync_api import sync_playwright, expect
from verificar_pulso_windows import invoke, start


def run(exe):
    folder = Path(tempfile.mkdtemp(prefix="pulso-lectura-ficticia-"))
    with sync_playwright() as browser_driver:
        process, browser, page, compact, _ = start(browser_driver, exe, folder)
        try:
            profile = folder / "no-debe-crearse"  # WEEKORA_DATA_DIR en el ejecutable personal
            journal = profile / "assistant/conversation.sqlite3"
            assert journal.is_file()
            snapshot = invoke(page, "pulso_api", action="snapshot", args={})
            owner = snapshot["owner"]
            rows = []
            for i in range(34):
                run_id = f"consulta-{i}"
                rows.extend([(owner,run_id,"user",f"Consulta ficticia {i}",""),
                    (owner,run_id,"tool","Buscar en la bandeja","read"),
                    (owner,run_id,"assistant","Encontré estos correos de ejemplo.\n\n" +
                     "\n".join(f"- **Correo {n}** con el resumen del pedido {i}." for n in range(1,7)),"done")])
            with sqlite3.connect(journal) as db:
                db.executemany("insert into messages(owner,run,role,body,status) values(?,?,?,?,?)", rows)
            for theme, motion in [("orbital","no-preference"),("mineral","reduce")]:
                with sqlite3.connect(profile/"workspace.sqlite3") as db:
                    db.execute("update workspace set document=json_set(document,'$.theme',?) where id=1",(theme,))
                page.set_viewport_size({"width":1920,"height":1004})
                page.emulate_media(reduced_motion=motion)
                page.reload()
                box = page.get_by_role("region", name="Mensajes recientes")
                home = page.locator(".pa-home")
                pet = page.locator(".pulse-hardware-button")
                prompt = page.get_by_role("textbox", name="Mensaje a Pulso")
                resume = page.get_by_role("button", name="Retomar charla")
                expect(resume).to_be_visible()
                expect(box).to_have_count(0)
                expect(home).to_have_attribute("data-engaged","false")
                prompt.fill("Borrador de prueba")
                initial = pet.bounding_box()["height"]
                assert home.get_attribute("data-engaged") == "false"
                # El envío y la recuperación por teclado abren el historial.
                if theme=="orbital":
                    prompt.fill("Recordá que estamos probando el historial ficticio.")
                    prompt.press("Enter")
                else:
                    resume.press("Enter")
                    expect(box.get_by_text("Consulta ficticia 33",exact=True)).to_be_visible()
                    expect(prompt).to_have_value("Borrador de prueba")
                expect(home).to_have_attribute("data-engaged","true")
                page.wait_for_timeout(420)
                height = box.bounding_box()["height"]
                assert height >= 335,height
                assert pet.bounding_box()["height"] < initial
                assert prompt.bounding_box()["y"] > box.bounding_box()["y"]
                if motion=="reduce":
                    assert home.locator(".pl-stage").evaluate("el=>getComputedStyle(el).transitionDuration")=="0s"
                msg=box.locator('[data-role=user]').last
                assert msg.evaluate("el=>el.offsetWidth <= el.parentElement.clientWidth*.78+1 && getComputedStyle(el).marginLeft!=='0px'")
                assert msg.get_attribute("aria-label")=="Vos"
                expect(box.locator('[data-role=assistant]').last).to_have_attribute("aria-label","Pulso")
                box.hover()
                page.mouse.wheel(0,-310)
                jump=page.get_by_role("button",name="Volver al último mensaje")
                expect(jump).to_be_visible()
                # Subir al inicio carga la página siguiente y mantiene anclada la primera fila visible.
                first=box.locator('[data-feedback-entry]').first
                first_id=first.get_attribute("data-feedback-entry")
                box.focus()
                box.press("Home")
                page.wait_for_function("(id)=>+document.querySelector('.pa-home [data-feedback-entry]').dataset.feedbackEntry < +id",arg=first_id)
                old=box.locator(f'[data-feedback-entry="{first_id}"]')
                assert old.bounding_box() and abs(old.bounding_box()["y"]-box.bounding_box()["y"])<70
                # Una llegada desde otra ventana conserva el lugar, incluso al refrescar el historial.
                offset=box.evaluate("el=>el.scrollTop")
                incoming = f"llegó un nuevo mensaje ficticio en {theme}."
                invoke(compact,"pulso_start",text=f"Recordá que {incoming}",attachments=[],expectedOwner=owner)
                expect(box.get_by_text(f"Lo voy a recordar: {incoming}",exact=True)).to_be_attached()
                assert abs(box.evaluate("el=>el.scrollTop")-offset)<3
                jump.click()
                expect(jump).to_have_count(0)
                assert box.evaluate("e=>e.scrollHeight-e.clientHeight-e.scrollTop<3")
                for width, window_height in [(1360,760),(800,480)]:
                    page.set_viewport_size({"width":width,"height":window_height})
                    page.wait_for_timeout(420)
                    assert prompt.bounding_box()["y"]+prompt.bounding_box()["height"] <= window_height
                    assert box.bounding_box()["height"]>=64
                print(f"{theme}, {motion}: conversación de {height:.0f} px", flush=True)
            print("OK · WebView2, envío, relectura, paginación, llegada concurrente, foco y ventana baja.")
        finally:
            process.terminate()
            process.wait(timeout=12)
            browser.close()


if __name__=="__main__":
    run(Path(sys.argv[1]).resolve(strict=True))
