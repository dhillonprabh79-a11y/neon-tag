// Neon Tag first-person weapons: real-proportioned guns built from primitives, lit with PBR,
// animated for recoil, slide blowback, reload, aim-down-sights, sway and swaps.
import * as THREE from './vendor/three.module.min.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

/* ---------- materials ---------- */
const mt = {
  slide: new THREE.MeshStandardMaterial({ color: 0x4a4d52, metalness: 0.6, roughness: 0.38 }),
  frame: new THREE.MeshStandardMaterial({ color: 0x2a2b2e, metalness: 0.0, roughness: 0.62 }),
  stipple: new THREE.MeshStandardMaterial({ color: 0x1e1f21, metalness: 0, roughness: 0.95 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, metalness: 0.35, roughness: 0.5 }),
  black: new THREE.MeshBasicMaterial({ color: 0x050505 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xb4b9bf, metalness: 1, roughness: 0.25 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xd2a94c, metalness: 1, roughness: 0.3 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x2e2d2b, metalness: 0, roughness: 0.84 }),
  glove2: new THREE.MeshStandardMaterial({ color: 0x23221f, metalness: 0, roughness: 0.9 }),
  pad: new THREE.MeshStandardMaterial({ color: 0x55504a, metalness: 0, roughness: 0.75 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x3a3d40, metalness: 0, roughness: 0.95 }),
  sleeveDark: new THREE.MeshStandardMaterial({ color: 0x25272a, metalness: 0, roughness: 0.95 }),
  accent: new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0xffc21a, emissiveIntensity: 2.2, roughness: 0.4 }),
  dot: new THREE.MeshBasicMaterial({ color: 0xc8ff6a }),
  reticle: new THREE.MeshBasicMaterial({ color: 0xff2a2a }),
  lens: new THREE.MeshBasicMaterial({ color: 0x9fe7ff, transparent: true, opacity: 0.14, depthWrite: false }),
  scopeLens: new THREE.MeshStandardMaterial({ color: 0x0b1a2a, metalness: 0.9, roughness: 0.05, emissive: 0x06243a, emissiveIntensity: 0.6 }),
};

/* ---------- geometry helpers (model units = cm, forward = -Z, up = +Y) ---------- */
const V = (x, u, f) => new THREE.Vector3(x, u, -f);
function rbox(w, h, l, r, mat) {
  r = Math.max(0.01, Math.min(r, w / 2 - 0.005, h / 2 - 0.005, l / 2 - 0.005));
  return new THREE.Mesh(new RoundedBoxGeometry(w, h, l, 3, r), mat);
}
function at(m, x, y, f, rx = 0, ry = 0, rz = 0) { m.position.set(x, y, -f); m.rotation.set(rx, ry, rz); return m; }
// side profile in (forward, up), extruded across the width (X)
function prof(pts, w, mat, b = 0.12, holes) {
  const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  (holes || []).forEach(h => s.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1])))));
  const d = Math.max(0.01, w - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -d / 2); g.rotateY(Math.PI / 2); g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}
// front profile in (x, up), extruded along the barrel axis between f0 and f1
function front(pts, f0, f1, mat, holes, b = 0.08) {
  const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  (holes || []).forEach(h => s.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1])))));
  const d = Math.max(0.01, f1 - f0 - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -f1 + b); g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}
function cyl(r, len, mat, seg = 24, r2) { const g = new THREE.CylinderGeometry(r, r2 ?? r, len, seg); g.rotateX(Math.PI / 2); return new THREE.Mesh(g, mat); }
// a limb segment between two points (cm), radius r0 at a and r1 at b, with rounded ends
function seg(a, b, r0, r1, mat, caps = true) {
  const g = new THREE.Group(), d = b.clone().sub(a), len = d.length();
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 18, 1, true), mat);
  c.position.copy(a).addScaledVector(d, 0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.add(c);
  if (caps) { const s0 = new THREE.Mesh(new THREE.SphereGeometry(r0, 16, 12), mat); s0.position.copy(a); g.add(s0); const s1 = new THREE.Mesh(new THREE.SphereGeometry(r1, 16, 12), mat); s1.position.copy(b); g.add(s1); }
  return g;
}
function ball(p, r, mat, sx = 1, sy = 1, sz = 1) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat); m.position.copy(p); m.scale.set(sx, sy, sz); return m; }
function rr(x0, y0, x1, y1, r, n = 5) {
  const p = [], c = [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, Math.PI / 2], [x0 + r, y0 + r, Math.PI], [x1 - r, y0 + r, 1.5 * Math.PI]];
  for (const [cx, cy, a0] of c) for (let i = 0; i <= n; i++) { const a = a0 + i / n * Math.PI / 2; p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return p;
}
// finger: an arc of a torus around an axis, with a rounded tip
function finger(R, r, a0, a1, mat, sx = 1) {
  const g = new THREE.Group(), t = new THREE.Mesh(new THREE.TorusGeometry(R, r, 10, 24, a1 - a0), mat);
  t.rotation.z = a0; g.add(t);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat); tip.position.set(Math.cos(a1) * R, Math.sin(a1) * R, 0); g.add(tip);
  g.scale.x = sx; return g;
}

