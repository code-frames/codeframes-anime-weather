// Wind for the Windy Hillside Overlook (1920 x 1080, 24 s). One field drives grass, trees, shrubs and leaves.
// Gusts travel left to right: a point at screen x feels the gust at gustTime = t - (x / W) * 0.8.
// The 24 s arc: 0-4 s calm, 4-12 s a gust wave, 12-19 s moderate, 19-24 s settling.
export const W = 1920, H = 1080;
export const HOR = Math.round(H * 0.64);                  // horizon: 36% up from the bottom

function hash(n: number) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; }
export function noise1(x: number) {                                 // smooth 1D value noise, -1..1
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hash(i) * (1 - u) + hash(i + 1) * u;
}

// [start s, strength, attack s, decay s]
const GUSTS: [number, number, number, number][] = [
  [1.6, 0.08, 0.6, 1.2],
  [4.1, 0.75, 0.45, 1.3], [5.7, 1.05, 0.4, 1.4], [7.5, 1.2, 0.35, 1.5], [9.3, 0.95, 0.4, 1.4], [10.9, 0.7, 0.5, 1.3],
  [12.8, 0.45, 0.6, 1.4], [14.6, 0.55, 0.55, 1.5], [16.6, 0.45, 0.6, 1.5],
  [18.8, 0.26, 0.7, 1.6], [21.0, 0.1, 0.8, 1.6],
];
// gust envelope at a point; lagA / lagD: extra seconds of inertia on the rise / on the recovery
function gust(x: number, t: number, lagA: number, lagD: number) {
  const tt = t - (x / W) * 0.8;
  let g = 0;
  for (const [t0, a, att, dec] of GUSTS) {
    const u = tt - t0, at = att + lagA, dc = dec + lagD;
    if (u < 0 || u > at + dc * 6) continue;
    g += a * (u < at ? (u / at) * (u / at) * (3 - 2 * u / at) : Math.exp(-(u - at) / dc));
  }
  return g;
}
// calm base: a light breeze that breathes (0.18 .. 0.26)
const base = (x: number, t: number) => 0.22 + 0.04 * Math.sin(t * 0.7 - x * 0.002);
// another scene (rain) can drive the tree engine with its own air: set a field, the hillside never sets one
let WIND_FN: ((x: number, t: number) => number) | null = null;
export function setWindField(fn: ((x: number, t: number) => number) | null) { WIND_FN = fn; }
// fast field with turbulence: grass, leaf flutter
export function wind(x: number, t: number) {
  if (WIND_FN) return WIND_FN(x, t);
  return (base(x, t) + gust(x, t, 0, 0)) * (1 + 0.12 * noise1(t * 2.2 + x * 0.006));
}
// the same field through a heavy body's inertia
export function windLag(x: number, t: number, lagA: number, lagD: number) { if (WIND_FN) return WIND_FN(x, t - (lagA + lagD) * 0.5); return base(x, t) + gust(x, t, lagA, lagD); }

// how far the air has carried something since t = 0 (particles), tabulated
let WINT: Float32Array | null = null;
export function windInt(t: number) {
  if (!WINT) { WINT = new Float32Array(60 * 30); let acc = 0; for (let i = 0; i < WINT.length; i++) { WINT[i] = acc; acc += (0.3 + wind(W * 0.5, i / 60)) / 60; } }
  const f = Math.max(0, Math.min(WINT.length - 2, t * 60)), i = Math.floor(f);
  return WINT[i] + (WINT[i + 1] - WINT[i]) * (f - i);
}

// ---------- species-aware response ----------
// whippy: thin, light trees: bend high and wide, react fast. heavy: big broadleaf crowns on thick trunks: the low
// trunk stays rigid, the lean builds slowly and recovers late. conifer: stiff, only the upper third bends.
// shrub: no branches, moved as cloth (never split).
export type WClass = 'whippy' | 'heavy' | 'conifer' | 'shrub' | 'hero';
export const WCLASS: Record<string, WClass> = {
  poplar: 'whippy', birch: 'whippy', lean: 'whippy',
  oak: 'heavy', spread: 'heavy', rust: 'heavy', autumn: 'heavy', linden: 'heavy', gold: 'heavy',
  pine: 'conifer', fir: 'conifer', teal: 'conifer', faded: 'conifer',
  shrub: 'shrub', shrubDry: 'shrub', hero: 'hero',
};
export type WResp = {
  amp: number;      // trunk lean, x the layer's amplitude
  lagA: number; lagD: number;
  exp: number;      // bend curve along the height (higher = stiffer low trunk)
  from: number;     // height fraction below which the trunk does not bend at all
  fq: number;       // sway frequency multiplier
  limb: number;     // how much the side branches flex
  cloth: number;    // how much the leaves in a cluster ripple
  slow?: boolean;   // leaf clusters follow the lagged wind (huge crowns: slow, heavy inertia)
};
export const WRESP: Record<WClass, WResp> = {
  whippy: {amp: 1.45, lagA: 0.1, lagD: 0.3, exp: 1.35, from: 0, fq: 1.25, limb: 1.25, cloth: 1.2},
  heavy: {amp: 0.85, lagA: 0.55, lagD: 1.3, exp: 2.6, from: 0.12, fq: 0.8, limb: 0.9, cloth: 1.0},
  conifer: {amp: 0.95, lagA: 0.35, lagD: 0.6, exp: 1.5, from: 0.66, fq: 1.0, limb: 0.55, cloth: 0.6},
  shrub: {amp: 1, lagA: 0.2, lagD: 0.5, exp: 1.4, from: 0, fq: 1, limb: 0, cloth: 1},
  // the ancient hero tree: the trunk never moves; the great crown swings slowly, late, heavily
  hero: {amp: 0, lagA: 0.9, lagD: 1.8, exp: 2, from: 0, fq: 0.62, limb: 0.18, cloth: 0.75, slow: true},
};

// ---------- wind-ripple bands over the grass (the gust wave, 4-12 s) ----------
// Lighter / darker streaks of bent grass sweeping left to right across the hillside, slanted with the slope, wider
// toward the camera. +: a bright band of blades bent flat; -: the darker trough just behind it.
const RIPPLES = [4.0, 5.6, 7.3, 9.1, 10.7];
// a scene can switch the bands off (the hillside keeps them)
export const RIPPLE = {on: true};
export const rippleEnv = (t: number) => (RIPPLE.on ? 1 : 0) * Math.max(0, Math.min(1, (t - 3.8) / 1.0)) * Math.max(0, Math.min(1, (12.8 - t) / 1.6));
export function ripple(x: number, y: number, t: number, hor: number) {
  const e = rippleEnv(t); if (e <= 0) return 0;
  const s = x + (y - hor) * 0.9, w = 110 + (y - hor) * 0.55;
  let v = 0;
  for (const t0 of RIPPLES) {
    const c = -500 + 420 * (t - t0); if (c < -900 || c > W + 1200) continue;
    const d = (s - c) / w;
    v += Math.exp(-d * d) - 0.55 * Math.exp(-(d + 1.7) * (d + 1.7));
  }
  return v * e;
}
export const RIPPLE_T0 = RIPPLES;
