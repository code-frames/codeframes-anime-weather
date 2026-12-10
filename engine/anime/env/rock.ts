// Hand-illustrated anime rocks (reusable in any scene and weather). One seed = one rock, same rock every render.
// Built like a background painter builds a rock, not like a 3D model:
//   1. an irregular, asymmetric silhouette (a few long straight-ish runs, softened corners, a flat half-buried base)
//   2. split into broad planes: a top plane set back toward the light, side planes, a front plane, a few split planes
//   3. each plane gets ONE flat tone from its facing (3-4 tone bands, lit from the upper left), then a gentle in-plane
//      gradient and a few long brush strokes along the plane (painterly, never a texture)
//   4. cracks: a dark line with a thin lit lip on one side; some rocks get layered strata bands
//   5. a dark contact shadow where it meets the ground, darker inside the base
//   6. a separate snow layer: snow lies on the up-facing planes and ledges, the steep planes stay bare and darker
// Never a dome, never a uniform surface, never a mesh of tiny triangles.
import {rng} from '../hillside/grass';

type C2 = CanvasRenderingContext2D;
type P = [number, number];
export type RockPal = {shadow: string[]; mid: string[]; lit: string[]; top: string[]; crack: string; lip: string; moss: string[]};
// cool grey stone with warm lit faces (reads in golden light, storm and snow)
export const STONE: RockPal = {
  shadow: ['#454856', '#4c4e5b', '#41444f'], mid: ['#696970', '#73716f', '#63656c'], lit: ['#999389', '#a39c90', '#8e8b85'],
  top: ['#bcb4a4', '#c5bcaa', '#b2ac9f'], crack: 'rgba(18,18,24,0.85)', lip: 'rgba(226,214,186,0.55)', moss: ['#5f7a36', '#7d9644', '#4d6630'],
};
export type RockOpts = {
  seed: number; x: number; y: number;     // base centre (the rock sits on y, its base sinks ~0.14 size below)
  size: number; wide?: number; tall?: number;
  lean?: number;                           // -1..1: which side the mass leans to (asymmetry)
  moss?: number; strata?: number; pal?: RockPal;
  weather?: number;                         // 0 clean .. 1 weathered: bold cracks, pits, lichen, moss blanket (readable at 1080p)
};
const lerpP = (a: P, b: P, k: number): P => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

// the outline: points over the top from the left foot to the right foot, then the buried base
function outline(o: RockOpts, r: () => number) {
  const {x, y, size: s} = o, wide = o.wide ?? 1, tall = o.tall ?? 0.8, lean = o.lean ?? 0;
  const n = 9 + Math.floor(r() * 4), top: P[] = [];
  // two or three masses of different heights side by side (a main block, a lower shoulder, sometimes a nub), so the
  // top line has a step or a notch somewhere; the steep end faces away from the lean
  const peak = 0.4 + 0.2 * r() + 0.14 * lean;
  const mass: [number, number, number][] = [[peak, 1, 0.3 + 0.1 * r()], [peak + (r() < 0.5 ? -1 : 1) * (0.26 + 0.12 * r()), 0.62 + 0.2 * r(), 0.2 + 0.08 * r()]];
  if (r() < 0.5) mass.push([0.15 + 0.7 * r(), 0.4 + 0.2 * r(), 0.1 + 0.06 * r()]);
  for (let i = 0; i <= n; i++) {
    const u = i / n, a = Math.PI + Math.PI * u;
    let prof = 0;
    for (const [c, h, wd] of mass) { const d = (u - c) / (u < c ? wd * (1 + 0.5 * lean) : wd * (1 - 0.4 * lean)); prof = Math.max(prof, h * Math.max(0, 1 - Math.pow(Math.abs(d), 1.6))); }
    const ledge = r() < 0.25 ? 0.86 : 1;
    const rx = s * wide * (0.95 + 0.12 * r()), ry = s * tall * (0.22 + 0.9 * prof) * ledge * (0.92 + 0.14 * r());
    top.push([x + Math.cos(a) * rx * (i === 0 || i === n ? 1.02 : 1), y - Math.max(s * 0.06, Math.abs(Math.sin(a)) * ry + (1 - Math.abs(Math.sin(a))) * ry * 0.5)]);
  }
  // the base: slightly below the ground line, a little ragged
  const base: P[] = [[x + s * wide * (0.7 + 0.1 * r()), y + s * (0.13 + 0.03 * r())], [x + s * wide * (0.1 * r() - 0.05), y + s * (0.16 + 0.03 * r())], [x - s * wide * (0.72 + 0.1 * r()), y + s * (0.12 + 0.03 * r())]];
  return {top, base};
}
// a polygon with softened corners (rounding k of each edge): angular, never low-poly sharp, never a blob
function softPoly(g: C2, pts: P[], k = 0.16) {
  const L = pts.length; g.beginPath();
  for (let i = 0; i < L; i++) {
    const A = pts[(i + L - 1) % L], B = pts[i], Cn = pts[(i + 1) % L];
    const p0 = lerpP(B, A, k), p1 = lerpP(B, Cn, k);
    if (i === 0) g.moveTo(p0[0], p0[1]); else g.lineTo(p0[0], p0[1]);
    g.quadraticCurveTo(B[0], B[1], p1[0], p1[1]);
  }
  g.closePath();
}

