// Pixel pets: cats, dogs and birds drawn a pixel at a time. Used by the progress bar on This week and by the
// desktop pet on the Mac (mac/App/DeskPet.swift runs this file too, so keep it free of anything browser-only
// outside Pets.paint).
(() => {
const W = 42, H = 40, OY = 6, OUT = '#4a3328', PINK = '#f4a8a0', MOUTH = '#8e3f3c';

// ---- a tiny pixel painter. Each part is filled pixel by pixel and gets its own one-pixel dark edge.
const oval = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const poly = (pts) => (x, y) => { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; } return inside; };
const cap = (pts, r) => (x, y) => pts.slice(1).some(([bx, by], i) => { const [ax, ay] = pts[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - ax - t * dx, y - ay - t * dy) <= r; });
const any = (...tests) => (x, y) => tests.some((t) => t(x, y));
const floor = (test, max = 32.6) => (x, y) => y <= max && test(x, y);
const mod = (a, n) => ((a % n) + n) % n;
const mix = (hex, to, a) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - a) + to * a).toString(16).padStart(2, '0')).join('');

function Sprite() {
  const g = Array.from({ length: H }, () => Array(W).fill(null));
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y) + OY; if (x >= 0 && y >= 0 && x < W && y < H) g[y][x] = c; };
  const part = (test, paint, edge = OUT) => {
    const mask = [], has = new Set();
    for (let y = -OY; y < H - OY; y++) for (let x = 0; x < W; x++) if (test(x + 0.5, y + 0.5)) { mask.push([x, y]); has.add(`${x},${y}`); }
    if (edge) for (const [x, y] of mask) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!has.has(`${x + dx},${y + dy}`)) put(x + dx, y + dy, edge);
    for (const [x, y] of mask) put(x, y, typeof paint === 'function' ? paint(x + 0.5, y + 0.5) : paint);
  };
  const box = (c, x, y, w = 1, h = 1) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) put(x + i, y + j, c); };
  return { g, part, box };
}

