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
//   3D-Ansicht: Modell, Gelenke, Kinematik, Kamera
//
// Projektpfad:
//   control/web/arm3d.js
//
// Beschreibung:
//   Baut den Arm aus dem Fusion-Modell (model/roboterarm.js) mit three.js auf
//   und bewegt ihn über dieselben Gelenkwinkel wie die Firmware. Wird von der
//   Steuerung (index.html) und vom Render-Werkzeug (tools/render.html)
//   benutzt. Gelenklagen und Gliedlängen stammen aus der Konstruktion.
//
//   Gelenkwinkel in Grad, 0 = Arm senkrecht wie in der Baugruppe:
//     b  Basis (Hochachse)          q1 Schulter      q2 Ellbogen
//     q3 Handgelenk neigen          r  Handgelenk drehen
//     g  Greifer 0 (zu) … 1 (offen)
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

window.ARM3D = (() => {
"use strict";
const T = THREE;

/* Gelenkpunkte aus der Konstruktion (Meter, y oben).
   Der gebaute Drehkranz ist gegenüber der Fusion-Baugruppe gespiegelt: Die
   Schulter sitzt bei x = −25 mm statt +25 mm. MX verschiebt deshalb den Arm
   ab der Schulter um −50 mm, der Drehkranz wird an x = 0 gespiegelt. */
const MX = -.05;
/* Ebenfalls wie gebaut: Die Drehachse des Handgelenks liegt am anderen Ende des
   SG90-Schlitzes in Glied 3 (10,8 mm neben der Mitte), und die Greiferplatte ist
   gespiegelt eingebaut (angetriebenes Zahnrad von vorn gesehen rechts). */
const WX = -.0108;
/* Greifer: zwei Zahnräder, auf jedem ein schwarzer Hebel; Hebel und weißer
   Parallelhebel bilden ein Parallelogramm, der weiße Finger bleibt dadurch
   senkrecht. Zahnradachsen und Gelenkpunkte aus der Greiferplatte. */
const GRIP = { gearY: .434, gearX: [.0070, .0434], leverTop: [[.0076, .4745], [.0428, .4745]], rOut: .0195, rIn: .0172, teeth: 30, travel: 20 };
const GEO = {
  S: [.025 + MX, .15], L1: .10, L2: .10, L3: .183,
  P1: [.025, .15, 0], P2: [.025, .25, 0], P3: [.025, .35, 0],
  PW: [.0252, .407, .025], PL: [.018, .459, .029], PR: [.032, .459, .029], TIP: [.025, .533, .029],
};

/* Farben wie am gebauten Arm:
   Druckteile schwarz und weiß, MG995 schwarz, SG90 blau mit weißem Horn */
const COLORS = {
  dark: 0x16171b, light: 0xd3d5d9, mg995: 0x141518,
  servo: 0x2346d0, horn: 0xf2f0ea, mgHorn: 0x2b2c31, accent: 0xe0843f, table: 0x050a1c, board: 0x0b7a75,
};
const mat = (c, o = {}) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: .62, metalness: 0 }, o));
const rad = x => x * Math.PI / 180, deg = x => x * 180 / Math.PI;

function mesh(g, m, x = 0, y = 0, z = 0) {
  const o = new T.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  return o;
}

/* SG90 nach Datenblatt. Lokal: Abtriebswelle bei 0 entlang +y, Gehäuse darunter. */
function sg90(m) {
  const g = new T.Group(), L = .0228, W = .0122, H = .0227, top = -.0042, off = .0059;
  g.add(mesh(new T.BoxGeometry(L, H, W), m.body, L / 2 - off, top - H / 2, 0));
  g.add(mesh(new T.BoxGeometry(.0322, .0025, W), m.body, L / 2 - off, top - .0068, 0));
  g.add(mesh(new T.CylinderGeometry(.0059, .0059, .0042, 28), m.body, 0, top / 2, 0));
  g.add(mesh(new T.CylinderGeometry(.0032, .0032, .0042, 20), m.body, .0072, top / 2, 0));
  g.add(mesh(new T.CylinderGeometry(.0024, .0024, .0032, 16), m.white, 0, .0004, 0));
  /* einarmiges Horn wie im Fusion-Modell */
  const horn = new T.Shape();
  horn.absarc(0, 0, .0035, Math.PI / 2, Math.PI * 1.5, false);
  horn.absarc(.016, 0, .002, -Math.PI / 2, Math.PI / 2, false);
  const hg = new T.ExtrudeGeometry(horn, { depth: .0016, bevelEnabled: false });
  hg.rotateX(-Math.PI / 2);
  g.add(mesh(hg, m.white, 0, .002, 0));
  return g;
}

