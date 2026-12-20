// Drone Siege 3D world: real-looking drones (racing quad, armoured ducted-fan gunship, rail-gun sniper)
// with spinning rotors, navigation lights, hit sparks, explosions, smoke, debris and attack beams.
// The game keeps every drone in yaw/pitch/distance space; this module places, draws and projects them.
import * as THREE from './vendor/three.module.min.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

const D2R = Math.PI / 180;
const COL = { scout: 0x45d4ff, heavy: 0xff3b30, sniper: 0xffb020 };

/* ---------- textures ---------- */
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const TX = {
  prop: canvasTex(128, 128, (x, w) => {
    x.translate(64, 64); const g = x.createRadialGradient(0, 0, 6, 0, 0, 62); g.addColorStop(0, 'rgba(40,40,44,.55)'); g.addColorStop(0.8, 'rgba(40,40,44,.22)'); g.addColorStop(1, 'rgba(40,40,44,0)');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 62, 0, 7); x.fill();
    for (let b = 0; b < 2; b++) { x.save(); x.rotate(b * Math.PI); const bg = x.createLinearGradient(0, -14, 0, 14); bg.addColorStop(0, 'rgba(20,20,22,0)'); bg.addColorStop(0.5, 'rgba(20,20,22,.85)'); bg.addColorStop(1, 'rgba(20,20,22,0)'); x.fillStyle = bg; x.beginPath(); x.ellipse(30, 0, 30, 9, 0.25, 0, 7); x.fill(); x.restore(); }
  }),
  glow: canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }),
  fire: canvasTex(128, 128, (x) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(0.2, 'rgba(255,200,90,.95)'); g.addColorStop(0.5, 'rgba(255,110,30,.55)'); g.addColorStop(1, 'rgba(120,30,10,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }),
  smoke: canvasTex(128, 128, (x) => {
    for (let i = 0; i < 7; i++) { const px = 46 + Math.random() * 36, py = 46 + Math.random() * 36, r = 20 + Math.random() * 22; const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(150,150,152,.22)'); g.addColorStop(0.6, 'rgba(150,150,152,.1)'); g.addColorStop(1, 'rgba(150,150,152,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
  }),
};

/* ---------- materials ---------- */
const M = {
  carbon: new THREE.MeshStandardMaterial({ color: 0x1c1d20, metalness: 0.35, roughness: 0.45 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x121315, metalness: 0.2, roughness: 0.6 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x8d9298, metalness: 0.95, roughness: 0.3 }),
  gun: new THREE.MeshStandardMaterial({ color: 0x3b3e43, metalness: 0.75, roughness: 0.35 }),
  armour: new THREE.MeshStandardMaterial({ color: 0x4b4f47, metalness: 0.45, roughness: 0.55 }),
  white: new THREE.MeshStandardMaterial({ color: 0xd9dcdf, metalness: 0.15, roughness: 0.4 }),
  strap: new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0, roughness: 0.8 }),
  lens: new THREE.MeshStandardMaterial({ color: 0x050608, metalness: 0.9, roughness: 0.08 }),
  red: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
  green: new THREE.MeshBasicMaterial({ color: 0x2cff6a }),
  prop: new THREE.MeshBasicMaterial({ map: TX.prop, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
};
const accent = {}; for (const k in COL) accent[k] = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: COL[k], emissiveIntensity: 2.4, roughness: 0.4 });

/* ---------- geometry helpers (metres; drone front = +Z, up = +Y) ---------- */
const rbox = (w, h, d, r, m) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)), m);
const cyl = (r1, r2, h, m, seg = 20, open = false) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg, 1, open), m);
const sph = (r, m) => new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), m);
const put = (o, x, y, z, rx = 0, ry = 0, rz = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; };
// merge static parts by material so each drone is only a handful of draw calls
function bake(group) {
  group.updateMatrixWorld(true); const by = new Map();
  group.traverse(o => { if (!o.isMesh || o.userData.live) return; let g = o.geometry.clone().applyMatrix4(o.matrixWorld); if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); (by.get(o.material) || by.set(o.material, []).get(o.material)).push(g); });
  const out = []; for (const [m, gs] of by) out.push({ m, g: mergeGeometries(gs) }); return out;
}
function rotor(r, y) { const d = new THREE.Mesh(new THREE.CircleGeometry(r, 28), M.prop); d.rotation.x = -Math.PI / 2; d.position.y = y; d.userData.live = 'prop'; return d; }