// ---- coats. head/body get (u, v) measured from the part's centre; side = running profile, u grows forwards
const CATS = {
  orange: { name: 'Orange tabby', base: '#f0a85a', ear: PINK, paw: '#fdebcc', collar: '#fbd9a8',
    head: (u, v, side) => (side ? (u > 1.5 && v > 1.5 ? '#fdebcc' : v < -3.5 && u < 2 && mod(u, 3) < 1 ? '#c9702c' : '#f0a85a') : oval(0, 5, 5.4, 3.6)(u, v) ? '#fdebcc' : v < -3.5 && (Math.abs(u) < 1 || Math.abs(Math.abs(u) - 3.5) < 0.6) ? '#c9702c' : '#f0a85a'),
    body: (u, v, side) => (side ? (v > 3 && u > -7 ? '#fdebcc' : v < -2 && mod(u, 5) < 1.4 ? '#c9702c' : '#f0a85a') : Math.abs(u) < 4.5 && v < 3 ? '#fdebcc' : Math.abs(u) > 6 && mod(v, 3.4) < 1.1 ? '#c9702c' : '#f0a85a'),
    tail: (x, y) => (mod(x + y, 5) < 1.8 ? '#c9702c' : '#f0a85a') },
  calico: { name: 'Calico', base: '#fbf8f2', ear: '#ecd6c2', earL: '#756a6e', earR: '#edb355', paw: '#fbf8f2', collar: '#ecd9c4',
    head: (u, v, side) => (side ? (v < 2 && u < -2 ? '#756a6e' : v < -3 && u < 5 ? '#edb355' : '#fbf8f2') : v < 3 && Math.abs(u) > Math.max(0.8, (v + 8) * 0.55) ? (u < 0 ? '#756a6e' : '#edb355') : v < 5 && v >= 3 && Math.abs(u) > 7 ? '#edb355' : '#fbf8f2'),
    body: (u, v, side) => (side ? (oval(-6, -3, 6, 5.5)(u, v) ? '#edb355' : oval(5, -4, 5.5, 4)(u, v) ? '#756a6e' : '#fbf8f2') : u > 3 && v > -1 ? '#756a6e' : u > 5 ? '#edb355' : u < -7 && v > 0 ? '#edb355' : '#fbf8f2'),
    tail: (x, y) => (mod(x + y * 0.4, 7) < 3.2 ? '#edb355' : '#756a6e') },
  cream: { name: 'Cream tabby', base: '#f7efe1', ear: '#eebc9c', paw: '#f7efe1', collar: '#ecd0b4',
    head: (u, v, side) => (v < -3.5 && (side ? u < 2 && mod(u, 3) < 1 : Math.abs(u) < 1 || Math.abs(Math.abs(u) - 3.5) < 0.6) ? '#deab74' : '#f7efe1'),
    body: (u, v, side) => (side ? (v < -2 && mod(u, 5) < 1.4 ? '#deab74' : '#f7efe1') : Math.abs(u) > 5.5 && mod(v + Math.abs(u) * 0.5, 4) < 1.1 ? '#deab74' : '#f7efe1'),
    tail: (x, y) => (mod(x + y, 6) < 2.6 ? '#deab74' : '#f7efe1') },
  grey: { name: 'Grey & white', base: '#fbfaf7', ear: PINK, earL: '#90909b', earR: '#90909b', paw: '#fbfaf7', collar: '#dcdbe2',
    head: (u, v, side) => (side ? (v < -1 - Math.max(0, u) * 0.9 || (u < -4 && v < 4) ? '#90909b' : '#fbfaf7') : v < 1 && Math.abs(u) > Math.max(0.8, (v + 8) * 0.8) ? '#90909b' : '#fbfaf7'),
    body: (u, v, side) => (side ? (v < -0.5 + Math.sin(u / 2.5) ? '#90909b' : '#fbfaf7') : u > 3.5 + Math.max(0, -v) * 0.3 ? '#90909b' : '#fbfaf7'),
    tail: () => '#90909b' },
  siamese: { name: 'Siamese', base: '#f5e7cb', ear: '#b98a78', earL: '#6f5044', earR: '#6f5044', paw: '#6f5044', collar: '#7fb4c9', eye: '#3f78c2', glint: true,
    head: (u, v, side) => ((side ? oval(5.5, 1.5, 6, 5.6) : oval(0, 2.5, 8.2, 5.8))(u, v) ? '#9a7261' : '#f5e7cb'),
    body: () => '#f5e7cb', tail: () => '#6f5044' },
  white: { name: 'White', base: '#fdfcfa', ear: PINK, paw: '#fdfcfa', collar: '#f6d3d8', head: () => '#fdfcfa', body: () => '#fdfcfa', tail: () => '#fdfcfa' },
};
const DOGS = {
  corgi: { name: 'Corgi', ears: 'big', tail: 'stub', short: true, bandana: '#ffd45c', base: '#d9903f', ear: PINK, paw: '#fdf8ee',
    head: (u, v, side) => (side ? ((u > 1 && v > 0.5) || v > 4 ? '#fdf8ee' : '#d9903f') : (v > 1.5 && Math.abs(u) < 3 + v) || Math.abs(u) < 1.6 + Math.max(0, v) * 0.6 ? '#fdf8ee' : '#d9903f'),
    body: (u, v, side) => (side ? (v > 1.5 || u > 8 ? '#fdf8ee' : '#d9903f') : Math.abs(u) < 7.5 - v * 0.3 ? '#fdf8ee' : '#d9903f'),
    tailPaint: () => '#d9903f' },
  shiba: { name: 'Shiba', ears: 'point', tail: 'curl', base: '#ecb164', ear: '#f9dcbc', paw: '#fcefd3', collar: '#e0655c',
    head: (u, v, side) => (side ? (u > 0 && v > 1 ? '#fcefd3' : '#ecb164') : (v > 2 && Math.abs(u) < 11 - Math.max(0, 4 - v) * 2.5) || oval(-5.5, -4.5, 1.7, 1.1)(u, v) || oval(5.5, -4.5, 1.7, 1.1)(u, v) ? '#fcefd3' : '#ecb164'),
    body: (u, v, side) => (side ? (v > 2.5 ? '#fcefd3' : '#ecb164') : Math.abs(u) < 5.5 ? '#fcefd3' : '#ecb164'),
    tailPaint: () => '#ecb164' },
  husky: { name: 'Husky', ears: 'point', tail: 'plume', base: '#6d717f', ear: PINK, paw: '#fbfbfa', collar: '#6663c4', eye: '#3c76c9', glint: true,
    head: (u, v, side) => (side ? (v > 0.5 || (u > 1 && v > -3.8) || oval(3.5, -6, 1.8, 1)(u, v) ? '#fbfbfa' : '#6d717f') : v > 2.5 || (Math.abs(u) < (v > -3 ? 7.5 : 1.2) && v > -6) || oval(-5.5, -4.5, 1.7, 1.2)(u, v) || oval(5.5, -4.5, 1.7, 1.2)(u, v) ? '#fbfbfa' : '#6d717f'),
    body: (u, v, side) => (side ? (v > 0.5 + Math.sin(u / 2.2) ? '#fbfbfa' : '#6d717f') : u > 5 && v > -2 && v < 5 ? '#6d717f' : '#fbfbfa'),
    tailPaint: (x, y) => (y < 14 ? '#fbfbfa' : '#6d717f') },
  beagle: { name: 'Beagle', ears: 'flop', tail: 'up', base: '#fbf6ec', ear: '#a86a38', paw: '#fbf6ec', collar: '#5fae8c',
    head: (u, v, side) => (side ? ((u > 2 && v > 0) || v > 4.5 ? '#fbf6ec' : '#d89a55') : Math.abs(u) < 1.3 + Math.max(0, v) * 0.9 || v > 5 ? '#fbf6ec' : '#d89a55'),
    body: (u, v, side) => (side ? (v < -1 && u < 5 && u > -9 ? '#6b4a3a' : v < 2 && u <= -7 ? '#d89a55' : '#fbf6ec') : Math.abs(u) > 7 && v < 3 ? '#6b4a3a' : Math.abs(u) > 6.5 ? '#d89a55' : '#fbf6ec'),
    tailPaint: (x, y) => (y < 16 ? '#fbf6ec' : '#6b4a3a') },
  pup: { name: 'Cream pup', ears: 'flop', tail: 'up', base: '#fce6c3', ear: '#e8a455', paw: '#fce6c3', collar: '#eeb867',
    head: (u, v, side) => ((side ? oval(-1, -5, 6, 4) : oval(6.5, -3, 5.5, 5))(u, v) ? '#eeb05f' : '#fce6c3'),
    body: (u, v, side) => (oval(side ? -7 : 8, -1, 6, 5)(u, v) ? '#eeb05f' : '#fce6c3'),
    tailPaint: (x, y) => (y < 16 ? '#fffaf0' : '#eeb05f') },
  bichon: { name: 'Bichon', ears: 'puff', tail: 'curl', base: '#fdfcfa', ear: '#fdfcfa', paw: '#fdfcfa', collar: null,
    head: () => '#fdfcfa', body: () => '#fdfcfa', tailPaint: () => '#fdfcfa' },
};
const BIRDS = {
  budgie: { name: 'Budgie', head: '#fcf6bd', body: '#8cc6ee', wing: '#6e9fd0', bar: '#4a6f9c', beak: '#f2a948', cheek: '#9aa5ec', tail: '#4f7fb8' },
  canary: { name: 'Canary', head: '#ffdc5e', body: '#ffe27a', wing: '#f1bd38', beak: '#f08f4a', cheek: PINK, tail: '#f1bd38', tuft: true },
  cockatiel: { name: 'Cockatiel', head: '#ffe27a', body: '#b9bdc8', wing: '#8e93a3', beak: '#b8a49a', cheek: '#f7954d', tail: '#8e93a3', crest: true },
  shima: { name: 'Long-tailed tit', head: '#fdfcfa', body: '#fdfcfa', wing: '#7a5f58', bar: '#d9aaa6', beak: '#4a3f44', cheek: PINK, tail: '#5d4a47', long: true },
  lovebird: { name: 'Lovebird', head: '#ffb08a', body: '#92d078', wing: '#6bb35c', beak: '#e8675a', cheek: '#ff8f86', tail: '#4fa8a0' },
};
const FAMILY = { cat: ['Cat', CATS], dog: ['Dog', DOGS], bird: ['Bird', BIRDS] };