/* MG995 nach Datenblatt (40,7 × 19,7 × 36,8 mm, Laschen 54 mm), rundes Horn.
   Lokal wie sg90(): Abtriebswelle bei 0 entlang +y, Gehäuse darunter, lange Seite +x. */
function mg995(m) {
  const g = new T.Group(), L = .0407, W = .0197, H = .0368, top = -.0045, off = .0102;
  g.add(mesh(new T.BoxGeometry(L, H, W), m.body, L / 2 - off, top - H / 2, 0));
  g.add(mesh(new T.BoxGeometry(.054, .0025, W), m.body, L / 2 - off, top - .0095, 0));
  g.add(mesh(new T.CylinderGeometry(.0068, .0068, .0045, 32), m.body, 0, top / 2, 0));
  g.add(mesh(new T.CylinderGeometry(.0105, .0105, .0025, 40), m.white, 0, .0012, 0));
  return g;
}

/* UNO R4 WiFi vereinfacht (68,6 × 53,3 mm), nur für Renderings */
function unoR4() {
  const g = new T.Group();
  g.add(mesh(new T.BoxGeometry(.0686, .0016, .0533), mat(COLORS.board, { roughness: .5 }), 0, .0008, 0));
  g.add(mesh(new T.BoxGeometry(.009, .0032, .0089), mat(0xb8bec8, { metalness: .8, roughness: .3 }), -.031, .0032, .012));
  const hdr = mat(0x15171b);
  g.add(mesh(new T.BoxGeometry(.051, .0085, .0025), hdr, .002, .0058, -.0245));
  g.add(mesh(new T.BoxGeometry(.04, .0085, .0025), hdr, .008, .0058, .0245));
  g.add(mesh(new T.BoxGeometry(.018, .0012, .012), mat(0x24262b), .012, .0022, -.004));
  return g;
}

