// Anime tree engine v2: the crown GROWS FROM THE BRANCHES.
// 1. Skeleton: trunk -> 2-3 asymmetric main limbs -> recursive kinked branches in 3D, steered outward to fill an
//    irregular crown envelope. Branch tips may poke slightly past it, which makes leafy fingers at the edge.
// 2. Leaves: sprays attached along the outer branches (alternate sides, angled along the twig, a cluster at each
//    tip). Nothing floats: every leaf hangs on a twig.
// 3. Light: each leaf from its 3D position in the crown (sun upper left), occluded if it sits behind the front
//    surface, darker on the underside of its spray (shelf/tier shading), darker under the crown, per-twig variation.
// 4. Painter's order: leaves AND branch segments are sorted by depth together, so limbs weave behind and in front
//    of the foliage. Branches are two-tone across their width (lit side / shadow side) and taper to points.
// 5. Texture: lit leaves overlap into irregular patches with leaf-shaped edges; soft edges + colour mottling.

export const W = 720, H = 1280;
const S = 2;
type C2 = CanvasRenderingContext2D;
type V3 = [number, number, number];
type RGB = [number, number, number];

// SEED picks a tree variant (0 = the study tree). Every random stream and the crown shape shift with it.
let SEED = 0;
function rng(seed: number) {
  let a = (seed + SEED * 7919) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hx = (c: string): RGB => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lerpC = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// ---------- species ----------
// Every tree is the same engine fed different numbers: crown envelope, trunk, bark, leaf colour ramp. The study tree
// (tree_1) is SPECIES default; species.ts lists the variants. Tree units: canvas 720 x 1280, ground at y 1066.
export type RampName = 'green' | 'lime' | 'olive' | 'autumn' | 'faded' | 'teal' | 'gold' | 'pine' | 'rust' | 'deep';
export type Bark = 'grey' | 'brown' | 'birch' | 'dark';
export type Species = {
  id: string;
  cx?: number; cy: number; rx: number; ryT: number; ryB: number; rz?: number;   // crown envelope
  shape?: 'dome' | 'cone'; taper?: number;          // dome: narrowing toward the top; cone: pointed top
  rag?: number;                                     // how lobed / ragged the outline is (1 = study tree)
  fork: number;                                     // trunk top (where the limbs leave), ground = 1066
  girth?: number;                                     // trunk girth only (flared at the root), twigs keep tw
  girthTop?: number;                                  // share of the extra girth kept up to the fork (0 = eases back to tw)
  lean?: number; curve?: number;                    // fork offset in x; S-bend of the trunk
  tw?: number;                                      // trunk / limb thickness
  leader?: number;                                  // leader end, in crown radii from the centre (negative = up)
  limbs?: number;                                   // side limbs from the trunk (0..3)
  stems?: number;                                   // shrub: stems straight from the ground, no trunk
  tiers?: number;                                   // conifer: drooping tiers of branches
  bark: Bark; leaf: RampName; accent?: [RampName, number];   // accent: share of clusters in a second colour
  ls?: number; needle?: boolean; dens?: number; bunches?: number; open?: boolean;
  clumps?: number;                                  // opt-in: foliage grows in this many distinct clumps (gaps between them show the limbs)
};
export const STUDY: Species = {id: 'study', cx: 333, cy: 548, rx: 312, ryT: 300, ryB: 272, rz: 230, taper: 0.28, fork: 852, leader: 0.522, limbs: 3, bark: 'grey', leaf: 'green', bunches: 8, open: true};
let SP: Species = STUDY;
// derived per species (set by useSpecies)
let CX = 333, RX = 312, RYT = 300, RYB = 272, RZ = 230, F = 852, FX = 341, TW = 1, LS = 1, DENS = 1;

export const RAMPS: Record<RampName, string[]> = {
  green: ['#22314c', '#1f4053', '#234c5a', '#295851', '#2f6548', '#386f42', '#407a3c', '#4d8a40', '#5e9a49'],
  lime: ['#1f3446', '#20474f', '#275a54', '#30694d', '#3d7a45', '#4f8c42', '#64a046', '#7eb44e', '#9ac85c'],
  deep: ['#1a2638', '#1a3341', '#1d3f46', '#214a44', '#27553f', '#2e603b', '#376b38', '#427a3b', '#518942'],
  teal: ['#1f2b40', '#21394a', '#254a52', '#2b5a58', '#336a5c', '#3d7a5e', '#4a8a62', '#5a9a6a', '#6caa76'],
  olive: ['#2b3040', '#353f40', '#444e3f', '#53603f', '#636e40', '#737c44', '#838a4a', '#959854', '#a9a862'],
  gold: ['#2a3342', '#2f4648', '#3a5a46', '#4c6c40', '#687c3c', '#8a903c', '#aaa242', '#c6b44e', '#dcc45e'],
  autumn: ['#2c2534', '#3c2c32', '#52362e', '#6a422c', '#82502c', '#9a6030', '#b07436', '#c48a42', '#d6a052'],
  rust: ['#2c2432', '#3e2a30', '#56302c', '#6e3a2a', '#86462a', '#9c542c', '#b06432', '#c2783c', '#d28e4a'],
  faded: ['#2e2c36', '#3c3a3a', '#4f4a3e', '#625a44', '#746a4a', '#857a52', '#968a5c', '#a79a68', '#b8aa78'],
  pine: ['#18253a', '#1b313c', '#1f3d40', '#244a42', '#2a5644', '#326246', '#3c6e4a', '#477b4e', '#548856'],
};
const RSTOPS = [0, 0.15, 0.28, 0.4, 0.5, 0.58, 0.66, 0.76, 0.88];
const mkRamp = (n: RampName): [number, RGB][] => RAMPS[n].map((c, i) => [RSTOPS[i], hx(c)]);
let RAMP = mkRamp('green'), RAMP2 = RAMP;
function leafColour(v: number, alt = false): RGB {
  const R = alt ? RAMP2 : RAMP;
  let c = R[0][1];
  for (let i = 1; i < R.length; i++) c = lerpC(c, R[i][1], sstep(R[i][0] - 0.025, R[i][0] + 0.025, v));
  return c;
}
// clusters that wear the accent colour (a few turned or flowering clumps in an otherwise green crown)
// chosen by smooth noise over the crown, so the accent comes in soft patches (not one colour per twig system)
const isAlt = (x: number, y: number) => !!SP.accent && vnoise3(x / 58 + SEED * 3.1 + 7, y / 52 + 2.3) * 0.75 + vnoise3(x / 23, y / 21 + SEED) * 0.25 < 0.2 + SP.accent[1] * 0.62;
let FARMIX: RGB = hx('#47707a'), MOT_L = 'rgba(150,200,110,0.16)', MOT_D = 'rgba(30,70,50,0.16)';

type BarkPal = {stops: string[]; body: string; lo: string; hi: string; chip: [string, string]; knot: [string, string];
  mkL: string; mkD: string; crack: (a: number) => string; lip: (a: number) => string};
const rgbaOf = (c: string) => { const [r, g, b] = hx(c); return (a: number) => `rgba(${r},${g},${b},${a})`; };
const bark = (stops: string[], body: string, lo: string, hi: string, chipLo: string, crack: string): BarkPal => ({
  stops, body, lo, hi, chip: [chipLo, hi], knot: [lo, body],
  mkL: rgbaOf(stops[0])(0.55), mkD: rgbaOf(stops[2])(0.45), crack: rgbaOf(crack), lip: rgbaOf(stops[0]),
});
const BARKS: Record<Bark, BarkPal> = {
  // the study tree's own colours, exactly
  grey: {stops: ['#c4c1ba', '#aaa7a2', '#8a8a92', '#3a4060', '#232840'], body: '#1e233a', lo: '#3c4360', hi: '#b4b1ad', chip: ['#7b8098', '#dedad2'],
    knot: ['#4a4e66', '#262b44'], mkL: 'rgba(236,233,226,0.55)', mkD: 'rgba(110,108,122,0.45)', crack: (a) => `rgba(52,56,82,${a})`, lip: (a) => `rgba(228,225,218,${a})`},
  brown: bark(['#b89e84', '#9c826a', '#7c6656', '#4a3636', '#2e2228'], '#2a2026', '#4c3a38', '#a88c72', '#7a6252', '#3a2a2a'),
  birch: bark(['#f1f0ea', '#e2e0d9', '#c9c7c1', '#5c5a68', '#363544'], '#2a2a38', '#55556a', '#e4e2da', '#a8a6a2', '#2c2c36'),
  dark: bark(['#a07e68', '#846652', '#684e42', '#3c2c2e', '#261c22'], '#241a20', '#3e2e2e', '#94765e', '#6e5444', '#2a1e20'),
};
let BK = BARKS.grey;

function useSpecies(sp: Species) {
  SP = sp;
  RX = sp.rx; RYT = sp.ryT; RYB = sp.ryB; RZ = sp.rz ?? Math.min(240, sp.rx * 0.74);
  F = sp.fork; FX = 341 + (sp.lean ?? 0); CX = sp.cx ?? 333 + (sp.lean ?? 0);
  C[0] = CX; C[1] = sp.cy;
  TW = sp.tw ?? 1; LS = sp.ls ?? 1; DENS = sp.dens ?? 1;
  RAMP = mkRamp(sp.leaf); RAMP2 = sp.accent ? mkRamp(sp.accent[0]) : RAMP;
  const top = RAMP[8][1], dk = RAMP[2][1];
  FARMIX = lerpC(RAMP[3][1], [150, 180, 190], 0.3);
  MOT_L = css(lerpC(top, [255, 255, 200], 0.3), 0.16); MOT_D = css(lerpC(dk, RAMP[4][1], 0.4), 0.16);
  BK = BARKS[sp.bark];
  CLUMPS = sp.clumps ? makeClumps(sp.clumps) : [];
}
// ---- foliage clumps (opt-in, species.clumps): the crown as distinct masses of very different sizes, mostly on the
// outer shell, an asymmetric lumpy outline, open gaps between them; each clump is lit as its own rounded mass (bright
// upper left, dark lower right) and casts shade on the clumps below it, so the canopy reads in layers, not as noise
type Clump = {x: number; y: number; z: number; r: number};
let CLUMPS: Clump[] = [];
function makeClumps(n: number): Clump[] {
  const r = rng(9000 + SEED * 17), out: Clump[] = [];
  for (let tries = 0; out.length < n && tries < 4000; tries++) {
    const p: V3 = [C[0] + (r() * 2 - 1) * RX, C[1] + (r() * 2 - 1) * Math.max(RYT, RYB), (r() * 2 - 1) * RZ * 0.8];
    const e = envD(p); if (e > 0.95 || (e < 0.5 && r() < 0.75)) continue;            // mostly on the outer shell
    if (SP.open !== false && p[1] > C[1] + 0.45 * RYB && Math.abs(p[0] - FX) < 90 * TW) continue;   // keep the limbs' window open
    const rad = RX * (0.14 + 0.22 * Math.pow(r(), 1.4)) * (out.length < 3 ? 1.35 : 1);   // a few big masses, many smaller
    if (out.some((c) => Math.hypot(c.x - p[0], c.y - p[1], (c.z - p[2]) * 0.6) < 0.72 * (c.r + rad))) continue;
    out.push({x: p[0], y: p[1], z: p[2], r: rad});
  }
  return out;
}
// how far inside its clump a point is (<1 inside; the clump edge wobbles so it never reads as a sphere)
function clumpOf(p: V3): [Clump | null, number] {
  let best: Clump | null = null, bd = 1e9;
  for (const c of CLUMPS) { const d = Math.hypot(p[0] - c.x, p[1] - c.y, (p[2] - c.z) * 0.8) / (c.r * (0.82 + 0.36 * vnoise3(p[0] / 26 + c.x, p[1] / 22))); if (d < bd) { bd = d; best = c; } }
  return [best, bd];
}
// trunk centre-line offset at height fraction f (0 ground .. 1 fork): lean + S-bend
const trunkOff = (f: number) => (SP.lean ?? 0) * Math.pow(f, 1.6) + (SP.curve ?? 0) * Math.sin(Math.PI * f) * (1 - 0.4 * f);

const SUN = norm([-0.55, -0.7, 0.55]);
const C: V3 = [333, 548, 0];
const lobe = (a: number) => 1 + (SP.rag ?? 1) * (0.08 * Math.sin(a * 3 + 1.2 + SEED * 1.7) + 0.06 * Math.sin(a * 5 + 0.4 + SEED * 2.3) + 0.05 * Math.sin(a * 7 + 2.1 + SEED * 0.9));
// conifer tiers: where a point sits inside its tier (0 top of the tier .. 1 bottom); tiers droop toward the rim
function tierFrac(p: V3) {
  const th = (RYT + RYB) / SP.tiers!, ph = (p[1] - (C[1] - RYT) - 0.5 * th * Math.abs(p[0] - C[0]) / RX) / th
    + 0.45 * (vnoise3(p[0] / 38 + SEED, p[1] / 70) - 0.5) + 0.12 * Math.sin(p[0] * 0.02 + p[1] * 0.004);   // ragged, uneven tiers
  return ph - Math.floor(ph);
}
// distance in "envelope units" (1 = on the crown surface)
function envD(p: V3) {
  // variants (SEED > 0) get their own crown proportions: narrow and tall, broad and low, ...
  const WF = SEED ? 0.8 + 0.38 * h01(SEED, 1.1) : 1, HF = SEED ? 0.85 + 0.3 * h01(2.2, SEED) : 1;
  const dy = (p[1] - C[1]) / (p[1] < C[1] ? RYT * HF : RYB);                  // the lower crown hangs down over the limbs
  if (SP.shape === 'cone') {
    // pointed top, widest low down, the bottom tier cut off flat-ish
    const u = Math.min(1, Math.max(0, (dy + 1) / 2)), wf = 0.05 + 0.95 * Math.pow(u, 0.9);
    const dx = (p[0] - C[0]) / (RX * WF * wf), dz = p[2] / (RZ * wf);
    return Math.hypot(dx, dz, dy > 0 ? dy ** 3 : 0) / lobe(Math.atan2(dy, dx)) + (dy < -1 ? 1 : 0);
  }
  const dx = (p[0] - C[0]) / (RX * WF * (p[0] > C[0] ? 0.93 : 1.03) * (1 - (SP.taper ?? 0.28) * Math.max(0, -dy) ** 2)), dz = p[2] / RZ;   // a little fuller on the left   // dome: narrower toward the top
  return Math.hypot(dx, dy, dz) / lobe(Math.atan2(dy, dx));
}

// cl: the foliage cluster an item belongs to (-1 = structural wood). A cluster is a twig system hanging off a branch
// thicker than CLUSTER_W px; it pivots at that attachment point (PIVOTS[cl]).
type Seg = {kind: 'seg'; a: V3; b: V3; w0: number; w1: number; depth: number; z: number; cl?: number; it?: number};
let LAST_A: V3[] = [];                               // the attraction points of the last grow() (for the growth film)
type Leaf = {kind: 'leaf'; x: number; y: number; z: number; s: number; ang: number; v: number; lit: boolean; cl?: number};
const CLUSTER_W = 4;
let PIVOTS = new Map<number, V3>();
type Item = Seg | Leaf;

function grow(): Item[] {
  // space colonization: attraction points fill the crown; branches grow toward the points near them
  const r = rng(2024), items: Item[] = [];
  const A: V3[] = [];
  const YM = Math.max(RYT, RYB), nA = Math.round(1500 * DENS * Math.min(1.6, Math.max(0.45, (RX * (RYT + RYB) * RZ) / (312 * 572 * 230))));
  let tries = 0;
  while (A.length < nA && tries++ < 400000) {
    const p: V3 = [C[0] + (r() * 2 - 1) * RX * (SEED ? 1.22 : 1.09), C[1] + (r() * 2 - 1) * YM * (SEED ? 1.1 : 1.067) - (SEED ? 10 : 0), (r() * 2 - 1) * RZ * 1.04];
    if (CLUMPS.length) { if (envD(p) > 1.12 || clumpOf(p)[1] > 1) continue; }
    else if (envD(p) > 0.98) continue;
    if (SP.tiers && tierFrac(p) > 0.7) continue;                                   // gaps between conifer tiers
    if (SP.open !== false && p[1] > C[1] + 0.63 * RYB && Math.abs(p[0] - FX - 4) < 55 * TW + (p[1] - C[1] - 0.63 * RYB) * 0.6 && r() < 0.8) continue;  // keep the lower middle open (limbs show)
    A.push(p);
  }
  type Node = {p: V3; parent: number; kids: number; w: number; it?: number};
  LAST_A = A.map((p) => [p[0], p[1], p[2]] as V3);
  const N: Node[] = [];
  // trunk column up to the fork (shrubs: just a root; their stems are limbs)
  N.push({p: [341, 1064, 0], parent: -1, kids: 0, w: 0});
  if (!SP.stems) for (let y = 1050; y >= F - 2; y -= 14) { const f = (1064 - y) / (1064 - F); N.push({p: [341 + (1064 - y) * 0.004 + trunkOff(f), y, 0], parent: N.length - 1, kids: 0, w: 0}); }
  for (let i = 1; i < N.length; i++) N[i - 1].kids++;
  const forkI = N.length - 1;
  // main limbs: an off-centre fork into two leaders (+ one behind), kinked, before colonization takes over
  const limb = (from: number, to: V3, kinks: number) => {
    let prev = from; const a = N[from].p, steps = Math.round(Math.hypot(to[0] - a[0], to[1] - a[1]) / 7.5); const ids: number[] = [];
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, kink = Math.sin(t * Math.PI * kinks) * 6;
      N.push({p: [a[0] + (to[0] - a[0]) * t + kink, a[1] + (to[1] - a[1]) * t, a[2] + (to[2] - a[2]) * t], parent: prev, kids: 0, w: 0});
      N[prev].kids++; prev = N.length - 1; ids.push(prev);
    }
    return ids;
  };
  // the trunk carries on as the leader; the other limbs leave it at different heights (not a clean Y)
  const J = (i: number, amt: number) => SEED ? (h01(SEED * 3.17 + i, 5.3) - 0.5) * 2 * amt : 0;   // variants move their limbs
  const ld = SP.leader ?? 0.522, nl = SP.limbs ?? 3, kx = RX / 312, ky = RYB / 272;
  if (SP.stems) {
    // shrub: several stems fan out from the ground into the clump
    for (let i = 0; i < SP.stems; i++) {
      const u = SP.stems > 1 ? i / (SP.stems - 1) - 0.5 : 0;
      limb(forkI, [C[0] + u * RX * 1.1 + J(i, 20), C[1] + RYB * (0.25 + 0.35 * Math.abs(u)) + J(i + 5, 12), (h01(i, SEED + 1) - 0.5) * 60], 1);
    }
  } else {
    const leader = limb(forkI, [C[0] + 1 + J(1, 14), C[1] + ld * (ld < 0 ? RYT : RYB) + J(2, 20), -6], ld < 0 ? 0.5 : 1);
    if (nl >= 1) limb(forkI, [C[0] + 105 * kx + J(3, 26), C[1] + 164 * ky + J(4, 24), -12], 2);                                      // right limb from the fork
    if (nl >= 2) limb(leader[Math.round(leader.length * 0.3)], [C[0] - 78 * kx + J(5, 26), C[1] + 164 * ky + J(6, 24), 14], 1.5);   // left limb higher up the leader
    if (nl >= 3) limb(leader[Math.round(leader.length * 0.75)], [C[0] + 51 * kx, C[1] + 102 * ky, -16], 1);   // one behind, higher still
  }
  const DI = 80, DK = 13, STEP = 7.5;
  const alive = A.map(() => true);
  const best = A.map(() => -1), bestD = A.map(() => 1e9);
  let checked = 0;
  for (let iter = 0; iter < 400; iter++) {
    // update nearest node for each attractor (only new nodes need checking)
    for (let ai = 0; ai < A.length; ai++) if (alive[ai]) {
      for (let ni = checked; ni < N.length; ni++) {
        const d = Math.hypot(A[ai][0] - N[ni].p[0], A[ai][1] - N[ni].p[1], A[ai][2] - N[ni].p[2]);
        if (d < bestD[ai]) { bestD[ai] = d; best[ai] = ni; }
      }
    }
    checked = N.length;
    const pull = new Map<number, V3>();
    for (let ai = 0; ai < A.length; ai++) if (alive[ai] && bestD[ai] < DI) {
      const n = N[best[ai]].p, d = norm([A[ai][0] - n[0], A[ai][1] - n[1], A[ai][2] - n[2]]);
      pull.set(best[ai], add(pull.get(best[ai]) ?? [0, 0, 0], d));
    }
    if (pull.size === 0) break;
    for (const [ni, v] of pull) {
      // a little randomness = angular, kinked branches; slight upward tendency
      const d = norm(add(norm(v), [(r() - 0.5) * 0.45, (r() - 0.5) * 0.35 - 0.08, (r() - 0.5) * 0.3]));
      const np = add(N[ni].p, mul(d, STEP));
      N.push({p: np, parent: ni, kids: 0, w: 0, it: iter}); N[ni].kids++;
    }
    for (let ai = 0; ai < A.length; ai++) if (alive[ai]) {
      for (let ni = checked; ni < N.length; ni++) if (Math.hypot(A[ai][0] - N[ni].p[0], A[ai][1] - N[ni].p[1], A[ai][2] - N[ni].p[2]) < DK) { alive[ai] = false; break; }
    }
  }
  // pipe model thickness: tips thin, parents carry their children
  const wq = N.map(() => 0);
  for (let i = N.length - 1; i >= 0; i--) {
    const n = N[i]; if (n.kids === 0) wq[i] = Math.max(wq[i], Math.pow(0.55, 2.4));
    n.w = Math.pow(wq[i], 1 / 2.4);
    if (n.parent >= 0) wq[n.parent] += Math.pow(n.w, 2.4);
  }
  const fork = forkI;
  const scale = 18 * TW / Math.max(1, N[fork].w);
  // clusters: climb from a node while the parent branch is still thin; the node reached is the cluster root and its
  // parent (on the thicker branch) is the pivot
  PIVOTS = new Map();
  const clusterOf = (i: number) => {
    let j = i;
    if (N[j].w * scale >= CLUSTER_W) return -1;
    while (N[j].parent > fork && N[N[j].parent].w * scale < CLUSTER_W) j = N[j].parent;
    if (!PIVOTS.has(j)) PIVOTS.set(j, N[Math.max(0, N[j].parent)].p);
    return j;
  };
  // segments (above the fork; the trunk itself is drawn by trunk())
  for (let i = fork + 1; i < N.length; i++) {
    const n = N[i], pa = N[n.parent];
    const w1 = Math.max(0.4, n.w * scale * (n.kids === 0 ? 0.3 : 1)), w0 = Math.max(0.6, pa.w * scale);
    const cl = clusterOf(i);
    const cap = (y: number) => (y > F - 72 ? 19 : 15) * Math.max(0.5, TW);
    items.push({kind: 'seg', a: pa.p, b: n.p, w0: Math.min(w0, cap(pa.p[1])), w1: Math.min(w1, cap(n.p[1])), depth: w0 > 5 ? 0 : w0 > 2.5 ? 1 : 3, z: (n.p[2] + pa.p[2]) / 2, cl, it: n.it ?? -1});
    // leaves on thin twigs: alternate sides along the segment, more at the very tips
    if (n.w * scale < 2.2 && n.p[1] < (SP.stems ? 1060 : F - 24)) {
      const dx = n.p[0] - pa.p[0], dy = n.p[1] - pa.p[1], ang = Math.atan2(dy, dx);
      // a messy cluster around the twig, not a tidy row: random offsets, mostly pointing away from the twig
      const rim = sstep(0.82, 0.98, envD(n.p));                           // near the outline: many tiny leaves
      const cnt = Math.round((n.kids === 0 ? 6 : 4) * (1 + rim * 1.2));
      for (let k = 0; k < cnt; k++) {
        const t = r(), bx = pa.p[0] + dx * t, by = pa.p[1] + dy * t;
        const la = ang + (r() < 0.5 ? 1 : -1) * (0.3 + r() * 1.3), s = (3.4 + r() * 3.2) * (1 - rim * 0.42) * LS, off = s * (0.4 + r() * 1.3);
        const lf = leafAt(bx + Math.cos(la) * off + (r() - 0.5) * 4, by + Math.sin(la) * off + (r() - 0.5) * 4, n.p[2] + (r() - 0.5) * 10, s, la + (r() - 0.5) * 1.2, Math.sin(la) < 0 ? 1 : -1);
        lf.cl = cl < 0 ? clusterOf(n.parent) : cl; items.push(lf);
      }
    }
  }
  return items;
  function leafAt(x: number, y: number, z: number, s: number, ang: number, upper: number): Leaf {
    const P: V3 = [x, y, z], e = envD(P);
    const gN = norm([(x - C[0]) / RX, (y - C[1]) / (RYB * 0.993), z / RZ]);
    const nz = vnoise3(x / 34, y / 30) * 0.65 + vnoise3(x / 13, y / 12) * 0.35;
    const tv = (sstep(0.4, 0.62, nz) - 0.5) * 0.2;                         // patchy mosaic: lit patches vs darker gaps
    let v = 0.5 + 0.3 * dot(gN, SUN) + tv * 1.5 - sstep(0, -0.5, z / RZ) * 0.14 + upper * 0.05 + (r() - 0.5) * 0.05;
    v -= (1 - Math.min(1, e)) * 0.34 * sstep(0.15, -0.45, z / RZ);
    v -= sstep(C[1] + 0.34 * RYB, C[1] + 0.93 * RYB, y) * 0.08;
    v -= sstep(0.82, 1.02, e) * 0.16;                                     // the outer rim of leaves is seen edge-on: darker
    v -= sstep(C[0] + 0.087 * RX, C[0] + 1.02 * RX, x) * 0.08;
    if (SP.tiers) v += 0.4 * (0.32 - tierFrac(P));                         // conifer: each tier lit on top, dark beneath
    if (CLUMPS.length) {
      // clump lighting: this clump's own rounded form, shade cast by the clumps above-left, darker clump edges,
      // only a trace of the old mosaic
      const [cl, bd] = clumpOf(P);
      if (cl) {
        const ln = norm([(x - cl.x) / cl.r, (y - cl.y) / cl.r, (z - cl.z) / cl.r]);
        let sh = 0;
        for (const c2 of CLUMPS) { if (c2 === cl) continue; const dy = y - c2.y, dx = x - c2.x - dy * 0.55;
          if (dy > 0 && dy < c2.r * 1.7 && Math.abs(dx) < c2.r * 0.95 && c2.z > z - c2.r * 0.6) sh = Math.max(sh, (1 - dy / (c2.r * 1.7)) * (1 - Math.abs(dx) / (c2.r * 0.95))); }
        v = 0.46 + 0.36 * dot(ln, SUN) + 0.1 * dot(gN, SUN) + tv * 0.45 - 0.2 * sh - 0.1 * sstep(0.7, 1.05, bd) + upper * 0.04 + (r() - 0.5) * 0.04;
        v -= sstep(C[1] + 0.34 * RYB, C[1] + 0.93 * RYB, y) * 0.07;
      }
    }
    return {kind: 'leaf', x, y, z, s, ang, v, lit: v > 0.64 && z > -30};
  }
}
function vnoise3(x: number, y: number) {
  const h = (i: number, j: number) => { let t = Math.imul(i * 374761393 + j * 668265263, 1274126177); t ^= t >>> 15; return ((t >>> 0) % 10000) / 10000; };
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return h(xi, yi) * (1 - u) * (1 - v) + h(xi + 1, yi) * u * (1 - v) + h(xi, yi + 1) * (1 - u) * v + h(xi + 1, yi + 1) * u * v;
}