/* ---------- hands ---------- */
// Right hand around a raked pistol grip. o = grip axis point under the tang (f, u), rake in radians.
function chain(pts, radii, mat) { const g = new THREE.Group(); for (let i = 0; i < pts.length - 1; i++) g.add(seg(pts[i], pts[i + 1], radii[i], radii[i + 1], mat)); return g; }
function rightHand(o, rake, opts = {}) {
  const h = new THREE.Group(), gw = opts.gw || 1.45;
  const grip = new THREE.Group(); grip.position.copy(V(0, o[1], o[0])); grip.rotation.x = -rake; h.add(grip);
  const L = (x, u, f) => new THREE.Vector3(x, u, -f); // grip-local (x, along grip, forward of grip axis)
  // palm: wraps the right side and the back strap
  grip.add(at(rbox(3.0, 8.6, 5.6, 1.4, mt.glove), gw - 0.25, -4.4, -0.7));
  grip.add(at(rbox(2.4, 3.6, 2.6, 1.0, mt.glove), gw - 0.8, -1.4, -1.9));
  // middle, ring and little fingers: three phalanges each, around the front strap
  const FR = [[-2.75, 1.0], [-4.6, 0.97], [-6.35, 0.86]];
  for (const [u, k] of FR) {
    const fp = [L(gw + 0.4, u, 0.9), L(gw + 0.1, u, 3.45 * k + 0.1), L(-gw + 0.4, u - 0.1, 3.7 * k + 0.1), L(-gw - 0.62, u - 0.15, 2.0 * k)];
    grip.add(chain(fp, [0.9 * k, 0.88 * k, 0.82 * k, 0.7 * k], mt.glove));
  }
  grip.add(at(rbox(0.55, 3.4, 2.8, 0.25, mt.pad), gw + 1.2, -3.6, -0.4));
  // wrist, cuff with strap, sleeve
  const wA = L(gw - 0.3, -7.6, -1.7), dir = new THREE.Vector3(0.12, -0.55, 0.83).normalize(), wB = wA.clone().addScaledVector(dir, 4.4);
  grip.add(seg(wA, wB, 2.15, 2.35, mt.glove, false));
  grip.add(seg(wB.clone().addScaledVector(dir, -0.8), wB.clone().addScaledVector(dir, 1.7), 2.62, 2.72, mt.glove2, false));
  grip.add(ball(wB.clone().addScaledVector(dir, 0.4).add(new THREE.Vector3(-2.45, 0.1, 0)), 0.85, mt.pad, 0.55, 1.5, 1.7));
  const sA = wB.clone().addScaledVector(dir, 1.5), sB = sA.clone().addScaledVector(dir, 26).add(new THREE.Vector3(1.8, 0, 0));
  grip.add(seg(sA, sB, 3.1, 3.8, mt.sleeve, false));
  grip.add(seg(sA.clone().addScaledVector(dir, -0.5), sA.clone().addScaledVector(dir, 1.6), 3.25, 3.3, mt.sleeveDark, false));
  // thumb base and thumb along the left side of the frame
  const T = opts.thumb || [-2.3, -0.25, 1.2, 0.35, 3.7, 0.55];
  h.add(ball(V(-gw + 0.2, -1.5, o[0] - 1.9), 1.55, mt.glove, 0.78, 1.25, 1.25));
  h.add(chain([V(-gw - 0.1, T[1] - 0.6, T[0] - 0.6), V(-gw - 0.42, T[1], T[0]), V(-gw - 0.5, T[3], T[2]), V(-gw - 0.42, T[5], T[4])], [1.15, 1.0, 0.9, 0.78], mt.glove));
  // trigger finger reaching into the guard from the right side
  const I = opts.index || [2.1, -1.05, 4.75, -1.3];
  h.add(chain([V(gw + 0.4, I[1] + 0.1, I[0] - 0.6), V(gw + 0.42, I[1], I[0] + 0.9), V(gw - 0.1, I[1] - 0.15, I[2] - 0.9), V(0.35, I[3], I[2])], [0.86, 0.82, 0.74, 0.64], mt.glove));
  return h;
}
// Left support hand under a handguard centred at (f, u) with radius rad
function leftHand(f, u, rad) {
  const h = new THREE.Group(), R = rad + 0.72;
  h.add(at(rbox(4.6, 2.8, 7.8, 1.2, mt.glove), -0.6, u - rad - 1.3, f - 0.6, 0, 0, 0.18));
  for (let i = 0; i < 4; i++) { const fg = finger(R - i * 0.06, 0.72 - i * 0.04, -0.62 * Math.PI, 0.18 * Math.PI, mt.glove); fg.position.copy(V(0, u, f + 2.6 - i * 1.65)); h.add(fg); }
  h.add(ball(V(-rad - 0.2, u - rad - 0.7, f - 3.2), 1.7, mt.glove, 0.9, 1.1, 1.4));
  h.add(seg(V(-rad - 0.65, u - rad * 0.55, f - 2.2), V(-rad - 0.6, u - rad * 0.15, f + 1.0), 0.92, 0.84, mt.glove));
  h.add(seg(V(-rad - 0.6, u - rad * 0.15, f + 1.0), V(-rad - 0.45, u + 0.1, f + 3.4), 0.84, 0.76, mt.glove));
  const wA = V(-1.6, u - rad - 2.0, f - 3.6), dir = new THREE.Vector3(-0.42, -0.42, 0.8).normalize(), wB = wA.clone().addScaledVector(dir, 5);
  h.add(seg(wA, wB, 2.2, 2.4, mt.glove, false));
  h.add(seg(wB.clone().addScaledVector(dir, -0.9), wB.clone().addScaledVector(dir, 1.5), 2.7, 2.8, mt.glove2, false));
  const sA = wB.clone().addScaledVector(dir, 1.1), sB = sA.clone().addScaledVector(dir, 30);
  h.add(seg(sA, sB, 3.2, 3.9, mt.sleeve, false));
  return h;
}

