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
//   Firmware – Bewegung, Kalibrierung und Befehle über USB
//
// Projektpfad:
//   firmware/RoboterArm/RoboterArm.ino
//
// Beschreibung:
//   Steuert sechs Servos (Basis, Schulter, Ellbogen, Handgelenk neigen und
//   drehen, Greifer) mit weichen, beschleunigungsbegrenzten Bewegungen.
//   Gerechnet wird in Gelenkwinkeln wie im 3D-Modell. Die Umrechnung auf
//   die Servos (Nullpunkt, Drehrichtung, Grenzen) ist die Kalibrierung; sie
//   wird in der PC-Steuerung ermittelt und im EEPROM gespeichert.
//
//   Befehle kommen als Textzeilen über USB (115200 Baud), jede Antwort ist
//   eine Zeile JSON. Meldungen beginnen mit "#". Übersicht im README.
//
//   Board:  Arduino UNO R4 WiFi (Boardverwalter: Arduino UNO R4 Boards)
//   Bibliotheken: Servo, EEPROM (beide bei der Arduino IDE dabei)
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

#include <Arduino.h>
#include <Servo.h>
#include <EEPROM.h>
#include <math.h>

#include "config.h"

// -----------------------------------------------------------------------------
// Kalibrierung (im EEPROM gespeichert)
// -----------------------------------------------------------------------------

struct Calib {
  float zero;     // Servowinkel bei Gelenkwert 0
  float scale;    // Servograd je Gelenkeinheit (Vorzeichen = Drehrichtung)
  float minVal;   // Grenzen in Gelenkeinheiten
  float maxVal;
  float homeVal;  // Grundstellung
};

struct Stored {
  uint32_t magic;
  uint8_t version;
  uint8_t count;
  Calib c[JOINT_COUNT];
  uint32_t check;
};

static const uint32_t EEPROM_MAGIC = 0x524F4241UL;  // "ROBA"
static const uint8_t EEPROM_VERSION = 2;   // 2: Ellbogen und Greifer andersherum

static Calib cal[JOINT_COUNT];

static uint32_t checksum(const Stored& s) {
  const uint8_t* p = (const uint8_t*)&s;
  uint32_t h = 2166136261UL;  // FNV-1a über alles außer der Prüfsumme
  for (size_t i = 0; i < offsetof(Stored, check); i++) h = (h ^ p[i]) * 16777619UL;
  return h;
}

static void loadDefaults() {
  for (uint8_t i = 0; i < JOINT_COUNT; i++) {
    cal[i] = { JOINTS[i].zero, JOINTS[i].scale, JOINTS[i].minVal, JOINTS[i].maxVal, JOINTS[i].homeVal };
  }
}

static bool loadEeprom() {
  Stored s;
  EEPROM.get(0, s);
  if (s.magic != EEPROM_MAGIC || s.version != EEPROM_VERSION || s.count != JOINT_COUNT || s.check != checksum(s)) {
    return false;
  }
  memcpy(cal, s.c, sizeof(cal));
  return true;
}

static void saveEeprom() {
  Stored s;
  memset(&s, 0, sizeof(s));
  s.magic = EEPROM_MAGIC;
  s.version = EEPROM_VERSION;
  s.count = JOINT_COUNT;
  memcpy(s.c, cal, sizeof(cal));
  s.check = checksum(s);
  EEPROM.put(0, s);
}

// -----------------------------------------------------------------------------
// Servos und Bewegung (intern in Servograd)
// -----------------------------------------------------------------------------

struct Joint {
  Servo servo;
  float pos;      // ausgegebener Servowinkel
  float vel;      // Geschwindigkeit in Grad/s
  float target;   // Ziel-Servowinkel
  bool enabled;
};

static Joint joints[JOINT_COUNT];
static float speedLimit = SPEED_DEFAULT;

