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
//   Programmlogik der Steuerung: Bewegen, Programm, 3D-Ansicht
//
// Projektpfad:
//   control/web/app.js
//
// Beschreibung:
//   Alle Befehle laufen nacheinander über send(). Die Regler schicken immer
//   nur ihren neuesten Stand, sobald die Leitung frei ist; dazwischen wird der
//   Zustand abgefragt. Das 3D-Modell zeigt die vom Arm gemeldete Stellung.
//
//   Bewegen    Gelenke einzeln ein/aus, Regler, Tempo, Pose speichern
//   Programm   Ablauf aus Posen (umbenennen, sortieren, überschreiben),
//              Abspielen mit eigenem Tempo, auf Wunsch in Schleife
//   Offset     Nullpunkte an den echten Arm anpassen (K, W)
//   Konsole    Meldungen des Arduino und eigene Befehle
//   Würfel     15-mm-Würfel frei hinstellen, der Greifer kann ihn greifen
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
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const KEYS = ["b", "q1", "q2", "q3", "r", "g"];   // Firmware-Gelenk -> 3D-Gelenk
const GRIP = 5;
const SHORT = ["Ba", "Sc", "El", "HN", "HD", "Gr"];
const fmt = (v, u) => Math.round(v) + (u === "%" ? " %" : "°");
const GRIP_OPEN = 70, GRIP_CLOSED = 10;           // Greifer auf / zu in %

/* ---------------------------------------------------------------- Zustand */

let link = null, cfg = null, state = null;
let busy = false, poseDirty = false, playing = false;
let tab = "move";
const ui = [];

function log(msg, cls) {
  const el = $("#log"), line = document.createElement("div");
  line.textContent = msg; if (cls) line.className = cls;
  el.appendChild(line);
  while (el.childNodes.length > 400) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}
function hint(msg) { $("#hint").textContent = msg; }

let chain = Promise.resolve();
function send(cmd, quiet) {
  if (!link) return Promise.reject(new Error("nicht verbunden"));
  const run = async () => {
    busy = true;
    try {
      const r = await link.send(cmd);
      if (r.err) log("» " + cmd + "  →  " + r.err, "e");
      else if (!quiet) log("» " + cmd, "s");
      if (r.joints) applyConfig(r);
      if (r.q) applyState(r);
      return r;
    } catch (e) {
      log("» " + cmd + "  →  " + e.message, "e");
      throw e;
    } finally { busy = false; }
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

/* ---------------------------------------------------------------- 3D-Ansicht */

const canvas = $("#gl");
const view = ARM3D.createView(canvas, { onPick: hit => cubePick(hit) });
let arm = null;
const shown = { b: 0, q1: 0, q2: 0, q3: 0, r: 0, g: .5 };

ARM3D.loadArm().then(a => { arm = a; view.scene.add(a.root); }).catch(e => log("3D-Modell: " + e.message, "e"));

function wantedPose() {
  const q = state ? state.q : (cfg ? cfg.joints.map(j => j.home) : [0, 0, 0, 0, 0, 50]);
  const out = {};
  KEYS.forEach((k, i) => out[k] = k === "g" ? (q[i] ?? 0) / 100 : (q[i] ?? 0));
  return out;
}

let last = performance.now();
const camGoal = { yaw: null, pitch: null };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  view.resize();
  if (camGoal.yaw !== null) {
    const k = 1 - Math.exp(-dt * 8);
    view.view.yaw += (camGoal.yaw - view.view.yaw) * k; view.view.pitch += (camGoal.pitch - view.view.pitch) * k;
    if (Math.abs(camGoal.yaw - view.view.yaw) + Math.abs(camGoal.pitch - view.view.pitch) < .002) camGoal.yaw = null;
  }
  if (arm) {
    const w = wantedPose(), k = 1 - Math.exp(-dt * 14);
    for (const key of KEYS) { shown[key] += (w[key] - shown[key]) * k; arm.J[key] = shown[key]; }
    if (cubeHeld) arm.J.g = Math.max(arm.J.g, holdG());   // Finger liegen am Würfel an
    arm.apply();
    updateCube(dt);
    const p = arm.tip();
    $("#tipX").textContent = Math.round(p.x * 1000);
    $("#tipZ").textContent = Math.round(-p.z * 1000);
    $("#tipY").textContent = Math.round(p.y * 1000);
  }
  view.render();
}
requestAnimationFrame(frame);

function lookFrom(yaw, pitch) {
  // kürzester Weg um die Hochachse
  const tau = Math.PI * 2; let d = (yaw - view.view.yaw) % tau;
  if (d > Math.PI) d -= tau; if (d < -Math.PI) d += tau;
  camGoal.yaw = view.view.yaw + d; camGoal.pitch = pitch;
}
$("#viewFront").onclick = () => lookFrom(Math.PI / 2 + .45, .28);
$("#viewSide").onclick = () => lookFrom(Math.PI, .18);
$("#viewTop").onclick = () => lookFrom(Math.PI / 2, 1.42);

function defaultHint() { hint("Ziehen = drehen · Rad = zoomen"); }

/* ---------------------------------------------------------------- Würfel */

/* 15-mm-Würfel auf dem Tisch, um die Hochachse drehbar. Schließt der Greifer,
   während der Würfel zwischen den Fingern liegt, wird er festgeklemmt: Die
   Finger bleiben an seinen Seiten stehen, der Würfel richtet sich zwischen den
   Backen aus und fährt mit. Öffnet der Greifer, fällt er auf den Tisch.
   Koordinaten wie oben links: vor = x, seitlich = −z, gedreht in Grad. */
const CUBE = .015, CUBE_STORE = "roboterarm.wuerfel";
const cube = (() => {
  const face = n => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#e8833a"; g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#1a0f06";
    const P = { 1: [[2, 2]], 2: [[1, 1], [3, 3]], 3: [[1, 1], [2, 2], [3, 3]], 4: [[1, 1], [3, 1], [1, 3], [3, 3]],
      5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]], 6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]] }[n];
    P.forEach(([x, y]) => { g.beginPath(); g.arc(x * 32, y * 32, 11, 0, Math.PI * 2); g.fill(); });
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  };
  const mats = [1, 6, 2, 5, 3, 4].map(n => new THREE.MeshStandardMaterial({ map: face(n), roughness: .5 }));
  const m = new THREE.Mesh(new THREE.BoxGeometry(CUBE, CUBE, CUBE), mats);
  m.castShadow = true; m.receiveShadow = true;
  return m;
})();
view.scene.add(cube);
let cubeHeld = false, cubeVy = 0, prevGap = 1, gHold = null, cubePickMode = false;
const tmpV = new THREE.Vector3();