/* ---------- weapons ---------- */
function grooves(a, b, n, amp) { // subtle finger grooves along a front strap from a to b (bulging forward)
  const out = [], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = dy / L * -1, ny = dx / L;
  for (let i = 0; i <= n * 4; i++) { const t = i / (n * 4), k = Math.sin(t * Math.PI * n) ** 2 * amp; out.push([a[0] + dx * t + nx * k * -1, a[1] + dy * t + ny * k * -1]); }
  return out;
}
function pistol(o = {}) {
  const g = new THREE.Group(), L = o.len || 15.6, T = o.top || 4.8, W = o.w || 2.5, slide = new THREE.Group();
  slide.add(prof([[-3, 1.6], [L, 1.6], [L, T - 0.55], [L - 0.55, T], [-2.45, T], [-3, T - 0.5]], W, mt.slide, 0.16));
  for (let i = 0; i < 7; i++) slide.add(at(rbox(W + 0.05, T - 2.35, 0.13, 0.03, mt.dark), 0, (T + 1.6) / 2 + 0.12, -2.45 + i * 0.42));
  for (let i = 0; i < 5; i++) slide.add(at(rbox(W + 0.05, T - 2.65, 0.12, 0.03, mt.dark), 0, (T + 1.6) / 2 + 0.22, L - 3.7 + i * 0.42));
  slide.add(at(rbox(0.1, 1.2, 3.5, 0.05, mt.black), W / 2, T - 1.15, L * 0.49));
  slide.add(at(rbox(0.12, 0.55, 2.2, 0.05, mt.steel), W / 2 - 0.02, T - 1.25, L * 0.49));
  for (const sx of [-1, 1]) slide.add(at(rbox(0.06, 0.15, L - 5.5, 0.03, mt.accent), sx * (W / 2 + 0.02), 2.0, L / 2 - 0.3));
  slide.add(at(rbox(0.36, 0.6, 0.7, 0.08, mt.dark), 0, T + 0.28, L - 1.0));
  slide.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), mt.dot), 0, T + 0.42, L - 1.36));
  for (const sx of [-1, 1]) { slide.add(at(rbox(0.5, 0.62, 0.8, 0.08, mt.dark), sx * 0.56, T + 0.3, -1.9)); slide.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), mt.dot), sx * 0.56, T + 0.4, -1.48)); }
  if (o.cannon) {
    slide.add(at(rbox(1.1, 0.5, L - 1.5, 0.18, mt.slide), 0, T + 0.24, L / 2));
    for (let i = 0; i < 6; i++) slide.add(at(rbox(1.15, 0.2, 0.5, 0.05, mt.dark), 0, T + 0.36, 1 + i * 2));
    slide.add(at(rbox(W + 0.4, T - 1.2, 3.0, 0.3, mt.slide), 0, (T + 1.2) / 2 + 0.6, L + 1.4));
    for (let i = 0; i < 3; i++) slide.add(at(rbox(W + 0.45, 0.32, 0.45, 0.05, mt.black), 0, T - 0.6, L + 0.6 + i * 0.8));
  }
  g.add(slide);
  const muzF = o.cannon ? L + 2.95 : L + 0.1;
  g.add(at(cyl(0.62, 0.5, mt.steel), 0, 3.05, muzF - 0.05));
  g.add(at(cyl(0.34, 0.54, mt.black), 0, 3.05, muzF + 0.02));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.07, 8, 28), mt.accent); ring.position.set(0, 3.05, -(muzF + 0.25)); g.add(ring);
  // polymer frame: dust cover, squared trigger guard, raked grip with soft finger grooves, beavertail
  const FS = [2.3, -2.25], FB = [-0.95, -9.95];
  const outer = [[-2.7, 1.6], [L - 0.8, 1.6], [L - 0.8, 0.3], [7.6, 0.3], [7.6, -0.55], [7.3, -2.35], [6.7, -2.85], [3.1, -2.85], ...grooves(FS, FB, 3, 0.2), [-1.25, -10.3], [-5.9, -8.5], [-5.62, -8.1], [-4.75, -4.45], [-3.15, -0.85], [-4.05, 0.1], [-3.65, 0.85]];
  const guard = [[3.0, -0.12], [6.95, -0.12], [7.05, -0.6], [6.8, -2.2], [6.45, -2.42], [3.55, -2.42], [2.95, -1.9]];
  g.add(prof(outer, 2.6, mt.frame, 0.2, [guard]));
  for (let i = 0; i < 3; i++) g.add(at(rbox(2.45, 0.14, 0.38, 0.04, mt.dark), 0, 0.25, L - 5.6 + i * 1.4));
  g.add(at(rbox(0.42, 1.65, 0.5, 0.15, mt.dark), 0, -0.95, 4.75, -0.3));
  for (const sx of [-1, 1]) g.add(at(rbox(0.08, 5.4, 3.5, 0.5, mt.stipple), sx * 1.31, -5.3, -1.75, -0.39));
  g.add(at(rbox(0.22, 0.34, 1.5, 0.1, mt.dark), -1.37, 1.35, 5.6));
  g.add(at(rbox(0.22, 0.3, 0.5, 0.08, mt.dark), -1.37, 0.95, 7.0));
  const mag = new THREE.Group();
  mag.add(prof([[-0.9, -9.9], [-1.25, -10.42], [-6.0, -8.6], [-5.66, -8.08]], 2.9, mt.dark, 0.15));
  mag.add(at(rbox(2.2, 8.0, 3.4, 0.2, mt.dark), 0, -5.6, -2.0, -0.39));
  g.add(mag);
  const hands = new THREE.Group(); hands.add(rightHand([-0.45, -1.0], 0.39, { gw: 1.3 }));
  return { g, slide, mag, magAxis: new THREE.Vector3(0, -0.924, 0.383), hands, muzzle: new THREE.Vector3(0, 3.05, -(muzF + 0.3)), sightY: T + 0.55, eject: new THREE.Vector3(W / 2, T - 1.2, -L * 0.49) };
}