// deterministic 0..1 hash of a position (picks each leaf's imperfection, each bark mark)
const h01 = (x: number, y: number) => { const t = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return t - Math.floor(t); };

function leafPath(g: C2, x: number, y: number, s: number, a: number) {
  // not every leaf is perfect: lopsided, bitten (a notch in one side), or a split tip; chosen by position
  const hv = h01(x, y), hv2 = h01(y, x);
  const nd = SP.needle ? 1 : 0;                                              // conifer: long thin needle sprays
  const c = Math.cos(a), sn = Math.sin(a), L = s * (0.85 + hv2 * 0.35) * (1 + 0.5 * nd), Wd = s * (nd ? 0.3 : 0.74);
  const up = hv < 0.25 ? 1.35 : 1, dn = hv < 0.25 ? 0.75 : 1;                // lopsided
  const p = (u: number, v: number): [number, number] => [x + u * c - v * sn, y + u * sn + v * c];
  const [tx, ty] = p(L, 0), [bx, by] = p(-L * 0.8, 0), [ux, uy] = p(-L * 0.1, -Wd * 1.4 * up), [dx, dy] = p(-L * 0.1, Wd * 1.4 * dn);
  g.beginPath(); g.moveTo(bx, by);
  if (hv >= 0.25 && hv < 0.42) {
    // bitten: the upper edge dips inward near the middle
    const [m1x, m1y] = p(-L * 0.2, -Wd * 0.75), [nx, ny] = p(L * 0.15, -Wd * 0.18), [m2x, m2y] = p(L * 0.55, -Wd * 0.55);
    g.quadraticCurveTo(m1x, m1y - 0, ...p(-L * 0.05, -Wd * 0.62)); g.lineTo(nx, ny); g.quadraticCurveTo(m2x, m2y, tx, ty);
  } else g.quadraticCurveTo(ux, uy, tx, ty);
  if (hv >= 0.42 && hv < 0.54) {
    // split tip: a small V cut into the end
    const [vx, vy] = p(L * 0.62, Wd * 0.08), [t2x, t2y] = p(L * 0.82, Wd * 0.5);
    g.lineTo(vx, vy); g.lineTo(t2x, t2y);
  }
  g.quadraticCurveTo(dx, dy, bx, by); g.closePath();
}

