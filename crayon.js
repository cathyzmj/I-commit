// Crayon doodles for Our Tree's calendar: fruit, flowers, a sprout and a little tree, in one waxy colour.
(() => {
  function seeded(text) {
    let h = 2166136261;
    for (const ch of text) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return () => { h += 0x6d2b79f5; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const colour = '#4c7a39'; // leaf green
  // a waxy line: lots of tiny flecks across its width, with gaps where the paper shows through
  function stroke(ctx, pts, w, r, strength = 1) {
    ctx.fillStyle = colour;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], len = Math.hypot(bx - ax, by - ay) || 0.01;
      const nx = -(by - ay) / len, ny = (bx - ax) / len, steps = Math.ceil(len / 0.55);
      for (let s = 0; s < steps; s++) {
        const t = s / steps, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
        for (let k = 0; k < w * 1.7; k++) {
          if (r() < 0.16) continue;
          const off = (r() - 0.5) * w, size = 0.55 + r() * 0.75;
          ctx.globalAlpha = (0.25 + r() * 0.6) * strength;
          ctx.fillRect(x + nx * off + (r() - 0.5) * 0.5, y + ny * off + (r() - 0.5) * 0.5, size, size);
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  // colouring in: slanted back-and-forth strokes kept inside the shape
  function shade(ctx, pts, r, strength = 0.55, gap = 3.1) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), h = y1 - y0;
    ctx.save();
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.clip();
    for (let x = x0 - h; x < x1; x += gap) stroke(ctx, [[x + r() * 2, y1 + r() * 2], [x + h * 0.8 + r() * 2, y0 - r() * 2]], 2.4, r, strength);
    ctx.restore();
  }
  // ---------- shapes, drawn in a 44 × 44 box ----------
  function curve(...p) { // start point, then groups of three (a cubic)
    const out = [p[0]];
    for (let i = 1; i < p.length; i += 3) {
      const a = out[out.length - 1], [b, c, d] = [p[i], p[i + 1], p[i + 2]];
      for (let s = 1; s <= 14; s++) {
        const t = s / 14, u = 1 - t;
        out.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
          u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]]);
      }
    }
    return out;
  }
  const oval = (cx, cy, rx, ry, tilt = 0, from = 0, to = 6.55) => Array.from({ length: 34 }, (_, i) => {
    const a = from + ((to - from) * i) / 33, x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    return [cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt)];
  });
  const leaf = (x, y, dx, dy) => curve([x, y], [x + dx * 0.2 - dy * 0.55, y + dy * 0.2 + dx * 0.55], [x + dx * 0.8 - dy * 0.35, y + dy * 0.8 + dx * 0.35], [x + dx, y + dy],
    [x + dx * 0.8 + dy * 0.35, y + dy * 0.8 - dx * 0.35], [x + dx * 0.2 + dy * 0.55, y + dy * 0.2 - dx * 0.55], [x, y]);
  const DOODLES = {
    apple(c, r) {
      const body = curve([22, 16], [30, 9], [39, 16], [36, 26], [34, 37], [27, 40], [22, 37], [17, 40], [9, 37], [8, 26], [5, 16], [14, 9], [22, 16]);
      shade(c, body, r); stroke(c, body, 2.4, r);
      stroke(c, curve([22, 16], [21, 12], [22, 8], [25, 5]), 2.4, r); stroke(c, leaf(23, 11, 10, -4), 1.7, r);
    },
    cherry(c, r) {
      for (const [x, y] of [[13, 31], [30, 33]]) { const o = oval(x, y, 7.5, 7.2); shade(c, o, r, 0.7, 2.6); stroke(c, o, 2.2, r); }
      stroke(c, curve([13, 24], [14, 16], [19, 10], [26, 6]), 1.8, r); stroke(c, curve([30, 26], [31, 18], [29, 11], [26, 6]), 1.8, r);
      stroke(c, leaf(26, 7, 11, 3), 1.6, r);
    },
    strawberry(c, r) {
      const body = curve([22, 15], [34, 10], [40, 20], [33, 28], [29, 35], [25, 40], [22, 40], [19, 40], [15, 35], [11, 28], [4, 20], [10, 10], [22, 15]);
      shade(c, body, r, 0.45); stroke(c, body, 2.3, r);
      for (const [x, y] of [[16, 21], [27, 20], [22, 27], [16, 30], [28, 29], [22, 34]]) stroke(c, [[x, y], [x + 0.6, y + 1.8]], 2.2, r);
      for (const [dx, dy] of [[-10, -3], [-4, -9], [5, -9], [10, -2]]) stroke(c, leaf(22, 14, dx, dy), 1.6, r);
    },
    pear(c, r) {
      const body = curve([22, 11], [28, 11], [27, 19], [30, 23], [39, 31], [33, 41], [22, 40], [11, 41], [5, 31], [14, 23], [17, 19], [16, 11], [22, 11]);
      shade(c, body, r); stroke(c, body, 2.3, r); stroke(c, curve([22, 11], [22, 8], [23, 6], [26, 4]), 2.2, r); stroke(c, leaf(23, 7, -10, -2), 1.6, r);
    },
    lemon(c, r) {
      const body = curve([6, 28], [9, 24], [12, 14], [24, 13], [33, 13], [35, 18], [39, 17], [37, 21], [38, 31], [27, 36], [18, 40], [12, 33], [9, 32], [7, 32], [5, 30], [6, 28]);
      shade(c, body, r, 0.4); stroke(c, body, 2.3, r); stroke(c, leaf(35, 16, 4, -10), 1.7, r);
    },
    daisy(c, r) {
      for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283 - 1.2; stroke(c, oval(22 + Math.cos(a) * 8.5, 18 + Math.sin(a) * 8.5, 6.4, 3.5, a), 1.8, r); }
      const mid = oval(22, 18, 4.4, 4.4); shade(c, mid, r, 0.9, 2.2); stroke(c, mid, 1.8, r);
      stroke(c, curve([22, 31], [21, 35], [22, 39], [23, 43]), 2.1, r); stroke(c, leaf(22, 39, 10, -5), 1.5, r);
    },
    tulip(c, r) {
      const cup = curve([12, 9], [15, 13], [17, 14], [22, 7], [27, 14], [29, 13], [32, 9], [35, 22], [31, 28], [22, 28], [13, 28], [9, 22], [12, 9]);
      shade(c, cup, r); stroke(c, cup, 2.3, r); stroke(c, [[22, 28], [22, 43]], 2.2, r);
      stroke(c, leaf(22, 41, -10, -10), 1.6, r); stroke(c, leaf(22, 41, 10, -8), 1.6, r);
    },
    blossom(c, r) {
      for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283 - 1.57; const p = oval(22 + Math.cos(a) * 9.5, 22 + Math.sin(a) * 9.5, 7.2, 7.2, 0, a - 2.2, a + 2.2); shade(c, p, r, 0.3); stroke(c, p, 2, r); }
      for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283; stroke(c, [[22 + Math.cos(a) * 2.5, 22 + Math.sin(a) * 2.5], [22 + Math.cos(a) * 4.2, 22 + Math.sin(a) * 4.2]], 2.4, r); }
    },
    sprout(c, r) {
      stroke(c, curve([22, 38], [21, 33], [22, 29], [22, 25]), 2.2, r);
      for (const [dx, dy] of [[-11, -8], [11, -9]]) { const l = leaf(22, 26, dx, dy); shade(c, l, r, 0.4, 2.6); stroke(c, l, 1.8, r); }
      stroke(c, curve([11, 40], [17, 36], [28, 36], [33, 40]), 2, r);
    },
    tree(c, r) {
      const top = curve([14, 29], [5, 30], [3, 19], [11, 16], [9, 7], [19, 2], [24, 8], [31, 2], [39, 9], [35, 16], [43, 19], [40, 31], [30, 28], [27, 33], [17, 33], [14, 29]);
      shade(c, top, r, 0.32, 3.4); stroke(c, top, 2.2, r);
      stroke(c, [[19, 31], [18, 42]], 2.4, r); stroke(c, [[26, 31], [27, 42]], 2.4, r); stroke(c, [[12, 43], [33, 42]], 2, r);
      for (const [x, y] of [[14, 20], [27, 14], [31, 24], [21, 24]]) { const o = oval(x, y, 3, 3); shade(c, o, r, 1, 1.8); stroke(c, o, 1.6, r); }
    },
  };

  const FRUIT = ['apple', 'daisy', 'cherry', 'tulip', 'pear', 'blossom', 'strawberry', 'lemon'];
  const ready = (canvas, w, h) => {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    return ctx;
  };
  window.Crayon = {
    // which fruit or flower a day gets: always the same for the same date
    pick: (seed) => FRUIT[Math.floor(seeded(`pick${seed}`)() * FRUIT.length)],
    // a doodle on a square canvas; ring draws today's crayon circle round a slightly smaller one
    paint(canvas, name, seed, ring) {
      const side = canvas.clientWidth || 44, ctx = ready(canvas, side, side), r = seeded(seed + name);
      ctx.scale(side / 48, side / 48); ctx.translate(2, 2);
      if (name && DOODLES[name]) {
        ctx.save(); ctx.translate(22, 22); ctx.rotate((r() - 0.5) * 0.22); if (ring) ctx.scale(0.7, 0.7); ctx.translate(-22, -22);
        DOODLES[name](ctx, r); ctx.restore();
      }
      if (ring) stroke(ctx, oval(22, 23, 20, 19, -0.2, -0.4, 6.3), 2.2, r);
    },
    underline(canvas) {
      const ctx = ready(canvas, 150, 10);
      stroke(ctx, curve([8, 6], [44, 1], [98, 10], [142, 3]), 2.6, seeded('underline'));
    },
  };
})();
