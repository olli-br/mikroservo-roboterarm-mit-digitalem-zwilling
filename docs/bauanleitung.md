# Bauanleitung

Diese Anleitung führt in acht Schritten durch den Zusammenbau des Arms. Die Bilder stammen direkt aus dem 3D-Modell, und das jeweils neu hinzukommende Teil ist orange hervorgehoben.

## Vorbereitung

Die Druckteile werden aus [`cad/RoboterARM_5.0.f3z`](../cad/RoboterARM_5.0.f3z) als STL exportiert, entweder von Hand oder mit dem Fusion-Skript [`ExportParts`](../cad/tools/ExportParts/ExportParts.py). Gedruckt wird in PLA, wobei die Farben wie folgt verteilt sind:

| Schwarz | Weiß |
|---|---|
| Nabe des Sternfußes, Glied 1, Glied 3, Zahnräder und Hebel des Greifers | Beine, Drehkranz, Glied 2, Handgelenk, Greiferfinger |

Bevor die Servohörner aufgesteckt werden, sollten alle Servos in ihrer Grundstellung stehen. Dazu schließt man sie wie in [Schritt 8](#8--elektronik) beschrieben an, spielt die Firmware auf und schaltet jedes Servo in der Steuerung einmal ein. Es fährt dann auf 0°. Die Teile werden anschließend so aufgesteckt, dass der Arm in dieser Stellung möglichst **senkrecht** steht. Was die Verzahnung der Hörner nicht ganz genau trifft, gleicht später der Reiter *Offset* der Steuerung aus.

Die Nullpunkte in `config.h` sind auf den hier gebauten Arm abgeglichen. Bei einem neuen Aufbau setzt man dort alle Werte für `zero` zunächst auf 90 und gleicht danach im Reiter *Offset* ab.

## Schritte

| | |
|:---:|:---:|
| <img src="images/bau/01-sockel.png" alt="Schritt 1: Sockel"> | <img src="images/bau/02-drehkranz.png" alt="Schritt 2: Drehkranz und Schulter-Servo"> |
| **1 · Sockel**<br>Das Basis-Servo (MG995) kommt mit dem Abtrieb nach oben in die Nabe, danach werden die vier Beine eingesteckt. | **2 · Drehkranz**<br>Der Drehkranz wird auf das Horn des Basis-Servos gesetzt und nimmt das Schulter-Servo (MG995) auf. |
| <img src="images/bau/03-glied1.png" alt="Schritt 3: Glied 1"> | <img src="images/bau/04-glied2.png" alt="Schritt 4: Glied 2"> |
| **3 · Glied 1**<br>Das erste Glied wird senkrecht auf das Horn des Schulter-Servos gesteckt. | **4 · Glied 2**<br>In Glied 2 kommen die Servos für Ellbogen und Handgelenk-Neigung (beide MG995), dann wird es auf Glied 1 gesteckt. |
| <img src="images/bau/05-glied3.png" alt="Schritt 5: Glied 3"> | <img src="images/bau/06-handgelenk.png" alt="Schritt 6: Handgelenk"> |
| **5 · Glied 3**<br>Glied 3 nimmt das SG90 für die Drehung des Handgelenks auf und sitzt auf Glied 2. | **6 · Handgelenk**<br>Die Greiferplatte mit dem Greifer-SG90 auf der Rückseite wird auf das Dreh-Servo gesteckt. |
| <img src="images/bau/07-greifer.png" alt="Schritt 7: Greifer"> | <img src="images/bau/08-elektronik.png" alt="Schritt 8: Elektronik"> |
| **7 · Greifer**<br>Das Greifer-Servo steht auf „zu“, während die Zahnräder so eingesetzt werden, dass sich die Finger gerade berühren. | **8 · Elektronik**<br>Zum Schluss wird alles wie unten beschrieben verkabelt, die Leitungen laufen locker am Arm entlang. |

## 8 · Elektronik

<p align="center"><img src="images/verkabelung.svg" width="90%" alt="Verkabelung: Signalleitungen an D3 bis D11, Servos am Netzteil, gemeinsame Masse"></p>

Die orangefarbenen Signalleitungen der sechs Servos kommen an die Pins **D3, D5, D6, D9, D10 und D11** des Arduino, in der Reihenfolge Basis, Schulter, Ellbogen, Handgelenk neigen, Handgelenk drehen und Greifer. Die roten Plusleitungen und die braunen Minusleitungen gehen direkt an **+** und **−** des Netzteils. Dafür eignen sich kurze Leitungen mit ausreichendem Querschnitt, die Schienen eines Steckbretts sind für diese Ströme zu schwach.

Zusätzlich wird das **−** des Netzteils mit einem **GND**-Pin des Arduino verbunden, damit beide dieselbe Masse haben. Das Netzteil wird auf **6,0 V** und eine Strombegrenzung von **3 bis 5 A** eingestellt.

Danach geht es im README unter [Starten](../README.md#starten) weiter.

<p align="center"><sub><a href="../README.md">Zurück zum README</a></sub></p>
