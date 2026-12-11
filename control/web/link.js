// =============================================================================
// Mikroservo-Roboterarm | Digitaler Zwilling und PC-Steuerung
// =============================================================================
//
// Projekt:
//   3D-gedruckter Roboterarm mit fünf Achsen, Zahnradgreifer und digitalem
//   Zwilling: konstruiert in Fusion 360, gesteuert von einem Arduino UNO R4
//   WiFi, im Browser als 3D-Modell live mitbewegt
//
// Teilbereich:
//   Verbindung zum Arm: Startprogramm, Web Serial und Demo ohne Hardware
//
// Projektpfad:
//   control/web/link.js
//
// Beschreibung:
//   Alle Verbindungen haben dieselbe Schnittstelle: send(Befehl) liefert die
//   Antwort der Firmware als Objekt.
//     BridgeLink  über das Startprogramm control/steuerung.py (empfohlen,
//                 jeder Browser, findet den Arduino selbst)
//     SerialLink  direkt per Web Serial, wenn index.html ohne Startprogramm
//                 in Chrome oder Edge geöffnet wird
//     DemoLink    bildet die Firmware im Browser nach (gleiche Bewegung,
//                 gleiche Befehle, Kalibrierung im localStorage)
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

"use strict";

/* ---------------------------------------------------------------- Startprogramm */

/* Verbindung über control/steuerung.py: das Programm hält den USB-Anschluss,
   der Browser schickt die Befehle per HTTP. Geht in jedem Browser. */
const Bridge = {
  async status() {
    const r = await fetch("/api/status", { cache: "no-store" });
    if (!r.ok) throw new Error("Startprogramm antwortet nicht");
    return r.json();
  },
  async post(path, body) {
    const r = await fetch(path, { method: "POST", body: body === undefined ? "" : body });
    return r.json();
  },
  /* Läuft die Seite über das Startprogramm? */
  async available() {
    if (!location.protocol.startsWith("http")) return false;
    try { await this.status(); return true; } catch (e) { return false; }
  },
};

class BridgeLink {
  constructor(st) { this.name = st.device.replace(/^\/dev\/(cu\.)?/, ""); this.kind = "on"; this.onLine = null; this.onLost = null; }
  async send(cmd) {
    let r;
    try { r = await Bridge.post("/api/cmd", cmd); }
    catch (e) { if (this.onLost) this.onLost("Startprogramm beendet. Bitte python3 control/steuerung.py neu starten."); throw new Error("Startprogramm nicht erreichbar"); }
    (r.messages || []).forEach(m => this.onLine && this.onLine(m));
    if (r.error) {
      if (r.connected === false && this.onLost) this.onLost(r.error);
      throw new Error(r.error);
    }
    return r.reply;
  }
  async close() {}
}

/* ---------------------------------------------------------------- Web Serial (Chrome, Edge) */

class SerialLink {
  constructor() { this.name = "USB"; this.kind = "on"; this.pending = []; this.onLine = null; this.onLost = null; }

  async open() {
    this.port = await navigator.serial.requestPort();
    try {
      await this.port.open({ baudRate: 115200 });
    } catch (e) {
      // "The port is already open": von einem früheren Versuch in dieser Seite noch offen
      if (e.name !== "InvalidStateError") throw e;
      try { await this.port.close(); } catch (x) {}
      await this.port.open({ baudRate: 115200 });
    }
    this.writer = this.port.writable.getWriter();
    this.reading = this.readLoop();
  }

  async readLoop() {
    const dec = new TextDecoder();
    let buf = "";
    while (this.port && this.port.readable) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) return;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            this.handleLine(line);
          }
        }
      } catch (e) {
        if (this.port && this.onLost) this.onLost("USB-Verbindung unterbrochen. Kabel prüfen.");
        return;
      } finally {
        this.reader.releaseLock();
      }
    }
  }

  handleLine(line) {
    if (!line) return;
    if (line[0] !== "{") { if (this.onLine) this.onLine(line); return; }
    let data;
    try { data = JSON.parse(line); } catch (e) { return; }
    const p = this.pending.shift();
    if (p) { clearTimeout(p.t); p.res(data); }
  }

  send(cmd) {
    return new Promise((res, rej) => {
      const p = { res, t: 0 };
      p.t = setTimeout(() => { this.pending = this.pending.filter(x => x !== p); rej(new Error("keine Antwort")); }, 3000);
      this.pending.push(p);
      this.writer.write(new TextEncoder().encode(cmd + "\n")).catch(rej);
    });
  }

  async close() {
    try { await this.reader?.cancel(); await this.reading; } catch (e) {}
    try { this.writer?.releaseLock(); await this.port?.close(); } catch (e) {}
    this.port = null;
  }
}

/* ---------------------------------------------------------------- Demo */

/* Werkseinstellungen wie in firmware/RoboterArm/config.h */
const DEMO_JOINTS = [
  { name: "Basis", unit: "°", pin: 3, zero: 90, scale: 1, min: -85, max: 85, home: 0 },
  { name: "Schulter", unit: "°", pin: 5, zero: 90, scale: 1, min: -80, max: 80, home: 0 },
  { name: "Ellbogen", unit: "°", pin: 6, zero: 90, scale: -1, min: -80, max: 80, home: 0 },
  { name: "Handgelenk neigen", unit: "°", pin: 9, zero: 90, scale: 1, min: -80, max: 80, home: 0 },
  { name: "Handgelenk drehen", unit: "°", pin: 10, zero: 90, scale: 1, min: -85, max: 85, home: 0 },
  { name: "Greifer", unit: "%", pin: 11, zero: 20, scale: -.2, min: 0, max: 100, home: 50 },
];
const DEMO_SPEED = { min: 5, max: 180 }, DEMO_ACCEL = 180, DEMO_STORE = "roboterarm.demo.kalibrierung.2";