/* Greiferstellung, bei der die Finger genau am Würfel anliegen */
function holdG() {
  if (gHold === null) { let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (arm.gripGap(m) < CUBE) lo = m; else hi = m; } gHold = hi; }
  return gHold;
}

const cubeYaw = () => { const e = new THREE.Euler().setFromQuaternion(cube.quaternion, "YXZ"); return Math.round(((ARM3D.deg(e.y) % 90) + 90) % 90); };
function cubeText() {
  const p = cube.position;
  $("#cubeInfo").textContent = !cube.visible ? "ausgeblendet" : cubeHeld ? "im Greifer"
    : `liegt bei ${Math.round(p.x * 1000)} vor · ${Math.round(-p.z * 1000)} seitlich · ${cubeYaw()}°`;
}
function cubeFields() {
  $("#cubeX").value = Math.round(cube.position.x * 1000); $("#cubeZ").value = Math.round(-cube.position.z * 1000); $("#cubeR").value = cubeYaw();
}
function cubeSave() {
  try { localStorage.setItem(CUBE_STORE, JSON.stringify({ x: +$("#cubeX").value, z: +$("#cubeZ").value, r: +$("#cubeR").value, on: cube.visible })); } catch (e) {}
}
function cubeRelease() {
  if (!cubeHeld) return;
  view.scene.attach(cube); cubeHeld = false; cubeVy = 0;
  const e = new THREE.Euler().setFromQuaternion(cube.quaternion, "YXZ"); cube.rotation.set(0, e.y, 0);
  cubeText();
}
function cubePlace(x, z, r = +$("#cubeR").value || 0) {
  cubeRelease();
  cube.visible = true; cube.position.set(x / 1000, CUBE / 2, -z / 1000); cube.rotation.set(0, ARM3D.rad(r), 0); cubeVy = 0;
  $("#cubeX").value = Math.round(x); $("#cubeZ").value = Math.round(z); $("#cubeR").value = Math.round(r);
  $("#cubeHide").textContent = "Ausblenden";
  cubeSave(); cubeText();
}
const cubeFromFields = () => cubePlace(+$("#cubeX").value || 0, +$("#cubeZ").value || 0, +$("#cubeR").value || 0);
function cubePick(hit) {
  if (!cubePickMode) return;
  cubePlace(hit.x * 1000, -hit.z * 1000);
  setPickMode(false);
}
function setPickMode(on) {
  cubePickMode = on; $("#cubePick").setAttribute("aria-pressed", on);
  if (on) hint("Auf den Boden klicken, um den Würfel hinzustellen"); else defaultHint();
}

