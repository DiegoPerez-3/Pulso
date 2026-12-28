"""Control local de publicación. No envía datos ni imprime líneas o credenciales."""
import hashlib
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DEMO = "public/ejemplo-carga-inicial.xlsx"
# Se revisaron las dos versiones ficticias. Un reemplazo requiere otra revisión.
WORKBOOKS = {
    "fa5f9b0e28e82effd11446cd1200cdc11cd9fcda3c88c4caf9f230812c5a8c55",
    "3fe73530c37bb3d309af22a93871d50db42b0d076673fe25271699f8fd9c51e2",
}
PRIVATE = re.compile(
    r"(?i)(?:^|/)(?:\.local|EBWebView|upgrade-backups|node_modules|dist(?:-pulso-demo)?|"
    r"target(?:-pulso-demo)?)(?:/|$)|(?:^|/)(?:\.env(?:\..*)?|google-desktop\.json|"
    r"(?:token|credentials|pulso-windows|voice-settings|client_secret[^/]*)\.json|"
    r"PLAN-(?:UI-UX|PUBLICACION|FINANZAS)\.md)$|"
    r"\.(?:sqlite\d*.*|db3?(?:-.*)?|csv|xlsx?|xlsm|bak|log|jsonl|pem|key|pfx|p12|"
    r"dpapi|gguf|exe|msi|dll|7z|zip|rar|dmp|pdb)$"
)
RULES = {
    "clave privada": rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",
    "token": rb"(?:sk-|gh[pousr]_|github_pat_|AIza|GOCSPX-|ya29\.|xox[baprs]-)[a-zA-Z0-9_-]{20,}",
    "sesion": rb"eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{10,}",
    "cliente OAuth": rb"[0-9]{6,}-[\w-]{8,}\.apps\.googleusercontent\.com",
    "clave en configuracion": rb'''(?i)["']?(?:access_token|refresh_token|client_secret|api_key|password)["']?\s*[:=]\s*["'][\w./+=-]{20,}["']''',
    "ruta de equipo": rb"(?i)(?:[a-z]:[\\/]+(?:users|usuarios|data)[\\/]+|/(?:home|Users)/[\w.-]+/)",
    "correo personal": rb"(?i)[\w.+-]{1,64}@(?:gmail|outlook|yahoo|hotmail|icloud)\.[a-z]{2,}",
    "credenciales de Git": rb"(?i)https?://[^\s/@]{1,100}:[^\s/@]{8,100}@",
}
PATTERNS = {label: re.compile(rule) for label, rule in RULES.items()}
# Solo el valor de prueba o el correo público del aviso de copyright en su ruta exacta.
REVIEWED_VALUES = {
    "scripts/licencias/react-remove-scroll-bar.txt":
        "6e13be8b3eb67489f0f0a6585a310a4e3d2f56db869e9f7ea5cb4ed9452c9ec8",
    "src-tauri/src/pulso_cloud/tests.rs":
        "41e5edf3dcc78abf7c4a6207094db14e1a84715b750348b7be19ecd3b0e5e556",
    "src-tauri/src/pulso_integrations/tests.rs":
        "936541b0dd1bc76dd5ef70ee989987de6436f759cd23b9abbd9bbe17d140c0ba",
}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, stderr=subprocess.PIPE,
                                   env=dict(os.environ, GIT_NO_REPLACE_OBJECTS="1",
                                            GIT_NO_LAZY_FETCH="1"))


def check_name(name, mode):
    if mode not in (b"100644", b"100755"):
        return "enlace, conflicto o submodulo"
    if name not in (DEMO, ".env.pulso-demo") and PRIVATE.search(name):
        return "archivo reservado"


def check_data(name, data):
    if name == DEMO:
        if hashlib.sha256(data).hexdigest() not in WORKBOOKS:
            yield "planilla pendiente de revision"
        return
    if name == ".env.pulso-demo" and data.strip() != b"VITE_PULSO_DEMO=1":
        yield "entorno de demo alterado"
    suffix = PurePosixPath(name).suffix.lower()
    if data.startswith((b"SQLite format 3\0", b"PK\x03\x04", b"MZ\x90\0")):
        yield "base, paquete o ejecutable"
        return
    if suffix in (".png", ".ico", ".wav", ".webp"):
        if any(k in data for k in (b"tEXt", b"iTXt", b"zTXt", b"EXIF", b"eXIf", b"iXML", b"XMP ")):
            yield "metadatos para revisar"
        return
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        data = data.decode("utf-16").encode()
    if b"\0" in data:
        yield "binario sin revisar"
        return
    for label, pattern in PATTERNS.items():
        if any(hashlib.sha256(hit[0]).hexdigest() != REVIEWED_VALUES.get(name)
               for hit in pattern.finditer(data)):
            yield label