// ---- faces
function eyes(s, list, how, c) {
  for (const [x, y] of list) {
    if (how === 'open') { s.box(c.eye || OUT, x, y, 2, 3); if (c.glint) s.box('#fff', x, y); }
    else if (how === 'happy') { s.box(OUT, x - 1, y + 2); s.box(OUT, x, y + 1, 2, 1); s.box(OUT, x + 2, y + 2); }
    else s.box(OUT, x - 1, y + 1, 4, 1);
  }
}
function gape(s, x, y) { s.part(oval(x, y, 2.3, 2.5), MOUTH); s.box(PINK, Math.floor(x) - 1, Math.floor(y) + 1, 3, 1); }

// ---- sitting, facing you (also used for the yawn)
function sit(kind, c, f, mood) {
  const s = Sprite(), cx = 21, dog = kind === 'dog', wag = f % 2;
  const mirror = (pts) => pts.map(([x, y]) => [2 * cx - x, y]);
  const at = (fn, ox, oy) => (x, y) => fn(x - ox, y - oy, false);
  if (!dog || c.ears === 'point' || c.ears === 'big') {
    const top = c.ears === 'big' ? -4 : -0.5, out = c.ears === 'big' ? 13.5 : 12;
    const ear = [[cx - 11.5, 11], [cx - out, top], [cx - out + 3, top], [cx - 3, 6]], inner = [[cx - 9.8, 8], [cx - out + 1.6, top + 2.4], [cx - 5.6, 6]];
    s.part(poly(ear), c.earL || c.base); s.part(poly(mirror(ear)), c.earR || c.base);
    s.part(poly(inner), c.ear, null); s.part(poly(mirror(inner)), c.ear, null);
  }
  if (dog) {
    if (c.tail === 'curl') s.part(cap([[30, 27], [35, 24 - wag], [35.5, 19 - wag], [32, 19 - wag]], 2.3), c.tailPaint);
    if (c.tail === 'plume') s.part(cap([[30, 29], [36, 26 - wag], [37, 19 - wag]], 2.6), c.tailPaint);
    if (c.tail === 'up') s.part(cap([[30, 29], [35, 25 - wag], [36.5, 18 - wag]], 1.8), c.tailPaint);
    if (c.tail === 'stub') s.part(oval(33.5, 28 - wag, 3.6, 2.6), c.tailPaint);
  }
  s.part(poly([[13, 18], [29, 18], [32, 23], [33, 29], [31, 32.8], [11, 32.8], [9, 29], [10, 23]]), at(c.body, cx, 26));
  s.box(OUT, 16, 27, 1, 6); s.box(OUT, 21, 28, 1, 5); s.box(OUT, 26, 27, 1, 6);
  if (!dog) s.part(floor(cap([[33, 24 + wag], [35.5, 28], [32.5, 31], [23, 31]], 2.1)), c.tail);
  else { s.box(c.paw, 17, 31, 4, 2); s.box(c.paw, 22, 31, 4, 2); }
  const head = dog && c.ears === 'puff'
    ? any(oval(cx, 11.5, 12.5, 9.5), oval(cx - 7, 6, 5.5, 5), oval(cx + 7, 6, 5.5, 5), oval(cx, 4.5, 6, 4.5), oval(cx - 11, 14, 4, 5), oval(cx + 11, 14, 4, 5))
    : oval(cx, 12, 13, 9.4);
  s.part(head, at(c.head, cx, 12.5));
  if (dog && c.ears === 'flop') { s.part(cap([[11.5, 7], [8, 11], [7.5, 17]], 2.8), c.ear); s.part(cap([[30.5, 7], [34, 11], [34.5, 17]], 2.8), c.ear); }
  eyes(s, [[14, 11], [26, 11]], mood === 'yawn' ? 'line' : mood === 'happy' ? 'happy' : 'open', c);
  s.box(PINK, 11, 15, 3, 2); s.box(PINK, 28, 15, 3, 2);
  if (dog) { s.box(OUT, 20, 14, 3, 2); if (mood !== 'yawn') { s.box(OUT, 19, 17); s.box(OUT, 20, 18); s.box(OUT, 21, 17); s.box(OUT, 22, 18); s.box(OUT, 23, 17); if (mood === 'happy') s.box(PINK, 20, 19, 3, 2); } }
  else {
    s.box('#ee9d9a', 20, 14, 2, 1);
    if (mood !== 'yawn') { s.box(OUT, 19, 16); s.box(OUT, 20, 17, 2, 1); s.box(OUT, 22, 16); }
    for (const [x, y, w] of [[4, 13, 5], [5, 17, 4]]) { s.box(OUT, x, y, w, 1); s.box(OUT, 42 - x - w, y, w, 1); }
  }
  if (mood === 'yawn') gape(s, 21, 18);
  if (c.bandana) s.part(poly([[13, 21.4], [29, 21.4], [21, 27]]), c.bandana);
  else if (c.collar) { s.box(c.collar, 14, 22, 14, 1); if (dog) s.box('#8fcf8a', 20, 23, 2, 2); }
  return s.g;
}