/* Liegt der Würfel zwischen den Fingern? Geprüft im Koordinatensystem des
   Handgelenks: x = Schließrichtung, y = entlang der Finger, z = Fingertiefe.
   Gedreht zählt die halbe Diagonale, damit auch ein schräger Würfel greift. */
const wristLocal = new THREE.Vector3();
function cubeBetweenFingers(open) {
  const w = arm.groups.w, t = arm.tool.position;
  w.updateMatrixWorld(true);
  wristLocal.copy(cube.getWorldPosition(tmpV)); w.worldToLocal(wristLocal);
  const half = CUBE * .71;
  return Math.abs(wristLocal.x - t.x) < open / 2 + half - .002
    && Math.abs(wristLocal.y - t.y) < .02 && Math.abs(wristLocal.z - t.z) < .014;
}
/* Festklemmen: zwischen den Backen mittig und flächig ausrichten */
function cubeGrab() {
  const w = arm.groups.w;
  w.attach(cube);
  cube.position.x = arm.tool.position.x;
  cube.position.z = clamp(cube.position.z, arm.tool.position.z - .006, arm.tool.position.z + .006);
  const e = new THREE.Euler().setFromQuaternion(cube.quaternion, "XYZ"), q = Math.PI / 2;
  cube.rotation.set(Math.round(e.x / q) * q, Math.round(e.y / q) * q, Math.round(e.z / q) * q);
  cubeHeld = true; cubeVy = 0; cubeText();
}

let openGap = 0;
function updateCube(dt) {
  if (!cube.visible) return;
  const gap = arm.gripGap(shown.g), lim = CUBE + .0005;
  if (gap > lim) openGap = Math.max(openGap, gap); else if (!cubeHeld && gap < .002) openGap = 0;
  if (cubeHeld) {
    if (gap > CUBE + .002) { cubeRelease(); openGap = gap; }
  } else {
    if (cube.position.y > CUBE / 2) {                       // fällt auf den Tisch
      cubeVy -= 9.81 * dt;
      cube.position.y = Math.max(CUBE / 2, cube.position.y + cubeVy * dt);
      if (cube.position.y === CUBE / 2) { cubeVy = 0; cubeFields(); cubeSave(); cubeText(); }
    }
    /* Greifer schließt über die Würfelbreite hinaus (auch schnell im Programm):
       dann klemmt er den Würfel, sofern der zwischen den Fingern liegt */
    if (gap <= lim && prevGap > lim && cubeBetweenFingers(Math.max(prevGap, openGap))) cubeGrab();
  }
  prevGap = gap;
}

(() => {
  let s = null; try { s = JSON.parse(localStorage.getItem(CUBE_STORE)); } catch (e) {}
  if (s && Number.isFinite(s.x)) cubePlace(s.x, s.z, s.r || 0); else cubeFromFields();
  if (s && s.on === false) { cube.visible = false; $("#cubeHide").textContent = "Einblenden"; cubeText(); }
})();
$("#cubePlace").onclick = cubeFromFields;
["#cubeX", "#cubeZ", "#cubeR"].forEach(id => $(id).onchange = cubeFromFields);
$("#cubePick").onclick = () => setPickMode(!cubePickMode);
$("#cubeHide").onclick = () => {
  if (cube.visible) { cubeRelease(); cube.visible = false; $("#cubeHide").textContent = "Einblenden"; cubeSave(); cubeText(); }
  else cubeFromFields();
};

/* ---------------------------------------------------------------- Bewegen */

function buildJoints() {
  const box = $("#joints");
  box.innerHTML = ""; ui.length = 0;
  cfg.joints.forEach((c, i) => {
    const row = document.createElement("div");
    row.className = "joint";
    row.innerHTML = `
      <div class="jhead"><button type="button" class="pw" data-needs-link><i></i></button><b></b><span class="jist">–</span><span class="jval">–</span></div>
      <div class="jbody">
        <button type="button" class="step" data-d="-5" data-needs-link>−5</button><button type="button" class="step" data-d="-1" data-needs-link>−1</button>
        <div class="track"><input type="range" step="1" data-needs-link><i class="mark"></i></div>
        <button type="button" class="step" data-d="1" data-needs-link>+1</button><button type="button" class="step" data-d="5" data-needs-link>+5</button>
      </div>`;
    row.querySelector("b").textContent = c.name;
    const u = { i, row, range: row.querySelector("input"), val: row.querySelector(".jval"), ist: row.querySelector(".jist"), mark: row.querySelector(".mark"), pw: row.querySelector(".pw") };
    u.range.setAttribute("aria-label", c.name);
    u.pw.onclick = () => send((isOn(i) ? "R " : "E ") + i);
    u.range.addEventListener("input", () => setJoint(i, +u.range.value));
    row.querySelectorAll("[data-d]").forEach(b => b.onclick = () => setJoint(i, +u.range.value + +b.dataset.d));
    box.appendChild(row); ui.push(u);
  });
  updateRanges();
  setLinkUi();
}

