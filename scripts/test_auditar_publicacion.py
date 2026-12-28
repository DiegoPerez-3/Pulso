"""Pruebas de privacidad con datos sintéticos y un repositorio temporal."""
import contextlib
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import auditar_publicacion as audit


class AuditTests(unittest.TestCase):
    def test_private_paths(self):
        for name in ("copia.sqlite-wal", "sub/voz.db-journal", ".env.local",
                     ".local/config", "cuenta/token.json", "session.dpapi", "copia.XLSX",
                     "docs/PLAN-PUBLICACION.md", "modelo.gguf", "app.DLL"):
            with self.subTest(name=name):
                self.assertTrue(audit.check_name(name, b"100644"))
        self.assertTrue(audit.check_name("src/datos", b"120000"))
        self.assertFalse(audit.check_name("src/agenda.ts", b"100644"))

    def test_example_replacements(self):
        self.assertFalse(list(audit.check_data(".env.pulso-demo", b"VITE_PULSO_DEMO=1\r\n")))
        self.assertTrue(list(audit.check_data(".env.pulso-demo", b"VITE_PULSO_DEMO=1\nEXTRA=yes")))
        self.assertTrue(list(audit.check_data(audit.DEMO, b"otro libro")))
        self.assertTrue(list(audit.check_data("foto.png", b"SQLite format 3\0")))

    def test_exception_only_applies_to_reviewed_value(self):
        for path in audit.REVIEWED_VALUES:
            data = (audit.ROOT / path).read_bytes()
            self.assertFalse(list(audit.check_data(path, data)))
            self.assertTrue(list(audit.check_data(path, data + b"\nsk-" + b"x" * 32)))
            self.assertTrue(list(audit.check_data("otra-ruta.txt", data)))

    def test_past_index_and_new_files_are_checked_without_printing_values(self):
        with tempfile.TemporaryDirectory(prefix="pulso-audit-test-") as folder:
            root = Path(folder).resolve()
            def git(*args):
                subprocess.run(["git", "-c", "user.name=Demo", "-c", "user.email=qa@example.invalid",
                                "-c", "commit.gpgsign=false", *args], cwd=root, check=True,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            git("init", "-q")
            example = root / "documento.txt"
            value = "ghp_" + "x" * 36
            example.write_text(value, encoding="utf-8")
            git("add", "documento.txt")
            git("commit", "-qm", "Inicial")
            example.write_text("limpio", encoding="utf-8")
            git("commit", "-qam", "Actual")
            example.write_text("sk-" + "z" * 32, encoding="utf-8")
            git("add", "documento.txt")
            example.write_text("limpio", encoding="utf-8")
            (root / "datos.csv").write_text("ejemplo", encoding="utf-8")
            log = io.StringIO()
            with patch.object(audit, "ROOT", root), contextlib.redirect_stdout(log):
                self.assertEqual(audit.main(), 1)
            self.assertEqual(log.getvalue().count("REVISAR token"), 2)
            self.assertIn("archivo reservado", log.getvalue())
            self.assertNotIn(value, log.getvalue())
            self.assertNotIn("datos.csv", log.getvalue())


if __name__ == "__main__":
    unittest.main()