function stockM4(f0, u0) { // buffer tube + collapsible stock, starting at the receiver back (f0) on the bore line u0
  const g = new THREE.Group();
  g.add(at(cyl(1.25, 13, mt.dark), 0, u0 + 0.3, f0 - 6.5));
  g.add(prof([[f0 - 6, u0 + 1.9], [f0 - 17, u0 + 2.1], [f0 - 19.5, u0 + 1.6], [f0 - 19.5, u0 - 6.6], [f0 - 17.6, u0 - 6.6], [f0 - 13.5, u0 - 1.6], [f0 - 6, u0 - 1.1]], 3.6, mt.frame, 0.35));
  g.add(at(rbox(3.7, 8.4, 1.0, 0.3, mt.stipple), 0, u0 - 2.4, f0 - 19.6));
  return g;
}
function rifle() {
  const g = new THREE.Group(), u0 = 2.2;
  g.add(prof([[-8, 0.2], [10, 0.2], [10, 4.2], [-7.4, 4.2], [-8, 3.6]], 3.0, mt.slide, 0.2));
  g.add(prof([[-6, -1.7], [6.8, -1.7], [7.6, -0.6], [7.6, 0.3], [-6, 0.3]], 2.8, mt.frame, 0.18));
  g.add(at(rbox(0.1, 1.4, 4.2, 0.1, mt.black), 1.52, 2.4, 3.2));
  g.add(at(rbox(1.6, 0.7, 1.6, 0.2, mt.dark), 0.9, 3.4, -7.4));
  g.add(at(rbox(3.8, 4.0, 18.6, 0.6, mt.frame), 0, u0, 19.4));
  for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) g.add(at(rbox(0.08, 0.75, 2.2, 0.3, mt.black), sx * 1.9, u0 - 0.2, 12 + i * 3.3));
  g.add(at(rbox(1.6, 0.45, 37, 0.08, mt.dark), 0, 4.45, 10.3));
  for (let i = 0; i < 35; i++) g.add(at(rbox(1.7, 0.2, 0.2, 0.03, mt.slide), 0, 4.72, -7.6 + i * 1.04));
  for (const sx of [-1, 1]) g.add(at(rbox(0.06, 0.16, 15, 0.03, mt.accent), sx * 1.92, 0.6, 19.5));
  g.add(at(cyl(0.62, 8, mt.slide), 0, u0, 32.6));
  g.add(at(cyl(0.98, 3.4, mt.slide), 0, u0, 38.2));
  for (let i = 0; i < 3; i++) g.add(at(rbox(2.06, 0.26, 0.38, 0.05, mt.black), 0, u0, 37.4 + i * 0.66));
  g.add(at(cyl(0.38, 0.4, mt.black), 0, u0, 39.8));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.08, 8, 28), mt.accent); ring.position.set(0, u0, -39.95); g.add(ring);
  g.add(prof([[-3.7, -1.6], [-0.5, -1.6], [-0.6, -2.4], [-2.9, -8.6], [-3.6, -9.2], [-6.5, -8.2], [-6.3, -7.6]], 2.7, mt.frame, 0.3));
  g.add(prof(rr(-0.6, -3.6, 4.8, -1.6, 0.6), 1.2, mt.frame, 0.1, [rr(0, -3.1, 4.2, -1.9, 0.35)]));
  g.add(at(rbox(0.45, 1.3, 0.5, 0.15, mt.dark), 0, -2.3, 1.6, -0.3));
  const mag = new THREE.Group(); mag.add(at(rbox(2.4, 11, 3.7, 0.3, mt.dark), 0, -6.6, 4.6, 0.22)); for (let i = 0; i < 4; i++) mag.add(at(rbox(2.5, 0.22, 3.8, 0.08, mt.frame), 0, -3.4 - i * 2.2, 4.1 + i * 0.48, 0.22)); g.add(mag);
  g.add(stockM4(-8, u0));
  const holo = new THREE.Group();
  holo.add(at(rbox(3.0, 0.8, 5.6, 0.2, mt.dark), 0, 5.2, 4.5));
  holo.add(front(rr(-1.75, 5.5, 1.75, 9.2, 0.55), 2.6, 6.4, mt.dark, [rr(-1.35, 5.95, 1.35, 8.8, 0.35)]));
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 2.85), mt.lens); lens.position.set(0, 7.37, -4.5); holo.add(lens);
  const ret = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.4, 24), mt.reticle); ret.position.set(0, 7.37, -4.48); holo.add(ret);
  const rd = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), mt.reticle); rd.position.set(0, 7.37, -4.47); holo.add(rd);
  g.add(holo);
  const hands = new THREE.Group(); hands.add(rightHand([-3.0, -2.1], 0.36, { gw: 1.35, thumb: [-4.2, -0.6, -1.0, 0.0, 1.8, 0.1], index: [-0.6, -2.0, 1.6, -2.4] })); hands.add(leftHand(21, u0, 2.0));
  return { g, slide: null, mag, magAxis: new THREE.Vector3(0, -0.974, -0.22), hands, muzzle: new THREE.Vector3(0, u0, -40.2), sightY: 7.37, eject: new THREE.Vector3(1.5, 2.4, -3.2) };
}

