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
  constructor() { this.v = []; this.stack = [{ x: 0, y: 0, z: 0, r: 0, s: 1 }]; this.sway = 0; this.dreamy = DREAMY; this.facet = false; this.hard = []; }
  faceted(fn) { const a = this.v.length / 10, was = this.facet; this.facet = true; fn(); this.facet = was; if (!was) this.hard.push([a, this.v.length / 10]); } // trees keep their chunky facets, even in Dreamy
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
  blob(c, r, col, seed = 'b', { sy = 1, jit = 0.14, sub = 0, fixed = false } = {}) {
    if (DREAMY && !fixed && !this.facet) { const size = r * this.t.s; if (sub === 0 && size >= 0.28) sub = 1; else if (sub === 1 && size >= 1) sub = 2; jit *= 0.5; } // Dreamy: the bigger blobs get rounder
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
  tube(pts, r, col, n = 6) { // a thin rod along a path of points (rings, pens, handles)
    const rings = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], d = V.norm(V.sub(b, a));
      const u = V.norm(V.cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d)), v = V.cross(d, u);
      return Array.from({ length: n }, (_, k) => { const t = (k / n) * Math.PI * 2; return [p[0] + (u[0] * Math.cos(t) + v[0] * Math.sin(t)) * r, p[1] + (u[1] * Math.cos(t) + v[1] * Math.sin(t)) * r, p[2] + (u[2] * Math.cos(t) + v[2] * Math.sin(t)) * r]; });
    });
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < n; k++) { const j = (k + 1) % n, mid = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2, (pts[i][2] + pts[i + 1][2]) / 2]; this.quad(rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k], col, mid); }
    const cap = (ring, p, q) => { for (let k = 0; k < n; k++) this.tri(ring[k], ring[(k + 1) % n], p, col, q); };
    cap(rings[0], pts[0], pts[1]); cap(rings[rings.length - 1], pts[pts.length - 1], pts[pts.length - 2]);
  }
  roof([x, y, z], w, h, d, col, gable) { // ridge along x
    const a = [x - w / 2, y, z + d / 2], b = [x + w / 2, y, z + d / 2], c = [x + w / 2, y, z - d / 2], e = [x - w / 2, y, z - d / 2], r1 = [x - w / 2, y + h, z], r2 = [x + w / 2, y + h, z], mid = [x, y + h / 3, z];
    this.quad(a, b, r2, r1, col, mid); this.quad(c, e, r1, r2, col, mid); this.tri(b, c, r2, gable, mid); this.tri(e, a, r1, gable, mid); this.quad(a, e, c, b, gable, mid);
  }
}

// Dreamy shading: each corner takes the average normal of the faces that meet there, unless the edge is sharp
// (boxes, roofs and the tops of things keep their edges). Corners with nearly the same colour are blended too,
// so the base's alternating facets melt into one smooth slope; different colours keep their edges.
function smoothMesh(v, crease = Math.cos(72 * Math.PI / 180), hard = []) {
  const n = v.length / 10, groups = new Map(), out = v.slice(), flat = new Uint8Array(n);
  for (const [a, b] of hard) flat.fill(1, a, b);
  for (let i = 0; i < n; i++) { if (flat[i]) continue; const a = i * 10, k = `${Math.round(v[a] * 400)},${Math.round(v[a + 1] * 400)},${Math.round(v[a + 2] * 400)}`; const g = groups.get(k); if (g) g.push(a); else groups.set(k, [a]); }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    for (const a of g) {
      let nx = 0, ny = 0, nz = 0, r = 0, gr = 0, b = 0, c = 0;
      for (const o of g) {
        if (v[a + 3] * v[o + 3] + v[a + 4] * v[o + 4] + v[a + 5] * v[o + 5] < crease) continue;
        nx += v[o + 3]; ny += v[o + 4]; nz += v[o + 5];
        if (Math.abs(v[a + 6] - v[o + 6]) + Math.abs(v[a + 7] - v[o + 7]) + Math.abs(v[a + 8] - v[o + 8]) < 0.09) { r += v[o + 6]; gr += v[o + 7]; b += v[o + 8]; c++; }
      }
      const l = Math.hypot(nx, ny, nz) || 1; out[a + 3] = nx / l; out[a + 4] = ny / l; out[a + 5] = nz / l;
      if (c) { out[a + 6] = r / c; out[a + 7] = gr / c; out[a + 8] = b / c; }
    }
  }
  return out;
}