function setJoint(i, v) {
  const j = cfg.joints[i], u = ui[i];
  v = clamp(Math.round(v), Math.ceil(j.min), Math.floor(j.max));
  u.range.value = v; u.val.textContent = fmt(v, j.unit);
  poseDirty = true;
}

function updateRanges() {
  ui.forEach(u => { const c = cfg.joints[u.i]; u.range.min = Math.ceil(c.min); u.range.max = Math.floor(c.max); });
}
function setSliders(v) { v.forEach((a, i) => { const u = ui[i]; if (u) { u.range.value = Math.round(a); u.val.textContent = fmt(+u.range.value, cfg.joints[i].unit); } }); }
const sliders = () => ui.map(u => +u.range.value);
const isOn = i => !!(state && state.en && state.en[i]);

function applyConfig(c) {
  const rebuild = !cfg || cfg.joints.length !== c.joints.length;
  const old = cfg;
  cfg = c;
  if (rebuild) { buildJoints(); buildOffsets(); } else { updateRanges(); updateOffsets(); remapSteps(old.joints, c.joints); }
  $("#spd").min = c.speed.min; $("#spd").max = c.speed.max;
}

function applyState(s) {
  const first = !state;
  state = s;
  const en = s.en || s.q.map(() => s.on ? 1 : 0);
  ui.forEach(u => {
    const c = cfg.joints[u.i], a = s.q[u.i], on = !!en[u.i];
    u.ist.textContent = on ? "ist " + fmt(a, c.unit) : "aus";
    u.mark.style.left = clamp((a - c.min) / (c.max - c.min) * 100, 0, 100) + "%";
    u.mark.hidden = !on;
    u.pw.classList.toggle("on", on); u.row.classList.toggle("on", on);
    u.pw.title = on ? "an: klicken = stromlos" : "aus: klicken = einschalten";
  });
  if (first) setSliders(s.t);
  $("#offHint").hidden = en.some(Boolean);
  if (!playing) { $("#spd").value = s.v; $("#spdOut").textContent = s.v + " °/s"; }
  $("#btnPower").textContent = en.every(Boolean) ? "Alle stromlos" : "Alle einschalten";
}

/* Regler schicken den neuesten Stand, sonst wird der Zustand abgefragt */
async function pump() {
  for (;;) {
    await sleep(30);
    if (!link || !cfg || busy) continue;
    if (poseDirty) {
      poseDirty = false;
      await send("J " + sliders().join(" "), true).catch(() => {});
    } else if (performance.now() - (pump.last || 0) > (state && state.moving ? 80 : 250)) {
      pump.last = performance.now();
      await send("?", true).catch(() => {});
    }
  }
}

async function syncSliders() { const s = await send("?", true).catch(() => null); if (s && s.t) setSliders(s.t); }

/* ---------------------------------------------------------------- Offset */

/* Offset = Gelenkwert, bei dem der echte Arm gerade steht. Übernehmen rechnet
   ihn in den Nullpunkt (Servowinkel bei 0°) ein: zero' = zero + scale × Offset.
   Die Firmware behält dabei den Servowinkel bei, der Arm bewegt sich nicht. */
const OFF_JOINTS = [0, 1, 2, 3, 4], NOMINAL = [85, 80, 80, 80, 85];

function buildOffsets() {
  const box = $("#offs"); box.innerHTML = "";
  OFF_JOINTS.forEach(i => {
    box.insertAdjacentHTML("beforeend", `<b></b><small id="offZ${i}"></small>
      <label><input type="number" id="off${i}" step="1" value="0" data-needs-link>°</label>`);
    box.lastElementChild.previousElementSibling.previousElementSibling.textContent = cfg.joints[i].name;
  });
  updateOffsets(); setLinkUi();
}
function updateOffsets() {
  OFF_JOINTS.forEach(i => { const z = $("#offZ" + i); if (z) z.textContent = "Servo " + Math.round(cfg.joints[i].zero) + "° = 0°"; });
}

/* Gespeicherte Posen auf neue Nullpunkte umrechnen, damit sie dieselbe
   Stellung des echten Arms anfahren */
