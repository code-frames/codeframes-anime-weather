// Painted anime clouds (reusable in any scene and weather). One seed = one cloud, the same every render.
// How a background painter builds them, in code:
//   1. a DENSITY map from many soft lobes of very different sizes: a few broad towers, a flowing skirt of wide flat
//      lobes along a sloping base, small billows on the upper surface, long stretched wisps trailing downwind
//   2. a GLSL pass (shared WebGL stage) that ERODES the density with billowy noise (so no lobe ever reads as a circle),
//      adds streaky wisps where the cloud is thin, then shades it: the big form + the billows from the density's
//      slope, self-shadow by marching toward the light, three painted tones with soft steps, a thin rim on the lit edge
//   3. edges go thin and translucent instead of ending in a hard outline
// Kinds: 'cumulus' (towering bank), 'bank' (long low band that can lie across mountains), 'wisp' (thin streaks).
import {shade} from '../highland/glPaint';
import {rng} from '../hillside/grass';

const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
type RGB = [number, number, number];
export type CloudOpts = {
  kind: 'cumulus' | 'bank' | 'wisp';
  w: number; h: number;          // canvas size
  cx: number; base: number;      // centre x and base line y in the canvas
  size: number;                  // 1 = a mid-size cumulus (~460 px wide)
  tall?: number;                 // cumulus height factor
  len?: number;                  // bank / wisp length in px
  tilt?: number;                 // base slope (px per px)
  seed: number;
  sun?: [number, number];        // direction toward the light in screen space (y down)
  lit?: RGB; mid?: RGB; shd?: RGB; rim?: RGB;
  erode?: number; wisp?: number;
};
type Lobe = [number, number, number, number, number];   // x, y, radius, stretch (x/y), strength