static float clamp(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

static float toServo(uint8_t i, float value) { return clamp(cal[i].zero + cal[i].scale * value, 0, 180); }
static float toJoint(uint8_t i, float servoDeg) { return (servoDeg - cal[i].zero) / cal[i].scale; }

static void setJointTarget(uint8_t i, float value) {
  const float lo = fminf(cal[i].minVal, cal[i].maxVal), hi = fmaxf(cal[i].minVal, cal[i].maxVal);
  joints[i].target = toServo(i, clamp(value, lo, hi));
}

static void writeServo(uint8_t i) {
  const JointConfig& c = JOINTS[i];
  const float us = c.minUs + (c.maxUs - c.minUs) * (joints[i].pos / 180.0f);
  joints[i].servo.writeMicroseconds((int)(us + 0.5f));
}

// Ein Servo einschalten. Es springt dabei auf sein aktuelles Ziel, weil die
// echte Stellung eines stromlosen Servos unbekannt ist.
static bool enableJoint(uint8_t i) {
  if (joints[i].enabled) return false;
  joints[i].vel = 0;
  joints[i].pos = joints[i].target;
  joints[i].servo.attach(JOINTS[i].pin, JOINTS[i].minUs, JOINTS[i].maxUs);
  writeServo(i);  // direkt nach attach(), bevor der erste 90°-Puls wirkt
  joints[i].enabled = true;
  return true;
}

static void enableAll() {
  for (uint8_t i = 0; i < JOINT_COUNT; i++)
    if (enableJoint(i)) delay(POWER_ON_STAGGER_MS);  // nacheinander: schont das Netzteil
}

// Pin eines ausgeschalteten Servos fest auf 0 V legen. Ein offener Pin fängt
// Störungen der anderen Servokabel auf, und das stromlose Servo zuckt mit.
static void quietPin(uint8_t i) {
  pinMode(JOINTS[i].pin, OUTPUT);
  digitalWrite(JOINTS[i].pin, LOW);
}

static void releaseJoint(uint8_t i) {
  joints[i].servo.detach();
  quietPin(i);
  joints[i].enabled = false;
  joints[i].vel = 0;
  joints[i].target = joints[i].pos;
}

static void releaseAll() {
  for (uint8_t i = 0; i < JOINT_COUNT; i++) releaseJoint(i);
}

static bool anyEnabled() {
  for (uint8_t i = 0; i < JOINT_COUNT; i++)
    if (joints[i].enabled) return true;
  return false;
}

static bool isMoving() {
  for (uint8_t i = 0; i < JOINT_COUNT; i++)
    if (joints[i].enabled && (fabsf(joints[i].target - joints[i].pos) > 0.01f || joints[i].vel != 0)) return true;
  return false;
}

// Ein Regelschritt: Geschwindigkeit Richtung Ziel anpassen (begrenzte
// Beschleunigung), rechtzeitig abbremsen, Position ausgeben.
static void stepMotion(float dt) {
  for (uint8_t i = 0; i < JOINT_COUNT; i++) {
    Joint& j = joints[i];
    if (!j.enabled) continue;

    const float err = j.target - j.pos;
    if (fabsf(err) < 0.02f && fabsf(j.vel) < 1.0f) {
      if (j.pos != j.target || j.vel != 0) {
        j.pos = j.target;
        j.vel = 0;
        writeServo(i);
      }
      continue;
    }

    const float vBrake = sqrtf(2.0f * ACCEL * fabsf(err));
    const float vWant = copysignf(fminf(speedLimit, vBrake), err);
    const float dvMax = ACCEL * dt;
    j.vel += clamp(vWant - j.vel, -dvMax, dvMax);

    const float step = j.vel * dt;
    if ((err > 0 && step >= err) || (err < 0 && step <= err)) {
      j.pos = j.target;
      j.vel = 0;
    } else {
      j.pos += step;
    }
    writeServo(i);
  }
}

// -----------------------------------------------------------------------------
// Antworten als JSON
// -----------------------------------------------------------------------------

static void printArray(float (*f)(uint8_t)) {
  Serial.print('[');
  for (uint8_t i = 0; i < JOINT_COUNT; i++) {
    if (i) Serial.print(',');
    Serial.print(f(i), 1);
  }
  Serial.print(']');
}

static float jointPos(uint8_t i) { return toJoint(i, joints[i].pos); }
static float jointTarget(uint8_t i) { return toJoint(i, joints[i].target); }
static float servoPos(uint8_t i) { return joints[i].pos; }

static void printState() {
  Serial.print(F("{\"q\":"));
  printArray(jointPos);
  Serial.print(F(",\"t\":"));
  printArray(jointTarget);
  Serial.print(F(",\"s\":"));
  printArray(servoPos);
  Serial.print(F(",\"v\":"));
  Serial.print(speedLimit, 0);
  Serial.print(F(",\"on\":"));
  Serial.print(anyEnabled() ? F("true") : F("false"));
  Serial.print(F(",\"en\":["));
  for (uint8_t i = 0; i < JOINT_COUNT; i++) {
    if (i) Serial.print(',');
    Serial.print(joints[i].enabled ? 1 : 0);
  }
  Serial.print(']');
  Serial.print(F(",\"moving\":"));
  Serial.print(isMoving() ? F("true") : F("false"));
  Serial.println('}');
}

static void printConfig() {
  Serial.print(F("{\"board\":\"UNO R4 WiFi\",\"joints\":["));
  for (uint8_t i = 0; i < JOINT_COUNT; i++) {
    if (i) Serial.print(',');
    Serial.print(F("{\"name\":\""));
    Serial.print(JOINTS[i].name);
    Serial.print(F("\",\"unit\":\""));
    Serial.print(JOINTS[i].unit);
    Serial.print(F("\",\"pin\":"));
    Serial.print(JOINTS[i].pin);
    Serial.print(F(",\"zero\":"));
    Serial.print(cal[i].zero, 1);
    Serial.print(F(",\"scale\":"));
    Serial.print(cal[i].scale, 3);
    Serial.print(F(",\"min\":"));
    Serial.print(cal[i].minVal, 1);
    Serial.print(F(",\"max\":"));
    Serial.print(cal[i].maxVal, 1);
    Serial.print(F(",\"home\":"));
    Serial.print(cal[i].homeVal, 1);
    Serial.print('}');
  }
  Serial.print(F("],\"speed\":{\"min\":"));
  Serial.print(SPEED_MIN, 0);
  Serial.print(F(",\"max\":"));
  Serial.print(SPEED_MAX, 0);
  Serial.println(F("}}"));
}

static void printError(const __FlashStringHelper* msg) {
  Serial.print(F("{\"err\":\""));
  Serial.print(msg);
  Serial.println(F("\"}"));
}

// -----------------------------------------------------------------------------
// Befehle
// -----------------------------------------------------------------------------
//   ?                       Zustand
//   C                       Konfiguration und Kalibrierung
//   J v0 v1 … v5            Gelenkwerte anfahren (alle oder die ersten n);
//                           stromlose Servos bekommen nur das Ziel
//   S i v                   Gelenk i auf Wert v (schaltet Servo i ein)
//   V g                     Geschwindigkeit in Grad/s
//   H                       Grundstellung (nur eingeschaltete Servos fahren)
//   X                       Stopp
//   R / R i                 alle Servos / Servo i stromlos (Arm abstützen!)
//   E / E i                 alle Servos nacheinander / Servo i einschalten
//   P i s                   Kalibrieren: Servo i direkt auf Servowinkel s
//                           (schaltet Servo i ein)
//   K i zero scale min max home   Kalibrierung eines Gelenks setzen
//   T                       Diagnose: misst an jedem Servo-Pin die ausgegebene
//                           Pulsbreite in µs (0 = kein Signal)
//   W                       Kalibrierung im EEPROM speichern
//   D                       Werkseinstellungen aus config.h laden

// Liest bis zu maxCount Zahlen aus args. Gibt die Anzahl zurück.
static uint8_t parseNumbers(const char* args, float* out, uint8_t maxCount) {
  uint8_t n = 0;
  const char* p = args;
  while (*p && n < maxCount) {
    while (*p == ' ' || *p == ',' || *p == '\t') p++;
    if (!*p) break;
    char* end;
    const float v = strtod(p, &end);
    if (end == p) break;
    out[n++] = v;
    p = end;
  }
  return n;
}

static bool jointIndex(float f, uint8_t& i) {
  const int n = (int)f;
  if (n < 0 || n >= JOINT_COUNT || n != f) return false;
  i = (uint8_t)n;
  return true;
}

static void handleCommand(char* line) {
  while (*line == ' ') line++;
  if (!*line) return;

  const char cmd = toupper(line[0]);
  const char* args = line + 1;
  float v[JOINT_COUNT];
  uint8_t i;

  switch (cmd) {
    case '?':
      break;

    case 'C':
      printConfig();
      return;

    case 'J': {
      const uint8_t n = parseNumbers(args, v, JOINT_COUNT);
      if (n == 0) return printError(F("J braucht Gelenkwerte"));
      for (uint8_t k = 0; k < n; k++) setJointTarget(k, v[k]);
      break;
    }

    case 'S':
      if (parseNumbers(args, v, 2) != 2 || !jointIndex(v[0], i)) return printError(F("S braucht Gelenk und Wert"));
      setJointTarget(i, v[1]);
      enableJoint(i);
      break;

    case 'P':
      if (parseNumbers(args, v, 2) != 2 || !jointIndex(v[0], i)) return printError(F("P braucht Gelenk und Servowinkel"));
      joints[i].target = clamp(v[1], 0, 180);
      enableJoint(i);
      break;

    case 'V':
      if (parseNumbers(args, v, 1) != 1) return printError(F("V braucht Grad/s"));
      speedLimit = clamp(v[0], SPEED_MIN, SPEED_MAX);
      break;

    case 'H':
      for (uint8_t k = 0; k < JOINT_COUNT; k++) setJointTarget(k, cal[k].homeVal);
      break;

    case 'X':
      for (uint8_t k = 0; k < JOINT_COUNT; k++) {
        joints[k].target = joints[k].pos;
        joints[k].vel = 0;
      }
      break;

    case 'R':
      if (parseNumbers(args, v, 1) == 1) {
        if (!jointIndex(v[0], i)) return printError(F("R i: Gelenk 0 bis 5"));
        releaseJoint(i);
      } else {
        releaseAll();
      }
      break;

    case 'E':
      if (parseNumbers(args, v, 1) == 1) {
        if (!jointIndex(v[0], i)) return printError(F("E i: Gelenk 0 bis 5"));
        enableJoint(i);
      } else {
        enableAll();
      }
      break;

    case 'K': {
      if (parseNumbers(args, v, 6) != 6 || !jointIndex(v[0], i)) return printError(F("K braucht Gelenk zero scale min max home"));
      if (v[2] == 0 || v[1] < 0 || v[1] > 180 || v[3] >= v[4]) return printError(F("Kalibrierung ungültig"));
      cal[i] = { v[1], v[2], v[3], v[4], clamp(v[5], v[3], v[4]) };
      printConfig();
      return;
    }

    case 'T': {
      // Pulsbreite am Pin selbst nachmessen: zeigt, ob das Signal wirklich rausgeht
      Serial.print(F("{\"pulse\":["));
      for (uint8_t k = 0; k < JOINT_COUNT; k++) {
        if (k) Serial.print(',');
        Serial.print(joints[k].enabled ? pulseIn(JOINTS[k].pin, HIGH, 30000UL) : 0UL);
      }
      Serial.print(F("],\"want\":["));
      for (uint8_t k = 0; k < JOINT_COUNT; k++) {
        if (k) Serial.print(',');
        Serial.print(joints[k].enabled ? joints[k].servo.readMicroseconds() : 0);
      }
      Serial.println(F("]}"));
      return;
    }

    case 'W':
      saveEeprom();
      Serial.println(F("# Kalibrierung gespeichert"));
      printConfig();
      return;

    case 'D':
      loadDefaults();
      Serial.println(F("# Werkseinstellungen geladen (noch nicht gespeichert)"));
      printConfig();
      return;

    default:
      return printError(F("unbekannter Befehl"));
  }
  printState();
}

static void pollSerial() {
  static char buf[96];
  static uint8_t len = 0;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      buf[len] = 0;
      handleCommand(buf);
      len = 0;
    } else if (len < sizeof(buf) - 1) {
      buf[len++] = c;
    }
  }
}

