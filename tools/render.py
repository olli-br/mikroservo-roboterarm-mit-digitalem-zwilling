#!/usr/bin/env python3
# =============================================================================
# Mikroservo-Roboterarm | Werkzeuge
# =============================================================================
#
# Projekt:
#   3D-gedruckter Roboterarm mit fünf Achsen, Zahnradgreifer und digitalem
#   Zwilling: konstruiert in Fusion 360, gesteuert von einem Arduino UNO R4
#   WiFi, im Browser als 3D-Modell live mitbewegt
#
# Teilbereich:
#   Renderings für README und Bauanleitung
#
# Projektpfad:
#   tools/render.py
#
# Beschreibung:
#   Startet einen kleinen lokalen Webserver und öffnet tools/render.html.
#   Die Seite rendert alle Bilder aus dem 3D-Modell und schickt sie hierher
#   zurück; sie landen in docs/images/. Nur Python-Standardbibliothek.
#
#   Aufruf:  python3 tools/render.py          (Strg+C beendet den Server)
#
# Autor:      Oliver Braun
# GitHub:     https://github.com/olli-br
# Repository: https://github.com/olli-br/mikroservo-roboterarm-mit-digitalem-zwilling
# Webseite:   http://olli-br.de
# Jahr:       2026
#
# Copyright (c) 2026 Oliver Braun
# SPDX-License-Identifier: MIT
# Lizenztext: LICENSE im Hauptordner des Repositorys
# =============================================================================

from __future__ import annotations

import json
import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "images"
PORT = 8766

def target(path: str) -> Path:
    """Nur Dateien unterhalb von docs/images/ zulassen."""
    p = (ROOT / path).resolve()
    if OUT.resolve() not in p.parents:
        raise ValueError(f"Pfad außerhalb von docs/images: {path}")
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):  # nur Fehler ausgeben
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, code: int, msg: str) -> None:
        body = msg.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        data = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        try:
            if url.path == "/save":
                p = target(q["path"])
                p.write_bytes(data)
                print("  gespeichert:", p.relative_to(ROOT))
            elif url.path == "/done":
                print(json.loads(data or b"{}").get("msg", "fertig"))
            else:
                return self.reply(404, "unbekannt")
            self.reply(200, "ok")
        except Exception as e:  # Fehler an die Seite zurückmelden
            print("  Fehler:", e, file=sys.stderr)
            self.reply(500, str(e))


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=str(ROOT)))
    url = f"http://127.0.0.1:{PORT}/tools/render.html"
    print(f"Render-Server läuft: {url}")
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