/* ---------- drone designs ---------- */
function scout() {
  const g = new THREE.Group(), props = [], A = 0.2;
  g.add(rbox(0.14, 0.02, 0.2, 0.008, M.carbon));
  g.add(put(rbox(0.1, 0.055, 0.15, 0.02, M.dark), 0, 0.035, -0.005));
  g.add(put(rbox(0.07, 0.035, 0.12, 0.012, M.dark), 0, 0.078, -0.01));
  g.add(put(rbox(0.074, 0.006, 0.03, 0.002, M.strap), 0, 0.097, -0.01));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, x = Math.sin(a) * A, z = Math.cos(a) * A;
    g.add(put(rbox(0.028, 0.012, A * 2.05, 0.005, M.carbon), x / 2, -0.002, z / 2, 0, a, 0));
    g.add(put(cyl(0.022, 0.022, 0.03, M.metal), x, 0.018, z));
    g.add(put(cyl(0.024, 0.024, 0.012, M.dark), x, 0.038, z));
    g.add(put(cyl(0.006, 0.006, 0.03, M.metal, 8), x, 0.05, z));
    const p = rotor(0.085, 0.058); p.position.x = x; p.position.z = z; g.add(p); props.push(p);
  }
  g.add(put(rbox(0.032, 0.03, 0.03, 0.006, M.dark), 0, 0.04, 0.085, -0.35, 0, 0));
  g.add(put(cyl(0.011, 0.011, 0.012, M.lens), 0, 0.045, 0.1, Math.PI / 2 - 0.35, 0, 0));
  g.add(put(sph(0.006, accent.scout), 0, 0.046, 0.107));
  for (const sx of [-1, 1]) g.add(put(sph(0.007, accent.scout), sx * 0.05, 0.012, 0.1));
  g.add(put(sph(0.007, M.red), -0.06, 0.012, -0.1)); g.add(put(sph(0.007, M.green), 0.06, 0.012, -0.1));
  g.add(put(cyl(0.003, 0.003, 0.09, M.dark, 6), 0, 0.06, -0.1, -0.7, 0, 0));
  return { g, props, r: 0.3, gunTip: new THREE.Vector3(0, 0.045, 0.11), spin: 1 };
}
function heavy() {
  const g = new THREE.Group(), props = [];
  g.add(rbox(0.34, 0.13, 0.44, 0.04, M.armour));
  g.add(put(rbox(0.26, 0.07, 0.3, 0.03, M.gun), 0, 0.09, -0.02));
  g.add(put(rbox(0.36, 0.04, 0.2, 0.015, M.gun), 0, 0.02, 0.0));
  for (const sx of [-1, 1]) g.add(put(rbox(0.015, 0.08, 0.3, 0.006, M.dark), sx * 0.172, 0, 0));
  for (const [x, z] of [[-0.33, 0.27], [0.33, 0.27], [-0.33, -0.27], [0.33, -0.27]]) {
    g.add(put(rbox(0.22, 0.04, 0.05, 0.01, M.gun), x * 0.62, 0.02, z * 0.72, 0, Math.atan2(x, z) + Math.PI / 2, 0));
    const duct = cyl(0.17, 0.17, 0.08, M.armour, 32, true); duct.material = M.armour; g.add(put(duct, x, 0.03, z));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.014, 8, 32), M.gun); rim.rotation.x = Math.PI / 2; g.add(put(rim, x, 0.07, z, Math.PI / 2));
    const rim2 = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.01, 8, 32), M.gun); g.add(put(rim2, x, -0.01, z, Math.PI / 2));
    g.add(put(cyl(0.03, 0.03, 0.05, M.metal), x, 0.03, z));
    for (let k = 0; k < 3; k++) g.add(put(rbox(0.012, 0.008, 0.17, 0.003, M.gun), x, 0.0, z, 0, k * Math.PI / 3, 0));
    const p = rotor(0.155, 0.045); p.position.x = x; p.position.z = z; g.add(p); props.push(p);
  }
  // twin-barrel turret under the nose
  g.add(put(sph(0.07, M.gun), 0, -0.08, 0.12));
  for (const sx of [-1, 1]) { g.add(put(cyl(0.014, 0.014, 0.22, M.dark, 12), sx * 0.03, -0.09, 0.24, Math.PI / 2)); g.add(put(cyl(0.017, 0.017, 0.03, M.metal, 12), sx * 0.03, -0.09, 0.34, Math.PI / 2)); }
  // sensor eye
  g.add(put(rbox(0.12, 0.06, 0.04, 0.012, M.dark), 0, 0.05, 0.225));
  g.add(put(cyl(0.026, 0.026, 0.02, M.lens), 0, 0.05, 0.245, Math.PI / 2));
  g.add(put(sph(0.016, accent.heavy), 0, 0.05, 0.254));
  for (const sx of [-1, 1]) g.add(put(rbox(0.05, 0.012, 0.01, 0.003, accent.heavy), sx * 0.11, 0.07, 0.222));
  g.add(put(sph(0.01, M.red), -0.17, 0.02, -0.22)); g.add(put(sph(0.01, M.green), 0.17, 0.02, -0.22));
  return { g, props, r: 0.55, gunTip: new THREE.Vector3(0, -0.09, 0.36), spin: 0.7 };
}
function sniper() {
  const g = new THREE.Group(), props = [];
  const body = rbox(0.15, 0.08, 0.42, 0.035, M.white); g.add(body);
  g.add(put(rbox(0.12, 0.05, 0.2, 0.02, M.dark), 0, 0.055, -0.04));
  g.add(put(rbox(0.155, 0.012, 0.3, 0.004, M.dark), 0, -0.01, 0));
  for (const [x, z] of [[-0.24, 0.16], [0.24, 0.16], [-0.24, -0.16], [0.24, -0.16]]) {
    g.add(put(rbox(0.24, 0.016, 0.03, 0.006, M.dark), x / 2, 0.01, z, 0, 0, 0));
    g.add(put(cyl(0.02, 0.02, 0.03, M.metal), x, 0.025, z));
    const p = rotor(0.1, 0.045); p.position.x = x; p.position.z = z; g.add(p); props.push(p);
  }
  // rail gun slung underneath
  g.add(put(rbox(0.05, 0.05, 0.12, 0.01, M.gun), 0, -0.07, 0.02));
  for (const sx of [-1, 1]) g.add(put(rbox(0.012, 0.03, 0.5, 0.004, M.gun), sx * 0.022, -0.075, 0.27));
  g.add(put(cyl(0.008, 0.008, 0.48, accent.sniper, 8), 0, -0.075, 0.27, Math.PI / 2));
  g.add(put(cyl(0.022, 0.022, 0.03, M.dark, 14), 0, -0.075, 0.52, Math.PI / 2));
  // optic
  g.add(put(cyl(0.028, 0.028, 0.08, M.dark, 16), 0, 0.02, 0.22, Math.PI / 2));
  g.add(put(cyl(0.022, 0.022, 0.01, accent.sniper, 16), 0, 0.02, 0.262, Math.PI / 2));
  g.add(put(sph(0.008, M.red), -0.075, 0, -0.2)); g.add(put(sph(0.008, M.green), 0.075, 0, -0.2));
  return { g, props, r: 0.42, gunTip: new THREE.Vector3(0, -0.075, 0.54), spin: 0.85 };
}
const DESIGN = { scout, heavy, sniper };
const BAKED = {};
function blueprint(kind) {
  if (BAKED[kind]) return BAKED[kind];
  const d = DESIGN[kind](), parts = bake(d.g);
  return (BAKED[kind] = { parts, props: d.props.map(p => ({ pos: p.position.clone(), r: p.geometry.parameters.radius })), r: d.r, gunTip: d.gunTip, spin: d.spin });
}
function makeDrone(kind) {
  const bp = blueprint(kind), root = new THREE.Group(), tilt = new THREE.Group(); root.add(tilt);
  const flashMats = [];
  for (const { m, g } of bp.parts) {
    let mat = m; if (m === M.armour || m === M.white || m === M.carbon || m === M.dark || m === M.gun) { mat = m.clone(); flashMats.push(mat); }
    tilt.add(new THREE.Mesh(g, mat));
  }
  const props = bp.props.map(p => { const d = new THREE.Mesh(new THREE.CircleGeometry(p.r, 28), M.prop); d.rotation.x = -Math.PI / 2; d.position.copy(p.pos); tilt.add(d); return d; });
  // charge ring (snipers) and targeting laser
  let ring = null; if (kind === 'sniper') { ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 40, 0.001), new THREE.MeshBasicMaterial({ color: COL.sniper, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); ring.position.copy(bp.gunTip); tilt.add(ring); }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow, color: COL[kind], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })); glow.position.copy(bp.gunTip); glow.scale.setScalar(0.25); tilt.add(glow);
  return { kind, root, tilt, props, flashMats, ring, glow, r: bp.r, gunTip: bp.gunTip, spin: bp.spin, seen: 0, t: Math.random() * 10 };
}