function shotgun() {
  const g = new THREE.Group(), u0 = 2.8;
  g.add(prof([[-7, -1.2], [9, -1.2], [9, 4.0], [-6.5, 4.0], [-7, 3.3]], 3.1, mt.slide, 0.2));
  g.add(at(rbox(0.1, 1.6, 4.6, 0.2, mt.black), 1.57, 2.0, 3.0));
  g.add(at(cyl(0.95, 34, mt.slide), 0, u0, 26));
  g.add(at(cyl(0.52, 0.5, mt.black), 0, u0, 43.1));
  g.add(at(cyl(0.85, 26, mt.dark), 0, 0.85, 22));
  g.add(at(cyl(0.9, 0.6, mt.slide), 0, 0.85, 35.2));
  const pump = new THREE.Group(); pump.add(at(cyl(1.75, 11, mt.frame, 24), 0, 1.0, 20.5)); for (let i = 0; i < 7; i++) pump.add(at(new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.16, 6, 24), mt.stipple), 0, 1.0, 15.8 + i * 1.5)); g.add(pump);
  g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), mt.dot), 0, 3.85, 42.4));
  g.add(at(rbox(0.6, 0.5, 34, 0.15, mt.dark), 0, 3.85, 25.5));
  g.add(prof([[-3.5, -1.2], [-0.4, -1.2], [-0.5, -2.0], [-2.7, -8.2], [-3.4, -8.8], [-6.3, -7.8], [-6.1, -7.2]], 2.8, mt.frame, 0.3));
  g.add(prof(rr(-0.6, -3.2, 4.4, -1.2, 0.6), 1.2, mt.frame, 0.1, [rr(0, -2.7, 3.8, -1.5, 0.35)]));
  g.add(prof([[-7, 0.2], [-7, 3.6], [-20, 3.0], [-24, 2.6], [-24, -4.2], [-21, -4.2], [-12, -1.0], [-8.5, -0.8]], 3.2, mt.frame, 0.35));
  g.add(at(rbox(3.4, 7.0, 1.0, 0.3, mt.stipple), 0, -0.8, -24.1));
  for (const sx of [-1, 1]) g.add(at(rbox(0.06, 0.16, 10, 0.03, mt.accent), sx * 1.6, -0.4, 2.5));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.08, 8, 28), mt.accent); ring.position.set(0, u0, -43.2); g.add(ring);
  const hands = new THREE.Group(); hands.add(rightHand([-2.9, -1.7], 0.36, { gw: 1.4, thumb: [-4.0, -0.4, -1.0, 0.2, 1.6, 0.4], index: [-0.6, -1.8, 1.6, -2.0] }));
  const lh = leftHand(20.5, 1.0, 1.75); hands.add(lh);
  return { g, slide: pump, mag: null, hands, pumpHand: lh, muzzle: new THREE.Vector3(0, u0, -43.6), sightY: 3.95, eject: new THREE.Vector3(1.6, 2.0, -3) };
}

function sniper() {
  const g = new THREE.Group(), u0 = 1.7;
  g.add(prof([[-9, -0.4], [12, -0.4], [12, 3.6], [-8.4, 3.6], [-9, 3.0]], 3.2, mt.slide, 0.2));
  g.add(prof([[12, -0.8], [31, 0.0], [31, 3.1], [12, 3.4]], 3.6, mt.frame, 0.35));
  g.add(at(cyl(0.78, 26, mt.slide, 24, 0.68), 0, u0, 43));
  g.add(at(cyl(1.05, 4.2, mt.slide), 0, u0, 57.5));
  for (let i = 0; i < 4; i++) g.add(at(rbox(2.2, 0.26, 0.4, 0.05, mt.black), 0, u0, 56.2 + i * 0.75));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.08, 8, 28), mt.accent); ring.position.set(0, u0, -59.7); g.add(ring);
  const bolt = new THREE.Group(); bolt.add(at(cyl(0.3, 2.4, mt.steel), 2.6, 2.4, 2.0, 0, Math.PI / 2, 0)); bolt.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 14), mt.dark), 3.8, 2.4, 2.0)); g.add(bolt);
  const scope = new THREE.Group();
  scope.add(at(cyl(1.35, 16, mt.dark), 0, 7.1, 4.5));
  scope.add(at(cyl(1.95, 5.5, mt.dark, 28, 1.4), 0, 7.1, 14.0));
  scope.add(at(cyl(1.75, 3.4, mt.dark, 28, 1.35), 0, 7.1, -4.6));
  scope.add(at(cyl(1.0, 1.8, mt.dark), 0, 8.7, 4.0, Math.PI / 2, 0, 0));
  scope.add(at(cyl(1.0, 1.6, mt.dark), 1.6, 7.1, 4.0, 0, Math.PI / 2, 0));
  const lensF = new THREE.Mesh(new THREE.CircleGeometry(1.7, 28), mt.scopeLens); lensF.position.set(0, 7.1, -16.76); scope.add(lensF);
  const lensB = new THREE.Mesh(new THREE.CircleGeometry(1.5, 28), mt.scopeLens); lensB.rotation.y = Math.PI; lensB.position.set(0, 7.1, 6.31); scope.add(lensB);
  for (const f of [-1, 8]) scope.add(at(rbox(2.2, 3.4, 1.4, 0.2, mt.dark), 0, 5.0, f));
  g.add(scope);
  g.add(prof([[-3.8, -0.4], [-0.6, -0.4], [-0.7, -1.2], [-2.9, -7.6], [-3.6, -8.2], [-6.5, -7.2], [-6.3, -6.6]], 2.8, mt.frame, 0.3));
  g.add(prof(rr(-0.6, -2.6, 4.4, -0.4, 0.6), 1.2, mt.frame, 0.1, [rr(0, -2.1, 3.8, -0.7, 0.35)]));
  const mag = new THREE.Group(); mag.add(at(rbox(2.6, 4.2, 6.0, 0.3, mt.dark), 0, -2.0, 7.0)); g.add(mag);
  g.add(prof([[-9, -0.4], [-9, 3.4], [-17, 3.6], [-19, 4.4], [-23, 4.4], [-25, 3.4], [-27, 3.4], [-27, -4.4], [-24.5, -4.4], [-19, -1.8], [-14, -2.2], [-10.5, -0.9]], 3.4, mt.frame, 0.38));
  g.add(at(rbox(3.6, 7.6, 1.0, 0.3, mt.stipple), 0, -0.5, -27.1));
  for (const sx of [-1, 1]) g.add(at(rbox(0.06, 0.16, 16, 0.03, mt.accent), sx * 1.82, 0.6, 21));
  const hands = new THREE.Group(); hands.add(rightHand([-3.0, -0.9], 0.36, { gw: 1.4, thumb: [-4.2, 0.6, -1.0, 1.2, 1.4, 1.4], index: [-0.6, -0.8, 1.6, -1.0] })); hands.add(leftHand(23, 1.4, 2.0));
  return { g, slide: bolt, mag, magAxis: new THREE.Vector3(0, -1, 0), hands, muzzle: new THREE.Vector3(0, u0, -60), sightY: 7.1, eject: new THREE.Vector3(1.7, 2.4, -2.0), scoped: true };
}