// ---- running to the right, head in profile, looking where it is going
function run(kind, c, f) {
  const s = Sprite(), dog = kind === 'dog', k = f % 4;
  const bob = [-2, -1, 0, -1][k], low = c.short ? 2 : 0;
  const front = [6, 2, -4, 1][k], back = [-5, -1, 6, 1][k], lift = [-2, 0, -1, 0][k];
  const by = 22 + bob + low / 2, hy = 12 + bob + low;
  const fill = (x, y) => c.body(x - 18, y - by, true);
  const leg = (hip, dx, far) => { const fy = 31.4 + (far ? -1 : 0) + lift; s.part(floor(cap([[hip, by + 3], [hip + dx, fy]], 2.3)), (x, y) => { const col = y > fy - 1.2 ? c.paw : fill(x, by + 3); return far ? mix(col, 0, 0.14) : col; }); };
  const wag = k % 2;
  if (dog) {
    if (c.tail === 'curl') s.part(cap([[8, by - 3], [4, by - 8 - wag], [6, by - 12 - wag], [10, by - 10 - wag]], 2.3), c.tailPaint);
    if (c.tail === 'plume') s.part(cap([[8, by - 2], [4, by - 6 - wag], [3.5, by - 11 - wag]], 2.7), c.tailPaint);
    if (c.tail === 'up') s.part(cap([[8, by - 2], [4, by - 6 - wag], [3, by - 12 - wag]], 1.8), c.tailPaint);
    if (c.tail === 'stub') s.part(oval(5.5, by - 4 - wag, 3.4, 2.8), c.tailPaint);
  } else s.part(cap([[8, by - 2], [3.5, by - 6], [3, by - 12 - wag], [6, by - 16 - wag]], 2), c.tail);
  leg(12, back + 2.5, true); leg(27, front - 2.5, true);
  s.part(oval(18, by, 13, 8), fill);
  leg(9, back, false); leg(23.5, front, false);
  if (!dog || c.ears === 'point' || c.ears === 'big') {
    const t = c.ears === 'big' ? -3 : 0;
    s.part(poly([[29, hy - 5], [34.5, hy - 13 + t], [36, hy - 3]]), c.earR || c.base);
    s.part(poly([[20.5, hy - 2], [22.5, hy - 13 + t], [29.5, hy - 6]]), c.earL || c.base);
    s.part(poly([[22.8, hy - 4], [23.6, hy - 9 + t], [27, hy - 6]]), c.ear, null);
  }
  const headFill = (x, y) => c.head(x - 28, y - hy, true);
  if (dog) {
    s.part(oval(35.2, hy + 7, 2, 2.6), PINK); // tongue out
    const skull = c.ears === 'puff' ? any(oval(27, hy - 1, 10.2, 10), oval(33.5, hy + 3, 5.8, 4.8), oval(24, hy - 6, 5, 4.5)) : any(oval(27.8, hy, 9.4, 9.3), oval(34.8, hy + 3.2, 5.3, 4.4));
    s.part(skull, headFill);
    if (c.ears === 'flop') s.part(cap([[25, hy - 5], [22, hy - 1 - wag], [20.5 - (k === 0 ? 2 : 0), hy + 5 - (k === 0 ? 3 : wag)]], 2.7), c.ear);
    if (c.ears === 'puff') s.part(oval(22.5, hy + 3 - wag, 4.2, 5.2), c.ear);
    eyes(s, [[31, hy - 3]], 'open', c);
    s.box(OUT, 37, hy + 1, 3, 2); s.box(OUT, 35, hy + 5, 4, 1); s.box(OUT, 34, hy + 4);
    s.box(PINK, 27, hy + 3, 3, 2);
  } else {
    s.part(any(oval(28.2, hy, 9.5, 9.2), oval(33.8, hy + 2.8, 4.8, 4.4)), headFill);
    eyes(s, [[32, hy - 3]], 'open', c);
    s.box('#ee9d9a', 37, hy + 1, 2, 2); s.box(OUT, 35, hy + 4, 3, 1);
    s.box(PINK, 27, hy + 2, 3, 2);
    s.box(OUT, 38, hy + 4, 4, 1); s.box(OUT, 37, hy + 7, 4, 1);
  }
  if (c.bandana) s.part(poly([[21, hy + 7], [29, hy + 7.5], [27, hy + 13]]), c.bandana);
  else if (c.collar) { s.box(c.collar, 22, hy + 8, 7, 1); if (dog) s.box('#8fcf8a', 27, hy + 9, 2, 2); }
  return s.g;
}

