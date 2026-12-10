// Procedural vegetation rules (reusable): what grows where, read only from TerrainSample, so one rule table serves
// any landscape. Plus the small painted plants the scatterer places (grass blades for the shared wind engine, flower
// clusters, moss, crack sprigs, riverbank reeds and bushes, bare-soil patches). Season and weather never move a plant:
// positions come from seeds; winter only changes how the plants look (snow lands on them in the scene's snow pass).
import {Blade} from '../hillside/grass';
import {TerrainSample, TType, sstep, clamp01} from './terrain';

type C2 = CanvasRenderingContext2D;
type RGB = [number, number, number];
export type VegConfig = {
  grass: number; flowers: number; bushes: number; moss: number; trees: number; conifers: number;   // global density knobs (1 = default)
};
export const VEG_DEFAULT: VegConfig = {grass: 1, flowers: 1, bushes: 1, moss: 1, trees: 1, conifers: 1};

// base suitability per terrain type, then shaped by the attributes (smooth curves, so zones blend, never a hard edge)
const BASE: Record<TType, {grass: number; flower: number; bush: number; tree: number; conifer: number; moss: number}> = {
  none: {grass: 0, flower: 0, bush: 0, tree: 0, conifer: 0, moss: 0},
  water: {grass: 0, flower: 0, bush: 0, tree: 0, conifer: 0, moss: 0},
  rock: {grass: 0, flower: 0, bush: 0, tree: 0, conifer: 0, moss: 0.9},
  cliff: {grass: 0.12, flower: 0, bush: 0.05, tree: 0, conifer: 0.05, moss: 0.6},
  grassland: {grass: 1, flower: 1, bush: 0.15, tree: 0.08, conifer: 0.02, moss: 0.25},
  riverbank: {grass: 1.25, flower: 0.35, bush: 0.85, tree: 0.6, conifer: 0.1, moss: 0.7},
  forest: {grass: 0.35, flower: 0.08, bush: 0.35, tree: 1, conifer: 0.35, moss: 0.5},
  foothill: {grass: 0.7, flower: 0.25, bush: 0.6, tree: 0.35, conifer: 0.5, moss: 0.3},
  slope: {grass: 0.3, flower: 0.04, bush: 0.25, tree: 0.08, conifer: 0.8, moss: 0.25},
  peak: {grass: 0.03, flower: 0, bush: 0.02, tree: 0, conifer: 0, moss: 0.1},
};
export type VegWeights = {grass: number; flower: number; bush: number; tree: number; conifer: number; moss: number};
export function vegWeights(s: TerrainSample, c: VegConfig = VEG_DEFAULT): VegWeights {
  const b = BASE[s.type], flat = 1 - sstep(0.35, 0.9, s.slope), open = 1 - s.rock;
  const high = 1 - sstep(0.5, 0.9, s.elev);                     // thinning with elevation, nothing big near the summits
  return {
    grass: c.grass * b.grass * flat * open * s.dens * (0.7 + 0.5 * s.moist),
    flower: c.flowers * b.flower * flat * open * s.dens * s.sun * (1 - 0.6 * Math.abs(s.moist - 0.5)),
    bush: c.bushes * b.bush * (1 - sstep(0.5, 0.95, s.slope)) * open * s.dens * high,
    tree: c.trees * b.tree * (1 - sstep(0.45, 0.8, s.slope)) * open * high * (0.6 + 0.6 * s.moist),
    conifer: c.conifers * b.conifer * (1 - sstep(0.6, 0.95, s.slope)) * (1 - sstep(0.62, 0.88, s.elev)) * open,
    moss: c.moss * b.moss * (0.4 + 0.6 * s.moist) * (1 - 0.4 * s.sun) * (s.type === 'rock' ? 1 : s.rock),
  };
}