const BUILD = { pistol: () => pistol(), cannon: () => pistol({ cannon: true, len: 19.5, top: 5.4, w: 2.8 }), rifle, scatter: shotgun, rail: sniper };
const POSE = {
  pistol: { hip: [0.095, -0.082, -0.27], ads: -0.27, scale: 0.0105, yaw: 0.07 },
  cannon: { hip: [0.095, -0.082, -0.29], ads: -0.29, scale: 0.0105, yaw: 0.07 },
  rifle: { hip: [0.11, -0.115, -0.4], ads: -0.2, scale: 0.0092, yaw: 0.04, conv: 2.4 },
  scatter: { hip: [0.11, -0.11, -0.42], ads: -0.23, scale: 0.0092, yaw: 0.04, conv: 2.4 },
  rail: { hip: [0.11, -0.115, -0.42], ads: -0.19, scale: 0.0088, yaw: 0.04, conv: 2.4 },
};

/* ---------- flash + beam textures ---------- */
function flashTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.18, 'rgba(255,214,120,.95)'); g.addColorStop(0.45, 'rgba(255,140,40,.45)'); g.addColorStop(1, 'rgba(255,90,20,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.globalCompositeOperation = 'lighter'; x.fillStyle = 'rgba(255,200,110,.55)';
  for (let i = 0; i < 6; i++) { x.save(); x.translate(64, 64); x.rotate(i * Math.PI / 3 + 0.3); x.beginPath(); x.moveTo(0, -5); x.lineTo(60, 0); x.lineTo(0, 5); x.fill(); x.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------- first-person view ---------- */
class FPView {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.r.setClearColor(0x000000, 0); this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05;
    this.r.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(this.r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.cam = new THREE.PerspectiveCamera(52, 1, 0.02, 50);
    this.hemi = new THREE.HemisphereLight(0xdfeeff, 0x2a2622, 0.9); this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xffffff, 1.7); this.key.position.set(-1.2, 2.2, 1.4); this.scene.add(this.key);
    this.rim = new THREE.DirectionalLight(0x9ccaff, 1.1); this.rim.position.set(1.5, 0.6, -2); this.scene.add(this.rim);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 1.6, 2); this.scene.add(this.flashLight);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.kick = new THREE.Group(); this.root.add(this.kick);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    this.scene.add(this.flash);
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xffc21a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const bg = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true); bg.translate(0, 0.5, 0); bg.rotateX(Math.PI / 2);
    this.beam = new THREE.Mesh(bg, this.beamMat); this.scene.add(this.beam);
    this.shells = [];
    this.shellGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.019, 10);
    this.aim = new THREE.Vector2(0, 0); this.ads = 0; this.adsT = 0; this.rec = 0; this.recV = 0; this.slideK = 0;
    this.reloadT = -1; this.reloadD = 1; this.swapT = 1; this.lowerT = 0; this.lowered = false;
    this.sway = new THREE.Vector2(); this.swayT = new THREE.Vector2(); this.bob = 0; this.t = 0; this.visible = false; this.id = null;
    this.tmpV = new THREE.Vector3(); this.v0 = new THREE.Vector3(); this.v1 = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.v3 = new THREE.Vector3(); this.v4 = new THREE.Vector3(); this.yDown = new THREE.Vector3(0, -1, 0); this.q1 = new THREE.Quaternion(); this.q2 = new THREE.Quaternion(); this.tmpQ = new THREE.Quaternion(); this.tmpQ2 = new THREE.Quaternion(); this.yAxis = new THREE.Vector3(0, 1, 0); this.fwd = new THREE.Vector3(0, 0, -1);
    this.resize(); addEventListener('resize', () => this.resize());
    this.loop = this.loop.bind(this); this.last = performance.now(); requestAnimationFrame(this.loop);
  }
  resize() { const c = this.r.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.fov = w < h ? 60 : 50; this.cam.updateProjectionMatrix(); }
  setWeapon(id) {
    if (this.id === id && this.w) return; this.pending = id; this.swapT = 0;
  }
  _mount(id) {
    if (this.w) { this.kick.remove(this.w.g); this.kick.remove(this.w.hands); }
    this.cache = this.cache || {};
    let w = this.cache[id];
    if (!w) { w = this.cache[id] = BUILD[id](); w.id = id; const s = POSE[id].scale; w.g.scale.setScalar(s); w.hands.scale.setScalar(s); w.slideBase = w.slide ? w.slide.position.clone() : null; w.magBase = w.mag ? w.mag.position.clone() : null; }
    this.w = w; this.id = id; this.reloadT = -1; this.slideK = 0;
    if (w.slideBase) w.slide.position.copy(w.slideBase); if (w.magBase) { w.mag.position.copy(w.magBase); w.mag.visible = true; } if (w.pumpHand) w.pumpHand.position.z = 0;
    this.kick.add(w.g); this.kick.add(w.hands);
    this.slideBase = w.slideBase; this.magBase = w.magBase;
  }
  setAccent(hex) { mt.accent.emissive.set(hex); this.beamMat.color.set(hex); }
  setAim(nx, ny) { this.aim.set(nx, ny); }
  setADS(on) { this.ads = on ? 1 : 0; }
  lower(on) { this.lowered = !!on; }
  addSway(dx, dy) { this.swayT.x = Math.max(-1, Math.min(1, this.swayT.x + dx)); this.swayT.y = Math.max(-1, Math.min(1, this.swayT.y + dy)); }
  fire() {
    if (!this.w) return; const id = this.id;
    this.recV += id === 'rail' ? 9 : id === 'scatter' ? 8 : id === 'cannon' ? 7.5 : id === 'rifle' ? 3.2 : 5;
    this.slideK = 1; this.flashK = 1; this.beamK = 1;
    const muz = this.w.g.localToWorld(this.w.muzzle.clone());
    this.flash.position.copy(muz); this.flash.material.rotation = Math.random() * 6.28;
    const fs = id === 'scatter' || id === 'rail' || id === 'cannon' ? 0.11 : 0.075; this.flash.scale.set(fs, fs, fs);
    this.flashLight.position.copy(muz);
    const tgt = this.aimPoint(6); const d = tgt.clone().sub(muz), len = d.length();
    this.beam.position.copy(muz); this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()); this.beam.scale.set(0.0022, 0.0022, len);
    if (this.w.eject && (id === 'pistol' || id === 'cannon' || id === 'rifle')) this.ejectShell();
  }
  ejectShell() {
    const m = new THREE.Mesh(this.shellGeo, mt.brass); const p = this.w.g.localToWorld(this.w.eject.clone()); m.position.copy(p);
    const v = new THREE.Vector3(0.9 + Math.random() * 0.4, 1.1 + Math.random() * 0.5, 0.25 + Math.random() * 0.3);
    this.scene.add(m); this.shells.push({ m, v, life: 0.5, rv: new THREE.Vector3(Math.random() * 20, Math.random() * 20, 0) }); if (this.shells.length > 8) { const o = this.shells.shift(); this.scene.remove(o.m); }
  }
  reload(dur) { this.reloadT = 0; this.reloadD = Math.max(0.4, dur); }
  aimPoint(dist) {
    this.tmpV.set(this.aim.x, this.aim.y, 0.5).unproject(this.cam).sub(this.cam.position).normalize();
    return this.cam.position.clone().add(this.tmpV.multiplyScalar(dist));
  }
  loop(now) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    if (!this.visible || this.paused || document.hidden) return;
    this.step(dt);
  }
  step(dt) {
    this.t += dt;
    if (this.swapT < 1) { this.swapT = Math.min(1, this.swapT + dt / 0.45); if (this.pending && this.swapT >= 0.5) { this._mount(this.pending); this.pending = null; } }
    if (!this.w) { this.r.render(this.scene, this.cam); return; }
    const P = POSE[this.id];
    this.adsT += ((this.ads ? 1 : 0) - this.adsT) * Math.min(1, dt * 12);
    this.lowerT += ((this.lowered ? 1 : 0) - this.lowerT) * Math.min(1, dt * 6);
    // recoil spring
    this.recV += (-this.rec * 160 - this.recV * 18) * dt; this.rec += this.recV * dt;
    this.slideK = Math.max(0, this.slideK - dt * 9); this.flashK = Math.max(0, (this.flashK || 0) - dt * 22); this.beamK = Math.max(0, (this.beamK || 0) - dt * 11);
    this.sway.lerp(this.swayT, Math.min(1, dt * 8)); this.swayT.multiplyScalar(Math.max(0, 1 - dt * 5));
    // hip pose scaled to the screen, blended toward aim-down-sights along the aim ray
    const port = this.cam.aspect < 1, z = P.hip[2] * (port ? 1.55 : 1), halfH = Math.abs(z) * Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)), halfW = halfH * this.cam.aspect;
    const hx = port ? halfW * 0.38 : Math.min(P.hip[0], halfW * 0.62), hy = port ? -halfH * 0.62 : Math.max(P.hip[1], -halfH * 0.8);
    const a = this.adsT, bobA = (1 - a) * 0.0035, drop = this.lowerT * 0.22 + (this.swapT < 1 ? Math.sin(Math.PI * this.swapT) * 0.25 : 0);
    const d = this.v0.set(this.aim.x, this.aim.y, 0.5).unproject(this.cam).sub(this.cam.position).normalize();
    const hipP = this.v1.set(hx + Math.sin(this.t * 1.7) * bobA * 0.6, hy + Math.sin(this.t * 3.4) * bobA - drop, z);
    const qHip = this.q1.setFromUnitVectors(this.fwd, this.v2.copy(d).multiplyScalar(P.conv || 1.1).sub(hipP).normalize());
    if (P.yaw) qHip.multiply(this.tmpQ2.setFromAxisAngle(this.yAxis, P.yaw));
    const qAds = this.q2.setFromUnitVectors(this.fwd, d);
    const adsP = this.v3.copy(d).multiplyScalar(Math.abs(P.ads) * (port ? 1.25 : 1)).addScaledVector(this.v4.set(0, 1, 0).applyQuaternion(qAds), -this.w.sightY * P.scale);
    adsP.y -= drop;
    this.root.position.lerpVectors(hipP, adsP, a);
    this.tmpQ.slerpQuaternions(qHip, qAds, a);
    this.root.quaternion.slerp(this.tmpQ, Math.min(1, dt * 14));
    this.kick.visible = !(this.w.scoped && a > 0.82);
    // recoil, sway, reload choreography on the inner group
    const rk = 1 - 0.55 * a;
    let rx = this.rec * 0.11 * rk + this.sway.y * 0.06, ry = -this.sway.x * 0.07, rz = this.sway.x * 0.05, kz = this.rec * 0.022 * rk, ky = 0;
    if (this.reloadT >= 0) {
      this.reloadT += dt / this.reloadD; const t = this.reloadT;
      const e = t < 0.25 ? t / 0.25 : t > 0.8 ? (1 - t) / 0.2 : 1, s = e * e * (3 - 2 * e);
      rz += s * 0.38; rx += s * 0.16; ky -= s * 0.03;
      if (this.w.mag && this.magBase) { const m = t < 0.25 ? 0 : t < 0.45 ? (t - 0.25) / 0.2 : t < 0.6 ? 1 : t < 0.78 ? 1 - (t - 0.6) / 0.18 : 0; this.w.mag.position.copy(this.magBase).addScaledVector(this.w.magAxis || this.yDown, m * 14); this.w.mag.visible = m < 0.98; }
      if (t >= 1) { this.reloadT = -1; this.slideK = 1; if (this.w.mag) { this.w.mag.position.copy(this.magBase); this.w.mag.visible = true; } }
    }
    this.kick.rotation.set(rx, ry, rz); this.kick.position.set(0, ky, kz);
    if (this.w.slide && this.slideBase) {
      if (this.id === 'scatter') { this.w.slide.position.z = this.slideBase.z + this.slideK * 4; if (this.w.pumpHand) this.w.pumpHand.position.z = this.slideK * 4; }
      else if (this.id === 'rail') this.w.slide.position.z = this.slideBase.z + this.slideK * 2.5;
      else this.w.slide.position.z = this.slideBase.z + this.slideK * 1.9;
    }
    this.flash.material.opacity = this.flashK; this.flashLight.intensity = this.flashK * 2.5;
    this.beamMat.opacity = this.beamK * 0.9;
    for (const s of this.shells) { s.life -= dt; s.v.y -= 6 * dt; s.m.position.addScaledVector(s.v, dt * 0.22); s.m.rotation.x += s.rv.x * dt; s.m.rotation.y += s.rv.y * dt; s.m.visible = s.life > 0; }
    this.r.render(this.scene, this.cam);
  }
}