// -----------------------------------------------------------------------------
// Start und Hauptschleife
// -----------------------------------------------------------------------------

void setup() {
  Serial.begin(SERIAL_BAUD);
  const uint32_t t0 = millis();
  while (!Serial && millis() - t0 < 1500) {}
  Serial.println(F("# Mikroservo-Roboterarm"));

  if (loadEeprom()) {
    Serial.println(F("# Kalibrierung aus dem EEPROM geladen"));
  } else {
    loadDefaults();
    Serial.println(F("# Keine Kalibrierung im EEPROM, Werkseinstellungen aus config.h"));
  }

  for (uint8_t i = 0; i < JOINT_COUNT; i++) {
    joints[i].pos = joints[i].target = toServo(i, cal[i].homeVal);
    joints[i].vel = 0;
    joints[i].enabled = false;
  }
  for (uint8_t i = 0; i < JOINT_COUNT; i++) quietPin(i);
  if (POWER_ON_AT_BOOT) {
    enableAll();  // nacheinander in die Grundstellung
    Serial.println(F("# Bereit, Servos eingeschaltet"));
  } else {
    Serial.println(F("# Bereit, Servos stromlos (mit E einschalten)"));
  }
}

void loop() {
  static uint32_t last = millis();
  const uint32_t now = millis();
  if (now - last >= TICK_MS) {
    // dt begrenzen, falls loop() kurz blockiert war (z. B. beim Einschalten)
    stepMotion(fminf((now - last) / 1000.0f, 0.05f));
    last = now;
  }
  pollSerial();
}
