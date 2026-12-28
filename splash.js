// The opening: the five-area wheel spins in, gathers into the app icon, the tick draws itself, then it lifts
// away to This week. About 4 seconds, once each time the app is opened (once per session in a browser). It
// holds on the first frame until the app has drawn, so loading your data can't eat the start of it. Reduce
// Motion shows just the icon, briefly. A tap skips it.
(() => {
  try { if (sessionStorage.getItem('splashSeen')) return; sessionStorage.setItem('splashSeen', '1'); } catch { /* private mode: just show it */ }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let night = false;
  try { const n = localStorage.getItem('night'), h = new Date().getHours(); night = n === 'on' || (n !== 'off' && (h >= 21 || h < 7)); } catch {}
  // five slices with small gaps, in the areas' colours: Routine, Academics, Career, Projects, Grow a tree
  const colours = ['#F4C0D1', '#B5D4F4', '#FAC775', '#CECBF6', '#C0DD97'], R = 104, r = 50, gap = 2.2;
  const pt = (a, rad) => [Math.sin(a * Math.PI / 180) * rad, -Math.cos(a * Math.PI / 180) * rad];
  const sector = (a0, a1) => { const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R), [x2, y2] = pt(a1, r), [x3, y3] = pt(a0, r); return `M${x0} ${y0}A${R} ${R} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 0 0 ${x3} ${y3}Z`; };
  const wheel = colours.map((c, i) => `<path d="${sector(i * 72 + gap / 2, (i + 1) * 72 - gap / 2)}" fill="${c}"/>`).join('') + '<circle r="44" fill="rgba(255,255,255,.85)"/>';
  const el = document.createElement('div');
  el.id = 'splash'; el.className = night ? 'night' : ''; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<div class="sp-stage"><div class="sp-wheel"><svg viewBox="-112 -112 224 224">${wheel}</svg></div>
    <div class="sp-tile"><div class="sp-icon"><div class="sp-glass"><svg viewBox="0 0 100 100"><defs><linearGradient id="sptick" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ee7a5e"/><stop offset="1" stop-color="#f09a52"/></linearGradient></defs><path d="M23 50 L42 69 L77 31"/></svg></div></div></div></div>
    <div class="sp-word">I Commit!</div>`;
  el.classList.add('wait');
  if (still) el.classList.add('still');
  document.body.appendChild(el);
  document.documentElement.classList.add('splashing');
  let gone = false;
  const done = () => { if (gone) return; gone = true; el.remove(); document.documentElement.classList.remove('splashing'); };
  el.addEventListener('animationend', (e) => { if (e.animationName === 'sp-away') done(); });
  el.addEventListener('pointerdown', () => { el.classList.add('skip'); setTimeout(done, 260); });
  const began = Date.now();
  let timed = false; // the safety timer counts from the first frame that really moves, so a slow device isn't cut off
  el.addEventListener('animationstart', () => { if (timed) return; timed = true; setTimeout(done, still ? 2400 : 5200); });
  const start = () => {
    el.classList.remove('wait');
    setTimeout(done, 12000); // in case no animation ever runs
  };
  const ready = () => { // the app has drawn its first page and the window is on screen (or we've waited long enough)
    const drawn = document.readyState === 'complete' && document.querySelector('#app[data-tab]') && document.visibilityState === 'visible';
    if (gone) return;
    if (drawn || Date.now() - began > 6000) requestAnimationFrame(() => setTimeout(start, 250));
    else setTimeout(ready, 60);
  };
  ready();
})();
