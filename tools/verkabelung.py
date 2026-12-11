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
#   Schaltplan für README und Bauanleitung
#
# Projektpfad:
#   tools/verkabelung.py
#
# Beschreibung:
#   Liest Gelenknamen und Pins aus firmware/RoboterArm/config.h und zeichnet
#   daraus docs/images/verkabelung.svg. Nach einer Pin-Änderung
#   einfach neu ausführen:  python3 tools/verkabelung.py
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

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "firmware" / "RoboterArm" / "config.h"
OUT = ROOT / "docs" / "images" / "verkabelung.svg"

INK, MUTED, PANEL, BG = "#ececee", "#a3a6ad", "#1b1c1f", "#0e0e10"
SIGNAL, PLUS, GND, BOARD, MG = "#e0843f", "#ff6b70", "#a3a6ad", "#5f86ee", "#e9bd55"


def read_joints() -> list[tuple[str, int, str]]:
    """(Name, Pin, Servotyp) aus der Tabelle JOINTS in config.h."""
    rows = re.findall(r'\{\s*"([^"]+)",\s*"[^"]*",\s*(\d+),.*?\}\s*,\s*//\s*(\w+)', CONFIG.read_text(encoding="utf-8"))
    if not rows:
        raise SystemExit("Keine Gelenke in config.h gefunden")
    return [(name, int(pin), typ) for name, pin, typ in rows]


def svg(joints: list[tuple[str, int, str]]) -> str:
    W, H = 940, 560
    t = lambda x, y, s, size=12, col=INK, w=400, anchor="start": (
        f'<text x="{x}" y="{y}" fill="{col}" font-size="{size}" font-weight="{w}" text-anchor="{anchor}">{s}</text>')
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
         f'font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">',
         f'<rect width="{W}" height="{H}" rx="14" fill="{BG}"/>',
         t(30, 42, "Verkabelung", 20, INK, 600),
         t(30, 64, "Servos aus eigenem Netzteil, Masse gemeinsam mit dem Arduino, "
                   "nur die Signalleitungen gehen an den Arduino", 13, MUTED)]

    # Netzteil und Versorgungsschienen
    o += [f'<rect x="30" y="92" width="210" height="78" rx="10" fill="{PANEL}" stroke="{MG}"/>',
          t(46, 120, "Netzteil 6 V, 3–5 A", 15, INK, 600),
          t(46, 142, "nur für die Servos (rot +, schwarz −)", 12, MUTED),
          t(46, 159, "grüne Erdungsbuchse frei lassen", 12, MUTED),
          f'<line x1="240" y1="112" x2="875" y2="112" stroke="{PLUS}" stroke-width="3"/>',
          t(282, 105, "+6 V (rot)", 12, PLUS),
          f'<line x1="240" y1="150" x2="890" y2="150" stroke="{GND}" stroke-width="3"/>',
          t(282, 168, "GND (braun/schwarz)", 12, GND)]

    # Arduino
    ex, ey, ew, eh = 30, 220, 210, 300
    o += [f'<rect x="{ex}" y="{ey}" width="{ew}" height="{eh}" rx="10" fill="{PANEL}" stroke="{BOARD}"/>',
          t(ex + 16, ey + 30, "Arduino UNO R4 WiFi", 15, INK, 600),
          t(ex + 16, ey + 50, "Strom und Daten über USB-C", 12, MUTED),
          f'<line x1="{ex + ew}" y1="{ey + eh - 24}" x2="270" y2="{ey + eh - 24}" stroke="{GND}" stroke-width="2"/>',
          f'<line x1="270" y1="{ey + eh - 24}" x2="270" y2="150" stroke="{GND}" stroke-width="2"/>',
          f'<circle cx="270" cy="150" r="4" fill="{GND}"/>',
          t(ex + ew - 12, ey + eh - 20, "GND", 12, INK, 400, "end"),
          t(282, ey + eh - 30, "gemeinsame Masse", 11, MUTED)]

    # Servos
    sx = 700
    for i, (name, pin, typ) in enumerate(joints):
        y, sy = ey + 80 + i * 34, 200 + i * 56
        o += [t(ex + ew - 12, y + 4, f"D{pin}", 12, INK, 400, "end"),
              f'<circle cx="{ex + ew}" cy="{y}" r="3.5" fill="{SIGNAL}"/>',
              f'<path d="M{ex + ew} {y} H{330 + i * 14} V{sy + 27} H{sx}" fill="none" stroke="{SIGNAL}" stroke-width="2"/>',
              f'<rect x="{sx}" y="{sy}" width="210" height="44" rx="8" fill="{PANEL}" stroke="{MG if typ == "MG995" else BOARD}"/>',
              t(sx + 14, sy + 19, name, 13, INK, 600),
              t(sx + 14, sy + 36, f"{typ} · Signal orange", 11, MUTED),
              f'<circle cx="{sx + 175}" cy="{sy + 10}" r="3" fill="{PLUS}"/>',
              f'<circle cx="{sx + 190}" cy="{sy + 10}" r="3" fill="{GND}"/>']
    last = 200 + (len(joints) - 1) * 56 + 8
    o += [f'<line x1="{sx + 175}" y1="112" x2="{sx + 175}" y2="{last}" stroke="{PLUS}" stroke-width="2"/>',
          f'<line x1="{sx + 190}" y1="150" x2="{sx + 190}" y2="{last}" stroke="{GND}" stroke-width="2"/>',
          t(W - 30, H - 18, "Pins: firmware/RoboterArm/config.h", 11, MUTED, 400, "end"),
          "</svg>"]
    return "\n".join(o) + "\n"


def main() -> None:
    joints = read_joints()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(svg(joints), encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)} geschrieben ({len(joints)} Servos)")


if __name__ == "__main__":
    main()
