// Highland Overlook: 1920 x 1080, 20 s, four weathers in one shot. A high mossy bluff on the left with one
// gnarled oak gripping the rocks; below, a wide valley with a winding river and dense groves; 3 receding mountain
// ranges and a steep mountainside on the right; anime cumulus banks towering in the upper right.
// Reuses the tree film engines (trees, species, grass, cumulus, hierarchical wind), rain bands and the weather
// presets (one object of numbers each). New here: mountains, the river mirror, rocks, the snow cover.
//
// Groups (back to front), each on its own canvas, graded on its own (haze, storm darkness far->near, frost sweeping
// far->near, lightning lift), particles and fog between them:
//   0 sky   1 ranges   [far fog, far rain, far snow]   2 valley (floor, river, mountainside, groves)   [rays, fog, mid rain]
//   3 bluff + oak   [motes, mid snow]   4 corner foreground (blurred)   [near rain, near snow bokeh]
// Lessons kept: no multiply onto transparent buffers, no whole-frame dimming, halation <= 0.15, clouds above the
// trees, no ripple bands, no pasted-on bushes, nothing drawn as a flat wall across the bottom.
import {W, H, setWindField, noise1, RIPPLE, wind} from '../hillside/wind';
import {plant, drawTree, clearBases, HTree, Look, REF} from '../hillside/trees';
import {makeBlades, drawBlades, Blade, rng} from '../hillside/grass';
import {cloudDeck} from '../hillside/clouds';
import {buildTree} from '../tree/paintTree2';
import {SPECIES} from '../tree/species';
import {Weather, RGB, windAt, flashAt, boltAt, PRESETS, STRIKE_T} from './weather';
import {shade, MOUNT, RIVER, SNOW as SNOW_FS, POST, ICE, WVIS, SWAY, FOGKEEP, SUBCAN} from './glPaint';
import {paintRock, RockOpts} from '../env/rock';
import {animeCloud} from '../env/cloud';
import {Terrain, TerrainSample, TType, rockField, fbm2} from '../env/terrain';
import {poisson, clusters} from '../env/scatter';
import {vegWeights, blade, GRASS, WET, FLOWERS, paintMoss, paintSprig, paintCreeper, paintBankPlant, paintSoil, Flower, FlowerKind, makeFlower, drawFlowers} from '../env/vegetation';