// a branch segment, two-tone across its width: lit grey-lavender on the sun side, navy on the shadow side
function drawSeg(g: C2, s: Seg, litBand = false) {
  const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const quad = (w0: number, w1: number, o0: number, o1: number) => {
    g.beginPath();
    g.moveTo(s.a[0] + nx * (o0 - w0 / 2), s.a[1] + ny * (o0 - w0 / 2)); g.lineTo(s.b[0] + nx * (o1 - w1 / 2), s.b[1] + ny * (o1 - w1 / 2));
    g.lineTo(s.b[0] + nx * (o1 + w1 / 2), s.b[1] + ny * (o1 + w1 / 2)); g.lineTo(s.a[0] + nx * (o0 + w0 / 2), s.a[1] + ny * (o0 + w0 / 2)); g.closePath(); g.fill();
    // round joints
    g.beginPath(); g.arc(s.a[0] + nx * o0, s.a[1] + ny * o0, w0 / 2, 0, Math.PI * 2); g.fill();
  };
  const quadNoCap = (w0: number, w1: number, o0: number, o1: number) => {
    g.beginPath();
    g.moveTo(s.a[0] + nx * (o0 - w0 / 2), s.a[1] + ny * (o0 - w0 / 2)); g.lineTo(s.b[0] + nx * (o1 - w1 / 2), s.b[1] + ny * (o1 - w1 / 2));
    g.lineTo(s.b[0] + nx * (o1 + w1 / 2), s.b[1] + ny * (o1 + w1 / 2)); g.lineTo(s.a[0] + nx * (o0 + w0 / 2), s.a[1] + ny * (o0 + w0 / 2)); g.closePath(); g.fill();
  };
  if (!litBand) {
    // width wobbles node to node (hash of the node position, so the two segments meeting at a node agree)
    const wa = s.w0 * (0.88 + 0.24 * h01(s.a[0], s.a[1])), wb = s.w1 * (0.88 + 0.24 * h01(s.b[0], s.b[1]));
    g.fillStyle = BK.body; quad(wa, wb, 0, 0);
    g.beginPath(); g.arc(s.b[0], s.b[1], wb / 2, 0, Math.PI * 2); g.fill();   // round end too: no flat cut where a limb leaves the front pass
    return;
  }
  // the sun is upper left: the lit side is the one whose normal points left/up
  const litSide = nx < 0 ? 1 : -1;                                   // always the left (sun) side, no flipping at kinks
  const lowK = sstep(F - 107, F + 18, (s.a[1] + s.b[1]) / 2);                // grey bark only near the fork; higher up the limbs go navy
  if (s.w0 > 1.8) {
    // a stroke with round caps, so the stripe stays continuous through the kinks
    const k = 0.16 + 0.5 * lowK, off = litSide * (0.32 - 0.12 * lowK);   // near the fork the bark is mostly lit, like the trunk
    g.strokeStyle = css(lerpC(hx(BK.lo), hx(BK.hi), lowK), 0.9); g.lineCap = 'round';
    g.lineWidth = (s.w0 + s.w1) / 2 * k;
    g.beginPath(); g.moveTo(s.a[0] + nx * s.w0 * off, s.a[1] + ny * s.w0 * off); g.lineTo(s.b[0] + nx * s.w1 * off, s.b[1] + ny * s.w1 * off); g.stroke();
  }
  // imperfections: nicks in the lit bark, and now and then the cut stub of a lost twig
  const ux = dx / L, uy = dy / L, wm = (s.w0 + s.w1) / 2;
  if (wm > 5 && h01(s.a[0] + 3.1, s.a[1]) < 0.16) {
    const t = 0.2 + 0.6 * h01(s.a[1], s.a[0] + 1.7), px = s.a[0] + dx * t, py = s.a[1] + dy * t, sd = nx < 0 ? 1 : -1;
    const ex = px + nx * sd * wm * 0.5, ey = py + ny * sd * wm * 0.5;           // a point on the lit edge
    g.strokeStyle = BK.body; g.lineWidth = Math.max(0.8, wm * 0.14); g.lineCap = 'round';
    g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex - nx * sd * wm * 0.45 + ux * 1.5, ey - ny * sd * wm * 0.45 + uy * 1.5); g.stroke();
    g.strokeStyle = css(lerpC(hx(BK.chip[0]), hx(BK.chip[1]), lowK), 0.75); g.lineWidth = Math.max(0.6, wm * 0.08);
    g.beginPath(); g.moveTo(ex - ux * 1.2, ey - uy * 1.2); g.lineTo(ex - nx * sd * wm * 0.3 - ux * 0.6, ey - ny * sd * wm * 0.3 - uy * 0.6); g.stroke();
  }
  if (wm > 4.5 && h01(s.a[1] + 0.5, s.a[0] + 7) < 0.16) {
    const side = h01(s.b[0], s.a[1]) < 0.5 ? 1 : -1, ang = Math.atan2(uy, ux) + side * (0.7 + 0.4 * h01(s.b[1], 2));
    const len = 5 + 6 * h01(s.a[0], 9), px = (s.a[0] + s.b[0]) / 2, py = (s.a[1] + s.b[1]) / 2;
    const qx = px + Math.cos(ang) * len, qy = py + Math.sin(ang) * len, w0 = wm * 0.42, w1 = wm * 0.3, cx = -Math.sin(ang), cy = Math.cos(ang);
    g.fillStyle = BK.body;
    g.beginPath(); g.moveTo(px + cx * w0 / 2, py + cy * w0 / 2); g.lineTo(qx + cx * w1 / 2, qy + cy * w1 / 2); g.lineTo(qx - cx * w1 / 2, qy - cy * w1 / 2); g.lineTo(px - cx * w0 / 2, py - cy * w0 / 2); g.closePath(); g.fill();
    g.fillStyle = css(lerpC(hx(BK.chip[0]), hx(BK.stops[0]), lowK));               // the pale cut face
    g.beginPath(); g.ellipse(qx, qy, w1 * 0.32, w1 * 0.55, ang, 0, Math.PI * 2); g.fill();
  }
}