type Plane = {pts: P[]; L: number; kind: 'top' | 'side' | 'front'; dir: number};
// the tone of a plane from its facing: n = (nx, ny, nz) with y down; the light comes from the upper left, a bit forward
function tone(nx: number, ny: number, nz: number) {
  const l = Math.hypot(nx, ny, nz) || 1, Ld = [-0.62, -0.62, 0.48], ll = Math.hypot(Ld[0], Ld[1], Ld[2]);
  return Math.max(0, (nx * Ld[0] + ny * Ld[1] + nz * Ld[2]) / (l * ll));
}
const hx = (c: string): number[] => { const v = parseInt(c.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
// a continuous ramp through the four tone families (each plane gets its own step on it, never a binary light/dark)
function pickTone(p: RockPal, L: number, r: () => number) {
  const keys = [p.shadow, p.mid, p.lit, p.top].map((set) => hx(set[Math.floor(r() * set.length)])), stops = [0.12, 0.38, 0.62, 0.88];
  let c = keys[0];
  for (let i = 1; i < 4; i++) { const k = Math.max(0, Math.min(1, (L - stops[i - 1]) / (stops[i] - stops[i - 1]))); c = c.map((v, j) => v + (keys[i][j] - v) * (i === 1 || L > stops[i - 1] ? k : 0)); }
  return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
}

// paint one rock onto g; if snow is given, its snow layer goes there (drawn with the scene's snow amount)
// returns where the rock's cracks run and where its base sits (so moss and plants can grow in and around it)
export type RockInfo = {cracks: P[][]; baseL: P; baseR: P; baseY: number; topY: number};
export function paintRock(g: C2, o: RockOpts, snow?: C2): RockInfo {
  const r = rng(o.seed * 7919 + 13), pal = o.pal ?? STONE, s = o.size;
  const {top, base} = outline(o, r);
  const sil: P[] = [...top, ...base];
  // the top plane: the upper ridge pulled back toward the light and inward (a sloping table, not a cap)
  const n = top.length, cx = o.x - 0.12 * s * (o.wide ?? 1), cy = o.y - 0.42 * s * (o.tall ?? 0.8);
  const k0 = 0.42 + 0.16 * r();
  const inner: P[] = top.map(([px, py], i) => { const u = i / (n - 1), kk = k0 * (0.75 + 0.5 * r()) + 0.15 * Math.abs(u - 0.4);
    return [px + (cx - px) * kk, py + (cy - py) * kk * 0.55 + s * 0.03]; });
  const tl = 1 + Math.floor(r() * 2), tr = n - 2 - Math.floor(r() * 2);   // the top plane spans only part of the ridge
  const planes: Plane[] = [];
  // top plane
  const topPts: P[] = [...top.slice(tl, tr + 1), ...inner.slice(tl, tr + 1).reverse()];
  planes.push({pts: topPts, L: tone(-0.15 + 0.2 * (o.lean ?? 0), -1, 0.35), kind: 'top', dir: -0.12});
  // side planes between the outer ridge and the inner edge, each split once at a random point for extra planes
  for (let i = 0; i < n - 1; i++) {
    if (i >= tl && i < tr) continue;
    const A = top[i], B = top[i + 1], a2 = inner[i], b2 = inner[i + 1];
    const mx = (A[0] + B[0]) / 2 - o.x, my = (A[1] + B[1]) / 2 - o.y, ml = Math.hypot(mx, my) || 1;
    planes.push({pts: [A, B, b2, a2], L: tone(mx / ml, my / ml - 0.35, 0.45 + 0.3 * r()), kind: 'side', dir: Math.atan2(B[1] - A[1], B[0] - A[0])});
  }
  // the front: the band between the inner edge and the base, split into 2-4 vertical-ish planes that turn away from
  // the light toward the right
  const fl = inner[Math.max(0, tl - 1)], fr = inner[Math.min(n - 1, tr + 1)];
  const nf = 2 + Math.floor(r() * 3), xs: number[] = [];
  for (let i = 0; i <= nf; i++) xs.push(i / nf + (i > 0 && i < nf ? (r() - 0.5) * 0.18 / nf : 0));
  const innerAt = (u: number): P => { const i = Math.min(n - 2, Math.max(0, Math.floor(u * (n - 1)))), f = u * (n - 1) - i; return lerpP(inner[i], inner[i + 1], f); };
  const baseAt = (u: number): P => { const L = base[2], Rr = base[0], M = base[1]; return u < 0.5 ? lerpP(L, M, u * 2) : lerpP(M, Rr, (u - 0.5) * 2); };
  void fl; void fr;
  for (let i = 0; i < nf; i++) {
    const u0 = xs[i], u1 = xs[i + 1], um = (u0 + u1) / 2;
    const nx = (um - 0.42) * 1.5;                                          // left of centre faces the light, right turns away
    const ny = -0.05 + 0.25 * r();
    // each front column breaks once across, at a slant: an upper plane tilted up a little, a lower one undercut
    const f0 = 0.35 + 0.3 * r(), f1 = Math.max(0.2, Math.min(0.8, f0 + (r() - 0.5) * 0.4));
    const m0 = lerpP(innerAt(u0), baseAt(u0), f0), m1 = lerpP(innerAt(u1), baseAt(u1), f1);
    planes.push({pts: [innerAt(u0), innerAt(u1), m1, m0], L: tone(nx, ny - 0.25, 0.8), kind: 'front', dir: Math.atan2(m1[1] - m0[1], m1[0] - m0[0])});
    planes.push({pts: [m0, m1, baseAt(u1), baseAt(u0)], L: tone(nx * 1.2, ny + 0.2, 0.7) * 0.85, kind: 'front', dir: 1.35 + (r() - 0.5) * 0.4});
  }

  g.save();
  // contact shadow on the ground: a wide soft pool and a tight dark core at the base
  g.filter = `blur(${Math.max(2, s * 0.06)}px)`;
  g.fillStyle = 'rgba(12,14,16,0.5)'; g.beginPath(); g.ellipse(o.x + 0.16 * s, o.y + 0.14 * s, 1.18 * s * (o.wide ?? 1), 0.14 * s, 0, 0, Math.PI * 2); g.fill();
  g.filter = `blur(${Math.max(1, s * 0.02)}px)`;
  g.fillStyle = 'rgba(8,10,12,0.6)'; g.beginPath(); g.ellipse(o.x + 0.05 * s, o.y + 0.13 * s, 0.85 * s * (o.wide ?? 1), 0.06 * s, 0, 0, Math.PI * 2); g.fill();
  g.filter = 'none';
  softPoly(g, sil, 0.18); g.fillStyle = pal.shadow[0]; g.fill(); g.clip();
  // planes, flat tones first; front planes, then sides, then the top (the top's edge overlaps the rest)
  const order = [...planes].sort((a, b) => (a.kind === 'top' ? 2 : a.kind === 'side' ? 1 : 0) - (b.kind === 'top' ? 2 : b.kind === 'side' ? 1 : 0));
  for (const pl of order) {
    const L = Math.min(1, pl.L + (r() - 0.5) * 0.06);
    softPoly(g, pl.pts, 0.08); g.fillStyle = pickTone(pal, L, r); g.fill();
    // in-plane gradient: a plane is a little lighter toward its lit edge, darker toward the base
    g.save(); softPoly(g, pl.pts, 0.08); g.clip();
    const ys = pl.pts.map((q) => q[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), xs2 = pl.pts.map((q) => q[0]), x0 = Math.min(...xs2), x1 = Math.max(...xs2);
    const gr = g.createLinearGradient(x0, y0, x1 * 0.4 + x0 * 0.6, y1);
    gr.addColorStop(0, `rgba(255,244,220,${0.05 + 0.08 * L})`); gr.addColorStop(1, 'rgba(14,16,26,0.16)');
    g.fillStyle = gr; g.fillRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4);
    // a few long brush strokes along the plane, in its own tone family (painterly, never noise)
    const ns = Math.round(3 + (x1 - x0) * (y1 - y0) / (s * s) * 26);
    for (let k = 0; k < ns; k++) {
      const px = x0 + r() * (x1 - x0), py = y0 + r() * (y1 - y0), len = s * (0.08 + 0.16 * r()), th = s * (0.012 + 0.02 * r());
      g.fillStyle = r() < 0.55 ? `rgba(255,240,214,${0.035 + 0.05 * r()})` : `rgba(20,22,34,${0.04 + 0.05 * r()})`;
      g.beginPath(); g.ellipse(px, py, len, th, pl.dir + (r() - 0.5) * 0.25, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  // plane edges: where a lit plane meets a darker one, a thin lit lip on the ridge (how anime BGs draw a hard edge)
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = pal.lip; g.lineWidth = Math.max(1, s * 0.012);
  g.beginPath(); for (let i = tl; i <= tr; i++) { const [px, py] = inner[i]; if (i === tl) g.moveTo(px, py); else g.lineTo(px, py); } g.globalAlpha = 0.5; g.stroke(); g.globalAlpha = 1;
  // layered strata: thin dark bands following the rock's contour, a light lip under each
  const strata = o.strata ?? (r() < 0.5 ? 2 + Math.floor(r() * 2) : 0);
  for (let k = 0; k < strata; k++) {
    const f = 0.35 + 0.5 * (k + r() * 0.6) / Math.max(1, strata), pts: P[] = [];
    for (let u = 0; u <= 1.001; u += 0.1) { const a = innerAt(u), b = baseAt(u); pts.push([a[0] + (b[0] - a[0]) * f + (r() - 0.5) * s * 0.02, a[1] + (b[1] - a[1]) * f + (r() - 0.5) * s * 0.02]); }
    // broken: only some runs of the band are drawn (strata weather out unevenly)
    for (let i = 1; i < pts.length; i++) { if (r() < 0.45) continue;
      g.strokeStyle = 'rgba(26,26,34,0.42)'; g.lineWidth = Math.max(1, s * 0.013);
      g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke();
      g.strokeStyle = 'rgba(214,202,176,0.18)'; g.lineWidth = Math.max(0.8, s * 0.007);
      g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1] + s * 0.016); g.lineTo(pts[i][0], pts[i][1] + s * 0.016); g.stroke(); }
  }
  // cracks: from a notch in the ridge down the face, kinked, tapering; a lit lip on the left side of each
  const wx = o.weather ?? 0, nc = 1 + Math.floor(r() * (s > 90 ? 3 : 2)) + Math.round(wx * 2), cracks: P[][] = [];
  for (let k = 0; k < nc; k++) {
    const u = 0.2 + 0.6 * r(), st = innerAt(u), pts: P[] = [st];
    let px = st[0], py = st[1]; const len = s * (0.3 + 0.4 * r());
    for (let d = 0; d < len; ) { const step = s * (0.05 + 0.06 * r()); px += (r() - 0.5) * step * 0.9; py += step; d += step; pts.push([px, py]); }
    cracks.push(pts);
    for (let j = 1; j < pts.length; j++) {
      const w = Math.max(0.8, s * 0.022 * (1 + 1.6 * wx) * (1 - j / pts.length));
      g.strokeStyle = pal.crack; g.lineWidth = w; g.beginPath(); g.moveTo(pts[j - 1][0], pts[j - 1][1]); g.lineTo(pts[j][0], pts[j][1]); g.stroke();
      g.strokeStyle = pal.lip; g.lineWidth = w * 0.45; g.globalAlpha = 0.6; g.beginPath(); g.moveTo(pts[j - 1][0] - w * 0.9, pts[j - 1][1]); g.lineTo(pts[j][0] - w * 0.9, pts[j][1]); g.stroke(); g.globalAlpha = 1;
    }
    // a short branch crack
    if (pts.length > 3 && r() < 0.6) { const b0 = pts[1 + Math.floor(r() * (pts.length - 2))], dx = (r() < 0.5 ? -1 : 1) * s * 0.12;
      g.strokeStyle = pal.crack; g.lineWidth = Math.max(0.7, s * 0.01); g.beginPath(); g.moveTo(b0[0], b0[1]); g.lineTo(b0[0] + dx * 0.6, b0[1] + s * 0.06); g.lineTo(b0[0] + dx, b0[1] + s * 0.1); g.stroke(); }
  }
  // moss: low-contrast patches on the top plane and the upper lit edges (never all over)
  const moss = o.moss ?? 0.6;
  if (moss > 0) {
    g.save(); softPoly(g, topPts, 0.08); g.clip();
    for (let i = 0; i < 26 * moss; i++) { const q = topPts[Math.floor(r() * topPts.length)], c = lerpP(q, [cx, cy], r() * 0.7);
      g.fillStyle = pal.moss[Math.floor(r() * pal.moss.length)]; g.globalAlpha = 0.25 + 0.35 * r();
      g.beginPath(); g.ellipse(c[0], c[1], s * (0.04 + 0.07 * r()), s * (0.015 + 0.025 * r()), -0.15, 0, Math.PI * 2); g.fill(); }
    g.restore(); g.globalAlpha = 1;
  }
  if (wx > 0) {
    // pitted crevices: dark pocks with a lit lower lip
    for (let i = 0; i < 10 * wx * (s / 100); i++) { const px = cx + (r() - 0.5) * s * 1.2, py = o.y - s * 0.1 - r() * s * 0.6, ps = s * (0.008 + 0.014 * r());
      g.fillStyle = 'rgba(30,30,36,0.45)'; g.beginPath(); g.ellipse(px, py, ps * 1.4, ps, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(214,204,182,0.45)'; g.beginPath(); g.ellipse(px + ps * 0.3, py + ps * 0.9, ps * 1.1, ps * 0.4, 0, 0, Math.PI * 2); g.fill(); }
    // mottled lichen: pale grey-green and ochre crusts in clumps
    for (let c = 0; c < 4 + 4 * wx; c++) { const lx = cx + (r() - 0.5) * s * 1.3, ly = o.y - r() * s * 0.75, col = ['#a9ad8a', '#c4b98a', '#8f9a74', '#c79a5a'][Math.floor(r() * 4)];
      for (let i = 0; i < 9; i++) { g.fillStyle = col; g.globalAlpha = 0.18 + 0.22 * r(); g.beginPath(); g.ellipse(lx + (r() - 0.5) * s * 0.14, ly + (r() - 0.5) * s * 0.07, s * (0.01 + 0.025 * r()), s * (0.008 + 0.015 * r()), r(), 0, Math.PI * 2); g.fill(); } }
    g.globalAlpha = 1;
    // a lumpy moss blanket spilling over the upper-left shoulder and down the left base corner: dark under, bright on top
    const mx = o.x - s * (o.wide ?? 1) * 0.45, my = o.y - s * (o.tall ?? 1) * 0.55;
    for (let i = 0; i < 40 * wx * moss; i++) { const a = r(), px = mx + (r() - 0.5) * s * 0.45 - a * s * 0.2, py = my + a * s * 0.55 + (r() - 0.5) * s * 0.1, ms = s * (0.025 + 0.04 * r());
      const lit = 1 - a * 0.7 + 0.3 * (r() - 0.5);
      g.fillStyle = lit > 0.75 ? '#9fb45a' : lit > 0.5 ? '#6f8f3e' : lit > 0.3 ? '#4b6a30' : '#2f4a26'; g.globalAlpha = 0.55 + 0.35 * r();
      g.beginPath(); g.ellipse(px, py, ms * 1.3, ms * 0.8, -0.3, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
  }
  // occlusion inside the base (the rock darkens where it sinks into the ground)
  const og = g.createLinearGradient(0, o.y - 0.02 * s, 0, o.y + 0.16 * s); og.addColorStop(0, 'rgba(10,12,16,0)'); og.addColorStop(1, 'rgba(10,12,16,0.62)');
  g.fillStyle = og; g.fillRect(o.x - 2 * s, o.y - 0.02 * s, 4 * s, 0.2 * s);
  g.restore();

  const info: RockInfo = {cracks, baseL: base[2], baseR: base[0], baseY: o.y + 0.14 * s, topY: Math.min(...top.map((q) => q[1]))};
  if (!snow) return info;
  // ---- snow: on the top plane (ragged edge, a few dark rock spots poking through), thin ledges along the upper side
  // planes that face up, nothing on the steep faces; steep faces get a little darker (wet, exposed rock)
  snow.save(); softPoly(snow, sil, 0.18); snow.clip();
  for (const pl of planes) if (pl.kind === 'front' || (pl.kind === 'side' && pl.L < 0.5)) { softPoly(snow, pl.pts, 0.08); snow.fillStyle = 'rgba(16,20,32,0.22)'; snow.fill(); }
  const blob = (pts: P[], grow: number) => { const mx = pts.reduce((a, q) => a + q[0], 0) / pts.length, my = pts.reduce((a, q) => a + q[1], 0) / pts.length;
    const big = pts.map(([a, b]): P => [mx + (a - mx) * (1 + grow * (0.6 + 0.8 * r())), my + (b - my) * (1 + grow * (0.4 + 0.9 * r())) - s * 0.01]);
    // a soft, lumpy snow edge: every side split into small wobbling steps (snow never has a ruler edge)
    const out: P[] = [];
    big.forEach((A, i) => { const B = big[(i + 1) % big.length], dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1, k = Math.max(2, Math.round(l / (s * 0.08)));
      for (let j = 0; j < k; j++) { const u = j / k, wob = (r() - 0.5) * s * 0.035; out.push([A[0] + dx * u - dy / l * wob, A[1] + dy * u + dx / l * wob]); } });
    return out; };
  // top blanket: the top plane, swollen a little past its edge (snow overhangs the rim), ragged
  const sTop = blob(topPts, 0.12);
  softPoly(snow, sTop, 0.3); snow.fillStyle = '#eef2f8'; snow.fill();
  // its shaded lower lip (snow thickness), cool blue
  snow.save(); softPoly(snow, sTop, 0.3); snow.clip();
  const ys = sTop.map((q) => q[1]), yb = Math.max(...ys), yt = Math.min(...ys);
  const sg = snow.createLinearGradient(0, yt, 0, yb); sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.7, 'rgba(160,176,206,0)'); sg.addColorStop(1, 'rgba(150,168,204,0.7)');
  snow.fillStyle = sg; snow.fillRect(o.x - 2 * s, yt - 2, 4 * s, yb - yt + 4);
  // bare dark rock poking through the blanket
  for (let i = 0; i < 2 + r() * 4; i++) { const q = sTop[Math.floor(r() * sTop.length)], c = lerpP(q, [cx, cy], 0.3 + 0.5 * r());
    snow.fillStyle = pal.shadow[1]; snow.globalAlpha = 0.85; snow.beginPath(); snow.ellipse(c[0], c[1], s * (0.03 + 0.05 * r()), s * (0.012 + 0.018 * r()), -0.1, 0, Math.PI * 2); snow.fill(); }
  snow.globalAlpha = 1; snow.restore();
  // ledges: a thin snow line along the upper edge of every side plane that faces up enough
  for (const pl of planes) if (pl.kind === 'side' && pl.L > 0.35) {
    const [A, B] = pl.pts, th = s * (0.02 + 0.03 * r());
    snow.fillStyle = '#e8edf5'; snow.beginPath(); snow.moveTo(A[0], A[1] - 1); snow.lineTo(B[0], B[1] - 1); snow.lineTo(B[0] - 2, B[1] + th * 0.6); snow.lineTo((A[0] + B[0]) / 2, (A[1] + B[1]) / 2 + th); snow.lineTo(A[0] + 2, A[1] + th * 0.7); snow.closePath(); snow.fill();
  }
  snow.restore();
  return info;
}