function lobes(o: CloudOpts, r: () => number): Lobe[] {
  const L: Lobe[] = [], s = o.size, tilt = o.tilt ?? (r() - 0.5) * 0.06, by = (x: number) => o.base + tilt * (x - o.cx) + 10 * s * Math.sin(x * 0.006 + o.seed) + 18 * s * Math.sin(x * 0.0023 + o.seed * 1.3);   // the base sags and lifts (no ruler-straight underside)
  if (o.kind === 'cumulus') {
    const tall = o.tall ?? 1, nT = 3 + Math.floor(r() * 3), span = 520 * s;
    const towers: Lobe[] = [];
    for (let i = 0; i < nT; i++) {
      // towers of unequal height: one dominant, the others stepping down, placed unevenly
      const u = (i + 0.2 + 0.6 * r()) / nT - 0.5, x0 = o.cx + u * span, dom = i === Math.floor(nT * (0.3 + 0.4 * r())) ? 1 : 0.35 + 0.45 * r();
      let x = x0, y = by(x0) - 40 * s, rad = (75 + 45 * r()) * s * (0.75 + 0.45 * dom);
      const hgt = (40 + 150 * dom) * s * tall;
      for (let climbed = 0, k = 0; climbed < hgt && k < 14; k++) {
        L.push([x, y, rad, 1.3 + 0.4 * r(), 0.95]); towers.push([x, y, rad, 1, 1]);
        const st = rad * (0.4 + 0.2 * r()); y -= st; climbed += st; x += (r() - 0.4) * rad * 0.8; rad = Math.max(rad * (0.8 + 0.14 * r()), 26 * s);
      }
    }
    // the skirt: wide flat lobes along the base, longer than the towers (the broad flowing part of the bank)
    for (let i = 0; i < 9; i++) { const x = o.cx + (r() - 0.5) * span * 1.35, rad = (45 + 50 * r()) * s; L.push([x, by(x) - rad * 0.35, rad, 2.2 + 1.4 * r(), 0.8]); }
    // billows on the upper surface: power-law sizes (a few medium, many small)
    for (let i = 0; i < 70; i++) {
      const T = towers[Math.floor(r() * towers.length)], a = -Math.PI * (0.05 + 0.9 * r()), rad = T[2] * (0.25 + 0.35 * Math.pow(r(), 1.5));
      L.push([T[0] + Math.cos(a) * T[2] * 1.1, T[1] + Math.sin(a) * T[2] * 0.7, rad, 1.1 + 0.4 * r(), 0.8]);
    }
    // wisps trailing downwind (right) off the base and off one shoulder
    // each wisp: a chain of lobes along a gentle curve, tapering toward its tail (never a ruler-straight streak)
    for (let i = 0; i < 4; i++) { const x0 = o.cx + span * (0.35 + 0.4 * r()), rad = (10 + 10 * r()) * s, y0 = by(x0) - rad * (1 + 4 * r()), bend = (r() - 0.5) * 0.5, n = 4 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) { const u = k / n; L.push([x0 + k * rad * 2.4, y0 + bend * k * k * rad * 0.35 + (r() - 0.5) * rad * 0.3, rad * (1 - 0.7 * u), 2.6 + 1.2 * r(), 0.45 * (1 - 0.5 * u)]); } }
    for (let i = 0; i < 2; i++) { const T = towers[Math.floor(r() * towers.length)]; L.push([T[0] + T[2] * 1.4, T[1] - T[2] * 0.3, T[2] * 0.22, 5 + 3 * r(), 0.4]); }
  } else {
    // a long band: overlapping flat lobes along a wavy line, thicker in places, plus a few low billows on top
    const len = o.len ?? 1400, n = Math.round(len / (60 * s));
    for (let i = 0; i < n; i++) {
      const x = o.cx - len / 2 + (i + r()) * len / n, thick = 0.5 + 0.8 * Math.max(0, Math.sin(x * 0.004 + o.seed * 2) + 0.4 * Math.sin(x * 0.011 + o.seed));
      const rad = (22 + 26 * r()) * s * (o.kind === 'wisp' ? 0.45 : 1) * (0.6 + thick);
      L.push([x, by(x) - rad * 0.4 + (r() - 0.5) * 20 * s, rad, (o.kind === 'wisp' ? 6 : 3) + 2.5 * r(), o.kind === 'wisp' ? 0.55 : 0.85]);
      if (o.kind === 'bank' && thick > 0.9 && r() < 0.5) L.push([x + (r() - 0.5) * 40 * s, by(x) - rad * 1.1, rad * (0.5 + 0.4 * r()), 1.2 + 0.6 * r(), 0.8]);
    }
  }
  return L;
}