// the trunk again, carried up into the main limb and faded out there, so trunk and limb read as one piece of wood
function trunkBlend(g: C2) {
  if (SP.stems) return;
  const c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
  const t = c.getContext('2d')!; t.scale(S, S); trunk(t, true);
  t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'destination-in';
  const k = (1066 - F) / 214;
  const fade = t.createLinearGradient(0, (1066 - 274 * k) * S, 0, (1066 - 220 * k) * S); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
  t.fillStyle = fade; t.fillRect(0, 0, W * S, H * S);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(c, 0, 0); g.restore();
}

// the species' trunk: the study trunk stretched to this height and girth, then bent row by row (lean, S-curve)
function trunk(g: C2, extend = false) {
  if (SP.stems) return;
  const k = (1066 - F) / 214, straight = !(SP.lean || SP.curve), GI = SP.girth;
  if (straight && k === 1 && TW === 1 && !GI) { trunkBase(g, extend); return; }
  const c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
  const t = c.getContext('2d')!; t.scale(S, S);
  t.translate(337, 1066); t.scale(GI ? 1 : TW, k); t.translate(-337, -1066);
  trunkBase(t, extend);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  if (straight && !GI) g.drawImage(c, 0, 0);
  else {
    const y0 = Math.max(0, Math.floor((F - 90) * S));
    for (let y = y0; y < 1072 * S; y += 2) {
      const f = Math.min(1, Math.max(0, (1066 - y / S) / (1066 - F)));   // above the fork the wood carries straight on
      // girth: wide, flaring into the roots at the ground, easing back toward the fork
      const gt = SP.girthTop ?? 0, gw = GI ? 1 + (GI - 1) * (gt + (1 - gt) * Math.pow(1 - f, 0.7)) + GI * 0.5 * Math.pow(1 - f, 6) : 1;   // eases into the boughs at the fork
      g.drawImage(c, 0, y, W * S, 2, (trunkOff(f) + 337 - 337 * gw) * S, y, W * S * gw, 2);
    }
  }
  g.restore();
}