function remapSteps(a, b) {
  if (!a || !steps.length) return;
  let changed = false;
  steps.forEach(s => s.q = s.q.map((v, i) => {
    const x = a[i], y = b[i];
    if (!x || !y || (x.zero === y.zero && x.scale === y.scale)) return v;
    changed = true;
    return clamp(Math.round((x.zero + x.scale * v - y.zero) / y.scale), y.min, y.max);
  }));
  if (changed) { saveSteps(); log("Gespeicherte Posen auf die neuen Nullpunkte umgerechnet."); }
}

$("#offFromPose").onclick = () => {
  const q = state ? state.q : sliders();
  OFF_JOINTS.forEach(i => $("#off" + i).value = Math.round(q[i]));
};
$("#offApply").onclick = async () => {
  playing = false; poseDirty = false;
  const todo = OFF_JOINTS.map(i => [i, +$("#off" + i).value || 0]).filter(([, o]) => o);
  if (!todo.length) { log("Keine Offsets eingetragen."); return; }
  for (const [i, o] of todo) {
    const c = cfg.joints[i], zero = Math.round((c.zero + c.scale * o) * 10) / 10;
    if (zero < 0 || zero > 180) { log(`${c.name}: Nullpunkt ${zero}° liegt außerhalb 0 … 180°.`, "e"); return; }
    const a = (0 - zero) / c.scale, b = (180 - zero) / c.scale;
    const min = Math.max(-NOMINAL[i], Math.ceil(Math.min(a, b))), max = Math.min(NOMINAL[i], Math.floor(Math.max(a, b)));
    await send(`K ${i} ${zero} ${c.scale} ${min} ${max} ${clamp(0, min, max)}`);
  }
  await send("W");
  OFF_JOINTS.forEach(i => $("#off" + i).value = 0);
  await syncSliders();
  log("Offsets übernommen und im Arduino gespeichert.");
};
$("#offReset").onclick = async () => {
  if (!confirm("Nullpunkte auf die Werkseinstellung aus config.h zurücksetzen?")) return;
  playing = false; poseDirty = false;
  await send("D"); await send("W"); await syncSliders();
};

/* ---------------------------------------------------------------- Verbinden */

/* mode: "bridge" = über das Startprogramm, "serial" = Web Serial, "none" = nur Demo */
let mode = "none", connOpen = false;

function setLinkUi() {
  const on = !!(link && cfg);
  $("#pill").className = "pill " + (on ? link.kind : "");
  $("#linkName").textContent = on ? (link.kind === "demo" ? "Demo ohne Arm" : link.name) : "nicht verbunden";
  $("#btnConn").textContent = on && link.kind !== "demo" ? "Trennen" : "Verbinden";
  $$("[data-needs-link]").forEach(el => el.disabled = !on);
}

function showConn(open, err) {
  connOpen = open;
  $("#conn").hidden = !open;
  $("#connClose").hidden = !link;
  ["bridge", "serial", "none"].forEach(m => $("#mode" + m[0].toUpperCase() + m.slice(1)).hidden = m !== mode);
  $("#connErr").hidden = !err || mode === "bridge";
  $("#connErr").textContent = err || "";
  if (open && mode === "bridge") pollBridge();
}

function showBridgeStatus(st) {
  const set = (id, cls) => $(id).className = cls;
  const any = st.ports.length > 0;
  set("#ckUsb", any ? "ok" : "wait");
  set("#ckFound", st.connected ? "ok" : st.paused ? "" : any ? "bad" : "wait");
  $("#ckFound b").textContent = st.connected ? "Arm gefunden" : st.paused ? "Getrennt" : any ? "Arm antwortet nicht" : "Arm wird gesucht …";
  $("#ckFoundText").textContent = st.connected ? `${st.board} an ${st.device}`
    : st.paused ? "Mit „Verbinden“ wieder verbinden." : (st.error || "Das Startprogramm prüft alle USB-Anschlüsse.");
  $("#bRetry").textContent = st.paused ? "Verbinden" : "Erneut suchen";
  set("#ckPower", st.connected ? "ok" : "");
  const sel = $("#portSel"), cur = sel.value;
  sel.innerHTML = st.ports.map(p => `<option value="${p.device}">${p.name}${p.name.includes(p.device) ? "" : " · " + p.device}</option>`).join("");
  if (cur) sel.value = cur;
  $("#portRow").hidden = st.connected || st.ports.length < 1;
}

let polling = false;
async function pollBridge() {
  if (polling) return;
  polling = true;
  try {
    while (connOpen && mode === "bridge") {
      let st;
      try { st = await Bridge.status(); }
      catch (e) {
        $("#ckFound b").textContent = "Startprogramm beendet";
        $("#ckFoundText").textContent = "python3 control/steuerung.py neu starten und diese Seite neu laden.";
        $("#ckFound").className = "bad";
        await sleep(2000); continue;
      }
      showBridgeStatus(st);
      if (st.connected && !(link instanceof BridgeLink)) {
        if (await useLink(new BridgeLink(st))) { showConn(false); break; }
      }
      await sleep(1000);
    }
  } finally { polling = false; }
}

