#!/usr/bin/env python3
# =============================================================================
# Mikroservo-Roboterarm | Digitaler Zwilling und PC-Steuerung
# =============================================================================
#
# Projekt:
#   3D-gedruckter Roboterarm mit fünf Achsen, Zahnradgreifer und digitalem
#   Zwilling: konstruiert in Fusion 360, gesteuert von einem Arduino UNO R4
#   WiFi, im Browser als 3D-Modell live mitbewegt
#
# Teilbereich:
#   Startprogramm und USB-Verbindung
#
# Projektpfad:
#   control/steuerung.py
#
# Beschreibung:
#   Startet die Steuerung im Browser und verbindet sie mit dem Arm:
#     - sucht den Arduino an allen USB-Anschlüssen und erkennt ihn daran,
#       dass er auf den Befehl "C" mit der Konfiguration des Arms antwortet,
#     - verbindet sich neu, wenn das Kabel ab- und wieder angesteckt wird,
#     - stellt die Oberfläche aus control/web unter http://127.0.0.1:8770
#       bereit und öffnet sie im Standardbrowser (jeder Browser geht).
#
#   Start:  python3 control/steuerung.py      (Windows: py control\steuerung.py)
#   Optionen:  --port /dev/cu.usbmodem1101   Anschluss fest vorgeben
#              --no-browser                  Browser nicht öffnen
#
#   macOS und Linux brauchen nur Python 3.8+. Unter Windows wird zusätzlich
#   pyserial benutzt (wird beim ersten Start angeboten).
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

import argparse
import glob
import json
import os
import queue
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WEB = Path(__file__).resolve().parent / "web"
HOST, PORT = "127.0.0.1", 8770
BAUD = 115200
ARDUINO_VIDS = {0x2341, 0x2A03}          # Arduino SA / Arduino.org

try:
    import serial                         # pyserial, falls vorhanden
    from serial.tools import list_ports
except ImportError:                       # macOS/Linux kommen ohne aus
    serial = None
    list_ports = None


# ---------------------------------------------------------------- Anschluss