/* ---------- menu showcase + thumbnails ---------- */
class Showcase {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.r.setClearColor(0x000000, 0); this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.1; this.r.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));
    this.scene = new THREE.Scene(); const pm = new THREE.PMREMGenerator(this.r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.cam = new THREE.PerspectiveCamera(26, 2, 0.1, 50); this.cam.position.set(0, 0.08, 1.35); this.cam.lookAt(0, 0, 0);
    const k = new THREE.DirectionalLight(0xffffff, 2.2); k.position.set(-1.5, 2, 2); this.scene.add(k);
    const rim = new THREE.DirectionalLight(0xffc870, 1.6); rim.position.set(2, 1, -1.5); this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 0.6));
    this.pivot = new THREE.Group(); this.scene.add(this.pivot); this.spin = 0; this.id = null; this.visible = true;
    this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }
  show(id) {
    if (this.id === id) return; this.id = id; this.pivot.clear();
    this.cache = this.cache || {};
    let holder = this.cache[id];
    if (!holder) {
      const g = BUILD[id]().g; g.scale.setScalar(0.01);
      const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      g.position.sub(c); holder = this.cache[id] = new THREE.Group(); holder.add(g); holder.scale.setScalar(0.86 / Math.max(size.z, size.y * 1.7));
    }
    this.pivot.add(holder); this.spin = -0.9;
  }
  loop(now) {
    requestAnimationFrame(this.loop); if (!this.visible || document.hidden || now - (this.lastR || 0) < 31) return; this.lastR = now;
    const c = this.r.domElement, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
    if (c.width !== Math.floor(w * this.r.getPixelRatio())) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    this.spin += 0.008; this.pivot.rotation.set(0.06, -Math.PI / 2 + Math.sin(this.spin) * 0.5, 0);
    this.r.render(this.scene, this.cam);
  }
  thumb(id, W = 360, H = 170) {
    const prev = this.id; this.show(id); this.pivot.rotation.set(0.05, -Math.PI / 2 + 0.12, 0);
    const old = this.r.getSize(new THREE.Vector2()), ex = this.r.toneMappingExposure, cz = this.cam.position.z; this.r.setSize(W, H, false); this.cam.aspect = W / H; this.cam.position.z = 1.05; this.r.toneMappingExposure = 1.7; this.cam.updateProjectionMatrix();
    this.r.render(this.scene, this.cam); const url = this.r.domElement.toDataURL('image/png');
    this.r.setSize(old.x, old.y, false); this.cam.aspect = old.x / old.y; this.cam.position.z = cz; this.r.toneMappingExposure = ex; this.cam.updateProjectionMatrix(); this.id = null; if (prev) this.show(prev);
    return url;
  }
}