// ---------- plants ----------
// grass palettes: open meadow, and the darker, richer green of wet ground
export const GRASS = {dark: ['#2c6a2e', '#357634', '#2a5f33', '#3f7e35', '#4a7a36'], tip: ['#b2da74', '#cde58a', '#dcdc7a', '#a3d06a', '#e8da8a', '#c9c27a']};
export const WET = {dark: ['#1d4a2a', '#23562c', '#1a4226', '#285e2e'], tip: ['#5f9a3c', '#6aa846', '#4f8c3a', '#78ae4e']};
// wildflower species: petal colour (the engine adds the warm centre)
export const FLOWERS = ['#f4c84a', '#f6f3ea', '#f2a7b8', '#b9a2e0', '#8fb3ea', '#f0a050', '#fbe28a'];
const hx = (c: string): RGB => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
// one blade for the shared grass engine (drawBlades): kind 0 blade, 1 wide leaf, 2 seed stalk, 3 flower
export function blade(q: () => number, x: number, y: number, sz: number, kind: number, par: number, pal = GRASS, hMul = 1, head?: string): Blade {
  const tc = pal.tip[(q() * pal.tip.length) | 0];
  const h = sz * (kind === 1 ? 0.7 : kind >= 2 ? 1.5 : 1) * (0.55 + q() * 0.75) * 1.3 * hMul;
  return {x, y, h, w: Math.max(0.7, sz * (kind === 1 ? 0.14 : 0.06) * (0.7 + q() * 0.6)), lean: (q() - 0.5) * 0.3, flex: 0.2 + q() * 0.25,
    kind, c0: pal.dark[(q() * pal.dark.length) | 0], c1: tc, t1: hx(tc), ph: q() * 6.28, par,
    head: kind === 3 ? head ?? FLOWERS[(q() * FLOWERS.length) | 0] : kind === 2 ? '#dcd5a2' : undefined};
}