class DemoLink {
  constructor() {
    this.name = "Demo"; this.kind = "demo";
    this.cal = DEMO_JOINTS.map(j => ({ ...j }));
    try { const s = JSON.parse(localStorage.getItem(DEMO_STORE)); if (Array.isArray(s) && s.length === this.cal.length) this.cal = s; } catch (e) {}
    this.j = this.cal.map((c, i) => { const s = this.toServo(i, c.home); return { pos: s, vel: 0, target: s }; });
    this.v = 45; this.en = this.j.map(() => 1); this.last = performance.now();
    this.timer = setInterval(() => this.tick(), 10);
  }
  clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  toServo(i, v) { return this.clamp(this.cal[i].zero + this.cal[i].scale * v, 0, 180); }
  toJoint(i, s) { return (s - this.cal[i].zero) / this.cal[i].scale; }
  setTarget(i, v) {
    const c = this.cal[i];
    this.j[i].target = this.toServo(i, this.clamp(v, Math.min(c.min, c.max), Math.max(c.min, c.max)));
  }
  tick() {
    const now = performance.now(), dt = Math.min((now - this.last) / 1000, .05); this.last = now;
    const A = DEMO_ACCEL;
    for (const [k, j] of this.j.entries()) {
      if (!this.en[k]) continue;
      const err = j.target - j.pos;
      if (Math.abs(err) < .02 && Math.abs(j.vel) < 1) { j.pos = j.target; j.vel = 0; continue; }
      const want = Math.sign(err) * Math.min(this.v, Math.sqrt(2 * A * Math.abs(err)));
      j.vel += this.clamp(want - j.vel, -A * dt, A * dt);
      const s = j.vel * dt;
      if ((err > 0 && s >= err) || (err < 0 && s <= err)) { j.pos = j.target; j.vel = 0; } else j.pos += s;
    }
  }
  enable(k) { if (!this.en[k]) { this.en[k] = 1; this.j[k].pos = this.j[k].target; this.j[k].vel = 0; } }
  r1(x) { return Math.round(x * 10) / 10; }
  state() {
    return {
      q: this.j.map((j, i) => this.r1(this.toJoint(i, j.pos))),
      t: this.j.map((j, i) => this.r1(this.toJoint(i, j.target))),
      s: this.j.map(j => this.r1(j.pos)),
      v: this.v, on: this.en.some(Boolean), en: [...this.en],
      moving: this.j.some((j, k) => this.en[k] && (Math.abs(j.target - j.pos) > .01 || j.vel !== 0)),
    };
  }
  config() { return { board: "Demo", joints: this.cal.map(c => ({ ...c })), speed: DEMO_SPEED }; }

  async send(cmd) {
    await new Promise(r => setTimeout(r, 12));
    const line = cmd.trim(), c = (line[0] || "").toUpperCase();
    const n = (line.slice(1).match(/-?\d+(\.\d+)?/g) || []).map(Number);
    const idx = x => Number.isInteger(x) && x >= 0 && x < this.j.length;
    switch (c) {
      case "?": return this.state();
      case "C": return this.config();
      case "J": if (!n.length) return { err: "J braucht Gelenkwerte" }; n.slice(0, this.j.length).forEach((v, i) => this.setTarget(i, v)); return this.state();
      case "S": if (n.length < 2 || !idx(n[0])) return { err: "S braucht Gelenk und Wert" }; this.setTarget(n[0], n[1]); this.enable(n[0]); return this.state();
      case "P": if (n.length < 2 || !idx(n[0])) return { err: "P braucht Gelenk und Servowinkel" }; this.j[n[0]].target = this.clamp(n[1], 0, 180); this.enable(n[0]); return this.state();
      case "V": if (!n.length) return { err: "V braucht Grad/s" }; this.v = this.clamp(n[0], DEMO_SPEED.min, DEMO_SPEED.max); return this.state();
      case "H": this.cal.forEach((k, i) => this.setTarget(i, k.home)); return this.state();
      case "X": this.j.forEach(j => { j.target = j.pos; j.vel = 0; }); return this.state();
      case "R": (n.length ? [n[0]] : this.j.map((x, k) => k)).filter(idx).forEach(k => { this.en[k] = 0; this.j[k].target = this.j[k].pos; this.j[k].vel = 0; }); return this.state();
      case "E": (n.length ? [n[0]] : this.j.map((x, k) => k)).filter(idx).forEach(k => this.enable(k)); return this.state();
      case "K": {
        if (n.length < 6 || !idx(n[0])) return { err: "K braucht Gelenk zero scale min max home" };
        const [i, zero, scale, min, max, home] = n;
        if (scale === 0 || zero < 0 || zero > 180 || min >= max) return { err: "Kalibrierung ungültig" };
        Object.assign(this.cal[i], { zero, scale, min, max, home: this.clamp(home, min, max) });
        return this.config();
      }
      case "W": try { localStorage.setItem(DEMO_STORE, JSON.stringify(this.cal)); } catch (e) {} return this.config();
      case "D": this.cal = DEMO_JOINTS.map(j => ({ ...j })); return this.config();
    }
    return { err: "unbekannter Befehl" };
  }
  async close() { clearInterval(this.timer); }
}
