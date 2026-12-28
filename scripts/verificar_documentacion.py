"""Verifica los enlaces locales y comandos de las guías sin ejecutar los ejemplos."""
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
import subprocess
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r"\[[^\]\n]*\]\(([^)\s]+)\)")
NPM = re.compile(r"\bnpm(?:\.cmd)? run ([\w:-]+)")
SCRIPT = re.compile(r"\bscripts/[\w.-]+\.(?:mjs|py|ps1|ts)\b")


def anchors(content):
    ids = set(re.findall(r'<a\s+id="([^"]+)"', content))
    for title in re.findall(r"^#{1,6} +(.+)$", content, re.M):
        slug = re.sub(r"[^\w -]", "", title.strip().lower()).replace(" ", "-")
        unique = slug
        number = 0
        while unique in ids:
            number += 1
            unique = f"{slug}-{number}"
        ids.add(unique)
    return ids


def verify():
    raw = subprocess.check_output(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=ROOT
    )
    files = {name for name in raw.decode().split("\0") if name and (ROOT / name).is_file()}
    folders = {str(p) for name in files for p in PurePosixPath(name).parents}
    scripts = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]
    docs = {name: (ROOT / name).read_text(encoding="utf-8")
            for name in files if name.lower().endswith(".md")}
    targets = {name: anchors(content) for name, content in docs.items()}
    errors = []
    links = commands = 0
    for name, content in sorted(docs.items()):
        for number, line in enumerate(content.splitlines(), start=1):
            where = f"{name}:{number}"
            for href in LINK.findall(line):
                url = urlsplit(href)
                if url.scheme in {"https", "http", "mailto"}:
                    continue
                links += 1
                path = name
                if url.path:
                    path = posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(url.path)))
                if url.scheme or url.netloc or (path not in files and path not in folders):
                    errors.append(f"{where} destino ausente o fuera de la selección: {href}")
                elif url.fragment and path in targets and unquote(url.fragment) not in targets[path]:
                    errors.append(f"{where} sección ausente: {href}")
            for command in NPM.findall(line):
                commands += 1
                if command not in scripts:
                    errors.append(f"{where} comando npm desconocido: {command}")
            for path in SCRIPT.findall(line):
                commands += 1
                if path not in files:
                    errors.append(f"{where} archivo de prueba ausente: {path}")
    print(f"{len(docs)} documentos, {links} enlaces locales y {commands} referencias a comandos o scripts.")
    for error in errors:
        print(error)
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(verify())
