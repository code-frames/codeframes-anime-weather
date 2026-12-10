// Trees for the hillside, with species-aware wind (see wind.ts):
// 1. the trunk leans from the base along the species' bend curve (heavy trees stay rigid low, conifers bend only in
//    the upper third, whippy trees bend high and wide);
// 2. BRANCHES BEND: wood is drawn as a grid of small cells, each moved by a smooth displacement field, so the side
//    limbs flex up and down and trail downwind more toward their tips (no stiff wood);
// 3. every leaf cluster hangs on its branch (its pivot rides the same field), swings about that joint, curls downwind
//    toward its far end and ripples like a light cloth (thin strips with a wave running through them);
// 4. single leaves flip their pale side in the gusts. Shrubs have no branches: drawn whole, swayed like heavy cloth.
import {buildTree, buildTreePieces, RAMPS, RampName, Species} from '../tree/paintTree2';
import {SPECIES} from '../tree/species';
import {W, wind, windLag, noise1, WCLASS, WRESP, WClass} from './wind';

type C2 = CanvasRenderingContext2D;
const TB = {x: 337, y: 1066};
export const REF = 620;                                  // screen px of a scale-1 tree (base to crown top ~818 units)
const SS = 1.08;                                         // pieces are painted a little larger: the camera pushes in
const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

export type HPiece = {kind: 'wood' | 'cluster'; c: HTMLCanvasElement; pad: number; x: number; y: number; px: number; py: number; ph: number; rim: number; flecks: number[]; fc: string; cells?: Int32Array};
export type HTree = {
  id: string; cls: WClass; x: number; base: number; par: number; s: number; sc: number; m: number;
  pieces: HPiece[]; flat?: HTMLCanvasElement;
  top: number; ccx: number; ccy: number; cr: number; ry: number; ph: number; lean: number;
  amp: number; rows: number; cols: number; strips: number; cols2: string[];
  extra?: (g: C2, x: number, t: number) => void;   // scene props drawn with the tree (hero limb, roots, swing)
};
export type Look = {filter: string; hz: number; hzCol: string; blur: number};

// leaf colours of a species (for the leaves torn off it): the lit half of its ramp, plus its accent
export function leafColours(id: string): string[] {
  const sp = SPECIES[id], main = RAMPS[sp.leaf as RampName];
  const out = [main[5], main[6], main[7], main[8], main[7]];
  if (sp.accent) { const a = RAMPS[sp.accent[0] as RampName]; out.push(a[6], a[8]); }
  return out;
}

function scaled(src: HTMLCanvasElement, s: number, L: Look) {
  const pad = Math.ceil(L.blur * 2) + 1, c = mk(src.width * s / 2 + pad * 2, src.height * s / 2 + pad * 2), g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  const f = [L.filter, L.blur > 0 ? `blur(${L.blur}px)` : ''].filter((x) => x && x !== 'none').join(' ');
  g.filter = f || 'none'; g.drawImage(src, pad, pad, src.width * s / 2, src.height * s / 2); g.filter = 'none';
  if (L.hz > 0) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = L.hzCol; g.globalAlpha = L.hz; g.fillRect(0, 0, c.width, c.height); }
  return {c, pad};
}
// which cells of a wood grid hold any paint (empty cells are skipped every frame)
function liveCells(c: HTMLCanvasElement, rows: number, cols: number) {
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, out: number[] = [];
  const ch = c.height / rows, cw = c.width / cols;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    let hit = false;
    const y0 = Math.floor(i * ch), y1 = Math.min(c.height, Math.ceil((i + 1) * ch)), x0 = Math.floor(j * cw), x1 = Math.min(c.width, Math.ceil((j + 1) * cw));
    for (let y = y0; y < y1 && !hit; y += 2) for (let x = x0; x < x1; x += 2) if (d[(y * c.width + x) * 4 + 3] > 6) { hit = true; break; }
    if (hit) out.push(i, j);
  }
  return Int32Array.from(out);
}

