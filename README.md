<div align="center">

# Mikroservo-Roboterarm mit digitalem Zwilling

**Ein 3D-gedruckter Roboterarm mit fünf Achsen und Zahnradgreifer, dessen digitaler Zwilling im Browser jede Bewegung in Echtzeit mitfährt.**

<img src="docs/images/pick-and-place.gif" width="560" alt="Der echte Roboterarm setzt einen Würfel um, auf dem Monitor fährt der digitale Zwilling dieselbe Bewegung mit">

<sub>Pick and Place am echten Arm, im Hintergrund der digitale Zwilling (doppelte Geschwindigkeit)</sub>

<br>

![Arduino](https://img.shields.io/badge/Arduino-UNO_R4_WiFi-00878F?logo=arduino&logoColor=white)
![Fusion 360](https://img.shields.io/badge/CAD-Fusion_360-555?logo=autodesk&logoColor=white)
![three.js](https://img.shields.io/badge/3D-three.js-555?logo=threedotjs&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.8+-555?logo=python&logoColor=white)
![Lizenz](https://img.shields.io/badge/Lizenz-MIT_·_CC_BY_4.0-555)

[Überblick](#überblick) · [Digitaler Zwilling](#digitaler-zwilling) · [Pick and Place](#pick-and-place) · [Aufbau](#aufbau) · [Elektronik](#elektronik) · [Starten](#starten) · [Steuerung](#steuerung) · [Befehle](#befehle) · [Ausblick](#erkenntnisse-und-ausblick) · [Lizenz](#lizenz)

</div>

---

## Überblick

Dieses Projekt umfasst einen vollständigen Roboterarm im Tischformat: von der Konstruktion in Fusion 360 über die gedruckten Teile und die Firmware auf dem Arduino bis zur Bedienoberfläche am PC. Der Arm greift leichte Teile wie einen 15-mm-Würfel und setzt sie an einer anderen Stelle wieder ab.

Basis, Schulter, Ellbogen und das Neigen des Handgelenks übernehmen vier MG995-Servos. Zwei SG90-Mikroservos drehen das Handgelenk und bewegen den Greifer. Der Greifer schließt über zwei gegenläufige Zahnräder, und Parallelhebel sorgen dafür, dass die Finger dabei parallel bleiben und einen Würfel flächig fassen.

Das Besondere ist der **digitale Zwilling**: ein 3D-Modell des Arms im Browser, das direkt aus der CAD-Baugruppe stammt und dieselbe Kinematik besitzt wie der echte Arm. Es zeigt in Echtzeit, welche Stellung der Arm gerade einnimmt, und simuliert zusätzlich einen Würfel, den der virtuelle Greifer packen, tragen und wieder absetzen kann.

<table>
<tr>
<td width="33%"><img src="docs/images/foto-vorne.jpg" alt="Der Arm greift vor dem Monitor, auf dem der digitale Zwilling dieselbe Stellung zeigt"></td>
<td width="33%"><img src="docs/images/foto-seite.jpg" alt="Seitenansicht des Arms mit geöffnetem Greifer neben dem Monitor"></td>
<td width="33%"><img src="docs/images/foto-oben.jpg" alt="Der Arm von oben mit Arduino, Netzteil und Monitor"></td>
</tr>
<tr>
<td><img src="docs/images/foto-vorne-2.jpg" alt="Der Arm streckt sich nach vorne, der Zwilling auf dem Monitor folgt"></td>
<td><img src="docs/images/foto-greifer.jpg" alt="Seitenansicht des Arms mit geöffnetem Zahnradgreifer"></td>
<td><img src="docs/images/foto-programm.jpg" alt="Der Arm in Grundstellung, auf dem Monitor das Programm mit den gespeicherten Posen"></td>
</tr>
</table>

| | |
|---|---|
| **Achsen** | Basis · Schulter · Ellbogen · Handgelenk neigen · Handgelenk drehen · Greifer |
| **Antrieb** | 4 × MG995 und 2 × SG90, alle mit 180° Stellbereich |
| **Höhe** | etwa 53 cm, senkrecht ausgestreckt |
| **Elektronik** | Arduino UNO R4 WiFi über USB-C, Servos an einem eigenen 6-V-Netzteil |
| **Software** | Firmware in C++ · Startprogramm in Python (nur Standardbibliothek) · Oberfläche in JavaScript mit three.js |

## Digitaler Zwilling

<table>
<tr>
<td width="58%" align="center"><img src="docs/images/zwilling.gif" alt="Der digitale Zwilling spielt ein Pick-and-Place-Programm ab und setzt den Würfel um"><br><sub>Der Zwilling spielt das Programm ab</sub></td>
<td width="42%" align="center"><img src="docs/images/pick-and-place-seite.gif" alt="Der echte Arm von der Seite, dahinter der Zwilling auf dem Monitor"><br><sub>Derselbe Ablauf am echten Arm</sub></td>
</tr>
</table>

Der Zwilling ist kein nachgebautes Ersatzmodell, sondern die Baugruppe aus Fusion 360. Jedes Druckteil ist ein eigenes Netz, die Servos sitzen dort, wo sie auch im gebauten Arm stecken, und Drehachsen sowie Gliedlängen stammen aus der Konstruktion. Das Modell bewegt sich über dieselben Gelenkwinkel, mit denen auch die Firmware rechnet.

<p align="center"><img src="docs/images/steuerung.png" width="95%" alt="Die Steuerung: links der digitale Zwilling mit Würfel, rechts die Regler der sechs Gelenke"></p>

Die Oberfläche fragt den Arduino mehrmals pro Sekunde nach seinem Zustand. Der Zwilling zeigt deshalb die Stellung, die der Arm tatsächlich erreicht hat, und nicht nur das Ziel, das gerade gesendet wurde. Bremst der Arm ab oder fährt er langsamer, sieht man das auch im Modell.

```mermaid
flowchart LR
  B["Browser<br>Zwilling · Würfel · Programm"] <-->|HTTP| P["steuerung.py<br>findet den Arduino, hält die Verbindung"]
  P <-->|"USB · 115200 Baud<br>Text hin, JSON zurück"| A["Arduino UNO R4 WiFi<br>Bewegung · Grenzen · EEPROM"]
  A -->|"PWM an D3 … D11"| S["6 Servos"]
```

Auf dem virtuellen Tisch steht ein 15-mm-Würfel, den man an jede Stelle setzen und beliebig drehen kann. Schließt der Greifer um ihn, wird er festgeklemmt: Die Finger bleiben an seinen Seiten stehen, der Würfel richtet sich zwischen den Backen aus und fährt mit dem Arm mit. Öffnet der Greifer wieder, fällt der Würfel auf den Tisch. So lässt sich ein Ablauf am Bildschirm prüfen, bevor der echte Arm ihn fährt.

Damit Zwilling und Arm wirklich deckungsgleich sind, gleicht der Reiter *Offset* kleine Abweichungen der Montage aus. Man stellt den Arm so, dass er genau senkrecht steht, und übernimmt diese Stellung als Nullpunkt, den der Arduino dauerhaft speichert. Ohne angeschlossenen Arm läuft die Oberfläche im **Demo-Modus** weiter. Dann bildet sie die Firmware samt Tempo und Beschleunigung im Browser nach, sodass sich Programme auch ganz ohne Hardware entwickeln lassen.

## Pick and Place

<p align="center"><img src="docs/images/programm.png" width="95%" alt="Ein Programm aus zehn Posen, der Greifer trägt den Würfel gerade zum Ziel"></p>

Ein Pick-and-Place-Ablauf entsteht aus gespeicherten Posen. Man fährt den Arm im Reiter *Bewegen* mit den Reglern in eine Stellung und speichert sie mit **Pose speichern** oder der Taste <kbd>P</kbd>. Für einen vollständigen Ablauf sind das typischerweise zehn Posen: Start, über dem Würfel, absenken, greifen, anheben, über dem Ziel, absetzen, loslassen, hochfahren und zurück zum Start.

Im Reiter *Programm* erscheinen die Posen als Liste. Dort lassen sie sich umbenennen, per Ziehen umsortieren, einzeln anfahren oder mit der aktuellen Stellung überschreiben. **Abspielen** fährt den gesamten Ablauf mit einstellbarem Tempo ab, auf Wunsch auch in einer Schleife. Steht der virtuelle Würfel an derselben Stelle wie der echte, greift der Zwilling im selben Moment zu wie der Arm. Programme lassen sich als JSON-Datei exportieren und später wieder importieren.

## Aufbau

<p align="center"><img src="docs/images/explosion.gif" width="40%" alt="Animierte Explosionsansicht: Sternfuß, Drehkranz, drei Glieder, Handgelenk und Greifer fahren auseinander"></p>

Der Arm besteht aus einem Sternfuß mit vier Beinen, einem Drehkranz, drei Gliedern, dem Handgelenk und dem Zahnradgreifer. Alle Teile sind in PLA gedruckt, in Schwarz und Weiß. Die **[Bauanleitung](docs/bauanleitung.md)** führt in acht Schritten durch den Zusammenbau. Ihre Bilder stammen direkt aus dem 3D-Modell, das jeweils neue Teil ist orange hervorgehoben.

<table>
<tr>
<td align="center" width="25%"><a href="docs/bauanleitung.md"><img src="docs/images/bau/01-sockel.png" alt="Schritt 1: Sockel"></a><br><sub>1 · Sockel</sub></td>
<td align="center" width="25%"><a href="docs/bauanleitung.md"><img src="docs/images/bau/02-drehkranz.png" alt="Schritt 2: Drehkranz"></a><br><sub>2 · Drehkranz</sub></td>
<td align="center" width="25%"><a href="docs/bauanleitung.md"><img src="docs/images/bau/03-glied1.png" alt="Schritt 3: Glied 1"></a><br><sub>3 · Glied 1</sub></td>
<td align="center" width="25%"><a href="docs/bauanleitung.md"><img src="docs/images/bau/04-glied2.png" alt="Schritt 4: Glied 2"></a><br><sub>4 · Glied 2</sub></td>
</tr>
<tr>
<td align="center"><a href="docs/bauanleitung.md"><img src="docs/images/bau/05-glied3.png" alt="Schritt 5: Glied 3"></a><br><sub>5 · Glied 3</sub></td>
<td align="center"><a href="docs/bauanleitung.md"><img src="docs/images/bau/06-handgelenk.png" alt="Schritt 6: Handgelenk"></a><br><sub>6 · Handgelenk</sub></td>
<td align="center"><a href="docs/bauanleitung.md"><img src="docs/images/bau/07-greifer.png" alt="Schritt 7: Greifer"></a><br><sub>7 · Greifer</sub></td>
<td align="center"><a href="docs/bauanleitung.md"><img src="docs/images/bau/08-elektronik.png" alt="Schritt 8: Elektronik"></a><br><sub>8 · Elektronik</sub></td>
</tr>
</table>

| Teil | Anzahl |
|---|---|
| Druckteile aus [`cad/RoboterARM_5.0.f3z`](cad/RoboterARM_5.0.f3z), PLA in Schwarz und Weiß | 1 Satz |
| Arduino UNO R4 WiFi mit USB-C-Datenkabel | 1 |
| Servo MG995 (180°) | 4 |
| Servo SG90 (180°) | 2 |
| Netzteil 6 V, 3–5 A, zum Beispiel ein Labornetzteil | 1 |
| Leitungen mit mindestens 0,5 mm² für Plus und Minus, Steckbrücken für die Signale | – |
| Würfel mit 15 mm Kantenlänge zum Greifen | 1 |

<details>
<summary><b>Explosionsansicht mit Beschriftung</b></summary>
<p align="center"><img src="docs/images/explosion.png" width="80%" alt="Explosionsansicht mit Beschriftung der Baugruppen"></p>
</details>

## Elektronik

<p align="center"><img src="docs/images/verkabelung.svg" width="90%" alt="Verkabelung: Arduino-Pins D3 bis D11 zu den sechs Servos, Servos am eigenen Netzteil, gemeinsame Masse"></p>

Der Arduino erzeugt nur die Steuersignale. Den Strom für die Servos liefert ein eigenes Netzteil, denn vier MG995 ziehen unter Last zusammen mehrere Ampere, weit mehr, als der Arduino bereitstellen kann.

| Gelenk | Servo | Pin |
|---|---|---|
| Basis | MG995 | D3 |
| Schulter | MG995 | D5 |
| Ellbogen | MG995 | D6 |
| Handgelenk neigen | MG995 | D9 |
| Handgelenk drehen | SG90 | D10 |
| Greifer | SG90 | D11 |

Die Plus- und Minusleitungen aller Servos gehen direkt an das Netzteil, nicht an den 5-V-Pin des Arduino und auch nicht über die Schienen eines Steckbretts. Wichtig ist eine zusätzliche Leitung vom Minus des Netzteils zum GND des Arduino. Ohne diese gemeinsame Masse zucken die Servos oder halten den Arm nicht. Das Netzteil wird auf **6,0 V** und eine Strombegrenzung von **3 bis 5 A** eingestellt. Zeigt es „CC“ an, ist die Begrenzung zu niedrig.

## Starten

Alles lässt sich über die Kommandozeile starten, aus dem Hauptordner des Repositorys heraus, egal ob im Terminal, in VS Code oder in einer anderen Umgebung.

### 1 · Firmware aufspielen

Mit der **Arduino IDE** installiert man das Boardpaket *Arduino UNO R4 Boards*, öffnet [`firmware/RoboterArm/RoboterArm.ino`](firmware/RoboterArm/RoboterArm.ino), wählt das Board *Arduino UNO R4 WiFi* und lädt den Sketch hoch. Alternativ geht es mit **[arduino-cli](https://arduino.github.io/arduino-cli/)**:

```bash
arduino-cli core install arduino:renesas_uno
arduino-cli lib install Servo
arduino-cli board list                      # Anschluss des Arduino ablesen
arduino-cli compile --upload -p <ANSCHLUSS> --fqbn arduino:renesas_uno:unor4wifi firmware/RoboterArm
```

Pins, Nullpunkte, Grenzen und Tempo stehen gesammelt in [`firmware/RoboterArm/config.h`](firmware/RoboterArm/config.h).

### 2 · Steuerung starten

Sobald der Arduino per USB-C angeschlossen ist, startet dieser Befehl die Steuerung:

```bash
python3 control/steuerung.py               # macOS / Linux
```

```bash
py control\steuerung.py                    # Windows
```

Das Startprogramm sucht den Arduino an allen USB-Anschlüssen, verbindet sich und öffnet die Oberfläche im Browser unter **http://127.0.0.1:8770**. Mit <kbd>Strg</kbd>+<kbd>C</kbd> wird es beendet. Benötigt wird nur Python 3.8 oder neuer. Unter Windows kommt einmalig das Paket `pyserial` hinzu (`py -m pip install pyserial`), dessen Installation die Steuerung beim ersten Start anbietet.

| Option | Wirkung |
|---|---|
| `--port /dev/cu.usbmodem1101` | Anschluss fest vorgeben (unter Windows zum Beispiel `COM3`) |
| `--no-browser` | Browser nicht automatisch öffnen |

### 3 · Erste Bewegung

Nach dem Start sind alle Servos stromlos, damit der Arm nicht unkontrolliert losfährt. Man schaltet das Netzteil ein, hält den Arm fest und klickt im Reiter *Bewegen* auf **Alle einschalten**. Die Servos fahren dann nacheinander in die Grundstellung, in der der Arm senkrecht steht. Steht er dabei nicht ganz gerade, gleicht der Reiter *Offset* das aus.

## Steuerung

Links zeigt die Oberfläche den digitalen Zwilling, rechts liegen vier Reiter.

| Reiter | |
|---|---|
| **Bewegen** | Jedes Gelenk lässt sich einzeln ein- und ausschalten und über einen Regler oder in Schritten von 1° und 5° bewegen. Dazu kommen Knöpfe zum Öffnen und Schließen des Greifers, das Tempo und **Pose speichern**. Darunter wird der Würfel platziert, entweder über Position und Drehung oder per Klick auf den Boden. |
| **Programm** | Die gespeicherten Posen bilden einen Ablauf, der sich bearbeiten, mit eigenem Tempo abspielen und in einer Schleife wiederholen lässt. Export und Import erfolgen als JSON. |
| **Offset** | Hier wird die Stellung, in der der echte Arm gerade steht, als 0° übernommen. Der Arm bleibt dabei stehen, nur die Zählung verschiebt sich. Gespeicherte Posen werden automatisch umgerechnet. |
| **Konsole** | Die Konsole zeigt die Meldungen des Arduino und nimmt eigene [Befehle](#befehle) entgegen. Von hier führt ein Link zu einem einfachen Servotest ohne 3D-Ansicht. |

| Taste | Wirkung |
|---|---|
| <kbd>P</kbd> | Pose speichern |
| <kbd>Leertaste</kbd> | Stopp |
| <kbd>H</kbd> | Grundstellung |
| <kbd>Esc</kbd> | alle Servos stromlos (Arm vorher festhalten) |

In der 3D-Ansicht dreht Ziehen mit der Maus die Kamera, das Mausrad zoomt, und die Knöpfe *Vorne*, *Seite* und *Oben* springen in feste Ansichten.

<details>
<summary><b>Wenn etwas nicht funktioniert</b></summary>

| Problem | Abhilfe |
|---|---|
| Der Arm wird nicht gefunden. | Ein USB-Datenkabel verwenden (kein reines Ladekabel), einen anderen Anschluss probieren und prüfen, ob die Firmware aufgespielt ist. |
| Die Meldung „Anschluss ist belegt“ erscheint. | Den seriellen Monitor der Arduino IDE schließen, denn es kann immer nur ein Programm verbunden sein. |
| Die Verbindung steht, aber nichts bewegt sich. | Die Servos sind nach dem Start stromlos: *Alle einschalten* drücken und prüfen, ob das Netzteil an ist. |
| Die Servos zucken oder die Gelenke knicken ein. | Meist fehlt die Masse zwischen Netzteil und Arduino, die Strombegrenzung ist zu niedrig oder die Leitungen sind zu dünn. |
| Modell und Arm stehen unterschiedlich. | Im Reiter *Offset* die gerade Stellung als Nullpunkt übernehmen. |
| Der Greifer-Servo wird warm. | Den Greifer nicht dauerhaft auf 0 % drücken, sondern nur so weit schließen, bis der Würfel fest sitzt. |

</details>

## Befehle

Die Firmware versteht einfache Textzeilen über USB mit 115200 Baud und antwortet auf jede Zeile mit einer Zeile JSON. Alle Werte sind Gelenkwinkel in Grad, wobei 0° den senkrecht stehenden Arm bezeichnet. Beim Greifer sind es Prozent, 0 % bedeutet geschlossen.

| Befehl | Wirkung |
|---|---|
| `?` | Zustand: Ist- und Zielwerte, Servowinkel, Tempo und welche Servos eingeschaltet sind |
| `C` | Konfiguration aller Gelenke |
| `J v0 … v5` | alle Gelenke gleichzeitig anfahren |
| `S i v` | Gelenk `i` auf den Wert `v` fahren |
| `V g` | Tempo in Grad pro Sekunde |
| `H` · `X` | Grundstellung · Stopp |
| `E` · `E i` | alle Servos · Servo `i` einschalten |
| `R` · `R i` | alle Servos · Servo `i` stromlos schalten |
| `K i null richtung min max grund` · `W` · `D` | Kalibrierung setzen · im EEPROM speichern · Werkseinstellung laden |
| `T` | Diagnose: misst die Pulsbreite an jedem Servo-Pin |

Intern rechnet die Firmware `Servowinkel = Nullpunkt + Richtung × Gelenkwinkel`. Die Werkseinstellung in `config.h` ist auf den hier gebauten Arm abgeglichen, bei einem neuen Aufbau passt man die Nullpunkte am einfachsten im Reiter *Offset* an. Jedes andere Programm kann den Arm über dasselbe Protokoll steuern, zum Beispiel ein Python-Skript mit `pyserial`:

```python
import json, serial
arm = serial.Serial("/dev/ttyACM0", 115200, timeout=2)   # Windows: "COM3"
arm.write(b"E\n"); print(arm.readline())
arm.write(b"J 20 30 60 70 0 50\n"); print(json.loads(arm.readline()))
```

## Projektstruktur

```
├── cad/
│   ├── RoboterARM_5.0.f3z        Fusion-360-Archiv der Baugruppe
│   └── tools/ExportParts/        Fusion-Skript für STEP, STL und Teileliste
├── firmware/RoboterArm/
│   ├── RoboterArm.ino            Bewegung, Kalibrierung, Befehle
│   └── config.h                  Pins, Nullpunkte, Grenzen, Tempo
├── control/
│   ├── steuerung.py              Startprogramm: findet den Arduino, Webserver
│   └── web/                      digitaler Zwilling und Oberfläche
├── docs/
│   ├── bauanleitung.md
│   └── images/                   Fotos, GIFs, Renderings, Schaltplan
├── tools/                        Renderings, Explosions-GIF und Schaltplan erzeugen
├── LICENSE                       MIT
└── LICENSES/CC-BY-4.0.md
```

Die Renderings und der Schaltplan in `docs/images/` entstehen aus dem Modell: `python3 tools/render.py` erstellt die Renderings samt Explosions-GIF, und `python3 tools/verkabelung.py` zeichnet den Schaltplan aus den Pins in `config.h`.

## Erkenntnisse und Ausblick

Der Arm erfüllt seine Aufgabe zuverlässig, doch im Betrieb haben sich einige Punkte gezeigt, die in einer zweiten Version besser gelöst werden sollen.

**Standfestigkeit.** Der Sternfuß mit vier Beinen ist für die Hebelkräfte des ausgestreckten Arms zu knapp bemessen. Bei manchen Stellungen beginnt der Arm zu kippen und zu ruckeln. Für die Pick-and-Place-Anwendung wurde er deshalb mit einer Schraubzwinge am Tisch befestigt. Eine zweite Version sollte längere und kräftigere Beine erhalten, eher sechs statt vier, oder von vornherein eine Befestigung zum Festschrauben am Tisch vorsehen.

**Greifer.** Der Zahnradgreifer funktioniert, lässt sich aber vereinfachen. Ein Teil der Mechanik in der Mitte hat sich als unnötig erwiesen: Zwei gegenläufige Zahnräder mit direkt daran verschraubten Backen würden ausreichen, wenn die Verschraubung sauber und spielfrei ausgeführt ist. Das spart Teile und macht den Greifer leichter und robuster.

**Kabelführung und Gehäuse.** Die Leitungen laufen derzeit locker am Arm entlang, Arduino und Verkabelung liegen offen neben dem Arm. Integrierte Kanäle oder Clips in den Gliedern würden den Aufbau aufgeräumter machen und verhindern, dass sich Kabel bei großen Drehungen verhaken oder an den Servos ziehen. Der Controller samt Anschlüssen könnte in ein eigenes Gehäuse wandern, idealerweise direkt im Sockel.

**Gewicht und Material.** Viele Bauteile sind massiver als nötig. Mit gezielten Aussparungen, dünneren Wänden und angepasster Füllung lassen sich Gewicht und Material sparen. Ein leichterer Arm entlastet zugleich die Servos in Schulter und Ellbogen und verringert die Kippneigung.

**Antrieb.** Die verwendeten Servos haben spürbares Getriebespiel (Backlash), sodass Stellungen nicht ganz präzise reproduzierbar sind. Optional lässt sich auf hochwertigere Servos mit weniger Spiel und mehr Haltemoment ausweichen, etwa Digitalservos mit Metallgetriebe. Das ist keine Voraussetzung, aber ein naheliegender Schritt zu mehr Genauigkeit. Für einen größeren Arm wäre der nächste Schritt eine andere Antriebsklasse: Schrittmotoren oder Gleichstrommotoren mit Getriebe und Encoder bieten deutlich mehr Kraft und Wiederholgenauigkeit, erfordern aber auch eine andere Elektronik und Ansteuerung.

Auf der Softwareseite bleibt der digitale Zwilling die Grundlage: Änderungen an der Konstruktion fließen über die Fusion-Baugruppe direkt in das 3D-Modell, sodass auch eine überarbeitete Version wieder deckungsgleich im Browser mitläuft.

## Lizenz

| Inhalt | Lizenz |
|---|---|
| Firmware, PC-Steuerung, Werkzeuge | [MIT](LICENSE) |
| CAD-Dateien, 3D-Modell, Dokumentation, Fotos und Bilder | [CC BY 4.0](LICENSES/CC-BY-4.0.md) |
| three.js in `control/web/vendor/three/` | MIT, © three.js authors |

Die Modelle der Kaufteile in der Fusion-Baugruppe (MG995, SG90, Arduino UNO R4 WiFi) stammen von ihren jeweiligen Urhebern und fallen nicht unter diese Lizenzen.

---

<p align="center"><sub>© 2026 Oliver Braun · <a href="https://github.com/olli-br">github.com/olli-br</a> · <a href="http://olli-br.de">olli-br.de</a></sub></p>