def entries(raw):
    for row in raw.split(b"\0"):
        if row:
            meta, name = row.split(b"\t", 1)
            mode, kind, last = meta.split()
            yield name.decode("utf-8"), mode, last if kind == b"blob" else kind


def main():
    if git("rev-parse", "--is-shallow-repository").strip() != b"false":
        raise ValueError("historial incompleto")
    if git("ls-files", "-u"):
        raise ValueError("conflictos sin resolver")
    problems = set()
    objects = {}

    def report(name, label, version):
        # No mostrar nombres libres que puedan identificar a una persona.
        key = hashlib.sha256(name.encode()).hexdigest()[:12]
        problems.add((label, version, key))

    def add(name, mode, oid):
        reason = check_name(name, mode)
        if reason:
            report(name, reason, oid.decode()[:12])
        else:
            objects.setdefault(oid, set()).add(name)

    revisions = git("rev-list", "--all", "HEAD").splitlines()
    for oid in revisions:
        objects[oid] = {"commit"}
        for row in entries(git("ls-tree", "-rz", oid.decode())):
            add(*row)
    for ref in git("for-each-ref", "--format=%(objectname) %(objecttype) %(refname)").splitlines():
        oid, kind, name = ref.split(b" ", 2)
        if kind == b"tag":
            objects[oid] = {"tag"}
        elif kind != b"commit":
            report("ref", "referencia no estandar", oid.decode()[:12])
        for label in check_data("ref", name):
            report("ref", label, oid.decode()[:12])
    historical = len(objects) - len(revisions) - sum(names == {"tag"} for names in objects.values())
    index = list(entries(git("ls-files", "-sz")))
    for path in git("ls-files", "-ci", "-z", "--exclude-per-directory=.gitignore").split(b"\0"):
        if path:
            report(path.decode(), "archivo ignorado presente en el indice", "indice")
    for row in index:
        add(*row)
    with subprocess.Popen(["git", "cat-file", "--batch"], cwd=ROOT,
                          env=dict(os.environ, GIT_NO_REPLACE_OBJECTS="1", GIT_NO_LAZY_FETCH="1"),
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        for oid, names in objects.items():
            proc.stdin.write(oid + b"\n")
            proc.stdin.flush()
            _, kind, size = proc.stdout.readline().split()
            data = proc.stdout.read(int(size))
            if proc.stdout.read(1) != b"\n":
                raise ValueError("objeto incompleto")
            if kind in (b"commit", b"tag"):
                headers = data.split(b"\n\n", 1)[0]
                for email in re.findall(rb"^(?:author|committer|tagger) .*? <([^>]*)>", headers, re.M):
                    if not email.endswith((b"@users.noreply.github.com", b"@github.com", b".invalid")):
                        report("identidad", "revisar identidad Git", oid.decode()[:12])
            for name in names:
                for label in check_data(name, data):
                    report(name, label, oid.decode()[:12])
        proc.stdin.close()
        if proc.wait():
            raise ValueError("lectura incompleta")

    new = git("ls-files", "--others", "--exclude-standard", "-z").decode().split("\0")[:-1]
    for name in [row[0] for row in index] + new:
        path = ROOT / name
        reason = check_name(name, b"100644")
        if reason or path.resolve() != path or not path.is_file():
            report(name, reason or "archivo ausente o enlazado", "local")
            continue
        for label in check_data(name, path.read_bytes()):
            report(name, label, "local")
    print(f"{len(revisions)} commits, {historical} contenidos historicos, "
          f"{len(index)} entradas de indice, {len(new)} archivos nuevos.")
    for label, version, key in sorted(problems):
        print(f"REVISAR {label} | {version} | ruta SHA256 {key}")
    print(f"{len(problems)} alertas. Revisar visualmente las capturas y los ejemplos.")
    return int(bool(problems))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.CalledProcessError):
        sys.exit("Auditoria incompleta. Verifica el clon completo, el indice y los objetos de Git.")