function trunkBase(g: C2, extend = false) {
  // trunk: slight S, wider root; lit left, shadow right edge, bark streaks
  const pts: [number, number][] = [[337, 1066], [336, 1046], [336, 1010], [337, 950], [340, 900], [342, 852]];
  if (extend) pts.push([341, 822], [339.6, 792]);                      // follows the leader's line up
  const wAt = (i: number) => i === 0 ? 38 : 29 - i * 1.9;            // root flare at the ground
  const left: [number, number][] = [], right: [number, number][] = [];
  // sample the outline finely: the width wobbles, and two dents bite into the edges (old wounds)
  const dent = (y: number, y0: number, depth: number) => depth * Math.max(0, 1 - Math.abs(y - y0) / 7);
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], n = Math.max(1, Math.round(Math.abs(y1 - y0) / 4));
    for (let k = 0; k < n; k++) {
      const t = k / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, w = wAt(i) + (wAt(i + 1) - wAt(i)) * t;
      const wl = (vnoise3(y / 11, 3.7) - 0.5) * 2.2 + dent(y, 968, 2.6), wr = (vnoise3(y / 9, 8.1) - 0.5) * 2.4 + dent(y, 905, 3.2);
      left.push([x - w / 2 + wl, y]); right.push([x + w / 2 - wr, y]);
    }
  }
  left.push([pts[pts.length - 1][0] - wAt(pts.length - 1) / 2, pts[pts.length - 1][1]]); right.push([pts[pts.length - 1][0] + wAt(pts.length - 1) / 2, pts[pts.length - 1][1]]);
  const tg = g.createLinearGradient(318, 0, 351, 0);
  BK.stops.forEach((c, i) => tg.addColorStop([0, 0.4, 0.66, 0.78, 1][i], c));
  g.beginPath(); g.moveTo(...left[0]); for (const p of left) g.lineTo(...p); for (const p of [...right].reverse()) g.lineTo(...p); g.closePath();
  g.fillStyle = tg; g.fill();
  if (SP.bark === 'birch') {
    // birch: dark horizontal lenticels and black patches across the white bark
    g.save(); g.clip(); const rb = rng(31 + SEED);
    for (let i = 0; i < 46; i++) {
      const y = 800 + rb() * 262, x = 318 + rb() * 34, len = 3 + rb() * 9;
      g.fillStyle = `rgba(40,38,48,${0.45 + rb() * 0.4})`; g.beginPath(); g.ellipse(x, y, len / 2, 0.6 + rb() * 1.1, (rb() - 0.5) * 0.15, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 6; i++) { const y = 840 + rb() * 220, x = 318 + rb() * 30; g.fillStyle = 'rgba(34,32,40,0.75)'; g.beginPath(); g.ellipse(x, y, 3 + rb() * 5, 2 + rb() * 3, rb(), 0, Math.PI * 2); g.fill(); }
    g.restore();
  }
  const r = rng(9);
  for (let i = 0; i < 16; i++) { const y = 870 + r() * 180, x = 329 + r() * 13; g.strokeStyle = r() < 0.5 ? BK.mkL : BK.mkD; g.lineWidth = 0.8 + r(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 2, y + 8 + r() * 22); g.stroke(); }
  // a faint warm reflected tone low on the trunk
  g.fillStyle = 'rgba(200,160,160,0.12)'; g.fillRect(330, 990, 6, 60);
  // bark cracks: short dark curved marks across the trunk, a few with a light lip above
  // edges at a given height (marks stay inside the bark)
  const edgeAt = (y: number) => { let bi = 0; for (let i = 0; i < left.length; i++) if (Math.abs(left[i][1] - y) < Math.abs(left[bi][1] - y)) bi = i; return [left[bi][0], right[bi][0]]; };
  for (let i = 0; i < 7; i++) {
    const y = 870 + r() * 175, [lx, rx] = edgeAt(y), len = 2 + r() * 6, x = lx + len / 2 + 2 + r() * Math.max(1, rx - lx - len - 4);
    const tilt = (r() - 0.5) * 3;
    g.strokeStyle = BK.crack(0.3 + r() * 0.3); g.lineWidth = 0.7 + r() * 0.8;
    g.beginPath(); g.moveTo(x - len / 2, y - tilt / 2); g.quadraticCurveTo(x, y + 1.2 + r(), x + len / 2, y + tilt / 2); g.stroke();
    if (r() < 0.4) { g.strokeStyle = BK.lip(0.45); g.lineWidth = 0.6; g.beginPath(); g.moveTo(x - len / 2, y - tilt / 2 - 1); g.quadraticCurveTo(x, y + 0.2, x + len / 2, y + tilt / 2 - 1.2); g.stroke(); }
  }
  // the dents get a shadowed inside edge
  g.fillStyle = BK.crack(0.6);
  g.beginPath(); g.ellipse(328.2, 968, 1.6, 5.5, 0, 0, Math.PI * 2); g.fill();
  // a knot scar: dark eye with a lit rim on the upper-left
  g.fillStyle = BK.knot[0]; g.beginPath(); g.ellipse(332, 1003, 2.6, 4.2, 0.1, 0, Math.PI * 2); g.fill();
  g.fillStyle = BK.knot[1]; g.beginPath(); g.ellipse(332.4, 1003.6, 1.3, 2.6, 0.1, 0, Math.PI * 2); g.fill();
  g.strokeStyle = BK.lip(0.8); g.lineWidth = 0.9; g.beginPath(); g.ellipse(332, 1003, 3.4, 5, 0.1, Math.PI * 0.95, Math.PI * 1.6); g.stroke();
  // light bark chips on the lit side
  for (let i = 0; i < 6; i++) { const y = 880 + r() * 160, x = edgeAt(y)[0] + 2.5 + r() * 5; g.fillStyle = BK.lip(0.7); g.beginPath(); g.ellipse(x, y, 0.8 + r(), 1.6 + r() * 2, 0, 0, Math.PI * 2); g.fill(); }
  if (!extend) {
    // a cut stub of an old branch on the left: navy stump, pale cut face
    // short and angled up, like a pruned twig
    g.fillStyle = BK.knot[1]; g.beginPath(); g.moveTo(330, 938); g.lineTo(322, 926); g.lineTo(325.5, 923.5); g.lineTo(331, 930); g.closePath(); g.fill();
    g.fillStyle = BK.stops[1]; g.beginPath(); g.ellipse(323.6, 924.6, 1.5, 2.4, 0.6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = BK.mkD; g.lineWidth = 0.9; g.beginPath(); g.moveTo(330, 931); g.lineTo(325, 924.5); g.stroke();
  }
}

function grass(g: C2) {
  const r = rng(5);
  g.save(); g.lineCap = 'round';
  // soft painted patch under the tuft
  g.filter = 'blur(3px)';
  for (let i = 0; i < 60; i++) {
    const x = 215 + r() * 280, y = 1058 + r() * 22;
    const f = (1 - Math.abs(x - 348) / 145) * (0.45 + 0.55 * Math.abs(Math.sin(x * 0.045 + 1.3)));   // lumpy, broken patch
    if (f <= 0) continue;
    g.fillStyle = css(lerpC(hx('#4c9539'), hx('#94cc6c'), r()), 0.3 * f + 0.04);
    g.beginPath(); g.ellipse(x, y, 10 + r() * 22, 4 + r() * 6, 0, 0, Math.PI * 2); g.fill();
  }
  // dry-brush streaks
  g.filter = 'blur(0.7px)';
  for (let i = 0; i < 1100; i++) {
    const x = 205 + r() * 300, y = 1050 + Math.pow(r(), 1.5) * 46, cx = 348;
    const fall = (1 - Math.min(1, Math.abs(x - cx) / 150)) * (0.3 + 0.7 * Math.abs(Math.sin(x * 0.045 + 1.3))) - Math.max(0, (y - 1074) / 40);
    if (r() > 0.1 + fall * 0.9) continue;
    // darker green toward the trunk and the back edge, light at the front; short strokes at varied angles
    const dark = 0.55 * Math.max(0, 1 - Math.abs(x - cx) / 60) + 0.3 * (1 - Math.min(1, (y - 1050) / 20));
    g.strokeStyle = css(lerpC(hx('#3d8a32'), hx('#a8da7c'), Math.max(0, Math.pow(r(), 0.9) - dark * 0.5)), 0.55 + 0.4 * Math.max(0, fall));
    g.lineWidth = 1.4 + r() * 2.4; const len = 2 + r() * 7, a = (r() - 0.5) * 1.1 - 0.25;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  }
  // dense tuft right at the trunk: dark roots, lit tips, leaning outward
  for (let i = 0; i < 260; i++) {
    const dxT = (r() - 0.5) * 2 * (20 + r() * 34), x = 338 + dxT, y = 1062 + r() * 12;
    const h = (8 + r() * 18) * (1 - Math.abs(dxT) / 60);
    if (h < 4) continue;
    const gr = g.createLinearGradient(0, y, 0, y - h); gr.addColorStop(0, '#2c6627'); gr.addColorStop(1, r() < 0.6 ? '#8fcb62' : '#5c9e3f');
    g.strokeStyle = gr; g.lineWidth = 1 + r() * 1.4;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + dxT * 0.05, y - h * 0.6, x + dxT * 0.18 + (r() - 0.5) * 8, y - h); g.stroke();
  }
  // a few loose clumps off the main patch (painted dabs, not ovals)
  for (const [cx2, cy2, n] of [[232, 1072, 26], [458, 1070, 30], [492, 1074, 16], [270, 1082, 14]] as const) {
    for (let i = 0; i < n * 3; i++) {
      const x = cx2 + (r() - 0.5) * n * 1.1, y = cy2 + (r() - 0.5) * 7;
      g.strokeStyle = css(lerpC(hx('#4e9a3c'), hx('#b2df86'), r()), 0.7);
      g.lineWidth = 1.3 + r() * 2; const len = 2 + r() * 5, a = (r() - 0.5) * 1.2 - 0.3;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
  }
  g.filter = 'none';
  // a tuft of blades at the trunk: dark at the root, light tips
  for (let i = 0; i < 520; i++) {
    // blades across the whole patch, in lumpy clumps; tallest at the trunk
    const x = 240 + r() * 230, y = 1056 + r() * 22;
    const lump = Math.abs(Math.sin(x * 0.045 + 1.3)), near = 1 - Math.abs(x - 345) / 120;
    const h = (5 + r() * 16) * Math.max(0, near) * (0.35 + 0.65 * lump) + (Math.abs(x - 345) < 30 ? r() * 12 : 0);
    if (h < 3.5 || r() > 0.25 + 0.75 * lump) continue;
    const gr = g.createLinearGradient(0, y, 0, y - h); gr.addColorStop(0, '#2f6e2a'); gr.addColorStop(1, r() < 0.5 ? '#9fd470' : '#6bab48');
    g.strokeStyle = gr; g.lineWidth = 0.9 + r() * 1.3;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * 6, y - h * 0.6, x + (r() - 0.5) * 14, y - h); g.stroke();
  }
  g.restore();
}