// teaching switches (1 = normal): trunk lean, branch bend, leaf-cluster sway, leaf cloth ripple. The scene never changes them.
export const WMASK = {lean: 1, limb: 1, leaf: 1, cloth: 1};
/** wood-grid density multiplier (a scene with strong wind sets it higher so bending wood never steps apart) */
export const WOOD = {rows: 1};
const BASES = new Map<string, ReturnType<typeof buildTreePieces>>();
export function clearBases() { BASES.clear(); }
// plant a tree: species id, variant seed, screen x of the trunk, base y, scale (1 = REF px tall), layer parallax
export function plant(id: string, seed: number, x: number, base: number, scale: number, par: number, L: Look, detail = 1, over?: Partial<Species>): HTree {
  const sp: Species = over ? {...SPECIES[id], ...over} : SPECIES[id], cls = WCLASS[id] ?? 'heavy', m = REF * scale / 818, s = m * SS;
  const r = Math.sin((x + seed * 13.7) * 12.9898) * 43758.5453, ph = (r - Math.floor(r)) * 6.283;
  const rows = Math.max(6, Math.round(34 * Math.min(1, m) * detail * WOOD.rows)), cols = Math.max(2, Math.round(10 * Math.min(1, m) * detail));
  const T: HTree = {id, cls, x, base, par, s, sc: 1 / SS, m, pieces: [], top: sp.cy - sp.ryT, ccx: sp.cx ?? 333 + (sp.lean ?? 0), ccy: sp.cy,
    cr: sp.rx, ry: sp.ryT, ph, lean: cls === 'hero' ? 0 : (Math.sin(ph * 3.1) * 0.5) * 0.02, amp: 26, rows, cols, strips: Math.max(1, Math.round(9 * Math.min(1, m * 1.3) * detail)), cols2: leafColours(id)};
  if (cls === 'shrub') { T.flat = scaled(buildTree(seed, sp), s, L).c; return T; }
  const key = `${id}#${seed}#${over ? JSON.stringify(over) : ''}`;
  if (!BASES.has(key)) BASES.set(key, buildTreePieces(seed, sp));
  T.pieces = BASES.get(key)!.map((P) => {
    const {c, pad} = scaled(P.c, s, L);
    const hp: HPiece = {...P, c, pad};
    if (P.kind === 'wood') hp.cells = liveCells(c, rows, cols);
    return hp;
  });
  return T;
}

// displacement of a tree point (u, v in tree units) at time t, in tree units: trunk lean + branch flex
function field(T: HTree, xs: number, t: number) {
  const R = WRESP[T.cls], G = wind(xs, t), Gs = windLag(xs, t, R.lagA, R.lagD);
  const hgt = TB.y - T.top;
  const lean = (T.lean * hgt + T.amp * R.amp * (Gs - 0.22) + 2.2 * R.amp * noise1(t * 0.4 * R.fq + T.ph)) * WMASK.lean;
  const bob = (0.45 + 0.55 * G) * Math.min(1.4, R.limb) * WMASK.limb, trail = R.limb * (Gs - 0.18) * WMASK.limb;
  return (u: number, v: number): [number, number] => {
    const f = Math.max(0, Math.min(1.15, (TB.y - v) / hgt)), fb = Math.max(0, (f - R.from) / (1 - R.from));
    let dx = lean * Math.pow(fb, R.exp), dy = 0;
    // side branches: the further from the trunk axis, the more they flex (up/down bob + trailing downwind)
    const axis = TB.x + (T.ccx - TB.x) * Math.min(1, f * 1.3);
    const rr = (u - axis) / T.cr, a = Math.pow(Math.min(1.3, Math.abs(rr)), 1.6) * Math.min(1, f * 1.8);
    if (a > 0.002) {
      const side = rr > 0 ? 1 : -1;
      dy += a * T.cr * 0.028 * (bob * Math.sin(t * 1.35 * R.fq + side * 1.7 + T.ph + v * 0.004) + 0.35 * trail * side);
      dx += a * T.cr * 0.03 * trail * (rr > 0 ? 1 : 0.6) + a * T.cr * 0.008 * bob * Math.sin(t * 1.1 * R.fq + T.ph * 2 + side);
    }
    return [dx, dy];
  };
}

export function contactShadow(g: C2, x: number, y: number, rx: number) {
  if (rx < 1) return;
  g.save(); g.globalCompositeOperation = 'multiply'; g.translate(x, y); g.scale(1, 0.22);
  const cg = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  cg.addColorStop(0, 'rgba(30,44,70,0.62)'); cg.addColorStop(0.55, 'rgba(56,76,96,0.28)'); cg.addColorStop(1, 'rgba(90,110,120,0)');
  g.fillStyle = cg; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
}

