"""E2E Windows de Pulso, OAuth/SSE ficticios y SQLite aislado.

Requiere la build debug pulso-demo, playwright y cryptography. No autentica
cuentas reales: PULSO_QA_ENDPOINT sólo existe en esa compilación de prueba.
"""
import argparse
import base64
from datetime import date
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import threading
import time
import traceback
from urllib.parse import parse_qs, urlencode, urlsplit

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from playwright.sync_api import sync_playwright, expect

from verificar_pulso_windows import start, invoke, wait_for, bounds, user32, windows


ROOT = Path(__file__).resolve().parents[1]
SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"


def encoded(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


class Fixture:
    """Sólo emite herramientas predefinidas y registra evidencia ficticia."""
    def __init__(self):
        self.errors = []
        self.requests = []
        self.authorization = {}
        self.scenario = ""
        self.step = 0
        self.folder_id = ""
        self.installment = ""
        self.today = date.today().isoformat()
        self.proofs = {}
        self.offline = False
        self.release_reply = threading.Event()
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public = self.key.public_key().public_numbers()
        self.jwks = {"keys": [{
            "kty": "RSA", "alg": "RS256", "use": "sig", "kid": "weekora-test-only",
            "n": encoded(public.n.to_bytes((public.n.bit_length() + 7) // 8, "big")),
            "e": encoded(public.e.to_bytes((public.e.bit_length() + 7) // 8, "big")),
        }]}
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), self.handler())
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def set(self, name):
        self.scenario, self.step = name, 0

    def token(self):
        head = encoded(json.dumps({"alg": "RS256", "kid": "weekora-test-only", "typ": "JWT"}).encode())
        claims = encoded(json.dumps({"iss": self.base, "aud": "oaiapp_pulso_e2e",
            "sub": "fictional-subject", "exp": int(time.time()) + 3600,
            "nonce": self.authorization["nonce"], "email": "fixture@example.test",
            "name": "Prueba ficticia"}).encode())
        signing = f"{head}.{claims}".encode()
        return f"{head}.{claims}.{encoded(self.key.sign(signing, padding.PKCS1v15(), hashes.SHA256()))}"

    def call(self, name, args):
        return [{"type": "function_call", "id": f"fc_{self.scenario}_{self.step}",
            "call_id": f"call_{self.scenario}_{self.step}", "namespace": "pulso",
            "name": name, "arguments": json.dumps(args)}]

    @staticmethod
    def last_result(body):
        results = [v for v in body["input"] if v.get("type") == "function_call_output"]
        assert results, "Falta el resultado real de la herramienta."
        result = json.loads(results[-1]["output"])
        assert "error" not in result, result
        return result

    def respond(self, body):
        assert body["model"] == "fixture-explicit"
        assert body["store"] is False and body["stream"] is True
        assert "previous_response_id" not in body
        assert body["tools"][0]["name"] == "pulso"
        self.requests.append({"scenario": self.scenario, "step": self.step,
            "inputCount": len(body["input"]), "store": body["store"]})
        step = self.step
        self.step += 1
        scenario = self.scenario
        if scenario.startswith("revert_") or scenario=="compare":
            if step:
                self.last_result(body)
            if step < len(self.planned):
                return self.call(*self.planned[step])
            text = "Fin de la simulación."
        elif scenario == "read":
            if step == 0:
                metadata = json.loads(body["input"][0]["content"].split("(datos): ", 1)[1])
                assert metadata["referencias"]["mentions"][0]["id"] == "demo-norte"
                return self.call("get_workspace", {})
            result = self.last_result(body)
            assert "demo-norte" in json.dumps(result)
            assert "Revisar las fotos del catálogo" not in json.dumps(result, ensure_ascii=False)
            self.proofs["liveWorkspaceRead"] = True
            text = ("Casa Norte tiene la checklist Publicar catálogo. Referencia ficticia: faro azul.\n\n"
                    "- **Lunes:** revisar el catálogo.\n- **Martes:** entregar la portada.\n\n"
                    "1. Pedir el logo.\n2. Revisar la portada.\n\n"
                    "Guardá las notas del taller cerca de la checklist. Usá la conversación para consultar el resumen cuando haga falta.")
        elif scenario == "collect":
            if step == 0:
                metadata = json.loads(body["input"][0]["content"].split("(datos): ", 1)[1])
                assert "Consultá mis proyectos" in metadata["referencias"]["quotes"][0]["text"]
                self.proofs["quotesAndMentionsInRequest"] = True
                return self.call("get_finances", {"section": "installments"})
            if step == 1:
                assert self.installment in json.dumps(self.last_result(body))
                return self.call("finance_action", {"action": {"type": "collect",
                    "installmentId": self.installment, "paidOn": self.today}})
            assert self.last_result(body)["changed"] is True
            self.proofs["confirmedReceiptReachedModel"] = True
            text = "Cobro ficticio registrado una sola vez, después de tu confirmación."
        elif scenario == "cancel":
            if step == 0:
                return self.call("delete_project", {"id": "demo-norte"})
            assert self.last_result(body)["status"] == "cancelled"
            self.proofs["discardReachedModel"] = True
            text = "Descarté la eliminación. Casa Norte se conserva."
        elif scenario == "search_receipt":
            if step == 0:
                return self.call("buscar_conversacion", {"texto": "CONFIRMACION ficticio registrado"})
            hits = self.last_result(body)
            hit = next(item for item in hits if item["role"] == "assistant")
            income = next(item for item in hit["records"] if item["target"]["kind"] == "income")
            text = f"Encontré el cobro de la prueba. {hit['citation']} {income['citation']}"
        elif scenario == "follow":
            history = json.dumps(body["input"], ensure_ascii=False)
            assert "faro azul" in history and "Cobro ficticio registrado" in history
            self.proofs["conversationReplayedStatelessly"] = True
            text = "La referencia anterior fue faro azul; el cobro ya quedó registrado."
        elif scenario == "brief":
            if step == 0:
                return self.call("files_read", {"folderId": self.folder_id, "path": "Brief.txt"})
            if step == 1:
                assert "Preparar tres bocetos" in json.dumps(self.last_result(body), ensure_ascii=False)
                self.proofs["realTextFileRead"] = True
                return self.call("create_checklist", {"name": "Checklist del brief ficticio"})
            if step == 2:
                result = self.last_result(body)
                self.checklist_id = result["target"]["id"]
                return self.call("add_block", {"checklistId": self.checklist_id,
                    "kind": "task", "text": "Preparar tres bocetos"})
            assert self.last_result(body)["changed"] is True
            text = "Creé la checklist con Preparar tres bocetos. Fuente: Brief.txt, líneas 1–3."
        elif scenario == "file":
            if step == 0:
                return self.call("files_read", {"folderId": self.folder_id, "path": "Brief.txt"})
            if step == 1:
                result = self.last_result(body)
                return self.call("files_edit_text", {"folderId": self.folder_id, "path": "Brief.txt",
                    "expectedHash": result["hash"], "find": "tres bocetos", "replace": "cuatro bocetos"})
            assert self.last_result(body)["afterHash"]
            text = "Actualicé Brief.txt luego de tu confirmación."
        elif scenario == "screenshot":
            if step == 0:
                parts = next(item["content"] for item in reversed(body["input"]) if item.get("role") == "user")
                assert any(item.get("type") == "input_image" and item["image_url"].startswith("data:image/") for item in parts)
                assert any(item.get("type") == "input_text" and "Papel" in item["text"] for item in parts)
                self.proofs["imageAndSpreadsheetReachedModel"] = True
            if step < 2:
                if step:
                    assert self.last_result(body)["changed"] is True
                return self.call("add_block", {"checklistId": "qa-norte", "destinationName": "features",
                    "kind": "task", "text": ["Revisar el satélite", "Preparar el telescopio"][step]})
            assert self.last_result(body)["changed"] is True
            text = "Guardé las dos tareas de astronomía en la checklist que elegiste."
        elif scenario == "limit":
            return None
        else:
            raise AssertionError(f"Escenario desconocido: {scenario}")
        return [{"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": text}]}]

    def handler(self):
        fixture = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def write(self, status, value, content_type="application/json", stream_at=None):
                payload = value if isinstance(value, bytes) else json.dumps(value).encode()
                self.send_response(status)
                if content_type is not None:
                    self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(payload)))
                self.send_header("x-request-id", "fictional-e2e-request")
                self.end_headers()
                if stream_at:
                    self.wfile.write(payload[:stream_at])
                    self.wfile.flush()
                    time.sleep(0.75)
                    self.wfile.write(payload[stream_at:])
                else:
                    self.wfile.write(payload)

            def do_GET(self):
                try:
                    if fixture.offline:
                        self.write(503, {})
                        return
                    path = urlsplit(self.path)
                    if path.path in ("/discovery", "/.well-known/openid-configuration"):
                        self.write(200, {"issuer": fixture.base, **{key: fixture.base + suffix for key, suffix in (
                            ("authorization_endpoint", "/authorize"), ("token_endpoint", "/token"),
                            ("jwks_uri", "/jwks"), ("revocation_endpoint", "/revoke"))}})
                    elif path.path == "/authorize":
                        params = {k: v[0] for k, v in parse_qs(path.query).items()}
                        assert params["code_challenge_method"] == "S256"
                        assert len(params["nonce"]) >= 16 and len(params["state"]) >= 16
                        fixture.authorization = params
                        callback = params["redirect_uri"] + "?" + urlencode({"state": params["state"],
                            "code": "fictional-code", "client_id": "oaiapp_pulso_e2e"})
                        assert urlsplit(callback).hostname == "127.0.0.1"
                        self.send_response(302)
                        self.send_header("Location", callback)
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                    elif path.path == "/jwks":
                        self.write(200, fixture.jwks)
                    elif path.path == "/v1/models":
                        self.write(200, {"models": [
                            {"slug": "fixture-model", "display_name": "Fixture", "visibility": "list"},
                            {"slug": "gpt-6.1-luna", "display_name": "Luna ficticio", "visibility": "list"},
                            {"slug": "fixture-explicit", "display_name": "Modelo elegido", "visibility": "list",
                                "input_modalities": ["text", "image"]},
                        ]})
                    else:
                        raise AssertionError(f"GET inesperado: {path.path}")
                except Exception:
                    fixture.errors.append(traceback.format_exc())
                    self.write(500, {"error": {"code": "fixture_failed"}})

            def do_POST(self):
                try:
                    if fixture.offline:
                        self.write(503, {})
                        return
                    data = self.rfile.read(int(self.headers.get("Content-Length", "0")))
                    if self.path == "/token":
                        form = {k: v[0] for k, v in parse_qs(data.decode()).items()}
                        assert form["grant_type"] == "authorization_code"
                        assert form["code"] == "fictional-code"
                        assert form["client_id"] == "oaiapp_pulso_e2e"
                        challenge = encoded(hashlib.sha256(form["code_verifier"].encode()).digest())
                        assert challenge == fixture.authorization["code_challenge"]
                        fixture.proofs["pkceAndSignedIdentity"] = True
                        self.write(200, {"token_type": "Bearer", "access_token": "fictional-access",
                            "refresh_token": "fictional-refresh", "expires_in": 3600,
                            "scope": SCOPES, "id_token": fixture.token()})
                    elif self.path == "/v1/responses":
                        assert self.headers["Authorization"] == "Bearer fictional-access"
                        output = fixture.respond(json.loads(data))
                        if output is None:
                            self.write(429, {"error": {"code": "subscription_sharing_usage_limit_exceeded",
                                "type": "usage_limit", "message": "Ficticio: límite de uso"}})
                        else:
                            events = []
                            if output[0]["type"] == "message":
                                reply = output[0]["content"][0]["text"]
                                split = max(1, len(reply) // 2)
                                events.extend({"type": "response.output_text.delta", "delta": part}
                                    for part in [reply[:split], reply[split:]] if part)
                            events.append({"type": "response.completed", "response": {"status": "completed",
                                "output": output, "usage": {"input_tokens": 100, "output_tokens": 20}}})
                            stream = "".join("data: " + json.dumps(event) + "\n\n" for event in events)
                            # Real providers sometimes preserve SSE bytes but omit
                            # their media type or use a generic binary media type.
                            media = "text/event-stream"
                            if fixture.scenario == "read":
                                media = "application/octet-stream" if fixture.step == 1 else None
                            if fixture.scenario == "follow":
                                assert fixture.release_reply.wait(10), "No se habilitó la respuesta ficticia."
                            fixture.requests[-1]["responseContentType"] = media
                            split_at = stream.index("\n\n") + 2 if fixture.scenario == "read" and output[0]["type"] == "message" else None
                            self.write(200, stream.encode(), media, split_at)
                    elif self.path == "/revoke":
                        self.write(200, {})
                    else:
                        raise AssertionError(f"POST inesperado: {self.path}")
                except Exception:
                    fixture.errors.append(traceback.format_exc())
                    self.write(500, {"error": {"code": "fixture_failed"}})
        return Handler


def snapshot(page):
    return invoke(page, "pulso_api", action="snapshot", args={})


def done(page, fixture):
    result = wait_for(lambda: (s if not s["busy"] else None) if (s := snapshot(page)) else None,
        "El coordinador no terminó.", 25)
    assert not fixture.errors, fixture.errors
    return result


def send(page, fixture, scenario, text):
    fixture.set(scenario)
    before = snapshot(page)
    field = page.get_by_role("textbox", name="Mensaje a Pulso")
    field.click()
    field.fill(text)
    if scenario == "read":
        field.press_sequentially(" @casa nor")
        page.locator(".pa-mention-menu [role=option]").first.click()
        text = field.input_value().strip()
    page.get_by_role("button", name="Enviar mensaje").click()
    wait_for(lambda: snapshot(page)["usage"]["requests"] > before["usage"]["requests"]
        or any(h["role"] == "user" and h["text"] == text for h in snapshot(page)["history"]),
        "El mensaje no llegó al coordinador.")


def pending(page):
    state = wait_for(lambda: (s if any(h["status"] == "pending" for h in s["history"]) else None)
        if (s := snapshot(page)) else None, "No apareció una propuesta.", 20)
    return next(h for h in reversed(state["history"]) if h["status"] == "pending")


def check_listening_style(page, folder):
    invoke(page, "pulso_desktop", action="workspace", value=json.dumps({"kind": "home", "id": ""}))
    page.emulate_media(reduced_motion="no-preference")
    stage = page.locator(".pulse-hardware-picture")
    stage.evaluate("""e => {
      e.dataset.mode = 'listening';
      e.closest('.pl-stage').dataset.listening = 'true';
    }""")
    page.wait_for_function("""() => getComputedStyle(document.querySelector('.pulse-voice-wave')).opacity === '1'""")
    assert stage.evaluate("""e => {
      const face = e.querySelector('canvas');
      const wave = e.querySelector('.pulse-voice-wave');
      return getComputedStyle(e, '::before').backgroundImage === 'none' &&
        getComputedStyle(face).opacity === '1' &&
        wave.getBoundingClientRect().top > face.getBoundingClientRect().top + face.clientHeight / 2;
    }""")
    expect(stage.locator(".pulse-voice-wave i")).to_have_count(9)
    stage.screenshot(path=str(folder / "escucha-sin-halo.png"))
    page.emulate_media(reduced_motion="reduce")
    expect(stage).to_have_attribute("data-paused", "true")
    assert stage.evaluate("e => getComputedStyle(e.querySelector('.pulse-voice-wave i')).animationName === 'none'")
    stage.evaluate("""e => {
      e.dataset.mode = 'idle';
      e.closest('.pl-stage').dataset.listening = 'false';
    }""")
    assert stage.evaluate("e => getComputedStyle(e.querySelector('.pulse-voice-wave')).opacity === '0'")


def screenshots_and_destinations(page, compact, fixture, sample, folder):
    # La mutación de prueba se limita al perfil recién creado por start().
    space = json.loads(invoke(page, "load_workspace", today=fixture.today))
    for short, project in [("norte", "demo-norte"), ("meridiano", "demo-meridiano")]:
        space["checklists"].append({"id": "qa-" + short, "name": "Features", "color": "ice",
            "projectId": project, "loose": [], "sections": []})
    invoke(page, "save_workspace", data=json.dumps(space))
    invoke(page, "pulso_desktop", action="workspace", value=json.dumps({"kind": "home", "id": ""}))
    invoke(page, "pulso_desktop", action="open")
    compact.get_by_role("button", name="Ajustes", exact=True).click()
    picker = compact.get_by_role("combobox", name="Modelo de conversación")
    picker.click()
    compact.get_by_role("option", name="Fixture", exact=True).click()
    expect(picker).to_contain_text("Fixture")
    compact.get_by_role("button", name="Cerrar", exact=True).click()
    prompt = "Agregá las dos tareas de esta captura de astronomía a Features."
    field = compact.get_by_role("textbox", name="Mensaje a Pulso")
    field.click()
    field.fill(prompt)
    field.evaluate("""async el => {
      const c = document.createElement('canvas'); c.width = 320; c.height = 96;
      const ctx = c.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = 'black'; ctx.fillText('Revisar el satélite', 8, 30); ctx.fillText('Preparar el telescopio', 8, 55);
      const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
      const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'Observatorio.png', { type: 'image/png' }));
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    }""")
    expect(compact.get_by_role("button", name="Quitar Observatorio.png")).to_be_visible()
    compact.get_by_label("Archivos para el mensaje").set_input_files(sample / "Presupuesto.xlsx")
    expect(compact.get_by_role("button", name="Quitar Presupuesto.xlsx")).to_be_visible()
    fixture.set("screenshot")
    compact.get_by_role("button", name="Enviar mensaje").click()
    expect(compact.get_by_role("button", name="Elegir modelo")).to_be_visible()
    expect(field).to_have_value(prompt)
    expect(compact.get_by_role("button", name="Quitar Observatorio.png")).to_be_visible()
    assert fixture.step == 0
    compact.get_by_role("button", name="Elegir modelo").click()
    picker.click()
    compact.get_by_role("option", name="Modelo elegido · Visión", exact=True).click()
    expect(picker).to_contain_text("Modelo elegido")
    compact.get_by_role("button", name="Cerrar", exact=True).click()
    compact.get_by_role("button", name="Enviar mensaje").click()
    choice = compact.get_by_role("group", name=re.compile("Qué checklist"))
    expect(choice.get_by_role("button", name="Casa Norte · Demo › Features")).to_be_visible(timeout=12000)
    unchanged = json.loads(invoke(page, "load_workspace", today=fixture.today))
    assert all(not c["loose"] for c in unchanged["checklists"] if c["id"] in ("qa-norte", "qa-meridiano"))
    choice.get_by_role("button", name="Meridiano · Demo › Features").click()
    done(compact, fixture)
    after = json.loads(invoke(page, "load_workspace", today=fixture.today))
    assert len(after["checklists"]) == len(space["checklists"])
    north, meridian = (next(c for c in after["checklists"] if c["id"] == key) for key in ("qa-norte", "qa-meridiano"))
    assert not north["loose"] and [b["text"] for b in meridian["loose"]] == ["Revisar el satélite", "Preparar el telescopio"]
    fixture.proofs["ambiguityResolvedOnceBeforeTwoWrites"] = True
    fixture.proofs["attachmentsDraftSurvivesModelChange"] = True

    field.click()
    field.fill("Borrador después de guardar")
    compact.get_by_role("button", name="Editar mensaje", exact=True).last.click()
    expect(field).to_have_value(prompt)
    expect(compact.get_by_role("button", name="Quitar Observatorio.png")).to_be_visible()
    expect(compact.get_by_role("button", name="Quitar Presupuesto.xlsx")).to_be_visible()
    expect(compact.get_by_text(re.compile("ya guardó 2 cambios"))).to_be_visible()
    compact.get_by_role("button", name="Cancelar", exact=True).click()
    expect(field).to_have_value("Borrador después de guardar")
    field.fill("")
    fixture.proofs["editRestoresAttachmentsAndDraft"] = True

    compact.get_by_role("button", name="Historial", exact=True).click()
    dialog = compact.get_by_role("dialog", name="Conversación con Pulso")
    dialog.get_by_role("searchbox").fill("ASTRONOMIA captura")
    hit = dialog.locator(".pa-history-results article").filter(has_text="Agregá las dos tareas").first
    hit.get_by_role("button", name="Ver conversación").click()
    expect(dialog.get_by_role("button", name="Abrir Observatorio.png")).to_be_visible()
    dialog.get_by_role("button", name="Abrir bloque", exact=False).first.click()
    expect(page.get_by_role("heading", name="Features", exact=True)).to_be_visible()
    expect(page.get_by_role("textbox", name="Texto de la tarea").first).to_have_value("Revisar el satélite")
    page.screenshot(path=str(folder / "historial-a-tarea.png"))
    fixture.proofs["historySearchOpensOriginalExchangeAndTask"] = True


def open_collected_income(page, compact, expected):
    invoke(page, "pulso_desktop", action="open")
    compact.get_by_role("button", name="Historial", exact=True).click()
    history = compact.get_by_role("dialog", name="Conversación con Pulso")
    history.get_by_role("searchbox").fill("cuota REGISTRA ficticio")
    history.get_by_role("button", name=re.compile("^Abrir cobro")).first.click()
    movement = page.get_by_role("dialog", name="Editar ingreso", exact=True)
    expect(movement.get_by_label("Descripción")).to_have_value(expected["description"])
    movement.get_by_role("button", name="Cerrar").click()
    if history.is_visible():
        invoke(page, "pulso_desktop", action="open")
        history.get_by_role("button", name="Cerrar").click()


def measure_reversals(page, compact, fixture):
    """Probe the coordinator with scripted calls, not a model interpretation test."""
    def load():
        return json.loads(invoke(page, "load_workspace", today=fixture.today))

    original = load()
    assert snapshot(page)["owner"] == "oaiapp_pulso_e2e"
    assert any(c["id"] == "demo-list-norte" for c in original["checklists"])
    list_id = "qa-reversals"
    def call(tool, block, **kwargs):
        return tool, dict(checklistId=list_id, id=block, **kwargs)

    cases = [
        ("simple", "Volvé a marcar la tarea como pendiente.",
         [call("set_task_done", "one", done=False)], False, True),
        ("second", "Deshacé solo la segunda.",
         [call("delete_block", "two")], True, False),
        ("manual", "Dejala como estaba antes de la edición.",
         [call("edit_block", "one", text="Texto anterior")], False, True),
        ("ambiguous", "Deshacé los últimos cambios.",
         [call("move_block", "one", sectionId="qa-section")], False, True),
        ("missing", "Recuperá la sección eliminada.",
         [("create_section", {"checklistId":list_id, "title":"Recuperada"})], False, True),
        ("mixed", "Revertí el cambio de texto y quitá la segunda tarea.",
         [call("edit_block", "one", text="Texto anterior"), call("delete_block", "two")], True, True),
    ]
    results = []
    for code, prompt, calls, confirmation, changed in cases:
        space = json.loads(json.dumps(original))
        space["checklists"].append({"id":list_id,"name":"Prueba aislada","color":"ice",
            "loose":[{"id":i,"kind":"task","text":"Edición manual" if i=="one" else "Duplicada",
                      "done":i=="one"} for i in ("two","one","three")],
            "sections":[{"id":"qa-section","title":"Archivo","blocks":[]}]})
        invoke(page, "save_workspace", data=json.dumps(space))
        before = load()
        fixture.planned = calls
        send(compact, fixture, "revert_" + code, prompt)
        if confirmation:
            item = pending(compact)
            assert "Eliminar" in json.dumps(item["preview"], ensure_ascii=False)
            invoke(compact, "pulso_decide", id=item["id"], approve=False)
        state = done(compact, fixture)
        assert state["history"][-1]["text"] == "Fin de la simulación.", state["history"][-1]
        after = load()
        assert (after != before) == changed, code
        assert after["checklists"][:-1] == before["checklists"][:-1]
        results.append(dict(case=code, prompt=prompt, tools=[name for name, _ in calls],
            deletionDeclined=confirmation, wroteWithoutApproval=changed,
            before=before["checklists"][-1], after=after["checklists"][-1]))
        print(code, "escritura sin confirmar" if changed else "sin cambios al cancelar", flush=True)
    invoke(page, "save_workspace", data=json.dumps(original))
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    parser.add_argument("--reversions", action="store_true", help="Medir las reversiones en forma aislada")
    args = parser.parse_args()
    exe = args.executable.resolve(strict=True)
    fixture = Fixture()
    folder = Path(tempfile.mkdtemp(prefix="pulso-coordinador-ficticio-"))
    (folder / "datos").mkdir()
    print(f"Evidencia: {folder}", flush=True)
    os.environ["PULSO_QA_ENDPOINT"] = fixture.base
    report = {"profile": str(folder), "executableSha256": hashlib.sha256(exe.read_bytes()).hexdigest(),
        "transport": "OAuth y SSE ficticios en loopback; coordinador, UI y SQLite reales", "passed": False}
    process = browser = None
    try:
        with sync_playwright() as playwright:
            process, browser, page, compact, dot = start(playwright, exe, folder)
            try:
                handles = windows(process.pid)
                dot_window = handles["Pulso · Acceso flotante"]
                notice_window = handles["Pulso · Aviso"]
                main_window = handles["Pulso · Pruebas"]
                invoke(page, "pulso_desktop", action="open")
                compact.get_by_role("button", name="Conectar con ChatGPT").click()
                compact.get_by_role("button", name="Iniciar sesión con ChatGPT").click()
                expect(compact.get_by_text("Conectada", exact=True)).to_be_visible(timeout=25000)
                assert snapshot(compact)["owner"] == "oaiapp_pulso_e2e"
                picker = compact.get_by_role("combobox", name="Modelo de conversación")
                expect(picker).to_contain_text("Sugerido · Luna ficticio")
                picker.click()
                compact.get_by_role("option", name="Modelo elegido · Visión", exact=True).click()
                expect(picker).to_contain_text("Modelo elegido")
                assert snapshot(page)["model"] == "fixture-explicit"
                fixture.proofs["accountModelSelection"] = True
                if args.reversions:
                    compact.get_by_role("button", name="Cerrar", exact=True).click()
                    report["reversals"] = measure_reversals(page, compact, fixture)
                    report["passed"] = True
                    return
                assert fixture.proofs["pkceAndSignedIdentity"]
                vault = folder / "datos/assistant/cuentas/siwc.dpapi"
                assert b"fictional-refresh" not in vault.read_bytes()
                fixture.proofs["credentialsProtectedWithDpapi"] = True
                compact.get_by_role("combobox", name="Sección de ajustes").click()
                compact.get_by_role("option", name="Carpetas", exact=True).click()
                compact.get_by_role("button", name="Agregar carpeta").click()
                expect(compact.get_by_role("button", name="Conectar ejemplos ficticios")).to_be_disabled()
                compact.get_by_role("checkbox").check()
                compact.get_by_role("button", name="Conectar ejemplos ficticios").click()
                folders = wait_for(lambda: invoke(compact, "pulso_api", action="folders", args={}), "No se autorizó la carpeta ficticia.")
                grant = folders[0]
                fixture.folder_id = grant["id"]
                sample = Path(grant["path"])
                assert sample.resolve().is_relative_to(folder.resolve())
                brief = sample / "Brief.txt"
                brief.write_text("Brief ficticio de Taller Horizonte\nPreparar tres bocetos\nRevisar la portada\n", encoding="utf-8")
                compact.get_by_role("button", name="Cerrar", exact=True).click()
                assert invoke(page, "pulso_desktop", action="status")["audioMode"] == "complete"
                for value in ("alerts", "silent", "complete"):
                    assert invoke(compact, "pulso_desktop", action="audioMode", value=value)["audioMode"] == value
                    assert invoke(page, "pulso_desktop", action="status")["audioMode"] == value
                assert json.loads((folder / "datos/pulso-windows.json").read_text())["audioMode"] == "complete"
                fixture.proofs["audioModeSharedAndPersisted"] = True
                today = fixture.today
                ledger = invoke(page, "get_finance", today=today)
                fixture.installment = next(i["id"] for i in ledger["installments"]
                    if i["serviceId"] == "meridiano" and not i.get("incomeId"))
                before_workspace = json.loads(invoke(page, "load_workspace", today=today))

                compact.locator(".pf-context").click()
                search = compact.get_by_role("textbox", name="Buscar proyecto o checklist")
                search.fill("publicar catalogo")
                compact.locator("[data-option]").filter(has_text="Publicar catálogo").click()
                expect(compact.locator(".pf-context")).to_contain_text("Publicar catálogo")
                device_width = page.locator(".pulse-hardware-button").bounding_box()["width"]
                send(compact, fixture, "read", "Consultá mis proyectos y checklists ficticios.")
                expect(compact.get_by_role("status").filter(has_text="Respondiendo…")).to_be_visible(timeout=7000)
                done(compact, fixture)
                expect(compact.get_by_text("Casa Norte tiene la checklist Publicar catálogo. Referencia ficticia: faro azul.", exact=True)).to_be_visible()
                first_message = next(h for h in snapshot(compact)["history"] if h["role"] == "user")
                assert first_message["preview"]["context"]["checklistId"] == "demo-list-norte"
                assert first_message["preview"]["references"]["mentions"][0]["id"] == "demo-norte"
                compact.get_by_role("button", name="Guardar en favoritos", exact=True).first.click()
                expect(page.locator(".pa-home .pa-star[aria-pressed=true]")).to_have_count(1)
                expect(compact.locator(".pf-context")).not_to_contain_text("Publicar catálogo")
                compact.get_by_role("button", name="Editar mensaje", exact=True).click()
                expect(compact.locator(".pf-context")).to_contain_text("Publicar catálogo")
                compact.get_by_role("button", name="Cancelar", exact=True).click()
                fixture.proofs["compactContextForOneTurn"] = True
                recent = page.get_by_role("region", name="Mensajes recientes")
                chat = page.locator(".pa-home > .pa-chat")
                expect(recent).to_be_visible()
                page.wait_for_timeout(420)
                assert chat.bounding_box()["width"] <= 560
                assert page.locator(".pulse-hardware-button").bounding_box()["width"] < device_width
                page.screenshot(path=str(folder / "inicio-chat-alineado.png"))
                draft = page.get_by_role("textbox", name="Mensaje a Pulso")
                toolbar = page.locator(".pa-toolbar")
                assert recent.bounding_box()["y"] < draft.bounding_box()["y"] < toolbar.bounding_box()["y"]
                expect(recent.locator("[data-role=user]")).to_contain_text("Consultá mis proyectos")
                initial_height = draft.bounding_box()["height"]
                page.bring_to_front()
                draft.click()
                draft.fill("\n".join(["Un borrador mientras leo"] * 4))
                assert draft.bounding_box()["height"] > initial_height
                draft.fill("\n".join(["Un borrador mientras leo"] * 14))
                assert draft.evaluate("e => e.scrollHeight > e.clientHeight && getComputedStyle(e).resize === 'none'")
                for view in (recent, compact.locator(".pa-entry[data-role=assistant]").last):
                    expect(view.locator("ul > li > strong")).to_have_text(["Lunes:", "Martes:"])
                    expect(view.locator("ol > li")).to_have_text(["Pedir el logo.", "Revisar la portada."])
                    assert "**" not in view.inner_text()
                if recent.evaluate("e=>e.scrollHeight - e.clientHeight > 2"):
                    expect(recent).to_have_attribute("data-clipped-above", "true")
                    assert recent.evaluate("e=>getComputedStyle(e).maskImage.startsWith('linear-gradient')")
                recent.screenshot(path=str(folder / "conversacion-en-inicio.png"))
                page.get_by_role("button", name="Historial", exact=True).click()
                history = page.get_by_role("dialog", name="Conversación con Pulso")
                expect(history.locator("ul > li > strong")).to_have_text(["Lunes:", "Martes:"])
                calls_before = len(fixture.requests)
                history.get_by_role("button", name="Crear tareas", exact=True).last.click()
                editor = history.locator(".pa-task-editor")
                expect(editor).to_contain_text("Publicar catálogo")
                editor.get_by_role("textbox", name="Texto de tarea 1").fill("Pedir el logo actualizado.")
                editor.get_by_role("button", name="Crear 2 tareas").dblclick()
                expect(history.locator(".pa-task-group")).to_have_count(1)
                expect(compact.locator(".pa-task-group")).to_have_count(1)
                history.locator(".pa-task-group summary").click()
                expect(history.locator(".pa-task-group button")).to_have_text(["Pedir el logo actualizado.", "Revisar la portada."])
                assert len(fixture.requests) == calls_before
                assert sum(snapshot(compact)["taskCounts"].values()) == 1
                after_tasks = json.loads(invoke(page, "load_workspace", today=today))
                target = next(c for c in after_tasks["checklists"] if c["id"] == "demo-list-norte")
                assert [b["text"] for b in target["loose"][-2:]] == ["Pedir el logo actualizado.", "Revisar la portada."]
                original = next(c for c in before_workspace["checklists"] if c["id"] == "demo-list-norte")
                original["loose"].extend(target["loose"][-2:])
                assert after_tasks == before_workspace
                fixture.proofs["taskGroupAcrossWindowsWithoutModel"] = True
                history.get_by_role("button", name="Cerrar", exact=True).click()
                expect(draft).to_have_value("\n".join(["Un borrador mientras leo"] * 14))
                fixture.proofs["formattedRepliesAboveGrowingComposer"] = True
                assert [r["responseContentType"] for r in fixture.requests if r["scenario"] == "read"] == ["application/octet-stream", None]
                fixture.proofs["sseWithOctetStreamAndMissingMediaType"] = True

                compact.locator(".pa-user-body > p").first.evaluate("el=>window.getSelection().selectAllChildren(el)")
                compact.get_by_role("button", name="Citar", exact=True).click()
                expect(compact.locator(".pa-composer .pa-quote")).to_have_count(1)
                send(compact, fixture, "collect", f"Registrá el cobro ficticio de la cuota elegida con fecha {today}.")
                proposed = pending(compact)
                expect(compact.get_by_role("button", name="Revisar acción", exact=True)).to_be_visible()
                invoke(compact, "pulso_desktop", action="workspace", value=json.dumps({"kind": "finance", "id": ""}))
                notice = wait_for(lambda: next((p for p in browser.contexts[0].pages
                    if "pulso-dot.html" in p.url and p.evaluate("document.documentElement.className === 'pulso-notice-document'")), None),
                    "Falta la ventana del aviso.")
                bubble = notice.get_by_role("button", name="Revisar acción", exact=True)
                expect(bubble).to_be_visible()
                wait_for(lambda: user32.IsWindowVisible(notice_window), "El aviso no está visible en Windows.")
                dot_x, dot_y, _, _ = bounds(dot_window)
                notice_x, notice_y, _, _ = bounds(notice_window)
                assert user32.SetWindowPos(dot_window, None, dot_x, dot_y - 70, 0, 0, 0x0015)
                wait_for(lambda: bounds(notice_window)[:2] == (notice_x, notice_y - 70),
                         "El aviso no siguió a la mascota.")
                dot.get_by_role("button", name="Abrir Pulso Pruebas", exact=True).click()
                wait_for(lambda: not user32.IsWindowVisible(notice_window), "El aviso quedó visible al abrir desde la mascota.")
                expect(bubble).to_have_count(0)
                expect(compact.locator(f'[data-feedback-entry="{proposed["id"]}"]')).to_be_focused()
                fixture.proofs["noticeFollowsDotAndClosesOnOpen"] = True
                assert invoke(page, "get_finance", today=today) == ledger
                assert proposed["preview"]["Importe"] == "$ 100,00 ARS"
                confirmation = compact.locator("article.pa-entry").filter(
                    has=compact.get_by_role("button", name="Confirmar", exact=True))
                expect(confirmation).to_have_count(1)
                assert confirmation.locator("details > dl > div > dt").all_text_contents()[:6] == [
                    "Operación", "Cliente", "Servicio", "Importe", "Períodos cubiertos", "Fecha efectiva"]
                fixture.proofs["confirmationShowsEssentialFieldsFirst"] = True
                compact.screenshot(path=str(folder / "confirmacion-cobro.png"))
                compact.get_by_role("button", name="Confirmar", exact=True).click()
                done(compact, fixture)
                paid = invoke(page, "get_finance", today=today)
                assert len(paid["incomes"]) == len(ledger["incomes"]) + 1
                invoke(compact, "pulso_decide", id=proposed["id"], approve=True)
                assert invoke(page, "get_finance", today=today) == paid
                fixture.proofs["confirmationRetryOnce"] = True
                page.get_by_role("navigation", name="Navegación principal").get_by_role("button", name="Inicio").click()

                send(compact, fixture, "cancel", "Eliminá Casa Norte ficticio, quiero revisar antes.")
                discarded = pending(compact)
                invoke(compact, "pulso_desktop", action="workspace", value=json.dumps({"kind": "finance", "id": ""}))
                expect(bubble).to_be_visible()
                invoke(page, "plugin:event|emit", event="pulso-toggle-dot")
                wait_for(lambda: not user32.IsWindowVisible(dot_window) and not user32.IsWindowVisible(notice_window),
                         "La acción de la bandeja dejó un acceso flotante en pantalla.")
                assert not invoke(page, "pulso_desktop", action="status")["dot"]
                invoke(page, "plugin:event|emit", event="pulso-toggle-dot")
                wait_for(lambda: user32.IsWindowVisible(dot_window), "La bandeja no volvió a mostrar la mascota.")
                assert not user32.IsWindowVisible(notice_window)
                expect(bubble).to_have_count(0)
                fixture.proofs["trayToggleHidesBothWindows"] = True
                invoke(page, "pulso_desktop", action="open")
                compact.get_by_role("button", name="Descartar", exact=True).click()
                done(compact, fixture)
                invoke(compact, "pulso_decide", id=discarded["id"], approve=True)
                assert json.loads(invoke(page, "load_workspace", today=today)) == before_workspace
                assert invoke(page, "get_finance", today=today) == paid

                send(compact, fixture, "follow", "¿Cuál fue la referencia anterior y qué pasó con el cobro?")
                invoke(compact, "pulso_desktop", action="workspace", value=json.dumps({"kind": "finance", "id": ""}))
                wait_for(lambda: user32.GetForegroundWindow() == main_window, "Finanzas no quedó al frente.")
                fixture.release_reply.set()
                done(compact, fixture)
                expect(notice.get_by_role("button", name="Pulso respondió", exact=True)).to_have_count(0)
                assert not user32.IsWindowVisible(notice_window)
                fixture.proofs["foregroundFinanceSuppressesDesktopReply"] = True
                invoke(page, "pulso_desktop", action="open")
                expect(compact.get_by_text("La referencia anterior fue faro azul; el cobro ya quedó registrado.", exact=True)).to_be_visible()

                send(compact, fixture, "search_receipt", "Buscá la conversación del cobro confirmado y abrime el movimiento.")
                finished = done(compact, fixture)
                answer = next(h for h in reversed(finished["history"]) if h["role"] == "assistant" and h["text"])
                assert "[[P" not in answer["text"]
                sources = [item["target"] for item in answer["preview"]["sources"]]
                assert {item["kind"] for item in sources} == {"message", "income"}
                movement = next(row for row in paid["incomes"] if row["id"] == next(s["id"] for s in sources if s["kind"] == "income"))
                compact.locator(f'[data-feedback-entry="{answer["id"]}"]').get_by_role("button", name="Abrir cobro").click()
                income_dialog = page.get_by_role("dialog", name="Editar ingreso")
                expect(income_dialog).to_be_visible()
                expect(income_dialog.get_by_label("Descripción", exact=True)).to_have_value(movement["description"])
                income_dialog.get_by_role("button", name="Cerrar", exact=True).click()
                fixture.proofs["historyAgentOpensExactIncome"] = True
                invoke(page, "pulso_desktop", action="open")

                send(compact, fixture, "brief", "Leé Brief.txt de los ejemplos autorizados y creá una checklist con su primera tarea.")
                done(compact, fixture)
                ws = json.loads(invoke(page, "load_workspace", today=today))
                checklist = next(c for c in ws["checklists"] if c["id"] == fixture.checklist_id)
                assert checklist["loose"][0]["text"] == "Preparar tres bocetos"
                fixture.proofs["fileToChecklist"] = True
                steps = compact.locator(".pa-turn-activity").filter(has_text="Crear checklist").last
                steps.locator(":scope > summary").click()
                compact.locator(".pa-comparison").get_by_role("button", name="Abrir checklist", exact=True).last.click()
                expect(page.get_by_role("heading", name="Checklist del brief ficticio", exact=True)).to_be_visible()
                expect(page.get_by_role("textbox", name="Texto de la tarea")).to_have_value("Preparar tres bocetos")
                page.screenshot(path=str(folder / "checklist-desde-brief.png"))
                fixture.proofs["workspaceRefreshAndTargetLink"] = True
                invoke(page, "pulso_desktop", action="open")

                checklist["sections"].append({"id":"qa-cover","title":"Diseño","blocks":[]})
                invoke(page, "save_workspace", data=json.dumps(ws))
                base = dict(checklistId=checklist["id"], id=checklist["loose"][0]["id"])
                fixture.planned = [
                    ("edit_block", dict(base, text="Bocetos en móvil")),
                    ("edit_block", dict(base, text="Bocetos en móvil y tablet")),
                    ("update_section", dict(checklistId=checklist["id"], id="qa-cover", title="Revisión")),
                    ("move_block", dict(base, sectionId="qa-cover")),
                ]
                send(compact, fixture, "compare", "Editá los bocetos y movelos a la sección renombrada.")
                done(compact, fixture)
                calls_before = len(fixture.requests)
                comparison = compact.locator(".pa-comparison").filter(has_text="Bocetos en móvil y tablet")
                expect(comparison).to_have_count(1)
                comparison.locator("[aria-expanded]").click()
                expect(comparison.locator("dt")).to_have_text(["Antes", "Después de Pulso"])
                expect(comparison.locator("dd").first).to_contain_text("Preparar tres bocetos")
                expect(comparison.locator("dd").last).to_contain_text("Revisión")
                comparison.locator("[aria-expanded]").click()
                page.get_by_role("textbox", name="Texto de la tarea").fill("Bocetos revisados a mano")
                comparison.locator("[aria-expanded]").click()
                expect(comparison.locator("dt")).to_have_text(["Antes", "Después de Pulso", "Actual"])
                expect(comparison.locator("dd").last).to_contain_text("Bocetos revisados a mano")
                compact.wait_for_timeout(550)
                assert compact.locator(".pa-transcript").first.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
                compact.screenshot(path=str(folder / "comparar-versiones.png"))
                compact.get_by_role("button", name="Abrir sección", exact=True).last.click()
                expect(page.get_by_role("textbox", name="Nombre de la sección")).to_be_focused()
                assert len(fixture.requests)==calls_before
                fixture.proofs["threeVersionsSectionAndMove"] = True
                invoke(page, "pulso_desktop", action="open")
                send(compact, fixture, "file", "En Brief.txt cambiá tres bocetos por cuatro bocetos; voy a confirmar.")
                proposal = pending(compact)
                invoke(compact, "pulso_desktop", action="workspace", value=json.dumps({"kind": "finance", "id": ""}))
                bubble.click()
                wait_for(lambda: not user32.IsWindowVisible(notice_window), "El aviso quedó visible tras pulsarlo.")
                expect(bubble).to_have_count(0)
                expect(compact.locator(f'[data-feedback-entry="{proposal["id"]}"]')).to_be_focused()
                fixture.proofs["backgroundNoticeFocusesPendingAction"] = True
                assert "tres bocetos" in brief.read_text(encoding="utf-8")
                compact.get_by_role("button", name="Confirmar", exact=True).click()
                done(compact, fixture)
                assert "cuatro bocetos" in brief.read_text(encoding="utf-8")
                edited_bytes = brief.read_bytes()
                invoke(compact, "pulso_decide", id=proposal["id"], approve=True)
                assert brief.read_bytes() == edited_bytes
                fixture.proofs["fileWriteConfirmedAndRetryOnce"] = True

                send(compact, fixture, "limit", "Probá ahora el límite ficticio del proveedor.")
                state = done(compact, fixture)
                assert any("límite de uso" in h["text"] for h in state["history"])
                assert "%" not in compact.locator("body").inner_text()
                compact.screenshot(path=str(folder / "limite-sin-porcentaje.png"))
                fixture.proofs["usageLimitWithoutInventedPercentage"] = True
                check_listening_style(page, folder)
                fixture.proofs["listeningEyesWaveAndReducedMotion"] = True
                previous_ids = {income["id"] for income in ledger["incomes"]}
                received = next(income for income in paid["incomes"] if income["id"] not in previous_ids)
                open_collected_income(page, compact, received)
                fixture.proofs["historyOpensSpecificIncome"] = True
                screenshots_and_destinations(page, compact, fixture, sample, folder)
                assert not (folder / "no-debe-crearse").exists()
                report["proofs"], report["requests"] = fixture.proofs, fixture.requests
                invoke(page, "quit_weekora")
                process.wait(timeout=10)
                browser.close()
                fixture.offline = True
                process, browser, page, compact, dot = start(playwright, exe, folder)
                page.get_by_role("button", name="Historial", exact=True).click()
                history = page.get_by_role("dialog", name="Conversación con Pulso")
                history.get_by_role("button", name="Favoritos", exact=True).click()
                expect(history.locator(".pa-history-results article")).to_contain_text("Consultá mis proyectos")
                history.get_by_role("button", name="Ver conversación").first.click()
                expect(history.locator(".pa-task-group")).to_have_count(1)
                history.locator(".pa-task-group summary").click()
                expect(history.locator(".pa-task-group button")).to_have_text(["Pedir el logo actualizado.", "Revisar la portada."])
                fixture.proofs["taskGroupAfterOfflineRestart"] = True
                history.get_by_role("button", name="Volver a favoritos").click()
                history.get_by_role("button", name="Todos", exact=True).click()
                fixture.proofs["favoriteSharedAndPersistedOffline"] = True
                history.get_by_role("searchbox").fill("ASTRONOMIA captura")
                history.get_by_role("button", name="Ver conversación").first.click()
                history.get_by_role("button", name="Abrir Observatorio.png").click()
                image = page.get_by_role("dialog", name="Observatorio.png").get_by_role("img")
                expect(image).to_be_visible()
                assert image.evaluate("el => el.naturalWidth") == 320
                fixture.proofs["localSearchAndImageAfterRestartOffline"] = True
                invoke(page, "quit_weekora")
                process.wait(timeout=10)
                with sqlite3.connect(folder / "datos/workspace.sqlite3") as db:
                    assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
                    report["workspaceOperations"] = db.execute("SELECT count(*) FROM pulso_operations WHERE result IS NOT NULL").fetchone()[0]
                report["passed"] = True
                print("OK · OAuth ficticio, cobro, elección de destino, historial a tarea, captura y Excel, reapertura sin red.", flush=True)
            finally:
                if process.poll() is None:
                    process.terminate()
                    process.wait(timeout=10)
                browser.close()
    finally:
        report["fixtureErrors"] = fixture.errors
        (folder / "resultado.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        fixture.server.shutdown()
        fixture.server.server_close()


if __name__ == "__main__":
    main()
