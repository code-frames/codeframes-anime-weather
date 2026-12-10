// Deterministic spatial scattering (reusable). Same seed = same positions in every weather and every render.
//   poisson()   blue-noise points with a minimum spacing that can vary over the map (big plants: bushes, trees,
//               cluster centres): never a grid, never two on top of each other
//   clusters()  members gathered round centres with a soft (gaussian-like) spread and a per-cluster size and count:
//               small plants (grass tufts, flowers) come in natural groups instead of an even sprinkle
import {rng} from '../hillside/grass';

export type Pt = {x: number; y: number};
// Variable-radius dart throwing on a hash grid (Bridson-style candidates round accepted points).
// r(x, y): minimum spacing there; accept(x, y, q): terrain test (q is a free 0..1 random for probabilistic tests).
export function poisson(x0: number, y0: number, x1: number, y1: number, r: (x: number, y: number) => number, rMax: number, seed: number,
  accept: (x: number, y: number, q: number) => boolean, maxPts = 4000): Pt[] {
  const R = rng(seed), cs = rMax, cols = Math.ceil((x1 - x0) / cs) + 1, rows = Math.ceil((y1 - y0) / cs) + 1;
  const grid: number[][] = Array.from({length: cols * rows}, () => []), pts: Pt[] = [], active: number[] = [];
  const cell = (x: number, y: number) => Math.floor((x - x0) / cs) + Math.floor((y - y0) / cs) * cols;
  const free = (x: number, y: number) => {
    const rr = r(x, y), cx = Math.floor((x - x0) / cs), cy = Math.floor((y - y0) / cs);
    for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
      if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
      for (const k of grid[i + j * cols]) { const p = pts[k], m = Math.max(rr, r(p.x, p.y)); if ((p.x - x) ** 2 + (p.y - y) ** 2 < m * m) return false; }
    }
    return true;
  };
  const add = (x: number, y: number) => { pts.push({x, y}); grid[cell(x, y)].push(pts.length - 1); active.push(pts.length - 1); };
  // seeds spread over the whole area (so separate patches of good ground all get filled)
  for (let i = 0; i < 60 && pts.length < maxPts; i++) { const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0); if (accept(x, y, R()) && free(x, y)) add(x, y); }
  while (active.length && pts.length < maxPts) {
    const ai = Math.floor(R() * active.length), p = pts[active[ai]], rr = r(p.x, p.y);
    let placed = false;
    for (let k = 0; k < 18; k++) {
      const a = R() * Math.PI * 2, d = rr * (1 + R()), x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      if (x < x0 || y < y0 || x >= x1 || y >= y1) continue;
      if (free(x, y) && accept(x, y, R())) { add(x, y); placed = true; break; }
    }
    if (!placed) active.splice(ai, 1);
  }
  return pts;
}
// members round each centre: count n(c), spread s(c) (px), squashed vertically by `flat` (ground seen at an angle)
export function clusters<T>(centres: Pt[], seed: number, n: (c: Pt, q: number) => number, s: (c: Pt) => number, make: (x: number, y: number, c: Pt, ci: number, q: () => number) => T | null, flat = 0.45): T[] {
  const out: T[] = [];
  centres.forEach((c, ci) => {
    const R = rng(seed * 7919 + ci * 131 + 1), m = Math.round(n(c, R())), sp = s(c);
    for (let i = 0; i < m; i++) {
      // sum of uniforms ~ gaussian: dense core, thin ragged edge; a little skew so clusters are never round
      const gx = (R() + R() + R() - 1.5) * 1.15, gy = (R() + R() + R() - 1.5) * 1.15;
      const v = make(c.x + gx * sp + gy * sp * 0.25, c.y + gy * sp * flat, c, ci, R);
      if (v) out.push(v);
    }
  });
  return out;
}