class PosixPort:
    """Serielle Schnittstelle nur mit der Standardbibliothek (macOS, Linux)."""

    def __init__(self, device: str):
        import termios
        import fcntl
        self.device = device
        self.fd = os.open(device, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        try:                                  # exklusiv: kein zweites Programm am selben Anschluss
            fcntl.ioctl(self.fd, termios.TIOCEXCL)
        except (OSError, AttributeError):
            pass
        attr = termios.tcgetattr(self.fd)
        speed = termios.B115200
        attr[0] = 0                                                  # iflag
        attr[1] = 0                                                  # oflag
        attr[2] = termios.CS8 | termios.CREAD | termios.CLOCAL       # cflag
        attr[3] = 0                                                  # lflag
        attr[4] = attr[5] = speed
        attr[6][termios.VMIN] = 0
        attr[6][termios.VTIME] = 1
        termios.tcsetattr(self.fd, termios.TCSANOW, attr)
        termios.tcflush(self.fd, termios.TCIOFLUSH)
        fcntl.fcntl(self.fd, fcntl.F_SETFL, 0)                       # wieder blockierend

    def read(self) -> bytes:
        import select
        r, _, _ = select.select([self.fd], [], [], 0.2)
        if not r:
            return b""
        data = os.read(self.fd, 512)
        if not data:
            # Leere Antwort heißt bei USB-Seriell nicht unbedingt "getrennt"
            # (kommt bei Störungen vor). Nur abbrechen, wenn das Gerät weg ist.
            if not os.path.exists(self.device):
                raise OSError("Anschluss getrennt")
            time.sleep(0.02)
        return data

    def write(self, data: bytes) -> None:
        os.write(self.fd, data)

    def close(self) -> None:
        try:
            os.close(self.fd)
        except OSError:
            pass


class PySerialPort:
    def __init__(self, device: str):
        kw = {"exclusive": True} if os.name != "nt" else {}
        self.s = serial.Serial(device, BAUD, timeout=0.2, **kw)
        self.s.reset_input_buffer()

    def read(self) -> bytes:
        return self.s.read(512)

    def write(self, data: bytes) -> None:
        self.s.write(data)

    def close(self) -> None:
        try:
            self.s.close()
        except Exception:
            pass


def candidate_ports() -> list[dict]:
    """Mögliche Arduino-Anschlüsse, wahrscheinlichste zuerst."""
    out = []
    if list_ports:
        for p in list_ports.comports():
            score = 2 if p.vid in ARDUINO_VIDS else 1 if (p.vid or "usb" in (p.device or "").lower()) else 0
            if score:
                out.append({"device": p.device, "name": p.description or p.device, "score": score})
    else:
        for pattern in ("/dev/cu.usbmodem*", "/dev/ttyACM*", "/dev/cu.usbserial*", "/dev/ttyUSB*"):
            for d in sorted(glob.glob(pattern)):
                out.append({"device": d, "name": Path(d).name, "score": 2 if "modem" in d or "ACM" in d else 1})
    out.sort(key=lambda p: -p["score"])
    return out


def explain(device: str, e: Exception) -> str:
    """Fehler beim Öffnen in einen verständlichen Satz übersetzen."""
    name, msg, no = Path(device).name, str(e).lower(), getattr(e, "errno", None)
    if no in (16, 13) or any(w in msg for w in ("busy", "denied", "zugriff", "access")):
        return f"{name} ist belegt. Seriellen Monitor der Arduino IDE (oder ein anderes Programm) schließen."
    if no == 2 or "no such file" in msg or "not found" in msg or "filenotfound" in msg:
        return f"{name} ist nicht mehr vorhanden. USB-Kabel prüfen."
    return f"{name}: {e}"


def open_port(device: str):
    return PySerialPort(device) if serial else PosixPort(device)


# ---------------------------------------------------------------- Arm

class Arm:
    """Hält die Verbindung zum Arduino und reicht Befehle durch."""

    def __init__(self, fixed_port: str | None = None):
        self.fixed = fixed_port
        self.port = None
        self.device = None
        self.board = None
        self.error = "Suche Arduino …"
        self.replies: queue.Queue = queue.Queue()
        self.messages: list[str] = []
        self.lock = threading.Lock()          # ein Befehl nach dem anderen
        self.state_lock = threading.Lock()
        self.paused = False                    # Suche angehalten ("Trennen")

    # --- Lesen -------------------------------------------------------------
    def _reader(self, port) -> None:
        buf = b""
        try:
            while self.port is port:
                buf += port.read()
                while b"\n" in buf:
                    raw, buf = buf.split(b"\n", 1)
                    line = raw.decode("utf-8", "replace").strip()
                    if not line:
                        continue
                    if line.startswith("{"):
                        self.replies.put(line)
                    else:
                        with self.state_lock:
                            self.messages.append(line)
                            del self.messages[:-200]
        except OSError as e:
            detail = f" ({e})"
        else:
            detail = ""
        if self.port is port:
            self._drop("Verbindung zum Arduino unterbrochen. USB-Kabel prüfen." + detail)

    def _drop(self, reason: str) -> None:
        with self.state_lock:
            port, self.port = self.port, None
            self.device = self.board = None
            self.error = reason
        if port:
            port.close()

    # --- Befehle -----------------------------------------------------------
    def _ask(self, line: str, timeout: float) -> dict:
        while not self.replies.empty():
            self.replies.get_nowait()
        self.port.write((line + "\n").encode())
        end = time.time() + timeout
        while True:
            try:
                return json.loads(self.replies.get(timeout=max(0.01, end - time.time())))
            except queue.Empty:
                raise TimeoutError("keine Antwort vom Arm")
            except json.JSONDecodeError:
                if time.time() > end:
                    raise TimeoutError("keine Antwort vom Arm")

    def command(self, line: str) -> dict:
        with self.lock:
            if not self.port:
                raise ConnectionError(self.error or "nicht verbunden")
            try:
                return self._ask(line, 3.0)   # "E" schaltet 6 Servos nacheinander ein: ~1,5 s
            except TimeoutError:
                raise                         # eine verlorene Antwort ist kein Abbruch
            except OSError as e:
                self._drop(f"Verbindung zum Arduino unterbrochen. USB-Kabel prüfen. ({e})")
                raise ConnectionError(self.error)

    def take_messages(self) -> list[str]:
        with self.state_lock:
            m, self.messages = self.messages, []
        return m

    # --- Verbinden ---------------------------------------------------------
    def try_connect(self, device: str) -> bool:
        try:
            port = open_port(device)
        except Exception as e:                # OSError oder pyserial-Fehler
            self.error = explain(device, e)
            return False
        with self.lock:
            self.port = port
            threading.Thread(target=self._reader, args=(port,), daemon=True).start()
            # Nach dem Öffnen kann der Arduino kurz brauchen: bis zu 4 s fragen.
            for _ in range(8):
                try:
                    r = self._ask("C", 0.5)
                    if isinstance(r, dict) and "joints" in r:
                        with self.state_lock:
                            self.device, self.board = device, r.get("board", "Arduino")
                            self.error = None
                        print(f"Verbunden: {self.board} an {device}")
                        return True
                except (TimeoutError, OSError):
                    pass
                if self.port is not port:
                    break
            self.port = None
        port.close()
        other = [m for m in self.take_messages() if not m.startswith("#")]
        self.error = (f"Auf dem Arduino an {Path(device).name} läuft ein anderes Programm "
                      f"(meldet: „{other[-1][:60]}“). Firmware RoboterArm.ino hochladen."
                      if other else
                      f"An {Path(device).name} antwortet kein Roboterarm. "
                      "Ist die Firmware RoboterArm.ino hochgeladen?")
        return False

    def search_once(self) -> None:
        ports = [{"device": self.fixed, "name": self.fixed}] if self.fixed else candidate_ports()
        if not ports:
            self.error = "Kein Arduino gefunden. USB-Kabel einstecken (Datenkabel, nicht nur Ladekabel)."
            return
        for p in ports:
            if self.try_connect(p["device"]):
                return

    def watch(self) -> None:
        """Im Hintergrund: solange nicht verbunden, alle 2 s suchen."""
        while True:
            if not self.port and not self.paused:
                self.search_once()
            time.sleep(2)

    def status(self) -> dict:
        with self.state_lock:
            return {
                "connected": self.port is not None and self.device is not None,
                "device": self.device, "board": self.board,
                "error": None if self.port else ("Getrennt." if self.paused else self.error),
                "paused": self.paused,
                "ports": [{"device": p["device"], "name": p["name"]} for p in candidate_ports()],
            }


# ---------------------------------------------------------------- Web

def make_handler(arm: Arm):
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(WEB), **kw)

        def log_message(self, *a):            # Konsole ruhig halten
            pass

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def _json(self, data: dict, code: int = 200, public: bool = False) -> None:
            body = json.dumps(data).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            if public:                        # nur der Status: direkt geöffnete Seite findet das Startprogramm
                self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _body(self) -> str:
            n = int(self.headers.get("Content-Length") or 0)
            return self.rfile.read(n).decode("utf-8", "replace") if n else ""

        def do_GET(self):
            if self.path.startswith("/api/status"):
                return self._json(arm.status(), public=True)
            return super().do_GET()

        def do_POST(self):
            if self.headers.get("Origin") not in (None, f"http://{HOST}:{PORT}", f"http://localhost:{PORT}"):
                return self._json({"error": "fremde Seite"}, 403)
            if self.path == "/api/cmd":
                line = self._body().strip()[:200]
                try:
                    reply = arm.command(line)
                    return self._json({"reply": reply, "messages": arm.take_messages()})
                except (ConnectionError, TimeoutError) as e:
                    return self._json({"error": str(e), "messages": arm.take_messages(),
                                       "connected": arm.port is not None})
            if self.path == "/api/connect":
                device = (json.loads(self._body() or "{}").get("device") or "").strip()
                arm.paused = False
                if arm.port:
                    arm._drop("Neu verbinden …")
                if device:
                    arm.try_connect(device)
                else:
                    arm.search_once()
                return self._json(arm.status())
            if self.path == "/api/disconnect":
                arm.paused = True
                arm._drop("Getrennt.")
                return self._json(arm.status())
            self._json({"error": "unbekannt"}, 404)

    return Handler