// ---- asleep: cats curl into a round loaf, dogs lie flat
function nap(kind, c, f) {
  const s = Sprite(), br = (f % 2) * 0.5;
  if (kind === 'cat') {
    s.part(floor(oval(20, 21.5, 15, 11.5 + br)), (x, y) => c.body(x - 20, y - 22, true));
    s.part(poly([[19, 19], [20, 10.5], [27, 15]]), c.earL || c.base); s.part(poly([[29, 15], [35.5, 11.5], [36, 21]]), c.earR || c.base);
    s.part(poly([[21, 17], [21.6, 13], [25, 15.6]]), c.ear, null); s.part(poly([[31.5, 15.6], [34, 14], [34.4, 18]]), c.ear, null);
    s.part(oval(27.5, 21.2, 8.9, 8.5), (x, y) => c.head(x - 27.5, y - 21.5, false));
    eyes(s, [[23, 20], [31, 20]], 'line', c);
    s.box('#ee9d9a', 27, 23, 2, 1); s.box(PINK, 21, 24, 2, 1); s.box(PINK, 33, 24, 2, 1);
    s.part(floor(cap([[7, 24], [9, 29], [16, 31], [28, 31]], 2.4)), c.tail);
  } else {
    const puff = c.ears === 'puff';
    s.part(cap([[6, 28], [3, 24]], 2.2), c.tailPaint);
    s.part(floor(oval(17, 28, 13, 8.5 + br)), (x, y) => c.body(x - 18, y - 26, true));
    if (c.ears === 'point' || c.ears === 'big') { s.part(poly([[22, 19], [21.5, 9], [28, 15]]), c.base); s.part(poly([[31, 15], [37.5, 9.5], [37, 20]]), c.base); s.part(poly([[23.5, 16], [23.3, 12.5], [26, 15]]), c.ear, null); s.part(poly([[33, 15], [35.6, 12.8], [35.6, 17]]), c.ear, null); }
    s.part(floor(puff ? any(oval(29.5, 22.5, 10, 9), oval(25, 17, 5, 4.5), oval(34, 17, 5, 4.5)) : oval(29.5, 23, 9.2, 8.6)), (x, y) => c.head(x - 29.5, y - 22.5, false));
    if (puff) { s.part(floor(oval(20.4, 23.5, 2.9, 4.6)), c.ear); s.part(floor(oval(38.8, 23.5, 2.5, 4.6)), c.ear); }
    if (c.ears === 'flop') { s.part(floor(cap([[22.5, 18], [20.5, 22], [20, 28]], 2.6)), c.ear); s.part(floor(cap([[36.5, 18], [38.5, 22], [38.5, 28]], 2.2)), c.ear); }
    eyes(s, [[25, 22], [33, 22]], 'line', c);
    s.box(OUT, 29, 25, 3, 2); s.box(PINK, 23, 26, 2, 1); s.box(PINK, 35, 26, 2, 1);
    s.part(floor(oval(25.5, 31.5, 3.4, 2)), c.paw); s.part(floor(oval(34, 31.5, 3.4, 2)), c.paw);
  }
  return s.g;
}

