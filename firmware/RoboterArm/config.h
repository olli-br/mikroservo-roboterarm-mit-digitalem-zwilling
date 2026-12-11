// =============================================================================
// Mikroservo-Roboterarm | Firmware Arduino UNO R4 WiFi
// =============================================================================
//
// Projekt:
//   3D-gedruckter Roboterarm mit fünf Achsen, Zahnradgreifer und digitalem
//   Zwilling: konstruiert in Fusion 360, gesteuert von einem Arduino UNO R4
//   WiFi, im Browser als 3D-Modell live mitbewegt
//
// Teilbereich:
//   Firmware – Einstellungen
//
// Projektpfad:
//   firmware/RoboterArm/config.h
//
// Beschreibung:
//   Pins, Werkseinstellungen der Kalibrierung und Bewegungsgrenzen. Die
//   Kalibrierung wird normalerweise in der PC-Steuerung ermittelt und im
//   EEPROM des Arduino gespeichert. Die Werte hier gelten nur, solange dort
//   noch nichts gespeichert ist (oder nach dem Befehl "D").
//
// Autor:      Oliver Braun
// GitHub:     https://github.com/olli-br
// Repository: https://github.com/olli-br/mikroservo-roboterarm-mit-digitalem-zwilling
// Webseite:   http://olli-br.de
// Jahr:       2026
//
// Copyright (c) 2026 Oliver Braun
// SPDX-License-Identifier: MIT
// Lizenztext: LICENSE im Hauptordner des Repositorys
// =============================================================================

#pragma once
#include <stdint.h>

// -----------------------------------------------------------------------------
// Gelenke
// -----------------------------------------------------------------------------
// Alle Werte sind Gelenkwerte wie im 3D-Modell: 0° = Arm senkrecht nach oben,
// so wie er in der Fusion-Baugruppe steht. Beim Greifer 0 % = zu, 100 % = offen.
//
// Umrechnung auf das Servo:  Servowinkel = zero + scale × Gelenkwert
//   zero   Servowinkel (0 … 180°), bei dem das Gelenk auf 0 steht
//   scale  +1 oder −1 bei Drehgelenken (Drehrichtung),
//          beim Greifer: Servograd von "zu" bis "offen" geteilt durch 100
//
// Die Reihenfolge ist die Reihenfolge in der PC-Steuerung und im Befehl "J".
// Servos: 4 × MG995 (Basis, Schulter, Ellbogen, Handgelenk neigen) und
// 2 × SG90 (Handgelenk drehen, Greifer), alle 180°, 500 … 2500 µs.

struct JointConfig {
  const char* name;
  const char* unit;
  uint8_t pin;
  uint16_t minUs;   // Pulsbreite bei Servo 0°
  uint16_t maxUs;   // Pulsbreite bei Servo 180°
  float zero;
  float scale;
  float minVal;
  float maxVal;
  float homeVal;
};

static const JointConfig JOINTS[] = {
  // name                 unit  pin  minUs maxUs  zero  scale  min   max  home
  { "Basis",              "°",   3,   500, 2500, 114,   1.0f, -85,  66,   0 },  // MG995, gerade bei Servo 114°
  { "Schulter",           "°",   5,   500, 2500,  80,   1.0f, -80,  80,   0 },  // MG995, gerade bei Servo 80°
  { "Ellbogen",           "°",   6,   500, 2500, 100,  -1.0f, -80,  80,   0 },  // MG995, eingebaut andersherum, gerade bei Servo 100°
  { "Handgelenk neigen",  "°",   9,   500, 2500, 100,   1.0f, -80,  80,   0 },  // MG995, gerade bei Servo 100°
  { "Handgelenk drehen",  "°",  10,   500, 2500, 100,   1.0f, -85,  80,   0 },  // SG90, gerade bei Servo 100°
  { "Greifer",            "%",  11,   500, 2500,  20,  -0.2f,   0, 100,  50 },  // SG90, 0 % = zu (Servo 20°), 100 % = offen (Servo 0°)
};

static const uint8_t JOINT_COUNT = sizeof(JOINTS) / sizeof(JOINTS[0]);

// -----------------------------------------------------------------------------
// Bewegung
// -----------------------------------------------------------------------------
// Jedes Gelenk fährt mit begrenzter Geschwindigkeit und Beschleunigung auf
// sein Ziel zu. Das hält die Mikroservos ruhig und schont die Getriebe.

static const float SPEED_DEFAULT = 45.0f;   // Grad pro Sekunde (Servo)
static const float SPEED_MIN     = 5.0f;
static const float SPEED_MAX     = 180.0f;
static const float ACCEL         = 180.0f;  // Grad pro Sekunde²
static const uint16_t TICK_MS    = 10;      // Regeltakt

// Servos nacheinander einschalten, damit der Einschaltstrom das Netzteil
// nicht überlastet (Millisekunden zwischen zwei Servos).
static const uint16_t POWER_ON_STAGGER_MS = 250;

// Servos beim Start einschalten?  false = alle bleiben stromlos, bis die
// PC-Steuerung sie einschaltet (einzeln mit "E i" oder alle mit "E").
// So lässt sich beim Einrichten ein Servo nach dem anderen prüfen.
static const bool POWER_ON_AT_BOOT = false;

// -----------------------------------------------------------------------------
// USB
// -----------------------------------------------------------------------------
#define SERIAL_BAUD 115200
