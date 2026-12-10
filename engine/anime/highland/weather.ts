// Weather presets for the "Highland Overlook" 4-weather timelapse. One preset = one object of numbers; the timelapse
// interpolates every number between presets, so sun -> storm -> mist -> snow morphs with no hard cuts.
// The 15 light numbers: sunVis, sunCol, glow, rays, rim, rimCol, wrap, shadow, haze, hazeCol, exposure, sat, warmth,
// halation, vignette (+ grain). Weather numbers: sky colours, clouds, storm darkness, wind, rain, fog, snow, frost.
export type RGB = [number, number, number];
export type Weather = {
  // sky
  skyTop: RGB; skyMid: RGB; skyHor: RGB;
  sunVis: number; sunCol: RGB; glow: number;
  cumulus: number; deck: number; overcast: number;
  // light
  rays: number; rim: number; rimCol: RGB; wrap: number; shadow: RGB; shadowK: number;
  haze: number; hazeCol: RGB; exposure: number; sat: number; warmth: number;
  halation: number; vignette: number; grain: number;
  // weather
  dark: number;      // storm darkness, travels far -> near
  wind: number;      // wind strength multiplier (1 = a windy day)
  rain: number; fog: number; snow: number; motes: number; frost: number;
};
export type PresetName = 'flat' | 'golden_hour' | 'storm' | 'cold_mist' | 'snow';