// ---- birds
function bird(c, f, mood) {
  const s = Sprite(), k = f % 4;
  const stripes = (base) => (x, y) => (c.bar && mod(y + x * 0.5, 3.5) < 1 ? c.bar : base);
  const feet = (list) => list.forEach(([x, y]) => { s.box('#e8964a', x, y, 1, 2); s.box('#e8964a', x - 1, y + 2, 3, 1); });
  if (mood === 'run') { // flying hops to the right
    const y = [0, -3, -4, -2][k], flap = k === 1 || k === 2;
    feet(y ? [[16, 29 + y], [22, 29 + y]] : [[15, 30], [23, 30]]);
    if (c.long) s.part(cap([[10, 23 + y], [1.5, 15 + y]], 1.8), c.tail); else s.part(poly([[11, 20 + y], [0.8, 15 + y], [2, 25 + y], [11, 27 + y]]), c.tail);
    if (c.crest) { s.part(cap([[26, 8 + y], [24, 2 + y], [19, y]], 1.4), c.head); s.part(cap([[28, 8 + y], [28, 3 + y], [25, y]], 1.2), c.head); }
    if (c.tuft) s.part(cap([[26, 7 + y], [23, 4 + y]], 1.3), c.head);
    s.part(any(oval(18, 22 + y, 12, 8.5), oval(27, 15 + y, 9.5, 9)), (x, yy) => (oval(28, 13 + y, 9, 7.5)(x, yy) ? c.head : yy > 24 + y && x > 15 && !c.long ? mix(c.body, 255, 0.55) : c.body));
    s.part(poly(c.long ? [[35, 13.5 + y], [38.6, 15.5 + y], [35, 17.5 + y]] : [[34.5, 12 + y], [40.8, 15.5 + y], [34.5, 19 + y]]), c.beak);
    eyes(s, [[30, 10 + y]], 'open', {});
    s.box(c.cheek, 27, 15 + y, 3, 2);
    s.part(flap ? poly([[20, 21 + y], [6, 8 + y], [14, 7 + y], [25, 18 + y]]) : oval(15.5, 23 + y, 7.5, 4.4), stripes(c.wing));
    return s.g;
  }
  if (mood === 'sleep') {
    const br = (f % 2) * 0.5;
    s.part(cap([[10, 28], [2, c.long ? 22 : 26]], c.long ? 1.8 : 2.2), c.tail);
    if (c.crest) s.part(cap([[20, 16], [16, 12], [12, 12]], 1.3), c.head);
    s.part(floor(oval(21, 24, 13.5, 9.5 + br)), (x, y) => (y < 25 ? c.head : c.body));
    s.part(oval(10.5, 27, 3.6, 4.4), stripes(c.wing)); s.part(oval(31.5, 27, 3.6, 4.4), stripes(c.wing));
    eyes(s, [[15, 19], [26, 19]], 'line', c);
    s.part(poly(c.long ? [[20, 22], [22.4, 22], [21.2, 24]] : [[19, 22], [23.5, 22], [21.2, 25.5]]), c.beak);
    s.box(c.cheek, 13, 23, 3, 2); s.box(c.cheek, 27, 23, 3, 2);
    return s.g;
  }
  feet([[17, 30], [25, 30]]);
  if (c.long) s.part(cap([[28, 26], [38, 31]], 1.8), c.tail); else s.part(poly([[27, 25], [37, 29], [35, 32.5], [26, 30]]), c.tail);
  if (c.crest) { s.part(cap([[21, 8], [22, 1], [27, -2]], 1.5), c.head); s.part(cap([[19, 8], [17, 3], [19, -1]], 1.2), c.head); }
  if (c.tuft) s.part(cap([[21, 8], [24, 3]], 1.4), c.head);
  s.part(oval(21, 18.5, 12, 12.5), (x, y) => (y < 19.5 ? c.head : c.body));
  s.part(oval(10, 22, 3.4, 6.6), stripes(c.wing)); s.part(oval(32, 22, 3.4, 6.6), stripes(c.wing));
  eyes(s, [[15, 12], [26, 12]], mood === 'yawn' ? 'line' : mood === 'happy' ? 'happy' : 'open', {});
  s.box(c.cheek, 12, 17, 3, 2); s.box(c.cheek, 27, 17, 3, 2);
  if (mood === 'yawn') { s.part(poly([[18.5, 14], [23.5, 14], [21, 16.5]]), c.beak); gape(s, 21, 19); s.part(poly([[19, 20.5], [23, 20.5], [21, 23]]), c.beak); }
  else s.part(poly(c.long ? [[19.6, 15], [22.4, 15], [21, 17.4]] : [[18.5, 15], [23.5, 15], [21, 19.5]]), c.beak);
  return s.g;
}