// a shrub as heavy cloth: thin strips shift downwind, more toward the top, one slow wave rising through the clump
function drawCloth(g: C2, T: HTree, x: number, t: number) {
  const c = T.flat!, k = T.s, sc = T.sc, top = T.top - 40, wpx = T.cr * 2 * T.m;
  const G = wind(x, t), Gs = windLag(x, t, 0.2, 0.5);
  const lean = wpx * 0.035 * (Gs - 0.22), wave = wpx * 0.012 * (0.35 + G);
  const pad = (c.width - 720 * k) / 2;
  const y0 = Math.floor(top * k), y1 = Math.ceil(1070 * k), st = Math.max(2, Math.round(3 / sc));
  for (let sy = y0; sy < y1; sy += st) {
    const v = (sy + st / 2) / k, f = Math.max(0, Math.min(1, (1066 - v) / (1066 - top)));
    const dx = lean * Math.pow(f, 1.4) + wave * f * Math.sin(t * 1.9 - f * 2.6 + T.ph) + wave * 0.4 * f * Math.sin(t * 3.1 - f * 4 + T.ph * 2);
    const dy = -wave * 0.25 * f * f * Math.max(0, Math.sin(t * 1.9 - f * 2.6 + T.ph));
    g.drawImage(c, 0, sy + pad, c.width, st + 1, x - (TB.x * k + pad) * sc + dx, T.base + (sy - TB.y * k) * sc + dy, c.width * sc, (st + 1) * sc);
  }
}

// the strips of a cloth shrub drawn as thin lines (teaching film): every k-th strip edge, shifted like the strip
export function clothLines(g: C2, T: HTree, x: number, t: number, every = 6, col = 'rgba(255,255,255,0.75)') {
  const k = T.s, sc = T.sc, top = T.top - 40, wpx = T.cr * 2 * T.m;
  const G = wind(x, t), Gs = windLag(x, t, 0.2, 0.5);
  const lean = wpx * 0.035 * (Gs - 0.22), wave = wpx * 0.012 * (0.35 + G);
  const y0 = Math.floor(top * k), y1 = Math.ceil(1070 * k), st = Math.max(2, Math.round(3 / sc));
  g.save(); g.strokeStyle = col; g.lineWidth = 1.6; g.lineCap = 'round';
  let i = 0;
  for (let sy = y0; sy < y1; sy += st, i++) {
    if (i % every) continue;
    const v = (sy + st / 2) / k, f = Math.max(0, Math.min(1, (1066 - v) / (1066 - top)));
    const dx = lean * Math.pow(f, 1.4) + wave * f * Math.sin(t * 1.9 - f * 2.6 + T.ph) + wave * 0.4 * f * Math.sin(t * 3.1 - f * 4 + T.ph * 2);
    const yy = T.base + (sy - TB.y * k) * sc, half = wpx * 0.5 * Math.sqrt(Math.max(0.05, 1 - Math.pow((v - (T.top + 1066) / 2) / ((1066 - T.top) / 2 + 30), 2)));
    g.beginPath(); g.moveTo(x - half + dx, yy); g.lineTo(x + half + dx, yy); g.stroke();
  }
  g.restore();
}

