// "Build a tree together" in 3D: a floating garden drawn with WebGL (no library). Real perspective, one sun with
// soft shadows, drifting clouds and swaying leaves. Labels fly the camera to a place and open a card there; the
// page supplies the words (Garden3D.attach). garden.js is the simpler fallback for devices without WebGL 2.
(() => {
'use strict';
// ---------------------------------------------------------------- small vector and matrix helpers
const V = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  norm: (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; } };
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const perspective = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); };
const ortho = (s, n, f) => new Float32Array([1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
const lookAt = (eye, at) => { const z = V.norm(V.sub(eye, at)), x = V.norm(V.cross([0, 1, 0], z)), y = V.cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1]); };
const rng = (str) => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h |= 0; h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const rgb = (hex, k = 1) => { const n = parseInt(hex.slice(1), 16); return [((n >> 16) / 255) * k, (((n >> 8) & 255) / 255) * k, ((n & 255) / 255) * k]; };

// ---------------------------------------------------------------- mesh building (flat faces, outward normals)
class Mesh {
  constructor() { this.v = []; this.stack = [{ x: 0, y: 0, z: 0, r: 0, s: 1 }]; this.sway = 0; }
  get t() { return this.stack[this.stack.length - 1]; }
  at(x, y, z, r = 0, s = 1) { const p = this.w([x, y, z]); this.stack.push({ x: p[0], y: p[1], z: p[2], r: this.t.r + r, s: this.t.s * s }); return this; }
  end() { this.stack.pop(); return this; }
  w([x, y, z]) { const t = this.t, c = Math.cos(t.r), s = Math.sin(t.r); return [t.x + (x * c + z * s) * t.s, t.y + y * t.s, t.z + (-x * s + z * c) * t.s]; }
  tri(a, b, c, col, mid) {
    let A = this.w(a), B = this.w(b), C = this.w(c), n = V.norm(V.cross(V.sub(B, A), V.sub(C, A)));
    if (mid) { const m = this.w(mid), ctr = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3];
      if (V.dot(n, V.sub(ctr, m)) < 0) { n = [-n[0], -n[1], -n[2]]; [B, C] = [C, B]; } }
    const k = rgb(col);
    for (const p of [A, B, C]) this.v.push(...p, ...n, ...k, this.sway);
  }
  quad(a, b, c, d, col, mid) { this.tri(a, b, c, col, mid); this.tri(a, c, d, col, mid); }
  blob(c, r, col, seed = 'b', { sy = 1, jit = 0.14, sub = 0 } = {}) {
    const P = (1 + Math.sqrt(5)) / 2, rnd = rng(seed);
    let vs = [[-1, P, 0], [1, P, 0], [-1, -P, 0], [1, -P, 0], [0, -1, P], [0, 1, P], [0, -1, -P], [0, 1, -P], [P, 0, -1], [P, 0, 1], [-P, 0, -1], [-P, 0, 1]].map(V.norm);
    let fs = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < sub; s++) { const cache = {}, mid = (a, b) => { const k = a < b ? `${a}_${b}` : `${b}_${a}`; if (cache[k] === undefined) { vs.push(V.norm([(vs[a][0] + vs[b][0]) / 2, (vs[a][1] + vs[b][1]) / 2, (vs[a][2] + vs[b][2]) / 2])); cache[k] = vs.length - 1; } return cache[k]; };
      fs = fs.flatMap(([a, b, d]) => { const ab = mid(a, b), bd = mid(b, d), da = mid(d, a); return [[a, ab, da], [b, bd, ab], [d, da, bd], [ab, bd, da]]; }); }
    const pts = vs.map((p) => { const k = r * (1 + (rnd() - 0.5) * jit * 2); return [c[0] + p[0] * k, c[1] + p[1] * k * sy, c[2] + p[2] * k]; });
    for (const [a, b, d] of fs) this.tri(pts[a], pts[b], pts[d], col, c);
  }
  prism([x, y, z], r0, r1, h, n, col, { top = col, spin = 0, lean = [0, 0] } = {}) {
    const ring = (r, yy, dx, dz) => Array.from({ length: n }, (_, i) => { const a = spin + (i / n) * Math.PI * 2; return [x + dx + Math.cos(a) * r, yy, z + dz + Math.sin(a) * r]; });
    const lo = ring(r0, y, 0, 0), hi = ring(r1, y + h, lean[0], lean[1]), mid = [x + lean[0] / 2, y + h / 2, z + lean[1] / 2], tc = [x + lean[0], y + h, z + lean[1]];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (r1 > 0.001) this.quad(lo[i], lo[j], hi[j], hi[i], col, mid); else this.tri(lo[i], lo[j], tc, col, mid); if (r1 > 0.001) this.tri(hi[i], hi[j], tc, top, mid); }
  }
  box([x, y, z], w, h, d, col, top = col) {
    const p = (a, b, c) => [x + a * w / 2, y + b * h, z + c * d / 2], mid = [x, y + h / 2, z];
    this.quad(p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1), col, mid); this.quad(p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1), col, mid);
    this.quad(p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1), col, mid); this.quad(p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1), col, mid);
    this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), top, mid);
  }
  roof([x, y, z], w, h, d, col, gable) { // ridge along x
    const a = [x - w / 2, y, z + d / 2], b = [x + w / 2, y, z + d / 2], c = [x + w / 2, y, z - d / 2], e = [x - w / 2, y, z - d / 2], r1 = [x - w / 2, y + h, z], r2 = [x + w / 2, y + h, z], mid = [x, y + h / 3, z];
    this.quad(a, b, r2, r1, col, mid); this.quad(c, e, r1, r2, col, mid); this.tri(b, c, r2, gable, mid); this.tri(e, a, r1, gable, mid); this.quad(a, e, c, b, gable, mid);
  }
}