/* Startprogramm meldet getrennt: still im Hintergrund neu verbinden */
function linkLost(reason) {
  if (!link || link.kind === "demo") return;
  log(reason, "e");
  link = null; cfg = null; state = null; playing = false; setLinkUi(); renderSteps();
  if (mode === "bridge") reconnect(); else showConn(true, reason);
}
async function reconnect() {
  hint("Verbindung weg, verbinde neu …");
  for (let k = 0; k < 15 && !link; k++) {
    await sleep(1000);
    try {
      const st = await Bridge.status();
      if (st.connected && await useLink(new BridgeLink(st))) { defaultHint(); return; }
    } catch (e) {}
  }
  if (!link) showConn(true);
}

let foreign = "";
async function useLink(l) {
  if (link) await link.close();
  link = l; cfg = null; state = null; setLinkUi(); foreign = "";
  l.onLine = line => { log(line); if (!cfg && line[0] !== "#") foreign = line; };
  l.onLost = linkLost;
  try {
    for (let tries = 0; ; tries++) {
      try { const r = await link.send("C"); if (r && r.joints) { applyConfig(r); break; } } catch (e) {}
      if (!(link instanceof SerialLink) || tries > 15) throw new Error("Arm antwortet nicht");
      await sleep(1000);
    }
    setLinkUi();
    log(`Verbunden: ${link.kind === "demo" ? "Demo ohne Arm" : (cfg.board || "Arduino") + " an " + link.name}.`);
    await send("?", true);
    renderSteps();
    return true;
  } catch (e) {
    log(e.message, "e");
    try { await link.close(); } catch (x) {}
    link = null; cfg = null; setLinkUi();
    return false;
  }
}

let connecting = false;
async function connectSerial() {
  if (connecting) return;
  connecting = true;
  const b = $("#bSerial"); b.disabled = true; b.textContent = "Verbinde …";
  try {
    if (link) await disconnect();
    const l = new SerialLink();
    try { await l.open(); }
    catch (e) {
      if (e.name === "NotFoundError") return;
      const busyPort = e.name === "NetworkError" || /open|busy/i.test(e.message);
      showConn(true, busyPort
        ? "Der Anschluss ist belegt. Seriellen Monitor der Arduino IDE schließen, ebenso eine zweite Steuerung oder einen zweiten Tab mit der Steuerung."
        : "USB: " + e.message);
      return;
    }
    log("USB geöffnet, warte auf den Arm …");
    if (await useLink(l)) showConn(false);
    else showConn(true, foreign
      ? `Auf dem Arduino läuft ein anderes Programm (meldet: „${foreign.slice(0, 60)}“). Erst RoboterArm.ino hochladen.`
      : "Der Anschluss antwortet nicht wie der Roboterarm. Ist RoboterArm.ino aufgespielt?");
  } finally {
    connecting = false; b.disabled = false; b.textContent = "Verbinden";
  }
}

async function disconnect() {
  playing = false;
  if (link instanceof BridgeLink) await Bridge.post("/api/disconnect").catch(() => {});
  if (link) await link.close();
  link = null; cfg = null; state = null; setLinkUi(); renderSteps();
  log("Getrennt.");
}

async function startDemo() { if (await useLink(new DemoLink())) showConn(false); }

/* ---------------------------------------------------------------- Programm */

const PROG = "roboterarm.programm";
let steps = [];
try {
  steps = JSON.parse(localStorage.getItem(PROG) || "null");
  if (!Array.isArray(steps)) {          // ältere Fassung: nur Gelenkwerte
    const old = JSON.parse(localStorage.getItem("roboterarm.posen") || "[]");
    steps = old.filter(Array.isArray).map((q, k) => ({ name: "Pose " + (k + 1), q }));
  }
} catch (e) { steps = []; }
/* Ab Firmware-Kalibrierung 2 laufen Ellbogen und Greifer andersherum (Greifer 0 % = zu).
   Ältere Programme einmal umrechnen, damit der Arm dieselben Stellungen anfährt. */
const PROG_VERSION = 2;
const upgradeSteps = list => list.map(x => ({ ...x, q: x.q.map((v, i) => i === 2 ? -v : i === 5 ? 100 - v : v) }));
if (localStorage.getItem(PROG + ".version") !== String(PROG_VERSION)) {
  if (steps.length) steps = upgradeSteps(steps);
  try { localStorage.setItem(PROG, JSON.stringify(steps)); localStorage.setItem(PROG + ".version", String(PROG_VERSION)); } catch (e) {}
}
let curStep = -1;

