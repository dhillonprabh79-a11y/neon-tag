/* Neon Tag sound engine.
   Every sound is synthesised in code, so there are no audio files: gunshots are built from a sharp crack,
   a filtered blast body, a low thump, the gun's mechanical action and a small-room echo; hitmarkers, kill
   confirms and the grenade use metallic modes and filtered noise. Sounds are rendered once into buffers
   (a few at a time, so nothing stutters) and played with small random pitch and level changes. */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;

  /* ---------- DSP building blocks (plain JS, also runs in Node for testing) ---------- */
  function rng(seed) { let s = (seed >>> 0) || 0x9e3779b9; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2147483648 - 1; }; }
  class BQ {
    constructor(type) { this.type = type; this.x1 = this.x2 = this.y1 = this.y2 = 0; this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = 0; }
    set(f, q, sr) {
      f = Math.max(20, Math.min(f, sr * 0.45)); const w = TAU * f / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), a0 = 1 + al; let b0, b1, b2;
      if (this.type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (this.type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
      this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = -2 * c / a0; this.a2 = (1 - al) / a0; return this;
    }
    run(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
  }
  const mono = (sr, len) => new Float32Array(Math.ceil(sr * len));
  // filtered noise with an exponential envelope; f -> f2 sweeps the filter (exponentially, time constant ftau)
  function burst(B, sr, o) {
    const r = rng(o.seed || 1), f = new BQ(o.type || 'lp').set(o.f, o.q || 0.7, sr), g = o.order2 ? new BQ(o.type || 'lp').set(o.f, o.q || 0.7, sr) : null, h = o.hp ? new BQ('hp').set(o.hp, 0.7, sr) : null;
    const i0 = Math.floor((o.t || 0) * sr), n = Math.min(B.length - i0, Math.floor(o.dur * sr));
    const kd = Math.exp(-1 / (o.tau * sr)), ka = o.atk ? Math.exp(-1 / (o.atk * sr)) : 0, kf = Math.exp(-16 / ((o.ftau || 0.05) * sr));
    let ed = o.amp, ea = 1, ef = 1; const nf = Math.max(1, Math.min(Math.floor(0.008 * sr), n >> 2));
    for (let i = 0; i < n; i++) {
      if (o.f2 !== undefined && (i & 15) === 0) { const fc = o.f2 + (o.f - o.f2) * ef; ef *= kf; f.set(fc, o.q || 0.7, sr); if (g) g.set(fc, o.q || 0.7, sr); }
      let x = f.run(r()); if (g) x = g.run(x); if (h) x = h.run(x);
      const fo = n - i < nf ? (n - i) / nf : 1;
      B[i0 + i] += x * ed * (1 - ea) * fo; ed *= kd; ea *= ka;
    }
  }
  // decaying sine modes: metal clicks, bells, pings. list = [[freq, decay seconds, level], ...]
  function modes(B, sr, t0, list, amp, seed) {
    const r = rng(seed || 3), i0 = Math.floor(t0 * sr);
    for (const [fr, dec, a] of list) {
      const w = TAU * fr / sr, k = Math.exp(-1 / (dec * sr)), n = Math.min(B.length - i0, Math.ceil(dec * sr * 7)); let e = a * amp; const ph = (r() + 1) * Math.PI;
      for (let i = 0; i < n; i++) { B[i0 + i] += e * Math.sin(ph + w * i); e *= k; }
    }
  }
  function click(B, sr, t0, list, amp, seed, bright) { burst(B, sr, { t: t0, dur: 0.008, amp: amp * 0.8, tau: 0.0012, type: 'hp', f: bright || 3000, seed: (seed || 5) * 7 }); modes(B, sr, t0, list, amp, seed); }
  // pitched oscillator with exponential pitch glide and envelope
  function tone(B, sr, o) {
    const i0 = Math.floor((o.t || 0) * sr), n = Math.min(B.length - i0, Math.floor(o.dur * sr));
    const kg = o.ftau ? Math.exp(-1 / (o.ftau * sr)) : 1, kd = Math.exp(-1 / (o.tau * sr)), an = o.atk ? 1 / (o.atk * sr) : 1, w = o.wave;
    let ph = 0, eg = 1, ed = o.amp; const nf = Math.max(1, Math.min(Math.floor(0.012 * sr), n >> 2));
    for (let i = 0; i < n; i++) {
      const fr = o.f1 + (o.f0 - o.f1) * eg; eg *= kg; ph += fr / sr; if (ph >= 1) ph -= 1;
      const s = w === 'tri' ? 1 - 4 * Math.abs(ph - 0.5) : w === 'saw' ? 2 * ph - 1 : Math.sin(TAU * ph);
      let e = ed * (an < 1 ? Math.min(1, i * an) : 1); ed *= kd;
      if (o.trem) e *= 1 - o.trem * (0.5 + 0.5 * Math.sin(TAU * 7 * i / sr));
      if (n - i < nf) e *= (n - i) / nf;
      B[i0 + i] += s * e;
    }
  }
  function lowpass(B, sr, f, q) { const a = new BQ('lp').set(f, q || 0.7, sr); for (let i = 0; i < B.length; i++) B[i] = a.run(B[i]); }
  function drive(B, k) { const n = Math.tanh(k); for (let i = 0; i < B.length; i++) B[i] = Math.tanh(k * B[i]) / n; }
  // stereo room: early reflections plus a Freeverb tail
  const CL = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], AL = [556, 441, 341, 225];
  function freeverb(M, sr, size, damp) {
    const sc = sr / 44100, sp = 23, N = M.length, oL = new Float32Array(N), oR = new Float32Array(N);
    const mk = n => ({ b: new Float32Array(Math.max(1, Math.round(n * sc))), i: 0, s: 0 });
    const cL = CL.map(n => mk(n)), cR = CL.map(n => mk(n + sp)), aL = AL.map(n => mk(n)), aR = AL.map(n => mk(n + sp));
    const fb = size * 0.28 + 0.7, d1 = damp * 0.4, d2 = 1 - d1;
    for (let i = 0; i < N; i++) {
      const x = M[i] * 0.015; let yl = 0, yr = 0;
      for (let k = 0; k < 8; k++) {
        let c = cL[k], o = c.b[c.i]; c.s = o * d2 + c.s * d1; c.b[c.i] = x + c.s * fb; if (++c.i >= c.b.length) c.i = 0; yl += o;
        c = cR[k]; o = c.b[c.i]; c.s = o * d2 + c.s * d1; c.b[c.i] = x + c.s * fb; if (++c.i >= c.b.length) c.i = 0; yr += o;
      }
      for (let k = 0; k < 4; k++) {
        let a = aL[k], bo = a.b[a.i]; a.b[a.i] = yl + bo * 0.5; if (++a.i >= a.b.length) a.i = 0; yl = bo - yl;
        a = aR[k]; bo = a.b[a.i]; a.b[a.i] = yr + bo * 0.5; if (++a.i >= a.b.length) a.i = 0; yr = bo - yr;
      }
      oL[i] = yl; oR[i] = yr;
    }
    return [oL, oR];
  }
  function room(M, sr, o) {
    const N = M.length, L = Float32Array.from(M), R = Float32Array.from(M);
    if (o.er) {
      const taps = [[0.011, 0.8, 0.45], [0.016, 0.4, 0.85], [0.024, 0.6, 0.35], [0.033, 0.3, 0.55], [0.046, 0.38, 0.22], [0.061, 0.18, 0.3]];
      const eL = new Float32Array(N), eR = new Float32Array(N);
      for (const [d, gl, gr] of taps) { const k = Math.floor(d * sr); for (let i = k; i < N; i++) { eL[i] += M[i - k] * gl; eR[i] += M[i - k] * gr; } }
      const fl = new BQ('lp').set(o.erf || 3200, 0.7, sr), fr = new BQ('lp').set(o.erf || 3200, 0.7, sr);
      for (let i = 0; i < N; i++) { L[i] += fl.run(eL[i]) * o.er; R[i] += fr.run(eR[i]) * o.er; }
    }
    if (o.wet) {
      const S = new Float32Array(N), h1 = new BQ('hp').set(o.whp || 320, 0.7, sr), l1 = new BQ('lp').set(o.wlp || 5200, 0.7, sr); for (let i = 0; i < N; i++) S[i] = l1.run(h1.run(M[i]));
      const [wl, wr] = freeverb(S, sr, o.size ?? 0.6, o.damp ?? 0.5); for (let i = 0; i < N; i++) { L[i] += (wl[i] * 0.85 + wr[i] * 0.15) * o.wet * 3; R[i] += (wr[i] * 0.85 + wl[i] * 0.15) * o.wet * 3; } }
    return [L, R];
  }
  function finish(L, R, peak) {
    let m = 1e-9; for (let i = 0; i < L.length; i++) { const a = Math.abs(L[i]), b = Math.abs(R[i]); if (a > m) m = a; if (b > m) m = b; }
    const g = peak / m, n = L.length, fade = Math.min(n, 256);
    for (let i = 0; i < n; i++) { const f = i >= n - fade ? (n - i) / fade : 1; L[i] *= g * f; R[i] *= g * f; }
    return [L, R];
  }
  const st = (M, peak) => finish(Float32Array.from(M), Float32Array.from(M), peak);

  /* ---------- the sounds ---------- */
  const MECH = {
    slide: [[2150, 0.016, 1], [3420, 0.011, 0.7], [5240, 0.007, 0.5], [7800, 0.004, 0.3]],
    lock: [[1760, 0.02, 1], [2890, 0.015, 0.8], [4410, 0.009, 0.5], [6630, 0.005, 0.3]],
    bolt: [[2400, 0.012, 1], [3900, 0.009, 0.7], [6100, 0.005, 0.4]],
    trig: [[3600, 0.006, 1], [5900, 0.004, 0.6]],
  };
  // crack + blast body + thump + action + laser shimmer + room
  const GUN = {
    pistol: { len: 0.85, crack: 0.75, ctau: 0.0011, chp: 2600, body: 1.15, btau: 0.02, late: 0.16, ltau: 0.075, f0: 5200, f1: 560, ftau: 0.026, pu: 0.5, p0: 380, p1: 170, ptau: 0.028, sub: 0.25, ttau: 0.05, drv: 2.4, mech: [[0.03, 'slide', 0.2], [0.056, 'lock', 0.24]], zap: 0.05, size: 0.5, wet: 0.17, er: 0.26 },
    cannon: { len: 1.1, crack: 0.85, ctau: 0.0015, chp: 2200, body: 1.25, btau: 0.032, late: 0.26, ltau: 0.12, f0: 4600, f1: 420, ftau: 0.04, pu: 0.7, p0: 300, p1: 130, ptau: 0.045, sub: 0.35, ttau: 0.08, drv: 3, mech: [[0.045, 'slide', 0.16], [0.08, 'lock', 0.24]], zap: 0.04, size: 0.65, wet: 0.22, er: 0.3 },
    rifle: { len: 0.65, crack: 0.9, ctau: 0.0009, chp: 3000, nw: 0.4, body: 1.05, btau: 0.015, late: 0.13, ltau: 0.06, f0: 6000, f1: 640, ftau: 0.02, pu: 0.45, p0: 400, p1: 180, ptau: 0.022, sub: 0.2, ttau: 0.04, drv: 2.6, mech: [[0.022, 'bolt', 0.15]], zap: 0.045, size: 0.45, wet: 0.13, er: 0.24 },
    scatter: { len: 1.4, crack: 0.7, ctau: 0.0019, chp: 2000, body: 1.45, btau: 0.045, late: 0.3, ltau: 0.15, f0: 4200, f1: 360, ftau: 0.05, pu: 0.8, p0: 280, p1: 120, ptau: 0.06, sub: 0.4, ttau: 0.1, drv: 3.2, mech: [], pump: 0.34, zap: 0.035, size: 0.7, wet: 0.24, er: 0.34 },
    rail: { len: 1.8, crack: 0.95, ctau: 0.0008, chp: 3400, nw: 0.8, body: 1.25, btau: 0.038, late: 0.34, ltau: 0.18, f0: 5600, f1: 380, ftau: 0.045, pu: 0.75, p0: 320, p1: 120, ptau: 0.055, sub: 0.4, ttau: 0.12, drv: 3.4, mech: [], bolt: 0.62, zap: 0.07, size: 0.8, wet: 0.28, er: 0.36 },
  };
  function pumpAction(M, sr, t, amp, seed) {
    burst(M, sr, { t, dur: 0.09, amp: 0.35 * amp, tau: 0.03, atk: 0.006, type: 'bp', f: 1400, q: 1.5, seed });
    click(M, sr, t + 0.01, MECH.slide, 0.5 * amp, seed + 1);
    burst(M, sr, { t: t + 0.16, dur: 0.07, amp: 0.4 * amp, tau: 0.025, atk: 0.004, type: 'bp', f: 1700, q: 1.5, seed: seed + 2 });
    click(M, sr, t + 0.17, MECH.lock, 0.75 * amp, seed + 3, 2500);
  }
  function boltAction(M, sr, t, amp, seed) {
    click(M, sr, t, MECH.bolt, 0.45 * amp, seed);
    burst(M, sr, { t: t + 0.03, dur: 0.12, amp: 0.3 * amp, tau: 0.05, atk: 0.02, type: 'bp', f: 900, f2: 1900, ftau: 0.05, q: 1.6, seed: seed + 1 });
    burst(M, sr, { t: t + 0.2, dur: 0.08, amp: 0.3 * amp, tau: 0.03, atk: 0.01, type: 'bp', f: 1600, q: 1.6, seed: seed + 2 });
    click(M, sr, t + 0.26, MECH.lock, 0.7 * amp, seed + 3, 2500);
  }
  function gunshot(sr, id, v) {
    const p = GUN[id], seed = 100 + v * 977 + id.length * 31, M = mono(sr, p.len), r = rng(seed), r2 = rng(seed + 5);
    const vf = 1 + rng(seed + 9)() * 0.05, hp = new BQ('hp').set(p.chp, 0.7, sr), a = new BQ('lp'), b = new BQ('lp');
    const n = Math.min(M.length, Math.floor(0.75 * sr)), nw = Math.floor(0.0005 * sr);
    const kc = Math.exp(-1 / (p.ctau * sr)), kb = Math.exp(-1 / (p.btau * sr)), kl = Math.exp(-1 / (p.ltau * sr)), ka = Math.exp(-1 / (0.0004 * sr)), kf = Math.exp(-16 / (p.ftau * sr));
    const kpg = Math.exp(-1 / (0.02 * sr)), kpa = Math.exp(-1 / (p.ptau * sr)), ksg = Math.exp(-1 / (0.03 * sr)), ksa = Math.exp(-1 / (p.ttau * sr));
    let ec = p.crack, eb = 1, el = p.late, ea = 1, ef = 1, epg = 1, epa = p.pu, esg = 1, esa = p.sub, pp = 0, ps = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) { const fc = (p.f1 + (p.f0 - p.f1) * ef) * vf; ef *= kf; a.set(fc, 0.9, sr); b.set(fc * 1.25, 0.6, sr); }
      const att = 1 - ea; ea *= ka;
      const crack = hp.run(r()) * ec; ec *= kc;
      const body = b.run(a.run(r2())) * p.body * att * (eb + el) * 1.7; eb *= kb; el *= kl;
      pp += (p.p1 + (p.p0 - p.p1) * epg) * vf / sr; epg *= kpg; if (pp >= 1) pp -= 1;
      const punch = Math.sin(TAU * pp) * epa * att; epa *= kpa;
      ps += (45 + 45 * esg) * vf / sr; esg *= ksg; if (ps >= 1) ps -= 1;
      const sub = Math.sin(TAU * ps) * esa * att; esa *= ksa;
      let x = crack + body + punch + sub;
      if (p.nw && i < nw) x += p.nw * (1 - 2 * i / nw);
      M[i] = x;
    }
    drive(M, p.drv);
    tone(M, sr, { dur: 0.08, f0: 2900 * vf, f1: 700, ftau: 0.014, tau: 0.02, amp: p.zap });
    for (const [t, k, amp] of p.mech) click(M, sr, t, MECH[k], amp, seed + 13);
    if (p.pump) pumpAction(M, sr, p.pump, 0.3, seed + 20);
    if (p.bolt) boltAction(M, sr, p.bolt, 0.28, seed + 30);
    const hpf = new BQ('hp').set(70, 0.7, sr); for (let i = 0; i < M.length; i++) M[i] = hpf.run(M[i]);
    const [L, R] = room(M, sr, { er: p.er, wet: p.wet, size: p.size, damp: 0.5, whp: 450 });
    return finish(L, R, 0.95);
  }
  const R = {
    hit(sr) { const M = mono(sr, 0.1); click(M, sr, 0, [[2850, 0.009, 1], [4300, 0.007, 0.8], [6200, 0.005, 0.6], [8900, 0.003, 0.4]], 0.6, 11, 4000); burst(M, sr, { dur: 0.03, amp: 0.3, tau: 0.006, type: 'bp', f: 5200, q: 1.2, seed: 12 }); return st(M, 0.62); },
    head(sr) { const M = mono(sr, 1.1); click(M, sr, 0, [[2850, 0.009, 1], [4300, 0.007, 0.8], [6200, 0.005, 0.6]], 0.6, 13, 4000); modes(M, sr, 0.008, [[1568, 0.2, 1], [2711, 0.14, 0.6], [4083, 0.1, 0.45], [5456, 0.07, 0.3], [7240, 0.05, 0.2]], 0.42, 14); const [L, Rr] = room(M, sr, { er: 0.2, wet: 0.08, size: 0.4 }); return finish(L, Rr, 0.7); },
    kill(sr) { const M = mono(sr, 1.4); burst(M, sr, { dur: 0.15, amp: 0.9, tau: 0.03, atk: 0.001, type: 'lp', f: 1500, seed: 21 }); tone(M, sr, { dur: 0.2, f0: 240, f1: 85, ftau: 0.04, tau: 0.05, amp: 0.8 }); drive(M, 1.6); modes(M, sr, 0.03, [[1318.5, 0.2, 1], [2637, 0.09, 0.28]], 0.34, 22); modes(M, sr, 0.11, [[1975.5, 0.26, 1], [3951, 0.1, 0.28]], 0.34, 23); const [L, Rr] = room(M, sr, { er: 0.25, wet: 0.12, size: 0.5 }); return finish(L, Rr, 0.82); },
    empty(sr) { const M = mono(sr, 0.12); click(M, sr, 0, MECH.trig, 0.5, 31, 4000); click(M, sr, 0.016, [[2400, 0.01, 1], [4100, 0.006, 0.5]], 0.38, 32); return st(M, 0.48); },
    magOut(sr) { const M = mono(sr, 0.32); click(M, sr, 0, [[3100, 0.008, 1], [4800, 0.006, 0.6]], 0.5, 41); burst(M, sr, { t: 0.015, dur: 0.15, amp: 0.4, tau: 0.05, atk: 0.012, type: 'bp', f: 1200, f2: 2600, ftau: 0.06, q: 1.3, seed: 42 }); burst(M, sr, { t: 0.2, dur: 0.08, amp: 0.45, tau: 0.03, type: 'lp', f: 320, seed: 43 }); tone(M, sr, { t: 0.2, dur: 0.1, f0: 130, f1: 70, ftau: 0.03, tau: 0.035, amp: 0.3 }); return st(M, 0.55); },
    magIn(sr) { const M = mono(sr, 0.25); burst(M, sr, { dur: 0.07, amp: 1.0, tau: 0.03, atk: 0.02, type: 'bp', f: 1800, q: 1.3, seed: 51 }); click(M, sr, 0.055, [[1850, 0.03, 1], [2950, 0.022, 0.8], [4600, 0.014, 0.6], [6900, 0.008, 0.4]], 0.85, 52, 2500); tone(M, sr, { t: 0.055, dur: 0.08, f0: 170, f1: 95, ftau: 0.02, tau: 0.03, amp: 0.4 }); return st(M, 0.75); },
    rack(sr) { const M = mono(sr, 0.3); click(M, sr, 0, [[2200, 0.016, 1], [3500, 0.012, 0.7], [5700, 0.007, 0.4]], 0.55, 61); burst(M, sr, { dur: 0.08, amp: 0.3, tau: 0.025, type: 'bp', f: 1300, q: 1.4, seed: 62 }); click(M, sr, 0.095, [[1950, 0.024, 1], [3150, 0.018, 0.8], [4900, 0.01, 0.5]], 0.9, 63, 2500); burst(M, sr, { t: 0.095, dur: 0.06, amp: 0.45, tau: 0.02, type: 'lp', f: 600, seed: 64 }); return st(M, 0.8); },
    shellIn(sr) { const M = mono(sr, 0.16); burst(M, sr, { dur: 0.05, amp: 0.25, tau: 0.015, atk: 0.005, type: 'bp', f: 2000, q: 1.4, seed: 71 }); click(M, sr, 0.03, [[2600, 0.012, 1], [4200, 0.008, 0.6]], 0.5, 72); modes(M, sr, 0.03, [[5200, 0.05, 1], [7600, 0.03, 0.6]], 0.08, 73); return st(M, 0.5); },
    pump(sr) { const M = mono(sr, 0.4); pumpAction(M, sr, 0, 1, 81); return st(M, 0.8); },
    bolt(sr) { const M = mono(sr, 0.45); boltAction(M, sr, 0, 1, 91); return st(M, 0.75); },
    swap(sr) { const M = mono(sr, 0.4); burst(M, sr, { dur: 0.3, amp: 0.5, tau: 0.1, atk: 0.07, type: 'lp', f: 1100, f2: 420, ftau: 0.12, seed: 101 }); click(M, sr, 0.26, MECH.lock, 0.55, 102, 2500); return st(M, 0.55); },
    hurt(sr) { const M = mono(sr, 0.7); tone(M, sr, { dur: 0.3, f0: 190, f1: 85, ftau: 0.04, tau: 0.07, amp: 1 }); burst(M, sr, { dur: 0.15, amp: 0.8, tau: 0.04, atk: 0.001, type: 'lp', f: 900, seed: 111 }); burst(M, sr, { dur: 0.01, amp: 0.4, tau: 0.002, type: 'hp', f: 2000, seed: 112 }); drive(M, 1.7); modes(M, sr, 0.02, [[3150, 0.22, 1]], 0.05, 113); return st(M, 0.85); },
    heart(sr) { const M = mono(sr, 0.55); tone(M, sr, { dur: 0.2, f0: 120, f1: 62, ftau: 0.04, tau: 0.06, atk: 0.005, amp: 1 }); tone(M, sr, { t: 0.25, dur: 0.2, f0: 110, f1: 58, ftau: 0.04, tau: 0.07, atk: 0.005, amp: 0.75 }); burst(M, sr, { dur: 0.06, amp: 0.3, tau: 0.018, type: 'lp', f: 320, seed: 121 }); burst(M, sr, { t: 0.25, dur: 0.06, amp: 0.22, tau: 0.018, type: 'lp', f: 320, seed: 122 }); drive(M, 1.3); lowpass(M, sr, 700); return st(M, 0.62); },
    pin(sr) { const M = mono(sr, 0.5); click(M, sr, 0, [[3000, 0.01, 1], [4700, 0.006, 0.5]], 0.45, 131); modes(M, sr, 0.04, [[3790, 0.2, 1], [6150, 0.14, 0.6], [8920, 0.08, 0.4]], 0.22, 132); return st(M, 0.5); },
    whoosh(sr) { const M = mono(sr, 0.42); burst(M, sr, { dur: 0.42, amp: 0.6, tau: 0.09, atk: 0.12, type: 'bp', f: 450, f2: 1900, ftau: 0.12, q: 1.2, seed: 141 }); return st(M, 0.5); },
    boom(sr) {
      const M = mono(sr, 2.6), r = rng(151);
      burst(M, sr, { dur: 0.02, amp: 0.9, tau: 0.003, type: 'hp', f: 1500, seed: 152 });
      burst(M, sr, { dur: 2.4, amp: 1.5, tau: 0.32, atk: 0.002, type: 'lp', f: 5000, f2: 110, ftau: 0.12, order2: true, seed: 153 });
      tone(M, sr, { dur: 2.55, f0: 120, f1: 38, ftau: 0.25, tau: 0.45, atk: 0.004, amp: 1.1 });
      burst(M, sr, { t: 0.004, dur: 0.6, amp: 0.7, tau: 0.09, atk: 0.003, type: 'bp', f: 900, q: 0.8, seed: 154 });
      for (let k = 0; k < 46; k++) { const t = 0.06 + Math.pow((r() + 1) / 2, 1.6) * 1.1; click(M, sr, t, [[1800 + (r() + 1) * 2600, 0.006, 1], [5200 + r() * 1500, 0.004, 0.5]], 0.14 * Math.exp(-t * 1.8) * (0.4 + (r() + 1) * 0.3), 160 + k); }
      drive(M, 3.2);
      const [L, Rr] = room(M, sr, { er: 0.4, wet: 0.42, size: 0.9, damp: 0.35, erf: 2200 }); return finish(L, Rr, 0.99);
    },
    shield(sr) {
      const M = mono(sr, 0.9), F = mono(sr, 0.9);
      for (const f of [220, 330, 440, 660]) tone(F, sr, { dur: 0.9, f0: f * 0.7, f1: f * 1.05, ftau: 0.12, tau: 0.32, atk: 0.04, amp: 0.25, wave: 'saw' });
      const a = new BQ('lp'); for (let i = 0; i < F.length; i++) { if ((i & 15) === 0) a.set(300 + 4200 * (1 - Math.exp(-i / sr / 0.18)), 1.8, sr); M[i] += a.run(F[i]); }
      tone(M, sr, { dur: 0.8, f0: 2640, f1: 2640, tau: 0.3, atk: 0.05, amp: 0.06, trem: 0.8 }); tone(M, sr, { dur: 0.8, f0: 3520, f1: 3520, tau: 0.25, atk: 0.07, amp: 0.05, trem: 0.8 });
      const [L, Rr] = room(M, sr, { er: 0.2, wet: 0.2, size: 0.6 }); return finish(L, Rr, 0.55);
    },
    block(sr) { const M = mono(sr, 0.3), r = rng(171); burst(M, sr, { dur: 0.12, amp: 0.8, tau: 0.035, type: 'bp', f: 2600, q: 2, seed: 172 }); let g = 1; for (let i = 0; i < M.length; i++) { if (i % Math.floor(sr / 70) === 0) g = r() > -0.2 ? 1 : 0.15; M[i] *= g; } modes(M, sr, 0, [[1250, 0.12, 1], [2500, 0.06, 0.4]], 0.35, 173); return st(M, 0.6); },
    beep(sr) { const M = mono(sr, 0.35); click(M, sr, 0, [[1046.5, 0.07, 1], [2093, 0.04, 0.35], [3140, 0.02, 0.15]], 0.5, 181, 3000); const [L, Rr] = room(M, sr, { er: 0.25, wet: 0.12, size: 0.5 }); return finish(L, Rr, 0.5); },
    go(sr) {
      const M = mono(sr, 1.7), F = mono(sr, 1.7);
      for (const f of [73.4, 146.8, 293.7, 440, 587.3]) tone(F, sr, { dur: 1.65, f0: f * 0.98, f1: f, ftau: 0.03, tau: 0.38, atk: 0.012, amp: f < 100 ? 0.35 : 0.22, wave: 'saw' });
      const a = new BQ('lp'); for (let i = 0; i < F.length; i++) { if ((i & 15) === 0) a.set(600 + 3000 * Math.exp(-i / sr / 0.22), 1.2, sr); M[i] = a.run(F[i]); }
      drive(M, 1.4); const [L, Rr] = room(M, sr, { er: 0.3, wet: 0.25, size: 0.7 }); return finish(L, Rr, 0.7);
    },
    buy(sr) { const M = mono(sr, 0.6); click(M, sr, 0, [[2300, 0.01, 1], [4100, 0.006, 0.5]], 0.35, 191); modes(M, sr, 0.03, [[1318.5, 0.16, 1], [2637, 0.07, 0.3]], 0.35, 192); modes(M, sr, 0.1, [[1760, 0.24, 1], [3520, 0.09, 0.3]], 0.35, 193); burst(M, sr, { dur: 0.2, amp: 0.15, tau: 0.06, atk: 0.04, type: 'bp', f: 2500, q: 1, seed: 194 }); const [L, Rr] = room(M, sr, { er: 0.2, wet: 0.12, size: 0.5 }); return finish(L, Rr, 0.55); },
    pick(sr) { const M = mono(sr, 0.7); [1046.5, 1318.5, 1568, 2093].forEach((f, k) => tone(M, sr, { t: k * 0.06, dur: 0.3, f0: f, f1: f, tau: 0.09, atk: 0.003, amp: 0.3, wave: 'tri' })); modes(M, sr, 0.18, [[4186, 0.2, 1], [6272, 0.12, 0.5]], 0.06, 201); const [L, Rr] = room(M, sr, { er: 0.2, wet: 0.15, size: 0.5 }); return finish(L, Rr, 0.55); },
    respawn(sr) { const M = mono(sr, 0.6); burst(M, sr, { dur: 0.55, amp: 0.5, tau: 0.2, atk: 0.2, type: 'bp', f: 300, f2: 2600, ftau: 0.2, q: 1.1, seed: 211 }); tone(M, sr, { dur: 0.5, f0: 300, f1: 950, ftau: 0.2, tau: 0.2, atk: 0.15, amp: 0.2, wave: 'tri' }); return st(M, 0.5); },
    win(sr) { const M = mono(sr, 2.4); [293.7, 370, 440, 587.3, 740].forEach((f, k) => tone(M, sr, { t: k * 0.05, dur: 2.2, f0: f, f1: f, tau: 0.9, atk: 0.2, amp: 0.16, wave: 'tri' })); tone(M, sr, { t: 0.02, dur: 1, f0: 440, f1: 587.3, ftau: 0.08, tau: 0.5, atk: 0.02, amp: 0.12, wave: 'saw' }); lowpass(M, sr, 2600); const [L, Rr] = room(M, sr, { er: 0.3, wet: 0.35, size: 0.8 }); return finish(L, Rr, 0.6); },
    lose(sr) { const M = mono(sr, 2.4); [146.8, 220, 349.2].forEach((f, k) => tone(M, sr, { t: k * 0.12, dur: 2.2, f0: f, f1: f * 0.94, ftau: 0.9, tau: 0.8, atk: 0.15, amp: 0.25, wave: 'tri' })); lowpass(M, sr, 1200); const [L, Rr] = room(M, sr, { er: 0.3, wet: 0.35, size: 0.8 }); return finish(L, Rr, 0.55); },
    droneBoom(sr) {
      const M = mono(sr, 1.6), r = rng(301);
      burst(M, sr, { dur: 0.015, amp: 0.8, tau: 0.0025, type: 'hp', f: 1800, seed: 302 });
      burst(M, sr, { dur: 1.2, amp: 1.3, tau: 0.16, atk: 0.002, type: 'lp', f: 6000, f2: 180, ftau: 0.08, order2: true, seed: 303 });
      tone(M, sr, { dur: 1.0, f0: 160, f1: 55, ftau: 0.12, tau: 0.22, atk: 0.003, amp: 0.9 });
      burst(M, sr, { t: 0.003, dur: 0.4, amp: 0.6, tau: 0.06, atk: 0.002, type: 'bp', f: 1100, q: 0.9, seed: 304 });
      for (let k = 0; k < 18; k++) { const t = 0.05 + Math.pow((r() + 1) / 2, 1.4) * 0.7; click(M, sr, t, [[2400 + (r() + 1) * 2600, 0.012, 1], [6200 + r() * 1200, 0.006, 0.5]], 0.12 * Math.exp(-t * 2), 310 + k); }
      drive(M, 2.8); const [L, Rr] = room(M, sr, { er: 0.35, wet: 0.3, size: 0.75, damp: 0.4, erf: 2600, whp: 350 }); return finish(L, Rr, 0.95);
    },
    zap(sr) { const M = mono(sr, 0.35); burst(M, sr, { dur: 0.03, amp: 0.5, tau: 0.006, type: 'hp', f: 2500, seed: 321 }); tone(M, sr, { dur: 0.22, f0: 2200, f1: 260, ftau: 0.05, tau: 0.07, amp: 0.8, wave: 'saw' }); tone(M, sr, { dur: 0.2, f0: 1100, f1: 180, ftau: 0.05, tau: 0.06, amp: 0.5 }); lowpass(M, sr, 5000); drive(M, 1.8); const [L, Rr] = room(M, sr, { er: 0.25, wet: 0.12, size: 0.5 }); return finish(L, Rr, 0.7); },
    charge(sr) { const M = mono(sr, 3.3); tone(M, sr, { dur: 3.25, f0: 220, f1: 2600, ftau: 2.6, tau: 50, atk: 3.0, amp: 0.45, wave: 'tri', trem: 0.35 }); tone(M, sr, { dur: 3.25, f0: 330, f1: 3900, ftau: 2.6, tau: 50, atk: 3.0, amp: 0.15, trem: 0.5 }); return st(M, 0.5); },
    railShot(sr) { const M = mono(sr, 1.2); burst(M, sr, { dur: 0.02, amp: 1, tau: 0.002, type: 'hp', f: 3000, seed: 331 }); tone(M, sr, { dur: 0.5, f0: 3400, f1: 140, ftau: 0.06, tau: 0.13, amp: 0.8, wave: 'saw' }); burst(M, sr, { dur: 0.5, amp: 0.8, tau: 0.08, atk: 0.001, type: 'lp', f: 5000, f2: 300, ftau: 0.05, seed: 332 }); lowpass(M, sr, 7000); drive(M, 2.4); const [L, Rr] = room(M, sr, { er: 0.35, wet: 0.3, size: 0.8, whp: 400 }); return finish(L, Rr, 0.85); },
    hum(sr) { // 2 s seamless rotor loop: two slightly different rotors beating, blade buzz and air noise
      const len = 2, N = Math.round(sr * len), X = Math.round(sr * 0.25), M = new Float32Array(N + X), r = rng(341), bp = new BQ('bp').set(900, 0.8, sr);
      for (let i = 0; i < N + X; i++) { const t = i / sr; let v = 0; for (const [f, a] of [[170, 0.5], [340, 0.32], [510, 0.18], [680, 0.1], [182.5, 0.42], [365, 0.25], [547.5, 0.12]]) v += a * Math.sin(TAU * f * t); const am = 0.6 + 0.4 * Math.sin(TAU * 170 * t); M[i] = v * 0.3 + bp.run(r()) * 0.9 * am; }
      const out = new Float32Array(N); for (let i = 0; i < N; i++) out[i] = M[i]; for (let i = 0; i < X; i++) { const k = i / X; out[i] = M[N + i] * (1 - k) + M[i] * k; }
      lowpass(out, sr, 2600); let m = 1e-9; for (const v of out) m = Math.max(m, Math.abs(v)); for (let i = 0; i < N; i++) out[i] *= 0.55 / m; return [out, Float32Array.from(out)];
    },
    ui(sr) { const M = mono(sr, 0.06); click(M, sr, 0, [[2300, 0.008, 1], [4100, 0.005, 0.5]], 0.3, 221); return st(M, 0.3); },
    join(sr) { const M = mono(sr, 0.35); click(M, sr, 0, [[1200, 0.05, 1]], 0.35, 231); click(M, sr, 0.08, [[1800, 0.08, 1]], 0.35, 232); return st(M, 0.45); },
  };
  const SYN = { rng, gunshot, R, GUN };

  /* ---------- playback (browser only) ---------- */
  const E = { ac: null, out: null, muf: null, B: {}, n: {}, todo: [], unlocked: false, hb: 0 };
  const VARS = { pistol: 3, cannon: 2, rifle: 4, scatter: 2, rail: 2 };
  function plan() {
    const q = [];
    for (const id of ['pistol', 'rifle', 'cannon', 'scatter', 'rail']) for (let v = 0; v < VARS[id]; v++) q.push(['shot_' + id, () => gunshot(E.ac.sampleRate, id, v)]);
    for (const k of ['hit', 'empty', 'kill', 'head', 'magOut', 'magIn', 'rack', 'beep', 'go', 'hurt', 'swap', 'pin', 'whoosh', 'boom', 'droneBoom', 'zap', 'hum', 'charge', 'railShot', 'shield', 'block', 'shellIn', 'pump', 'bolt', 'heart', 'pick', 'buy', 'respawn', 'win', 'lose', 'ui', 'join'])
      q.push([k, () => R[k](E.ac.sampleRate)]);
    return q;
  }
  function store(name, LR) {
    const ac = E.ac, ab = ac.createBuffer(2, LR[0].length, ac.sampleRate);
    if (ab.copyToChannel) { ab.copyToChannel(LR[0], 0); ab.copyToChannel(LR[1], 1); } else { ab.getChannelData(0).set(LR[0]); ab.getChannelData(1).set(LR[1]); }
    (E.B[name] = E.B[name] || []).push(ab);
  }
  function work() {
    const t0 = performance.now();
    while (E.todo.length && performance.now() - t0 < 12) { const [name, fn] = E.todo.shift(); try { store(name, fn()); } catch (e) { } }
    if (E.todo.length) setTimeout(work, 16);
  }
  function need(name) { // render on demand if a sound is wanted before its turn
    if (E.B[name] || !E.ac) return;
    for (let i = 0; i < E.todo.length; i++) if (E.todo[i][0] === name) { const [, fn] = E.todo.splice(i, 1)[0]; try { store(name, fn()); } catch (e) { } return; }
  }
  function ctx() {
    if (E.ac) return E.ac;
    const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return null;
    let ac; try { ac = new AC({ latencyHint: 'interactive' }); } catch (e) { ac = new AC(); }
    E.ac = ac;
    E.out = ac.createGain(); E.out.gain.value = 0.9;
    E.muf = ac.createBiquadFilter(); E.muf.type = 'lowpass'; E.muf.frequency.value = 20000; E.muf.Q.value = 0.5;
    const c = ac.createDynamicsCompressor(); c.threshold.value = -12; c.knee.value = 8; c.ratio.value = 5; c.attack.value = 0.002; c.release.value = 0.16;
    E.out.connect(E.muf); E.muf.connect(c); c.connect(ac.destination);
    return ac;
  }
  function unlock() {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) { }
    const ac = ctx(); if (!ac) return;
    if (ac.state !== 'running') { try { ac.resume(); } catch (e) { } }
    if (!E.unlocked) {
      E.unlocked = true;
      try { const s = ac.createBufferSource(); s.buffer = ac.createBuffer(1, 1, ac.sampleRate); s.connect(ac.destination); s.start(0); } catch (e) { }
      E.todo = plan(); setTimeout(work, 30);
    }
  }
  // iOS suspends or 'interrupts' the context (camera start, calls, app switch); wake it on any later tap
  if (typeof document !== 'undefined') {
    const wake = () => { if (E.ac && E.ac.state !== 'running' && E.ac.state !== 'closed') unlock(); };
    for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(ev, wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  }
  const state = () => (E.ac ? E.ac.state : 'none') + ' ' + (E.ac ? E.ac.sampleRate : '') + ' ' + (navigator.audioSession ? navigator.audioSession.type : 'nosession') + ' bufs ' + Object.keys(E.B).length;
  function play(name, o = {}) {
    const ac = E.ac; if (!ac || ac.state === 'closed') return null;
    need(name); const list = E.B[name]; if (!list || !list.length) return null;
    const k = E.n[name] = ((E.n[name] || 0) + 1) % list.length;
    try {
      const s = ac.createBufferSource(); s.buffer = list[k]; s.playbackRate.value = o.rate || 1;
      const g = ac.createGain(); g.gain.value = o.vol ?? 1; s.connect(g);
      let node = g; if (o.pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = o.pan; g.connect(p); node = p; }
      node.connect(E.out); s.start(ac.currentTime + (o.when || 0)); return s;
    } catch (e) { return null; }
  }
  function muffle(sec, f) {
    const ac = E.ac; if (!ac) return; const p = E.muf.frequency, t = ac.currentTime;
    try { p.cancelScheduledValues(t); p.setValueAtTime(f || 650, t); p.exponentialRampToValueAtTime(20000, t + sec); } catch (e) { }
  }
  const jit = (a) => 1 + (Math.random() * 2 - 1) * a;
  let H = null;
  function hum(level, pan) {
    const ac = E.ac; if (!ac) return;
    if (!H) { need('hum'); const b = E.B.hum && E.B.hum[0]; if (!b) return; const s = ac.createBufferSource(); s.buffer = b; s.loop = true; const g = ac.createGain(); g.gain.value = 0; let node = g; s.connect(g); if (ac.createStereoPanner) { const p = ac.createStereoPanner(); g.connect(p); node = p; H = { s, g, p }; } else H = { s, g }; node.connect(E.out); s.start(); }
    const t = ac.currentTime; try { H.g.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.5, t, 0.08); if (H.p) H.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan || 0)), t, 0.08); H.s.playbackRate.setTargetAtTime(0.9 + Math.min(1, level) * 0.25, t, 0.2); } catch (e) { }
  }
  const RELOAD = {
    pistol: [['magOut', 0.04], ['magIn', 0.55], ['rack', 0.82]],
    cannon: [['magOut', 0.04], ['magIn', 0.55], ['rack', 0.82]],
    rifle: [['magOut', 0.04], ['magIn', 0.52], ['rack', 0.8]],
    scatter: [['shellIn', 0.12], ['shellIn', 0.32], ['shellIn', 0.52], ['pump', 0.74]],
    rail: [['magOut', 0.04], ['magIn', 0.48], ['bolt', 0.7]],
  };
  const SFX = {
    syn: SYN,
    unlock, state,
    get ready() { return !!E.ac && !E.todo.length; },
    shot(w) { play('shot_' + w, { vol: 0.9 * jit(0.08), rate: jit(0.035) }); },
    hit() { play('hit', { vol: 0.9, rate: jit(0.03) }); },
    head() { play('head'); },
    kill() { play('kill'); },
    empty() { play('empty', { rate: jit(0.04) }); },
    reload(w, dur) { for (const [n, f] of RELOAD[w] || RELOAD.pistol) play(n, { when: f * dur, vol: 0.85, rate: jit(0.03) }); },
    swap() { play('swap'); },
    hurt(big) { play('hurt', { rate: jit(0.05) }); muffle(big ? 1.4 : 0.45, big ? 420 : 900); },
    heart(on) {
      if (on && !E.hb) { play('heart', { vol: 0.7 }); E.hb = setInterval(() => play('heart', { vol: 0.7 }), 860); }
      else if (!on && E.hb) { clearInterval(E.hb); E.hb = 0; }
    },
    nade() { play('pin'); play('whoosh', { when: 0.14, vol: 0.8 }); },
    boom() { play('boom'); muffle(0.5, 1400); },
    shield() { play('shield'); },
    block() { play('block', { rate: jit(0.06) }); },
    beep() { play('beep'); },
    go() { play('go'); },
    buy() { play('buy'); },
    pick() { play('pick'); },
    respawn() { play('respawn'); },
    win() { play('win'); },
    lose() { play('lose'); },
    ui() { play('ui', { vol: 0.8 }); },
    ads(on) { play('ui', { vol: 0.55, rate: on ? 0.8 : 0.65 }); },
    join() { play('join'); },
    droneBoom(pan, vol) { play('droneBoom', { pan, vol: vol ?? 1, rate: jit(0.06) }); },
    zap(pan, heavy) { play('zap', { pan, vol: 0.8, rate: (heavy ? 0.72 : 1) * jit(0.05) }); },
    charge(pan) { const s = play('charge', { pan, vol: 0.7 }); return { stop() { try { s && s.stop(); } catch (e) { } } }; },
    railShot(pan) { play('railShot', { pan }); },
    hum,
  };
  root.SFX = SFX;
  if (typeof module !== 'undefined' && module.exports) module.exports = SFX;
})(typeof window !== 'undefined' ? window : globalThis);