/* ---------- effects ---------- */
class FX {
  constructor(scene) {
    this.scene = scene; this.items = [];
    this.debrisGeo = new THREE.BoxGeometry(1, 1, 1);
    this.lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa040, 0, 6, 2); scene.add(l); return { l, t: 0 }; });
  }
  sprite(tex, color, blend, pos, s0, s1, life, vel, opacity = 1) {
    const m = new THREE.SpriteMaterial({ map: tex, color, blending: blend, depthWrite: false, transparent: true, opacity, rotation: Math.random() * 6.28 });
    const sp = new THREE.Sprite(m); sp.position.copy(pos); sp.scale.setScalar(s0); this.scene.add(sp);
    this.items.push({ o: sp, life, max: life, s0, s1, vel: vel || new THREE.Vector3(), op: opacity, kind: 'sprite' });
  }
  light(pos, power) { const L = this.lights.reduce((a, b) => (a.t < b.t ? a : b)); L.l.position.copy(pos); L.l.intensity = power; L.t = 0.25; L.p = power; }
  explode(pos, color, size = 1) {
    const s = size;
    this.sprite(TX.fire, 0xffffff, THREE.AdditiveBlending, pos, 0.2 * s, 2.2 * s, 0.28, null, 1);
    for (let i = 0; i < 7; i++) { const v = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.4 - 0.2, (Math.random() - 0.5) * 2).multiplyScalar(1.6 * s); this.sprite(TX.fire, i % 2 ? 0xffb050 : 0xff6a20, THREE.AdditiveBlending, pos, 0.3 * s, 1.1 * s, 0.45 + Math.random() * 0.25, v, 0.9); }
    for (let i = 0; i < 6; i++) { const v = new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8).multiplyScalar(s); this.sprite(TX.smoke, 0x9a9a9c, THREE.NormalBlending, pos, 0.35 * s, 1.5 * s, 1.2 + Math.random() * 0.8, v, 0.55); }
    this.sprite(TX.glow, color, THREE.AdditiveBlending, pos, 0.5 * s, 3 * s, 0.35, null, 0.8);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(this.debrisGeo, i % 4 === 0 ? new THREE.MeshBasicMaterial({ color: 0xffa040 }) : M.carbon); const sz = (0.02 + Math.random() * 0.05) * s; m.scale.set(sz, sz * 0.4, sz * 1.6); m.position.copy(pos); this.scene.add(m);
      this.items.push({ o: m, life: 1.3, max: 1.3, vel: new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5).multiplyScalar(s), spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, 0), kind: 'debris' });
    }
    this.light(pos, 9 * s);
  }
  sparks(pos, color) { for (let i = 0; i < 6; i++) { const v = new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.3) * 3, (Math.random() - 0.5) * 3); this.sprite(TX.glow, i % 2 ? 0xffffff : color, THREE.AdditiveBlending, pos, 0.12, 0.02, 0.22, v, 1); } this.light(pos, 2.5); }
  smokePuff(pos) { this.sprite(TX.smoke, 0x6a6a6c, THREE.NormalBlending, pos, 0.15, 0.8, 1.1, new THREE.Vector3((Math.random() - 0.5) * 0.2, 0.5, (Math.random() - 0.5) * 0.2), 0.7); }
  beam(a, b, color, life = 0.12, width = 0.012) {
    const d = b.clone().sub(a), len = d.length(), g = new THREE.CylinderGeometry(width, width, len, 6, 1, true); g.translate(0, len / 2, 0); g.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(a); m.lookAt(b); this.scene.add(m); this.items.push({ o: m, life, max: life, kind: 'beam' });
  }
  step(dt) {
    for (const L of this.lights) { if (L.t > 0) { L.t -= dt; L.l.intensity = Math.max(0, L.t / 0.25) * (L.p || 0); } }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]; it.life -= dt; const k = 1 - Math.max(0, it.life) / it.max;
      if (it.kind === 'sprite') { it.o.position.addScaledVector(it.vel, dt); it.vel.multiplyScalar(Math.max(0, 1 - dt * 2)); it.o.scale.setScalar(it.s0 + (it.s1 - it.s0) * (1 - Math.pow(1 - k, 2))); it.o.material.opacity = it.op * Math.min(1, (1 - k) * 1.6); }
      else if (it.kind === 'debris') { it.vel.y -= 9 * dt; it.o.position.addScaledVector(it.vel, dt); it.o.rotation.x += it.spin.x * dt; it.o.rotation.y += it.spin.y * dt; }
      else if (it.kind === 'beam') it.o.material.opacity = 1 - k;
      if (it.life <= 0) { this.scene.remove(it.o); if (it.kind !== 'debris' || it.o.material !== M.carbon) it.o.material.dispose(); if (it.kind === 'beam') it.o.geometry.dispose(); this.items.splice(i, 1); }
    }
  }
}