/* ---------- public API ---------- */
let fp = null, sc = null;
const api = {
  ok: true,
  err: '',
  game(canvas) { if (!fp) { try { fp = new FPView(canvas); } catch (e) { api.err = 'game: ' + (e && e.message || e); throw e; } } return fp; },
  showcase(canvas) { if (!sc) { try { sc = new Showcase(canvas); } catch (e) { api.err = 'hero: ' + (e && e.message || e); throw e; } } return sc; },
  setWeapon(id) { fp && fp.setWeapon(id); },
  show(on) { if (fp) { fp.visible = on; if (on) fp.resize(); } },
  quality(level) {
    const ratio = Math.min(level, devicePixelRatio || 1);
    if (fp && ratio > 0 && fp.r.getPixelRatio() !== ratio) fp.r.setPixelRatio(ratio);
  },
  resize() { fp && fp.resize(); },
  hero(id) { sc && sc.show(id); }, heroVisible(on) { if (sc) sc.visible = on; },
  fire() { fp && fp.fire(); }, reload(d) { fp && fp.reload(d); }, ads(on) { fp && fp.setADS(on); },
  aim(nx, ny) { fp && fp.setAim(nx, ny); }, lower(on) { fp && fp.lower(on); }, sway(dx, dy) { fp && fp.addSway(dx, dy); },
  accent(hex) { fp && fp.setAccent(hex); },
  exposure(v) { if (fp) { fp.r.toneMappingExposure = v; fp.hemi.intensity = 0.5 + v * 0.45; } },
  thumbs(ids) { if (!sc) return {}; const o = {}; for (const id of ids) o[id] = sc.thumb(id); return o; },
};
api._fp = () => fp;
window.G3D = api;
window.dispatchEvent(new Event('g3d-ready'));