const CLOUD = `
uniform sampler2D uD; uniform float uSeed, uErode, uWisp, uSc; uniform vec2 uSun; uniform vec3 uLit, uMid, uShd, uRim;
float dn(vec2 p) { return smp(uD, p).a; }
void main() {
  vec2 P = px(); float d = dn(P);
  float st = fbm(vec2(P.x / (240.0 * uSc), P.y / (14.0 * uSc)) + uSeed * 3.1);
  if (d < 0.004) { O = vec4(0.0); return; }
  // erosion: billowy noise eats into the edge at two scales (lumpy silhouette, no circle survives)
  float nz = fbm(P / (52.0 * uSc) + uSeed), nz2 = fbm(P / (15.0 * uSc) + uSeed * 2.3);
  float e = d + (nz - 0.5) * uErode + (nz2 - 0.5) * uErode * 0.32;
  // wisps: streaky noise stretched along the wind, only where the cloud is thin
  float wisp = uWisp * smoothstep(0.52, 0.78, st) * smoothstep(0.02, 0.2, d) * (1.0 - smoothstep(0.3, 0.55, e));
  float body = smoothstep(0.3, 0.44, e);
  float al = max(body, wisp * 0.7);
  if (al < 0.004) { O = vec4(0.0); return; }
  // form: the big shape and the billows from the slope of the density, plus noise billows inside the silhouette
  float r1 = 22.0 * uSc, r2 = 6.0 * uSc;
  vec2 g1 = vec2(dn(P + vec2(r1, 0.0)) - dn(P - vec2(r1, 0.0)), dn(P + vec2(0.0, r1)) - dn(P - vec2(0.0, r1)));
  vec2 g2 = vec2(dn(P + vec2(r2, 0.0)) - dn(P - vec2(r2, 0.0)), dn(P + vec2(0.0, r2)) - dn(P - vec2(0.0, r2)));
  float q = 44.0 * uSc; vec2 gn = vec2(fbm((P + vec2(4.0, 0.0)) / q + uSeed) - fbm((P - vec2(4.0, 0.0)) / q + uSeed), fbm((P + vec2(0.0, 4.0)) / q + uSeed) - fbm((P - vec2(0.0, 4.0)) / q + uSeed));
  vec3 n = normalize(vec3(-(g1 * 1.5 + g2 * 0.7 + gn * 0.6), 0.4 + 0.5 * d));
  vec3 Ld = normalize(vec3(uSun, 0.55));
  // self-shadow: how much cloud lies between this point and the light
  float occ = 0.0; for (int i = 1; i <= 6; i++) occ += dn(P + uSun * float(i * i) * 6.0 * uSc); occ /= 6.0;
  float L = 0.55 * (dot(n, Ld) * 0.5 + 0.5) + 0.45 * (1.0 - occ * 0.75) + 0.04;
  vec3 col = mix(uShd, uMid, smoothstep(0.36, 0.46, L));
  col = mix(col, uLit, smoothstep(0.6, 0.7, L));
  col *= 0.975 + 0.05 * fbm(P / vec2(24.0 * uSc, 9.0 * uSc) + uSeed * 4.0);          // a little brush texture
  // a thin bright rim where the edge faces the light; wisps take the mid tone
  float edge = (1.0 - smoothstep(0.44, 0.56, e)) * body * clamp(dot(normalize(-g1 + 1e-5), uSun), 0.0, 1.0);
  col = mix(col, uRim, 0.55 * edge);
  col = mix(col, mix(uMid, uLit, 0.4), (1.0 - body) * 0.8);
  al *= mix(0.82, 1.0, smoothstep(0.44, 0.6, e));                                     // translucent edges
  O = vec4(col * al, al);
}`;

export function animeCloud(o: CloudOpts): HTMLCanvasElement {
  const r = rng(o.seed * 31 + 5), D = mk(o.w, o.h), g = D.getContext('2d')!;
  g.globalCompositeOperation = 'lighter';
  for (const [x, y, rad, str, a] of lobes(o, r)) {
    g.save(); g.translate(x, y); g.scale(str, 1);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rad);
    gr.addColorStop(0, `rgba(255,255,255,${0.55 * a})`); gr.addColorStop(0.55, `rgba(255,255,255,${0.42 * a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rad, 0, Math.PI * 2); g.fill(); g.restore();
  }
  const sun = o.sun ?? [-0.72, -0.69], sl = Math.hypot(sun[0], sun[1]) || 1;
  const n = (c: RGB) => c.map((v) => v / 255);
  const G = shade(CLOUD, o.w, o.h, {uSeed: o.seed * 0.37, uErode: o.erode ?? 0.3, uWisp: o.wisp ?? (o.kind === 'cumulus' ? 0.6 : 1), uSc: Math.max(0.4, o.size),
    uSun: [sun[0] / sl, sun[1] / sl], uLit: n(o.lit ?? [255, 247, 232]), uMid: n(o.mid ?? [226, 226, 238]), uShd: n(o.shd ?? [172, 176, 208]), uRim: n(o.rim ?? [255, 252, 240])}, {uD: D});
  const out = mk(o.w, o.h); out.getContext('2d')!.drawImage(G, 0, 0);
  return out;
}