/* ---------- world ---------- */
function dir(yaw, pitch, d) { const y = yaw * D2R, p = pitch * D2R; return new THREE.Vector3(Math.sin(y) * Math.cos(p) * d, Math.sin(p) * d, -Math.cos(y) * Math.cos(p) * d); }
class World {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.r.setClearColor(0x000000, 0); this.r.setPixelRatio(Math.min(1.5, devicePixelRatio || 1)); this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.1;
    this.scene = new THREE.Scene();
    this.scene.environment = new THREE.PMREMGenerator(this.r).fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.add(new THREE.HemisphereLight(0xe6f0ff, 0x30302c, 0.8));
    const k = new THREE.DirectionalLight(0xffffff, 1.6); k.position.set(-2, 5, 3); this.scene.add(k);
    this.cam = new THREE.PerspectiveCamera(50, 1, 0.05, 200); this.cam.rotation.order = 'YXZ';
    this.fx = new FX(this.scene); this.drones = new Map(); this.orbs = new Map(); this.t = 0; this.visible = false;
    this.v = new THREE.Vector3(); this.below = new THREE.Vector3();
    this.resize(); addEventListener('resize', () => this.resize());
    this.loop = this.loop.bind(this); this.last = performance.now(); requestAnimationFrame(this.loop);
  }
  resize() { const c = this.r.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight; this.r.setSize(w, h, false); this.cam.aspect = w / h;
    // about the field of view of the phone's main camera along the long side, so drones stay put in the room as you turn
    const longFov = 66 * D2R; this.cam.fov = (w >= h ? 2 * Math.atan(Math.tan(longFov / 2) * h / w) : longFov) / D2R; this.cam.updateProjectionMatrix(); this.W = w; this.H = h; }
  view(yaw, pitch) { this.cam.rotation.set(pitch * D2R, -yaw * D2R, 0); this.cam.updateMatrixWorld(); }
  // screen position (CSS px) and on-screen radius of something at yaw/pitch/distance; null if behind
  project(yaw, pitch, d, radius) {
    const p = this.v.copy(dir(yaw, pitch, d)).applyMatrix4(this.cam.matrixWorldInverse); if (p.z > -0.05) return null;
    const f = (this.H / 2) / Math.tan(this.cam.fov * D2R / 2), z = -p.z;
    return { x: this.W / 2 + p.x / z * f, y: this.H / 2 - p.y / z * f, r: Math.max(3, radius / z * f), z };
  }
  radiusOf(kind) { return blueprint(kind).r; }
  sync(list) {
    const seen = new Set();
    for (const e of list) {
      let d = this.drones.get(e.id);
      if (!d) { d = makeDrone(e.k); this.drones.set(e.id, d); this.scene.add(d.root); }
      seen.add(e.id); d.e = e;
      d.root.position.copy(dir(e.yaw, e.pitch, e.d));
      d.root.lookAt(0, -0.15, 0);
      d.hit = e.ht > 0 ? 1 : Math.max(0, (d.hit || 0) - 0.15);
    }
    for (const [id, d] of this.drones) if (!seen.has(id)) { this.scene.remove(d.root); for (const m of d.flashMats) m.dispose(); this.drones.delete(id); }
  }
  syncOrbs(list) {
    const seen = new Set();
    for (const o of list) {
      const key = o.uid; let m = this.orbs.get(key);
      if (!m) { m = orbMesh(o.kind); this.orbs.set(key, m); this.scene.add(m); }
      seen.add(key); m.position.copy(dir(o.yaw, o.pitch, o.d)); m.userData.life = o.life;
    }
    for (const [k, m] of this.orbs) if (!seen.has(k)) { this.scene.remove(m); this.orbs.delete(k); }
  }
  explode(id, size) { const d = this.drones.get(id); if (!d) return; this.fx.explode(d.root.position.clone(), COL[d.kind], size || (d.kind === 'heavy' ? 1.4 : d.kind === 'sniper' ? 1.1 : 0.8)); }
  explodeAt(yaw, pitch, dist, kind) { this.fx.explode(dir(yaw, pitch, dist), COL[kind] || 0xffa040, kind === 'heavy' ? 1.4 : 1); }
  hit(id) { const d = this.drones.get(id); if (!d) return; d.hit = 1; this.fx.sparks(d.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * d.r, (Math.random() - 0.5) * d.r * 0.5, 0)), COL[d.kind]); }
  shotAt(id) { // a drone fires at the player: tracer from its gun to just under the camera
    const d = this.drones.get(id); if (!d) return; const a = d.tilt.localToWorld(d.gunTip.clone()), b = this.cam.localToWorld(this.below.set((Math.random() - 0.5) * 0.3, -0.35, -0.4));
    this.fx.beam(a, b, d.kind === 'sniper' ? 0xffc040 : COL[d.kind], d.kind === 'sniper' ? 0.25 : 0.12, d.kind === 'sniper' ? 0.02 : 0.01); d.glow.material.opacity = 1; d.flare = 1;
  }
  loop(now) {
    requestAnimationFrame(this.loop); const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    if (!this.visible || document.hidden) return; this.step(dt); this.r.render(this.scene, this.cam);
  }
  step(dt) {
    this.t += dt;
    for (const d of this.drones.values()) {
      const e = d.e || {}; d.t += dt;
      for (let i = 0; i < d.props.length; i++) d.props[i].rotation.z += dt * (60 + i * 7) * d.spin * (i % 2 ? 1 : -1);
      // banking and bobbing
      d.tilt.rotation.z = Math.sin(d.t * 1.3) * 0.12; d.tilt.rotation.x = 0.12 + Math.sin(d.t * 0.9) * 0.05; d.tilt.position.y = Math.sin(d.t * 2.1) * 0.03;
      for (const m of d.flashMats) m.emissive.setRGB(d.hit, d.hit, d.hit);
      // sniper charge ring and laser sight, gunship pre-fire glow
      if (d.ring) { const c = Math.max(0, Math.min(1, e.ch || 0)); d.ring.geometry.dispose(); d.ring.geometry = new THREE.TorusGeometry(0.05 + c * 0.03, 0.008, 8, 40, Math.max(0.001, c * Math.PI * 2)); d.ring.material.opacity = c > 0 ? 0.5 + c * 0.5 : 0; d.ring.lookAt(this.cam.position); }
      const pre = d.kind === 'sniper' ? Math.max(0, Math.min(1, e.ch || 0)) : (e.arrived && e.atk < 0.35 ? 1 - e.atk / 0.35 : 0);
      d.flare = Math.max(0, (d.flare || 0) - dt * 4); d.glow.material.opacity = Math.max(pre * 0.8, d.flare); d.glow.scale.setScalar(0.12 + pre * 0.3 + d.flare * 0.4);
      if (pre > 0.02 && (d.kind === 'sniper' || pre > 0.3)) { if (!d.laser) { d.laser = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: COL[d.kind], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.scene.add(d.laser); }
        const a = d.tilt.localToWorld(d.gunTip.clone()), b = this.cam.localToWorld(this.below.set(0, -0.3, -0.5)); d.laser.position.copy(a); d.laser.lookAt(b); const w = 0.002 + pre * 0.004; d.laser.scale.set(w, w, a.distanceTo(b)); d.laser.material.opacity = 0.25 + pre * 0.5; d.laser.visible = true; }
      else if (d.laser) d.laser.visible = false;
      // a damaged heavy trails smoke
      if (d.kind === 'heavy' && e.hp === 1 && Math.random() < dt * 8) this.fx.smokePuff(d.root.position.clone());
    }
    for (const [id, d] of this.drones) if (d.laser && !this.scene.children.includes(d.root)) { this.scene.remove(d.laser); }
    for (const m of this.orbs.values()) { m.rotation.y += dt * 1.6; m.children[0].position.y = Math.sin(this.t * 2.4) * 0.05; const l = m.userData.life; m.visible = !(l < 2 && Math.sin(this.t * 16) < 0); }
    this.fx.step(dt);
  }
}
const ORBC = { heal: 0x3cff7a, rapid: 0xffb020, shield: 0x4a94ff };
function orbMesh(kind) {
  const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
  const c = ORBC[kind] || 0xffffff, em = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: c, emissiveIntensity: 2.2 });
  inner.add(rbox(0.26, 0.18, 0.18, 0.03, M.gun));
  for (const sx of [-1, 1]) inner.add(put(rbox(0.012, 0.19, 0.19, 0.004, em), sx * 0.13, 0, 0));
  inner.add(put(rbox(0.27, 0.02, 0.06, 0.006, em), 0, 0.09, 0));
  const icon = kind === 'heal' ? [[0.09, 0.03], [0.03, 0.09]] : kind === 'rapid' ? [[0.03, 0.1], [0.03, 0.1]] : [[0.08, 0.08]];
  icon.forEach(([w, h], i) => inner.add(put(new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c })), kind === 'rapid' ? (i ? 0.03 : -0.03) : 0, 0, 0.092)));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 })); glow.scale.setScalar(0.7); inner.add(glow);
  return g;
}