// ---------------------------------------------------------------- the garden
const R = 12.5;
let SNOW = false; // set while a winter scene is built
const WHITE = '#f4f7f7', WHITE2 = '#e6edef';
const LEAF = ['#6f8c4a', '#5f7c41', '#82a057', '#759352'], HERO = ['#93b64e', '#7fa443', '#a6c65c', '#89ad4a'], DRY = ['#b8a25a', '#a28a49', '#c6b06b', '#ab9350'];
function pine(m, x, z, s) { m.at(x, 0, z, 0, s); m.prism([0, 0, 0], 0.16, 0.13, 0.5, 6, '#8a6446'); m.sway = 0.4; [[0.85, 0.4], [0.68, 1.0], [0.5, 1.55]].forEach(([r, y], i) => { m.prism([0, y, 0], r, 0, 1.0, 7, ['#4f6b3d', '#587645', '#63814c'][i], { spin: i }); if (SNOW) m.prism([0, y + 0.45, 0], r * 0.56, 0, 0.56, 7, WHITE, { spin: i }); }); m.sway = 0; m.end(); }
function roundTree(m, x, z, s, kind) {
  m.at(x, 0, z, x, s); m.prism([0, 0, 0], 0.19, 0.12, 1.0, 6, '#8a6446'); m.sway = 0.5;
  const cols = kind === 'blossom' && !SNOW ? ['#f0aebb', '#f6c1ca', '#e99cac'] : ['#6f8c4a', '#7e9a55', '#617f43'];
  m.blob([0, 1.55, 0], 0.82, cols[0], `${x}a`); m.blob([-0.45, 1.25, 0.2], 0.5, cols[1], `${z}b`); m.blob([0.46, 1.35, -0.15], 0.52, cols[2], `${x}${z}c`); m.blob([0.05, 2.15, 0], 0.46, cols[1], 'd');
  if (SNOW) { m.blob([0, 1.98, 0], 0.66, WHITE, `${x}s`, { sy: 0.5 }); m.blob([0.05, 2.42, 0], 0.4, WHITE, `${z}s`, { sy: 0.55 }); }
  m.sway = 0; m.end();
}
function bush(m, x, z, s) { m.sway = 0.3; m.blob([x, 0.28 * s, z], 0.42 * s, '#6f8c4a', `bush${x}`, { sy: 0.8 }); m.blob([x + 0.35 * s, 0.2 * s, z + 0.1], 0.28 * s, '#82a057', `bush2${z}`, { sy: 0.8 }); if (SNOW) m.blob([x, 0.46 * s, z], 0.34 * s, WHITE, `bushs${x}`, { sy: 0.5 }); m.sway = 0; }
function flowers(m, x, z, col, seed) { if (SNOW) { m.blob([x, 0.02, z], 0.7, WHITE2, `drift${seed}`, { sy: 0.22, jit: 0.25 }); return; } const q = rng(seed); for (let i = 0; i < 14; i++) { const fx = x + (q() - 0.5) * 1.5, fz = z + (q() - 0.5) * 1.5; m.sway = 0.5; m.prism([fx, 0, fz], 0.025, 0.02, 0.2 + q() * 0.1, 4, '#6d8a47'); m.blob([fx, 0.28, fz], 0.075, i % 4 ? col : '#fdf6e3', `${seed}${i}`); } m.sway = 0; }
function tuft(m, x, z, seed) { if (SNOW && seed.length % 3) return; const q = rng(seed); m.sway = 0.6; for (let i = 0; i < 4; i++) m.prism([x + (q() - 0.5) * 0.2, 0, z + (q() - 0.5) * 0.2], 0.05, 0, 0.18 + q() * 0.14, 3, '#7f9a55', { lean: [(q() - 0.5) * 0.12, (q() - 0.5) * 0.12] }); m.sway = 0; }
function lamp(m, x, z) { m.prism([x, 0, z], 0.07, 0.06, 1.15, 6, '#3f463c'); m.box([x, 1.15, z], 0.3, 0.26, 0.3, '#ffe7a8'); m.prism([x, 1.41, z], 0.27, 0, 0.2, 4, '#3f463c', { spin: Math.PI / 4 }); }
function bench(m, x, z, r) { m.at(x, 0, z, r); m.box([0, 0.32, 0], 1.3, 0.1, 0.42, '#b5835a'); m.box([0, 0.55, -0.2], 1.3, 0.3, 0.07, '#b5835a'); for (const a of [-0.55, 0.55]) m.box([a, 0, 0], 0.1, 0.32, 0.34, '#6f4d35'); m.end(); }
function cottage(m, x, z, r) {
  m.at(x, 0, z, r);
  m.box([0, 0, 0], 3.3, 0.16, 2.7, '#cfc3a4'); m.box([0, 0.16, 0], 2.8, 1.6, 2.2, '#ece3ca'); m.roof([0, 1.76, 0], 3.3, 1.35, 2.85, SNOW ? WHITE : '#c97352', '#ece3ca');
  m.box([0.75, 2.2, -0.45], 0.36, 1.0, 0.36, '#b98a6a', '#8f6a50');
  m.box([0.2, 0.16, 1.11], 0.55, 1.02, 0.06, '#8a5c3d'); m.blob([0.36, 0.68, 1.17], 0.05, '#f3d27a', 'knob');
  for (const a of [-0.8, 1.0]) { m.box([a, 0.78, 1.11], 0.55, 0.5, 0.05, '#f6f1df'); m.box([a, 0.82, 1.14], 0.45, 0.42, 0.03, '#9cc3c4'); m.box([a, 0.66, 1.2], 0.66, 0.13, 0.2, '#8a5c3d'); for (let i = 0; i < 4; i++) m.blob([a - 0.23 + i * 0.15, 0.85, 1.22], 0.07, ['#f09ab0', '#f6c453', '#b79be0'][i % 3], `wb${a}${i}`); }
  m.box([-1.41, 0.7, 0], 0.05, 0.55, 0.6, '#9cc3c4'); m.box([0.2, 0, 1.5], 0.9, 0.1, 0.45, '#dcd0b2'); m.end();
}
function pond(m, x, z) {
  const water = SNOW ? '#d7ebf1' : '#a8d3cb'; // frozen in winter
  m.prism([x, 0, z], 1.75, 1.7, 0.2, 14, '#d9cfb4', { top: SNOW ? WHITE : '#ded5bc' }); m.prism([x, 0.2, z], 1.45, 1.45, 0.015, 14, water, { top: water });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.blob([x + Math.cos(a) * 1.65, 0.2, z + Math.sin(a) * 1.65], 0.22, i % 2 ? '#cfc6ad' : '#c1b89f', `stone${i}`, { sy: 0.65 }); }
  if (SNOW) return;
  for (const [dx, dz] of [[-0.5, 0.3], [0.55, -0.25], [0.2, 0.7]]) m.prism([x + dx, 0.215, z + dz], 0.24, 0.24, 0.03, 8, '#6f9a55');
  m.blob([x - 0.5, 0.3, z + 0.3], 0.09, '#f6c1ca', 'lily');
}
function arch(m, x, z, r) {
  m.at(x, 0, z, r); for (const a of [-1.05, 1.05]) { m.box([a, 0, 0], 0.4, 0.18, 0.4, '#b9ac8d'); m.box([a, 0.18, 0], 0.28, 1.5, 0.28, '#d8cdb0'); }
  for (let i = 0; i <= 8; i++) { const t = Math.PI * (i / 8); m.box([-Math.cos(t) * 1.05, 1.52 + Math.sin(t) * 0.7, 0], 0.34, 0.24, 0.3, '#e2d8bd'); if (i % 2) m.blob([-Math.cos(t) * 1.05, 1.82 + Math.sin(t) * 0.7, 0], 0.17, SNOW ? WHITE : '#f0aebb', `ar${i}`); }
  m.end();
}
function mailbox(m, x, z, r) { m.at(x, 0, z, r); m.box([0, 0, 0], 0.14, 0.75, 0.14, '#8a6446'); m.box([0, 0.75, 0], 0.55, 0.36, 0.8, '#c9523f'); m.prism([0, 1.11, 0], 0.3, 0.2, 0.1, 6, '#c9523f'); m.box([0.31, 0.95, -0.1], 0.04, 0.4, 0.06, '#f3d27a'); m.box([0.31, 1.25, -0.02], 0.04, 0.14, 0.2, '#f3d27a'); m.box([0, 0.82, 0.41], 0.36, 0.2, 0.02, '#a63f30'); m.end(); }
// a snowman by the front path in winter
function snowman(m, x, z) {
  m.blob([x, 0.5, z], 0.56, WHITE, 'sm1', { sub: 1, jit: 0.05 }); m.blob([x, 1.22, z], 0.4, WHITE, 'sm2', { sub: 1, jit: 0.05 }); m.blob([x, 1.78, z], 0.29, WHITE, 'sm3', { sub: 1, jit: 0.04 });
  m.prism([x, 1.58, z], 0.3, 0.3, 0.1, 10, '#c9523f'); m.box([x + 0.2, 1.3, z + 0.18], 0.12, 0.3, 0.06, '#c9523f');
  m.prism([x, 1.76, z + 0.24], 0.05, 0, 0.02, 6, '#ef8a3a', { lean: [0, 0.3] }); // carrot nose, pointing forward
  for (const a of [-0.1, 0.1]) m.blob([x + a, 1.86, z + 0.25], 0.035, '#2c2a28', `sme${a}`);
  for (const y of [1.1, 1.25, 1.4]) m.blob([x, y, z + 0.39], 0.035, '#2c2a28', `smb${y}`);
  m.prism([x - 0.36, 1.25, z], 0.03, 0.02, 0.6, 4, '#6f4d35', { lean: [-0.45, 0.05] }); m.prism([x + 0.36, 1.25, z], 0.03, 0.02, 0.6, 4, '#6f4d35', { lean: [0.45, 0.05] });
  m.prism([x, 2.0, z], 0.2, 0.2, 0.06, 10, '#2f3b4a'); m.prism([x, 2.06, z], 0.14, 0.14, 0.26, 10, '#2f3b4a');
}
// one person at the origin, facing +z (the shader turns and moves them)
function personMesh(shirt, hair, done) { const m = new Mesh(); person(m, 0, 0, 0, shirt, hair, done); return m; }
function catMesh() {
  const m = new Mesh(), fur = '#dba56a', dark = '#b8834a';
  for (const [x, z] of [[-0.11, 0.15], [0.11, 0.15], [-0.11, -0.16], [0.11, -0.16]]) m.prism([x, 0, z], 0.055, 0.05, 0.24, 5, fur);
  m.blob([0, 0.33, -0.1], 0.22, fur, 'cb1', { sy: 0.8, jit: 0.04 }); m.blob([0, 0.34, 0.1], 0.21, fur, 'cb2', { sy: 0.8, jit: 0.04 });
  m.blob([0, 0.55, 0.3], 0.18, fur, 'ch', { jit: 0.03, sub: 1 });
  for (const a of [-0.09, 0.09]) { m.prism([a, 0.66, 0.29], 0.07, 0, 0.15, 3, dark, { spin: 0.5 }); m.box([a * 0.8, 0.58, 0.46], 0.04, 0.045, 0.02, '#2c2a28'); }
  m.blob([0, 0.52, 0.47], 0.025, '#e58fa0', 'cn');
  m.sway = 1.2; m.prism([0, 0.36, -0.3], 0.045, 0.03, 0.5, 5, dark, { lean: [0, -0.18] }); m.sway = 0;
  return m;
}
function dogMesh() {
  const m = new Mesh(), fur = '#b27b4e', light = '#ecd7b6', dark = '#6e4b30';
  for (const [x, z] of [[-0.13, 0.17], [0.13, 0.17], [-0.13, -0.19], [0.13, -0.19]]) m.prism([x, 0, z], 0.065, 0.06, 0.28, 5, fur);
  m.blob([0, 0.38, -0.12], 0.26, fur, 'db1', { sy: 0.82, jit: 0.04 }); m.blob([0, 0.39, 0.12], 0.25, fur, 'db2', { sy: 0.82, jit: 0.04 });
  m.blob([0, 0.66, 0.36], 0.21, fur, 'dh', { jit: 0.03, sub: 1 }); m.blob([0, 0.6, 0.54], 0.11, light, 'ds', { jit: 0.02 }); m.blob([0, 0.63, 0.64], 0.04, '#2c2a28', 'dn');
  for (const a of [-0.17, 0.17]) { m.blob([a, 0.62, 0.32], 0.09, dark, `de${a}`, { sy: 1.7 }); m.box([a * 0.45, 0.7, 0.55], 0.04, 0.05, 0.02, '#2c2a28'); }
  m.sway = 2.2; m.prism([0, 0.44, -0.36], 0.05, 0.03, 0.32, 5, fur, { lean: [0, -0.22] }); m.sway = 0;
  return m;
}
function snowMesh() { // flakes in a tall cylinder over the island; drawn twice, falling, so it never runs out
  const m = new Mesh(), q = rng('snow');
  for (let i = 0; i < 170; i++) { const a = q() * Math.PI * 2, d = Math.sqrt(q()) * (R + 2); m.blob([Math.cos(a) * d, q() * 14, Math.sin(a) * d], 0.05 + q() * 0.035, '#ffffff', `f${i % 7}`, { jit: 0.2 }); }
  return m;
}
function person(m, x, z, r, shirt, hair, done) {
  m.at(x, 0, z, r); for (const a of [-0.12, 0.12]) m.box([a, 0, 0], 0.17, 0.34, 0.2, '#4c5a73');
  m.prism([0, 0.32, 0], 0.3, 0.22, 0.56, 7, shirt); m.blob([0, 1.12, 0], 0.27, '#f1c9a2', 'head', { jit: 0.03, sub: 1 }); m.blob([0, 1.22, -0.06], 0.29, hair, 'hair', { sy: 0.85, jit: 0.08, sub: 1 });
  for (const a of [-0.09, 0.09]) m.box([a, 1.1, 0.25], 0.05, 0.06, 0.03, '#33291f');
  if (done) { m.blob([0, 1.85, 0], 0.17, '#7cc25a', 'ok', { jit: 0, sub: 1 }); }
  m.end();
}
const SPOT = { tree: [0, 0], cottage: [-6.6, -5.2], yard: [6.3, -5.6], box: [6.7, 2.4], mail: [3.3, 7.2], pond: [-6.6, 3.4] };
const GIFT = [5.0, 3.5];
// Where people walk: the stone ring, the paths out to each place, and a few spots on the lawn.
// Each node lists its neighbours; walkers wander from node to node and pause at the ends.
const WALK = (() => {
  const nodes = [], link = (a, b) => { nodes[a].next.push(b); nodes[b].next.push(a); };
  const add = (x, z, stop = 0) => nodes.push({ x, z, stop, next: [] }) - 1;
  const ring = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return add(Math.cos(a) * 4.2, Math.sin(a) * 4.2); });
  ring.forEach((n, i) => link(n, ring[(i + 1) % 16]));
  const nearest = (x, z) => ring.reduce((b, n) => (Math.hypot(nodes[n].x - x, nodes[n].z - z) < Math.hypot(nodes[b].x - x, nodes[b].z - z) ? n : b), ring[0]);
  const spoke = (from, to, t) => { const s0 = add(from[0], from[1]); link(s0, nearest(from[0], from[1]));
    const e = add(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, 1); link(s0, e); return e; };
  spoke([-3.1, -2.9], SPOT.cottage, 0.74); spoke([3, -3], SPOT.yard, 0.45); spoke([4, 1.4], SPOT.box, 0.35);
  spoke([1, 5.4], SPOT.mail, 0.72); spoke([-3.8, 1.9], SPOT.pond, 0.5);
  const f0 = add(0, 5.2), f1 = add(0, 7.4), f2 = add(0, 9.3, 1); link(f0, nearest(0, 4.2)); link(f0, f1); link(f1, f2);
  for (const [x, z] of [[-2.1, 4.75], [4.6, -0.7], [-4.9, -0.9], [2.6, -5.6]]) link(add(x, z, 1), nearest(x, z));
  return nodes;
})();
// The island's base: a wide, shallow cone of earth, a little uneven, in one piece.
function underside(m) {
  const q = rng('underside'), n = 30, mid = [0, -0.72, 0];
  const levels = [[-0.6, 0.978], [-2.3, 0.955], [-4.0, 0.84], [-5.55, 0.66], [-6.8, 0.45], [-7.7, 0.23]]; // full under the rim, so it shows from above
  const rings = levels.map(([y, r], k) => Array.from({ length: n }, (_, i) => { // every other ring turned half a step, so the facets interlock
    const a = ((i + (k % 2) / 2) / n) * Math.PI * 2, out = k ? 1 + (q() - 0.5) * 0.09 : 1, dy = k ? (q() - 0.5) * 0.5 : 0;
    return [Math.cos(a) * R * r * out, y + dy, Math.sin(a) * R * r * out];
  }));
  const shades = [['#ad7b52', '#a8764f'], ['#a2714b', '#9d6d49'], ['#976846', '#926443'], ['#8c6040', '#875c3e'], ['#815a3d', '#7c563b'], ['#76523a', '#715038']];
  for (let k = 0; k < rings.length - 1; k++) {
    const hi = rings[k], lo = rings[k + 1], turned = k % 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [c, d] = shades[k];
      if (turned) { m.tri(lo[i], lo[j], hi[i], c, mid); m.tri(hi[i], hi[j], lo[j], d, mid); }
      else { m.tri(hi[i], hi[j], lo[i], c, mid); m.tri(lo[i], lo[j], hi[j], d, mid); }
    }
  }
  const last = rings[rings.length - 1], tip = [0.3, -8.2, -0.2]; // a blunt point
  for (let i = 0; i < n; i++) m.tri(last[i], last[(i + 1) % n], tip, shades[5][i % 2], mid);
}
function ground(m) {
  // grass, rim, and under it the base
  m.prism([0, -0.5, 0], R, R, 0.5, 44, SNOW ? '#dfe6e6' : '#8ea365', { top: SNOW ? '#eef2f1' : '#a6ba7f' });
  m.prism([0, -0.72, 0], R * 0.985, R * 0.99, 0.22, 44, '#d4b98c');
  underside(m);
  const q = rng('grass');
  // softer patches of grass
  for (let i = 0; i < 26; i++) { const a = q() * Math.PI * 2, d = Math.sqrt(q()) * R * 0.85; m.prism([Math.cos(a) * d, 0.001 + i * 0.0001, Math.sin(a) * d], 0.6 + q() * 1.1, 0.6, 0.004, 6, SNOW ? (i % 2 ? '#f7f9f9' : '#e3eaeb') : i % 2 ? '#a1b678' : '#b0c386', { spin: q() }); }
}
const stones = (m, pts, seed) => { const q = rng(seed); pts.forEach(([x, z]) => m.prism([x + (q() - 0.5) * 0.12, 0.01, z + (q() - 0.5) * 0.12], 0.3 + q() * 0.06, 0.27, 0.07, 7, '#e3d9bc', { top: '#f0e8d0', spin: q() * 3 })); };
const line = (a, b, step = 0.72) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(d / step); return Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; return [a[0] + (b[0] - a[0]) * t + Math.sin(t * Math.PI) * 0.35, a[1] + (b[1] - a[1]) * t]; }); };
function buildScene({ yard = [], winter = false } = {}) {
  SNOW = winter;
  const m = new Mesh();
  ground(m);
  // the ring path round the tree, and paths out to each place
  const ring = Array.from({ length: 34 }, (_, i) => { const a = (i / 34) * Math.PI * 2; return [Math.cos(a) * 4.2, Math.sin(a) * 4.2]; });
  stones(m, ring, 'ring');
  stones(m, line([0, 4.7], [0, 11.4]), 'front');
  for (const [k, from] of [['cottage', [-3.1, -2.9]], ['yard', [3, -3]], ['box', [4, 1.4]], ['mail', [1, 5.4]], ['pond', [-3.8, 1.9]]]) {
    const to = SPOT[k], t = k === 'pond' ? 0.68 : 0.78; stones(m, line(from, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]), k);
  }
  cottage(m, SPOT.cottage[0], SPOT.cottage[1], 0.7);
  pond(m, SPOT.pond[0], SPOT.pond[1]);
  // the orchard yard: a fence with a gap, and room for grown trees
  const [yx, yz] = SPOT.yard;
  for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; if (a > 1.9 && a < 2.7) continue; const px = yx + Math.cos(a) * 2.8, pz = yz + Math.sin(a) * 2.8; m.box([px, 0, pz], 0.16, 0.62, 0.16, '#f2ead4');
    const b = ((i + 1) / 22) * Math.PI * 2; if (!(b > 1.9 && b < 2.7)) { const nx = yx + Math.cos(b) * 2.8, nz = yz + Math.sin(b) * 2.8, len = Math.hypot(nx - px, nz - pz); m.at((px + nx) / 2, 0.36, (pz + nz) / 2, -Math.atan2(nz - pz, nx - px)); m.box([0, 0, 0], len, 0.1, 0.07, '#f2ead4'); m.end(); } }
  const planted = yard.slice(-12), n = planted.length; // the newest dozen; the full list is on the page
  planted.forEach((t, i) => { // a sunflower spiral, so the orchard fills evenly
    const d = n === 1 ? 0 : Math.sqrt(i + 0.4) * (2.25 / Math.sqrt(n)), a = i * 2.39996;
    fullTree(m, yx + Math.cos(a) * d, yz + Math.sin(a) * d, t.state === 'fruit' ? 7 : Math.max(3, t.good), { fruit: t.fruit, seed: t.seed, withered: t.state !== 'fruit', s: n < 5 ? 0.52 : n < 9 ? 0.43 : 0.36 });
  });
  if (!n) { flowers(m, yx - 0.8, yz, '#f6c453', 'plot1'); flowers(m, yx + 0.8, yz + 0.4, '#f19db3', 'plot2'); }
  // a little pavilion for the mystery box
  const [bx, bz] = SPOT.box;
  m.prism([bx, 0, bz], 1.7, 1.7, 0.2, 8, '#d9cfb4', { top: '#ece3ca' });
  for (let i = 0; i < 8; i += 2) { const a = (i / 8) * Math.PI * 2 + 0.39; m.box([bx + Math.cos(a) * 1.35, 0.2, bz + Math.sin(a) * 1.35], 0.16, 1.9, 0.16, '#f2ead4'); }
  m.prism([bx, 2.1, bz], 1.95, 1.85, 0.14, 8, '#f2ead4'); m.prism([bx, 2.24, bz], 1.85, 0, 1.15, 8, SNOW ? WHITE : '#c97352'); m.blob([bx, 3.45, bz], 0.14, '#f3d27a', 'finial');
  mailbox(m, SPOT.mail[0], SPOT.mail[1], -0.5);
  arch(m, 0, 10.6, 0);
  bench(m, -2.6, 5.4, 0.5); bench(m, 5.2, -1.2, -1.3);
  for (const [x, z] of [[-1, 6.2], [1.1, 8.8], [-3.9, -3.6], [3.9, -3.7], [4.9, 0.4]]) lamp(m, x, z);
  // a signpost
  m.box([-1.5, 0, 8.2], 0.14, 1.2, 0.14, '#8a6446'); for (const [y, r] of [[0.95, 0.4], [0.62, -0.5]]) { m.at(-1.5, y, 8.2, r); m.box([0.3, 0, 0], 0.85, 0.22, 0.08, '#c79a6b'); m.end(); }
  // planting round the edge, denser at the back
  const q = rng('edge');
  for (let i = 0; i < 38; i++) {
    const a = (i / 38) * Math.PI * 2 + q() * 0.08, d = R * (0.86 + q() * 0.09), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (z > 8.5 && Math.abs(x) < 3.4) continue;
    if (Math.hypot(x - yx, z - yz) < 3.5) continue;
    if (i % 5 === 0) roundTree(m, x, z, 0.85 + q() * 0.35, 'blossom'); else if (i % 3 === 0) roundTree(m, x, z, 0.75 + q() * 0.45, 'green'); else pine(m, x, z, 0.75 + q() * 0.55);
  }
  roundTree(m, -9.2, -0.8, 1, 'green'); roundTree(m, 8.9, 5.2, 0.9, 'blossom'); pine(m, -3.2, -8.4, 1); roundTree(m, -0.6, -8.8, 1.1, 'blossom'); roundTree(m, 8.6, -0.6, 0.8, 'green'); pine(m, -8.4, 6.2, 0.9);
  const colours = ['#f6c453', '#f19db3', '#b79be0', '#f4f0de', '#ef7f6b'];
  [[-4.4, -6.9], [-1.6, -6], [2, -7.4], [-8.2, -2.8], [-4.6, 7.6], [-6.9, 6], [5.6, 6.2], [7.9, 6.2], [8.8, 2], [3, 9.4], [-9.4, 1.8], [-3.2, 9.6], [2.4, -5], [-5.7, 0.2]].forEach(([x, z], i) => flowers(m, x, z, colours[i % 5], `fl${i}`));
  for (const [x, z, s] of [[-5, -2.6, 1], [-8.6, -5.4, 1.2], [1.6, -6.4, 0.9], [-2, 7.2, 0.8], [4.8, 8.6, 1.1], [9.6, -2.6, 1], [-7.6, 0.6, 0.8], [6.1, 5.1, 0.7]]) bush(m, x, z, s);
  for (let i = 0; i < 340; i++) { const a = q() * Math.PI * 2, d = Math.sqrt(q()) * R * 0.95, x = Math.cos(a) * d, z = Math.sin(a) * d; if (Math.abs(d - 4.2) > 0.55 && Math.hypot(x - SPOT.pond[0], z - SPOT.pond[1]) > 2.1 && Math.hypot(x - bx, z - bz) > 2 && Math.hypot(x - SPOT.cottage[0], z - SPOT.cottage[1]) > 2.4) tuft(m, x, z, `t${i}`); }
  for (const [x, z, r] of [[-9, 3.8, 0.4], [3.6, -9, 0.5], [9.8, 3.8, 0.35], [-4.5, 5.4, 0.28]]) m.blob([x, r * 0.5, z], r, '#bdb49d', `rk${x}`, { sy: 0.7, jit: 0.3 });
  if (SNOW) snowman(m, -4.5, 7.1);
  // the raised bed the tree grows in
  m.prism([0, 0, 0], 2.05, 1.95, 0.34, 18, '#d9cfb4', { top: '#e6dcc2' }); m.prism([0, 0.34, 0], 1.66, 1.66, 0.03, 18, SNOW ? '#eef2f1' : '#9db574', { top: SNOW ? '#eef2f1' : '#9db574' });
  if (!SNOW) { flowers(m, -0.8, 0.5, '#f19db3', 'bed1'); flowers(m, 0.8, -0.5, '#f6c453', 'bed2'); flowers(m, 0.4, 0.8, '#b79be0', 'bed3'); }
  SNOW = false;
  return m;
}
// the tree itself, at any stage from seed (0) to fruit (7)
function fullTree(m, x, z, stage, { wilt = false, withered = false, hero = false, fruit = '#d9483b', seed = 'tree', s = 1, y = 0 } = {}) {
  const q = rng(seed), leaf = (i) => (wilt ? DRY : hero ? HERO : LEAF)[i % 4];
  m.at(x, y, z, 0, s);
  if (stage === 0) { m.blob([0, 0.14, 0], 0.7, '#80603f', 'mound', { sy: 0.4 }); m.blob([0.1, 0.52, 0.1], 0.22, '#e0bb77', 'seed', { sy: 0.78, jit: 0.05, sub: 1 }); }
  else if (stage <= 2) {
    const h = (stage === 1 ? 0.75 : 1.45) * (wilt ? 0.8 : 1);
    m.blob([0, 0.08, 0], 0.62, '#80603f', 'mound', { sy: 0.3 }); m.sway = 0.6;
    m.prism([0, 0.1, 0], 0.1, 0.06, h, 6, wilt ? '#a28a49' : '#6d8a47', { lean: [wilt ? 0.25 : 0, 0] });
    (stage === 1 ? [[-0.32, 0, 0], [0.34, 0.05, 0]] : [[-0.42, -0.25, 0.05], [0.42, -0.1, -0.05], [0, 0.18, 0], [0.05, -0.55, 0.42], [-0.05, -0.45, -0.4]]).forEach(([dx, dy, dz], i) => m.blob([dx + (wilt ? 0.25 : 0), h + 0.1 + dy - (wilt ? 0.15 : 0), dz], stage === 1 ? 0.3 : 0.4, leaf(i), `lf${i}`, { sy: wilt ? 0.35 : 0.55 }));
    m.sway = 0;
  } else {
    const k = [0, 0, 0, 0.95, 1.2, 1.42, 1.58, 1.66][stage] * (wilt ? 0.88 : 1), trunk = [0, 0, 0, 1.5, 2.0, 2.4, 2.7, 2.8][stage];
    m.prism([0, 0, 0], 0.26 + k * 0.17, 0.17 + k * 0.07, trunk * 0.55, 8, '#8a6446'); m.prism([0, trunk * 0.55, 0], 0.17 + k * 0.07, 0.13, trunk * 0.6, 8, '#94704f', { lean: [0.1, 0] });
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; m.prism([Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2], 0.17, 0.02, 0.32, 5, '#7d5a40', { lean: [Math.cos(a) * 0.4 * k, Math.sin(a) * 0.4 * k] }); }
    for (const [a, h] of [[0.4, 0.62], [2.5, 0.75], [4.4, 0.7]]) m.prism([0.03, trunk * h, 0], 0.13, 0.06, k * 0.85, 5, '#8a6446', { lean: [Math.cos(a) * k * 0.75, Math.sin(a) * k * 0.75] });
    if (withered) { // stopped growing: bare branches and a few dry leaves
      for (let i = 0; i < 4; i++) { const a = i * 1.7 + 0.5, lean = [Math.cos(a) * k * 0.9, Math.sin(a) * k * 0.9], h = k * (0.8 + (i % 2) * 0.5);
        m.prism([0, trunk * 0.85, 0], 0.16, 0.07, h, 5, '#7a5a40', { lean }); m.blob([lean[0], trunk * 0.85 + h, lean[1]], 0.3, DRY[i % 4], `tip${i}`, { sy: 0.6 }); }
      m.end(); return;
    }
    const cy = trunk + k * 0.72 - (wilt ? 0.3 : 0);
    const crowns = [[0, 0.05, 0, 1], [-0.85, -0.28, 0.25, 0.66], [0.88, -0.2, -0.15, 0.68], [0.15, -0.2, 0.85, 0.62], [-0.2, -0.15, -0.85, 0.64], [0.05, 0.75, 0.05, 0.68], [-0.62, 0.38, -0.35, 0.55], [0.6, 0.42, 0.4, 0.55], [-0.5, 0.2, 0.62, 0.5], [0.55, 0.12, -0.65, 0.52]].slice(0, stage === 3 ? 3 : stage === 4 ? 6 : 10);
    m.sway = 0.75;
    crowns.forEach(([dx, dy, dz, r], i) => m.blob([dx * k, cy + dy * k, dz * k], r * k, leaf(i), `${seed}c${i}`, { sy: wilt ? 0.84 : 0.94, sub: hero ? 1 : 0, jit: hero ? 0.09 : 0.14 }));
    const surface = (n, fn) => { for (let i = 0; i < n; i++) { const [dx, dy, dz, r] = crowns[i % crowns.length], a = q() * Math.PI * 2, up = -0.35 + q() * 1.25, f = Math.sqrt(Math.max(0, 1 - up * up));
      fn([dx * k + Math.cos(a) * f * r * k * 1.05, cy + dy * k + up * r * k, dz * k + Math.sin(a) * f * r * k * 1.05], i); } };
    if (stage === 5 || stage === 6) surface(stage === 5 ? 95 : 55, (p, i) => m.blob(p, 0.1 + q() * 0.05, ['#f4a9bd', '#fbdde4', '#f7c3cf'][i % 3], `bl${i}`));
    if (stage === 6) surface(22, (p, i) => m.blob(p, 0.14, '#c3d46a', `bud${i}`, { jit: 0.05 }));
    if (stage === 7) surface(34, (p, i) => { m.blob(p, 0.21, fruit, `fr${i}`, { jit: 0.03, sub: 1 }); m.prism([p[0], p[1] + 0.18, p[2]], 0.02, 0.02, 0.1, 4, '#6f4d35'); });
    m.sway = 0;
    if (wilt) for (let i = 0; i < 16; i++) m.blob([(q() - 0.5) * 3.4, 0.05, (q() - 0.5) * 3.4], 0.13, DRY[i % 4], `fall${i}`, { sy: 0.22 });
  }
  m.end();
}
function mysteryGift(m, open, fruit) {
  const [x, z] = GIFT; m.prism([x, 0, z], 0.95, 0.85, 0.3, 8, '#d9cfb4', { top: '#ece3ca' }); m.at(x, 0.3, z, -0.5, 1.2);
  m.box([0, 0, 0], 0.95, 0.72, 0.95, '#f6e9c4'); m.box([0, 0, 0], 0.2, 0.73, 0.97, '#d96c5b'); m.box([0, 0, 0], 0.97, 0.728, 0.2, '#d96c5b');
  if (open) { m.at(-0.8, 0, 0.5, 0.7); m.box([0, 0, 0], 1.05, 0.2, 1.05, '#ecdcb0'); m.end(); m.blob([0, 1.3, 0], 0.42, fruit, 'prize', { jit: 0.02, sub: 1 }); m.prism([0, 1.68, 0], 0.04, 0.04, 0.2, 5, '#6f4d35'); m.blob([0.18, 1.85, 0], 0.15, '#7ea35a', 'pl', { sy: 0.35 }); }
  else { m.box([0, 0.72, 0], 1.08, 0.2, 1.08, '#ecdcb0'); m.box([0, 0.73, 0], 0.22, 0.2, 1.1, '#d96c5b'); m.blob([-0.18, 1.06, 0], 0.19, '#d96c5b', 'bow1', { sy: 0.6 }); m.blob([0.18, 1.06, 0], 0.19, '#d96c5b', 'bow2', { sy: 0.6 }); }
  m.end();
}
function cloudMesh(seed, s) { const m = new Mesh(); [[0, 0, 0, 0.9], [0.9, -0.12, 0.1, 0.65], [-0.85, -0.15, -0.05, 0.6], [0.2, 0.35, -0.15, 0.6], [-0.35, 0.2, 0.3, 0.5]].forEach(([x, y, z, r], i) => m.blob([x * s, y * s, z * s], r * s, '#fbf6e6', `${seed}${i}`, { sy: 0.72, sub: i === 0 ? 1 : 0, jit: 0.1 })); return m; }