// ---------------------------------------------------------------- the garden
const R = 12.5;
let SNOW = false; // set while a winter scene is built
let DREAMY = false; // set while a Dreamy scene is built: rounder blobs now, smooth shading when it's uploaded
const WHITE = '#f4f7f7', WHITE2 = '#e6edef';
const LEAF = ['#6f8c4a', '#5f7c41', '#82a057', '#759352'], HERO = ['#93b64e', '#7fa443', '#a6c65c', '#89ad4a'], DRY = ['#b8a25a', '#a28a49', '#c6b06b', '#ab9350'];
function pineBody(m, x, z, s) { m.at(x, 0, z, 0, s); m.prism([0, 0, 0], 0.16, 0.13, 0.5, 6, '#8a6446'); m.sway = 0.4; [[0.85, 0.4], [0.68, 1.0], [0.5, 1.55]].forEach(([r, y], i) => { m.prism([0, y, 0], r, 0, 1.0, 7, ['#4f6b3d', '#587645', '#63814c'][i], { spin: i }); if (SNOW) m.prism([0, y + 0.45, 0], r * 0.56, 0, 0.56, 7, WHITE, { spin: i }); }); m.sway = 0; m.end(); }
const facetedFn = (fn) => (m, ...a) => m.faceted(() => fn(m, ...a));
const hydrangeas = facetedFn(hydrangeaBody);
const pine = facetedFn(pineBody), roundTree = facetedFn(roundTreeBody), bush = facetedFn(bushBody), fullTree = facetedFn(fullTreeBody);
function roundTreeBody(m, x, z, s, kind) {
  m.at(x, 0, z, x, s); m.prism([0, 0, 0], 0.19, 0.12, 1.0, 6, '#8a6446'); m.sway = 0.5;
  const cols = Array.isArray(kind) ? kind : kind === 'blossom' && !SNOW ? ['#f0aebb', '#f6c1ca', '#e99cac'] : ['#6f8c4a', '#7e9a55', '#617f43']; // a season passes its own colours
  m.blob([0, 1.55, 0], 0.82, cols[0], `${x}a`); m.blob([-0.45, 1.25, 0.2], 0.5, cols[1], `${z}b`); m.blob([0.46, 1.35, -0.15], 0.52, cols[2], `${x}${z}c`); m.blob([0.05, 2.15, 0], 0.46, cols[1], 'd');
  if (SNOW) { m.blob([0, 1.98, 0], 0.66, WHITE, `${x}s`, { sy: 0.5 }); m.blob([0.05, 2.42, 0], 0.4, WHITE, `${z}s`, { sy: 0.55 }); }
  m.sway = 0; m.end();
}
// seasons: the same small round trees as always, in the season's colours; pines stay green all year
let SEASON = 'default', leafN = 0; // set while a scene is built
const SEASON_LEAF = { // as soft as the app's olive greens
  springGreen: ['#87a45b', '#95b168', '#7b9851'], spring: ['#f0aebb', '#f6c1ca', '#e99cac'],
  summer: ['#4f8a5e', '#5c9769', '#467d54'],
  maple: ['#b65a4a', '#c46e52', '#a44e43'], ginkgo: ['#cfaa52', '#d9b863', '#bf9a45'],
};
function fallenLeaves(m, x, z, s, col, seed) { // a few flat leaves on the grass under an autumn tree
  const q = rng(seed);
  for (let i = 0; i < 7; i++) { const a = q() * Math.PI * 2, d = (0.45 + q() * 1.1) * s, r = q() * Math.PI, k = 0.14 * s;
    m.at(x + Math.cos(a) * d, 0.04, z + Math.sin(a) * d, r); m.tri([-k, 0, 0], [0, 0, k * 1.4], [k, 0, 0], col, [0, -1, 0]); m.tri([k, 0, 0], [0, 0, -k * 0.8], [-k, 0, 0], col, [0, -1, 0]); m.end(); }
}
function leafTree(m, x, z, s, kind) { // which colours a round-tree spot wears this season
  if (SNOW || SEASON === 'default') return roundTree(m, x, z, s, kind);
  if (SEASON === 'summer') return roundTree(m, x, z, s, SEASON_LEAF.summer);
  if (SEASON === 'spring') return roundTree(m, x, z, s, kind === 'blossom' || leafN++ % 3 === 0 ? SEASON_LEAF.spring : SEASON_LEAF.springGreen);
  const pal = kind !== 'blossom' && leafN++ % 2 === 0 ? SEASON_LEAF.ginkgo : SEASON_LEAF.maple; // autumn: red maples and yellow ginkgos
  roundTree(m, x, z, s, pal); fallenLeaves(m, x, z, s, pal[0], `fall${x}`);
}
function bushBody(m, x, z, s) { m.sway = 0.3; m.blob([x, 0.28 * s, z], 0.42 * s, '#6f8c4a', `bush${x}`, { sy: 0.8 }); m.blob([x + 0.35 * s, 0.2 * s, z + 0.1], 0.28 * s, '#82a057', `bush2${z}`, { sy: 0.8 }); if (SNOW) m.blob([x, 0.46 * s, z], 0.34 * s, WHITE, `bushs${x}`, { sy: 0.5 }); m.sway = 0; }
// lawn flowers: the mixed clumps (current), hydrangeas or daisies; set while a scene is built
let BLOOM = 'current';
const HYDRANGEA = [['#93acd8', '#aec2e6'], ['#b5a2da', '#cbbce8'], ['#e6a8bf', '#f2c2d3']]; // blue, lilac, pink
function hydrangeaBody(m, x, z, seed) { // two low leafy mounds, each crowned with round heads of tiny florets
  const q = rng(seed);
  for (let p = 0; p < 2; p++) {
    const px = x + (p ? 0.45 : -0.4) + (q() - 0.5) * 0.2, pz = z + (p ? -0.25 : 0.2) + (q() - 0.5) * 0.2, [col, lit] = HYDRANGEA[Math.floor(q() * 3)];
    m.sway = 0.25; m.blob([px, 0.2, pz], 0.34, '#6d8a47', `${seed}m${p}`, { sy: 0.68 }); m.blob([px + 0.22, 0.15, pz + 0.12], 0.24, '#7f9a55', `${seed}n${p}`, { sy: 0.7 });
    for (let h = 0; h < 3; h++) { const a = h * 2.1 + q(), hx = px + Math.cos(a) * 0.2, hz = pz + Math.sin(a) * 0.2, hy = 0.38 + q() * 0.06;
      m.blob([hx, hy, hz], 0.12, col, `${seed}h${p}${h}`, { jit: 0.3 }); m.blob([hx + 0.06, hy + 0.05, hz - 0.03], 0.075, lit, `${seed}i${p}${h}`, { jit: 0.3 }); m.blob([hx - 0.05, hy + 0.04, hz + 0.05], 0.07, lit, `${seed}j${p}${h}`, { jit: 0.3 }); }
  }
  m.sway = 0;
}
function daisies(m, x, z, seed) { // small white daisies with yellow middles, scattered low in the grass
  const q = rng(seed);
  for (let i = 0; i < 16; i++) {
    const fx = x + (q() - 0.5) * 1.6, fz = z + (q() - 0.5) * 1.6, h = 0.12 + q() * 0.1, y = h + 0.01, tip = 0.11 + q() * 0.03;
    m.sway = 0.5; m.prism([fx, 0, fz], 0.018, 0.014, h, 4, '#6d8a47');
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + i, at = (r, d) => [fx + Math.cos(a + d) * r, y + (r > 0.05 ? 0.025 : 0), fz + Math.sin(a + d) * r]; // a broad petal, edges lifted into a shallow cup
      m.quad(at(0.025, -0.4), at(tip, -0.2), at(tip, 0.2), at(0.025, 0.4), '#fbf8ef', [fx, y - 1, fz]); }
    m.prism([fx, y, fz], 0.04, 0, 0.035, 5, '#f2c230');
  }
  m.sway = 0;
}
function flowers(m, x, z, col, seed) { if (SNOW) { m.blob([x, 0.02, z], 0.7, WHITE2, `drift${seed}`, { sy: 0.22, jit: 0.25 }); return; } if (BLOOM === 'hydrangea') return hydrangeas(m, x, z, seed); if (BLOOM === 'daisy') return daisies(m, x, z, seed); const q = rng(seed); for (let i = 0; i < 14; i++) { const fx = x + (q() - 0.5) * 1.5, fz = z + (q() - 0.5) * 1.5; m.sway = 0.5; m.prism([fx, 0, fz], 0.025, 0.02, 0.2 + q() * 0.1, 4, '#6d8a47'); m.blob([fx, 0.28, fz], 0.075, i % 4 ? col : '#fdf6e3', `${seed}${i}`); } m.sway = 0; }
function tuft(m, x, z, seed) { if (SNOW && seed.length % 3) return; const q = rng(seed); m.sway = 0.6; for (let i = 0; i < 4; i++) m.prism([x + (q() - 0.5) * 0.2, 0, z + (q() - 0.5) * 0.2], 0.05, 0, 0.18 + q() * 0.14, 3, '#7f9a55', { lean: [(q() - 0.5) * 0.12, (q() - 0.5) * 0.12] }); m.sway = 0; }
function lamp(m, x, z) { m.prism([x, 0, z], 0.07, 0.06, 1.15, 6, '#3f463c'); m.box([x, 1.15, z], 0.3, 0.26, 0.3, '#ffe7a8'); m.prism([x, 1.41, z], 0.27, 0, 0.2, 4, '#3f463c', { spin: Math.PI / 4 }); }
function bench(m, x, z, r) { m.at(x, 0, z, r); m.box([0, 0.32, 0], 1.3, 0.1, 0.42, '#b5835a'); m.box([0, 0.55, -0.2], 1.3, 0.3, 0.07, '#b5835a'); for (const a of [-0.55, 0.55]) m.box([a, 0, 0], 0.1, 0.32, 0.34, '#6f4d35'); m.end(); }
// the whiteboard you leave each other messages on, under a little roof
function whiteboard(m, x, z, r) {
  m.at(x, 0, z, r);
  for (const a of [-1.85, 1.85]) { m.box([a, 0, 0], 0.2, 3.2, 0.2, '#8a5c3d'); m.box([a, 0, 0], 0.32, 0.14, 1.1, '#6f4d35'); }
  m.box([0, 0.8, 0], 3.6, 2.3, 0.14, '#b5835a'); m.box([0, 0.92, 0.06], 3.32, 2.06, 0.08, '#fbfcfb');
  for (const [lx, ly, w, col] of [[-0.85, 2.62, 1.2, '#4f7fb0'], [-0.95, 2.4, 1.0, '#4f7fb0'], [-0.75, 2.18, 1.4, '#4f7fb0'], [0.75, 1.3, 1.2, '#c9523f'], [0.65, 1.1, 1.0, '#c9523f']]) m.box([lx, ly, 0.105], w, 0.06, 0.02, col); // writing
  for (const [nx, ny, col] of [[0.45, 2.1, '#ffe27a'], [1.15, 2.2, '#a9d8f0'], [-1.1, 1.15, '#ffc7ba'], [-0.4, 1.25, '#c7efc1']]) { m.box([nx, ny, 0.12], 0.54, 0.54, 0.03, col); m.blob([nx, ny + 0.46, 0.15], 0.05, '#c9523f', `pin${nx}`); } // notes
  m.box([0, 0.74, 0.2], 2.5, 0.07, 0.28, '#8a5c3d');
  [['#4f7fb0', -0.6], ['#c9523f', -0.1], ['#6f8f55', 0.4]].forEach(([col, px]) => m.box([px, 0.81, 0.22], 0.36, 0.08, 0.08, col)); m.box([0.95, 0.81, 0.22], 0.34, 0.12, 0.16, '#5b6660'); // pens and a rubber
  m.roof([0, 3.2, 0], 4.5, 0.6, 1.25, SNOW ? WHITE : '#c97352', '#ece3ca');
  m.end();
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
const SPOT = { tree: [0, 0], board: [-6.6, -5.2], yard: [6.3, -5.6], box: [6.7, 2.4], mail: [3.3, 7.2], pond: [-6.6, 3.4] };
const GIFT = [4.4, 7.65]; // where the delivered gift lands, beside the mailbox
const BLOSSOM = ['#f4a9bd', '#fbdde4', '#f7c3cf']; // the tree's flowers; the gift's ribbon is tied in the same pink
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
  spoke([-3.1, -2.9], SPOT.board, 0.74); spoke([3, -3], SPOT.yard, 0.45);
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
// ---------------------------------------------------------------- the travel island
// A small island off the front path, joined by floating stepping stones. Its own frame turns so that
// the stones arrive at its -z side; the globe spins by itself (drawn apart from the rest, see globe below).
const TRAVEL = (() => { const a = 0.56, d = 17.6, x = Math.sin(a) * d, z = Math.cos(a) * d, y = -0.3, rot = Math.atan2(x, z); return { x, y, z, rot, a, r: 3.0, c: Math.cos(rot), s: Math.sin(rot), land: [Math.sin(a) * (R - 0.55), Math.cos(a) * (R - 0.55)] }; })();
const travelPoint = ([x, y, z]) => [TRAVEL.x + x * TRAVEL.c + z * TRAVEL.s, TRAVEL.y + y, TRAVEL.z - x * TRAVEL.s + z * TRAVEL.c];
const TILT = 23.4 * Math.PI / 180, AXIS = [Math.sin(TILT), Math.cos(TILT), 0]; // the Earth's tilt, leaning towards the island's +x
const GLOBE = { at: [0, 1.12, 0.15], r: 0.42, ring: 0.5 };
// A floating piece of land in the main island's style (grass, a sandy rim, a shallow cone of earth), top at y = 0.
function islet(m, r, depth, seed, { n = 24, top = '#a6ba7f', side = '#8ea365', rim = '#d4b98c' } = {}) {
  const k = Math.max(0.3, Math.min(1, (r / R) * 1.6)), q = rng(seed), mid = [0, -depth * 0.3, 0];
  m.prism([0, -0.5 * k, 0], r, r, 0.5 * k, n, side, { top }); m.prism([0, -0.72 * k, 0], r * 0.985, r * 0.99, 0.22 * k, n, rim);
  const sy = depth / 8.2, levels = [[-0.6, 0.978], [-2.3, 0.955], [-4.0, 0.84], [-5.55, 0.66], [-6.8, 0.45], [-7.7, 0.23]];
  const rings = levels.map(([y, f], l) => Array.from({ length: n }, (_, i) => { const a = ((i + (l % 2) / 2) / n) * Math.PI * 2, out = l ? 1 + (q() - 0.5) * 0.12 : 1, dy = l ? (q() - 0.5) * 0.5 * sy : 0;
    return [Math.cos(a) * r * f * out, (l ? y * sy : -0.66 * k) + dy, Math.sin(a) * r * f * out]; }));
  const shades = [['#ad7b52', '#a8764f'], ['#a2714b', '#9d6d49'], ['#976846', '#926443'], ['#8c6040', '#875c3e'], ['#815a3d', '#7c563b'], ['#76523a', '#715038']];
  for (let l = 0; l < rings.length - 1; l++) for (let i = 0; i < n; i++) { const hi = rings[l], lo = rings[l + 1], j = (i + 1) % n, [c, d] = shades[l];
    if (l % 2) { m.tri(lo[i], lo[j], hi[i], c, mid); m.tri(hi[i], hi[j], lo[j], d, mid); } else { m.tri(hi[i], hi[j], lo[i], c, mid); m.tri(lo[i], lo[j], hi[j], d, mid); } }
  const last = rings[rings.length - 1], tip = [r * 0.03, -8.2 * sy, -r * 0.02];
  for (let i = 0; i < n; i++) m.tri(last[i], last[(i + 1) % n], tip, shades[5][i % 2], mid);
}
// a wooden board with a pointed end, pointing along +x from the post
function arrowBoard(m, y, rot, len, col) {
  m.at(0, y, 0, rot); m.box([0.08 + len / 2, 0, 0], len, 0.2, 0.07, col);
  const e = 0.08 + len, f = (z) => [[e, 0, z], [e, 0.2, z], [e + 0.16, 0.1, z]];
  const [a, b] = [f(0.035), f(-0.035)], mid = [e, 0.1, 0];
  m.tri(a[0], a[1], a[2], col, mid); m.tri(b[0], b[2], b[1], col, mid); m.quad(a[1], b[1], b[2], a[2], col, mid); m.quad(a[0], a[2], b[2], b[0], col, mid);
  m.end();
}
function travelIsland(m) {
  m.at(TRAVEL.x, TRAVEL.y, TRAVEL.z, TRAVEL.rot);
  islet(m, TRAVEL.r, 3.4, 'travel', { top: SNOW ? '#eef2f1' : '#a6ba7f', side: SNOW ? '#dfe6e6' : '#8ea365' });
  const q = rng('travel-top');
  for (let i = 0; i < 6; i++) { const a = q() * Math.PI * 2, d = Math.sqrt(q()) * TRAVEL.r * 0.75; m.prism([Math.cos(a) * d, 0.001 + i * 0.0001, Math.sin(a) * d], 0.4 + q() * 0.5, 0.4, 0.004, 6, SNOW ? (i % 2 ? '#f7f9f9' : '#e3eaeb') : i % 2 ? '#a1b678' : '#b0c386', { spin: q() }); }
  stones(m, line([0, -2.95], [0, -0.85], 0.62), 'travel-path');
  // the globe's stand: a turned wooden foot under the south pole, and a brass half ring from pole to pole
  const G = GLOBE.at, rr = GLOBE.ring, S = V.sub(G, AXIS.map((v) => v * rr)), N = V.add(G, AXIS.map((v) => v * rr)), side = [-Math.cos(TILT), Math.sin(TILT), 0];
  m.prism([S[0], 0, S[2]], 0.36, 0.32, 0.08, 10, '#8a6446', { top: '#94704f' }); m.prism([S[0], 0.08, S[2]], 0.2, 0.15, 0.07, 10, '#94704f');
  m.prism([S[0], 0.15, S[2]], 0.055, 0.045, S[1] - 0.17, 8, '#8a6446'); m.blob([S[0], 0.36, S[2]], 0.075, '#94704f', 'g-bead', { sub: 1, jit: 0.02 });
  m.prism([S[0], S[1] - 0.06, S[2]], 0.05, 0.06, 0.05, 8, '#b8933f');
  const arc = Array.from({ length: 17 }, (_, i) => { const p = (i / 16) * Math.PI; return [G[0] + rr * (AXIS[0] * Math.cos(p) + side[0] * Math.sin(p)), G[1] + rr * (AXIS[1] * Math.cos(p) + side[1] * Math.sin(p)), G[2]]; });
  m.tube(arc, 0.024, '#c9a548', 6);
  for (const p of [S, N]) m.blob(p, 0.04, '#a8873a', `pin${p[1]}`, { jit: 0, sub: 1 });
  // a little desk with a paper map and a pen, and a stool
  m.at(1.6, 0, 0.55, -0.42);
  m.box([0, 0.64, 0], 1.12, 0.07, 0.62, '#b5835a'); for (const [a, b] of [[-0.48, -0.23], [0.48, -0.23], [-0.48, 0.23], [0.48, 0.23]]) m.box([a, 0, b], 0.07, 0.64, 0.07, '#6f4d35');
  m.box([0, 0.5, -0.2], 0.95, 0.04, 0.04, '#6f4d35');
  m.at(-0.06, 0.71, -0.02, 0.1); m.box([0, 0, 0], 0.66, 0.012, 0.44, '#f6efd9'); // the paper map, with a few lands and a dotted route
  for (const [x, z, s, c] of [[-0.18, -0.08, 0.1, '#b4c784'], [-0.05, 0.1, 0.07, '#b4c784'], [0.16, -0.05, 0.09, '#b4c784'], [0.2, 0.12, 0.05, '#b4c784'], [-0.22, 0.12, 0.05, '#9fc6d1']]) m.prism([x, 0.012, z], s, s * 0.9, 0.004, 6, c, { spin: x * 9 });
  for (let i = 0; i < 6; i++) m.box([-0.17 + i * 0.065, 0.017, -0.06 + Math.sin(i * 0.9) * 0.05], 0.025, 0.004, 0.025, '#d96c5b');
  m.end();
  m.tube([[0.3, 0.74, 0.12], [0.45, 0.74, -0.02]], 0.016, '#2f3b4a', 6); m.tube([[0.45, 0.74, -0.02], [0.48, 0.74, -0.05]], 0.012, '#c9a548', 5);
  m.at(0.12, 0, 0.62); m.prism([0, 0.4, 0], 0.22, 0.22, 0.06, 10, '#b5835a', { top: '#c08f63' });
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.3; m.prism([Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15], 0.03, 0.03, 0.4, 5, '#6f4d35', { lean: [-Math.cos(a) * 0.05, -Math.sin(a) * 0.05] }); }
  m.end();
  m.end();
  // a signpost where the stones arrive, and a lamp
  m.at(-1.2, 0, -1.95, 0.3); m.box([0, 0, 0], 0.13, 1.35, 0.13, '#8a6446'); m.blob([0, 1.38, 0], 0.08, '#8a6446', 'sp-top', { jit: 0.05 });
  arrowBoard(m, 1.08, 0.2, 0.62, '#c79a6b'); arrowBoard(m, 0.82, Math.PI + 0.5, 0.55, '#d4ab7d'); arrowBoard(m, 0.56, -1.2, 0.5, '#b88a5c');
  m.end();
  lamp(m, 1.1, -2.05);
  for (const [x, z, col, seed] of [[-1.85, 0.75, '#f19db3', 'tf1'], [-0.6, 2.15, '#f6c453', 'tf2'], [2.2, -0.9, '#b79be0', 'tf3']]) flowers(m, x, z, col, seed);
  for (let i = 0; i < 34; i++) { const a = q() * Math.PI * 2, d = 0.6 + Math.sqrt(q()) * (TRAVEL.r * 0.88 - 0.6), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.hypot(x - 1.4, z - 0.6) > 1.0 && Math.abs(x) > 0.45 && Math.hypot(x, z - 0.15) > 0.7) tuft(m, x, z, `tt${i}`); }
  m.blob([-2.4, 0.12, -0.8], 0.24, '#bdb49d', 'trk1', { sy: 0.7, jit: 0.3 }); m.blob([2.5, 0.1, 1.2], 0.2, '#c6bea8', 'trk2', { sy: 0.7, jit: 0.3 });
  m.end();
  // floating stepping stones from the end of the front path out to the island
  const from = [Math.sin(TRAVEL.a) * (R + 0.2), Math.cos(TRAVEL.a) * (R + 0.2)], to = travelPoint([0, 0, -TRAVEL.r - 0.15]), sq = rng('steps');
  for (let i = 0; i < 3; i++) {
    const t = (i + 0.5) / 3, x = from[0] + (to[0] - from[0]) * t, z = from[1] + (to[2] - from[1]) * t, y = -0.08 - t * 0.2 + Math.sin(i * 2.1) * 0.06;
    m.at(x, y, z, sq() * 3); islet(m, 0.4 + sq() * 0.06, 0.95, `step${i}`, { n: 7, top: SNOW ? WHITE : '#f0e8d0', side: '#e3d9bc', rim: '#cfc3a4' }); m.end();
  }
}
function buildScene({ yard = [], winter = false, season = 'default', bloom = 'current' } = {}) {
  SNOW = winter; SEASON = winter ? 'winter' : season; leafN = 0; BLOOM = bloom;
  const m = new Mesh();
  ground(m);
  // the ring path round the tree, and paths out to each place
  const ring = Array.from({ length: 34 }, (_, i) => { const a = (i / 34) * Math.PI * 2; return [Math.cos(a) * 4.2, Math.sin(a) * 4.2]; });
  stones(m, ring, 'ring');
  stones(m, line([0, 4.7], [0, 11.4]), 'front');
  stones(m, line([0.75, 9.75], TRAVEL.land, 0.7).map(([x, z], i, a) => [x, z - Math.sin((i / a.length) * Math.PI) * 0.35]), 'to-travel'); // a branch off the front path to the floating stones
  travelIsland(m);
  for (const [k, from] of [['board', [-3.1, -2.9]], ['yard', [3, -3]], ['mail', [1, 5.4]], ['pond', [-3.8, 1.9]]]) {
    const to = SPOT[k], t = k === 'pond' ? 0.68 : 0.78; stones(m, line(from, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]), k);
  }
  whiteboard(m, SPOT.board[0], SPOT.board[1], 0.7);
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
  // where the mystery box's pavilion stood: lawn, a bush and two clumps of flowers
  flowers(m, 6.5, 2.0, '#f6c453', 'was-box1'); flowers(m, 7.7, 3.5, '#b79be0', 'was-box2'); bush(m, 6.1, 3.3, 0.9);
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
    if (Math.hypot(x - TRAVEL.land[0], z - TRAVEL.land[1]) < 2.4) continue; // where the stepping stones start
    if (i % 5 === 0) leafTree(m, x, z, 0.85 + q() * 0.35, 'blossom'); else if (i % 3 === 0) leafTree(m, x, z, 0.75 + q() * 0.45, 'green'); else pine(m, x, z, 0.75 + q() * 0.55);
  }
  leafTree(m, -9.2, -0.8, 1, 'green'); leafTree(m, 8.9, 5.2, 0.9, 'blossom'); pine(m, -3.2, -8.4, 1); leafTree(m, -0.6, -8.8, 1.1, 'blossom'); leafTree(m, 8.6, -0.6, 0.8, 'green'); pine(m, -8.4, 6.2, 0.9);
  const colours = ['#f6c453', '#f19db3', '#b79be0', '#f4f0de', '#ef7f6b'];
  [[-4.4, -6.9], [-1.6, -6], [2, -7.4], [-8.2, -2.8], [-4.6, 7.6], [-6.9, 6], [5.6, 6.2], [7.9, 6.2], [8.8, 2], [3.1, 11.2], [-9.4, 1.8], [-3.2, 9.6], [2.4, -5], [-5.7, 0.2]].forEach(([x, z], i) => flowers(m, x, z, colours[i % 5], `fl${i}`));
  for (const [x, z, s] of [[-5, -2.6, 1], [-8.6, -5.4, 1.2], [1.6, -6.4, 0.9], [-2, 7.2, 0.8], [4.8, 8.6, 1.1], [9.6, -2.6, 1], [-7.6, 0.6, 0.8], [6.1, 5.1, 0.7]]) bush(m, x, z, s);
  for (let i = 0; i < 340; i++) { const a = q() * Math.PI * 2, d = Math.sqrt(q()) * R * 0.95, x = Math.cos(a) * d, z = Math.sin(a) * d; if (Math.abs(d - 4.2) > 0.55 && Math.hypot(x - SPOT.pond[0], z - SPOT.pond[1]) > 2.1 && Math.hypot(x - GIFT[0], z - GIFT[1]) > 0.6 && Math.hypot(x - SPOT.board[0], z - SPOT.board[1]) > 2.4) tuft(m, x, z, `t${i}`); }
  for (const [x, z, r] of [[-9, 3.8, 0.4], [3.6, -9, 0.5], [9.8, 3.8, 0.35], [-4.5, 5.4, 0.28]]) m.blob([x, r * 0.5, z], r, '#bdb49d', `rk${x}`, { sy: 0.7, jit: 0.3 });
  if (SNOW) snowman(m, -4.5, 7.1);
  // the raised bed the tree grows in
  m.prism([0, 0, 0], 2.05, 1.95, 0.34, 18, '#d9cfb4', { top: '#e6dcc2' }); m.prism([0, 0.34, 0], 1.66, 1.66, 0.03, 18, SNOW ? '#eef2f1' : '#9db574', { top: SNOW ? '#eef2f1' : '#9db574' });
  if (!SNOW) { flowers(m, -0.8, 0.5, '#f19db3', 'bed1'); flowers(m, 0.8, -0.5, '#f6c453', 'bed2'); flowers(m, 0.4, 0.8, '#b79be0', 'bed3'); }
  SNOW = false; SEASON = 'default'; BLOOM = 'current';
  return m;
}
// the tree itself, at any stage from seed (0) to fruit (7)
function fullTreeBody(m, x, z, stage, { wilt = false, withered = false, hero = false, fruit = '#d9483b', seed = 'tree', s = 1, y = 0 } = {}) {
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
    if (stage === 5 || stage === 6) surface(stage === 5 ? 95 : 55, (p, i) => m.blob(p, 0.1 + q() * 0.05, BLOSSOM[i % 3], `bl${i}`));
    if (stage === 6) surface(22, (p, i) => m.blob(p, 0.14, '#c3d46a', `bud${i}`, { jit: 0.05 }));
    if (stage === 7) surface(34, (p, i) => { m.blob(p, 0.21, fruit, `fr${i}`, { jit: 0.03, sub: 1 }); m.prism([p[0], p[1] + 0.18, p[2]], 0.02, 0.02, 0.1, 4, '#6f4d35'); });
    m.sway = 0;
    if (wilt) for (let i = 0; i < 16; i++) m.blob([(q() - 0.5) * 3.4, 0.05, (q() - 0.5) * 3.4], 0.13, DRY[i % 4], `fall${i}`, { sy: 0.22 });
  }
  m.end();
}
// ---------------------------------------------------------------- the gift delivery (when the tree is fully grown)
// A little biplane flies half way round the island and drops a gift on a parachute beside the mailbox.
// These are drawn with a model matrix (they turn, bank and swing), facing +z, with their origin where they pivot.
function loft(m, sections, col, n = 10) { // a rounded body along z: [z, radius, y]
  const rings = sections.map(([z, r, y = 0]) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * r, y + Math.sin(a) * r * 0.92, z]; }));
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, [z0, , y0] = sections[k], [z1, , y1] = sections[k + 1]; m.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i], col, [0, ((y0 || 0) + (y1 || 0)) / 2, (z0 + z1) / 2]); }
  const cap = (ring, [z, , y = 0], dz) => { for (let i = 0; i < n; i++) m.tri(ring[i], ring[(i + 1) % n], [0, y, z + dz], col, [0, y, z - dz * 4]); };
  cap(rings[0], sections[0], -0.04); cap(rings[rings.length - 1], sections[sections.length - 1], 0.04);
}
function planeMesh() {
  const m = new Mesh(), body = '#f3c85a', wing = '#e9775f', wood = '#6f4d35', dark = '#3f463c';
  loft(m, [[-1.02, 0.05, 0.14], [-0.62, 0.15, 0.06], [-0.1, 0.27], [0.42, 0.3], [0.72, 0.28]], body);
  m.tube([[0, 0, 0.7], [0, 0, 0.86]], 0.29, dark, 12); // the round nose
  m.box([0, 0.5, -0.12], 2.7, 0.07, 0.58, wing); m.box([0, -0.25, -0.02], 2.35, 0.07, 0.52, wing); // two wings
  for (const x of [-0.95, 0.95]) for (const z of [-0.3, 0.12]) m.box([x, -0.18, z], 0.05, 0.69, 0.05, wood); // struts between them
  for (const x of [-0.17, 0.17]) m.box([x, 0.22, 0.05], 0.04, 0.3, 0.04, wood);
  m.box([0, 0.1, -0.95], 1.0, 0.05, 0.3, wing); m.box([0, 0.12, -1.0], 0.05, 0.42, 0.3, wing); // the tail
  for (const x of [-0.26, 0.26]) { m.tube([[x * 0.6, -0.2, 0.32], [x, -0.48, 0.38]], 0.025, wood, 5); m.blob([x, -0.5, 0.38], 0.12, dark, `wheel${x}`, { sy: 1, jit: 0, sub: 1, fixed: true }); }
  // the courier: blue jacket, red scarf, leather cap and goggles, sitting behind a little windscreen
  m.box([0, 0.24, -0.1], 0.3, 0.14, 0.02, '#cfe6ec');
  m.blob([0, 0.26, -0.36], 0.17, '#4a63b8', 'cbody', { sy: 0.9, jit: 0.04, fixed: true });
  m.blob([0, 0.36, -0.33], 0.13, '#d96c5b', 'scarf', { sy: 0.45, jit: 0.05, fixed: true }); m.tube([[0.05, 0.36, -0.42], [0.14, 0.4, -0.62], [0.2, 0.37, -0.74]], 0.035, '#d96c5b', 5);
  m.blob([0, 0.52, -0.33], 0.15, '#f1c9a2', 'chead', { jit: 0.03, sub: 1, fixed: true }); m.blob([0, 0.58, -0.36], 0.155, '#8a5c3d', 'ccap', { sy: 0.72, jit: 0.04, sub: 1, fixed: true });
  for (const x of [-0.06, 0.06]) m.blob([x, 0.56, -0.2], 0.045, '#9cc3c4', `gog${x}`, { jit: 0, fixed: true });
  return m;
}
function propMesh() { const m = new Mesh(); m.blob([0, 0, 0.05], 0.08, '#c9a548', 'hub', { jit: 0, sub: 1, fixed: true }); for (const d of [1, -1]) m.box([0, d > 0 ? 0 : -0.56, 0], 0.11, 0.56, 0.03, '#8a6446'); return m; }
function giftMesh() { // base at y = 0
  const m = new Mesh(), paper = '#f6e9c4', [ribbon, , bow] = BLOSSOM;
  m.box([0, 0, 0], 0.56, 0.5, 0.56, paper, paper); m.box([0, 0, 0], 0.13, 0.505, 0.575, ribbon); m.box([0, 0, 0], 0.575, 0.505, 0.13, ribbon);
  for (const x of [-0.12, 0.12]) m.blob([x, 0.58, 0], 0.12, bow, `bow${x}`, { sy: 0.6, jit: 0.06 });
  m.blob([0, 0.55, 0], 0.055, ribbon, 'knot', { jit: 0 });
  return m;
}
const CHUTE = 1.75; // height of the canopy's middle above the gift's base, in the gift's own space (where it swings from)
function chuteMesh() {
  const m = new Mesh(), n = 12, rr = 0.88, top = CHUTE + 0.42, rim = CHUTE - 0.1;
  const at = (i, k) => { const a = (i / n) * Math.PI * 2, f = Math.cos((k / 3) * Math.PI / 2), r = rr * (k ? f : 1); return [Math.cos(a) * r, k === 3 ? top : rim + (top - rim) * Math.sin((k / 3) * Math.PI / 2), Math.sin(a) * r]; };
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const col = i % 2 ? '#fbf4e4' : BLOSSOM[0], [a, b, c, d] = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)];
    m.quad(a, b, c, d, col, [0, rim - 0.6, 0]); m.quad(a, d, c, b, i % 2 ? '#efe4cf' : '#e895aa', [0, top + 3, 0]); } // outside and inside
  for (const [x, z] of [[0.26, 0.26], [-0.26, 0.26], [-0.26, -0.26], [0.26, -0.26]]) { const a = Math.atan2(z, x); m.tube([[x, 0.5, z], [Math.cos(a) * rr * 0.97, rim, Math.sin(a) * rr * 0.97]], 0.012, '#f6efe0', 4); }
  return m;
}
function sparkMesh() { // a little four-pointed star, seen from either side
  const m = new Mesh(), c = '#ffd84a';
  for (const [u, v] of [[[1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0]]]) {
    const p = (a, b) => [u[0] * a, b, u[2] * a], O = [0, 0, 0];
    for (const [a, b] of [[[0, 0.2], [0.06, 0]], [[0.06, 0], [0, -0.2]], [[0, -0.2], [-0.06, 0]], [[-0.06, 0], [0, 0.2]]]) { m.tri(O, p(...a), p(...b), c, [v[0], 0, v[2]]); m.tri(O, p(...b), p(...a), c, [-v[0], 0, -v[2]]); }
  }
  return m;
}
function cloudMesh(seed, s) { const m = new Mesh(); if (DREAMY) m.sway = -1; [[0, 0, 0, 0.9], [0.9, -0.12, 0.1, 0.65], [-0.85, -0.15, -0.05, 0.6], [0.2, 0.35, -0.15, 0.6], [-0.35, 0.2, 0.3, 0.5]].forEach(([x, y, z, r], i) => m.blob([x * s, y * s, z * s], r * s, '#fbf6e6', `${seed}${i}`, { sy: 0.72, sub: i === 0 ? 1 : 0, jit: 0.1 })); m.sway = 0; return m; }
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
// ---------------------------------------------------------------- the Dreamy look (Faceted above is unchanged)
// Same light and colours (at noon), smooth normals, a soft rim of light, undersides softening into the sky; then a
// glow on the brightest parts, added as a last pass. The sky itself is painted behind the page (see SKIES). Colours leave premultiplied, so the page's
// sky shows through wherever the clouds melt away.
const SOFT_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aCol; layout(location=3) in float aSway;
uniform mat4 uVP, uLight; uniform vec3 uOffset; uniform float uTime, uYaw;
out vec3 vNor, vCol, vWorld; out vec4 vShadow; out float vCloud;
vec3 turn(vec3 v) { float c = cos(uYaw), s = sin(uYaw); return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
void main() {
  vec3 p = turn(aPos) + uOffset; float sw = max(aSway, 0.0);
  p.x += sin(uTime * 1.4 + aPos.z * 0.8 + aPos.y) * sw * 0.05;
  p.z += cos(uTime * 1.1 + aPos.x * 0.7) * sw * 0.035;
  vCloud = aSway < 0.0 ? 1.0 : 0.0;
  if (aSway < 0.0) p.y += sin(uTime * 0.3 + aPos.x * 0.12 + aPos.z * 0.09) * 0.1; // clouds breathe a little
  vNor = turn(aNor); vCol = aCol; vWorld = p; vShadow = uLight * vec4(p, 1.0); gl_Position = uVP * vec4(p, 1.0);
}`;
const SOFT_FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vNor, vCol, vWorld; in vec4 vShadow; in float vCloud;
uniform sampler2DShadow uShadow; uniform vec3 uDir, uEye, uAmbLo, uAmbHi, uSunCol, uCloudHi, uCloudLo, uFog; uniform vec2 uRes; uniform float uNight; uniform int uTaps;
out vec4 o;
bool near(vec3 a, vec3 b) { return all(lessThan(abs(a - b), vec3(0.012))); }
void main() {
  vec3 n = normalize(vNor), s = vShadow.xyz / vShadow.w * 0.5 + 0.5;
  float lit = 1.0;
  if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0 && s.z < 1.0) {
    float sum = 0.0, count = 0.0;
    for (int x = -uTaps; x <= uTaps; x++) for (int y = -uTaps; y <= uTaps; y++) { sum += texture(uShadow, vec3(s.xy + vec2(x, y) * (3.0 / float(uTaps)) / 2048.0, s.z - 0.0018)); count += 1.0; }
    lit = sum / count;
  }
  float sun = max(dot(n, uDir), 0.0) * lit, up = n.y * 0.5 + 0.5, a = 1.0;
  vec3 col;
  if (vCloud > 0.5) { // clouds: bright and soft, tinted by the hour
    float l = 0.6 + 0.36 * up + 0.24 * sun;
    col = mix(uCloudLo, uCloudHi, smoothstep(0.62, 1.08, l)) * min(l + 0.1, 1.06);
    vec2 uv = gl_FragCoord.xy / uRes, e = min(uv, 1.0 - uv) * vec2(uRes.x / uRes.y, 1.0); // melt at the picture's edges
    a = smoothstep(0.0, 0.16, e.x) * smoothstep(0.0, 0.18, uv.y) * smoothstep(0.0, 0.06, 1.0 - uv.y);
  } else {
    col = vCol * (mix(uAmbLo, uAmbHi, up) + uSunCol * sun); // at noon these are exactly the Faceted lights
    float rim = pow(1.0 - max(dot(n, normalize(uEye - vWorld)), 0.0), 3.0);
    col += mix(vec3(1.0, 0.96, 0.92), uCloudHi, uNight) * rim * 0.16;
    if (near(vCol, vec3(1.0, 0.906, 0.659))) col = mix(col, vec3(1.3, 1.12, 0.78), uNight); // lamps light up at night
    float under = 1.0 - smoothstep(-7.5, -0.9, vWorld.y); // the undersides soften into the sky and melt away at the tip
    col = mix(col, uFog * (0.88 + 0.12 * up), under * 0.6);
    a = smoothstep(-8.4, -4.2, vWorld.y);
  }
  o = vec4(col * a, a);
}`;
const QUAD_VS = `#version 300 es
out vec2 vUv; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const BRIGHT_FS = `#version 300 es
precision highp float; uniform sampler2D uTex; in vec2 vUv; out vec4 o;
void main() {
  vec2 px = 1.0 / vec2(textureSize(uTex, 0));
  vec4 c = 0.25 * (texture(uTex, vUv + px * vec2(-1.5, -1.5)) + texture(uTex, vUv + px * vec2(1.5, -1.5)) + texture(uTex, vUv + px * vec2(-1.5, 1.5)) + texture(uTex, vUv + px * vec2(1.5, 1.5)));
  float k = smoothstep(0.8, 1.05, max(c.r, max(c.g, c.b)));
  o = c * k;
}`;
const BLUR_FS = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec2 uStep; in vec2 vUv; out vec4 o;
void main() {
  vec2 d = uStep / vec2(textureSize(uTex, 0));
  o = texture(uTex, vUv) * 0.227;
  o += (texture(uTex, vUv + d) + texture(uTex, vUv - d)) * 0.1945 + (texture(uTex, vUv + d * 2.0) + texture(uTex, vUv - d * 2.0)) * 0.1216;
  o += (texture(uTex, vUv + d * 3.0) + texture(uTex, vUv - d * 3.0)) * 0.054 + (texture(uTex, vUv + d * 4.0) + texture(uTex, vUv - d * 4.0)) * 0.0162;
}`;
const COMP_FS = `#version 300 es
precision highp float; uniform sampler2D uTex, uBloom; in vec2 vUv; out vec4 o;
void main() {
  vec4 c = texture(uTex, vUv), b = texture(uBloom, vUv) * 0.75;
  float ba = clamp(max(b.r, max(b.g, b.b)), 0.0, 1.0);
  o = vec4(c.rgb + b.rgb - c.rgb * b.rgb, c.a + ba - c.a * ba); // the glow, screened on: brighter, never past white
}`;
// The same two vertex shaders with a model matrix instead of a turn and an offset: for things that bank and swing.
const withModel = (vs) => { const out = vs.replace('uniform mat4 uVP, uLight;', 'uniform mat4 uVP, uLight, uModel;').replace('vec3 p = turn(aPos) + uOffset;', 'vec3 p = (uModel * vec4(aPos, 1.0)).xyz;').replace('vNor = turn(aNor);', 'vNor = mat3(uModel) * aNor;');
  if ((out.match(/uModel/g) || []).length !== 3) throw new Error('withModel: shader changed'); return out; };
const MVS = withModel(VS), MSOFT_VS = withModel(SOFT_VS);
// The globe on the travel island: a sphere that turns about its tilted axis, its continents read from a map picture
// (equirectangular, north at the top). Lit exactly like everything else.
const GVS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
uniform mat4 uVP, uLight, uModel;
out vec3 vNor, vObj; out vec4 vShadow;
void main() { vec4 p = uModel * vec4(aPos, 1.0); vObj = aPos; vNor = mat3(uModel) * aNor; vShadow = uLight * p; gl_Position = uVP * p; }`;
const GFS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vNor, vObj; in vec4 vShadow; uniform sampler2DShadow uShadow; uniform sampler2D uLand; uniform vec3 uDir, uTint; uniform int uTaps;
out vec4 o;
void main() {
  vec3 d = normalize(vObj);
  vec2 uv = vec2(atan(-d.z, d.x) / 6.2831853 + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.1415927), uv2 = vec2(fract(uv.x + 0.5), uv.y);
  vec2 gx = dFdx(uv), gy = dFdy(uv), gx2 = dFdx(uv2), gy2 = dFdy(uv2);
  if (abs(gx.x) + abs(gy.x) > abs(gx2.x) + abs(gy2.x)) { gx = gx2; gy = gy2; } // no seam where the map's edges meet
  vec3 col = textureGrad(uLand, uv, gx, gy).rgb;
  vec3 n = normalize(vNor), s = vShadow.xyz / vShadow.w * 0.5 + 0.5;
  float lit = 1.0;
  if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0 && s.z < 1.0) {
    float sum = 0.0, count = 0.0;
    for (int x = -uTaps; x <= uTaps; x++) for (int y = -uTaps; y <= uTaps; y++) { sum += texture(uShadow, vec3(s.xy + vec2(x, y) * (2.2 / float(uTaps)) / 2048.0, s.z - 0.0018)); count += 1.0; }
    lit = sum / count;
  }
  vec3 hemi = mix(vec3(0.50, 0.47, 0.42), vec3(0.66, 0.70, 0.70), n.y * 0.5 + 0.5);
  o = vec4(col * (hemi + vec3(0.46, 0.41, 0.29) * max(dot(n, uDir), 0.0) * lit) * uTint, 1.0);
}`;
// The globe's map picture: sea, a faint grid, land, and ice at the poles. Coastlines from WorldMap (world-110m.js) if it's there.
function landPicture() {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), at = (lon, lat) => [(lon + 180) / 360 * W, (90 - lat) / 180 * H];
  x.fillStyle = '#7fb3cf'; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#8fc0d8'; x.lineWidth = 1.5;
  for (let lon = -180; lon < 180; lon += 30) { x.beginPath(); x.moveTo(at(lon, 0)[0], 0); x.lineTo(at(lon, 0)[0], H); x.stroke(); }
  for (let lat = -60; lat <= 60; lat += 30) { x.beginPath(); x.moveTo(0, at(0, lat)[1]); x.lineTo(W, at(0, lat)[1]); x.stroke(); }
  const land = window.WorldMap ? WorldMap.land() : [];
  for (const { rings, ice } of land) {
    x.beginPath(); for (const r of rings) r.forEach(([lon, lat], i) => { const [px, py] = at(lon, lat); i ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.fillStyle = ice ? '#f3f5ef' : '#c6d690'; x.fill('evenodd'); x.strokeStyle = ice ? '#e2e8de' : '#e9e3bf'; x.lineWidth = 1.2; x.stroke();
  }
  if (land.length) { x.fillStyle = '#eef1ea'; x.fillRect(0, at(0, -84.5)[1], W, H); } // the last bit of Antarctica, round the pole
  return c;
}
const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const tr = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const scl = (x, y, z) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
const place = ([x, y, z], k) => new Float32Array([k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1]);
const GLOBE_DAY = 48; // seconds for one turn, west to east
const SIZE = 2048, SUN = V.norm([-0.55, 0.78, 0.38]);
const lightVP = mul(ortho(16, 1, 80), lookAt([SUN[0] * 36, SUN[1] * 36, SUN[2] * 36], [0, 0, 0]));
const lightFrom = (dir) => mul(ortho(16, 1, 80), lookAt([dir[0] * 36, dir[1] * 36, dir[2] * 36], [0, 0, 0]));

// ---------------------------------------------------------------- Dreamy skies, following the time of day
// Page colours (top, middle, bottom) at key hours; in between they blend. Pastel: blue overhead, lilac, pink at
// the horizon. Sapphire: deep blue to light blue.
const SKIES = {
  pastel: [[0, '#1c2250', '#383a77', '#6a5894'], [4.5, '#26306a', '#4d4a8a', '#8f6fa6'], [6, '#7a93d2', '#c3b0de', '#ffcfc4'], [7.5, '#93b9e6', '#c9bde6', '#f8cad6'], [12, '#96c2ec', '#c8bfe8', '#f6c8d8'],
    [16.5, '#93b6e4', '#cbb9e3', '#f8c6cf'], [18.5, '#8193d0', '#d4a6cf', '#ffc2a4'], [19.5, '#545a9a', '#9a78b4', '#eba8b4'], [21, '#262c60', '#46427f', '#7a5f99'], [24, '#1c2250', '#383a77', '#6a5894']],
  sapphire: [[0, '#060d2b', '#0f2054', '#273f7c'], [4.5, '#0c1a46', '#1d3a7a', '#3f5f9e'], [6, '#27509e', '#6f9ad6', '#f0cfb6'], [7.5, '#1d57ad', '#5b9ae0', '#b9def5'], [12, '#1a4fa6', '#4f8fdc', '#a9d8f6'],
    [16.5, '#1d52a6', '#5591da', '#b5dcf4'], [18.5, '#1a3d84', '#5f78c0', '#f3b58e'], [19.5, '#12296a', '#34509a', '#8a7cb6'], [21, '#0a1640', '#162c66', '#34508e'], [24, '#060d2b', '#0f2054', '#273f7c']],
};
// The island's light at key hours: ground and sky light, the sun (or moon) colour, cloud light and shade, and how
// much of the night there is (stars, lamps). Noon is exactly the Faceted light.
const LIGHTS = [
  [0, [0.24, 0.26, 0.40], [0.36, 0.40, 0.58], [0.12, 0.14, 0.22], [0.46, 0.49, 0.68], [0.26, 0.28, 0.44], 1],
  [4.6, [0.24, 0.26, 0.40], [0.36, 0.40, 0.58], [0.12, 0.14, 0.22], [0.46, 0.49, 0.68], [0.26, 0.28, 0.44], 1],
  [5.4, [0.30, 0.28, 0.42], [0.42, 0.42, 0.60], [0.18, 0.14, 0.20], [0.70, 0.66, 0.80], [0.46, 0.44, 0.62], 0.45],
  [6.3, [0.50, 0.43, 0.45], [0.67, 0.59, 0.66], [0.62, 0.39, 0.25], [1.0, 0.88, 0.84], [0.74, 0.64, 0.78], 0],
  [7.6, [0.50, 0.45, 0.43], [0.66, 0.64, 0.66], [0.56, 0.42, 0.26], [1.0, 0.96, 0.92], [0.79, 0.78, 0.90], 0],
  [10, [0.50, 0.47, 0.42], [0.66, 0.70, 0.70], [0.46, 0.41, 0.29], [1.0, 0.985, 0.96], [0.79, 0.80, 0.92], 0],
  [15.5, [0.50, 0.47, 0.42], [0.66, 0.70, 0.70], [0.46, 0.41, 0.29], [1.0, 0.985, 0.96], [0.79, 0.80, 0.92], 0],
  [17.3, [0.50, 0.45, 0.43], [0.66, 0.64, 0.66], [0.56, 0.42, 0.26], [1.0, 0.95, 0.90], [0.79, 0.76, 0.88], 0],
  [18.5, [0.50, 0.43, 0.45], [0.67, 0.59, 0.66], [0.62, 0.39, 0.25], [1.0, 0.86, 0.82], [0.72, 0.62, 0.78], 0],
  [19.5, [0.30, 0.28, 0.42], [0.42, 0.42, 0.60], [0.18, 0.14, 0.20], [0.70, 0.66, 0.80], [0.46, 0.44, 0.62], 0.45],
  [21, [0.24, 0.26, 0.40], [0.36, 0.40, 0.58], [0.12, 0.14, 0.22], [0.46, 0.49, 0.68], [0.26, 0.28, 0.44], 1],
  [24, [0.24, 0.26, 0.40], [0.36, 0.40, 0.58], [0.12, 0.14, 0.22], [0.46, 0.49, 0.68], [0.26, 0.28, 0.44], 1],
];
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const between = (keys, h) => { let i = 0; while (i < keys.length - 2 && keys[i + 1][0] <= h) i++; const [a, b] = [keys[i], keys[i + 1]], t = (h - a[0]) / (b[0] - a[0] || 1); return [a, b, Math.max(0, Math.min(1, t))]; };
function skyAt(kind, hour) {
  const h = ((hour % 24) + 24) % 24;
  const [a, b, t] = between(SKIES[kind] || SKIES.pastel, h), page = [1, 2, 3].map((k) => lerp(rgb(a[k]), rgb(b[k]), t));
  const [la, lb, lt] = between(LIGHTS, h), L = [1, 2, 3, 4, 5].map((k) => lerp(la[k], lb[k], lt)), night = la[6] + (lb[6] - la[6]) * lt;
  // the sun crosses the sky from 6 to 18.5, the moon at night; shadows follow whichever is up
  const sd = Math.max(0, Math.min(1, (h - 5.6) / 13.3)) * Math.PI, sun = V.norm([-Math.cos(sd) * 0.85, 0.3 + 0.62 * Math.sin(sd), 0.4]);
  const md = (((h - 18.6 + 24) % 24) / 11.6) * Math.PI, moon = V.norm([-Math.cos(md) * 0.7, 0.38 + 0.5 * Math.max(0, Math.sin(md)), -0.3]);
  const dir = V.norm(lerp(sun, moon, night));
  if (kind === 'sapphire') { L[0] = [L[0][0] * 0.95, L[0][1] * 0.98, L[0][2] * 1.05]; L[1] = [L[1][0] * 0.95, L[1][1] * 0.98, L[1][2] * 1.05]; } // a touch cooler
  return { h, kind, page, ambLo: L[0], ambHi: L[1], sunCol: L[2], cloudHi: L[3], cloudLo: L[4], night, dir, fog: lerp(page[1], page[2], 0.55) };
}
// The sky behind the page: one still canvas, fixed to the window, redrawn only when the hour or the size changes.
function makeSky() {
  const c = document.createElement('canvas');
  c.className = 'g3-sky'; c.setAttribute('aria-hidden', 'true');
  Object.assign(c.style, { position: 'fixed', top: '0', left: '0', width: '100vw', height: '100lvh', zIndex: '-1', pointerEvents: 'none' });
  const x = c.getContext('2d'); let sig = '';
  const css = (v, a = 1) => `rgba(${Math.round(v[0] * 255)},${Math.round(v[1] * 255)},${Math.round(v[2] * 255)},${a})`;
  function draw(S) {
    const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(innerWidth * dpr), H = Math.round((visualViewport ? Math.max(innerHeight, visualViewport.height) : innerHeight) * dpr);
    const next = `${S.kind}|${S.h.toFixed(2)}|${W}x${H}`; if (next === sig) return; sig = next;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const [top, mid, low] = S.page, m = Math.min(W, H);
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, css(top)); g.addColorStop(0.5, css(mid)); g.addColorStop(1, css(low)); x.fillStyle = g; x.fillRect(0, 0, W, H);
    const soft = (px, py, r, col, a, k = 0) => { const gr = x.createRadialGradient(px, py, r * k, px, py, r); gr.addColorStop(0, css(col, a)); gr.addColorStop(1, css(col, 0)); x.fillStyle = gr; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill(); };
    // stars, brighter higher up
    if (S.night > 0.02) { const q = rng('stars'); for (let i = 0; i < 260; i++) { const sx = q() * W, sy = Math.pow(q(), 1.4) * H * 0.78, r = (0.5 + q() * q() * 1.4) * dpr, a = S.night * (0.35 + q() * 0.65) * (1 - sy / (H * 0.85));
      x.fillStyle = `rgba(255,252,240,${a.toFixed(3)})`; x.beginPath(); x.arc(sx, sy, r, 0, Math.PI * 2); x.fill(); if (r > 1.3 * dpr) soft(sx, sy, r * 4, [1, 0.98, 0.9], a * 0.25); } }
    // the sun: a soft round glow that rises on the left and sets on the right, low and warm at either end
    const sp = (S.h - 5.6) / 13.3;
    if (sp > 0 && sp < 1) { const sx = W * (0.1 + 0.8 * sp), sy = H * (0.5 - 0.42 * Math.sin(sp * Math.PI)), warm = 1 - Math.sin(sp * Math.PI), fade = Math.min(1, Math.sin(sp * Math.PI) * 4) * (1 - S.night);
      const col = lerp([1, 0.95, 0.78], [1, 0.74, 0.5], warm), r = m * 0.03;
      soft(sx, sy, m * 0.3, col, 0.2 * fade); soft(sx, sy, m * 0.1, col, 0.4 * fade); // a warm haze round it
      const core = x.createRadialGradient(sx, sy, 0, sx, sy, r * 1.3); // a small bright ball that fades at the rim, no hard edge
      core.addColorStop(0, `rgba(255,255,250,${fade})`); core.addColorStop(0.6, css(lerp(col, [1, 1, 0.97], 0.5), fade)); core.addColorStop(1, css(col, 0));
      x.fillStyle = core; x.beginPath(); x.arc(sx, sy, r * 1.3, 0, Math.PI * 2); x.fill(); }
    // the moon, across the night
    const mp = ((S.h - 18.6 + 24) % 24) / 11.6;
    if (S.night > 0.02 && mp < 1) { const mx = W * (0.12 + 0.76 * mp), my = H * (0.34 - 0.24 * Math.sin(mp * Math.PI)), r = m * 0.034, a = S.night;
      soft(mx, my, r * 7, [0.85, 0.88, 1], 0.22 * a); soft(mx, my, r * 2.6, [0.95, 0.95, 1], 0.28 * a);
      x.fillStyle = css([0.99, 0.97, 0.9], a); x.beginPath(); x.arc(mx, my, r, 0, Math.PI * 2); x.fill();
      for (const [dx, dy, k] of [[-0.3, -0.2, 0.28], [0.25, 0.3, 0.2], [0.35, -0.35, 0.14]]) { x.fillStyle = css([0.86, 0.85, 0.84], a * 0.55); x.beginPath(); x.arc(mx + dx * r, my + dy * r, r * k, 0, Math.PI * 2); x.fill(); } }
    // soft cloud banks, low in the sky, and a few small ones higher up; warm at sunrise and sunset, dim at night
    const warmth = Math.max(0, 1 - Math.abs(S.h - 18.4) / 1.4, 1 - Math.abs(S.h - 6.2) / 1.2);
    const lit = lerp(lerp([1, 1, 1], lerp([1, 0.88, 0.84], low, 0.25), warmth), lerp(mid, [0.78, 0.8, 0.95], 0.35), S.night), shade = lerp(lit, mid, 0.35), alpha = 0.9 - 0.55 * S.night;
    const q = rng('banks');
    for (let i = 0; i < 5; i++) { // high up: long thin wisps, not round puffs
      const cx = W * (0.06 + i * 0.21 + q() * 0.08), cy = H * (0.1 + q() * 0.26), r = m * (0.035 + q() * 0.025);
      x.save(); x.translate(cx, cy); x.scale(2.6, 1);
      for (let k = 0; k < 4; k++) soft((k - 1.5) * r * 1.1, (q() - 0.5) * r * 0.5, r * (0.7 + q() * 0.5), lit, alpha * 0.45, 0.2);
      x.restore();
    }
    for (const [y0, n, size] of [[0.68, 16, 0.11], [0.82, 18, 0.13], [0.95, 14, 0.12]]) {
      for (let i = 0; i < n; i++) { const px = (i + q() * 0.8) / n * W * 1.1 - W * 0.05, py = H * (y0 + (q() - 0.5) * 0.06), r = m * size * (0.7 + q() * 0.6);
        soft(px, py + r * 0.25, r * 1.1, shade, alpha * 0.55, 0.2); soft(px, py, r, lit, alpha * 0.8, 0.35); } }
  }
  return { el: c, draw };
}
const ICON = {
  tree: '<svg viewBox="0 0 24 24"><path d="M12 21v-6"/><path d="M12 3a5 5 0 0 0-4.6 7A3.8 3.8 0 0 0 9 17h6a3.8 3.8 0 0 0 1.6-7A5 5 0 0 0 12 3z"/></svg>',
  board: '<svg viewBox="0 0 24 24"><path d="M3 4h18v12H3z"/><path d="M7 8h7M7 12h4"/><path d="m8 16-2 5M16 16l2 5"/></svg>',
  yard: '<svg viewBox="0 0 24 24"><path d="M4 21V8l2-3 2 3v13M10 21V8l2-3 2 3v13M16 21V8l2-3 2 3v13M2 12h20M2 17h20"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M4 10h16v10H4zM3 7h18v3H3zM12 7v13"/><path d="M12 7C9 7 7.5 6 8 4.5S11 4 12 7c1-3 3.5-4 4-2.5S15 7 12 7z"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><path d="M3 6h18v12H3z"/><path d="m3 7 9 7 9-7"/></svg>',
  travel: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>',
};
const LOGO = '<svg viewBox="0 0 32 32" width="28" height="28"><path d="M16 29V15" stroke="#8a6446" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="11" r="8" fill="#7ea35a"/><circle cx="10" cy="15" r="5" fill="#6d9450"/><circle cx="22" cy="15" r="5" fill="#8db165"/><circle cx="19" cy="9" r="2.2" fill="#d9483b"/><circle cx="12" cy="13" r="2" fill="#d9483b"/></svg>';
const PLACES = {
  // yaw and pitch keep the big tree out of the way of what you're visiting
  tree: { at: [0, 6, 0], look: [0, 4.2, 0], dist: 27, yaw: 0.18, pitch: 0.5 },
  board: { at: [SPOT.board[0], 4.3, SPOT.board[1]], look: [SPOT.board[0] + 1.3, 1.5, SPOT.board[1] - 0.8], dist: 20, yaw: 0.55, pitch: 0.45 },
  yard: { at: [SPOT.yard[0] + 1.4, 2.4, SPOT.yard[1] + 0.6], look: [SPOT.yard[0], 0.6, SPOT.yard[1]], dist: 18, yaw: 0.65, pitch: 0.82 },
  box: { at: [GIFT[0], 1.25, GIFT[1]], look: [GIFT[0], 0.5, GIFT[1]], dist: 13, yaw: Math.atan2(GIFT[0], GIFT[1]) + 0.35, pitch: 0.5 }, // the delivered gift
  mail: { at: [SPOT.mail[0], 1.9, SPOT.mail[1]], look: [SPOT.mail[0], 0.8, SPOT.mail[1]], dist: 17, yaw: 0.15, pitch: 0.55 },
  travel: { at: travelPoint([0, 2.15, 0.15]), look: travelPoint([0.4, 0.5, 0.2]), dist: 15, yaw: TRAVEL.rot + 0.55, pitch: 0.5 },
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
    const u = {}; for (const n of ['uVP', 'uLight', 'uOffset', 'uTime', 'uYaw', 'uShadow', 'uDir', 'uTaps', 'uModel', 'uLand', 'uEye', 'uTex', 'uBloom', 'uStep', 'uRes', 'uAmbLo', 'uAmbHi', 'uSunCol', 'uCloudHi', 'uCloudLo', 'uFog', 'uNight', 'uTint']) u[n] = gl.getUniformLocation(p, n);
    return { p, u };
  };
  const main = program(VS, FS), depth = program(VS, DFS), gmain = program(GVS, GFS), gdepth = program(GVS, DFS); main.lit = true;
  main.model = program(MVS, FS); main.model.lit = true; depth.model = program(MVS, DFS);
  // the Dreamy look's programs and off-screen pictures, made the first time it's used
  let fx = null;
  function effects(w, h) {
    if (!fx) {
      const smain = program(SOFT_VS, SOFT_FS), sdepth = program(SOFT_VS, DFS); smain.lit = true;
      smain.model = program(MSOFT_VS, SOFT_FS); smain.model.lit = true; sdepth.model = program(MSOFT_VS, DFS);
      fx = { main: smain, depth: sdepth, bright: program(QUAD_VS, BRIGHT_FS), blur: program(QUAD_VS, BLUR_FS), comp: program(QUAD_VS, COMP_FS), vao: gl.createVertexArray(), w: 0, h: 0, things: [] };
      fx.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    }
    if (fx.w !== w || fx.h !== h) {
      for (const [kind, o] of fx.things) kind === 'fb' ? gl.deleteFramebuffer(o) : kind === 'rb' ? gl.deleteRenderbuffer(o) : gl.deleteTexture(o);
      fx.things = []; fx.w = w; fx.h = h;
      const keep = (kind, o) => { fx.things.push([kind, o]); return o; };
      const pic = (pw, ph) => { const tex = keep('tex', gl.createTexture()), fb = keep('fb', gl.createFramebuffer()); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { tex, fb, w: pw, h: ph }; };
      const ms = keep('fb', gl.createFramebuffer()), colour = keep('rb', gl.createRenderbuffer()), deep = keep('rb', gl.createRenderbuffer());
      gl.bindRenderbuffer(gl.RENDERBUFFER, colour); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, fx.samples, gl.RGBA8, w, h);
      gl.bindRenderbuffer(gl.RENDERBUFFER, deep); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, fx.samples, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, deep);
      const qw = Math.max(1, Math.round(w / 4)), qh = Math.max(1, Math.round(h / 4));
      Object.assign(fx, { ms, scene: pic(w, h), a: pic(qw, qh), b: pic(qw, qh) });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    }
    return fx;
  }
  const upload = (mesh, old) => {
    if (old) { gl.deleteBuffer(old.buf); gl.deleteVertexArray(old.vao); }
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.dreamy ? smoothMesh(mesh.v, undefined, mesh.hard) : mesh.v), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 1, 36]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 40, off); });
    gl.bindVertexArray(null);
    return { vao, buf, n: mesh.v.length / 10 };
  };
  const shadowTex = gl.createTexture(), shadowFb = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SIZE, SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // the globe: a round mesh, and its map picture on texture unit 1 (unit 0 holds the shadows)
  const gm = new Mesh(); gm.blob([0, 0, 0], 1, '#ffffff', 'globe', { jit: 0, sub: 3 }); const globe = upload(gm); gm.dreamy = true; const globeSoft = upload(gm);
  const landTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, landTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, landPicture()); gl.generateMipmap(gl.TEXTURE_2D);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.activeTexture(gl.TEXTURE0);
  const globeAt = travelPoint(GLOBE.at), globeBase = mul(place(globeAt, 1), mul(rotY(TRAVEL.rot), rotZ(-TILT)));
  const clouds = [[-15.5, 3.4, 2, 1.25, 0], [13, 7.2, -9, 1.0, 1.9], [16, 1.8, 7, 0.95, 3.4], [-8, 8.6, -12, 0.9, 5.0]].map(([x, y, z, s, ph], i) => ({ x, y, z, s, ph, gpu: null }));
  let lookSig = null, dreamy = false, sky = null, kit = {}, delivery = null, lastStage = null;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cam = { target: [...HOME.target], dist: HOME.dist, yaw: -0.45, pitch: HOME.pitch };
  let goal = { target: [...HOME.target], dist: HOME.dist, pitch: HOME.pitch, yaw: 0.18 };
  let frames = 0, fps = 0, fpsAt = 0, lastVP = null, data = null, world = null, tree = null, petals = null, snow = null, walkers = [], walkSig = '', worldSig = '', treeSig = '', viewKey = null, tags = [], running = false, onScreen = true, last = 0, dead = false;

  function visit(key, { open = true } = {}) {
    const p = PLACES[key];
    if (!p || !data || !data.places.some((x) => x.key === key)) return;
    viewKey = key;
    const narrow = el.clientWidth < 700;
    goal = { target: [p.look[0], p.look[1] - (narrow ? 2.2 : 0), p.look[2]], dist: p.dist, pitch: p.pitch, yaw: p.yaw };
    fillPanel();
    start();
    if (key === 'travel' && open) el.dispatchEvent(new CustomEvent('g3-open', { bubbles: true, detail: { key } })); // the page opens the world map
  }
  function deliver() {
    if (still) { delivery = null; return; } // reduced motion: the gift is simply there
    if (delivery) return; // already on its way
    delivery = { t0: null };
    if (!viewKey && !fingers.size) { const want = Math.atan2(GIFT[0], GIFT[1]) + 0.3; goal = { target: [...HOME.target], dist: HOME.dist, pitch: HOME.pitch, yaw: cam.yaw + Math.atan2(Math.sin(want - cam.yaw), Math.cos(want - cam.yaw)) }; } // turn to face the mailbox
    start();
  }
  // Where everything in the delivery is, u seconds after it began: [mesh, model matrix] pairs
  const PK = 1.7, GK = 1.15, DROP = 9, AWAY = 5, FALL = 4.9, LAND = DROP + 0.45 + FALL, FLY_Y = 6.4, gAng = Math.atan2(GIFT[1], GIFT[0]), gR = Math.hypot(GIFT[0], GIFT[1]);
  const planeAt = (u) => { // half way round the island to the mailbox, then up and away
    if (u <= DROP) { // in from afar, round the outside of the island's edge, then in over the mailbox
      const s = u / DROP, a = gAng - Math.PI * (1 - s), turnIn = s < 0.62 ? 0 : (x => x * x * (3 - 2 * x))((s - 0.62) / 0.38), far = s < 0.25 ? 9 * (1 - s / 0.25) ** 2 : 0;
      const out = el.clientWidth < 700 ? 12.8 : 15, r = gR + (out - gR) * (1 - turnIn) + far; // closer in on a phone, so it stays in the picture
      return [Math.cos(a) * r, FLY_Y + 1.2 * Math.pow(1 - s, 2), Math.sin(a) * r]; }
    const s = (u - DROP) / AWAY, a = gAng + (u - DROP) * Math.PI / DROP, r = gR + 20 * Math.pow(s, 1.6); return [Math.cos(a) * r, FLY_Y + 6 * Math.pow(s, 1.5), Math.sin(a) * r];
  };
  const GS = scl(GK, GK, GK), REST = mul(tr(GIFT[0], 0, GIFT[1]), mul(rotY(-0.4), GS)); // a cartoon-sized plane, so it reads from far off
  function delivered(t) {
    const out = [], grown = data && data.stage >= 7 && !data.wilt;
    if (!grown || !kit.gift) return out;
    if (!delivery) { out.push([kit.gift, REST]); return out; }
    if (delivery.t0 === null) delivery.t0 = t;
    const u = delivery.hold !== undefined ? delivery.hold : t - delivery.t0; // hold: preview only, to look at one moment
    if (u < DROP + AWAY) {
      const p = planeAt(u), q = planeAt(u + 0.05), yaw = Math.atan2(q[0] - p[0], q[2] - p[2]), inward = V.norm([-p[0], 0, -p[2]]);
      const bank = 0.42 * (-Math.cos(yaw) * inward[0] + Math.sin(yaw) * inward[2]), k = Math.min(1, u / 0.8) * Math.min(1, Math.max(0, (DROP + AWAY - u) / 1.5));
      const M = mul(place([p[0], p[1] + Math.sin(u * 2.2) * 0.12, p[2]], k * PK), mul(rotY(yaw), rotZ(bank)));
      out.push([kit.plane, M], [kit.prop, mul(M, mul(tr(0, 0, 0.9), rotZ(u * 40)))]);
    }
    if (u >= DROP && u < LAND) { // falling under the parachute, swinging a little less as it nears the ground
      const w = u - DROP, v = Math.max(0, (w - 0.45) / FALL), y0 = FLY_Y - 0.7 - 2.2 * Math.min(w, 0.45) ** 2, y = y0 * (1 - v), calm = 1 - v;
      const M = mul(tr(GIFT[0] + Math.sin(w * 0.9) * 0.25 * calm, y + CHUTE * GK, GIFT[1]), mul(rotY(-0.4 + Math.sin(w * 0.7) * 0.3 * calm), mul(rotZ(Math.sin(w * 2.1) * 0.22 * calm), mul(tr(0, -CHUTE * GK, 0), GS))));
      const open = 0.15 + 0.85 * Math.min(1, w / 0.5);
      out.push([kit.gift, M], [kit.chute, mul(M, mul(tr(0, 0.5, 0), mul(scl(open, open, open), tr(0, -0.5, 0))))]);
    } else if (u >= LAND) {
      out.push([kit.gift, REST]);
      const c = (u - LAND) / 0.8, e = (u - LAND) / 1.3;
      if (c < 1) out.push([kit.chute, mul(REST, mul(tr(0, 0.5, 0), mul(scl(1 - c, (1 - c) * (1 - c * 0.5), 1 - c), tr(0, -0.5, 0))))]); // the parachute folds away
      if (e < 1) for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.3, r = 0.35 + 0.7 * e; // and a few sparkles
        out.push([kit.spark, mul(place([GIFT[0] + Math.cos(a) * r, 0.3 + 0.9 * e - 0.35 * e * e + (i % 2) * 0.15, GIFT[1] + Math.sin(a) * r], Math.sin(e * Math.PI) * (i % 2 ? 1.1 : 1.6)), rotY(e * 3 + i))]); }
      if (u > LAND + 1.3 && u >= DROP + AWAY) delivery = null;
    }
    return out;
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
    dreamy = data.look === 'dreamy'; DREAMY = dreamy; // meshes built from here on take this look
    if (lookSig !== data.look) {
      lookSig = data.look;
      for (const c of clouds) c.gpu = upload(cloudMesh(`cl${clouds.indexOf(c)}`, c.s), c.gpu);
      kit = Object.fromEntries([['plane', planeMesh], ['prop', propMesh], ['gift', giftMesh], ['chute', chuteMesh], ['spark', sparkMesh]].map(([k, fn]) => [k, upload(fn(), kit[k])]));
    }
    const season = data.season || 'default', bloom = data.flowers || 'current', ws = JSON.stringify([dreamy, winter, season, bloom, data.yard.map((t) => [t.state, t.good, t.fruit, t.seed])]);
    if (ws !== worldSig) {
      worldSig = ws; world = upload(buildScene({ yard: data.yard, winter, season, bloom }), world);
      if (snow) { gl.deleteBuffer(snow.buf); gl.deleteVertexArray(snow.vao); snow = null; }
      if (winter) snow = upload(snowMesh());
    }
    const wk = JSON.stringify([dreamy, data.people, !!pets.cat, !!pets.dog]);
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
    const ts = JSON.stringify([dreamy, data.stage, data.wilt, data.fruit]);
    if (ts !== treeSig) {
      treeSig = ts;
      const t = new Mesh(); fullTree(t, 0, 0, data.stage, { wilt: data.wilt, fruit: data.fruit, hero: true, y: 0.34, s: TREE_SCALE[data.stage] }); tree = upload(t, tree);
      const p = new Mesh(), q = rng('petals');
      if (data.stage >= 5 && !data.wilt) for (let i = 0; i < 26; i++) p.blob([(q() - 0.5) * 6, 0, (q() - 0.5) * 6], 0.07, data.stage >= 7 ? '#9dbd6a' : '#f7c3cf', `p${i}`, { sy: 0.25 });
      if (petals) { gl.deleteBuffer(petals.buf); gl.deleteVertexArray(petals.vao); petals = null; }
      if (p.v.length) petals = upload(p);
    }
    // the tree has just grown up: the gift is on its way (the page can also ask for it with deliver())
    const grown = data.stage >= 7 && !data.wilt;
    if (grown && lastStage !== null && lastStage < 7) deliver(); else if (!grown) delivery = null;
    lastStage = data.stage;
    DREAMY = false;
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
  canvas.addEventListener('pointerdown', (e) => { try { canvas.setPointerCapture(e.pointerId); } catch {} fingers.set(e.pointerId, [e.clientX, e.clientY]); downAt = [e.clientX, e.clientY]; rest(); if (!viewKey) goal = null; });
  canvas.addEventListener('pointermove', (e) => {
    const old = fingers.get(e.pointerId);
    if (!old) { if (e.pointerType === 'mouse') canvas.style.cursor = overTravel(e) ? 'pointer' : ''; return; }
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) cam.dist = Math.max(16, Math.min(70, cam.dist * pinch / d)); pinch = d; return; }
    cam.yaw -= (e.clientX - old[0]) / 170;
    if (e.pointerType === 'mouse') cam.pitch = Math.max(0.32, Math.min(1.15, cam.pitch + (e.clientY - old[1]) / 300));
  });
  const lift_ = (e) => {
    fingers.delete(e.pointerId); pinch = 0; rest();
    // a tap (not a drag) while looking at a place goes back to the whole island
    const tap = e.type === 'pointerup' && downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 8;
    if (tap && overTravel(e)) visit('travel'); // tapping the travel island opens the world map
    else if (tap && viewKey) home();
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

  function drawGlobe(prog, matrix, t, L) {
    if (!data || !data.places.some((p) => p.key === 'travel')) return;
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.u.uVP, false, matrix); gl.uniformMatrix4fv(prog.u.uLight, false, L.vp);
    const spin = still ? 2.2 : 2.2 + (t / GLOBE_DAY) * Math.PI * 2; // turning anticlockwise seen from above the north pole, like the Earth
    gl.uniformMatrix4fv(prog.u.uModel, false, mul(globeBase, mul(rotY(spin), place([0, 0, 0], GLOBE.r))));
    if (prog === gmain) { gl.uniform3fv(prog.u.uDir, L.dir); gl.uniform3fv(prog.u.uTint, L.tint); gl.uniform1i(prog.u.uShadow, 0); gl.uniform1i(prog.u.uLand, 1); gl.uniform1i(prog.u.uTaps, el.clientWidth < 700 ? 1 : 2); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, landTex); gl.activeTexture(gl.TEXTURE0); }
    const g = dreamy ? globeSoft : globe; gl.bindVertexArray(g.vao); gl.drawArrays(gl.TRIANGLES, 0, g.n);
  }
  // Is a point on the screen over the travel island? (for taps, and the pointer on a computer)
  function overTravel(e) {
    if (!lastVP || !data || !data.places.some((p) => p.key === 'travel')) return false;
    const r = canvas.getBoundingClientRect(), v = lastVP, scr = ([x, y, z]) => { const cx = v[0] * x + v[4] * y + v[8] * z + v[12], cy = v[1] * x + v[5] * y + v[9] * z + v[13], cz = v[3] * x + v[7] * y + v[11] * z + v[15];
      return cz > 0 ? [(cx / cz * 0.5 + 0.5) * r.width, (0.5 - cy / cz * 0.5) * r.height] : null; };
    const c = scr([TRAVEL.x, TRAVEL.y + 0.6, TRAVEL.z]); if (!c) return false;
    const edge = Math.max(...[[TRAVEL.r, 0], [-TRAVEL.r, 0], [0, TRAVEL.r], [0, -TRAVEL.r]].map(([dx, dz]) => { const p = scr([TRAVEL.x + dx, TRAVEL.y, TRAVEL.z + dz]); return p ? Math.hypot(p[0] - c[0], p[1] - c[1]) : 0; }));
    return Math.hypot(e.clientX - r.left - c[0], e.clientY - r.top - c[1]) < edge * 0.95;
  }
  // Where the camera is this frame. fit.k and fit.up ease the whole island back a little, only when the travel island
  // swings round to where it would leave the picture (off the bottom on a computer, off the sides on a phone).
  const fit = { k: 1, up: 0 };
  function view(aspect) {
    const base = cam.dist * Math.max(1, 0.9 / aspect) * (aspect > 1.25 ? 0.84 : 1), dist = base * fit.k, pitch = cam.pitch + (!viewKey && aspect < 0.8 ? 0.13 : 0);
    const at = [cam.target[0], cam.target[1] + fit.up, cam.target[2]];
    const eye = [at[0] + dist * Math.cos(pitch) * Math.sin(cam.yaw), at[1] + dist * Math.sin(pitch), at[2] + dist * Math.cos(pitch) * Math.cos(cam.yaw)];
    return { at, eye, dist, pitch, vp: mul(perspective(0.55, aspect, 1, 400), lookAt(eye, at)) };
  }
  const FIT_MAIN = [...Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return [[Math.cos(a) * R, 0, Math.sin(a) * R], [Math.cos(a) * 11, 4.2, Math.sin(a) * 11], [Math.cos(a) * 10.5, -3, Math.sin(a) * 10.5]]; }).flat()];
  const FIT_TRAVEL = [...Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return travelPoint([Math.cos(a) * TRAVEL.r * 0.85, 0.2, Math.sin(a) * TRAVEL.r * 0.85]); }), travelPoint([0, 1.75, 0.15])];
  function fitHome(dt) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    let k = 1, up = 0;
    if (w && h && !viewKey && data && data.places.some((p) => p.key === 'travel')) {
      const aspect = w / h, { vp, dist, pitch } = view(aspect), top = 0.86, bottom = w >= 700 ? -0.74 : -0.92, side = 0.93;
      let lo = 9, hi = -9, wide = 0;
      for (const p of [...FIT_MAIN, [0, TREE_TOP[data.stage] - 0.6, 0], ...FIT_TRAVEL]) {
        const cz = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; if (cz <= 0) continue;
        const x = (vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / cz, y = (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / cz;
        lo = Math.min(lo, y); hi = Math.max(hi, y); wide = Math.max(wide, Math.abs(x));
      }
      const c = Math.cos(pitch) / (dist * Math.tan(0.275)), natLo = lo + fit.up * c, natHi = hi + fit.up * c; // the picture as it would be without the shift
      k = Math.min(1.3, Math.max(1, fit.k * Math.max((natHi - natLo) / (top - bottom), wide / side)));
      let s = 0; if (natLo < bottom) s = Math.min(bottom - natLo, top - natHi); else if (natHi > top) s = Math.max(top - natHi, bottom - natLo);
      up = Math.max(-5, Math.min(5, -s / c));
    }
    const e = still ? 1 : 1 - Math.exp(-dt * 1.6);
    fit.k += (k - fit.k) * e; fit.up += (up - fit.up) * e;
  }
  // Dreamy: the scene, its brightest parts blurred into a glow, and a soft sun, put together on the canvas
  function post(f, w, h) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f.scene.fb);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(f.vao);
    const pass = (prog, src, dst, setup) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : null); gl.viewport(0, 0, dst ? dst.w : w, dst ? dst.h : h); gl.useProgram(prog.p);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform1i(prog.u.uTex, 2); if (setup) setup(prog); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    pass(f.bright, f.scene, f.a);
    for (const k of [1, 2]) { pass(f.blur, f.a, f.b, (p) => gl.uniform2f(p.u.uStep, k, 0)); pass(f.blur, f.b, f.a, (p) => gl.uniform2f(p.u.uStep, 0, k)); }
    pass(f.comp, f.scene, null, (p) => { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, f.a.tex); gl.uniform1i(p.u.uBloom, 3); });
    gl.activeTexture(gl.TEXTURE0); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
  }
  function paint(t, size = null) { // size: [wide, high] in pixels, for picture()
    const narrow = !size && el.clientWidth < 700, dpr = Math.min(narrow ? 1.75 : 2, devicePixelRatio || 1);
    const [w, h] = size || [Math.round(canvas.clientWidth * dpr), Math.round(canvas.clientHeight * dpr)];
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const aspect = w / h, { vp, eye } = view(aspect), f = dreamy ? effects(w, h) : null;
    // Dreamy follows the time of day (the page's hour, else the clock); Faceted keeps its one fixed sun
    let L = { dir: SUN, vp: lightVP, tint: [1, 1, 1] }, S = null;
    if (dreamy) {
      const now = new Date(), hour = typeof data.hour === 'number' ? data.hour : now.getHours() + now.getMinutes() / 60;
      S = skyAt(data.sky, hour);
      const k = (i) => (S.ambHi[i] + S.sunCol[i]) / ([0.66, 0.70, 0.70][i] + [0.46, 0.41, 0.29][i]);
      L = { dir: S.dir, vp: lightFrom(S.dir), tint: [k(0), k(1), k(2)] };
      if (!sky) { sky = makeSky(); document.body.appendChild(sky.el); }
      sky.el.hidden = false; sky.draw(S);
    } else if (sky) sky.el.hidden = true;
    const things = delivered(t);
    const setup = (prog, matrix) => {
      gl.useProgram(prog.p);
      gl.uniformMatrix4fv(prog.u.uVP, false, matrix); gl.uniformMatrix4fv(prog.u.uLight, false, L.vp); gl.uniform1f(prog.u.uTime, still ? 0 : t);
      if (prog.lit) { gl.uniform3fv(prog.u.uDir, L.dir); gl.uniform1i(prog.u.uShadow, 0); gl.uniform1i(prog.u.uTaps, narrow ? 1 : 2); }
      if (prog.lit && S) { gl.uniform3fv(prog.u.uEye, eye); gl.uniform2f(prog.u.uRes, w, h); gl.uniform3fv(prog.u.uAmbLo, S.ambLo); gl.uniform3fv(prog.u.uAmbHi, S.ambHi); gl.uniform3fv(prog.u.uSunCol, S.sunCol);
        gl.uniform3fv(prog.u.uCloudHi, S.cloudHi); gl.uniform3fv(prog.u.uCloudLo, S.cloudLo); gl.uniform3fv(prog.u.uFog, S.fog); gl.uniform1f(prog.u.uNight, S.night); }
    };
    const draw = (prog, matrix) => {
      setup(prog, matrix);
      const one = (m, o = [0, 0, 0], yaw = 0) => { if (!m) return; gl.uniform3fv(prog.u.uOffset, o); gl.uniform1f(prog.u.uYaw, yaw); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); };
      one(world); one(tree);
      for (const w of walkers) {
        const bob = w.moving > 0.08 ? Math.abs(Math.sin(t * (w.pet ? 11 : 7))) * (w.pet ? 0.05 : 0.07) : 0;
        one(w.gpu, [w.x, bob, w.z], w.face);
      }
      if (snow && !still && prog.lit) { const y0 = -((t * 0.55) % 14); one(snow, [Math.sin(t * 0.2) * 0.6, y0, 0]); one(snow, [Math.sin(t * 0.2) * 0.6, y0 + 14, 0]); }
      if (petals && !still) for (let i = 0; i < 2; i++) one(petals, [Math.sin(t * 0.4 + i * 3) * 0.7, 4.6 - ((t * 0.5 + i * 2.4) % 4.4), Math.cos(t * 0.3 + i) * 0.5]);
      for (const c of clouds) one(c.gpu, [c.x + Math.sin(still ? 0 : t * 0.09 + c.ph) * 2.2, c.y + Math.sin(still ? 0 : t * 0.5 + c.ph) * 0.25, c.z]);
      if (things.length && prog.model) { setup(prog.model, matrix); for (const [g, M] of things) { gl.uniformMatrix4fv(prog.model.u.uModel, false, M); gl.bindVertexArray(g.vao); gl.drawArrays(gl.TRIANGLES, 0, g.n); } }
    };
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb); gl.viewport(0, 0, SIZE, SIZE); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 4);
    draw(f ? f.depth : depth, L.vp); drawGlobe(gdepth, L.vp, t, L);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f ? f.ms : null); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    draw(f ? f.main : main, vp); drawGlobe(gmain, vp, t, L); lastVP = vp;
    if (f) post(f, w, h);
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    for (const tag of tags) {
      const [x, y, z] = tag.key === 'tree' ? [0, TREE_TOP[data.stage], 0] : PLACES[tag.key].at;
      const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12], cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13], cz = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      const hide = cz <= 0 || (viewKey && (viewKey !== tag.key || narrow)) || (tag.key === 'box' && delivery); // the gift's label waits till it lands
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
    if (!still && !viewKey && !fingers.size && t > idleUntil && !delivery) { const turn = dt * 0.045; cam.yaw += turn; if (goal) goal.yaw += turn; } // turns slowly by itself
    if (goal) { const k = still ? 1 : 1 - Math.exp(-dt * 3.4); cam.target = cam.target.map((v, i) => v + (goal.target[i] - v) * k); cam.dist += (goal.dist - cam.dist) * k; cam.pitch += (goal.pitch - cam.pitch) * k; cam.yaw += (goal.yaw - cam.yaw) * k; }
    fitHome(dt);
    paint(t); frames++;
    if (t - fpsAt >= 1) { fps = Math.round(frames / (t - fpsAt)); frames = 0; fpsAt = t; }
    requestAnimationFrame(step);
  }
  function start() { if (!running && el.isConnected && onScreen && !dead) { running = true; requestAnimationFrame(step); } }
  new IntersectionObserver((list) => { onScreen = list[0].isIntersecting; start(); }).observe(el);

  // One still of the tree by itself on a clear background, as a PNG data URL. The garden is done with after this.
  function shot(px, view) {
    world = petals = snow = null; kit = {}; walkers = []; clouds.length = 0;
    Object.assign(cam, view);
    paint(0, [px, px]);
    const url = canvas.toDataURL('image/png'), lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext(); // phones allow only a few of these at once
    return url;
  }

  const stats = () => ({ fps, vertices: [world, tree, petals, globe, ...Object.values(kit), ...walkers.map((w) => w.gpu), ...clouds.map((c) => c.gpu)].reduce((n, m) => n + (m ? m.n : 0), 0) + (snow ? snow.n * 2 : 0) });
  return { el, update, start, visit, paint, shot, stats, home, deliver, get dead() { return dead; }, get walkers() { return walkers; } };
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
// The tree by itself, for the iPhone's Grow a tree widget. It stands on the bottom edge and fills more of the picture
// as it grows; a little one is seen from nearer, so it still reads when small.
const STILL_DIST = [9, 10.5, 12.2, 13.8, 15.4, 17.4, 19.4, 20.6];
function picture({ stage, wilt, fruit }) {
  const h = supported() && createHero();
  if (!h) return '';
  h.update({ look: 'faceted', stage, wilt, fruit, winter: false, pets: {}, people: { me: false, buddy: null }, yard: [], who: '', side: '', places: [], panels: {} });
  const d = STILL_DIST[stage];
  return h.shot(900, { target: [0, 0.266 * d, 0], dist: d, yaw: 0.18, pitch: 0.16 });
}
window.Garden3D = { supported, attach, picture, visit: (key, opts) => hero && hero.visit(key, opts), home: () => hero && hero.home(), deliver: () => hero && hero.deliver(), stats: () => (hero ? hero.stats() : null), walkers: () => (hero ? hero.walkers.map(({ x, z, moving, pet }) => ({ x, z, moving, pet: !!pet })) : []) };
})();