/* Modell aufbauen. Ergebnis: Objekt mit root, J, apply(), fk(), ikTool() … */
function build(gltfScene) {
  const n = {};
  gltfScene.traverse(o => { if (o.isMesh) n[o.name.replace(/_\d+$/, "")] = o; });
  const M = {
    dark: mat(COLORS.dark, { roughness: .5 }), light: mat(COLORS.light, { roughness: .6 }),
    mg995: mat(COLORS.mg995, { roughness: .55 }),
  };
  /* Sockel ist ein Körper aus zwei Farben: Nabe schwarz, Beine hellgrau */
  const twoTone = (o, dark) => {
    const pos = o.geometry.attributes.position, col = new Float32Array(pos.count * 3);
    const a = new T.Color(COLORS.dark).convertSRGBToLinear(), b = new T.Color(COLORS.light).convertSRGBToLinear();
    for (let i = 0; i < pos.count; i++) (dark(pos.getX(i), pos.getY(i), pos.getZ(i)) ? a : b).toArray(col, i * 3);
    o.geometry.setAttribute("color", new T.BufferAttribute(col, 3));
    o.material = mat(0xffffff, { roughness: .55, vertexColors: true });
  };
  const root = new T.Group();
  const parts = {};
  const put = (name, m, parent, p) => {
    const o = n[name]; if (!o) return null;
    o.material = m.clone(); o.castShadow = o.receiveShadow = true;
    o.geometry.computeVertexNormals();
    o.position.set(-p[0], -p[1], -p[2]);
    parent.add(o); parts[name] = o; return o;
  };
  const grp = (parent, p, q) => { const o = new T.Group(); o.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); parent.add(o); return o; };

  if (put("base", M.light, root, [0, 0, 0])) twoTone(parts.base, (x, y, z) => Math.hypot(x, z) < .1);
  const yaw = new T.Group(); root.add(yaw);
  if (put("turret", M.light, yaw, [0, 0, 0])) parts.turret.scale.x = -1;    // gespiegelt wie gebaut
  /* Glied 1 schwarz, Glied 2 weiß, Glied 3 schwarz, Handgelenk weiß, Hebel schwarz, Finger weiß */
  const j1 = grp(yaw, [GEO.P1[0] + MX, GEO.P1[1], GEO.P1[2]], [0, 0, 0]); put("link1", M.dark, j1, GEO.P1);
  const j2 = grp(j1, GEO.P2, GEO.P1); put("link2", M.light, j2, GEO.P2);
  const j3 = grp(j2, GEO.P3, GEO.P2); put("link3", M.dark, j3, GEO.P3);
  const w = grp(j3, [GEO.PW[0] + WX, GEO.PW[1], GEO.PW[2]], GEO.P3);
  const wm = new T.Group(); wm.scale.x = -1; w.add(wm);                 // Greiferplatte gespiegelt
  put("wrist", M.light, wm, GEO.PW);

  /* Greifer. Das Fusion-Teil jeder Backe enthält Parallelhebel (vordere Lage)
     und Finger (hintere Lage); beide werden getrennt bewegt. */
  const splitZ = (o, zc) => {
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, pos = g.attributes.position, A = [[], []];
    for (let i = 0; i < pos.count; i += 3) {
      const dst = A[(pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3 < zc ? 0 : 1];
      for (let k = 0; k < 3; k++) dst.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
    }
    return A.map(a => { const b = new T.BufferGeometry(); b.setAttribute("position", new T.Float32BufferAttribute(a, 3)); b.computeVertexNormals(); return b; });
  };
  const gearGeo = (() => {
    const sh = new T.Shape(), N = GRIP.teeth * 4;
    for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI * 2, r = [GRIP.rIn, GRIP.rOut, GRIP.rOut, GRIP.rIn][i % 4];
      i ? sh.lineTo(r * Math.cos(a), r * Math.sin(a)) : sh.moveTo(r, 0);
    }
    return new T.ExtrudeGeometry(sh, { depth: .005, bevelEnabled: false, curveSegments: 4 });
  })();
  const leverGeo = (len) => {
    const sh = new T.Shape(), r = .0045;
    sh.absarc(0, 0, r, Math.PI, Math.PI * 2, false); sh.absarc(0, len, r, 0, Math.PI, false);
    return new T.ExtrudeGeometry(sh, { depth: .004, bevelEnabled: false, curveSegments: 12 });
  };
  /* Schraube M3 mit Kopf auf beiden Seiten, Achse entlang z (von z0 bis z1, Weltmaß) */
  const screwMat = mat(0x9ea3ab, { roughness: .35, metalness: .6 });
  const screw = (parent, x, y, z0, z1) => {
    const g = new T.Group(), L = z1 - z0;
    const shaft = mesh(new T.CylinderGeometry(.0015, .0015, L, 12), screwMat, 0, 0, 0); shaft.rotation.x = Math.PI / 2; g.add(shaft);
    [[-L / 2 - .0008], [L / 2 + .0008]].forEach(([z]) => { const h = mesh(new T.CylinderGeometry(.0027, .0027, .0016, 16), screwMat, 0, 0, z); h.rotation.x = Math.PI / 2; g.add(h); });
    g.position.set(x, y, (z0 + z1) / 2 - GEO.PW[2]); parent.add(g); return g;
  };
  const grip = [];
  ["jawL", "jawR"].forEach((key, k) => {
    const o = n[key]; if (!o) return;
    const s = k ? 1 : -1, P = k ? GEO.PR : GEO.PL, gx = GRIP.gearX[k], top = GRIP.leverTop[k];
    const box = new T.Group(); wm.add(box); parts[key] = box;
    const [low, high] = splitZ(o, .0285);
    const gear = grp(box, [gx, GRIP.gearY, GEO.PW[2]], GEO.PW);
    gear.add(mesh(gearGeo, M.dark.clone(), 0, 0, .0225 - GEO.PW[2]));
    const v = [top[0] - gx, top[1] - GRIP.gearY], lever = mesh(leverGeo(Math.hypot(...v)), M.dark.clone(), 0, 0, .0185 - GEO.PW[2]);
    lever.rotation.z = -Math.atan2(v[0], v[1]); gear.add(lever);
    /* Parallelhebel (aus Fusion) */
    const link = grp(box, P, GEO.PW); link.add(mesh(low, M.light.clone(), -P[0], -P[1], -P[2]));
    const finger = new T.Group(); box.add(finger); finger.add(mesh(high, M.light.clone(), -GEO.PW[0], -GEO.PW[1], -GEO.PW[2]));
    /* Schrauben: Zahnrad, Hebel–Finger, Parallelhebel unten (Platte) und oben (Finger) */
    screw(gear, 0, 0, .0185, .0275);
    screw(finger, top[0] - GEO.PW[0], top[1] - GEO.PW[1], .0185, .0355);
    screw(box, P[0] - GEO.PW[0], P[1] - GEO.PW[1], .0215, .041);
    screw(finger, P[0] - GEO.PW[0], .4985 - GEO.PW[1], .0215, .0355);
    grip.push({ s, v, gear, link, finger });
  });
  const jl = parts.jawL, jr = parts.jawR;
  if (n.mg995) { n.mg995.material = M.mg995.clone(); n.mg995.castShadow = true; n.mg995.geometry.computeVertexNormals(); root.add(n.mg995); parts.mg995 = n.mg995; }

  /* Servos sitzen in den Taschen der Druckteile (aus der Geometrie ausgemessen),
     die Welle auf der Gelenkachse. Schulter, Ellbogen, Handgelenk neigen: MG995.
     Handgelenk drehen und Greifer: SG90. */
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const servos = [];
  const addServo = (parent, pos, X, Y, kind = "sg90") => {
    const m = kind === "mg995"
      ? { body: mat(COLORS.mg995, { roughness: .5 }), white: mat(COLORS.mgHorn, { roughness: .5 }) }
      : { body: mat(COLORS.servo, { roughness: .45 }), white: mat(COLORS.horn, { roughness: .5 }) };
    const o = (kind === "mg995" ? mg995 : sg90)(m); o.position.set(...pos);
    o.setRotationFromMatrix(new T.Matrix4().makeBasis(X, Y, X.clone().cross(Y)));
    parent.add(o); servos.push(o); return o;
  };
  const sh = rad(36);   // Schultertasche liegt schräg entlang des Drehkranzes
  addServo(yaw, [GEO.P1[0] + MX, GEO.P1[1], .015], V(Math.cos(sh), -Math.sin(sh), 0), V(0, 0, -1), "mg995"); // Schulter
  addServo(j2, [0, 0, .015], V(0, 1, 0), V(0, 0, -1), "mg995");                                               // Ellbogen
  addServo(j2, [0, GEO.P3[1] - GEO.P2[1], .015], V(0, -1, 0), V(0, 0, -1), "mg995");                          // Handgelenk neigen
  addServo(j3, [GEO.PW[0] + WX - GEO.P3[0], GEO.PW[1] - GEO.P3[1] - .0005, GEO.PW[2] - GEO.P3[2]], V(1, 0, 0), V(0, 1, 0)); // Handgelenk drehen
  addServo(wm, [GRIP.gearX[1] - GEO.PW[0], GRIP.gearY - GEO.PW[1], .0342 - GEO.PW[2]], V(-1, 0, 0), V(0, 0, -1)); // Greifer: Lasche auf der Plattenrückseite, Welle zum Zahnrad

  const tool = new T.Object3D();
  tool.position.set(0, GEO.TIP[1] - GEO.PW[1] - .012, GEO.TIP[2] - GEO.PW[2]);
  w.add(tool);

  const J = { b: 0, q1: 0, q2: 0, q3: 0, r: 0, g: 0 };
  function apply() {
    yaw.rotation.y = rad(J.b);
    j1.rotation.z = -rad(J.q1); j2.rotation.z = -rad(J.q2); j3.rotation.z = -rad(J.q3);
    w.rotation.y = rad(J.r);
    /* Greifer 0 = zu (Finger berühren sich) … 1 = offen. Die Zahnräder drehen
       gegenläufig um den Servoweg, Hebel und Parallelhebel mit, der Finger
       verschiebt sich parallel. */
    const a = rad(J.g * GRIP.travel);
    for (const G of grip) {
      const phi = -G.s * a, [vx, vy] = G.v, c = Math.cos(phi), s = Math.sin(phi);
      G.gear.rotation.z = phi; G.link.rotation.z = phi;
      G.finger.position.set(vx * c - vy * s - vx, vx * s + vy * c - vy, 0);
    }
  }
  /* Abstand der Fingerinnenseiten (m) bei Greiferstellung g (0 = zu … 1 = offen) */
  function gripGap(g) {
    const a = rad(g * GRIP.travel), p = grip.map(G => {
      const phi = -G.s * a, [vx, vy] = G.v, c = Math.cos(phi), s = Math.sin(phi);
      return [vx * c - vy * s - vx, vx * s + vy * c - vy];
    });
    return Math.abs(p[0][0] - p[1][0]);
  }
  function tip() { const v = new T.Vector3(); tool.getWorldPosition(v); root.worldToLocal(v); return v; }

  /* Inverse Kinematik: Greifer senkrecht nach unten, Ellbogen oben */
  function ik(x, y, z) {
    const b = Math.atan2(-z, x), r = Math.hypot(x, z), wr = r - GEO.S[0], wy = y + GEO.L3 - GEO.S[1];
    const c = (wr * wr + wy * wy - GEO.L1 * GEO.L1 - GEO.L2 * GEO.L2) / (2 * GEO.L1 * GEO.L2);
    if (c < -1 || c > 1) return null;
    const t2 = -Math.acos(c), t1 = Math.atan2(wy, wr) - Math.atan2(GEO.L2 * Math.sin(t2), GEO.L1 + GEO.L2 * Math.cos(t2));
    const a1 = Math.PI / 2 - t1, a2 = Math.PI / 2 - (t1 + t2);
    return { b: deg(b), q1: deg(a1), q2: deg(a2 - a1), q3: 180 - deg(a2) };
  }
  /* IK für den Greiferpunkt: Die Backen sitzen seitlich versetzt zur Armebene */
  function ikGuess(x, y, z) {
    const d = tool.position.z + GEO.PW[2], rho = Math.hypot(x, z);
    if (rho <= Math.abs(d) + .01) return null;
    const r = Math.sqrt(rho * rho - d * d), b = Math.atan2(-z, x) + Math.atan2(d, r);
    return ik(r * Math.cos(b), y - (GEO.TIP[1] - GEO.PW[1] - tool.position.y), -r * Math.sin(b));
  }
  /* Die Versätze wie gebaut (Schulter, Handgelenk, Greifer) stecken nicht in der
     Formel: Ziel so lange um den gemessenen Fehler am Modell verschieben, bis der
     Greiferpunkt sitzt. Die Gelenkwerte des Modells bleiben danach wie vorher. */
  function ikTool(x, y, z) {
    const keep = { ...J }, goal = new T.Vector3(x, y, z), aim = goal.clone();
    let sol = null;
    for (let k = 0; k < 8; k++) {
      sol = ikGuess(aim.x, aim.y, aim.z);
      if (!sol) break;
      Object.assign(J, sol, { r: keep.r, g: keep.g }); apply();
      const err = goal.clone().sub(tip());
      if (err.length() < .0003) break;
      aim.add(err);
    }
    Object.assign(J, keep); apply();
    return sol;
  }

  apply();
  return { root, J, apply, tip, gripGap, ik, ikTool, tool, parts, servos, groups: { yaw, j1, j2, j3, w, jl, jr } };
}