/* ---------- menu showcase + thumbnails ---------- */
class Showcase {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); this.r.setClearColor(0, 0); this.r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.15;
    this.scene = new THREE.Scene(); this.scene.environment = new THREE.PMREMGenerator(this.r).fromScene(new RoomEnvironment(), 0.04).texture;
    const k = new THREE.DirectionalLight(0xffffff, 2.2); k.position.set(-2, 3, 2.5); this.scene.add(k);
    const rim = new THREE.DirectionalLight(0xffc870, 1.4); rim.position.set(2.5, 1, -2); this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 0.5));
    this.cam = new THREE.PerspectiveCamera(28, 2, 0.05, 50); this.cam.position.set(0, 0.55, 2.4); this.cam.lookAt(0, 0, 0);
    this.visible = true; this.t = 0; this.set('heavy'); this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }
  set(kind) { if (this.d) this.scene.remove(this.d.root); this.d = makeDrone(kind); const b = new THREE.Box3().setFromObject(this.d.root), sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()); const s = 1.25 / Math.max(sz.x, sz.z, sz.y * 2); this.d.root.scale.setScalar(s); this.d.tilt.position.set(-c.x, -c.y, -c.z); this.d.base = this.d.tilt.position.y; this.scene.add(this.d.root); this.kind = kind; }
  loop(now) {
    requestAnimationFrame(this.loop); if (!this.visible || document.hidden || now - (this.lastR || 0) < 31) return; const dt = this.lastR ? Math.min(0.05, (now - this.lastR) / 1000) : 0.016; this.lastR = now;
    const c = this.r.domElement, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
    if (c.width !== Math.floor(w * this.r.getPixelRatio())) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    this.t += dt; const d = this.d; d.root.rotation.y = this.t * 0.35; for (let i = 0; i < d.props.length; i++) d.props[i].rotation.z += dt * 40 * (i % 2 ? 1 : -1);
    d.tilt.position.y = d.base + Math.sin(this.t * 1.6) * 0.02; d.tilt.rotation.z = Math.sin(this.t * 0.9) * 0.06;
    this.r.render(this.scene, this.cam);
  }
  thumb(kind, W = 240, H = 150) {
    const prev = this.kind; this.set(kind); this.d.root.rotation.y = 0.6; this.d.tilt.rotation.set(0.15, 0, 0);
    const old = this.r.getSize(new THREE.Vector2()); this.r.setSize(W, H, false); this.cam.aspect = W / H; this.cam.updateProjectionMatrix(); this.r.render(this.scene, this.cam);
    const url = this.r.domElement.toDataURL('image/png'); this.r.setSize(old.x, old.y, false); this.cam.aspect = old.x / old.y; this.cam.updateProjectionMatrix(); this.set(prev); return url;
  }
}