const base: Weather = {
  skyTop: [90, 150, 215], skyMid: [150, 196, 230], skyHor: [206, 226, 234],
  sunVis: 1, sunCol: [255, 250, 236], glow: 0, cumulus: 1, deck: 0, overcast: 0,
  rays: 0, rim: 0, rimCol: [255, 236, 200], wrap: 0, shadow: [90, 90, 96], shadowK: 0,
  haze: 0, hazeCol: [200, 220, 230], exposure: 1, sat: 1, warmth: 0, halation: 0, vignette: 0, grain: 0,
  dark: 0, wind: 0.3, rain: 0, fog: 0, snow: 0, motes: 0, frost: 0,
};
export const PRESETS: Record<PresetName, Weather> = {
  // the light skill switched off: plain sky, no rim, no haze, no shadow colour, no post
  flat: base,
  golden_hour: {...base,
    skyTop: [62, 88, 148], skyMid: [176, 162, 172], skyHor: [255, 190, 132],
    sunVis: 1, sunCol: [255, 200, 128], glow: 1, cumulus: 1,
    rays: 1.2, rim: 1.6, rimCol: [255, 172, 84], wrap: 0.8, shadow: [58, 64, 140], shadowK: 1,
    haze: 0.4, hazeCol: [248, 200, 160], exposure: 1, sat: 1.1, warmth: 1.1, halation: 0.12, vignette: 1, grain: 1,
    wind: 0.32, motes: 1},
  storm: {...base,
    skyTop: [34, 40, 56], skyMid: [56, 64, 84], skyHor: [92, 100, 116],
    sunVis: 0, glow: 0, cumulus: 0.1, deck: 1, overcast: 0.35,
    shadow: [36, 46, 76], shadowK: 0.6, haze: 0.5, hazeCol: [112, 124, 144], exposure: 1, sat: 0.72, warmth: -0.3,
    halation: 0.05, vignette: 1.3, grain: 1.2, dark: 1, wind: 1.25, rain: 1, fog: 0.12},
  cold_mist: {...base,
    skyTop: [146, 176, 202], skyMid: [188, 210, 224], skyHor: [222, 233, 237],
    sunVis: 0.35, sunCol: [236, 242, 248], glow: 0.25, cumulus: 0, overcast: 0.55,
    rim: 0.2, rimCol: [224, 238, 248], wrap: 0.5, shadow: [34, 92, 104], shadowK: 0.8,
    haze: 0.85, hazeCol: [206, 222, 230], exposure: 1.02, sat: 0.62, warmth: -0.8, halation: 0.04, vignette: 0.8, grain: 1,
    dark: 0.12, wind: 0.08, fog: 1, frost: 0.25},
  snow: {...base,
    skyTop: [146, 158, 184], skyMid: [182, 190, 207], skyHor: [210, 214, 223],
    sunVis: 0, glow: 0, cumulus: 0, overcast: 1,
    rim: 0, wrap: 0.4, shadow: [66, 80, 118], shadowK: 0.7,
    haze: 0.16, hazeCol: [202, 210, 224], exposure: 0.96, sat: 0.7, warmth: -0.5, halation: 0.03, vignette: 0.9, grain: 1,
    dark: 0.1, wind: 0.2, fog: 0.06, snow: 1, frost: 0.85},
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export function mixW(a: Weather, b: Weather, k: number): Weather {
  const o = {} as Record<string, unknown>;
  for (const key of Object.keys(a) as (keyof Weather)[]) {
    const x = a[key], y = b[key];
    o[key] = Array.isArray(x) ? (x as number[]).map((v, i) => lerp(v, (y as number[])[i], k)) : lerp(x as number, y as number, k);
  }
  return o as Weather;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ss = (a: number, b: number, x: number) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
// the 20 s timelapse: four 5 s acts; each change sweeps across the valley in ~1.5 s
export const TL_SEC = 20;
export const MORPHS: [number, number][] = [[3.5, 5.2], [8.5, 10.2], [13.5, 15.5]];   // living holds, 1.7-2 s sweeps
const ORDER: PresetName[] = ['golden_hour', 'storm', 'cold_mist', 'snow'];
// per-number timing inside a morph (seconds relative to the window): the storm front leads, darkness and wind follow,
// rain starts only once the front is overhead; leaving the storm, the rain stops first and the front clears last
const LAG: Record<number, Partial<Record<keyof Weather, [number, number]>>> = {
  // the land's warm light dies with the clouds as they arrive (no bright orange mountain under a dark sky)
  0: {deck: [-0.3, -0.2], dark: [-0.1, 0], warmth: [-0.3, -0.3], sunVis: [-0.3, -0.4], glow: [-0.3, -0.4], rim: [-0.3, -0.4], rimCol: [-0.3, -0.4], wrap: [-0.3, -0.4], wind: [0.3, 0.3], rain: [0.8, 0.4], fog: [0.6, 0.3]},
  1: {rain: [-0.3, -0.7], wind: [-0.2, -0.4], deck: [0, 0], dark: [-0.1, -0.1]},
  2: {frost: [0, 0], snow: [0, 0.1]},
};
function kOf(i: number, key: keyof Weather, t: number) {
  const [a, b] = MORPHS[i], l = LAG[i]?.[key] ?? [0, 0];
  if (i === 2 && key === 'frost') return clamp((t - a - l[0]) / (b + l[1] - a - l[0]));   // snow builds evenly over 2 s, dusting -> full
  return ss(a + l[0], b + l[1], t);
}
export function weatherAt(t: number): Weather {
  let w = PRESETS[ORDER[0]];
  MORPHS.forEach((_, i) => {
    const B = PRESETS[ORDER[i + 1]], o = {} as Record<string, unknown>;
    for (const key of Object.keys(w) as (keyof Weather)[]) {
      const k = kOf(i, key, t), x = w[key], y = B[key];
      o[key] = Array.isArray(x) ? (x as number[]).map((v, j) => lerp(v, (y as number[])[j], k)) : lerp(x as number, y as number, k);
    }
    w = o as Weather;
  });
  return w;
}
// the wind strength alone (cheap: the wind field asks for it per blade)
export function windAt(t: number) {
  let v = PRESETS[ORDER[0]].wind;
  MORPHS.forEach((_, i) => { v = lerp(v, PRESETS[ORDER[i + 1]].wind, kOf(i, 'wind', t)); });
  return v;
}
// lightning at 0:08: a sharp 1-2 frame strike, a flicker, a smaller second pulse
export const STRIKE_T = 8.0;
// the bolt itself: 2 frames, gone for 2, a 1-frame afterflash (a bolt that fades out slowly reads as a neon sign)
// a double strike: bright 2 frames, 2 frames at 25%, bright again, then a fast decay
export function boltAt(t: number) { const d = t - STRIKE_T; return d >= 0 && d < 0.067 ? 1 : d >= 0.133 && d < 0.2 ? 0.95 : 0; }
export function flashAt(t: number) {
  const d = t - STRIKE_T; if (d < 0 || d > 1.0) return 0;
  if (d < 0.067) return 1;
  if (d < 0.133) return 0.25;
  if (d < 0.2) return 1;
  return Math.exp(-(d - 0.2) * 16);
}