function loadArm() {
  return new Promise((res, rej) => {
    if (!window.ROBOTERARM_MODEL) return rej(new Error("model/roboterarm.js fehlt"));
    new T.GLTFLoader().parse(JSON.stringify(window.ROBOTERARM_MODEL), "", g => res(build(g.scene)), rej);
  });
}

/* Szene mit Licht, Tisch und Kamera, die sich mit der Maus drehen lässt */
function createView(canvas, opt = {}) {
  const R = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opt.capture });
  R.setPixelRatio(opt.pixelRatio || Math.min(devicePixelRatio, 2));
  R.outputEncoding = T.sRGBEncoding;
  R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = .92;
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;

  const S = new T.Scene();
  S.add(new T.HemisphereLight(0xeef0f4, 0x1b1c1f, .6));
  const sun = new T.DirectionalLight(0xffffff, 1.1); sun.position.set(.8, 1.6, 1.0); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -.5, right: .5, top: .5, bottom: -.5, near: .05, far: 5 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .01; S.add(sun);
  const rim = new T.DirectionalLight(0xffa86b, .55); rim.position.set(-1, .7, -.8); S.add(rim);
  const fill = new T.DirectionalLight(0xd5d8de, .35); fill.position.set(-.7, .4, 1); S.add(fill);

  /* Tisch: nur der Schatten und ein dezenter Kreis, Hintergrund bleibt die Seite */
  const floor = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShadowMaterial({ opacity: .42 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  const ring = new T.Mesh(new T.RingGeometry(.3, .302, 128), new T.MeshBasicMaterial({ color: opt.ringColor ?? 0x34353a, side: T.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = .0005;
  if (opt.floor !== false) { S.add(floor); S.add(ring); }

  const cam = new T.PerspectiveCamera(opt.fov || 30, 1, .01, 10);
  const view = { yaw: opt.yaw ?? 2.5, pitch: opt.pitch ?? .32, dist: opt.dist ?? 1.25, target: new T.Vector3(0, opt.targetY ?? .24, 0) };

  function placeCamera() {
    const c = Math.cos(view.pitch);
    cam.position.set(view.target.x + view.dist * c * Math.sin(view.yaw), view.target.y + view.dist * Math.sin(view.pitch), view.target.z + view.dist * c * Math.cos(view.yaw));
    cam.lookAt(view.target);
  }
  function resize(w, h) {
    w = w || canvas.clientWidth; h = h || canvas.clientHeight;
    if (!w || !h) return;
    R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  }
  function render() { placeCamera(); R.render(S, cam); }

  /* Maus: ziehen = drehen, Rad = zoomen, Klick ohne Ziehen = onPick */
  if (opt.interactive !== false) {
    let down = null;
    canvas.addEventListener("pointerdown", e => { down = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, moved: false }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) down.moved = true;
      view.yaw = down.yaw - dx * .008; view.pitch = Math.max(-.1, Math.min(1.45, down.pitch + dy * .006));
    });
    canvas.addEventListener("pointerup", e => {
      if (down && !down.moved && opt.onPick) {
        const b = canvas.getBoundingClientRect(), ray = new T.Raycaster(), hit = new T.Vector3();
        ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), cam);
        if (ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), hit)) opt.onPick(hit);
      }
      down = null;
    });
    canvas.addEventListener("wheel", e => { e.preventDefault(); view.dist = Math.max(.35, Math.min(3, view.dist * (1 + Math.sign(e.deltaY) * .08))); }, { passive: false });
  }
  return { renderer: R, scene: S, camera: cam, view, floor, resize, render };
}

return { GEO, COLORS, mat, mesh, unoR4, loadArm, createView, rad, deg };
})();