def ensure_pyserial_on_windows() -> None:
    if serial or os.name != "nt":
        return
    print("Für den USB-Zugriff unter Windows wird das Python-Paket pyserial gebraucht.")
    if input("Jetzt installieren? [J/n] ").strip().lower() in ("", "j", "ja", "y", "yes"):
        subprocess.call([sys.executable, "-m", "pip", "install", "--user", "pyserial"])
        print("Bitte die Steuerung neu starten.")
    sys.exit(1)


def main() -> None:
    ap = argparse.ArgumentParser(description="PC-Steuerung für den Mikroservo-Roboterarm")
    ap.add_argument("--port", help="seriellen Anschluss fest vorgeben, z. B. COM3 oder /dev/cu.usbmodem1101")
    ap.add_argument("--no-browser", action="store_true", help="Browser nicht automatisch öffnen")
    args = ap.parse_args()
    url = f"http://{HOST}:{PORT}/"

    try:
        server = ThreadingHTTPServer((HOST, PORT), make_handler(None))
    except OSError:
        # Läuft schon (zweiter Start): nur den Browser öffnen.
        print(f"Die Steuerung läuft bereits: {url}")
        if not args.no_browser:
            webbrowser.open(url)
        return
    ensure_pyserial_on_windows()

    arm = Arm(args.port)
    server.RequestHandlerClass = make_handler(arm)
    threading.Thread(target=arm.watch, daemon=True).start()

    print("=" * 60)
    print(" Mikroservo-Roboterarm · Steuerung")
    print(f" Im Browser: {url}")
    print(" Beenden: Strg+C")
    print("=" * 60)
    if not args.no_browser:
        threading.Timer(0.6, webbrowser.open, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        arm.paused = True
        arm._drop("beendet")
        print("\nSteuerung beendet.")


if __name__ == "__main__":
    main()