type C2 = CanvasRenderingContext2D;
const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sstep = (a: number, b: number, x: number) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const rgba = (c: RGB | number[], a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mixc = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export const SEC = 20;
export const HORV = 648;                                   // far valley floor: where the river comes out of the mountains
export const PAN = 130, PANY = 34;                         // camera drift right and up (px at parallax 1)
export const SUN = {x: Math.round(0.05 * W), y: Math.round(0.27 * H)};
// camera: slow steady push-in, drifting right and up, all 20 s
export function camera(t: number) { const u = t / SEC, e = u * 0.8 + 0.2 * sstep(0, 1, u); return {p: e, z: 1 + 0.085 * e}; }

// ---- ground shapes (scene x = canvas x) ----
// the bluff: a high grassy shoulder at the left, rounding over a rocky edge that drops to the bottom near 50%
export function bluffTop(x: number) {
  const u = x / W;
  const drop = clamp((u - 0.31) / 0.19);
  return 476 + 150 * sstep(0, 0.34, u) + 8 * Math.sin(x * 0.011) + 470 * Math.pow(drop, 1.35) + drop * (1 - drop) * (90 * noise1(x * 0.018 + 2) + 40 * noise1(x * 0.06));
}
const BLX: number[] = [];                                  // the bluff's right edge at each screen row
function bluffX(y: number) {
  if (!BLX.length) for (let yy = 0; yy <= H + 200; yy++) { let x = 0; while (x < W && bluffTop(x) < yy) x += 2; BLX.push(x); }
  return BLX[clamp(Math.round(y), 0, BLX.length - 1)];
}
// the rock face under the bluff's edge
const faceW = (y: number) => 26 + 0.62 * Math.max(0, y - 600);
const inFace = (x: number, y: number) => y > 600 && x > bluffX(y) - faceW(y) * (0.85 + 0.3 * noise1(y * 0.02)) && x < bluffX(y) + 4;
// the right mountainside and its foot on the valley floor
const RIGHT = (x: number) => 704 - 540 * Math.pow(clamp((x / W - 0.6) / 0.46), 0.85) + 24 * noise1(x * 0.018 + 3) + 9 * noise1(x * 0.07 + 1);
const footX = (y: number) => W * (0.6 + 0.37 * clamp((y - 704) / 376));
// the river: s = 0 far (where it leaves the mountains) .. 1 at the bottom-right
export function riverAt(s: number) {
  const y = HORV + (1110 - HORV) * Math.pow(s, 1.6);
  const x = W * (0.52 + 0.3 * s + 0.07 * Math.sin(2 * Math.PI * s * 1.1) * (0.3 + s));
  return {x, y, w: 5 + (390 - 5) * Math.pow(s, 2.3)};
}
const RIV: {x: number; y: number; w: number}[] = [];
for (let i = 0; i <= 240; i++) RIV.push(riverAt(i / 220));
export function riverNear(y: number) { let best = RIV[0]; for (const R of RIV) { if (Math.abs(R.y - y) < Math.abs(best.y - y)) best = R; } return best; }
// tree size by screen row (perspective)
const scAt = (y: number) => 0.018 + 0.17 * Math.pow(Math.max(0, y - HORV) / 432, 1.2);

// ---- the wind: the hillside wind field, scaled by the weather; storm gusts rolling left to right ----
const GUSTS: [number, number][] = [[4.6, 0.7], [5.5, 1.0], [6.4, 1.15], [7.3, 1.0], [8.2, 0.8], [9.0, 0.5]];
export function highWind(x: number, t: number) {
  const k = windAt(t), tt = t - (x / W) * 0.7;
  let g = 0;
  for (const [t0, a] of GUSTS) { const u = tt - t0; if (u > 0 && u < 6) g += a * (u < 0.4 ? (u / 0.4) ** 2 : Math.exp(-(u - 0.4) / 1.1)); }
  const storm = sstep(3.6, 5.0, t) * (1 - sstep(8.5, 10, t));
  return (k * (0.75 + 0.18 * Math.sin(t * 0.7 - x * 0.002)) + 0.55 * g * storm) * (1 + 0.12 * noise1(t * 2.2 + x * 0.006));
}

// ---------- noise: 2D value noise and ridged multifractal (sharp crests, eroded gullies) ----------
const hash2 = (i: number, j: number) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise2(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
function ridged1(x: number, oct = 5, ex = 2) {
  let sum = 0, amp = 0.5, f = 1, wt = 1;
  for (let i = 0; i < oct; i++) { let n = 1 - Math.abs(noise1(x * f + i * 13.7)); n = Math.pow(n, ex) * wt; wt = clamp(n * 1.8); sum += n * amp; f *= 2.1; amp *= 0.48; }
  return sum;
}
export function ridged2(x: number, y: number, oct = 5) {
  let sum = 0, amp = 0.5, f = 1, wt = 1;
  for (let i = 0; i < oct; i++) { let n = 1 - Math.abs(noise2(x * f + i * 7.1, y * f - i * 3.3)); n = n * n * wt; wt = clamp(n * 1.8); sum += n * amp; f *= 2.1; amp *= 0.48; }
  return sum;
}
// a soft patchy breakup mask (alpha = smoothstep(lo, hi, fBm)): snow lies in clumps, lightning catches broken edges
function breakup(scale: number, lo: number, hi: number, seed: number) {
  const c = mk(W, H), g = c.getContext('2d')!, id = g.createImageData(W, H), d = id.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const n = 0.6 * noise2(x / scale + seed, y / scale) + 0.3 * noise2(x / scale * 2.3, y / scale * 2.3 + seed) + 0.1 * noise2(x / scale * 5, y / scale * 5);
    const k = (x + y * W) * 4; d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = 255 * sstep(lo, hi, 0.5 + 0.5 * n);
  }
  g.putImageData(id, 0, 0); return c;
}
let RMAP: HTMLCanvasElement | null = null, SNAP: HTMLCanvasElement | null = null, WMAP: HTMLCanvasElement | null = null;
let FLASHMASK: HTMLCanvasElement | null = null;

// ---------- painted once ----------
type Alp = {seed: number; base: number; amp: number; freq: number; notch: number; lit: RGB; shade: RGB; haze: RGB; hk: number;
  snow: number; forest: number; mist: number; prof?: (x: number) => number; ms?: Massif; soft?: number; spur?: number;
  tree?: number; tsnow?: number; rock?: number; treeD?: number; tsz?: [number, number, number, number]; sage?: number;
  plant?: SlopePlant};   // plant: the valley forest's own trees planted on the slope (replaces the shader's tree marks)
// trees on a mountain layer: the same tree models as the valley forest, scaled by distance (s0 px tall at y0 .. s1 px
// at y1), only on the lower slope (band: share of the height from the crest), never on bare rock; positions are
// fixed per layer seed (taken from the summer layer), so summer and winter carry identical forests
type SlopePlant = {y0: number; s0: number; y1: number; s1: number; band: number; dens?: number; tint: RGB; tintK: number; snow?: boolean};   // sage: forest tinted into the range's hazy colour   // tsz: tree size by y (y0, size, y1, size)   // rock: exposed crags; treeD: forested slopes (0..1)   // tree: evergreen size (px) on this layer; tsnow: snow on their branches
// a range as a handful of individual mountains: each its own height, its own (unequal) left and right slopes and its
// own sharpness; neighbours meet in rounded saddles (smooth max), then broken-ridge detail scaled by roughness
type Massif = {n: number; h: [number, number]; hw: [number, number]; sharp: number; rough: number; fix?: [number, number][]};
function massif(m: Massif, seed: number, w: number) {
  const r = rng(seed * 101 + 7), pk: {c: number; h: number; l: number; rr: number; sh: number}[] = [];
  for (let i = 0; i < m.n; i++) {
    const c = (i + 0.15 + 0.7 * r()) / m.n * w, h = m.h[0] + (m.h[1] - m.h[0]) * Math.pow(r(), 1.4);
    pk.push({c, h, l: h * (m.hw[0] + (m.hw[1] - m.hw[0]) * r()), rr: h * (m.hw[0] + (m.hw[1] - m.hw[0]) * r()), sh: m.sharp * (0.4 + 1.2 * r())});
  }
  for (const [c, h] of m.fix ?? []) pk.push({c, h, l: h * (m.hw[0] + (m.hw[1] - m.hw[0]) * r()), rr: h * (m.hw[0] + (m.hw[1] - m.hw[0]) * r()) * 1.2, sh: m.sharp * (0.8 + 0.6 * r())});
  const out = new Float32Array(w), K = 1 / 22;
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (const P of pk) {
      const d = Math.min(1, Math.abs(x - P.c) / (x < P.c ? P.l : P.rr));
      const f = (1 - Math.min(1, P.sh)) * (1 - d * d) + Math.min(1, P.sh) * Math.pow(1 - d, 1.7);   // broad dome .. concave spire
      sum += Math.exp(P.h * f * K);
    }
    const H = Math.log(sum) / K;
    out[x] = H + m.rough * H * (0.9 * (ridged1(x / 70 + seed * 3, 4, 1.3) - 0.42) + 0.35 * noise1(x / 9 + seed));
  }
  return out;
}
// one mountain layer: a ridged-multifractal skyline (no triangles), shaded per pixel from a 2D ridged terrain whose
// gullies run downhill (lit where the ground faces the low sun on the left), plus the skyline's own slope near the
// crest; snow in the high gullies, conifers on the lower slopes, haze by depth (1 - exp(-depth * density)), mist at the foot
const MS = new Map<number, Float32Array>();
function alpLayer(o: Alp) {
  const w = W + 300, c = mk(w, H), g = c.getContext('2d')!;
  const top = new Float32Array(w + 8);
  for (let x = 0; x < w + 8; x++) {
    if (o.prof) { const b = o.prof(x); top[x] = b > 9000 ? 99999 : b - 26 * (ridged1(x / 90 + o.seed, 4) - 0.3); continue; }
    const env = 1 - o.notch * Math.exp(-Math.pow((x - 0.535 * W) / (0.17 * W), 2));
    if (o.ms) { if (!MS.has(o.seed)) MS.set(o.seed, massif(o.ms, o.seed, w + 8)); top[x] = o.base - env * MS.get(o.seed)![x]; continue; }
    top[x] = o.base - o.amp * env * (0.22 + 0.32 * (0.5 + 0.5 * noise1(x * o.freq * 0.35 + o.seed * 4)) + 0.95 * ridged1(x * o.freq + o.seed, 5, 1.3)) - o.amp * 0.09 * (ridged1(x * o.freq * 7 + o.seed * 2, 4, 1.3) - 0.4);
  }
  g.drawImage(shade(MOUNT, w, H, {uGain: o.prof ? 16 : 42, uSoft: o.soft ?? 0, uSpur: o.spur ?? 0.6, uTree: o.tree ?? 6, uTSnow: o.tsnow ?? 0, uRock: o.rock ?? 0, uTreeD: o.treeD ?? 0, uTY0: o.tsz?.[0] ?? 0, uTS0: o.tsz?.[1] ?? 0, uTY1: o.tsz?.[2] ?? 1000, uTS1: o.tsz?.[3] ?? 0, uSage: o.sage ?? 0, uSeed: o.seed, uBase: o.base, uHk: o.hk, uSnow: o.snow, uForest: o.forest, uMist: o.mist,
    uLit: o.lit.map((v) => v / 255), uShade: o.shade.map((v) => v / 255), uHaze: o.haze.map((v) => v / 255), uSpr: o.plant ? 1 : 0}, {uTop: {w: top.length, data: top}}), 0, 0);
  if (o.plant) plantSlope(c, o, top);
  return c;
}
const PLANTS = new Map<number, [number, number, number, string, number][]>();   // per layer seed: x, base y, height px, species, variant
const SPR = new Map<string, HTMLCanvasElement>();
function sprite(id: string, v: number) {                    // the forest's tree canvas, pre-shrunk by halving (clean downscale)
  const key = id + v; if (SPR.has(key)) return SPR.get(key)!;
  let cur = flat(id, v);
  while (cur.height > 200) { const n = mk(Math.ceil(cur.width / 2), Math.ceil(cur.height / 2)); n.getContext('2d')!.drawImage(cur, 0, 0, n.width, n.height); cur = n; }
  SPR.set(key, cur); return cur;
}
function plantSlope(c: HTMLCanvasElement, o: Alp, top: Float32Array) {
  const P = o.plant!, w = c.width, g = c.getContext('2d')!;
  if (!PLANTS.has(o.seed)) {
    const img = g.getImageData(0, 0, w, H).data, r = rng(Math.round(o.seed * 1000) + 77), pts: [number, number, number, string, number][] = [];
    const sz = (y: number) => P.s0 * Math.pow(P.s1 / P.s0, clamp((y - P.y0) / (P.y1 - P.y0)));
    for (let y = 0; y < H; ) {
      const h = sz(y), step = Math.max(1.4, h * 0.2);
      for (let x = r() * h * 0.3; x < w; x += h * (0.18 + 0.16 * r())) {
        const tx = top[Math.min(top.length - 1, Math.max(0, x | 0))]; if (tx > 9000 || y < tx + 3) continue;
        const e = (y - tx) / Math.max(1, o.base - tx); if (e < P.band) continue;
        const i = ((y | 0) * w + (x | 0)) * 4; if (img[i + 3] < 220) continue;
        if (!(img[i + 1] >= img[i] && img[i + 1] >= img[i + 2] * 0.97)) continue;       // grey or white = bare rock / crag: no tree
        const d = (P.dens ?? 1) * sstep(P.band, P.band + 0.18, e) * (0.6 + 0.4 * clamp(0.5 + 1.4 * fbm2(x / 90 + o.seed, y / 60)));
        if (r() > d) continue;
        const id = pick(SLOPE_MIX, r());
        pts.push([x + (r() - 0.5) * h * 0.3, y + r() * step, h * (0.75 + 0.5 * r()), id, 1 + ((r() * 3) | 0)]);
      }
      y += step;
    }
    PLANTS.set(o.seed, pts.sort((a, b) => a[1] - b[1]));
  }
  const T = mk(w, H), tk = T.getContext('2d')!;
  // small dark pockets at the foot of each tree on the slope, then the trees back to front
  g.save(); g.fillStyle = 'rgba(8,20,13,0.3)';
  for (const [x, y, h] of PLANTS.get(o.seed)!) { g.beginPath(); g.ellipse(x + h * 0.08, y, h * 0.28, h * 0.07, 0, 0, Math.PI * 2); g.fill(); }
  g.restore();
  for (const [x, y, h, id, v] of PLANTS.get(o.seed)!) {
    const sp = SPECIES[id], u = h / (1066 - (sp.cy - sp.ryT)), S = sprite(id, v);
    tk.drawImage(S, x - 337 * u, y - 1066 * u, 720 * u, 1280 * u);
  }
  // distance: tint toward the layer's colour, and the same haze the slope gets (more at the misty foot)
  tk.globalCompositeOperation = 'source-atop';
  tk.fillStyle = rgba(P.tint, P.tintK); tk.fillRect(0, 0, w, H);
  const hzAt = (y: number) => clamp(o.hk + (1 - o.hk) * (1 - Math.exp(-clamp((y - (o.base - 90)) / 130) * 2.2)) * o.mist);
  const hg = tk.createLinearGradient(0, o.base - 400, 0, o.base + 40);
  for (let k = 0; k <= 8; k++) { const y = o.base - 400 + k * 55; hg.addColorStop(k / 8, rgba(o.haze, hzAt(y))); }
  tk.fillStyle = hg; tk.fillRect(0, 0, w, H);
  tk.globalCompositeOperation = 'source-over';
  if (P.snow) {                                               // winter: snow on every top-facing edge of the crowns
    for (const [dy, a] of [[2.2, 0.95], [3.6, 0.6]] as const) {
      const K = mk(w, H), kk = K.getContext('2d')!; kk.drawImage(T, 0, 0); kk.globalCompositeOperation = 'destination-out'; kk.drawImage(T, 0, dy);
      kk.globalCompositeOperation = 'source-in'; kk.fillStyle = `rgba(236,242,250,${a})`; kk.fillRect(0, 0, w, H); tk.drawImage(K, 0, 0); }
  }
  g.drawImage(T, 0, 0);
}
const floorTop = (x: number) => HORV - 2 + 20 * noise1(x * 0.004 + 9) + 8 * noise1(x * 0.021 + 4);
// the valley floor: forest-dark everywhere (no bare lawn), a carpet of tiny crowns in perspective, a few meadows,
// a thin bank along the river
function floorCanvas() {
  const w = W + 300, c = mk(w, H), g = c.getContext('2d')!, r = rng(919);
  g.beginPath(); g.moveTo(0, H + 40); for (let x = 0; x <= w; x += 6) g.lineTo(x, floorTop(x)); g.lineTo(w, H + 40); g.closePath();
  const gr = g.createLinearGradient(0, HORV, 0, H); gr.addColorStop(0, '#7f9884'); gr.addColorStop(0.25, '#557a58'); gr.addColorStop(1, '#2f5636');
  g.fillStyle = gr; g.fill();
  g.save(); g.clip();
  g.filter = 'blur(16px)';                                             // soft meadow light and shade under the groves
  for (let i = 0; i < 60; i++) { const y = HORV + Math.pow(r(), 0.8) * 460, k = (y - HORV) / (H - HORV), x = 0.3 * W + r() * 0.8 * W, rx = (50 + r() * 140) * (0.3 + k);
    g.fillStyle = r() < 0.5 ? 'rgba(96,116,76,0.3)' : 'rgba(18,40,32,0.45)'; g.beginPath(); g.ellipse(x, y, rx, rx * 0.2, 0, 0, Math.PI * 2); g.fill(); }
  g.filter = 'none';
  g.restore();
  // sunlit meadow patches in the clearings between the groves: painted dabs, smaller with distance
  { const rp = rng(5151);
    for (let i = 0; i < 40000; i++) {
      const y = HORV + 6 + Math.pow(rp(), 1.3) * (H - HORV), x = 0.3 * W + rp() * (w - 0.3 * W), band = Math.min(4, Math.floor(5 * (y - HORV) / (1150 - HORV)));
      const cl = noise1(x * 0.0032 + y * 0.0045 + band * 2.7) + 0.35 * noise1(x * 0.011 - y * 0.02); if (cl > 0.02) continue;
      const k = 0.25 + 1.6 * clamp((y - HORV) / (H - HORV)), L = rp() + 0.4 * noise1(x * 0.02 + y * 0.05);
      g.fillStyle = L > 0.85 ? '#80905f' : L > 0.45 ? '#687d4f' : '#4e653f'; g.globalAlpha = 0.35 + rp() * 0.4;
      g.beginPath(); g.ellipse(x, y, (3 + rp() * 6) * k, (1 + rp() * 2) * k, (rp() - 0.5) * 0.3, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1; }
  // moist ground along the river: darker, richer green
  g.save(); g.filter = 'blur(10px)';
  for (const R of RIV) { if (R.y > H + 20) break; g.fillStyle = 'rgba(22,54,32,0.12)'; g.beginPath(); g.ellipse(R.x, R.y, R.w / 2 + 10 + R.w * 0.3, 3 + R.w * 0.04, 0, 0, Math.PI * 2); g.fill(); }
  g.restore();
  // feather the far edge into the mist at the mountains' feet (no hard line where the floor ends)
  g.globalCompositeOperation = 'destination-out';
  for (let x = 0; x < w; x += 4) { const ft = floorTop(x), fe = g.createLinearGradient(0, ft - 2, 0, ft + 44); fe.addColorStop(0, 'rgba(0,0,0,1)'); fe.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = fe; g.fillRect(x, ft - 10, 4, 72); }
  g.globalCompositeOperation = 'source-over';
  // rolling far groves: forested mounds of different heights rising above the far edge, a fog pocket in each dip
  { const rm = rng(3131), mh = (x: number) => 46 * Math.max(0, noise1(x * 0.0026 + 2.2)) + 20 * Math.max(0, noise1(x * 0.009 + 5)) + 6;
    for (let x = 0; x < w; x += 2.2 + rm() * 2) {
      const ft = floorTop(x), top = ft - mh(x);
      for (let y = top + rm() * 4; y < ft + 14; y += 3 + rm() * 3) {
        const h = 5 + rm() * 7, hz = 0.5 - 0.25 * clamp((y - top) / 50);
        g.fillStyle = rgba(mixc(rm() < 0.55 ? [36, 62, 56] : rm() < 0.8 ? [62, 90, 66] : [120, 112, 70], [190, 202, 216], hz), 0.96);
        g.beginPath(); if (rm() < 0.55) { g.moveTo(x, y - h); g.lineTo(x + h * 0.32, y); g.lineTo(x - h * 0.32, y); } else g.ellipse(x, y - h * 0.4, h * 0.42, h * 0.45, 0, 0, Math.PI * 2); g.closePath(); g.fill();
      }
    }
    g.filter = 'blur(14px)';
    for (let x = 0; x < w; x += 90) { if (mh(x) > 22) continue; g.fillStyle = 'rgba(206,214,228,0.55)'; g.beginPath(); g.ellipse(x, floorTop(x) + 4, 110, 16, 0, 0, Math.PI * 2); g.fill(); }
    g.filter = 'none'; }
  return c;
}
// rolling foothills between the mountain bases and the valley: higher at both sides, dipping where the river comes
// round its bend; crest lined with tiny dark conifers; feet melt into the valley
function foothillCanvas() {
  const w = W + 300, c = mk(w, H), g = c.getContext('2d')!, r = rng(2727);
  const ft = (x: number) => HORV - 4 - 70 * Math.pow(Math.abs(x - 0.55 * W) / (0.55 * W), 1.1) + Math.sin(x * 0.005) * 22 + 14 * noise1(x * 0.01 + 3) + 6 * noise1(x * 0.04);
  g.beginPath(); g.moveTo(0, HORV + 120); for (let x = 0; x <= w; x += 4) g.lineTo(x, ft(x)); g.lineTo(w, HORV + 120); g.closePath();
  const gr = g.createLinearGradient(0, HORV - 40, 0, HORV + 110); gr.addColorStop(0, '#6c8478'); gr.addColorStop(1, '#3e5c4c'); g.fillStyle = gr; g.fill();
  g.save(); g.clip();
  for (let i = 0; i < 9000; i++) {                                     // canopy painted as soft overlapping dabs, lit on top-left
    const x = r() * w, y = HORV - 80 + r() * 190, L = (r() - 0.5) * 0.5 + 0.5 * noise1(x * 0.02 + y * 0.03);
    if (fbm2(x / 140, y / 50 + 2) < -0.25 && r() < 0.75) continue;      // meadow openings between the foothill woods
    g.fillStyle = rgba(mixc(L > 0.2 ? [86, 112, 78] : L > -0.15 ? [54, 82, 64] : [32, 54, 46], [178, 192, 206], 0.3), 0.3 + r() * 0.35);
    g.beginPath(); g.ellipse(x, y, 3 + r() * 6, 2 + r() * 3.5, -0.3 + (r() - 0.5) * 0.4, 0, Math.PI * 2); g.fill();
  }
  // small evergreen clusters dotted over the foothills (blue-noise centres, a few trees each)
  { const cen = poisson(0, HORV - 70, w, HORV + 60, () => 70, 70, 2828, (x, y, q) => y > ft(x) + 4 && q < 0.45);
    const trees = clusters(cen, 2829, (_c, q) => 2 + 6 * q, () => 14, (x, y) => (y > ft(x) + 3 ? {x, y} : null)).sort((a, b) => a.y - b.y);
    for (const P of trees) { const h = 6 + r() * 8, tw = h * 0.32;
      g.fillStyle = '#24402f'; g.beginPath(); g.moveTo(P.x, P.y - h); g.lineTo(P.x + tw, P.y); g.lineTo(P.x - tw, P.y); g.closePath(); g.fill();
      g.fillStyle = '#3f6447'; g.beginPath(); g.moveTo(P.x, P.y - h); g.lineTo(P.x - tw * 0.1, P.y - h * 0.1); g.lineTo(P.x - tw, P.y); g.closePath(); g.fill(); } }
  g.restore();
  g.globalCompositeOperation = 'source-atop'; const hz = g.createLinearGradient(0, HORV - 40, 0, HORV + 40); hz.addColorStop(0, 'rgba(196,206,222,0.34)'); hz.addColorStop(1, 'rgba(196,206,222,0.12)'); g.fillStyle = hz; g.fillRect(0, 0, w, H);
  g.globalCompositeOperation = 'destination-out'; const fe = g.createLinearGradient(0, HORV + 40, 0, HORV + 100); fe.addColorStop(0, 'rgba(0,0,0,0)'); fe.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = fe; g.fillRect(0, HORV + 40, w, H);
  g.globalCompositeOperation = 'source-over';
  return c;
}
export function riverPath(g: C2) {
  g.beginPath();
  RIV.forEach((R, i) => (i ? g.lineTo(R.x - R.w / 2, R.y) : g.moveTo(R.x - R.w / 2, R.y)));
  for (let i = RIV.length - 1; i >= 0; i--) g.lineTo(RIV[i].x + RIV[i].w / 2, RIV[i].y);
  g.closePath();
}
// the steep mountainside on the right: one big summit off the right edge, forest on its lower slopes, cut along its foot
function mountainsideCanvas(snow = 60) {
  const c = alpLayer({seed: 5.15, base: 800, amp: 0, freq: 0, notch: 0, lit: [71, 104, 50], shade: [24, 48, 24], haze: [200, 210, 226], hk: 0.03, snow, forest: 1, mist: 0.3, tree: 7, rock: 1, treeD: 1, tsz: [300, 6.5, 760, 19],
    plant: {y0: 300, s0: 11, y1: 760, s1: 33, band: 0.22, tint: snow > 0 ? [150, 160, 176] : [36, 60, 36], tintK: snow > 0 ? 0.35 : 0.14, snow: snow > 0}, tsnow: snow > 0 ? 1 : 0,
    prof: (x) => (x < 0.57 * W ? 99999 : RIGHT(x)), spur: 0.15});
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.moveTo(-10, -10); g.lineTo(footX(560), -10); g.lineTo(footX(704), 704);
  for (let y = 704; y <= H + 40; y += 8) g.lineTo(footX(y), y);
  g.lineTo(-10, H + 40); g.closePath(); g.fill();
  { const fe = g.createLinearGradient(0, 728, 0, 778); fe.addColorStop(0, 'rgba(0,0,0,0)'); fe.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = fe; g.fillRect(0, 728, W + 400, H); }   // the slope's foot melts into the valley forest
  g.globalCompositeOperation = 'source-over';
  return c;
}
// the forest: hundreds of small trees on the valley floor and the mountain's foot, packed into groves with dark
// interiors (a shadow under every crown), hazed by distance, banks of the river kept clear
const FLAT = new Map<string, HTMLCanvasElement>();
const flat = (id: string, s: number) => { const k = id + s; if (!FLAT.has(k)) FLAT.set(k, buildTree(s, SPECIES[id])); return FLAT.get(k)!; };
const SLOPE_MIX: [string, number][] = [['pine', 0.45], ['fir', 0.35], ['linden', 0.1], ['birch', 0.1]];
const pick = (mix: [string, number][], q: number) => { let a = 0; for (const [id, p] of mix) { a += p; if (q < a) return id; } return mix[0][0]; };
let RIVP: Path2D | null = null, RIVC: C2 | null = null;
function inRiver(x: number, y: number) {
  if (!RIVP) { RIVP = new Path2D(); RIV.forEach((R, i) => (i ? RIVP!.lineTo(R.x - R.w / 2, R.y) : RIVP!.moveTo(R.x - R.w / 2, R.y))); for (let i = RIV.length - 1; i >= 0; i--) RIVP.lineTo(RIV[i].x + RIV[i].w / 2, RIV[i].y); RIVP.closePath(); RIVC = mk(4, 4).getContext('2d')!; }
  return RIVC!.isPointInPath(RIVP, x, y);
}
// a tree's base may stand on any dry ground in the valley; crowns of the near-bank trees then overhang the water
function canGrow(x: number, y: number, wpx: number) {
  if (y < floorTop(x) + 3) return false;
  if (x < bluffX(y) - 30) return false;                                  // behind the bluff: never seen
  if (inRiver(x, y) || inRiver(x - wpx * 0.12, y) || inRiver(x + wpx * 0.12, y)) return false;
  if (x > footX(y) && y < RIGHT(x) + 30) return false;
  return true;
}
const BROAD_MIX: [string, number][] = [['oak', 0.2], ['linden', 0.18], ['birch', 0.14], ['poplar', 0.14], ['spread', 0.12], ['teal', 0.12], ['faded', 0.1]];
const ACCENT_MIX: [string, number][] = [['autumn', 0.4], ['rust', 0.3], ['gold', 0.3]];
// the valley forest in three depth slices (far, mid, near). Each slice keeps three canvases: the shaded trees, every
// tree's own snow cap (upper 35-45% of its crown and the top of each tier) and every tree's own upper-right rim for the
// lightning (weighted by its distance to the bolt). A nearer tree erases the cap and rim of whatever it covers, so each
// silhouette stays distinct when the weather lands on it.
export type FBand = {c: HTMLCanvasElement; cap: HTMLCanvasElement; rim: HTMLCanvasElement; sw: HTMLCanvasElement};
export const FOREST_SPLIT = [712, 840];                    // scene y where far -> mid -> near
const BOLT_X = 0.73;
function forestCanvas(y0: number, y1: number): FBand[] {
  const w = W + 300, r = rng(7000 + y0);
  const bands: FBand[] = [0, 1, 2].map(() => ({c: mk(w, H), cap: mk(w, H), rim: mk(w, H), sw: mk(w, H)}));
  const bandOf = (x: number, y0: number) => { const y = y0 + 34 * noise1(x * 0.0035 + 1.7) + 14 * noise1(x * 0.011 + 4.1);   // wavy, never a ruler line
    return y < FOREST_SPLIT[0] ? 0 : y < FOREST_SPLIT[1] ? 1 : 2; };
  const SW = 760, SH = 1320;
  const scratch = mk(SW, SH), sk = scratch.getContext('2d')!, s2 = mk(SW, SH), k2 = s2.getContext('2d')!;
  type T = {x: number; y: number; id: string; v: number; s: number; dk: number};
  const trees: T[] = [], ao: [number, number, number, number][] = [];
  for (let y = y0; y < y1; ) {
    const hpx = REF * scAt(y), wpx = hpx * 0.42, step = Math.max(2.5, hpx * 0.2), band = Math.min(4, Math.floor(5 * (y - y0) / (y1 - y0)));
    for (let cx = 0.22 * W + r() * wpx * 2; cx < w + 20; cx += wpx * (1.3 + r() * 1.5)) {
      const clump = noise1(cx * 0.0032 + y * 0.0045 + band * 2.7) + 0.35 * noise1(cx * 0.011 - y * 0.02);
      const ts = highlandTerrain.sample(cx, y), thr = -0.02 - 0.2 * (ts.moist - 0.4) + (ts.type === 'slope' ? 0.12 + 0.25 * ts.elev : 0);
      if (clump + (cx > 0.84 * W && y < 820 ? 0.45 : 0) < thr) continue;                                           // organic clearings; denser by the water, sparser up the slope
      const conifer = cx > footX(y) || noise1(cx * 0.0021 + y * 0.003 + 31) > 0.12;
      const n = 5 + ((r() * 8) | 0), cy = y + r() * step;
      let placed = 0;
      for (let k = 0; k < n; k++) {
        const x = cx + (r() - 0.5) * wpx * 2.4, yy = cy + (r() - 0.5) * step * 1.6; if (!canGrow(x, yy, wpx)) continue;
        const id = r() < 0.04 ? pick(ACCENT_MIX, r()) : conifer ? pick(SLOPE_MIX, r()) : pick(BROAD_MIX, r());
        const m = REF * scAt(yy) / 818, depthIn = clamp((yy - (cy - step * 0.8)) / (step * 1.6));
        // the far rows: a rolling, uneven skyline (groves of taller trees, the odd emergent spire), never a ruler line
        const far = 1 - clamp((yy - HORV) / 90), lift = far * (1.6 * Math.max(0, noise1(x * 0.0045 + 7.3) + 0.2) + 0.8 * Math.max(0, noise1(x * 0.013 + 2.2)) + (r() < 0.12 ? 1.6 : 0));
        trees.push({x, y: yy, id: lift > 0.85 && r() < 0.6 ? pick(SLOPE_MIX, r()) : id, v: 1 + ((r() * 3) | 0),
          s: m * (0.5 + Math.pow(r(), 1.6) * 1.15) * (0.85 + 0.35 * clamp(clump)) * (1 + lift), dk: 0.6 * (1 - depthIn)}); placed++;
      }
      if (placed > 1) ao.push([cx, cy + step * 0.3, wpx * 1.6, step * 0.9]);
    }
    y += step;
  }
  // shaded near clusters overlapping the borders of the big clearing left of the river bend
  for (const [cx, cy, n] of [[905, 1050, 6], [985, 1004, 5], [1075, 1068, 6], [1150, 992, 4],
    // the bottom edge and the clearing by the lower bend: unbroken woodland across the bottom
    [840, 1092, 7], [930, 1100, 8], [1010, 1090, 8], [1095, 1104, 7], [1170, 1096, 6], [1240, 1104, 5], [1320, 905, 5], [1385, 922, 6], [1445, 945, 5], [1340, 960, 5]] as const) {
    const rc = rng(cx), wpx = REF * scAt(cy) * 0.42;
    for (let k = 0; k < n; k++) { const x = cx + (rc() - 0.5) * wpx * 1.8, yy = cy + (rc() - 0.5) * 30; if (!canGrow(x, yy, wpx)) continue;
      trees.push({x, y: yy, id: pick(rc() < 0.4 ? SLOPE_MIX : BROAD_MIX, rc()), v: 1 + ((rc() * 3) | 0), s: REF * scAt(yy) / 818 * (0.7 + rc() * 0.6), dk: 0.25 + 0.2 * rc()}); }
    ao.push([cx, cy + 8, wpx * 1.4, 14]);
  }
  // ambient occlusion under every grove first, then the trees back to front (each darker toward the grove's back)
  for (const [x, y, rx, ry] of ao) {
    if (inRiver(x, y) || inRiver(x - rx, y) || inRiver(x + rx, y)) continue;
    const g = bands[bandOf(x, y)].c.getContext('2d')!; g.save(); g.filter = 'blur(7px)'; g.fillStyle = 'rgba(8,20,13,0.72)'; g.beginPath(); g.ellipse(x + rx * 0.18, y + ry * 0.25, rx * 1.05, ry * 1.1, 0.08, 0, Math.PI * 2); g.fill(); g.restore();
  }
  trees.sort((a, b) => a.y - b.y);
  // each tree's shadow falls to the lower right (sun upper left), longer for taller trees; nearer = darker
  for (const T of trees) { const dh = 1280 * T.s, sw = 720 * T.s * 0.42; if (inRiver(T.x + sw * 0.6, T.y)) continue;
    const g = bands[bandOf(T.x, T.y)].c.getContext('2d')!; g.save(); g.filter = 'blur(3px)';
    g.fillStyle = `rgba(8,20,13,${0.4 + 0.3 * clamp((T.y - HORV) / 300)})`; g.beginPath(); g.ellipse(T.x + sw * 0.7, T.y + dh * 0.012, sw, Math.max(1.5, dh * 0.035), -0.12, 0, Math.PI * 2); g.fill(); g.restore(); }
  for (const T of trees) {
    const B = bands[bandOf(T.x, T.y)], g = B.c.getContext('2d')!, gc = B.cap.getContext('2d')!, gr = B.rim.getContext('2d')!;
    const sp = SPECIES[T.id], F = flat(T.id, T.v), dw = Math.min(SW, 720 * T.s), dh = Math.min(SH, 1280 * T.s), hz = 0.12 * (1 - clamp((T.y - HORV) / 150));
    const X = T.x - 337 * T.s, Y = T.y - 1066 * T.s, cw = Math.ceil(dw) + 2, ch = Math.ceil(dh) + 2;
    sk.setTransform(1, 0, 0, 1, 0, 0); sk.globalCompositeOperation = 'source-over'; sk.clearRect(0, 0, cw + 4, ch + 4);
    sk.drawImage(F, 0, 0, dw, dh); sk.globalCompositeOperation = 'source-atop';
    if (T.dk > 0.02) { sk.fillStyle = `rgba(10,24,22,${T.dk})`; sk.fillRect(0, 0, cw, ch); }
    { // every crown in 3D: a dark interior core low and to the right, warm sunlit dabs only on the upper-left
      const tp0 = (sp.cy - sp.ryT) * T.s, bt0 = (sp.cy + (sp.ryB ?? sp.ryT)) * T.s;
      const vg = sk.createLinearGradient(dw * 0.2, tp0, dw * 0.8, bt0);
      vg.addColorStop(0, 'rgba(255,222,150,0.3)'); vg.addColorStop(0.32, 'rgba(255,226,160,0)'); vg.addColorStop(0.5, 'rgba(14,36,22,0.35)'); vg.addColorStop(1, 'rgba(10,30,18,0.85)');
      sk.fillStyle = vg; sk.fillRect(0, 0, cw, ch); }
    if (hz > 0.02) { sk.fillStyle = `rgba(196,208,224,${hz})`; sk.fillRect(0, 0, cw, ch); }
    sk.globalCompositeOperation = 'source-over';
    g.drawImage(scratch, 0, 0, cw, ch, X, Y, cw, ch);
    // this tree hides the caps and rims of the trees behind it
    for (const q of [gc, gr]) { q.globalCompositeOperation = 'destination-out'; q.drawImage(scratch, 0, 0, cw, ch, X, Y, cw, ch); q.globalCompositeOperation = 'source-over'; }
    const top = (sp.cy - sp.ryT) * T.s, crH = (sp.ryT + (sp.ryB ?? sp.ryT)) * T.s, rr = rng((T.x * 7.1 + T.y * 3.3) | 0);
    // snow cap: top surfaces (silhouette minus itself moved down), plus the very top of the crown, cut off at 35-45%
    const fr = 0.35 + 0.1 * rr(), amt = (0.5 + 0.5 * rr()) * (0.55 + 0.45 * clamp(0.5 + noise1(T.x * 0.006 + T.y * 0.01 + 9.1))), cut = top + fr * crH;   // groves vary too
    k2.setTransform(1, 0, 0, 1, 0, 0); k2.globalCompositeOperation = 'source-over'; k2.clearRect(0, 0, cw + 4, ch + 4);
    k2.drawImage(scratch, 0, 0); k2.globalCompositeOperation = 'destination-out'; k2.drawImage(scratch, 0, Math.max(1.5, dh * 0.03));
    k2.globalCompositeOperation = 'source-over'; k2.save(); k2.beginPath(); k2.rect(0, 0, cw, top + 0.1 * crH); k2.clip(); k2.drawImage(scratch, 0, 0); k2.restore();
    k2.globalCompositeOperation = 'destination-in'; const cg = k2.createLinearGradient(0, cut - 0.06 * crH, 0, cut); cg.addColorStop(0, 'rgba(0,0,0,1)'); cg.addColorStop(1, 'rgba(0,0,0,0)'); k2.fillStyle = cg; k2.fillRect(0, 0, cw, ch);
    k2.globalCompositeOperation = 'source-in'; k2.fillStyle = `rgba(238,244,252,${amt})`; k2.fillRect(0, 0, cw, ch);
    gc.drawImage(s2, 0, 0, cw, ch, X, Y, cw, ch);
    // lightning rim: the upper-right edge of the crown (silhouette minus itself moved left-down), brightest near the bolt
    const wt = Math.pow(Math.exp(-Math.abs(T.x / W - BOLT_X) * 2.5), 3);   // the bolt's falloff, cubed so the far trees drop into shadow
    k2.globalCompositeOperation = 'source-over'; k2.clearRect(0, 0, cw + 4, ch + 4);
    k2.drawImage(scratch, 0, 0); k2.globalCompositeOperation = 'destination-out'; const dr = Math.max(1.5, dh * 0.025); k2.drawImage(scratch, -dr, dr);
    k2.globalCompositeOperation = 'destination-in'; const rg = k2.createLinearGradient(0, top, 0, top + 0.6 * crH); rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); k2.fillStyle = rg; k2.fillRect(0, 0, cw, ch);
    k2.globalCompositeOperation = 'source-in'; k2.fillStyle = `rgba(226,236,255,${wt})`; k2.fillRect(0, 0, cw, ch);
    gr.drawImage(s2, 0, 0, cw, ch, X, Y, cw, ch);
    // sway map: height in the tree (red, 0 at the base -> 1 at the top), the tree's phase (green), its size (blue)
    const ph = Math.round(rr() * 255), sz = Math.round(255 * clamp(dh / 300)), base = 1066 * T.s;
    k2.globalCompositeOperation = 'source-over'; k2.clearRect(0, 0, cw + 4, ch + 4); k2.drawImage(scratch, 0, 0);
    k2.globalCompositeOperation = 'source-in'; const hg = k2.createLinearGradient(0, base, 0, top);
    hg.addColorStop(0, `rgb(0,${ph},${sz})`); hg.addColorStop(1, `rgb(255,${ph},${sz})`); k2.fillStyle = hg; k2.fillRect(0, 0, cw, ch);
    B.sw.getContext('2d')!.drawImage(s2, 0, 0, cw, ch, X, Y, cw, ch);
  }
  return bands;
}
// the bluff: grassy shoulder, the rock face under its edge, mossy boulders, the oak's roots
let BOULD: HTMLCanvasElement | null = null, BOULD_SNOW: HTMLCanvasElement | null = null;
// four big boulders half-buried in the slope (x, base y, size)
// every rock on the slope (the three boulders + smaller companions): its own seed, proportions and lean, so no two match
// the bluff's boulders were removed (user, 2026-12-10): wildflower drifts fill the meadow instead; the list stays so
// every rock-aware rule (terrain, moss, fringes) still works for scenes that have rocks
const ROCKS: RockOpts[] = [];
// ---------- phase 2: terrain classification + procedural vegetation ----------
// The scene's own shape functions answer the terrain questions (no new terrain model): bluff top line, rock face,
// rock list, river path, valley floor, mountain foot. Vegetation reads only the TerrainSample (env/terrain.ts) through
// the shared rule table (env/vegetation.ts). Everything is seeded: the same plants stand in the same places in every
// weather; winter only lays snow on them.
const HERO_X = 0.235 * W, HERO_SX = 1.3;
const heroShade = (x: number, y: number) => Math.exp(-(((x - HERO_X - 40) / 330) ** 2)) * (1 - sstep(bluffTop(x) + 60, bluffTop(x) + 280, y));
const soilAt = (x: number, y: number) => sstep(0.46, 0.62, fbm2(x / 180 + 11, y / 90 + 4)) * (1 - rockField(ROCKS, x, y, 0.9)) * (1 - 0.5 * heroShade(x, y));
const NONE: TerrainSample = {type: 'none', elev: 0, slope: 0, moist: 0, rock: 0, dens: 0, snow: 0, sun: 1};
export const highlandTerrain: Terrain = {sample(x, y) {
  if (x < 0.56 * W && y >= bluffTop(x) && x <= bluffX(y) + 4) {                       // the bluff: meadow, rocks, cliff
    const elev = clamp(1 - (y - 470) / 610), dTop = Math.abs(bluffTop(x + 10) - bluffTop(x - 10)) / 20;
    const edge = sstep(-faceW(y) * 1.6, 0, x - bluffX(y)), slope = clamp(0.15 + 0.55 * Math.min(1, dTop) + 0.6 * edge);
    const rk = rockField(ROCKS, x, y), sh = heroShade(x, y);
    const type: TType = inFace(x, y) ? 'cliff' : rk >= 1 ? 'rock' : 'grassland';
    return {type, elev, slope: type === 'cliff' ? 0.95 : slope, moist: clamp(0.32 + 0.22 * fbm2(x / 300, y / 200) + (rk < 1 ? 0.35 * rk : 0) + 0.2 * sh),
      rock: type === 'cliff' ? 0.9 : rk >= 1 ? 1 : rk * 0.35, dens: clamp(0.62 + 0.45 * fbm2(x / 260 + 3, y / 140)) * (1 - soilAt(x, y)), snow: clamp(1 - slope * 0.7), sun: 1 - 0.55 * sh};
  }
  if (y >= floorTop(x) - 2) {                                                          // the valley
    if (inRiver(x, y)) return {...NONE, type: 'water', moist: 1};
    const R = riverNear(y), de = Math.abs(x - R.x) - R.w / 2, bankW = 8 + 0.25 * R.w + 40 * scAt(y);
    const moist = clamp(0.25 + 0.85 * Math.exp(-Math.max(0, de) / (bankW * 1.6))), dens = clamp(0.55 + 0.5 * fbm2(x / 220, y / 90 + 7));
    if (x > footX(y) && y < RIGHT(x) + 30) return {type: 'slope', elev: clamp((780 - y) / 600), slope: 0.6, moist: moist * 0.7, rock: 0.2, dens, snow: 0.7, sun: 0.8};
    const type: TType = de < bankW ? 'riverbank' : y < HORV + 40 ? 'foothill' : 'forest';
    return {type, elev: type === 'foothill' ? 0.25 : 0.1, slope: type === 'foothill' ? 0.3 : 0.08, moist, rock: 0, dens, snow: 0.8, sun: 0.85};
  }
  if (x > 0.6 * W && y > RIGHT(x)) { const elev = clamp((780 - y) / 620); return {type: elev > 0.7 ? 'peak' : 'slope', elev, slope: 0.7, moist: 0.3, rock: 0.4 + 0.5 * elev, dens: 0.5, snow: elev, sun: 0.9}; }
  if (y > 300 && y < 700) { const elev = clamp((700 - y) / 380); return {type: elev > 0.55 ? 'peak' : elev > 0.2 ? 'slope' : 'foothill', elev, slope: 0.6, moist: 0.3, rock: elev, dens: 0.5, snow: elev, sun: 0.9}; }
  return NONE;
}};
// the bluff's plants, all from the terrain: an even thin fill, blue-noise tufts of varied height, wildflower clusters
// (one species each), grass and the odd flower round every rock's foot, a few low bushes
export type BluffVeg = {grass: Blade[]; fringe: Blade[]; shrubs: HTree[]; flowers: Flower[]; fg: Flower[]};
const bSz = (y: number) => 12 + 46 * clamp((y - 470) / (H + 6 - 470));                // blade size by depth (as before)
function bluffVeg(look: Look): BluffVeg {
  const T = highlandTerrain, r = rng(6201), grass: Blade[] = [];
  const inB = (x: number, y: number) => x >= 0 && x < 0.58 * W && y >= bluffTop(x) + 2 && !inFace(x, y);
  const wAt = (x: number, y: number) => vegWeights(T.sample(x, y));
  for (let i = 0; i < 19000; i++) {
    const y = 470 + Math.pow(r(), 0.8) * (H + 6 - 470), x = r() * 0.58 * W; if (!inB(x, y)) continue;
    if (r() > 0.35 + wAt(x, y).grass * 0.75) continue;
    const q = r(); grass.push(blade(r, x, y, bSz(y), q < 0.72 ? 0 : q < 0.93 ? 1 : 2, 0.6));
  }
  const cen = poisson(0, 470, 0.58 * W, H + 6, (x, y) => 14 + bSz(y) * 0.8, 70, 6202, (x, y, q) => inB(x, y) && q < wAt(x, y).grass * 0.95);
  grass.push(...clusters(cen, 6203, (c, q) => 6 + 18 * q * wAt(c.x, c.y).grass, (c) => bSz(c.y) * 0.75, (x, y, _c, ci, q) => {
    if (!inB(x, y)) return null; const sm = T.sample(x, y); if (sm.rock >= 1) return null;
    const k = q(); return blade(q, x, y, bSz(y), k < 0.7 ? 0 : k < 0.92 ? 1 : 2, 0.6, sm.moist > 0.62 ? WET : GRASS, 0.7 + 0.7 * ((ci * 0.618) % 1)); }));
  // wildflower drifts: each drift one dominant species with a few others mixed in; blooms 5-11 px high on the bluff,
  // growing smoothly to 14-26 px toward the camera; coral only as a sparse accent
  const KINDS: FlowerKind[] = ['daisy', 'buttercup', 'cosmos', 'bell', 'daisy', 'buttercup', 'cosmos', 'bell', 'coral'];
  const bloom = (y: number) => 5 + 21 * Math.pow(clamp((y - 560) / 500), 1.3);
  const fc = poisson(0, 500, 0.56 * W, H + 10, (x, y) => 30 + bloom(y) * 3, 110, 6204, (x, y, q) => inB(x, y) && Math.abs(x - HERO_X) + (y - bluffTop(x)) > 60 && q < 0.25 + wAt(x, y).flower);
  const flowers = clusters(fc, 6205, (c, q) => 5 + 11 * q * (0.6 + 0.6 * clamp((c.y - 560) / 500)), (c) => 12 + bloom(c.y) * 2.2, (x, y, c, ci, q) => {
    if (!inB(x, y)) return null;
    const main = KINDS[(ci * 7 + 3) % KINDS.length], kind: FlowerKind = q() < 0.78 ? main : q() < 0.15 ? 'coral' : KINDS[(q() * 8) | 0];
    return makeFlower(q, x, y, bloom(y), kind, 0.6); }).sort((a, b) => a.y - b.y);
  grass.sort((a, b) => a.y - b.y);
  const fringe: Blade[] = [];
  ROCKS.forEach((R, i) => { const q = rng(6300 + i), wd = R.size * (R.wide ?? 1);
    for (let k = 0; k < 6 + R.size / 9; k++) {
      const u = q() * 2.2 - 1.1, cx = R.x + u * wd, cy = R.y + R.size * (0.12 + 0.08 * q()), n = q() < 0.3 ? 0 : 3 + Math.floor(q() * 9), tall = 0.25 + 1.1 * q() * q();
      for (let j = 0; j < n; j++) { const x = cx + (q() - 0.5) * R.size * 0.25, y = cy + q() * R.size * 0.06, kk = q();
        fringe.push(blade(q, x, y, (R.size * 0.3 * tall + bSz(y) * 0.2) * (1 - 0.4 * Math.abs(u)), kk < 0.14 ? 3 : kk < 0.75 ? 0 : 1, 0.6, WET, 0.8, kk < 0.14 ? FLOWERS[(i * 3 + k) % FLOWERS.length] : undefined)); }
    } });
  fringe.sort((a, b) => a.y - b.y);
  const sp = poisson(0, 560, 0.5 * W, H - 40, () => 260, 260, 6206, (x, y, q) => inB(x, y) && Math.abs(x - HERO_X) > 170 && rockField(ROCKS, x, y, 1.2) < 0.2 && q < wAt(x, y).bush * 3, 6);
  const shrubs = sp.map((P, i) => plant(i % 2 ? 'shrubDry' : 'shrub', 1 + i, P.x, P.y, (0.28 + 0.25 * ((i * 0.37) % 1)) * (0.6 + 0.6 * clamp((P.y - 470) / 600)), 0.6, look, 0.8));
  shrubs.sort((a, b) => a.base - b.base);
  // close-up flowers in the bottom-left corner (the foreground layer)
  const fq = rng(6600), fg: Flower[] = [];
  for (const [fx, fy, kind] of [[60, 1046, 'daisy'], [118, 1068, 'cosmos'], [176, 1038, 'daisy'], [232, 1074, 'buttercup'], [30, 1082, 'bell'], [292, 1056, 'daisy']] as const)
    fg.push(makeFlower(fq, fx, fy, 30 + 10 * fq(), kind, 1.1));
  return {grass, fringe, shrubs, flowers, fg};
}
// riverbanks: reeds and sedge at the water's edge, low bushes a little back, on darker wet ground; clusters along
// both banks (gaps between them), smaller and hazier with distance
function banksCanvas() {
  const w = W + 300, c = mk(w, H), g = c.getContext('2d')!, q = rng(6500);
  const items: [number, number, number, 'reed' | 'bush' | 'sedge', number][] = [];
  for (const side of [-1, 1]) for (let sv = 0.08; sv < 1.0; ) {
    const R = riverAt(sv), sc = scAt(R.y), sz = Math.max(4, REF * sc * (0.24 + 0.2 * q())), dens = 0.5 + 0.5 * fbm2(sv * 9 + side * 3, 0.5);
    if (q() < dens) for (let k = 0, n = 2 + Math.floor(q() * 5); k < n; k++) {
      const off = R.w / 2 + q() * (6 + R.w * 0.12 + 30 * sc), along = (q() - 0.5) * sz * 2.4;
      const x = R.x + side * off + along * 0.9, y = R.y + along * 0.15 + (q() - 0.5) * sz * 0.2;
      if (inRiver(x, y) || x < bluffX(y) - 30 || (x > footX(y) && y < RIGHT(x) + 30)) continue;
      const kind = off - R.w / 2 < 6 + R.w * 0.05 ? (q() < 0.6 ? 'reed' : 'sedge') : q() < 0.45 ? 'bush' : 'sedge';
      items.push([x, y, sz * (kind === 'bush' ? 0.9 : 1.1), kind, side < 0 ? 0.08 : -0.05]);
    }
    sv += (0.006 + 0.012 * q()) * (1.2 - sv * 0.6);
  }
  items.sort((a, b) => a[1] - b[1]);
  g.filter = 'blur(6px)'; for (const [x, y, s] of items) { g.fillStyle = 'rgba(20,48,30,0.22)'; g.beginPath(); g.ellipse(x, y, s * 1.1, s * 0.22, 0, 0, Math.PI * 2); g.fill(); } g.filter = 'none';
  for (const [x, y, s, kind, li] of items) paintBankPlant(g, x, y, s, kind, q, li);
  g.globalCompositeOperation = 'source-atop'; const hz = g.createLinearGradient(0, HORV, 0, 960); hz.addColorStop(0, 'rgba(196,208,224,0.5)'); hz.addColorStop(1, 'rgba(196,208,224,0)');
  g.fillStyle = hz; g.fillRect(0, 0, w, H); g.globalCompositeOperation = 'source-over';
  return c;
}
function bluffCanvas(heroX: number, heroY: number) {
  const w = W + 300, c = mk(w, H), g = c.getContext('2d')!, r = rng(1212);
  const shape = () => { g.beginPath(); g.moveTo(0, H + 20); for (let x = 0; x <= 0.56 * W; x += 4) g.lineTo(x, Math.min(H + 20, bluffTop(x))); g.lineTo(0.56 * W, H + 20); g.closePath(); };
  const gr = g.createLinearGradient(0, 470, 0, H);
  gr.addColorStop(0, '#a8b062'); gr.addColorStop(0.25, '#7e9a4a'); gr.addColorStop(0.6, '#56803a'); gr.addColorStop(1, '#335a2e');
  g.fillStyle = gr; shape(); g.fill();
  g.save(); shape(); g.clip();
  // warm light on the shoulder, soft swells
  g.filter = 'blur(14px)';
  for (let i = 0; i < 46; i++) {
    const x = r() * 0.5 * W, y = bluffTop(x) + 10 + r() * 380, rx = 80 + r() * 200;
    g.fillStyle = r() < 0.5 ? 'rgba(232,214,120,0.22)' : 'rgba(30,64,44,0.2)';
    g.beginPath(); g.ellipse(x, y, rx, rx * 0.18, -0.25, 0, Math.PI * 2); g.fill();
  }
  g.filter = 'none';
  // bare soil where the terrain says the ground is thin; darker damp ground round every rock's foot
  { const q = rng(6400);
    for (let i = 0; i < 2600; i++) { const x = q() * 0.55 * W, y = 480 + q() * 600; if (y < bluffTop(x) + 8 || inFace(x, y)) continue;
      const so = soilAt(x, y); if (so < 0.3 || q() > so * 0.25) continue; paintSoil(g, x, y, 6 + 26 * so * clamp((y - 470) / 600 + 0.3), q); }
    g.filter = 'blur(10px)'; for (const R of ROCKS) { const wd = R.size * (R.wide ?? 1); g.fillStyle = 'rgba(28,58,34,0.3)'; g.beginPath(); g.ellipse(R.x + 0.1 * R.size, R.y + 0.15 * R.size, wd * 1.5, R.size * 0.3, 0, 0, Math.PI * 2); g.fill(); } g.filter = 'none'; }
  // the rock face under the edge
  g.beginPath();
  for (let y = 600; y <= H + 20; y += 4) g.lineTo(bluffX(y) + 3, y);
  for (let y = H + 20; y >= 600; y -= 4) g.lineTo(bluffX(y) - faceW(y) * (0.85 + 0.3 * noise1(y * 0.02)), y);
  g.closePath();
  const rf = g.createLinearGradient(0.34 * W, 0, 0.5 * W, 0); rf.addColorStop(0, '#6e6052'); rf.addColorStop(0.5, '#54493f'); rf.addColorStop(1, '#3b3631');
  g.fillStyle = rf; g.fill();
  g.save(); g.clip();
  { const RB = rng(4545);
    for (let i = 0; i < 1600; i++) {                                     // painted strata: rotated dabs in banded rock colours, lit from the left
      const y = 604 + RB() * 480, fw = faceW(y), u = RB(), x = bluffX(y) - u * fw, band = 0.5 + 0.5 * noise1(y * 0.045 + 3), L = 0.55 * u + 0.25 * band + (RB() - 0.5) * 0.35;
      g.fillStyle = L > 0.62 ? (RB() < 0.5 ? '#a08a6e' : '#b49a78') : L > 0.38 ? (RB() < 0.5 ? '#6e5f50' : '#7a6a58') : (RB() < 0.5 ? '#3c3530' : '#4a4038');
      g.globalAlpha = 0.3 + RB() * 0.35; g.beginPath(); g.ellipse(x, y, 6 + RB() * 16, 2.5 + RB() * 5, -0.35 + (RB() - 0.5) * 0.3, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(24,20,18,0.6)'; g.lineCap = 'round';
    for (let i = 0; i < 18; i++) { const y = 610 + RB() * 460, x = bluffX(y) - RB() * faceW(y); g.lineWidth = 1 + RB() * 1.6; g.beginPath(); g.moveTo(x, y); let yy = y, xx = x; for (let k = 0; k < 6; k++) { yy += 8 + RB() * 14; xx += (RB() - 0.5) * 6; g.lineTo(xx, yy); } g.stroke(); }
    for (let i = 0; i < 22; i++) {                                       // moss streaks running down from the ledges
      const y = 610 + RB() * 440, x = bluffX(y) - RB() * faceW(y);
      const mg = g.createLinearGradient(0, y, 0, y + 50); mg.addColorStop(0, 'rgba(110,138,62,0.8)'); mg.addColorStop(1, 'rgba(110,138,62,0)');
      g.fillStyle = mg; g.beginPath(); g.ellipse(x, y + 18, 5 + RB() * 9, 22 + RB() * 18, 0, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();
  // boulders on the slope, bigger toward the camera
  g.restore();
  { const g = (BOULD = mk(w, H)).getContext('2d')!, sg = (BOULD_SNOW = mk(w, H)).getContext('2d')!;
    for (const R of ROCKS) {
      // moss creeping along the damp foot, plants in the cracks, a creeper on the bigger rocks
      // under-rock soil pit: a wide soft dark damp-earth contact shadow hugging the base
      { const wd0 = R.size * (R.wide ?? 1); g.save(); g.filter = 'blur(9px)'; g.fillStyle = 'rgba(10,15,8,0.62)'; g.beginPath(); g.ellipse(R.x + 0.04 * R.size, R.y + 0.08 * R.size, wd0 * 0.92, R.size * 0.12, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
      const info = paintRock(g, {...R, weather: 0.55}, sg), q = rng(R.seed * 13 + 1), wd = R.size * (R.wide ?? 1);
      paintMoss(g, R.x - wd * 0.9, R.x + wd * 0.85, () => R.y + R.size * 0.12 - 2, R.size * 0.22, q, 0.3 + 0.9 * vegWeights(highlandTerrain.sample(R.x, R.y - R.size * 0.3)).moss);
      if (R.size > 40) info.cracks.forEach((ck) => { if (q() < 0.6 && ck.length > 2) { const pp = ck[1 + Math.floor(q() * (ck.length - 2))]; paintSprig(g, pp[0], pp[1], R.size * 0.22, q); } });
      if (R.size > 35) for (let v = 0; v < (R.size > 80 ? 3 : 1); v++) paintCreeper(g, R.x + (q() - 0.6) * wd * 1.4, R.y + R.size * 0.12, R.size * (0.5 + 0.5 * q()), -Math.PI / 2 + (q() - 0.5) * 1.4, q, R.size / 70);
    } }
  return c;
}
// anime cumulus: one cloud per canvas so each can drift and billow on its own. Built by the shared painted-cloud
// engine (env/cloud.ts): lobes of very different sizes, noise-eroded edges, wisps, three painted tones, no cotton balls
type Cloud = {c: HTMLCanvasElement; x: number; base: number; v: number; ph: number; ox: number; oy: number};
function cloud(x: number, base: number, s: number, hz: number, tall: number, seed: number): Cloud {
  const cw = 2300, ch = 1100, cx = 1150, cb = 1000, r = rng(seed);
  const c = animeCloud({kind: 'cumulus', w: cw, h: ch, cx, base: cb, size: s * 0.6, tall: tall * 1.25, seed});   // lit from the upper left (the low sun)
  if (hz > 0) { const g = c.getContext('2d')!; g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(206,226,240,${hz})`; g.fillRect(0, 0, cw, ch); }
  return {c, x, base, v: 5 + r() * 7, ph: r() * 6.28, ox: cx, oy: cb};
}
// low cloud bands lying across the ranges (they hide parts of the slopes, so the ranges read as layered and deep)
function bandCanvas(seed: number, size: number, len: number, kind: 'bank' | 'wisp') {
  return animeCloud({kind, w: W + 700, h: 300, cx: (W + 700) / 2, base: 200, size, len, seed, tilt: 0.004, erode: 0.34,
    lit: [250, 240, 228], mid: [218, 218, 230], shd: [170, 176, 204], sun: [-0.85, -0.5]});
}
// the long dark shelf under the bank (the streaky underside the bank sits on)
function shelfCanvas() {
  const c = mk(W + 900, 260), g = c.getContext('2d')!, r = rng(4242);
  g.filter = 'blur(8px)';
  for (let i = 0; i < 40; i++) {
    const x = 400 + r() * (W + 300), y = 110 + (r() - 0.5) * 70, rx = 160 + r() * 420;
    g.fillStyle = r() < 0.6 ? `rgba(104,104,146,${0.2 + r() * 0.25})` : `rgba(236,214,206,${0.12 + r() * 0.15})`;
    g.beginPath(); g.ellipse(x, y, rx, 4 + r() * 9, 0, 0, Math.PI * 2); g.fill();
  }
  return c;
}
// god rays streaming down from under the right-hand bank
function raysCanvas() {
  const c = mk(W + 300, H), g = c.getContext('2d')!, r = rng(57);
  g.filter = 'blur(34px)';
  for (let i = 0; i < 4; i++) {
    const x0 = 1020 + i * 190 + r() * 80, w0 = 30 + r() * 30, dx = 380 + r() * 160, w1 = w0 * (2.6 + r()), y0 = 330, y1 = 1000, a = 0.24 + r() * 0.1;
    const lg = g.createLinearGradient(0, y0, 0, y1); lg.addColorStop(0, `rgba(255,236,190,${a})`); lg.addColorStop(0.55, `rgba(255,226,170,${a * 0.5})`); lg.addColorStop(1, 'rgba(255,220,160,0)');
    g.fillStyle = lg; g.beginPath(); g.moveTo(x0 - w0, y0); g.lineTo(x0 + w0, y0); g.lineTo(x0 + dx + w1, y1); g.lineTo(x0 + dx - w1, y1); g.closePath(); g.fill();
  }
  return c;
}
// snow patches: soft white blotches, denser in horizontal streaks (snow lies on tops and ledges)
function snowTexture() {
  const c = mk(W + 400, H + 300), g = c.getContext('2d')!, r = rng(6060);
  g.filter = 'blur(2.5px)';
  for (let i = 0; i < 30000; i++) {
    const x = r() * (W + 400), y = r() * (H + 300), rx = 2 + r() * r() * 10;
    if (noise1(x * 0.004 + 2) * noise1(y * 0.006 + 5) < -0.05) continue;
    g.fillStyle = `rgba(246,249,253,${0.2 + r() * 0.35})`; g.beginPath(); g.ellipse(x, y, rx, rx * (0.35 + r() * 0.3), 0, 0, Math.PI * 2); g.fill();
  }
  return c;
}
// corner foreground: a mossy rock at the bottom-left (blades at both corners are separate)
function cornerCanvas() {
  const c = mk(W + 300, H), g = c.getContext('2d')!;
  void g;   // the corner rock was removed with the bluff's stones (crisp blades and close-up flowers instead)
  return c;
}

// the storm deck: heavy, dark painterly cumulus (the hillside cloud engine, lit from straight above)
function stormDeck() {
  const w = W + 1200, h = HORV + 40, r = rng(6161), sun = {x: w * 0.5, y: -900}, list: [number, number, number, number, number][] = [];
  for (let row = 0; row < 4; row++) {
    const n = [9, 8, 7, 5][row], base = [h * 0.26, h * 0.5, h * 0.74, h * 0.98][row], s = [0.9, 1.3, 1.7, 2.3][row];
    for (let i = 0; i < n; i++) list.push([(i + r()) * w / n, base + (r() - 0.5) * h * 0.14, s * (0.7 + r() * 0.6), 0, 0.6 + r() * 0.45]);
  }
  const c = cloudDeck(w, h, list, sun, 7100);
  const o = mk(w, h), k = o.getContext('2d')!;
  // an overcast underlayer: the gaps between storm clouds are dark slate, so the clouds never read as rows
  k.filter = 'blur(40px)'; k.fillStyle = 'rgba(70,80,104,0.9)';
  for (let i = 0; i < 40; i++) { const x = r() * w, y = r() * h * 1.05, rx = 200 + r() * 400; k.beginPath(); k.ellipse(x, y, rx, rx * 0.35, 0, 0, Math.PI * 2); k.fill(); }
  k.filter = 'brightness(0.5) contrast(1.1) saturate(0.55)'; k.drawImage(c, 0, 0); k.filter = 'none';
  k.globalCompositeOperation = 'source-atop'; k.fillStyle = 'rgba(46,56,82,0.36)'; k.fillRect(0, 0, w, h);
  return o;
}
// the storm front mask: opaque on the left, a wide ragged feather (no hard band), clear on the right
function frontMask(flip = false) {
  const w = W * 3, h = HORV + 40, c = mk(w, h), g = c.getContext('2d')!, r = rng(3131);
  if (flip) { g.translate(w, 0); g.scale(-1, 1); }
  // a long soft gradient (never a straight edge), then ragged lumps on both sides of it
  const lg = g.createLinearGradient(W - 350, 0, W + 250, 0); lg.addColorStop(0, '#fff'); lg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W - 350, h); g.fillStyle = lg; g.fillRect(W - 350, 0, 600, h);
  g.filter = 'blur(50px)'; g.fillStyle = '#fff';
  for (let i = 0; i < 50; i++) { const x = W - 350 + r() * 420, y = r() * h, rx = 70 + r() * 160; g.beginPath(); g.ellipse(x, y, rx, rx * 0.5, 0, 0, Math.PI * 2); g.fill(); }
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i++) { const x = W - 560 + r() * 420, y = r() * h, rx = 60 + r() * 140; g.fillStyle = `rgba(0,0,0,${0.4 + r() * 0.5})`; g.beginPath(); g.ellipse(x, y, rx, rx * 0.45, 0, 0, Math.PI * 2); g.fill(); }
  g.filter = 'none';
  return c;
}
// soft stratus for mist and snow skies: long, lumpy, blurred (no flat bands)
function stratusCanvas() {
  const w = W + 900, h = HORV + 40, c = mk(w, h), g = c.getContext('2d')!, r = rng(5252);
  g.filter = 'blur(30px)';
  for (let i = 0; i < 70; i++) {
    const y = 40 + Math.pow(r(), 0.8) * (h - 120), x = r() * w, rx = 200 + r() * 420;
    g.fillStyle = `rgba(${r() < 0.5 ? '236,240,246' : '196,206,222'},${0.25 + r() * 0.3})`;
    g.beginPath(); g.ellipse(x, y, rx, rx * (0.12 + r() * 0.1), 0, 0, Math.PI * 2); g.fill();
  }
  return c;
}
// low fog: a long ragged band of soft lumps, cool white, feathered top and bottom
function fogCanvas(seed: number, w: number, h: number) {
  const c = mk(w, h), g = c.getContext('2d')!, r = rng(seed);
  g.filter = 'blur(30px)';
  for (let i = 0; i < 110; i++) {
    const x = r() * w, y = h * (0.56 + 0.22 * (r() + r() - 1)) - 40 * Math.max(0, noise1(x * 0.004 + seed)), rx = 120 + r() * 300;
    g.fillStyle = `rgba(232,240,246,${0.22 + r() * 0.34})`;
    g.beginPath(); g.ellipse(x, y, rx, rx * (0.12 + r() * 0.1), 0, 0, Math.PI * 2); g.fill();
  }
  g.filter = 'none'; g.globalCompositeOperation = 'destination-in';
  const fg = g.createLinearGradient(0, 0, 0, h); fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(0.42, 'rgba(0,0,0,1)'); fg.addColorStop(0.72, 'rgba(0,0,0,1)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fg; g.fillRect(0, 0, w, h);
  return c;
}
// a soft bokeh flake sprite
function bokeh() { const c = mk(64, 64), g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c; }
// a jagged forked bolt
function boltCanvas() {
  const w = 560, h = HORV, c = mk(w, h), g = c.getContext('2d')!, r = rng(8008), paths: [number, number][][] = [];
  const grow = (x: number, y: number, ang: number, len: number, d: number) => {
    const P: [number, number][] = [[x, y]];
    while (y < h * 0.6 && len > 0) {
      const st = 9 + r() * 15; ang = clamp(ang + (r() - 0.5) * 0.95, 0.45, 2.7); x += Math.cos(ang) * st; y += Math.sin(ang) * st; len -= st; P.push([x, y]);
      if (d < 2 && r() < 0.09) grow(x, y, ang + (r() < 0.5 ? -0.75 : 0.75), len * 0.32, d + 1);
    }
    paths.push(P);
  };
  grow(w * 0.55, 40, Math.PI / 2, 3000, 0);
  const stroke = (lw: number, col: string, blur: number) => {
    g.filter = blur ? `blur(${blur}px)` : 'none'; g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
    paths.forEach((P, i) => { g.lineWidth = i === paths.length - 1 ? lw : lw * 0.45; g.beginPath(); P.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); });
  };
  stroke(18, 'rgba(150,176,255,0.5)', 14); stroke(5, 'rgba(214,226,255,0.95)', 2); stroke(1.8, '#ffffff', 0);
  return c;
}



// ---------- per frame ----------
const GRP: HTMLCanvasElement[] = [], TMP: HTMLCanvasElement[] = [];
const grp = (i: number) => { while (GRP.length <= i) GRP.push(mk(W, H)); return GRP[i]; };
const tmp = (i: number) => { while (TMP.length <= i) TMP.push(mk(W, H)); const c = TMP[i], k = c.getContext('2d')!; k.setTransform(1, 0, 0, 1, 0, 0); k.globalCompositeOperation = 'source-over'; k.globalAlpha = 1; k.filter = 'none'; k.clearRect(0, 0, W, H); return c; };

// grade one group's own pixels: multiply, saturation, mix toward a haze/frost colour, add (lightning); alpha untouched
function grade(C: HTMLCanvasElement, mul: number[], sat: number, mixC: number[], mixK: number, add: number[]) {
  if (mul.every((v) => Math.abs(v - 1) < 0.002) && Math.abs(sat - 1) < 0.002 && mixK < 0.002 && add.every((v) => v < 0.5)) return;
  const c = C.getContext('2d', {willReadFrequently: true})!, id = c.getImageData(0, 0, W, H), d = id.data;
  const [mr, mg, mb] = mul, [hr, hg, hb] = mixC, [ar, ag, ab] = add;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i] * mr, g = d[i + 1] * mg, b = d[i + 2] * mb;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
    // haze/frost never turns deep shadow into flat grey: dark crevices keep most of their depth
    const u = Math.min(1, Math.max(0, (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 - 15) / 66)), mk = mixK * (0.18 + 0.82 * u * u * (3 - 2 * u)), m1 = 1 - mk;
    d[i] = r * m1 + hr * mk + ar; d[i + 1] = g * m1 + hg * mk + ag; d[i + 2] = b * m1 + hb * mk + ab;
  }
  c.putImageData(id, 0, 0);
}
// light on the edges that face a direction (sun rim from the upper left, lightning from above, frost on tops)
function edgeLight(C: HTMLCanvasElement, dx: number, dy: number, col: RGB, alpha: number, soft = 0.8, mask: HTMLCanvasElement | null = null) {
  if (alpha <= 0.01) return;
  const E = tmp(0), e = E.getContext('2d')!;
  e.drawImage(C, 0, 0); e.globalCompositeOperation = 'destination-out'; e.drawImage(C, dx, dy);
  e.globalCompositeOperation = 'source-in'; e.fillStyle = rgba(col); e.fillRect(0, 0, W, H);
  const T = tmp(1), tk = T.getContext('2d')!; tk.filter = `blur(${soft}px)`; tk.drawImage(E, 0, 0); tk.filter = 'none';
  tk.globalCompositeOperation = 'destination-in'; tk.drawImage(C, 0, 0); if (mask) tk.drawImage(mask, 0, 0);
  const c = C.getContext('2d')!; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'screen'; c.globalAlpha = Math.min(1, alpha); c.drawImage(T, 0, 0); c.restore();
}
// cool shade in the hero's crown core, away from the sun (source-atop: only on its own pixels)
function crownShade(C: HTMLCanvasElement, T: HTree, x: number, col: RGB, a: number) {
  if (a <= 0.01) return;
  const c = C.getContext('2d')!; c.save(); c.globalCompositeOperation = 'source-atop';
  const cx = x + (T.ccx - 337) * T.m + 60 * T.m, cy = T.base + (T.ccy - 1066) * T.m + 50 * T.m, R = T.cr * T.m * 1.0;
  const gr = c.createRadialGradient(cx, cy, 0, cx, cy, R); gr.addColorStop(0, rgba(col, 0.42 * a)); gr.addColorStop(0.7, rgba(col, 0.22 * a)); gr.addColorStop(1, rgba(col, 0));
  c.fillStyle = gr; c.fillRect(cx - R, cy - R, R * 2, R * 2); c.restore();
}

// particles: streaks / flakes for one depth band. Pure functions of t.
type Band = {n: number; seed: number; par: number; size: number; speed: number; alpha: number};
const RAIN: Band[] = [{n: 1400, seed: 11, par: 0.2, size: 0.7, speed: 1500, alpha: 0.22}, {n: 520, seed: 12, par: 0.45, size: 1.2, speed: 2100, alpha: 0.3}, {n: 110, seed: 13, par: 1.2, size: 2.6, speed: 2900, alpha: 0.26}];
function drawRain(g: C2, B: Band, amt: number, t: number, p: number, lean: number, col: RGB) {
  const n = Math.round(B.n * amt); if (n < 1) return;
  const r = rng(B.seed), L = B.speed * 0.028, tx = Math.tan(lean);
  g.save(); g.strokeStyle = rgba(col, B.alpha * Math.min(1, amt * 1.5)); g.lineWidth = B.size; g.lineCap = 'round';
  if (B.par > 1) g.filter = 'blur(1.6px)';
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const x0 = r() * (W + 600), y0 = r() * (H + 400), v = B.speed * (0.85 + r() * 0.3);
    const y = ((y0 + v * t) % (H + 400)) - 200, x = ((x0 + v * tx * t - PAN * B.par * p) % (W + 600) + W + 600) % (W + 600) - 300;
    g.moveTo(x, y); g.lineTo(x - L * tx, y - L);
  }
  g.stroke(); g.restore();
}
const SNOW: Band[] = [{n: 1500, seed: 21, par: 0.2, size: 1.5, speed: 34, alpha: 0.85}, {n: 420, seed: 22, par: 0.6, size: 4.2, speed: 60, alpha: 0.95}, {n: 22, seed: 23, par: 1.3, size: 34, speed: 95, alpha: 0.55}];
function drawSnow(g: C2, B: Band, amt: number, t: number, p: number, drift: number, bok?: HTMLCanvasElement) {
  if (amt <= 0.01) return;
  const r = rng(B.seed);
  g.save(); g.fillStyle = `rgba(250,252,255,${B.alpha * amt})`; g.globalAlpha = 1;
  for (let i = 0; i < B.n; i++) {
    const x0 = r() * (W + 600), y0 = r() * (H + 200), v = B.speed * (0.7 + r() * 0.6), ph = r() * 6.28, sw = 10 + r() * 26, s = B.size * (0.6 + r() * 0.8);
    const y = ((y0 + v * t) % (H + 200)) - 100;
    const x = ((x0 + drift * B.speed * 0.6 * t + sw * Math.sin(t * (0.6 + r() * 0.8) + ph) - PAN * B.par * p) % (W + 600) + W + 600) % (W + 600) - 300;
    if (bok) { g.globalAlpha = B.alpha * amt * (0.6 + 0.4 * r()); g.drawImage(bok, x - s, y - s, s * 2, s * 2); continue; }
    g.beginPath(); g.arc(x, y, s, 0, 6.283); g.fill();
  }
  g.restore();
}
function drawMotes(g: C2, amt: number, t: number, p: number) {
  if (amt <= 0.01) return;
  const r = rng(404);
  g.save(); g.globalCompositeOperation = 'screen';
  for (let i = 0; i < 60; i++) {
    const a = 0.45 + r() * 0.6, d = 220 + r() * 900, ph = r() * 6.28, sz = 0.8 + r() * r() * 2.4, dep = 0.3 + r() * 0.7;
    const x = SUN.x + Math.cos(a) * d + 16 * Math.sin(t * 0.3 + ph) + t * 5 * dep - PAN * p * dep * 0.6;
    const y = SUN.y + Math.sin(a) * d + 10 * Math.sin(t * 0.45 + ph * 1.3) - t * 2 * dep;
    const al = amt * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 1.4 + ph * 3))) * Math.max(0.2, 1 - d / 1200);
    g.fillStyle = `rgba(255,236,190,${al * 0.18})`; g.beginPath(); g.arc(x, y, sz * 3, 0, 6.283); g.fill();
    g.fillStyle = `rgba(255,242,210,${al * 0.8})`; g.beginPath(); g.arc(x, y, sz, 0, 6.283); g.fill();
  }
  g.restore();
}


export type Highland = {
  ranges: HTMLCanvasElement[]; rangesW: HTMLCanvasElement[]; foot: HTMLCanvasElement; snowTex: HTMLCanvasElement; floor: HTMLCanvasElement; side: HTMLCanvasElement; sideBare: HTMLCanvasElement; forest: FBand[]; bluff: HTMLCanvasElement; corner: HTMLCanvasElement;
  clouds: Cloud[]; bands: HTMLCanvasElement[]; shelf: HTMLCanvasElement; rays: HTMLCanvasElement;
  deck: HTMLCanvasElement; front: HTMLCanvasElement; back: HTMLCanvasElement; stratus: HTMLCanvasElement;
  fogA: HTMLCanvasElement; fogB: HTMLCanvasElement; bok: HTMLCanvasElement; bolt: HTMLCanvasElement;
  VT: HTree[]; hero: HTree; veg: BluffVeg; banks: HTMLCanvasElement; lip: Blade[]; fgL: Blade[]; fgR: Blade[];
};
export function paintHighland(): Highland {
  RIPPLE.on = false;
  setWindField(highWind);
  const LOOK_V: Look = {filter: 'saturate(0.95) brightness(0.96)', hz: 0.08, hzCol: '#d3e2e8', blur: 0.1};
  const LOOK_B: Look = {filter: 'brightness(0.97)', hz: 0, hzCol: '#cfe3e6', blur: 0};
  // near groves: the closest rows of the valley forest, alive in the wind (poplars and birches lean hard in the storm)
  const VT: HTree[] = [], r = rng(31337);
  const NEAR_MIX: [string, number][] = [['oak', 0.18], ['linden', 0.18], ['birch', 0.16], ['poplar', 0.16], ['pine', 0.1], ['fir', 0.08], ['autumn', 0.05], ['rust', 0.05], ['gold', 0.04]];
  for (let i = 0, n = 0; i < 900 && n < 46; i++) {
    const y = 1090 + Math.pow(r(), 0.8) * 120, x = 0.3 * W + r() * 0.85 * W, sc = scAt(y), wpx = REF * sc * 0.42;
    if (!canGrow(x, y, wpx)) continue;
    if (x > footX(y) - 40) continue;
    const id = pick(NEAR_MIX, r());
    VT.push(plant(id, 1 + ((r() * 4) | 0), x, y, sc * (0.85 + r() * 0.3), 0.42, LOOK_V, 0.7)); n++;
  }
  const LOOK_D: Look = {filter: 'saturate(0.85) brightness(0.55)', hz: 0, hzCol: '#d3e2e8', blur: 0.1};
  for (const [fx, fy, fs, id] of [[0.915, 1165, 1.5, 'fir'], [0.955, 1120, 1.9, 'pine'], [0.99, 1185, 2.2, 'fir'], [1.03, 1140, 2.4, 'pine']] as const)
    VT.push(plant(id, 3, fx * W, fy, scAt(fy) * fs, 0.42, LOOK_D, 0.7));
  VT.sort((a, b) => a.base - b.base);
  clearBases();
  // the hero: one massive gnarled oak on the bluff, crown reaching toward 44%
  const hx = 0.235 * W, hy = bluffTop(hx) + 52;
  // the hero is the hillside engine's hero tree: slim, smoothly tapered trunk, same wind rig;
  // a little denser and a little wider so the crown reads full here
  const hero = plant('hero', 4, hx, hy, 1.15, 0.6, LOOK_B, 1, {girth: 2.1, dens: 1.9, bunches: 6, cy: 600, ryT: 290, ryB: 240});
  clearBases();
  // summer: every range green, receding into hazy teal-green with distance (no snow); winter: the snowy ranges
  const rangesG = [
    alpLayer({seed: 10, base: 620, amp: 330, freq: 1 / 520, notch: 0, lit: [147, 173, 162], shade: [120, 148, 136], haze: [150, 178, 178], hk: 0.42, snow: 0, forest: 0, mist: 0.9,
      ms: {n: 8, h: [130, 280], hw: [1.15, 1.9], sharp: 0.38, rough: 0.06, fix: [[1250, 305], [760, 245]]}, soft: 0.07, spur: 0.55}),
    alpLayer({seed: 11, base: 640, amp: 290, freq: 1 / 430, notch: 0.1, lit: [132, 162, 148], shade: [96, 128, 120], haze: [150, 178, 178], hk: 0.22, snow: 0, forest: 0.3, mist: 0.8, tree: 4,
      ms: {n: 7, h: [110, 240], hw: [1.2, 2.0], sharp: 0.42, rough: 0.07, fix: [[1560, 280], [980, 200]]}, soft: 0.06, spur: 0.5}),
    alpLayer({seed: 12, base: 668, amp: 230, freq: 1 / 330, notch: 0.4, lit: [130, 158, 120], shade: [75, 105, 83], haze: [188, 204, 206], hk: 0.12, snow: 0, forest: 1, mist: 0.35, tree: 4.4, treeD: 1, sage: 0.55, plant: {y0: 450, s0: 6, y1: 668, s1: 9, band: 0.38, tint: [112, 136, 104], tintK: 0.5},
      ms: {n: 8, h: [90, 210], hw: [0.95, 1.7], sharp: 0.55, rough: 0.11, fix: [[880, 250], [1130, 205]]}, soft: 0.025, spur: 0.8}),
    alpLayer({seed: 13, base: 700, amp: 175, freq: 1 / 250, notch: 0.65, lit: [124, 152, 112], shade: [70, 100, 78], haze: [186, 202, 204], hk: 0.05, snow: 0, forest: 1, mist: 0.3, tree: 5, treeD: 1, rock: 0.5, sage: 0.45, plant: {y0: 520, s0: 7, y1: 700, s1: 10, band: 0.3, tint: [104, 128, 94], tintK: 0.45},
      ms: {n: 10, h: [60, 165], hw: [0.8, 1.5], sharp: 0.7, rough: 0.17, fix: [[700, 170], [1010, 150]]}, soft: 0, spur: 1}),
  ];
  const rangesW = [
    // DISTANT: two broad, soft massifs (wide slopes, rounded crowns, soft light/shade, deep haze)
    alpLayer({seed: 10, base: 620, amp: 330, freq: 1 / 520, notch: 0, lit: [236, 222, 216], shade: [150, 158, 196], haze: [206, 212, 234], hk: 0.62, snow: 130, forest: 0, mist: 0.9,
      ms: {n: 8, h: [130, 280], hw: [1.15, 1.9], sharp: 0.38, rough: 0.06, fix: [[1250, 305], [760, 245]]}, soft: 0.07, spur: 0.55}),
    alpLayer({seed: 11, base: 640, amp: 290, freq: 1 / 430, notch: 0.1, lit: [242, 220, 204], shade: [112, 126, 176], haze: [198, 208, 232], hk: 0.26, snow: 90, forest: 0, mist: 0.8,
      ms: {n: 7, h: [110, 240], hw: [1.2, 2.0], sharp: 0.42, rough: 0.07, fix: [[1560, 280], [980, 200]]}, soft: 0.06, spur: 0.5}),
    // MIDDLE: recognisable slopes and shoulders, one sharper summit, broken ridges
    alpLayer({seed: 12, base: 668, amp: 230, freq: 1 / 330, notch: 0.4, lit: [222, 204, 160], shade: [80, 98, 128], haze: [198, 208, 230], hk: 0.13, snow: 52, forest: 1, mist: 0.35, tree: 4.4, treeD: 1, sage: 0.55, tsnow: 1, plant: {y0: 450, s0: 6, y1: 668, s1: 9, band: 0.38, tint: [150, 160, 178], tintK: 0.5, snow: true},
      ms: {n: 8, h: [90, 210], hw: [0.95, 1.7], sharp: 0.55, rough: 0.11, fix: [[880, 250], [1130, 205]]}, soft: 0.025, spur: 0.8}),
    // NEAR: rocky crags and buttresses, crisp light, forest at the foot
    alpLayer({seed: 13, base: 700, amp: 175, freq: 1 / 250, notch: 0.65, lit: [178, 172, 116], shade: [52, 72, 74], haze: [196, 206, 222], hk: 0.05, snow: 0, forest: 1, mist: 0.3, tree: 5, treeD: 1, rock: 0.5, sage: 0.45, tsnow: 1, plant: {y0: 520, s0: 7, y1: 700, s1: 10, band: 0.3, tint: [146, 156, 174], tintK: 0.45, snow: true},
      ms: {n: 10, h: [60, 165], hw: [0.8, 1.5], sharp: 0.7, rough: 0.17, fix: [[700, 170], [1010, 150]]}, soft: 0, spur: 1}),
  ];
  const sideBare = mountainsideCanvas(0);                   // summer first: it fixes where the slope's trees stand
  RMAP = mk(W, H); SNAP = mk(W, H); WMAP = mk(W, H); FLASHMASK = breakup(38, 0.4, 0.66, 9.1);
  return {
    ranges: rangesG, rangesW, foot: foothillCanvas(), floor: floorCanvas(), snowTex: snowTexture(), sideBare, side: mountainsideCanvas(), forest: forestCanvas(HORV + 2, 1150), bluff: bluffCanvas(hx, hy), corner: cornerCanvas(),
    clouds: [cloud(1500, 330, 2.4, 0, 1.5, 701), cloud(1190, 296, 1.5, 0.05, 1.2, 702), cloud(1830, 268, 1.8, 0.03, 1.25, 703),
      cloud(2030, 352, 1.3, 0.05, 1.1, 704), cloud(930, 286, 0.9, 0.14, 1.1, 705), cloud(1560, 150, 1.4, 0.04, 1.1, 706),
      cloud(250, 430, 1.0, 0.08, 0.9, 707), cloud(760, 120, 1.0, 0.05, 1.0, 708), cloud(-80, 210, 1.2, 0.06, 1.0, 709)],
    bands: [bandCanvas(811, 0.55, 1500, 'bank'), bandCanvas(812, 0.6, 1300, 'wisp'), bandCanvas(813, 0.45, 900, 'bank')],
    shelf: shelfCanvas(), rays: raysCanvas(),
    deck: stormDeck(), front: frontMask(), back: frontMask(true), stratus: stratusCanvas(),
    fogA: fogCanvas(71, W + 900, 300), fogB: fogCanvas(72, W + 900, 420), bok: bokeh(), bolt: boltCanvas(),
    VT, hero,
    veg: bluffVeg(LOOK_B), banks: banksCanvas(),
    lip: makeBlades({seed: 43, w: 0.56 * W, y0: 590, y1: H, n: 3600, size0: 18, size1: 52, par: () => 0.6, hz: 0, clumps: 140, plain: true,
      skip: (x, y) => y < bluffTop(x) || x > bluffX(y) + 6 || x < bluffX(y) - faceW(y) * 0.55}),
    fgL: makeBlades({seed: 41, w: 0.2 * W, y0: H * 0.88, y1: H + 40, n: 90, size0: 40, size1: 110, par: () => 1.1, hz: 0, plain: true,
      skip: (x, y) => x > 0.13 * W - (H - y) * 0.4}),
    fgR: makeBlades({seed: 42, w: W + 150, y0: H * 0.88, y1: H + 40, n: 50, size0: 80, size1: 200, par: () => 1.1, hz: 0, plain: true,
      skip: (x) => x < 0.84 * W}),
  };
}
// a leafy weed at the bottom-right corner, swaying in the wind
function weeds(g: C2, t: number, p: number) {
  const r = rng(515);
  for (let i = 0; i < 16; i++) {
    const bx = 0.86 * W + r() * 0.16 * W, hgt = 160 + r() * 300, lean = -0.05 - r() * 0.35, wd = 5 + r() * 6;
    const wv = highWind(bx, t), sway = 0.1 * wv + 0.06 * Math.sin(t * 2.1 + i) * (0.3 + wv);
    const x0 = bx - PAN * 1.1 * p, y0 = H + 20, pts: [number, number][] = [];
    for (let k = 0; k <= 12; k++) { const u = k / 12, a = lean * u + (lean * 0.8 + sway) * u * u; pts.push([x0 + Math.sin(a) * hgt * u, y0 - Math.cos(a) * hgt * u]); }
    g.fillStyle = i % 3 ? '#1c2a1e' : '#263a26'; g.beginPath();
    pts.forEach(([x, y], k) => { const ww = wd * (1 - k / 12); return k ? g.lineTo(x - ww, y) : g.moveTo(x - ww, y); });
    for (let k = 12; k >= 0; k--) { const ww = wd * (1 - k / 12); g.lineTo(pts[k][0] + ww, pts[k][1]); }
    g.closePath(); g.fill();
  }
}

let GRAIN: HTMLCanvasElement | null = null, HAL: HTMLCanvasElement | null = null, CLD: HTMLCanvasElement | null = null;
const SLATE = [0.34, 0.4, 0.54];
const darkAt = (w: Weather, i: number) => clamp(w.dark * 1.8 - 0.8 * ((i - 1) / 3));      // far -> near
const frostAt = (w: Weather, i: number) => clamp(w.frost * 1.5 - 0.5 * ((i - 1) / 3));    // cold grade (haze, colour) far -> near
const snowAt = (w: Weather, i: number) => clamp(((w.frost - 0.3) / 0.55) * 1.2 - 0.3 * ((i - 1) / 3));   // snow cover: none in mist
const HAZE_D = [0, 0.3, 0.1, 0.02, 0];
const FROST_D = [0, 0.26, 0.06, 0.05, 0.04];
const FLASH_D = [0, 0.2, 0.18, 0.15, 0.12];
const PY = [0.05, 0.12, 0.32, 0.6, 1.1];                    // vertical drift per group (camera rising)

// view options for the episode's explainer shots (set just before a composite, reset after):
// cam = a native close-up (zoom z on scene point fx, fy, put at the frame centre), flakes = each snow layer on/off,
// capture = keep a copy of every graded layer (LAYERS) for the exploded-layer shot, mask = the storm front's mask shown white
export const VIEW: {cam: null | {z: number; fx: number; fy: number}; flakes: [number, number, number]; capture: boolean; mask: number} = {cam: null, flakes: [1, 1, 1], capture: false, mask: 0};
export const LAYERS: HTMLCanvasElement[] = [];
export const LAYER_Y = {far: 0, near: 0};                  // screen y of the valley forest's far/mid and mid/near splits
let MASKC: HTMLCanvasElement | null = null;
// wt = the weather clock (defaults to t; differs when a shot pins or scrubs the weather while the camera runs on)
export function compositeHighland(out: HTMLCanvasElement, S: Highland, t: number, w: Weather, flash = flashAt(t), bolt = boltAt(t), wt = t) {
  setWindField(highWind);
  const o = out.getContext('2d')!, cam0 = camera(t), p = cam0.p, cv = VIEW.cam, z = cam0.z * (cv ? cv.z : 1);
  const CX = cv ? cv.fx : W * 0.5, CY = cv ? cv.fy : H * 0.56, SX = cv ? W * 0.5 : CX, SY = cv ? H * 0.5 : CY;
  const Mi = (i: number) => new DOMMatrix().translate(SX, SY).scale(z, z).translate(-CX, -CY).translate(0, PANY * PY[i] * p);
  const begin = (i: number) => { const C = grp(i), k = C.getContext('2d')!; k.setTransform(1, 0, 0, 1, 0, 0); k.globalCompositeOperation = 'source-over'; k.globalAlpha = 1; k.filter = 'none'; k.clearRect(0, 0, W, H); k.setTransform(Mi(i)); return k; };
  const warm = w.warmth, wm = [1 + 0.08 * warm, 1 + 0.01 * warm, 1 - 0.15 * warm];
  const lay = (i: number, after?: (C: HTMLCanvasElement) => void) => {
    const C = grp(i), s = darkAt(w, i), sl = SLATE.map((v) => 1 - s * (1 - v));
    const fr = frostAt(w, i) * FROST_D[i], hk = clamp(w.haze * HAZE_D[i] + fr);
    const mixC = w.hazeCol.map((v, k) => v * (1 - fr) + [228, 236, 246][k] * fr);
    const fl = flash * FLASH_D[i] * 255;
    grade(C, sl.map((v, k) => v * w.exposure * wm[k]), w.sat * (1 - 0.5 * frostAt(w, i)), mixC, hk, [fl * 0.8, fl * 0.88, fl]);
    if (after) after(C);
    if (VIEW.capture) { if (!LAYERS[i]) LAYERS[i] = mk(W, H); const lk = LAYERS[i].getContext('2d')!; lk.clearRect(0, 0, W, H); lk.drawImage(C, 0, 0); }
    o.save(); o.setTransform(1, 0, 0, 1, 0, 0); o.drawImage(C, 0, 0); o.restore();
  };
  // snow settles on every top edge (and thickens as the cover sweeps in)
  const snowCap = (C: HTMLCanvasElement, i: number, _dy: number) => {
    const f = snowAt(w, i); if (f <= 0.01) return;
    const par = [0, 0.1, 0.3, 0.6, 1.1][i];
    const gnd = new Float32Array(W);                                     // screen y of the ground line (bluff: below the crest)
    for (let x = 0; x < W; x++) gnd[x] = i === 3 ? (bluffTop((x - SX) / z + CX + PAN * 0.6 * p) + 6 + PANY * PY[3] * p - CY) * z + SY : -1e5;
    const G = shade(SNOW_FS, W, H, {uF: f, uZ: z, uCe: [CX, CY], uSc: [SX, SY], uOff: [PAN * par * p, -PANY * PY[i] * p], uSeedG: i * 3.7, uRiv: i === 2 ? 1 : 0, uCap: i === 1 ? 0.45 : 1, uUp: i >= 3 ? 0 : 1, uYh: Mi(2).transformPoint(new DOMPoint(0, HORV)).y, uIcy: i >= 2 ? 1 : 0, uOak: i === 3 ? 1 : 0, uCrownY: Mi(3).transformPoint(new DOMPoint(0, 150)).y}, {uC: C, uR: WMAP!, uGnd: {w: W, data: gnd}});
    const c = C.getContext('2d')!; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'copy'; c.drawImage(G, 0, 0); c.restore();
  };

  const sunX = (SUN.x - PAN * 0.03 * p - CX) * z + SX, sunY = (SUN.y - CY) * z + SY;
  LAYER_Y.far = Mi(2).transformPoint(new DOMPoint(0, FOREST_SPLIT[0])).y; LAYER_Y.near = Mi(2).transformPoint(new DOMPoint(0, FOREST_SPLIT[1])).y;
  const rimD = 2.4;

  o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, W, H);
  // ---- 0 sky ----
  {
    const k = begin(0), sx = -PAN * 0.03 * p;
    const gr = k.createLinearGradient(0, 0, 0, HORV);
    gr.addColorStop(0, rgba(w.skyTop)); gr.addColorStop(0.55, rgba(w.skyMid)); gr.addColorStop(1, rgba(w.skyHor));
    k.fillStyle = gr; k.fillRect(-300, -300, W + 600, HORV + 500);
    if (w.sunVis > 0.01) {
      k.save(); k.globalCompositeOperation = 'screen';
      for (const [rad, a] of [[760, 0.34], [300, 0.5], [100, 0.9]] as const) {
        const sg = k.createRadialGradient(SUN.x + sx, SUN.y, 0, SUN.x + sx, SUN.y, rad);
        sg.addColorStop(0, rgba(w.sunCol, a * w.sunVis * (0.35 + 0.65 * w.glow))); sg.addColorStop(1, rgba(w.sunCol, 0));
        k.fillStyle = sg; k.fillRect(-300, -300, W + 600, HORV + 500);
      }
      k.restore();
      k.fillStyle = rgba([255, 252, 240], w.sunVis); k.beginPath(); k.arc(SUN.x + sx, SUN.y, 34, 0, 6.283); k.fill();
    }
    if (w.cumulus > 0.01) {
      // each cloud drifts at its own pace and billows (a slow breathing scale about its flat base); rim-lit by the sun
      if (!CLD) CLD = mk(W, H);
      const ck = CLD.getContext('2d')!; ck.setTransform(1, 0, 0, 1, 0, 0); ck.globalCompositeOperation = 'source-over'; ck.clearRect(0, 0, W, H);
      ck.setTransform(Mi(0));
      
      S.clouds.forEach((Cl, i) => {
        const b = 1 + 0.022 * Math.sin(t * 0.42 + Cl.ph) + 0.004 * t, x = Cl.x + t * Cl.v - PAN * 0.05 * p;
        ck.save(); ck.translate(x, Cl.base); ck.scale(b, 1 + (b - 1) * 1.6); ck.drawImage(Cl.c, -Cl.ox, -Cl.oy); ck.restore();
      });
      ck.setTransform(1, 0, 0, 1, 0, 0);
      if (w.warmth > 0.05) {
        ck.globalCompositeOperation = 'source-atop';
        const wg = ck.createLinearGradient(0, 0, 0, HORV); wg.addColorStop(0, 'rgba(255,214,170,0)'); wg.addColorStop(0.5, `rgba(255,190,140,${0.14 * w.warmth})`); wg.addColorStop(1, `rgba(250,160,120,${0.34 * w.warmth})`);
        ck.fillStyle = wg; ck.fillRect(0, 0, W, H);
        ck.globalCompositeOperation = 'source-over';
      }
      edgeLight(CLD, 3.5, 3, [255, 246, 226], 0.15 + 0.45 * w.rim, 1.4);           // crisp bright rim on the sun side (the clouds carry their own)
      k.save(); k.setTransform(1, 0, 0, 1, 0, 0); k.globalAlpha = w.cumulus; k.drawImage(CLD, 0, 0); k.restore();
    }
    if (w.overcast > 0.01) { k.globalAlpha = w.overcast; k.drawImage(S.stratus, -400 + t * 8 - PAN * 0.04 * p, 0); k.globalAlpha = 1; }
    if (w.deck > 0.01) {
      // the storm front: an opaque storm sky + heavy clouds, sweeping in from the left and clearing off to the right
      const D = tmp(2), dk = D.getContext('2d')!, st = PRESETS.storm;
      const sk = dk.createLinearGradient(0, 0, 0, HORV); sk.addColorStop(0, rgba(st.skyTop)); sk.addColorStop(0.55, rgba(st.skyMid)); sk.addColorStop(1, rgba(st.skyHor));
      dk.fillStyle = sk; dk.fillRect(0, 0, W, HORV + 60);
      const leaving = wt > STRIKE_T + 0.3 && w.deck < 1;
      dk.drawImage(S.deck, -500 + t * 14 - PAN * 0.05 * p + (leaving ? (1 - w.deck) * 520 : 0), -20);
      const MK = tmp(3), mkc = MK.getContext('2d')!; mkc.fillStyle = '#fff';
      if (!leaving) { const cx = -1300 + w.deck * (W + 2500), x0 = cx - W; mkc.drawImage(S.front, x0, 0); if (x0 > 0) mkc.fillRect(0, 0, x0 + 1, HORV + 60); }
      else mkc.fillRect(0, 0, W, HORV + 60);
      if (VIEW.mask > 0) { if (!MASKC) MASKC = mk(W, H); const mc = MASKC.getContext('2d')!; mc.clearRect(0, 0, W, H); mc.drawImage(MK, 0, 0); }
      dk.globalCompositeOperation = 'destination-in'; dk.drawImage(MK, 0, 0);
      k.save(); k.setTransform(1, 0, 0, 1, 0, 0); if (leaving) k.globalAlpha = w.deck * w.deck * (3 - 2 * w.deck); k.drawImage(D, 0, 0); k.restore();
    }
    if (flash > 0.01) {
      const bx = 0.73 * W;
      k.save(); k.setTransform(1, 0, 0, 1, 0, 0); k.globalCompositeOperation = 'screen';
      const cg = k.createRadialGradient(bx, HORV * 0.25, 0, bx, HORV * 0.25, 900); cg.addColorStop(0, `rgba(190,206,255,${0.7 * flash})`); cg.addColorStop(1, 'rgba(190,206,255,0)');
      k.fillStyle = cg; k.fillRect(0, 0, W, H);
      k.fillStyle = `rgba(150,164,200,${0.3 * flash})`; k.fillRect(0, 0, W, H);
      if (bolt > 0) { k.globalAlpha = bolt; k.filter = 'blur(10px)'; k.drawImage(S.bolt, bx - 300, 0); k.filter = 'blur(3px)'; k.drawImage(S.bolt, bx - 300, 0); k.filter = 'none'; k.drawImage(S.bolt, bx - 300, 0); }
      k.restore();
    }
    const C = grp(0); grade(C, [w.exposure, w.exposure, w.exposure], 1, [0, 0, 0], 0, [0, 0, 0]);
    if (VIEW.capture) { if (!LAYERS[0]) LAYERS[0] = mk(W, H); const lk = LAYERS[0].getContext('2d')!; lk.clearRect(0, 0, W, H); lk.drawImage(C, 0, 0); }
    o.drawImage(C, 0, 0);
  }
  // ---- 1 mountain ranges (three, each with its own parallax) ----
  {
    const k = begin(1);
    // ranges back to front with low cloud bands lying between them: parts of each range vanish behind cloud
    const bandA = 0.9 * (1 - 0.35 * w.deck);
    const band = (i: number, y: number, v: number, a: number) => { k.globalAlpha = a * bandA; k.drawImage(S.bands[i], -350 + t * v - PAN * 0.08 * p, y - 200); k.globalAlpha = 1; };
    const snR = snowAt(w, 1);
    S.ranges.forEach((R, i) => {
      k.drawImage(R, -PAN * (0.07 + 0.03 * i) * p, 0);
      if (snR > 0.01) { k.globalAlpha = snR; k.drawImage(S.rangesW[i], -PAN * (0.07 + 0.03 * i) * p, 0); k.globalAlpha = 1; }   // white only in winter
      if (i === 0) band(0, 585, 7, 0.4);             // across the distant massifs' lower slopes
      if (i === 1) band(2, 610, 5, 0.6);   // a thin wisp higher up, a bank over the second range's foot
    });
    const C = grp(1);
    edgeLight(C, rimD, rimD * 0.6, w.rimCol, w.rim * 0.15, 0.8);
    snowCap(C, 1, 2.5);
    lay(1, (G) => edgeLight(G, -4, 4, [226, 236, 255], flash * 1.1, 2.6, FLASHMASK));
    o.save(); o.setTransform(Mi(1));
    if (w.fog > 0.01) { o.globalAlpha = Math.min(1, w.fog * 0.8); o.drawImage(S.fogA, -600 + t * 10 - PAN * 0.12 * p, 520); o.globalAlpha = 1; }
    o.restore();
    drawRain(o, RAIN[0], w.rain, t, p, 0.21 + 0.06 * Math.min(1.5, highWind(W * 0.5, t) - 0.4), [196, 206, 222]);
    drawSnow(o, SNOW[0], w.snow * VIEW.flakes[0], t, p, w.wind);
  }
  // ---- 2 valley: floor, river mirror, mountainside, the forest ----
  {
    const k = begin(2), ox = -PAN * 0.3 * p;
    k.drawImage(S.floor, ox, 0);
    // the river: the sky above, mirrored, darkened as water; shimmer in the sun, rings in the rain, a flash of lightning
    {
      const M2 = Mi(2), yh = M2.transformPoint(new DOMPoint(0, HORV)).y;
      const Mr = tmp(5), mrk = Mr.getContext('2d')!; mrk.drawImage(grp(0), 0, 0); mrk.drawImage(grp(1), 0, 0);   // what the water mirrors
      const mg = RMAP!.getContext('2d')!; mg.setTransform(1, 0, 0, 1, 0, 0); mg.fillStyle = '#000'; mg.fillRect(0, 0, W, H); mg.setTransform(M2); mg.translate(ox, 0);
      for (let i = 0; i < RIV.length - 1; i++) {                          // river map: red = across the water, blue = inside
        const A = RIV[i], B = RIV[i + 1], cx = (A.x + B.x) / 2, hw = (A.w + B.w) / 4, gr = mg.createLinearGradient(cx - hw, 0, cx + hw, 0);
        gr.addColorStop(0, 'rgb(0,0,255)'); gr.addColorStop(1, 'rgb(255,0,255)'); mg.fillStyle = gr;
        mg.beginPath(); mg.moveTo(A.x - A.w / 2, A.y - 0.6); mg.lineTo(A.x + A.w / 2, A.y - 0.6); mg.lineTo(B.x + B.w / 2, B.y + 0.6); mg.lineTo(B.x - B.w / 2, B.y + 0.6); mg.closePath(); mg.fill();
      }
      const sunny = w.sunVis * w.glow, gc: number[] = flash > 0.05 ? [240, 246, 255] : sunny > 0.2 ? mixc([255, 214, 140], w.sunCol, 0.4) : [196, 204, 214];
      const G = shade(RIVER, W, H, {uYh: yh, uT: t, uGl: 0.06 + 0.7 * sunny + 1.2 * flash, uDark: 0.3 * (1 - w.sunVis) * (1 - w.frost), uFlash: flash, uRain: clamp(w.rain * 1.3), uIce: clamp(w.frost * 2.2),
        uSteel: w.sunVis * (1 - w.frost), uSkyTop: w.skyTop.map((v) => v / 255), uDeep: mixc([12, 30, 22], w.hazeCol, 0.12).map((v) => v / 255), uGlint: gc.map((v) => v / 255)}, {uMir: Mr, uMap: RMAP!});
      const R = tmp(4), rk = R.getContext('2d')!; rk.drawImage(G, 0, 0);
      if (w.rain > 0.01) {                                               // rain rings on the water
        rk.save(); rk.setTransform(M2); rk.translate(ox, 0); rk.globalCompositeOperation = 'source-atop'; const rr = rng(9090);
        for (let i = 0; i < 420 * w.rain; i++) {
          const s = Math.pow(rr(), 0.7), R0 = riverAt(s), ph = (t * 1.7 + rr()) % 1, x = R0.x + (rr() - 0.5) * R0.w * 0.9, rad = (1 + R0.w * 0.04) * (0.3 + ph * 1.6);
          rk.strokeStyle = `rgba(214,226,240,${0.45 * (1 - ph) * w.rain})`; rk.lineWidth = 0.8; rk.beginPath(); rk.ellipse(x, R0.y, rad, rad * 0.3, 0, 0, Math.PI * 2); rk.stroke();
        }
        rk.restore();
      }
      k.save(); k.setTransform(1, 0, 0, 1, 0, 0); k.filter = 'blur(1.4px)'; k.drawImage(R, 0, 0); k.filter = 'none'; k.drawImage(R, 0, 0); k.restore();   // a 2-4 px feathered edge
      { const sk = SNAP!.getContext('2d')!; sk.globalCompositeOperation = 'copy'; sk.drawImage(grp(2), 0, 0); sk.globalCompositeOperation = 'source-over'; }
    }
    k.drawImage(S.banks, ox, 0);                                          // riverbank plants (after the water, so they overhang its edge)
    k.drawImage(S.foot, -PAN * 0.22 * p, 0);
    k.drawImage(S.sideBare, -PAN * 0.24 * p, 0);                       // its snowy ridge only whitens in the snow act
    { const sn = snowAt(w, 2); if (sn > 0.01) { k.globalAlpha = sn; k.drawImage(S.side, -PAN * 0.24 * p, 0); k.globalAlpha = 1; } }
    const C = grp(2);
    const wvis = () => { const V = shade(WVIS, W, H, {}, {uC: C, uSnap: SNAP!, uMap: RMAP!}), wk = WMAP!.getContext('2d')!; wk.globalCompositeOperation = 'copy'; wk.drawImage(V, 0, 0); wk.globalCompositeOperation = 'source-over'; };
    wvis(); snowCap(C, 2, 2);                                             // drifts on the open ground only, never over the trees
    { const sk = SNAP!.getContext('2d')!; sk.globalCompositeOperation = 'copy'; sk.drawImage(C, 0, 0); sk.globalCompositeOperation = 'source-over'; }   // the ground as it is now, to find the water the trees leave visible
    const fx = -PAN * 0.32 * p, f2 = frostAt(w, 2), capK = clamp((w.frost - 0.3) / 0.55), icy = 0.75 * clamp((f2 - 0.1) / 0.7);
    const M2 = Mi(2);
    const band = (b: number) => {                                         // one depth slice: icy tint, its own snow caps, its own lightning rims
      const B = S.forest[b], T = tmp(6), tk = T.getContext('2d')!; tk.setTransform(M2);
      if (icy > 0.01) tk.filter = `saturate(${1 - icy}) brightness(${1 - 0.32 * icy})`;
      tk.drawImage(B.c, fx, 0); tk.filter = 'none';
      if (icy > 0.01) { tk.save(); tk.setTransform(1, 0, 0, 1, 0, 0); tk.globalCompositeOperation = 'source-atop'; tk.fillStyle = `rgba(34,60,62,${0.42 * icy})`; tk.fillRect(0, 0, W, H); tk.restore(); }
      if (capK > 0.01) { tk.globalAlpha = capK; tk.drawImage(B.cap, fx, 0); tk.globalAlpha = 1; }
      if (flash > 0.01) { tk.globalCompositeOperation = 'screen'; tk.globalAlpha = Math.min(1, flash); tk.drawImage(B.rim, fx, 0); tk.globalAlpha = 1; tk.globalCompositeOperation = 'source-over'; }
      const SM = tmp(8), smk = SM.getContext('2d')!; smk.setTransform(M2); smk.drawImage(B.sw, fx, 0);
      const Sw = shade(SWAY, W, H, {uT: t, uWind: 0.25 + w.wind, uZ: z}, {uC: T, uS: SM});
      k.save(); k.setTransform(1, 0, 0, 1, 0, 0); k.drawImage(Sw, 0, 0); k.restore();
    };
    const fogSheet = (y: number, h: number, a: number, dx: number, keepK = 1) => {   // a soft drifting fog sheet, feathered top and bottom
      if (w.fog < 0.01) return;
      const F = tmp(2), fk = F.getContext('2d')!; fk.setTransform(M2); fk.drawImage(S.fogB, dx, y - 230, W + 900, 420); fk.drawImage(S.fogB, dx * 0.6 - 700, y - 200, W + 900, 380);
      fk.setTransform(1, 0, 0, 1, 0, 0); fk.globalCompositeOperation = 'destination-in';
      const y0 = M2.transformPoint(new DOMPoint(0, y - h)).y, y1 = M2.transformPoint(new DOMPoint(0, y + h)).y, vg = fk.createLinearGradient(0, y0, 0, y1);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(0.4, 'rgba(0,0,0,1)'); vg.addColorStop(0.65, 'rgba(0,0,0,0.9)'); vg.addColorStop(1, 'rgba(0,0,0,0)');
      fk.fillStyle = vg; fk.fillRect(0, 0, W, H);
      const FK = shade(FOGKEEP, W, H, {uK: keepK}, {uC: C, uF: F});                // attenuated by the shadow depth underneath
      k.save(); k.setTransform(1, 0, 0, 1, 0, 0); k.globalAlpha = Math.min(1, w.fog * a); k.drawImage(FK, 0, 0); k.restore();
    };
    band(0);
    fogSheet(712, 110, 1.0, -500 + t * 12 - PAN * 0.3 * p, 0.15);         // dense valley fog over the far rows: swallows their feet evenly (no hard band edge)
    band(1);
    fogSheet(840, 95, 0.65, -300 - t * 9 - PAN * 0.34 * p);              // lighter drifting mist through the middle rows
    band(2);
    // the nearest, live trees: each gets its own snow cap and lightning rim from its own silhouette
    for (const T of S.VT) {
      if (capK < 0.01 && flash < 0.01 && icy < 0.01) { drawTree(k, T, t, p, PAN); continue; }
      const V = tmp(7), vk = V.getContext('2d')!; vk.setTransform(M2); drawTree(vk, T, t, p, PAN); vk.setTransform(1, 0, 0, 1, 0, 0);
      if (icy > 0.01) { const V2 = tmp(0), v2 = V2.getContext('2d')!; v2.filter = `saturate(${1 - icy}) brightness(${1 - 0.32 * icy})`; v2.drawImage(V, 0, 0); v2.filter = 'none';
        v2.globalCompositeOperation = 'source-atop'; v2.fillStyle = `rgba(34,60,62,${0.42 * icy})`; v2.fillRect(0, 0, W, H); vk.globalCompositeOperation = 'copy'; vk.drawImage(V2, 0, 0); vk.globalCompositeOperation = 'source-over'; }
      if (capK > 0.01) edgeLight(V, 0, 7 * z, [238, 244, 252], capK * (0.5 + 0.5 * ((T.x * 0.37) % 1)), 0.6);
      if (flash > 0.01) edgeLight(V, -4, 4, [226, 236, 255], flash * 1.6 * Math.pow(Math.exp(-Math.abs(T.x / W - BOLT_X) * 2.5), 3), 0.8);
      k.save(); k.setTransform(1, 0, 0, 1, 0, 0); k.drawImage(V, 0, 0); k.restore();
    }
    edgeLight(C, rimD * 0.8, rimD * 0.6, w.rimCol, w.rim * 0.22);
    wvis();                                                               // visible water again (trees now cover parts of it) for the ice
    lay(2, (G) => {
      const ice = clamp(w.frost * 2.2); if (ice < 0.01) return;
      const I = shade(ICE, W, H, {uIce: ice}, {uI: G, uMap: WMAP!}), gk = G.getContext('2d')!;
      gk.save(); gk.setTransform(1, 0, 0, 1, 0, 0); gk.globalCompositeOperation = 'copy'; gk.drawImage(I, 0, 0); gk.restore();
    });
    { o.save(); o.setTransform(Mi(2)); const hm = o.createLinearGradient(0, HORV - 70, 0, HORV + 70), hc = w.hazeCol;
      hm.addColorStop(0, rgba(hc, 0)); hm.addColorStop(0.5, rgba(hc, 0.18)); hm.addColorStop(1, rgba(hc, 0));
      o.fillStyle = hm; o.fillRect(-300, HORV - 70, W + 600, 140); o.restore(); }
    if (w.rays > 0.01) { o.save(); o.setTransform(Mi(2)); o.globalCompositeOperation = 'screen'; o.globalAlpha = Math.min(1, 0.45 * w.rays * (0.85 + 0.15 * Math.sin(t * 0.7))); o.filter = `sepia(${0.5 * w.sunVis * w.glow}) saturate(1.3)`; o.drawImage(S.rays, t * 3 - PAN * 0.1 * p, 0); o.restore(); }
    o.save(); o.setTransform(Mi(2));
    o.restore();
    drawRain(o, RAIN[1], w.rain, t, p, 0.22 + 0.07 * Math.min(1.5, highWind(W * 0.5, t) - 0.4), [204, 214, 228]);
  }
  // ---- 3 bluff + the oak ----
  {
    const k = begin(3);
    k.drawImage(S.bluff, -PAN * 0.6 * p, 0);
    { const cap3 = clamp((w.frost - 0.3) / 0.55);
      // the crown spreads wider than the tree canvas allows: the whole oak is drawn 1.28x wider about its trunk
      const M3 = Mi(3), V = tmp(7), vk = V.getContext('2d')!, hxs = S.hero.x - PAN * S.hero.par * p; vk.setTransform(M3); vk.translate(hxs, 0); vk.scale(HERO_SX, 1); vk.translate(-hxs, 0); drawTree(vk, S.hero, t, p, PAN);
      vk.setTransform(1, 0, 0, 1, 0, 0);
      if (cap3 >= 0.01) {
        const hTop = S.hero.base + (S.hero.top - 1066) * S.hero.m, crH = 630 * S.hero.m;
        const y0 = M3.transformPoint(new DOMPoint(0, hTop + 0.4 * crH)).y, y1 = M3.transformPoint(new DOMPoint(0, hTop + 0.62 * crH)).y;
        const MK = tmp(9), mk2 = MK.getContext('2d')!, mg = mk2.createLinearGradient(0, y0, 0, y1); mg.addColorStop(0, '#000'); mg.addColorStop(1, 'rgba(0,0,0,0)');
        mk2.fillStyle = mg; mk2.fillRect(0, 0, W, H);
        edgeLight(V, 0, 16 * z, [242, 246, 252], cap3 * 0.95, 0.7, MK);   // white on every cluster's top surface, upper crown only
        edgeLight(V, 0, 30 * z, [246, 249, 253], cap3 * 0.85, 1.2, MK);   // thick chunky drifts piled on top
      }
      // a dense dark sub-canopy filling the crown's interior behind the leaf clusters (only the outer pinholes keep
      // their sky), and a few dark vines trailing from the low boughs; both drawn behind the leaves
      { const Bl = tmp(9), bk = Bl.getContext('2d')!; bk.filter = 'blur(40px)'; bk.drawImage(V, 0, 0); bk.filter = 'none';
        const SC = shade(SUBCAN, W, H, {uCol: [0.067, 0.141, 0.086]}, {uB: Bl});
        const vk2 = V.getContext('2d')!; vk2.save(); vk2.globalCompositeOperation = 'destination-over'; vk2.drawImage(SC, 0, 0);
        vk2.restore(); }
      k.save(); k.setTransform(1, 0, 0, 1, 0, 0); k.drawImage(V, 0, 0); k.restore(); }
    k.filter = 'saturate(0.72) brightness(0.86)'; for (const T of S.veg.shrubs) drawTree(k, T, t, p, PAN); drawBlades(k, S.veg.grass, t, p, PAN); drawBlades(k, S.lip, t, p, PAN);
    k.filter = 'saturate(0.88) brightness(0.93)'; drawFlowers(k, S.veg.flowers, t, p, PAN, clamp(snowAt(w, 3) * 1.4), wind); k.filter = 'saturate(0.72) brightness(0.86)';
    if (BOULD) k.drawImage(BOULD, -PAN * 0.6 * p, 0);
    { const sn = snowAt(w, 3); if (BOULD_SNOW && sn > 0.01) { k.filter = 'blur(0.8px)'; k.globalAlpha = sn; k.drawImage(BOULD_SNOW, -PAN * 0.6 * p, 0); k.globalAlpha = 1; k.filter = 'saturate(0.72) brightness(0.86)'; } }
    drawBlades(k, S.veg.fringe, t, p, PAN); k.filter = 'none';
    { const sn = snowAt(w, 3); if (sn > 0.01) {                       // winter: snow lumps and tufts softening the bluff's drop-off edge
      const q = rng(5151), ox3 = -PAN * 0.6 * p; k.save(); k.globalAlpha = sn; k.filter = 'blur(1.5px)';
      for (let y = 600; y < H + 20; y += 3) { const ex = bluffX(y) + ox3 + 4 - faceW(y) * 1.05 * q() + (q() - 0.5) * 8, s = 3 + (y - 600) * 0.012 + 5 * q() * q();
        k.fillStyle = q() < 0.75 ? `rgba(236,241,248,${0.55 + 0.35 * q()})` : `rgba(196,206,222,${0.5 + 0.3 * q()})`; k.beginPath(); k.ellipse(ex, y, s * (0.8 + 0.9 * q()), s * (0.4 + 0.3 * q()), -0.4 + (q() - 0.5) * 0.8, 0, Math.PI * 2); k.fill(); }
      k.filter = 'none'; k.strokeStyle = 'rgba(120,124,110,0.8)'; k.lineWidth = 1.2; k.lineCap = 'round';
      for (let y = 610; y < H; y += 14) { const ex = bluffX(y) + ox3 - faceW(y) * 0.2 * q(); for (let b = 0; b < 3; b++) { const hh = 8 + 10 * q(), a0 = (q() - 0.5) * 0.8;
        k.beginPath(); k.moveTo(ex + b * 3, y); k.quadraticCurveTo(ex + b * 3 + Math.sin(a0) * hh * 0.5, y - hh * 0.6, ex + b * 3 + Math.sin(a0) * hh, y - hh); k.stroke(); } }
      k.restore(); } }
    const C = grp(3);
    crownShade(C, S.hero, S.hero.x - PAN * S.hero.par * p, w.shadow, w.shadowK);
    edgeLight(C, rimD, rimD * 0.75, w.rimCol, w.rim * 0.35);
    snowCap(C, 3, 2.5);
    lay(3, (G) => edgeLight(G, -6, 6, [230, 240, 255], flash * 1.2, 3, FLASHMASK));
    const sunny = w.sunVis * w.glow;
    if (sunny > 0.02) {                                                  // backlight: the low sun behind-left of the crown
      const Lw = tmp(3), lk = Lw.getContext('2d')!;
      lk.save(); lk.setTransform(Mi(3)); lk.translate(-PAN * 0.6 * p, 0);
      lk.beginPath(); lk.moveTo(-300, -300); for (let x = -300; x <= W + 300; x += 8) lk.lineTo(x, bluffTop(x) - 40); lk.lineTo(W + 300, -300); lk.closePath(); lk.clip();
      lk.setTransform(1, 0, 0, 1, 0, 0); lk.drawImage(grp(3), 0, 0); lk.restore();
      lk.globalCompositeOperation = 'source-in'; lk.fillStyle = 'rgb(255,138,40)'; lk.fillRect(0, 0, W, H);
      lk.globalCompositeOperation = 'destination-out'; lk.drawImage(grp(3), 16, 5);          // keep only a band along the left/top edges
      lk.clearRect(0, 0, 22, H);                                         // (the frame's own left edge is not a silhouette edge)
      lk.globalCompositeOperation = 'source-over';
      const Bw = tmp(6), bk = Bw.getContext('2d')!; bk.filter = 'blur(3px)'; bk.drawImage(Lw, 0, 0);   // one tight warm rim (a wide blur stained the crown's inner holes)
      o.save(); o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'screen'; o.globalAlpha = Math.min(1, 0.7 * sunny); o.drawImage(Bw, 0, 0);
      o.setTransform(Mi(3)); o.globalAlpha = Math.min(1, 0.45 * sunny * w.rays); o.filter = 'sepia(0.6) saturate(1.5)'; o.drawImage(S.rays, t * 3 - PAN * 0.2 * p - 260, -40); o.restore();
    }
    drawMotes(o, w.motes, t, p);
    drawSnow(o, SNOW[1], w.snow * VIEW.flakes[1], t, p, w.wind);
  }
  // ---- 4 corner foreground, out of focus ----
  {
    const k = begin(4);
    drawBlades(k, S.fgL, t, p, PAN);
    drawFlowers(k, S.veg.fg, t, p, PAN, clamp(snowAt(w, 4) * 1.4), wind);
    drawBlades(k, S.fgR, t, p, PAN);
    weeds(k, t, p);
    const C = grp(4);
    edgeLight(C, rimD * 1.4, rimD, w.rimCol, w.rim * 0.5, 1.2);
    snowCap(C, 4, 4);
    const T = tmp(2), tk = T.getContext('2d')!; tk.filter = 'blur(0.6px)'; tk.drawImage(C, 0, 0);
    const ck = C.getContext('2d')!; ck.setTransform(1, 0, 0, 1, 0, 0); ck.clearRect(0, 0, W, H); ck.drawImage(T, 0, 0);
    lay(4, (G) => edgeLight(G, -6, 6, [226, 236, 255], flash * 0.6, 3, FLASHMASK));
    drawRain(o, RAIN[2], w.rain, t, p, 0.24 + 0.07 * Math.min(1.5, highWind(W * 0.5, t) - 0.4), [214, 222, 236]);
    drawSnow(o, SNOW[2], w.snow * VIEW.flakes[2], t, p, w.wind, S.bok);
  }
  // ---- post: sun bloom, halation (low), vignette, grain ----
  o.setTransform(1, 0, 0, 1, 0, 0);
  if (w.sunVis * w.glow > 0.01) {
    o.save(); o.globalCompositeOperation = 'screen';
    const sg = o.createRadialGradient(sunX, sunY, 0, sunX, sunY, 520); sg.addColorStop(0, rgba(w.sunCol, 0.32 * w.sunVis * w.glow)); sg.addColorStop(1, rgba(w.sunCol, 0));
    o.fillStyle = sg; o.fillRect(0, 0, W, H); o.restore();
  }
  if (w.halation > 0.005) {
    if (!HAL) HAL = mk(384, 216);
    const hk = HAL.getContext('2d')!; hk.globalCompositeOperation = 'source-over'; hk.clearRect(0, 0, 384, 216);
    hk.filter = 'brightness(0.95) contrast(4.5) saturate(0.6) blur(6px)'; hk.drawImage(out, 0, 0, 384, 216); hk.filter = 'none';
    hk.globalCompositeOperation = 'multiply'; hk.fillStyle = 'rgb(255,190,120)'; hk.fillRect(0, 0, 384, 216);
    o.save(); o.globalCompositeOperation = 'screen'; o.globalAlpha = Math.min(0.15, w.halation); o.drawImage(HAL, 0, 0, W, H); o.restore();
  }
  if (w.vignette > 0.01) {
    const v = o.createRadialGradient(W / 2, H * 0.5, H * 0.45, W / 2, H * 0.5, H * 1.08);
    v.addColorStop(0, 'rgba(10,18,26,0)'); v.addColorStop(1, `rgba(10,18,26,${Math.min(0.6, 0.28 * w.vignette)})`); o.fillStyle = v; o.fillRect(0, 0, W, H);
  }
  if (w.grain > 0.01) {
    if (!GRAIN) { GRAIN = mk(W + 64, H + 64); const gk = GRAIN.getContext('2d')!, id = gk.createImageData(GRAIN.width, GRAIN.height), q = rng(2468); for (let i = 0; i < id.data.length; i += 4) { const val = 128 + (q() + q() + q() - 1.5) * 90; id.data[i] = id.data[i + 1] = id.data[i + 2] = val; id.data[i + 3] = 255; } gk.putImageData(id, 0, 0); }
    const fr = Math.floor(t * 12);
    o.save(); o.globalCompositeOperation = 'overlay'; o.globalAlpha = Math.min(0.1, 0.055 * w.grain); o.drawImage(GRAIN, -((fr * 37) % 64), -((fr * 23) % 64)); o.restore();
  }
  // final paint pass (GLSL): Kuwahara r = 3 merges the frame into flat brush patches, soft bloom on the brightest light
  { const G = shade(POST, W, H, {uBloom: 0.06 + 0.1 * w.sunVis * w.glow + 0.7 * flash}, {uI: out});
    o.save(); o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'copy'; o.drawImage(G, 0, 0); o.restore(); }
  if (VIEW.mask > 0 && MASKC && w.deck > 0.01) {          // the front's mask, shown as a white shape (explainer only)
    const mc = MASKC.getContext('2d')!; mc.globalCompositeOperation = 'destination-in';        // feather its foot (the sky ends behind the ranges)
    const fg = mc.createLinearGradient(0, HORV - 160, 0, HORV + 50); fg.addColorStop(0, 'rgba(0,0,0,1)'); fg.addColorStop(1, 'rgba(0,0,0,0)'); mc.fillStyle = fg; mc.fillRect(0, 0, W, H); mc.globalCompositeOperation = 'source-over';
    o.save(); o.globalAlpha = 0.85 * VIEW.mask; o.fillStyle = '#0d1219'; o.fillRect(0, 0, W, H); o.globalAlpha = VIEW.mask; o.drawImage(MASKC, 0, 0); o.restore(); }
}
