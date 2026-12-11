# =============================================================================
# Mikroservo-Roboterarm | CAD
# =============================================================================
#
# Projekt:
#   3D-gedruckter Roboterarm mit fünf Achsen, Zahnradgreifer und digitalem
#   Zwilling: konstruiert in Fusion 360, gesteuert von einem Arduino UNO R4
#   WiFi, im Browser als 3D-Modell live mitbewegt
#
# Teilbereich:
#   Fusion-360-Skript – Druckteile exportieren
#
# Projektpfad:
#   cad/tools/ExportParts/ExportParts.py
#
# Beschreibung:
#   Exportiert aus der geöffneten Baugruppe
#     - jedes eigene Bauteil einmal als STEP (step/<Name>.step) und STL
#       (stl/<Name>.stl),
#     - die komplette Baugruppe als STEP (step/_Baugruppe.step),
#     - eine Teileliste mit Stückzahlen (teileliste.csv).
#   Kaufteile (Servos, Arduino) werden übersprungen, siehe SKIP.
#
#   Benutzung: Fusion > Dienstprogramme > Add-Ins > Skripte und Add-Ins >
#   "+" > Ordner cad/tools/ExportParts wählen > Ausführen, als Zielordner
#   den Ordner cad/ des Repositorys wählen.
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

import csv
import os
import re
import traceback

import adsk.core
import adsk.fusion

# Komponenten, deren Name hierauf passt, sind Kaufteile und werden nicht exportiert.
SKIP = re.compile(r"SG90|MG995|Servo(?!Gear)|UNO|ESP32|Arduino|Schraube|Screw|Nut|Mutter", re.I)


def safe_name(name: str) -> str:
    name = re.sub(r"\s+v\d+$", "", name.strip())     # Versionsendung " v3" entfernen
    name = re.sub(r"[^\w\-]+", "_", name, flags=re.U)
    return name.strip("_") or "Teil"


def run(context):
    ui = None
    try:
        app = adsk.core.Application.get()
        ui = app.userInterface
        design = adsk.fusion.Design.cast(app.activeProduct)
        if not design:
            ui.messageBox("Bitte zuerst die Baugruppe RoboterARM_5.0 öffnen.")
            return

        dlg = ui.createFolderDialog()
        dlg.title = "Zielordner wählen (Ordner cad/ im Repository)"
        if dlg.showDialog() != adsk.core.DialogResults.DialogOK:
            return
        out = dlg.folder
        step_dir = os.path.join(out, "step")
        stl_dir = os.path.join(out, "stl")
        os.makedirs(step_dir, exist_ok=True)
        os.makedirs(stl_dir, exist_ok=True)

        em = design.exportManager
        counts = {}   # Komponenten-ID -> [Name, Anzahl, Komponente]
        for occ in design.rootComponent.allOccurrences:
            comp = occ.component
            entry = counts.setdefault(comp.id, [comp.name, 0, comp])
            entry[1] += 1

        exported, skipped = [], []
        for name, qty, comp in counts.values():
            if SKIP.search(name) or comp.bRepBodies.count == 0:
                skipped.append(name)
                continue
            fname = safe_name(name)
            em.execute(em.createSTEPExportOptions(os.path.join(step_dir, fname + ".step"), comp))
            stl = em.createSTLExportOptions(comp, os.path.join(stl_dir, fname + ".stl"))
            stl.meshRefinement = adsk.fusion.MeshRefinementSettings.MeshRefinementHigh
            stl.isBinaryFormat = True
            em.execute(stl)
            exported.append((fname, qty, name))

        em.execute(em.createSTEPExportOptions(os.path.join(step_dir, "_Baugruppe.step"), design.rootComponent))

        with open(os.path.join(out, "teileliste.csv"), "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f, delimiter=";")
            w.writerow(["Datei", "Anzahl", "Komponente in Fusion"])
            for row in sorted(exported):
                w.writerow(row)

        ui.messageBox(
            f"{len(exported)} Teile exportiert nach\n{out}\n\n"
            f"Übersprungen (Kaufteile oder ohne Körper): {len(skipped)}\n"
            + ", ".join(sorted(set(skipped)))[:800]
        )
    except Exception:
        if ui:
            ui.messageBox("Fehler beim Export:\n{}".format(traceback.format_exc()))
