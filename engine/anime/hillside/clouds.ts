// Painterly anime cumulus, built in code: many overlapping puffs as one silhouette, one volume gradient (warm cream
// toward the sun, cool lavender away), soft lobe shadows and warm rims, a flat cool underside, brush dabs, thin
// wisps trailing off the base. Plus the soft shadow a cloud throws on the ground.
import {rng} from './grass';

type C2 = CanvasRenderingContext2D;
const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

// cx, base: centre and flat underside (px); sx: size; hz: haze (far clouds); tall < 0.9: a wide, flat cloud
export function cumulus(g: C2, cx: number, base: number, sx: number, hz: number, seed: number, tall: number, sun: {x: number; y: number}) {
  const r = rng(seed), P: [number, number, number][] = [];
  const wide = tall < 0.9 ? 1.45 : 1;
  for (let i = 0; i < 22; i++) { const u = (r() * 2 - 1) * 0.58; P.push([cx + u * 210 * sx * wide, base - (16 + r() * 12) * sx, (24 + r() * 20) * sx * (1 - 0.3 * Math.abs(u))]); }
  for (let i = 0; i < 13; i++) { const u = (r() * 2 - 1) * 0.6; P.push([cx + u * 160 * sx * wide, base - (45 + r() * 45 * tall) * sx, (28 + r() * 30) * sx * (1 - 0.35 * Math.abs(u))]); }
  for (let i = 0; i < (tall < 0.9 ? 0 : 6); i++) { const u = (r() * 2 - 1) * 0.42; P.push([cx + u * 120 * sx - 18 * sx, base - (95 + r() * 60 * tall) * sx * tall, (26 + r() * 26) * sx]); }
  const big = P.slice(22);
  for (let i = 0; i < 70; i++) {
    const [x, y, rad] = big[(r() * big.length) | 0], a = -Math.PI * (0.05 + r() * 0.9);
    P.push([x + Math.cos(a) * rad * 0.92, y + Math.sin(a) * rad * 0.92, rad * (0.16 + r() * 0.22)]);
  }
  const bw = 560 * sx * wide, bh = 340 * sx * tall, q = mk(bw, bh + 20), k = q.getContext('2d')!;
  const ox = cx - bw / 2, oy = base - bh;
  let lx = sun.x - cx, ly = -260; const ll = Math.hypot(lx, ly); lx /= ll; ly /= ll;
  const disc = (c: C2, x: number, y: number, rad: number) => { c.moveTo(x - ox + rad, y - oy); c.arc(x - ox, y - oy, rad, 0, Math.PI * 2); };
  k.fillStyle = '#fff'; k.beginPath(); for (const [x, y, rad] of P) disc(k, x, y, rad); k.fill();
  k.clearRect(0, bh - 6 * sx, bw, 40 * sx + 6);
  k.globalCompositeOperation = 'source-atop';
  const cxl = bw / 2, cyl = bh * 0.55, R = Math.max(bw, bh) * 0.5;
  const vg = k.createLinearGradient(cxl + lx * R * 0.7, cyl + ly * R * 0.7, cxl - lx * R * 0.5, cyl - ly * R * 0.4);
  vg.addColorStop(0, '#fff6e2'); vg.addColorStop(0.45, '#f8f6f3'); vg.addColorStop(0.8, '#d7d9e9'); vg.addColorStop(1, '#adb4d2');
  k.fillStyle = vg; k.fillRect(0, 0, bw, bh + 20);
  const wt = k.createLinearGradient(0, 0, 0, bh * 0.55);                 // warm sunlit tops
  wt.addColorStop(0, 'rgba(255,230,186,0.42)'); wt.addColorStop(1, 'rgba(255,230,186,0)');
  k.fillStyle = wt; k.fillRect(0, 0, bw, bh + 20);
  const sh = mk(bw, bh + 20), sk = sh.getContext('2d')!, lit = mk(bw, bh + 20), lk = lit.getContext('2d')!;
  for (const [x, y, rad] of [...big].sort((a, b) => b[1] - a[1])) {
    sk.globalCompositeOperation = 'source-over'; sk.fillStyle = 'rgba(128,136,180,0.18)'; sk.beginPath(); disc(sk, x - lx * rad * 0.25, y - ly * rad * 0.25 + rad * 0.15, rad); sk.fill();
    sk.globalCompositeOperation = 'destination-out'; sk.beginPath(); disc(sk, x, y, rad * 0.98); sk.fill();
    lk.globalCompositeOperation = 'source-over'; lk.fillStyle = 'rgba(255,247,228,0.55)'; lk.beginPath(); disc(lk, x, y, rad); lk.fill();
    lk.globalCompositeOperation = 'destination-out'; lk.beginPath(); disc(lk, x - lx * rad * 0.5, y - ly * rad * 0.5, rad * 1.05); lk.fill();
  }
  k.filter = `blur(${(3 * sx).toFixed(1)}px)`; k.drawImage(sh, 0, 0);
  k.filter = `blur(${(4 * sx).toFixed(1)}px)`; k.drawImage(lit, 0, 0); k.filter = 'none';
  const bg = k.createLinearGradient(0, bh - 60 * sx, 0, bh);
  bg.addColorStop(0, 'rgba(130,138,182,0)'); bg.addColorStop(1, 'rgba(118,126,172,0.55)');
  k.fillStyle = bg; k.fillRect(0, 0, bw, bh + 20);
  for (let i = 0; i < 420 * sx; i++) {
    const x = r() * bw, y = r() * bh, side = ((x - cxl) * lx + (y - cyl) * ly) / R;
    k.fillStyle = side > -0.1 ? `rgba(255,249,236,${0.08 + r() * 0.14})` : `rgba(128,138,182,${0.06 + r() * 0.12})`;
    k.beginPath(); k.ellipse(x, y, (6 + r() * 14) * sx, (2 + r() * 4) * sx, (r() - 0.5) * 0.7, 0, Math.PI * 2); k.fill();
  }
  if (hz > 0) { k.fillStyle = `rgba(206,226,240,${hz})`; k.fillRect(0, 0, bw, bh + 20); }
  k.globalCompositeOperation = 'source-over';
  const wc = mk(bw, bh + 20), wk = wc.getContext('2d')!; wk.filter = `blur(${(2.6 * sx).toFixed(1)}px)`;
  for (let i = 0; i < (tall < 0.9 ? 4 : 9); i++) {
    const y = bh - (10 + r() * 44) * sx, xc = bw * (0.32 + r() * 0.4), len = (35 + r() * 70) * sx;
    wk.fillStyle = `rgba(${r() < 0.5 ? '246,244,240' : '214,218,236'},${0.1 + r() * 0.12})`;
    wk.beginPath(); wk.ellipse(xc, y, len, (2 + r() * 3.5) * sx, (r() - 0.5) * 0.06, 0, Math.PI * 2); wk.fill();
  }
  k.drawImage(wc, 0, 0);
  // feathery streaks combed off the sunlit tops (downwind, right), past the silhouette
  const fc = mk(bw, bh + 20), fk = fc.getContext('2d')!; fk.filter = `blur(${(3.2 * sx).toFixed(1)}px)`;
  for (let i = 0; i < (tall < 0.9 ? 8 : 16); i++) {
    const [x, y, rad] = big[(r() * big.length) | 0], len = rad * (1 + r() * 1.4);
    fk.fillStyle = `rgba(255,246,232,${0.1 + r() * 0.1})`;
    fk.beginPath(); fk.ellipse(x - ox + len * 0.5, y - oy - rad * (0.55 + r() * 0.3), len, (2 + r() * 3) * sx, -0.08 + r() * 0.06, 0, Math.PI * 2); fk.fill();
  }
  k.globalCompositeOperation = 'source-over'; k.drawImage(fc, 0, 0);
  // soft, slightly translucent edges: keep the core, let the outline thin into the sky
  const soft = mk(bw, bh + 20), so = soft.getContext('2d')!; so.filter = `blur(${(2.2 * sx).toFixed(1)}px)`; so.drawImage(q, 0, 0);
  k.globalCompositeOperation = 'destination-in'; k.drawImage(soft, 0, 0);
  g.save(); g.globalAlpha = 0.22; g.drawImage(soft, ox, oy); g.restore();
  k.globalCompositeOperation = 'destination-out';
  const fb = k.createLinearGradient(0, bh - 10 * sx, 0, bh + 2);
  fb.addColorStop(0, 'rgba(0,0,0,0)'); fb.addColorStop(1, 'rgba(0,0,0,1)');
  k.fillStyle = fb; k.fillRect(0, bh - 10 * sx, bw, 40 * sx);
  g.save(); g.filter = `blur(${(0.7 + 1.6 * hz).toFixed(1)}px)`; g.drawImage(q, ox, oy); g.restore();
}

// a deck of clouds: [x, base, size, haze, tall][], painted once on a wide canvas (it drifts downwind)
export function cloudDeck(w: number, h: number, list: [number, number, number, number, number][], sun: {x: number; y: number}, seed: number) {
  const c = mk(w, h), g = c.getContext('2d')!;
  list.forEach(([x, b, s, hz, tall], i) => cumulus(g, x, b, s, hz, seed + i, tall, sun));
  return c;
}

// the soft shadow of a passing cloud on the ground: a ragged, feathered blob (multiply it over the land)
export function cloudShadowTex(seed: number) {
  const c = mk(1024, 360), g = c.getContext('2d')!, r = rng(seed);
  g.filter = 'blur(26px)';
  for (let i = 0; i < 26; i++) {
    const x = 200 + r() * 624, y = 120 + r() * 120, rx = 90 + r() * 170, ry = rx * (0.32 + r() * 0.2);
    g.fillStyle = `rgba(48,66,112,${0.2 + r() * 0.2})`;   // cool: shade on a sunny day is blue
    g.beginPath(); g.ellipse(x, y, rx, ry, (r() - 0.5) * 0.4, 0, Math.PI * 2); g.fill();
  }
  return c;
}