function saveSteps() { try { localStorage.setItem(PROG, JSON.stringify(steps)); } catch (e) {} renderSteps(); }

function summary(q) {
  return q.map((v, i) => SHORT[i] + " " + Math.round(v) + (i === GRIP ? "%" : "")).join(" · ");
}

let dragFrom = -1;
function renderSteps() {
  const ol = $("#steps"); ol.innerHTML = "";
  $("#stepsEmpty").hidden = steps.length > 0;
  $("#progInfo").textContent = steps.length ? steps.length + " Schritte" : "";
  const on = !!(link && cfg);
  steps.forEach((s, i) => {
    const li = document.createElement("li");
    li.draggable = true;
    if (i === curStep) li.className = "cur";
    li.innerHTML = `<div class="nm"><input aria-label="Name"><small></small></div>
      <div class="acts">
        <button type="button" data-a="go" title="anfahren">▶</button>
        <button type="button" data-a="set" title="mit der aktuellen Stellung überschreiben">⟳</button>
        <button type="button" data-a="dup" title="verdoppeln">⧉</button>
        <button type="button" data-a="del" title="löschen">✕</button>
      </div>`;
    const name = li.querySelector("input");
    name.value = s.name; li.querySelector("small").textContent = summary(s.q);
    name.onchange = () => { s.name = name.value.trim() || "Pose"; saveSteps(); };
    name.onmousedown = () => { li.draggable = false; };
    name.onblur = () => { li.draggable = true; };
    li.querySelectorAll("[data-a]").forEach(b => {
      if (b.dataset.a === "go" || b.dataset.a === "set") b.disabled = !on || playing;
      b.onclick = () => stepAction(b.dataset.a, i);
    });
    li.ondragstart = e => { dragFrom = i; li.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; };
    li.ondragend = () => { dragFrom = -1; renderSteps(); };
    li.ondragover = e => { e.preventDefault(); li.classList.add("over"); };
    li.ondragleave = () => li.classList.remove("over");
    li.ondrop = e => {
      e.preventDefault();
      if (dragFrom < 0 || dragFrom === i) return;
      const [m] = steps.splice(dragFrom, 1); steps.splice(i, 0, m); dragFrom = -1; saveSteps();
    };
    ol.appendChild(li);
  });
  $("#btnPlay").textContent = playing ? "■ Anhalten" : "▶ Abspielen";
}

function stepAction(a, i) {
  const s = steps[i];
  if (a === "go") { setSliders(s.q); poseDirty = true; }
  if (a === "set") { s.q = sliders(); saveSteps(); log(`„${s.name}“ überschrieben.`); }
  if (a === "dup") { steps.splice(i + 1, 0, { name: s.name + " (2)", q: [...s.q] }); saveSteps(); }
  if (a === "del") { steps.splice(i, 1); saveSteps(); }
}

function savePose() {
  steps.push({ name: "Pose " + (steps.length + 1), q: sliders() });
  saveSteps(); log(`Pose ${steps.length} gespeichert.`);
}

async function waitStill() {
  await sleep(120);
  for (;;) {
    if (!playing || !link) return;
    const s = await send("?", true).catch(() => null);
    if (s && !s.moving) return;
    await sleep(60);
  }
}

async function play() {
  if (playing) { playing = false; return; }
  if (!steps.length) { log("Keine Schritte zum Abspielen.", "e"); return; }
  if (!state || !state.en.every(Boolean)) { log("Erst alle Servos einschalten (Reiter Bewegen).", "e"); hint("Erst alle Servos einschalten."); return; }
  playing = true; renderSteps();
  const before = state.v;
  await send("V " + $("#progSpd").value, true).catch(() => {});
  try {
    do {
      for (let i = 0; i < steps.length && playing; i++) {
        curStep = i; renderSteps(); setSliders(steps[i].q);
        await send("J " + steps[i].q.join(" "), true);
        await waitStill();
        if (playing) await sleep(250);
      }
    } while (playing && $("#loop").checked);
  } catch (e) {}
  playing = false; curStep = -1;
  if (link) await send("V " + before, true).catch(() => {});
  renderSteps();
}

/* ---------------------------------------------------------------- Ereignisse */

$$(".tabs button").forEach(b => b.onclick = () => {
  tab = b.dataset.tab;
  $$(".tabs button").forEach(x => x.setAttribute("aria-selected", x === b));
  ["move", "prog", "off", "log"].forEach(t => $("#tab-" + t).hidden = t !== tab);
});