export function drawTree(g: C2, T: HTree, t: number, p: number, pan: number) {
  const x = T.x - pan * T.par * p;
  if (x < -700 || x > W + 700) return;
  const m = T.m, sc = T.sc;
  contactShadow(g, x, T.base, (T.flat ? T.cr * 0.95 : 52) * m);
  if (T.flat) { drawCloth(g, T, x, t); return; }
  const R = WRESP[T.cls], D = field(T, x, t);
  const sx = (u: number) => x + (u - TB.x) * m, sy = (v: number) => T.base + (v - TB.y) * m;
  for (const P of T.pieces) {
    const c = P.c, pad = P.pad;
    if (P.kind === 'wood') {
      // wood as a grid of cells, each moved by the field (branches bend instead of staying stiff)
      const ch = c.height / T.rows, cw = c.width / T.cols, cl = P.cells!;
      for (let q = 0; q < cl.length; q += 2) {
        const i = cl[q], j = cl[q + 1], csy = i * ch, csx = j * cw;
        const u = P.x + (csx + cw / 2 - pad) / T.s, v = P.y + (csy + ch / 2 - pad) / T.s;
        const [dx, dy] = D(u, v);
        const w = Math.min(cw + 1, c.width - csx), h = Math.min(ch + 1, c.height - csy);
        g.drawImage(c, csx, csy, w, h, sx(P.x) + (csx - pad) * sc + dx * m, sy(P.y) + (csy - pad) * sc + dy * m, w * sc, h * sc);
      }
      continue;
    }
    // a leaf cluster hanging on its branch
    const G = R.slow ? windLag(sx(P.px), t, R.lagA, R.lagD) * 0.85 : wind(sx(P.px), t), ph = P.ph * 6.283 + T.ph;
    const [pdx, pdy] = D(P.px, P.py);
    const cyU = P.y + (c.height - 2 * pad) / T.s * 0.5;
    const up = cyU < P.py ? 1 : -1;
    const fq = (1.05 + 0.75 * P.ph) * R.fq;
    const set = up * 0.06 * G * R.limb;
    const sway = (0.022 + 0.045 * G) * (Math.sin(t * fq + ph) + 0.45 * Math.sin(t * fq * 2.2 + ph * 1.7));
    const flut = (0.008 + 0.024 * P.rim) * (0.4 + G) * noise1(t * (2.6 + 1.4 * P.ph) + ph * 13);
    const th = (set + sway + flut) * WMASK.leaf;
    g.save(); g.translate(sx(P.px) + pdx * m, sy(P.py) + pdy * m); g.rotate(th);
    const ox = (P.x - P.px) * m - pad * sc, oy = (P.y - P.py) * m - pad * sc;
    const n = Math.max(1, Math.min(T.strips, Math.round(c.height * sc / 7)));
    if (n === 1) g.drawImage(c, ox, oy, c.width * sc, c.height * sc);
    else {
      // cloth ripple + downwind curl, strip by strip (more at the end away from the pivot)
      const sh = c.height / n, cloth = R.cloth * (0.45 + 0.75 * G) * 1.3 * WMASK.cloth, curl = R.limb * 2.4 * Math.max(0, G - 0.15) * WMASK.cloth;
      for (let k = 0; k < n; k++) {
        const syc = k * sh, v = P.y + (syc + sh / 2 - pad) / T.s, d = Math.abs(v - P.py) / 60;
        const dxu = cloth * Math.sin(t * 2.3 * R.fq - v * 0.06 + ph) * Math.min(1, 0.3 + d) + curl * Math.pow(Math.min(1.6, d), 1.3);
        const dyu = cloth * 0.3 * Math.cos(t * 2.0 * R.fq - v * 0.05 + ph * 1.3) * Math.min(1, d);
        const h = Math.min(sh + 1, c.height - syc);
        g.drawImage(c, 0, syc, c.width, h, ox + dxu * m, oy + syc * sc + dyu * m, c.width * sc, h * sc);
      }
    }
    // single leaves flipping over in the gusts
    const ls = Math.max(0.9, 4 * m);
    for (let i = 0; i < P.flecks.length; i += 2) {
      const hv = Math.sin(P.flecks[i] * 12.9898 + P.flecks[i + 1] * 78.233) * 43758.5453, s = hv - Math.floor(hv);
      const fl = Math.sin(t * (3 + 3 * s) + s * 97);
      const al = Math.max(0, (fl - 0.8) / 0.2) * Math.max(0, G - 0.4) * 0.6;
      if (al < 0.04) continue;
      g.fillStyle = P.fc; g.globalAlpha = Math.min(0.8, al);
      g.beginPath(); g.ellipse((P.flecks[i] - P.px) * m, (P.flecks[i + 1] - P.py) * m, ls, ls * 0.45 * Math.abs(fl), s * 6.28, 0, 6.283); g.fill(); g.globalAlpha = 1;
    }
    g.restore();
  }
  if (T.extra) T.extra(g, x, t);
}

// dappled ground shadow thrown away from the sun (to the lower right), shifting with the crown in the wind
export function drawTreeShadow(g: C2, T: HTree, tex: HTMLCanvasElement, t: number, p: number, pan: number, alpha: number) {
  const x = T.x - pan * T.par * p;
  if (x < -700 || x > W + 700) return;
  const R = T.cr * 0.96 * T.m, G = wind(x, t);
  g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = alpha;
  g.drawImage(tex, x + R * 0.3 + G * R * 0.05 - R * 1.15, T.base - R * 0.1, R * 2.4, R * 0.46);
  g.restore();
}
