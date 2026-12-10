// Terrain classification (reusable): every point of a landscape answers "what ground is this and what can grow here".
// A scene does not need a new terrain architecture: it supplies one function, sample(x, y), built from the shape
// functions it already has (ground lines, river path, rock list, mountain profiles). Everything downstream (vegetation
// rules, scattering, the debug map) only reads TerrainSample, so the same system works in any landscape.
export type TType = 'none' | 'water' | 'rock' | 'cliff' | 'grassland' | 'riverbank' | 'forest' | 'foothill' | 'slope' | 'peak';
export type TerrainSample = {
  type: TType;
  elev: number;     // 0 valley floor .. 1 summit
  slope: number;    // 0 flat .. 1 vertical
  moist: number;    // 0 dry .. 1 wet (river edge, hollows, shade)
  rock: number;     // 0 open ground .. 1 bare rock (inside a boulder, a cliff face)
  dens: number;     // 0..1 how much this patch of ground supports plants (patchy, never uniform)
  snow: number;     // 0..1 how readily snow settles here (faces up, high, open)
  sun: number;      // 0..1 sunlight exposure (open hilltop 1, under a crown or in a gully less)
};
export type Terrain = {sample: (x: number, y: number) => TerrainSample};

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const sstep = (a: number, b: number, x: number) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
// smooth 2D value noise -1..1 (fixed hash: the same map every render)
const h2 = (i: number, j: number) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function vnoise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = h2(i, j), b = h2(i + 1, j), c = h2(i, j + 1), d = h2(i + 1, j + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export const fbm2 = (x: number, y: number) => 0.6 * vnoise(x, y) + 0.3 * vnoise(x * 2.1 + 5.2, y * 2.1 + 1.7) + 0.1 * vnoise(x * 4.3 + 9.1, y * 4.3 + 3.3);

// rocks as a field: 1 inside a rock's footprint, falling off over `fringe` of its size outside (moss, tufts, flowers
// gather in that fringe). Footprint = a squat half-ellipse over the base line (how every rock here sits on the ground).
export type RockFoot = {x: number; y: number; size: number; wide?: number; tall?: number};
export function rockField(R: RockFoot[], x: number, y: number, fringe = 0.55) {
  let best = 0;
  for (const k of R) {
    const rx = k.size * (k.wide ?? 1) * 1.02, ry = k.size * (k.tall ?? 0.8) * 1.05, dy = y - k.y;
    const d = dy > k.size * 0.15 ? 9 : Math.hypot((x - k.x) / rx, Math.min(0, dy) / ry);   // only above the base line
    const dBase = Math.hypot((x - k.x) / (rx * 1.15), (dy - k.size * 0.1) / (k.size * 0.22));   // the ground right at its foot
    best = Math.max(best, d <= 1 ? 1 : 1 - clamp01((d - 1) / fringe), 0.75 * (1 - clamp01((dBase - 1) / fringe)));
  }
  return best;
}

// a colour map of the classification (validation): hue = terrain type, brightness = plant density
const TCOL: Record<TType, [number, number, number]> = {
  none: [20, 20, 28], water: [40, 90, 200], rock: [120, 110, 120], cliff: [150, 90, 60], grassland: [120, 200, 70],
  riverbank: [40, 200, 160], forest: [30, 120, 50], foothill: [170, 180, 60], slope: [190, 140, 80], peak: [235, 235, 245],
};
export function terrainDebug(T: Terrain, w: number, h: number, step = 4) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const s = T.sample(x, y), k = 0.35 + 0.65 * s.dens, col = TCOL[s.type];
    g.fillStyle = `rgb(${col[0] * k | 0},${col[1] * k | 0},${col[2] * k | 0})`; g.fillRect(x, y, step, step);
  }
  return c;
}