// foreground bunches: a few sprays nearest the viewer, in the middle and lower crown, over the limbs.
// A thin twig, a dark under-body, then leaves lit from the upper left (shadowed underneath)
function foreBunches(g: C2, only = -1) {
  const r = rng(515);
  let bi = -1;
  const B: [number, number, number, number, number][] = [
    // x, y, radius, leaves, twig angle
    [296, 706, 26, 46, -2.4], [394, 730, 24, 40, -0.7], [346, 652, 22, 34, -1.6], [248, 754, 21, 32, -2.7],
    [450, 688, 22, 34, -0.4], [318, 786, 15, 20, -2.2], [412, 792, 14, 18, -0.9], [212, 668, 18, 26, -2.9],
  ];
  for (const [cx1, cy1, R0, n, ta] of B.slice(0, SP.bunches ?? 8)) {
    bi++;
    // placed relative to the crown (the study tree's positions, stretched to this crown)
    const cx0 = C[0] + (cx1 - 333) / 312 * RX, cy0 = C[1] + (cy1 - 548) / 272 * RYB, R = R0 * LS;
    const cx = cx0 + (SEED ? (h01(SEED + cx1, 1.3) - 0.5) * 30 : 0), cy = cy0 + (SEED ? (h01(cy1, SEED + 2.1) - 0.5) * 24 : 0);
    const alt = isAlt(cx0, cy0);
    // twig through the spray, from its inner side
    const tx0 = cx - Math.cos(ta) * R * 1.1, ty0 = cy - Math.sin(ta) * R * 1.1, tx1 = cx + Math.cos(ta) * R * 0.6, ty1 = cy + Math.sin(ta) * R * 0.6;
    const L: [number, number, number, number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * R, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.8;
      const lx = (x - cx) / R, ly = (y - cy) / R;
      const v = 0.36 - 0.16 * ly - 0.08 * lx + (r() - 0.5) * 0.08 + (ly < -0.35 && lx < 0.3 ? 0.12 : 0);
      L.push([x, y, 4.6 + r() * 3.2, a + (r() - 0.5) * 1.4, v]);
    }
    if (only >= 0 && bi !== only) continue;
    BUNCH = {cx, cy, R, px: tx0, py: ty0};
    g.strokeStyle = BK.body; g.lineWidth = 1.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(tx0, ty0); g.quadraticCurveTo((tx0 + tx1) / 2 + 3, (ty0 + ty1) / 2 + 2, tx1, ty1); g.stroke();
    for (const [x, y, s, a, v] of L) { g.fillStyle = css(leafColour(Math.min(v - 0.14, 0.3), alt)); leafPath(g, x + 0.8, y + 1.2, s * 1.45 * LS, a); g.fill(); }
    L.sort((p, q) => p[4] - q[4]);                // darker first, the lit ones on top
    for (const [x, y, s, a, v] of L) { g.fillStyle = css(leafColour(v, alt)); leafPath(g, x, y, s * LS, a); g.fill(); }
  }
}