$("#btnConn").onclick = () => (link && link.kind !== "demo") ? disconnect() : showConn(true);
$("#pill").onclick = () => showConn(true);
$("#connClose").onclick = () => showConn(false);
$("#bSerial").onclick = connectSerial;
$("#bDemo1").onclick = $("#bDemo2").onclick = $("#bDemo3").onclick = startDemo;
$("#bRetry").onclick = async () => { $("#ckFound b").textContent = "Arm wird gesucht …"; $("#ckFound").className = "wait"; showBridgeStatus(await Bridge.post("/api/connect")); };
$("#portUse").onclick = async () => showBridgeStatus(await Bridge.post("/api/connect", JSON.stringify({ device: $("#portSel").value })));

const allOff = () => { playing = false; poseDirty = false; return send("R"); };
$("#btnOff").onclick = allOff;
$("#btnPower").onclick = () => { playing = false; send(state && state.en.every(Boolean) ? "R" : "E"); };
$("#btnHome").onclick = async () => { playing = false; poseDirty = false; await send("H"); syncSliders(); };
$("#btnStop").onclick = async () => { playing = false; poseDirty = false; await send("X"); syncSliders(); };
$("#gripOpen").onclick = () => setJoint(GRIP, GRIP_OPEN);
$("#gripClose").onclick = () => setJoint(GRIP, GRIP_CLOSED);
$("#spd").oninput = e => { $("#spdOut").textContent = e.target.value + " °/s"; };
$("#spd").onchange = e => send("V " + e.target.value);
$("#progSpd").oninput = e => { $("#progSpdOut").textContent = e.target.value + " °/s"; };
$("#progSpdOut").textContent = $("#progSpd").value + " °/s";
$("#btnSave").onclick = savePose;
$("#btnPlay").onclick = play;
$("#btnClear").onclick = () => { if (steps.length && confirm("Alle Schritte löschen?")) { steps = []; saveSteps(); } };
$("#btnExport").onclick = () => {
  const a = document.createElement("a");
  const data = { version: PROG_VERSION, joints: cfg ? cfg.joints.map(j => j.name) : [], steps };
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
  a.download = "roboterarm-programm.json"; a.click(); URL.revokeObjectURL(a.href);
};
$("#btnImport").onclick = () => $("#file").click();
$("#file").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    let s = Array.isArray(d) ? d : (d.steps || d.poses);
    if (!Array.isArray(s)) throw new Error("kein Programm gefunden");
    s = s.map((x, k) => Array.isArray(x) ? { name: "Pose " + (k + 1), q: x } : x);
    if (!s.every(x => x && Array.isArray(x.q) && x.q.length === 6 && x.q.every(Number.isFinite))) throw new Error("ungültige Schritte");
    steps = s.map(x => ({ name: String(x.name || "Pose"), q: x.q }));
    if (d.version !== PROG_VERSION) steps = upgradeSteps(steps);   // Datei aus älterer Fassung
    saveSteps(); log(steps.length + " Schritte importiert.");
  } catch (err) { log("Import: " + err.message, "e"); }
  e.target.value = "";
};

$("#cmdForm").onsubmit = e => {
  e.preventDefault();
  const c = $("#cmdIn").value.trim(); if (!c) return;
  send(c).then(r => { if (!r.q) log(JSON.stringify(r)); }).catch(() => {});
  $("#cmdIn").value = "";
};

document.addEventListener("keydown", e => {
  if (e.key === "Escape" && link && cfg) { e.preventDefault(); allOff(); return; }
  if (!link || !cfg || e.target.matches("input:not([type=range]),select,textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === " ") { e.preventDefault(); $("#btnStop").click(); }
  else if (e.key === "h" || e.key === "H") $("#btnHome").click();
  else if ((e.key === "p" || e.key === "P") && tab !== "log") savePose();
});
window.addEventListener("beforeunload", () => link && link.close());

/* ---------------------------------------------------------------- Start */

(async () => {
  setLinkUi(); renderSteps(); pump(); defaultHint();
  mode = await Bridge.available() ? "bridge" : ("serial" in navigator) ? "serial" : "none";
  if (location.hash === "#demo") return startDemo();   // index.html#demo: gleich im Demo-Modus
  showConn(true);
  if (mode !== "bridge") findStarter();
})();

/* Seite direkt geöffnet: läuft das Startprogramm, dorthin wechseln */
async function findStarter() {
  const url = "http://127.0.0.1:8770/";
  for (;;) {
    if (!link || link.kind === "demo") {
      try { const r = await fetch(url + "api/status", { cache: "no-store" }); if (r.ok) { location.href = url; return; } } catch (e) {}
    }
    await sleep(2000);
  }
}