// ---- little signs above the head
const SIGNS = {
  note: ['...##.', '...#.#', '...#..', '...#..', '.###..', '####..', '.##...'],
  notes: ['..#####', '..#####', '..#...#', '..#...#', '..#...#', '###.###', '###.###'],
  heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
  sweat: ['..#..', '..#..', '.###.', '#####', '#####', '.###.'],
  z: ['####', '..#.', '.#..', '####'],
};
const SIGN_COLOUR = { note: OUT, notes: OUT, heart: '#ee8499', sweat: '#7fbbe6', z: '#8394ad' };

const cache = new Map();
function frame(kind, id, mood, f) {
  const key = `${kind}.${id}.${mood}.${f % 4}`;
  if (!cache.has(key)) {
    const c = FAMILY[kind][1][id];
    cache.set(key, kind === 'bird' ? bird(c, f, mood) : mood === 'run' ? run(kind, c, f) : mood === 'sleep' ? nap(kind, c, f) : sit(kind, c, f, mood));
  }
  return cache.get(key);
}
// The picture at time t (milliseconds): H rows of W colours (null is see-through).
// mood: sit, happy, run, yawn or sleep. extra: music, heart or sweat, a little sign above the head.
function grid(kind, id, mood, t, extra) {
  const rate = { run: 120, sit: 700, happy: 450, yawn: 1100, sleep: 900 }[mood], f = Math.floor(t / rate);
  let shown = mood;
  if (mood === 'yawn' && f % 4 === 3) shown = 'sit'; // closes its mouth between yawns
  if (mood === 'sit' && f % 6 === 5) shown = 'happy'; // a slow blink
  const g = frame(kind, id, shown, f).map((row) => row.slice());
  const sign = (name, x, y) => SIGNS[name].forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#' && g[y + j] && x + i < W) g[y + j][x + i] = SIGN_COLOUR[name]; }));
  const up = Math.floor(t / 420) % 2;
  if (mood === 'sleep') { sign('z', 30, 8 - (f % 3) * 2); if (f % 3) sign('z', 36, 4 - (f % 3)); }
  if (extra === 'music') sign(Math.floor(t / 1300) % 2 ? 'notes' : 'note', 18, up);
  if (extra === 'heart') sign('heart', 18, up);
  if (extra === 'sweat') sign('sweat', 19, up);
  return g;
}
function paint(cv, kind, id, mood, t, extra) {
  if (cv.width !== W) { cv.width = W; cv.height = H; }
  const c = cv.getContext('2d'); c.clearRect(0, 0, W, H);
  grid(kind, id, mood, t, extra).forEach((row, y) => row.forEach((col, x) => { if (col) { c.fillStyle = col; c.fillRect(x, y, 1, 1); } }));
}
globalThis.Pets = { W, H, FAMILY, grid, paint, has: (kind, id) => !!(FAMILY[kind] && FAMILY[kind][1][id]) };
})();