let world = null, show = null;
const api = {
  ok: true, err: '',
  world(canvas) { if (!world) { try { world = new World(canvas); } catch (e) { api.err = 'world: ' + (e && e.message || e); throw e; } } return world; },
  showcase(canvas) { if (!show) { try { show = new Showcase(canvas); } catch (e) { api.err = 'hero: ' + (e && e.message || e); throw e; } } return show; },
  show(on) { if (world) { world.visible = on; if (on) world.resize(); } },
  heroVisible(on) { if (show) show.visible = on; },
  view(y, p) { world && world.view(y, p); },
  quality(level) { if (!world) return; const r = Math.min(level, devicePixelRatio || 1); if (r > 0 && world.r.getPixelRatio() !== r) { world.r.setPixelRatio(r); world.resize(); } },
  hero() { return show; },
  project(y, p, d, r) { return world ? world.project(y, p, d, r) : null; },
  radius(kind) { return blueprint(kind).r; },
  sync(list) { world && world.sync(list); },
  syncOrbs(list) { world && world.syncOrbs(list); },
  explode(id, s) { world && world.explode(id, s); },
  explodeAt(y, p, d, k) { world && world.explodeAt(y, p, d, k); },
  hit(id) { world && world.hit(id); },
  shotAt(id) { world && world.shotAt(id); },
  thumbs() { if (!show) return {}; const o = {}; for (const k of ['scout', 'heavy', 'sniper']) o[k] = show.thumb(k); return o; },
  _world: () => world,
};
window.D3 = api;
window.dispatchEvent(new Event('d3-ready'));