// ---- shared by the flat tree and the wind pieces (all positions follow the species' crown) ----
// far leaves: the back of the crown, seen through the gaps. Dark, slightly hazy; they close the big openings
// but stay off the outer rim, so the silhouette keeps its lace
function farLeaves(): [number, number, number, number, string][] {
  const rf = rng(4242), out: [number, number, number, number, string][] = [];
  const n = Math.round(2600 * DENS * Math.min(1.5, Math.max(0.5, (RX * (RYT + RYB)) / (312 * 572))));
  const yLow = C[1] + 0.69 * RYB;
  for (let i = 0; i < n; i++) {
    const x = C[0] + (rf() * 2 - 1) * RX * 1.058, y = C[1] + (rf() * 2 - 1) * RYT * 0.967, e = envD([x, y, 0]);
    if (e > (CLUMPS.length ? 1.05 : 0.9) || y > (SP.stems ? 1058 : F - 22)) continue;
    if (CLUMPS.length && clumpOf([x, y, 0])[1] > 0.9) continue;
    if (SP.open !== false && y > yLow && Math.abs(x - FX - 1) < 30 * TW + (y - yLow) * 0.9 && rf() < 0.75) continue;   // the limbs still read below
    if (SP.tiers && tierFrac([x, y, 0]) > 0.74) continue;
    const v = 0.24 + 0.12 * rf() + 0.08 * sstep(0.6, 0.2, (y - (C[1] - RYT)) / (RYT + RYB));
    out.push([x, y, (3.5 + rf() * 3) * LS, rf() * 6.28, css(lerpC(leafColour(v), FARMIX, 0.22))]);
  }
  return out;
}
// small sky specks through the crown (light seen between leaves), leaf-shaped
function speckList(): [number, number, number, number][] {
  const rs = rng(808), out: [number, number, number, number][] = [];
  for (let i = 0; i < 380 * DENS; i++) {
    const x = C[0] + (rs() * 2 - 1) * RX * 0.962, y = C[1] - RYT * 0.993 + rs() * (RYT * 0.993 + RYB * 0.816), e = envD([x, y, 0]);
    if (e > 0.92 || e < 0.25 || rs() > 0.35 + 0.5 * sstep(0.5, 0.9, e)) continue;
    out.push([x, y, 1.4 + rs() * 2.6, rs() * 3]);
  }
  return out;
}
function mottleList(r: () => number, n = 2600): [number, number, number, number, boolean][] {
  const out: [number, number, number, number, boolean][] = [];
  for (let i = 0; i < n; i++) {
    const x = C[0] - RX * 1.026 + r() * RX * 2.052, y = C[1] - RYT * 1.093 + r() * (RYT * 1.093 + RYB * 0.993), s = 3 + r() * 7;
    const light = r() < 0.5;
    out.push([x, y, s, r() * 3, light]);
  }
  return out;
}
const lowLimbs = (items: Item[]) => items.filter((it): it is Seg => it.kind === 'seg' && it.w0 > 4.2 * Math.max(0.6, TW) && Math.max(it.a[1], it.b[1]) > C[1] + 0.34 * RYB && it.z > -25);

// the tree alone on a transparent canvas (W*S x H*S), for scenes; seed picks the variant, sp the species
export function buildTree(seed = 0, sp: Species = STUDY): HTMLCanvasElement {
  SEED = seed; useSpecies(sp);
  const tree = document.createElement('canvas'); tree.width = W * S; tree.height = H * S;
  const g = tree.getContext('2d')!; g.scale(S, S);
  trunk(g);
  const items = grow();
  items.sort((p, q) => p.z - q.z);
  const r = rng(77);
  for (const [x, y, s, a, col] of farLeaves()) { g.fillStyle = col; leafPath(g, x, y, s, a); g.fill(); }
  for (const it of items) if (it.kind === 'leaf') {
    // dark body behind everything: fills the gaps between sprays (deep inside the crown it is darker)
    g.fillStyle = css(leafColour(Math.min(it.v - 0.12, 0.34), isAlt(it.x, it.y))); leafPath(g, it.x + 1, it.y + 1.5, it.s * (1.75 - 0.7 * sstep(0.8, 1.0, envD([it.x, it.y, it.z]))), it.ang); g.fill();
  }
  // painter's order: branches and leaves interleaved by depth; lit leaves go to their own layer
  const litC = document.createElement('canvas'); litC.width = W * S; litC.height = H * S; const lg = litC.getContext('2d')!; lg.scale(S, S);
  for (const it of items) {
    if (it.kind === 'seg') { if (it.w0 > 3.2 || (it.w0 > 1.4 && it.z < -20)) drawSeg(g, it); continue; }   // thin twigs mostly hidden in the foliage
    const alt = isAlt(it.x, it.y);
    g.fillStyle = css(leafColour(it.v + (r() - 0.5) * 0.03, alt)); leafPath(g, it.x, it.y, it.s, it.ang); g.fill();
    if (it.lit) {
      // lit leaves merge into irregular patches: the leaf plus two overlapping copies, on the soft layer
      lg.fillStyle = css(leafColour(it.v + 0.02, alt));
      for (let k = 0; k < 2; k++) { leafPath(lg, it.x + (r() - 0.5) * 4, it.y + (r() - 0.5) * 3, it.s * (1.0 + r() * 0.2), it.ang + (r() - 0.5) * 0.6); lg.fill(); }
    }
  }
  // lit patches: soft edge + inner mottling (lighter and darker dabs, only inside the patches)
  lg.globalCompositeOperation = 'source-atop';
  for (const [x, y, s, a, light] of mottleList(r)) { lg.fillStyle = light ? MOT_L : MOT_D; lg.beginPath(); lg.ellipse(x, y, s, s * 0.7, a, 0, Math.PI * 2); lg.fill(); }
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.filter = 'blur(0.6px)'; g.drawImage(litC, 0, 0); g.restore();
  const tg2 = tree.getContext('2d')!; tg2.save(); tg2.globalCompositeOperation = 'destination-out'; tg2.fillStyle = '#000';
  for (const [x, y, s, a] of speckList()) { leafPath(tg2, x, y, s, a); tg2.fill(); }
  tg2.restore();
  // the limbs low in the crown show in front (they are the nearest wood under the foliage)
  const low = lowLimbs(items);
  for (const it of low) drawSeg(g, it);           // dark body of the low limbs, in front
  for (const it of low) drawSeg(g, it, true);     // then their lit side, in one pass (no seams at the joints)
  trunkBlend(g);                                   // trunk again on top, fading up into the main limb: no collar, no seam
  foreBunches(g);                                  // nearest sprays hang in front of the limbs

  SEED = 0; useSpecies(STUDY);
  return tree;
}