// moss: soft low-contrast dabs hugging a base line, thicker in the middle, creeping a little up the surface
export function paintMoss(g: C2, x0: number, x1: number, yAt: (x: number) => number, thick: number, q: () => number, amt = 1) {
  const n = Math.round((x1 - x0) / 3 * amt);
  for (let i = 0; i < n; i++) {
    const u = q(), x = x0 + u * (x1 - x0), mid = Math.sin(Math.PI * u), y = yAt(x) - q() * thick * mid * (0.4 + 0.6 * q());
    g.fillStyle = ['#5f7a36', '#7d9644', '#4d6630', '#6c8a3c', '#3f5a2c'][(q() * 5) | 0]; g.globalAlpha = 0.25 + 0.4 * q();
    g.beginPath(); g.ellipse(x, y, 2 + q() * thick * 0.35, 1 + q() * thick * 0.16, (q() - 0.5) * 0.5, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
}
// a little plant growing out of a crack: a fan of 3-6 thin leaves, dark at the root
export function paintSprig(g: C2, x: number, y: number, s: number, q: () => number) {
  const n = 3 + Math.floor(q() * 4);
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (q() - 0.5) * 1.8, l = s * (0.6 + 0.6 * q()), tx = x + Math.cos(a) * l, ty = y + Math.sin(a) * l;
    const gr = g.createLinearGradient(x, y, tx, ty); gr.addColorStop(0, '#2a4a26'); gr.addColorStop(1, q() < 0.5 ? '#8fb456' : '#6f9a44');
    g.strokeStyle = gr; g.lineWidth = Math.max(0.8, s * 0.12); g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (q() - 0.5) * s * 0.3, y + Math.sin(a) * l * 0.5, tx, ty); g.stroke();
  }
}
// a creeping vine trailing over a surface: a wandering stem with small paired leaves
export function paintCreeper(g: C2, x: number, y: number, len: number, dir: number, q: () => number, s = 1) {
  let px = x, py = y, a = dir;
  g.lineCap = 'round';
  for (let d = 0; d < len; d += 4 * s) {
    a += (q() - 0.5) * 0.5; const nx = px + Math.cos(a) * 4 * s, ny = py + Math.sin(a) * 4 * s;
    g.strokeStyle = '#3b5a2c'; g.lineWidth = Math.max(0.7, 1.1 * s); g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
    if (q() < 0.55) { const side = q() < 0.5 ? -1 : 1, la = a + side * 1.2;
      g.fillStyle = q() < 0.5 ? '#5f8a3a' : '#7aa24a'; g.beginPath(); g.ellipse(nx + Math.cos(la) * 2.5 * s, ny + Math.sin(la) * 2.5 * s, 2.6 * s, 1.3 * s, la, 0, Math.PI * 2); g.fill(); }
    px = nx; py = ny;
  }
}
// a riverbank plant at screen size s (px of its height): reeds (thin upright blades) or a low rounded bush
export function paintBankPlant(g: C2, x: number, y: number, s: number, kind: 'reed' | 'bush' | 'sedge', q: () => number, light = 0) {
  if (kind === 'bush') {
    const n = 5 + Math.floor(q() * 6);
    g.fillStyle = 'rgba(10,26,18,0.45)'; g.beginPath(); g.ellipse(x + s * 0.15, y, s * 0.75, s * 0.14, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < n; i++) {
      const u = (q() - 0.5) * 1.1, r = s * (0.22 + 0.2 * q()), cx = x + u * s, cy = y - r * 0.8 - q() * s * 0.35 * (1 - Math.abs(u));
      const lit = clamp01(0.45 - u * 0.4 - (cy - (y - s)) / s * 0.3 + light);
      const col = lit > 0.55 ? '#5f8f3e' : lit > 0.35 ? '#3f6e35' : '#26492c';
      g.fillStyle = col; g.beginPath(); g.ellipse(cx, cy, r, r * 0.8, 0, 0, Math.PI * 2); g.fill();
      if (lit > 0.45) { g.fillStyle = 'rgba(160,200,110,0.35)'; g.beginPath(); g.ellipse(cx - r * 0.3, cy - r * 0.35, r * 0.45, r * 0.3, -0.3, 0, Math.PI * 2); g.fill(); }
    }
    return;
  }
  const n = kind === 'reed' ? 6 + Math.floor(q() * 8) : 8 + Math.floor(q() * 10);
  for (let i = 0; i < n; i++) {
    const bx = x + (q() - 0.5) * s * (kind === 'reed' ? 0.35 : 0.7), h = s * (kind === 'reed' ? 0.7 + 0.5 * q() : 0.35 + 0.35 * q()), a = (q() - 0.5) * (kind === 'reed' ? 0.35 : 0.9);
    const tx = bx + Math.sin(a) * h, ty = y - Math.cos(a) * h;
    const gr = g.createLinearGradient(bx, y, tx, ty); gr.addColorStop(0, '#1c3c24'); gr.addColorStop(1, q() < 0.4 ? '#7da64c' : kind === 'reed' ? '#5a8a3e' : '#4f7f38');
    g.strokeStyle = gr; g.lineWidth = Math.max(0.6, s * (kind === 'reed' ? 0.035 : 0.05)); g.lineCap = 'round';
    g.beginPath(); g.moveTo(bx, y); g.quadraticCurveTo(bx + Math.sin(a) * h * 0.4, y - h * 0.55, tx, ty); g.stroke();
    if (kind === 'reed' && q() < 0.25) { g.fillStyle = '#6b5434'; g.beginPath(); g.ellipse(tx, ty + h * 0.08, s * 0.025, s * 0.08, a, 0, Math.PI * 2); g.fill(); }   // a seed head
  }
}
// a patch of bare soil: warm earth dabs with a soft ragged edge and a few pebbles
export function paintSoil(g: C2, x: number, y: number, rx: number, q: () => number) {
  const n = Math.round(rx * 1.4);
  for (let i = 0; i < n; i++) {
    const a = q() * Math.PI * 2, d = Math.sqrt(q()), px = x + Math.cos(a) * d * rx, py = y + Math.sin(a) * d * rx * 0.32;
    g.fillStyle = ['#7a6446', '#8a7352', '#6a553c', '#957d5a'][(q() * 4) | 0]; g.globalAlpha = (0.3 + 0.4 * q()) * (1 - d * 0.6);
    g.beginPath(); g.ellipse(px, py, 3 + q() * rx * 0.18, 1.5 + q() * rx * 0.06, (q() - 0.5) * 0.4, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < rx / 10; i++) { const px = x + (q() - 0.5) * rx * 1.4, py = y + (q() - 0.5) * rx * 0.4, s = 1.2 + q() * 2.5;
    g.globalAlpha = 0.8; g.fillStyle = '#4e4234'; g.beginPath(); g.ellipse(px + s * 0.3, py + s * 0.4, s * 0.9, s * 0.3, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#a49480'; g.beginPath(); g.ellipse(px, py, s, s * 0.6, 0, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 1;
}

// ---------- painted wildflowers (real petals, curved stems, dark leaf bases), swaying in the shared wind ----------
// kinds: daisy (white), buttercup (gold), cosmos (pink / magenta), bell (violet-blue), coral (warm red accent).
// winter: the same flowers as dry frosted stalks and seed heads (same seeds, same places), cross-faded by `winter`
export type FlowerKind = 'daisy' | 'buttercup' | 'cosmos' | 'bell' | 'coral';
export type Flower = {x: number; y: number; s: number; kind: FlowerKind; h: number; lean: number; ph: number; par: number; col: string; tilt: number; leaves: number};
const FCOL: Record<FlowerKind, string[]> = {
  daisy: ['#f7f4ec', '#fbf8f0', '#eef0f4'], buttercup: ['#f4c22e', '#f7cf3e', '#eeb424'], cosmos: ['#f08ab8', '#d9479a', '#f4a6c8', '#c93f8c'],
  bell: ['#8f84e0', '#7b8fe6', '#a08ee8'], coral: ['#f0735a', '#e8584a', '#f68c64'],
};
export function makeFlower(q: () => number, x: number, y: number, s: number, kind: FlowerKind, par: number): Flower {
  const c = FCOL[kind];
  return {x, y, s: s * (0.8 + 0.4 * q()), kind, h: s * (1.6 + 1.6 * q()), lean: (q() - 0.5) * 0.4, ph: q() * 6.28, par, col: c[(q() * c.length) | 0], tilt: (q() - 0.5) * 0.6, leaves: 1 + ((q() * 3) | 0)};
}
const shadeHex = (c: string, k: number) => { const n = parseInt(c.slice(1), 16), f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`; };
export function drawFlowers(g: C2, F: Flower[], t: number, p: number, pan: number, winter: number, wind: (x: number, t: number) => number) {
  g.lineCap = 'round';
  for (const f of F) {
    const x = f.x - pan * f.par * p;
    if (x < -40 || x > 2000) continue;
    const wv = wind(x, t), a = f.lean + (wv * 0.5 + 0.12 * Math.sin(t * 4.2 + f.ph)) * 0.35;
    const tx = x + Math.sin(a) * f.h, ty = f.y - Math.cos(a) * f.h, cx = x + Math.sin(a * 0.4) * f.h * 0.5, cy = f.y - f.h * 0.55;
    // dark leaf base: a few long leaves fanning from the root
    for (let i = 0; i < f.leaves; i++) { const la = -Math.PI / 2 + (i - (f.leaves - 1) / 2) * 0.7 + f.tilt, ll = f.s * 1.1;
      g.fillStyle = winter > 0.5 ? '#5a5a4c' : i % 2 ? '#24482a' : '#2f5a30';
      g.beginPath(); g.moveTo(x, f.y); g.quadraticCurveTo(x + Math.cos(la - 0.35) * ll * 0.6, f.y + Math.sin(la - 0.35) * ll * 0.6, x + Math.cos(la) * ll, f.y + Math.sin(la) * ll * 0.8);
      g.quadraticCurveTo(x + Math.cos(la + 0.35) * ll * 0.6, f.y + Math.sin(la + 0.35) * ll * 0.6, x, f.y); g.fill(); }
    // stem
    g.strokeStyle = winter > 0.5 ? '#7a705c' : '#3d6a34'; g.lineWidth = Math.max(0.8, f.s * 0.09);
    g.beginPath(); g.moveTo(x, f.y); g.quadraticCurveTo(cx, cy, tx, ty); g.stroke();
    const r = f.s / 2;
    if (winter < 0.99) {
      g.globalAlpha = 1 - winter;
      const ang = a + f.tilt;
      if (f.kind === 'bell') {                                         // a nodding bell: cup hanging off the stem tip
        g.fillStyle = shadeHex(f.col, 0.72); g.beginPath(); g.ellipse(tx + r * 0.5, ty + r * 0.4, r * 0.62, r * 0.82, ang + 0.5, 0, Math.PI * 2); g.fill();
        g.fillStyle = f.col; g.beginPath(); g.ellipse(tx + r * 0.35, ty + r * 0.3, r * 0.48, r * 0.7, ang + 0.5, 0, Math.PI * 2); g.fill();
        g.fillStyle = shadeHex(f.col, 0.55); g.beginPath(); g.ellipse(tx + r * 0.75, ty + r * 0.95, r * 0.5, r * 0.16, ang + 0.5, 0, Math.PI * 2); g.fill();
      } else {
        const n = f.kind === 'daisy' ? 11 : f.kind === 'cosmos' ? 8 : f.kind === 'coral' ? 6 : 5;
        const pl = f.kind === 'daisy' ? 0.95 : f.kind === 'buttercup' ? 0.7 : 0.85, pw = f.kind === 'daisy' ? 0.2 : f.kind === 'buttercup' ? 0.48 : 0.34;
        const sq = 0.55 + 0.25 * Math.cos(f.tilt * 3);                   // seen a little from above: squashed vertically
        for (let k = 0; k < n; k++) {
          const pa = k * Math.PI * 2 / n + f.ph, px = Math.cos(pa) * r * pl * 0.55, py = Math.sin(pa) * r * pl * 0.55 * sq;
          g.fillStyle = Math.sin(pa) > 0.2 ? shadeHex(f.col, 0.8) : f.col;   // lower petals in light shade
          g.beginPath(); g.ellipse(tx + px, ty + py, r * pl * 0.5, r * pw * 0.5, Math.atan2(py, px), 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = f.kind === 'daisy' || f.kind === 'cosmos' ? '#e9b52c' : f.kind === 'buttercup' ? '#d99a1c' : '#7a2e24';
        g.beginPath(); g.ellipse(tx, ty, r * (f.kind === 'daisy' ? 0.26 : 0.2), r * 0.2 * sq * 1.3, 0, 0, Math.PI * 2); g.fill();
        if (f.kind === 'buttercup') { g.fillStyle = 'rgba(255,250,220,0.7)'; g.beginPath(); g.ellipse(tx - r * 0.25, ty - r * 0.12, r * 0.14, r * 0.07, -0.4, 0, Math.PI * 2); g.fill(); }   // glossy glint
      }
      g.globalAlpha = 1;
    }
    if (winter > 0.01) {                                               // dry seed head with a frost tip
      g.globalAlpha = winter;
      g.fillStyle = '#6e6250'; g.beginPath(); g.ellipse(tx, ty, r * 0.3, r * 0.42, a, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#eef2f7'; g.beginPath(); g.ellipse(tx - r * 0.05, ty - r * 0.25, r * 0.28, r * 0.18, a, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  }
}