// ---------------------------------------------------------------- the hero the app mounts
const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aCol; layout(location=3) in float aSway;
uniform mat4 uVP, uLight; uniform vec3 uOffset; uniform float uTime, uYaw;
out vec3 vNor, vCol; out vec4 vShadow;
vec3 turn(vec3 v) { float c = cos(uYaw), s = sin(uYaw); return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
void main() {
  vec3 p = turn(aPos) + uOffset;
  p.x += sin(uTime * 1.4 + aPos.z * 0.8 + aPos.y) * aSway * 0.05;
  p.z += cos(uTime * 1.1 + aPos.x * 0.7) * aSway * 0.035;
  vNor = turn(aNor); vCol = aCol; vShadow = uLight * vec4(p, 1.0); gl_Position = uVP * vec4(p, 1.0);
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vNor, vCol; in vec4 vShadow; uniform sampler2DShadow uShadow; uniform vec3 uDir; uniform int uTaps;
out vec4 o;
void main() {
  vec3 n = normalize(vNor), s = vShadow.xyz / vShadow.w * 0.5 + 0.5;
  float lit = 1.0;
  if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0 && s.z < 1.0) {
    float sum = 0.0, count = 0.0;
    for (int x = -uTaps; x <= uTaps; x++) for (int y = -uTaps; y <= uTaps; y++) { sum += texture(uShadow, vec3(s.xy + vec2(x, y) * (2.2 / float(uTaps)) / 2048.0, s.z - 0.0018)); count += 1.0; }
    lit = sum / count;
  }
  vec3 hemi = mix(vec3(0.50, 0.47, 0.42), vec3(0.66, 0.70, 0.70), n.y * 0.5 + 0.5);
  o = vec4(vCol * (hemi + vec3(0.46, 0.41, 0.29) * max(dot(n, uDir), 0.0) * lit), 1.0);
}`;
const DFS = `#version 300 es
precision highp float; void main() {}`;
const SIZE = 2048, SUN = V.norm([-0.55, 0.78, 0.38]);
const lightVP = mul(ortho(16, 1, 80), lookAt([SUN[0] * 36, SUN[1] * 36, SUN[2] * 36], [0, 0, 0]));
const ICON = {
  tree: '<svg viewBox="0 0 24 24"><path d="M12 21v-6"/><path d="M12 3a5 5 0 0 0-4.6 7A3.8 3.8 0 0 0 9 17h6a3.8 3.8 0 0 0 1.6-7A5 5 0 0 0 12 3z"/></svg>',
  tasks: '<svg viewBox="0 0 24 24"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="m9 15 2 2 4-4"/></svg>',
  yard: '<svg viewBox="0 0 24 24"><path d="M4 21V8l2-3 2 3v13M10 21V8l2-3 2 3v13M16 21V8l2-3 2 3v13M2 12h20M2 17h20"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M4 10h16v10H4zM3 7h18v3H3zM12 7v13"/><path d="M12 7C9 7 7.5 6 8 4.5S11 4 12 7c1-3 3.5-4 4-2.5S15 7 12 7z"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><path d="M3 6h18v12H3z"/><path d="m3 7 9 7 9-7"/></svg>',
};
const LOGO = '<svg viewBox="0 0 32 32" width="28" height="28"><path d="M16 29V15" stroke="#8a6446" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="11" r="8" fill="#7ea35a"/><circle cx="10" cy="15" r="5" fill="#6d9450"/><circle cx="22" cy="15" r="5" fill="#8db165"/><circle cx="19" cy="9" r="2.2" fill="#d9483b"/><circle cx="12" cy="13" r="2" fill="#d9483b"/></svg>';
const PLACES = {
  // yaw and pitch keep the big tree out of the way of what you're visiting
  tree: { at: [0, 6, 0], look: [0, 4.2, 0], dist: 27, yaw: 0.18, pitch: 0.5 },
  tasks: { at: [SPOT.cottage[0], 3.9, SPOT.cottage[1]], look: [SPOT.cottage[0], 1, SPOT.cottage[1]], dist: 21, yaw: 0.35, pitch: 0.55 },
  yard: { at: [SPOT.yard[0] + 1.4, 2.4, SPOT.yard[1] + 0.6], look: [SPOT.yard[0], 0.6, SPOT.yard[1]], dist: 18, yaw: 0.65, pitch: 0.82 },
  box: { at: [GIFT[0], 2.5, GIFT[1]], look: [GIFT[0], 1.0, GIFT[1]], dist: 15, yaw: 0.2, pitch: 0.52 },
  mail: { at: [SPOT.mail[0], 1.9, SPOT.mail[1]], look: [SPOT.mail[0], 0.8, SPOT.mail[1]], dist: 17, yaw: 0.15, pitch: 0.55 },
};
const HOME = { target: [0, -1.1, 0.6], dist: 54, pitch: 0.66 };
const TREE_SCALE = [2.0, 2.0, 1.9, 1.7, 1.65, 1.62, 1.6, 1.62], TREE_TOP = [2.0, 3.0, 4.3, 5.6, 6.9, 7.7, 8.4, 8.7];

let hero = null, canDo = null;
function supported() {
  if (canDo === null) { try { canDo = !!document.createElement('canvas').getContext('webgl2'); } catch { canDo = false; } }
  return canDo;
}
function createHero() {
  const el = document.createElement('div');
  el.className = 'g3';
  el.innerHTML = '<canvas aria-label="Your tree in a 3D garden on a floating island"></canvas><div class="g3-who g3-card"></div><div class="g3-side"></div><div class="g3-tags"></div><div class="g3-panel g3-card" aria-live="polite"></div><nav class="g3-nav g3-card"></nav>';
  const canvas = el.querySelector('canvas'), who = el.querySelector('.g3-who'), side = el.querySelector('.g3-side'), tagBox = el.querySelector('.g3-tags'), panel = el.querySelector('.g3-panel'), nav = el.querySelector('.g3-nav');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const sh = gl.createShader(type); gl.shaderSource(sh, code); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); gl.attachShader(p, sh); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (const n of ['uVP', 'uLight', 'uOffset', 'uTime', 'uYaw', 'uShadow', 'uDir', 'uTaps']) u[n] = gl.getUniformLocation(p, n);
    return { p, u };
  };
  const main = program(VS, FS), depth = program(VS, DFS);
  const upload = (mesh, old) => {
    if (old) { gl.deleteBuffer(old.buf); gl.deleteVertexArray(old.vao); }
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.v), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 1, 36]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 40, off); });
    gl.bindVertexArray(null);
    return { vao, buf, n: mesh.v.length / 10 };
  };
  const shadowTex = gl.createTexture(), shadowFb = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SIZE, SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const clouds = [[-15.5, 3.4, 2, 1.25, 0], [13, 7.2, -9, 1.0, 1.9], [16, 1.8, 7, 0.95, 3.4], [-8, 8.6, -12, 0.9, 5.0]].map(([x, y, z, s, ph], i) => ({ x, y, z, ph, gpu: upload(cloudMesh(`cl${i}`, s)) }));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cam = { target: [...HOME.target], dist: HOME.dist, yaw: -0.45, pitch: HOME.pitch };
  let goal = { target: [...HOME.target], dist: HOME.dist, pitch: HOME.pitch, yaw: 0.18 };
  let data = null, world = null, tree = null, gift = null, petals = null, snow = null, walkers = [], walkSig = '', worldSig = '', treeSig = '', viewKey = null, tags = [], running = false, onScreen = true, last = 0, dead = false;

  function visit(key) {
    const p = PLACES[key];
    if (!p || !data || !data.places.some((x) => x.key === key)) return;
    viewKey = key;
    const narrow = el.clientWidth < 700;
    goal = { target: [p.look[0], p.look[1] - (narrow ? 2.2 : 0), p.look[2]], dist: p.dist, pitch: p.pitch, yaw: p.yaw };
    fillPanel();
    start();
  }
  function home() { viewKey = null; goal = { target: [...HOME.target], dist: HOME.dist, pitch: HOME.pitch, yaw: cam.yaw }; fillPanel(); }
  function fillPanel() {
    const html = viewKey && data.panels[viewKey];
    panel.classList.toggle('open', !!html);
    const next = html ? `<button class="g3-x" data-gx aria-label="Back to the garden">✕</button>${html}` : '';
    if (panel.dataset.html !== next) { panel.dataset.html = next; panel.innerHTML = next; }
    nav.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === viewKey));
  }
  panel.addEventListener('click', (e) => { if (e.target.closest('[data-gx]')) { e.stopPropagation(); home(); } });
  nav.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) visit(b.dataset.k); });

  function update(next) {
    data = next;
    const winter = !!data.winter, pets = data.pets || {};
    const ws = JSON.stringify([winter, data.yard.map((t) => [t.state, t.good, t.fruit, t.seed])]);
    if (ws !== worldSig) {
      worldSig = ws; world = upload(buildScene({ yard: data.yard, winter }), world);
      if (snow) { gl.deleteBuffer(snow.buf); gl.deleteVertexArray(snow.vao); snow = null; }
      if (winter) snow = upload(snowMesh());
    }
    const wk = JSON.stringify([data.people, !!pets.cat, !!pets.dog]);
    if (wk !== walkSig) { // who walks round the path: you, your buddy, and the pets you picked (each pet follows one of you)
      walkSig = wk;
      for (const w of walkers) { gl.deleteBuffer(w.gpu.buf); gl.deleteVertexArray(w.gpu.vao); }
      const two = data.people.buddy !== null;
      const who = (gpu, node, extra) => ({ gpu, x: WALK[node].x, z: WALK[node].z, face: 0, at: node, to: node, wait: 1 + walkers.length * 1.3, moving: 0, r: 0.42, ...extra });
      walkers = [];
      walkers.push(who(upload(personMesh('#e08a6a', '#4a3426', data.people.me)), 6));
      if (two) walkers.push(who(upload(personMesh('#7d9fd0', '#2c2620', data.people.buddy)), 2));
      if (pets.cat) walkers.push(who(upload(catMesh()), 7, { pet: walkers[0], r: 0.3, side: 1 }));
      if (pets.dog) walkers.push(who(upload(dogMesh()), 3, { pet: walkers[two ? 1 : 0], r: 0.34, side: two || !pets.cat ? 1 : -1 }));
      for (const w of walkers) if (w.pet) { w.x += 0.6 * w.side; }
    }
    const ts = JSON.stringify([data.stage, data.wilt, data.fruit]);
    if (ts !== treeSig) {
      treeSig = ts;
      const t = new Mesh(); fullTree(t, 0, 0, data.stage, { wilt: data.wilt, fruit: data.fruit, hero: true, y: 0.34, s: TREE_SCALE[data.stage] }); tree = upload(t, tree);
      const g = new Mesh(); mysteryGift(g, data.stage >= 7, data.fruit); gift = upload(g, gift);
      const p = new Mesh(), q = rng('petals');
      if (data.stage >= 5 && !data.wilt) for (let i = 0; i < 26; i++) p.blob([(q() - 0.5) * 6, 0, (q() - 0.5) * 6], 0.07, data.stage >= 7 ? '#9dbd6a' : '#f7c3cf', `p${i}`, { sy: 0.25 });
      if (petals) { gl.deleteBuffer(petals.buf); gl.deleteVertexArray(petals.vao); petals = null; }
      if (p.v.length) petals = upload(p);
    }
    if (who.dataset.html !== data.who) { who.dataset.html = data.who; who.innerHTML = `<div class="g3-face">${LOGO}</div><div>${data.who}</div>`; }
    if (side.dataset.html !== data.side) { side.dataset.html = data.side; side.innerHTML = data.side; }
    const ps = JSON.stringify(data.places);
    if (tagBox.dataset.sig !== ps) {
      tagBox.dataset.sig = ps;
      tagBox.textContent = ''; nav.textContent = '';
      tags = data.places.map((p) => {
        const b = document.createElement('button');
        b.className = 'g3-tag g3-card'; b.dataset.k = p.key; b.type = 'button'; b.setAttribute('aria-label', `${p.title}: ${p.sub}`); b.title = `${p.title} · ${p.sub}`;
        b.innerHTML = `<i>${ICON[p.key]}</i>`; // just the icon; the name shows on hover and to screen readers
        b.onclick = () => visit(p.key);
        tagBox.appendChild(b);
        const n = document.createElement('button'); n.type = 'button'; n.dataset.k = p.key; n.innerHTML = ICON[p.key]; n.title = p.title; n.setAttribute('aria-label', p.title); nav.appendChild(n);
        return { key: p.key, el: b };
      });
      nav.hidden = !data.places.length;
    }
    if (viewKey && !data.places.some((p) => p.key === viewKey)) viewKey = null;
    fillPanel();
  }

  // sideways drags turn the island (up and down still scrolls the page on a phone); pinch zooms
  const fingers = new Map(); let pinch = 0, idleUntil = 0, downAt = null;
  const rest = () => { idleUntil = performance.now() / 1000 + 4; };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); downAt = [e.clientX, e.clientY]; rest(); if (!viewKey) goal = null; });
  canvas.addEventListener('pointermove', (e) => {
    const old = fingers.get(e.pointerId); if (!old) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) cam.dist = Math.max(16, Math.min(70, cam.dist * pinch / d)); pinch = d; return; }
    cam.yaw -= (e.clientX - old[0]) / 170;
    if (e.pointerType === 'mouse') cam.pitch = Math.max(0.32, Math.min(1.15, cam.pitch + (e.clientY - old[1]) / 300));
  });
  const lift_ = (e) => {
    fingers.delete(e.pointerId); pinch = 0; rest();
    // a tap (not a drag) while looking at a place goes back to the whole island
    if (e.type === 'pointerup' && viewKey && downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 8) home();
    downAt = null;
  };
  // ...and so does a tap anywhere else on the page, or Escape
  document.addEventListener('pointerdown', (e) => { if (viewKey && el.isConnected && !el.contains(e.target) && !e.target.closest('.fdonut, .sheet, .toast')) home(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && viewKey && el.isConnected) home(); });
  canvas.addEventListener('pointerup', lift_); canvas.addEventListener('pointercancel', lift_);
  canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); goal = null; cam.dist = Math.max(16, Math.min(70, cam.dist * (1 + e.deltaY / 160))); }, { passive: false }); // trackpad pinch
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dead = true; });

  // People wander the paths and stop now and then; pets follow their person. Nobody walks through anybody:
  // they keep a little space, and someone in the way is passed on the right.
  function walk(dt) {
    if (still || !walkers.length) return;
    const taken = new Set(walkers.filter((w) => !w.pet).map((w) => w.to));
    for (const w of walkers) {
      let gx, gz, speed;
      if (w.pet) { // a step behind and beside its person
        const o = w.pet, bx = Math.sin(o.face), bz = Math.cos(o.face);
        gx = o.x - bx * 0.75 + bz * 0.5 * w.side; gz = o.z - bz * 0.75 - bx * 0.5 * w.side;
        speed = Math.min(1.25, Math.hypot(gx - w.x, gz - w.z) * 1.6);
        if (speed < 0.12) speed = 0;
      } else {
        if (w.wait > 0) { w.wait -= dt; speed = 0; gx = w.x; gz = w.z; }
        else {
          const n = WALK[w.to];
          if (Math.hypot(n.x - w.x, n.z - w.z) < 0.15) { // arrived: maybe rest, then pick somewhere new (not where someone else is going)
            const from = w.at; w.at = w.to;
            if (n.stop || Math.random() < 0.12) w.wait = 2 + Math.random() * 4;
            const opts = n.next.filter((k) => k !== from && !taken.has(k));
            w.to = (opts.length ? opts : n.next)[Math.floor(Math.random() * (opts.length || n.next.length))];
            taken.add(w.to);
          }
          gx = WALK[w.to].x; gz = WALK[w.to].z; speed = 0.55;
        }
      }
      let vx = 0, vz = 0;
      if (speed) { const d = Math.hypot(gx - w.x, gz - w.z) || 1; vx = (gx - w.x) / d * speed; vz = (gz - w.z) / d * speed; }
      for (const o of walkers) { // someone ahead and close: step round them, to the right
        if (o === w || !speed) continue;
        const dx = o.x - w.x, dz = o.z - w.z, d = Math.hypot(dx, dz), ahead = (dx * vx + dz * vz) / (d * speed || 1);
        if (d < 1.4 && ahead > 0.55) { const k = (1.4 - d) / 1.4, fx = vx / speed, fz = vz / speed; vx += fz * k * speed * 1.2; vz -= fx * k * speed * 1.2; } // both sidestep the same way, so they pass
      }
      w.x += vx * dt; w.z += vz * dt; w.moving = Math.hypot(vx, vz);
      if (w.moving > 0.08) { const want = Math.atan2(vx, vz); let d = want - w.face; d = Math.atan2(Math.sin(d), Math.cos(d)); w.face += d * Math.min(1, dt * 6); }
    }
    for (let i = 0; i < walkers.length; i++) for (let j = i + 1; j < walkers.length; j++) { // never overlap
      const a = walkers[i], b = walkers[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 0.001, min = a.r + b.r;
      if (d < min) { const push = (min - d) / 2, ux = dx / d, uz = dz / d; a.x -= ux * push; a.z -= uz * push; b.x += ux * push; b.z += uz * push; }
    }
    for (const w of walkers) { const d = Math.hypot(w.x, w.z); if (d < 2.45) { w.x *= 2.45 / d; w.z *= 2.45 / d; } if (d > R - 1.2) { w.x *= (R - 1.2) / d; w.z *= (R - 1.2) / d; } } // off the raised bed, on the island
  }

  function paint(t, size = null) { // size: [wide, high] in pixels, for picture()
    const narrow = !size && el.clientWidth < 700, dpr = Math.min(narrow ? 1.75 : 2, devicePixelRatio || 1);
    const [w, h] = size || [Math.round(canvas.clientWidth * dpr), Math.round(canvas.clientHeight * dpr)];
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const aspect = w / h, dist = cam.dist * Math.max(1, 0.9 / aspect) * (aspect > 1.25 ? 0.84 : 1), pitch = cam.pitch + (!viewKey && aspect < 0.8 ? 0.13 : 0);
    const eye = [cam.target[0] + dist * Math.cos(pitch) * Math.sin(cam.yaw), cam.target[1] + dist * Math.sin(pitch), cam.target[2] + dist * Math.cos(pitch) * Math.cos(cam.yaw)];
    const vp = mul(perspective(0.55, aspect, 1, 400), lookAt(eye, cam.target));
    const draw = (prog, matrix) => {
      gl.useProgram(prog.p);
      gl.uniformMatrix4fv(prog.u.uVP, false, matrix); gl.uniformMatrix4fv(prog.u.uLight, false, lightVP); gl.uniform1f(prog.u.uTime, still ? 0 : t);
      if (prog === main) { gl.uniform3fv(prog.u.uDir, SUN); gl.uniform1i(prog.u.uShadow, 0); gl.uniform1i(prog.u.uTaps, narrow ? 1 : 2); }
      const one = (m, o = [0, 0, 0], yaw = 0) => { if (!m) return; gl.uniform3fv(prog.u.uOffset, o); gl.uniform1f(prog.u.uYaw, yaw); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); };
      one(world); one(tree); one(gift);
      for (const w of walkers) {
        const bob = w.moving > 0.08 ? Math.abs(Math.sin(t * (w.pet ? 11 : 7))) * (w.pet ? 0.05 : 0.07) : 0;
        one(w.gpu, [w.x, bob, w.z], w.face);
      }
      if (snow && !still && prog === main) { const y0 = -((t * 0.55) % 14); one(snow, [Math.sin(t * 0.2) * 0.6, y0, 0]); one(snow, [Math.sin(t * 0.2) * 0.6, y0 + 14, 0]); }
      if (petals && !still) for (let i = 0; i < 2; i++) one(petals, [Math.sin(t * 0.4 + i * 3) * 0.7, 4.6 - ((t * 0.5 + i * 2.4) % 4.4), Math.cos(t * 0.3 + i) * 0.5]);
      for (const c of clouds) one(c.gpu, [c.x + Math.sin(still ? 0 : t * 0.09 + c.ph) * 2.2, c.y + Math.sin(still ? 0 : t * 0.5 + c.ph) * 0.25, c.z]);
    };
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb); gl.viewport(0, 0, SIZE, SIZE); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 4);
    draw(depth, lightVP);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    draw(main, vp);
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    for (const tag of tags) {
      const [x, y, z] = tag.key === 'tree' ? [0, TREE_TOP[data.stage], 0] : PLACES[tag.key].at;
      const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12], cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13], cz = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      const hide = cz <= 0 || (viewKey && (viewKey !== tag.key || narrow));
      tag.el.style.display = hide ? 'none' : '';
      if (hide) continue;
      const sx = (cx / cz * 0.5 + 0.5) * cw, sy = (0.5 - cy / cz * 0.5) * ch, half = tag.el.offsetWidth / 2;
      const px = Math.max(half + 4, Math.min(cw - half - 4, sx)), py = Math.max(tag.el.offsetHeight + 60, Math.min(ch - 70, sy));
      // moved as one picture: placing it with left/top made the icon and its bubble round to pixels separately, and tremble
      tag.el.style.transform = `translate3d(${px.toFixed(2)}px, ${py.toFixed(2)}px, 0) translate(-50%, -100%)`;
      tag.el.style.zIndex = Math.max(1, Math.round(200 - cz));
    }
  }
  function step(ms) {
    if (!el.isConnected || !onScreen || dead) { running = false; return; }
    const t = ms / 1000;
    if (el.clientWidth < 700 && t - last < 1 / 31) { requestAnimationFrame(step); return; } // 30 frames a second is plenty on a phone
    const dt = Math.min(0.25, t - last || 0.016); last = t; // (capped, so a stalled tab doesn't jump)
    walk(dt);
    if (!still && !viewKey && !fingers.size && t > idleUntil) { const turn = dt * 0.045; cam.yaw += turn; if (goal) goal.yaw += turn; } // turns slowly by itself
    if (goal) { const k = still ? 1 : 1 - Math.exp(-dt * 3.4); cam.target = cam.target.map((v, i) => v + (goal.target[i] - v) * k); cam.dist += (goal.dist - cam.dist) * k; cam.pitch += (goal.pitch - cam.pitch) * k; cam.yaw += (goal.yaw - cam.yaw) * k; }
    paint(t);
    requestAnimationFrame(step);
  }
  function start() { if (!running && el.isConnected && onScreen && !dead) { running = true; requestAnimationFrame(step); } }
  new IntersectionObserver((list) => { onScreen = list[0].isIntersecting; start(); }).observe(el);

  // One still of the tree by itself on a clear background, as a PNG data URL. The garden is done with after this.
  function shot(px, view) {
    world = gift = petals = snow = null; walkers = []; clouds.length = 0;
    Object.assign(cam, view);
    paint(0, [px, px]);
    const url = canvas.toDataURL('image/png'), lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext(); // phones allow only a few of these at once
    return url;
  }

  return { el, update, start, visit, paint, shot, get dead() { return dead; }, get walkers() { return walkers; } };
}
// Put the garden in the page. The same canvas is moved into each new render, so the view stays where it was.
function attach(slot, data) {
  if (!hero || hero.dead) hero = createHero();
  if (!hero) return false;
  slot.appendChild(hero.el);
  hero.update(data);
  hero.paint(performance.now() / 1000); // one frame at once, so it never flashes empty
  hero.start();
  return true;
}
// The tree by itself, for the iPhone's Our tree widget. It stands on the bottom edge and fills more of the picture
// as it grows; a little one is seen from nearer, so it still reads when small.
const STILL_DIST = [9, 10.5, 12.2, 13.8, 15.4, 17.4, 19.4, 20.6];
function picture({ stage, wilt, fruit }) {
  const h = supported() && createHero();
  if (!h) return '';
  h.update({ stage, wilt, fruit, winter: false, pets: {}, people: { me: false, buddy: null }, yard: [], who: '', side: '', places: [], panels: {} });
  const d = STILL_DIST[stage];
  return h.shot(900, { target: [0, 0.266 * d, 0], dist: d, yaw: 0.18, pitch: 0.16 });
}
window.Garden3D = { supported, attach, picture, visit: (key) => hero && hero.visit(key), walkers: () => (hero ? hero.walkers.map(({ x, z, moving, pet }) => ({ x, z, moving, pet: !!pet })) : []) };
})();