// The same tree as PIECES for wind, in painter's order. Wood pieces never deform (the scene only leans them as a
// whole from the base); they are cropped to the tree's own box. Foliage pieces are separate leaf clusters, each on its
// own small canvas with a pivot where its twig system joins the branch: the scene rotates each one around that joint.
//   wood 'trunk' | back clusters | wood 'limbs' | front clusters | wood 'low' (low limbs + trunk blend) | fore bunches
export type TreePiece = {
  kind: 'wood' | 'cluster';
  c: HTMLCanvasElement;
  x: number; y: number;            // canvas origin, tree units (canvas pixel = tree unit * S)
  px: number; py: number;          // pivot, tree units
  ph: number;                      // phase seed 0..1 (desynchronises the clusters)
  rim: number;                     // 0 deep inside the crown .. 1 on the outline (outer clusters flutter more)
  flecks: number[];                // leaf centres (x, y pairs, tree units): where single leaves flip in the wind
  fc: string;                      // colour of a flipped leaf's pale underside
};
let BUNCH = {cx: 0, cy: 0, R: 0, px: 0, py: 0};
export function buildTreePieces(seed = 0, sp: Species = STUDY): TreePiece[] {
  SEED = seed; useSpecies(sp);
  const full = () => { const c = document.createElement('canvas'); c.width = W * S; c.height = H * S; const g = c.getContext('2d')!; g.scale(S, S); return {c, g}; };
  const T = full(), B = full(), D = full();
  const fc = css(lerpC(RAMP[8][1], [235, 245, 215], 0.7));
  trunk(T.g);
  const items = grow();
  items.sort((p, q) => p.z - q.z);
  const leaves = items.filter((it): it is Leaf => it.kind === 'leaf');
  const pivIds = [...PIVOTS.keys()];
  const nearestCl = (x: number, y: number) => {
    let best = pivIds[0], bd = 1e9;
    for (const id of pivIds) { const p = PIVOTS.get(id)!; const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; best = id; } }
    return best;
  };
  for (const lf of leaves) if (lf.cl === undefined || lf.cl < 0) lf.cl = nearestCl(lf.x, lf.y);
  // group everything by cluster
  type G = {id: number; leaves: Leaf[]; segs: Seg[]; far: [number, number, number, number, string][]; z: number};
  const groups = new Map<number, G>();
  const grp = (id: number) => { if (!groups.has(id)) groups.set(id, {id, leaves: [], segs: [], far: [], z: 0}); return groups.get(id)!; };
  for (const lf of leaves) grp(lf.cl!).leaves.push(lf);
  for (const it of items) if (it.kind === 'seg') {
    if (it.cl !== undefined && it.cl >= 0 && groups.has(it.cl)) groups.get(it.cl)!.segs.push(it);
    else if (it.w0 > 3.2 || (it.w0 > 1.4 && it.z < -20)) drawSeg(B.g, it);                   // structural wood
  }
  // far leaves (the back of the crown) belong to the nearest cluster, so the dark mass moves with its clump
  for (const f of farLeaves()) { const id = nearestCl(f[0], f[1]); if (groups.has(id)) groups.get(id)!.far.push(f); }
  const gl = [...groups.values()].filter((g) => g.leaves.length > 0);
  for (const g of gl) g.z = g.leaves.reduce((s, l) => s + l.z, 0) / g.leaves.length;
  gl.sort((a, b) => a.z - b.z);
  const zc = gl.length ? gl[Math.floor(gl.length * 0.4)].z : 0;
  const r = rng(77);
  // sky specks: same spots for every cluster (a hole shows where the clusters there all have one)
  const specks = speckList();
  const mottles = mottleList(rng(99));

  const clusterPiece = (g: G): TreePiece => {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const grow = (x: number, y: number, s: number) => { x0 = Math.min(x0, x - s); y0 = Math.min(y0, y - s); x1 = Math.max(x1, x + s); y1 = Math.max(y1, y + s); };
    for (const l of g.leaves) grow(l.x, l.y, l.s * 2.6 + 4);
    for (const f of g.far) grow(f[0], f[1], f[2] * 2);
    for (const s of g.segs) { grow(s.a[0], s.a[1], s.w0 + 2); grow(s.b[0], s.b[1], s.w0 + 2); }
    const piv = PIVOTS.get(g.id)!; grow(piv[0], piv[1], 4);
    x0 = Math.floor(x0); y0 = Math.floor(y0);
    const c = document.createElement('canvas'); c.width = Math.ceil((x1 - x0) * S) + 2; c.height = Math.ceil((y1 - y0) * S) + 2;
    const k = c.getContext('2d')!; k.scale(S, S); k.translate(-x0, -y0);
    for (const [x, y, s, a, col] of g.far) { k.fillStyle = col; leafPath(k, x, y, s, a); k.fill(); }
    for (const l of g.leaves) { k.fillStyle = css(leafColour(Math.min(l.v - 0.12, 0.34), isAlt(l.x, l.y))); leafPath(k, l.x + 1, l.y + 1.5, l.s * (1.75 - 0.7 * sstep(0.8, 1.0, envD([l.x, l.y, l.z]))), l.ang); k.fill(); }
    // twigs and leaves interleaved by depth inside the cluster
    const own: Item[] = [...g.segs, ...g.leaves].sort((a, b) => a.z - b.z);
    const lit = document.createElement('canvas'); lit.width = c.width; lit.height = c.height;
    const lg = lit.getContext('2d')!; lg.scale(S, S); lg.translate(-x0, -y0);
    for (const it of own) {
      if (it.kind === 'seg') { if (it.w0 > 1.4) drawSeg(k, it); continue; }
      const alt = isAlt(it.x, it.y);
      k.fillStyle = css(leafColour(it.v + (r() - 0.5) * 0.03, alt)); leafPath(k, it.x, it.y, it.s, it.ang); k.fill();
      if (it.lit) {
        lg.fillStyle = css(leafColour(it.v + 0.02, alt));
        for (let q = 0; q < 2; q++) { leafPath(lg, it.x + (r() - 0.5) * 4, it.y + (r() - 0.5) * 3, it.s * (1.0 + r() * 0.2), it.ang + (r() - 0.5) * 0.6); lg.fill(); }
      }
    }
    lg.globalCompositeOperation = 'source-atop';
    for (const [x, y, s, a, light] of mottles) {
      if (x < x0 - 10 || x > x1 + 10 || y < y0 - 10 || y > y1 + 10) continue;
      lg.fillStyle = light ? MOT_L : MOT_D;
      lg.beginPath(); lg.ellipse(x, y, s, s * 0.7, a, 0, Math.PI * 2); lg.fill();
    }
    k.save(); k.setTransform(1, 0, 0, 1, 0, 0); k.filter = 'blur(0.6px)'; k.drawImage(lit, 0, 0); k.restore();
    k.save(); k.globalCompositeOperation = 'destination-out'; k.fillStyle = '#000';
    for (const [x, y, s, a] of specks) if (x > x0 && x < x1 && y > y0 && y < y1) { leafPath(k, x, y, s, a); k.fill(); }
    k.restore();
    const cxm = g.leaves.reduce((s, l) => s + l.x, 0) / g.leaves.length, cym = g.leaves.reduce((s, l) => s + l.y, 0) / g.leaves.length;
    const fl: number[] = [];
    for (const l of g.leaves) if (h01(l.x * 1.7, l.y * 0.3) < 0.06) fl.push(l.x, l.y);
    return {kind: 'cluster', c, x: x0, y: y0, px: piv[0], py: piv[1], ph: h01(g.id * 0.37, seed + 0.5), rim: sstep(0.6, 0.95, envD([cxm, cym, 0])), flecks: fl, fc};
  };
  const back = gl.filter((g) => g.z < zc).map(clusterPiece), front = gl.filter((g) => g.z >= zc).map(clusterPiece);

  const low = lowLimbs(items);
  for (const it of low) drawSeg(D.g, it);
  for (const it of low) drawSeg(D.g, it, true);
  trunkBlend(D.g);
  // fore bunches: each spray is its own cluster, pivoting where its twig leaves the limb
  const bunches: TreePiece[] = [];
  const dry = document.createElement('canvas').getContext('2d')!;
  const nb = SP.bunches ?? 8;
  for (let i = 0; i < nb; i++) {
    foreBunches(dry, i);
    const {cx, cy, R, px, py} = BUNCH;
    const x0 = Math.floor(Math.min(cx - R * 1.6 * LS, px - 4)), y0 = Math.floor(Math.min(cy - R * 1.6 * LS, py - 4));
    const x1 = Math.max(cx + R * 1.6 * LS, px + 4), y1 = Math.max(cy + R * 1.6 * LS, py + 4);
    const c = document.createElement('canvas'); c.width = Math.ceil((x1 - x0) * S); c.height = Math.ceil((y1 - y0) * S);
    const k = c.getContext('2d')!; k.scale(S, S); k.translate(-x0, -y0); foreBunches(k, i);
    const fl: number[] = []; for (let q = 0; q < 6; q++) fl.push(cx + (h01(i, q) - 0.5) * R * 1.4, cy + (h01(q, i + 3) - 0.5) * R);
    bunches.push({kind: 'cluster', c, x: x0, y: y0, px, py, ph: h01(i + 0.3, seed + 7), rim: 0.6, flecks: fl, fc});
  }
  // wood canvases cropped to the tree's box (saves most of the memory of a full 1440 x 2560 canvas)
  const bx0 = Math.max(0, Math.floor(Math.min(C[0] - RX * 1.3, FX - 60, 300) - 20)), bx1 = Math.min(W, Math.ceil(Math.max(C[0] + RX * 1.3, FX + 60, 380) + 20));
  const by0 = Math.max(0, Math.floor(C[1] - RYT * 1.25 - 30)), by1 = 1080;
  const wood = (src: HTMLCanvasElement): TreePiece => {
    const c = document.createElement('canvas'); c.width = (bx1 - bx0) * S; c.height = (by1 - by0) * S;
    c.getContext('2d')!.drawImage(src, -bx0 * S, -by0 * S);
    return {kind: 'wood', c, x: bx0, y: by0, px: 0, py: 0, ph: 0, rim: 0, flecks: [], fc};
  };
  SEED = 0; useSpecies(STUDY);
  return [wood(T.c), ...back, wood(B.c), ...front, wood(D.c), ...bunches];
}

// The growth of one tree, for teaching films: its trunk (canvas, tree units x S), the attraction points, every branch
// segment with the colonization step that grew it (-1 = trunk-fork limbs laid down first) and the crown envelope.
export type GrowSeg = {a: [number, number]; b: [number, number]; w0: number; w1: number; it: number; z: number};
export function growthLog(seed = 0, sp: Species = STUDY) {
  SEED = seed; useSpecies(sp);
  const trunkC = document.createElement('canvas'); trunkC.width = W * S; trunkC.height = H * S;
  const tg = trunkC.getContext('2d')!; tg.scale(S, S); trunk(tg);
  const items = grow();
  const segs: GrowSeg[] = [];
  for (const it of items) if (it.kind === 'seg') segs.push({a: [it.a[0], it.a[1]], b: [it.b[0], it.b[1]], w0: it.w0, w1: it.w1, it: it.it ?? -1, z: it.z});
  const out = {trunk: trunkC, A: LAST_A.map((p) => [p[0], p[1], p[2]] as [number, number, number]), segs, fork: F,
    env: {cx: C[0], cy: C[1], rx: RX, ryT: RYT, ryB: RYB}, maxIt: segs.reduce((m, q) => Math.max(m, q.it), 0)};
  SEED = 0; useSpecies(STUDY);
  return out;
}

export function paintTree2(target: HTMLCanvasElement) {
  const tree = buildTree(0);
  // compose on white: grass, tree with soft edges, then a fine texture grain inside the tree only
  const o = target.getContext('2d')!;
  o.fillStyle = '#fff'; o.fillRect(0, 0, W, H);
  o.save(); o.scale(1 / 1, 1 / 1); grass(o); o.restore();
  o.filter = 'blur(0.35px)'; o.drawImage(tree, 0, 0, W, H); o.filter = 'none';
}
