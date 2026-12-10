// WebGL2 stage of the Highland renderer: full-screen fragment shaders on one shared offscreen GL canvas.
// Canvas-2D layers go in as textures and come back as a canvas to drawImage, so the 2D pipeline stays as it is.
// Shaders here: domain-warped cel-shaded mountains, the screen-space river reflection, low-frequency snowdrifts, and
// the final Kuwahara paint pass with a soft bloom. Noise is a fixed hash (no randomness): frames stay pure functions of t.
let CV: HTMLCanvasElement | null = null, GL: WebGL2RenderingContext | null = null;
const PROGS = new Map<string, WebGLProgram>();

const VS = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

// shared GLSL: hash value noise, fBM, domain warping, cel bands, pixel coordinates with y down (canvas convention)
const LIB = `#version 300 es
precision highp float;
out vec4 O;
uniform vec2 uRes;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return s / 0.97; }
float fbm3(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return s / 0.875; }
float warped(vec2 p) { vec2 q = vec2(fbm(p), fbm(p + vec2(5.2, 1.3)));
  vec2 r = vec2(fbm(p + 3.5 * q + vec2(1.7, 9.2)), fbm(p + 3.5 * q + vec2(8.3, 2.8))); return fbm(p + 2.8 * r); }
float warped3(vec2 p) { vec2 q = vec2(fbm3(p), fbm3(p + vec2(5.2, 1.3)));
  vec2 r = vec2(fbm3(p + 3.5 * q + vec2(1.7, 9.2)), fbm3(p + 3.5 * q + vec2(8.3, 2.8))); return fbm3(p + 2.8 * r); }
float warpedLite(vec2 p) { vec2 q = vec2(fbm3(p), fbm3(p + vec2(5.2, 1.3))); return fbm3(p + 1.4 * q); }
vec3 cel(float L, vec3 s, vec3 m, vec3 h) { return mix(mix(s, m, smoothstep(0.28, 0.33, L)), h, smoothstep(0.68, 0.74, L)); }
vec2 px() { return vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y); }
vec4 at(sampler2D s, vec2 p) { ivec2 z = textureSize(s, 0); return texelFetch(s, clamp(ivec2(p), ivec2(0), z - 1), 0); }
vec4 smp(sampler2D s, vec2 p) { return texture(s, p / vec2(textureSize(s, 0))); }
float luma(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
`;

function ctx() {
  if (GL) return GL;
  CV = document.createElement('canvas');
  GL = CV.getContext('webgl2', {premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false});
  if (!GL) throw new Error('Highland: WebGL2 is not available');
  const b = GL.createBuffer(); GL.bindBuffer(GL.ARRAY_BUFFER, b);
  GL.bufferData(GL.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), GL.STATIC_DRAW);
  return GL;
}
function program(fs: string) {
  const g = ctx(); let P = PROGS.get(fs); if (P) return P;
  const sh = (type: number, src: string) => { const s = g.createShader(type)!; g.shaderSource(s, src); g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error('Highland shader: ' + g.getShaderInfoLog(s)); return s; };
  P = g.createProgram()!; g.attachShader(P, sh(g.VERTEX_SHADER, VS)); g.attachShader(P, sh(g.FRAGMENT_SHADER, LIB + fs)); g.linkProgram(P);
  if (!g.getProgramParameter(P, g.LINK_STATUS)) throw new Error('Highland link: ' + g.getProgramInfoLog(P));
  PROGS.set(fs, P); return P;
}
export type Tex = HTMLCanvasElement | {w: number; data: Float32Array};
// run one fragment shader over a w x h canvas; returns the shared GL canvas (drawImage it right away)
export function shade(fs: string, w: number, h: number, uni: Record<string, number | number[]>, tex: Record<string, Tex> = {}) {
  const g = ctx(); CV!.width = w; CV!.height = h; g.viewport(0, 0, w, h);
  const P = program(fs); g.useProgram(P);
  const loc = g.getAttribLocation(P, 'p'); g.enableVertexAttribArray(loc); g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  const made: WebGLTexture[] = []; let unit = 0;
  for (const [k, v] of Object.entries(tex)) {
    const T = g.createTexture()!; made.push(T); g.activeTexture(g.TEXTURE0 + unit); g.bindTexture(g.TEXTURE_2D, T);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    if (v instanceof HTMLCanvasElement) {
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, v);
    } else {
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
      g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
      g.texImage2D(g.TEXTURE_2D, 0, g.R32F, v.w, 1, 0, g.RED, g.FLOAT, v.data);
    }
    g.uniform1i(g.getUniformLocation(P, k), unit); unit++;
  }
  g.uniform2f(g.getUniformLocation(P, 'uRes'), w, h);
  for (const [k, v] of Object.entries(uni)) {
    const L = g.getUniformLocation(P, k); if (!L) continue;
    if (typeof v === 'number') g.uniform1f(L, v); else if (v.length === 2) g.uniform2fv(L, v); else if (v.length === 3) g.uniform3fv(L, v); else g.uniform4fv(L, v);
  }
  g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.drawArrays(g.TRIANGLES, 0, 3);
  for (const T of made) g.deleteTexture(T);
  return CV!;
}

// ---- mountains: skyline from a 1D texture; terrain = domain-warped fBM sheared down the fall line, normals lit by the
// low sun on the upper left, quantised into 3 cel bands (crisp terminators); snow in the high gullies, conifer clumps on
// the lower slopes, haze by depth
export const MOUNT = `
uniform sampler2D uTop; uniform float uGain, uSeed, uBase, uHk, uSnow, uForest, uMist, uSoft, uSpur, uTree, uTSnow, uRock, uTreeD, uTY0, uTS0, uTY1, uTS1, uSage, uSpr; uniform vec3 uLit, uShade, uHaze;
float topAt(float x) { return at(uTop, vec2(x, 0.0)).r; }
// cel bands whose edges soften with distance (uSoft: far ranges blend, near ranges cut crisp)
vec3 celS(float L, vec3 s, vec3 m, vec3 h, float sf) { return mix(mix(s, m, smoothstep(0.3 - sf, 0.31 + sf, L)), h, smoothstep(0.7 - sf, 0.71 + sf, L)); }
// spurs and gullies running down the fall line from the crest: ridged noise across the slope, long along it
float spurAt(float fx, float dep) { return 1.0 - abs(fbm3(vec2(fx / 46.0, dep / 210.0) + uSeed * 1.7) * 2.0 - 1.0); }
void main() {
  vec2 P = px(); float tp = topAt(P.x);
  if (P.y < tp - 1.0 || P.y > uBase + 40.0) { O = vec4(0.0); return; }
  float a = clamp(P.y - tp + 1.0, 0.0, 1.0), dep = max(0.0, P.y - tp);
  // the slope is read a little off to the side, by a wandering amount that grows with depth: the light/shade split
  // under a peak becomes a broken ridge line running down the mountain, never a ruler-straight vertical
  float ws = (fbm3(P / vec2(220.0, 160.0) + uSeed) - 0.5) * min(dep, 120.0) * 0.45;
  float side = clamp((topAt(P.x + ws + 60.0) - topAt(P.x + ws - 60.0)) / 40.0, -1.0, 1.0);
  float sl = clamp((topAt(P.x - 30.0) - topAt(P.x + 30.0)) / 60.0, -1.0, 1.0);
  // fall lines run diagonally down the flanks (about 40 deg), even right under a summit where the skyline is flat:
  // no feature is ever an x-only (vertical) lookup, so no vertical streaks
  // tilt varies slowly with x only, so the fall-line coordinate never folds (a fold showed as a vertical smudge under a peak)
  float tilt = clamp((fbm3(vec2(P.x / 700.0, uSeed * 2.3)) - 0.5) * 3.2 + 0.25 * side, -0.85, 0.85);
  vec2 q = vec2(P.x - tilt * dep, P.y * 1.25) / 300.0 + uSeed;
  float e = 3.0 / 300.0, h0 = warpedLite(q), hx = warpedLite(q + vec2(e, 0.0)), hy = warpedLite(q + vec2(0.0, e));
  float fx = (P.x - tilt * dep + ws * 0.5) + uSeed * 97.0;                               // fall-line coordinate
  float rg = spurAt(fx, dep), rgx = spurAt(fx + 5.0, dep) - spurAt(fx - 5.0, dep);
  float sp = uSpur * smoothstep(4.0, 50.0, dep);                                                // spurs start just under the crest
  vec3 n = normalize(vec3((hx - h0) * uGain + side * 0.95 - rgx * 3.0 * sp, (hy - h0) * uGain - 0.3, 1.0));
  vec3 Ld = normalize(vec3(-0.78, -0.42, 0.55));
  float L = clamp(dot(n, Ld) * 0.95 + 0.22 * sl * exp(-dep / 40.0) - 0.0004 * dep + 0.08 * sp * (rg - 0.5), 0.0, 1.0);
  vec3 col = celS(L, uShade, mix(uShade, uLit, 0.55), uLit, 0.02 + uSoft);
  float near = clamp(1.0 - uSoft * 8.0, 0.0, 1.0);                                              // far ranges stay simple
  float streak = smoothstep(0.66, 0.76, vn(vec2(fx / 11.0, dep / 24.0))) * smoothstep(0.5, 0.7, fbm3(P / 140.0 + uSeed)) * smoothstep(8.0, 40.0, dep);
  col *= 1.0 - 0.14 * streak * near;                                                            // shadow streaks: gullies and scree
  col *= 1.0 + near * (0.14 * fbm3(P / vec2(16.0, 10.0) + uSeed * 2.0) - 0.07);                // rock mottling
  col = mix(col, uShade * 0.85, 0.5 * near * smoothstep(0.78, 0.84, fbm(P / vec2(26.0, 14.0) + uSeed * 5.0)));   // small dark scars and ledges
  // exposed rock: slate-grey spurs and crags breaking through the green on the ribs and the steepest ground, dark
  // erosion gullies between them (only where the layer asks for it: the green near mountains)
  float rockM = 0.0;
  if (uRock > 0.0) {
    float crag = smoothstep(0.6, 0.7, fbm3(vec2(fx / 26.0, dep / 22.0) + uSeed * 4.1)) * smoothstep(20.0, 80.0, dep);
    float patchR = smoothstep(0.5, 0.66, fbm3(vec2(fx / 60.0, dep / 45.0) + uSeed * 6.3));
    rockM = uRock * clamp(smoothstep(0.6, 0.8, rg) * sp * patchR * (0.8 - 0.45 * uTSnow) + crag * (0.5 + 0.5 * smoothstep(0.35, 0.8, abs(side))) + 0.9 * smoothstep(0.0, 1.0, 1.0 - dep / 90.0), 0.0, 1.0);
    // slate rock with a lit plane facing the sun and a cool shadow side (across the fall line)
    float faceL = smoothstep(-0.015, 0.015, -(spurAt(fx + 3.0, dep) - spurAt(fx - 3.0, dep)) + 0.3 * (fbm3(vec2(fx / 12.0, dep / 9.0)) - 0.5));
    vec3 rc = mix(vec3(0.17, 0.19, 0.23), vec3(0.52, 0.53, 0.52), faceL * smoothstep(0.2, 0.6, L + 0.2)) * (0.9 + 0.2 * fbm3(P / vec2(9.0, 6.0) + uSeed));
    col = mix(col, rc, rockM);
    float gully = smoothstep(0.82, 0.95, 1.0 - rg) * sp;
    col *= 1.0 - 0.35 * gully * uRock; }
  // snow: deep in the gullies, thin on the ribs; steep shaded rock stays bare and dark; uneven snow line
  if (uSnow > 0.0) { float sd = uSnow * (0.45 + 0.9 * fbm(vec2(fx / 170.0, dep / 90.0) + uSeed)) * (0.55 + 0.9 * (1.0 - rg * sp) );
    float rib = smoothstep(0.55, 0.8, rg) * sp * step(L, 0.45);
    float cov = smoothstep(sd, sd * 0.8, dep) * (L > 0.4 ? 1.0 : smoothstep(sd * 0.45, sd * 0.25, dep)) * (1.0 - rib);
    col = mix(col, L > 0.5 ? vec3(0.98, 0.97, 0.965) : vec3(0.74, 0.78, 0.89), 0.9 * cov * (1.0 - dep / max(sd, 1.0) * 0.35)); }
  // vegetation by elevation and slope (the phase-2 rules, per pixel): a closed forest well below the tree line,
  // scattered evergreens thinning out through a wide band above it, nothing on steep rock or the high slopes and peaks
  if (uForest > 0.0) { float fl = uBase - (uBase - tp) * (mix(0.42, 0.78, uTreeD) + 0.25 * (vn(vec2(P.x * 0.01 + uSeed, 0.5)) * 2.0 - 1.0));
    float steep = smoothstep(0.55, 1.0, abs(side));
    float dense = smoothstep(fl + 30.0, fl + 150.0, P.y) * uForest * (1.0 - 0.5 * steep) * smoothstep(0.3, 0.6, fbm(P / vec2(70.0, 40.0) + uSeed * 3.0) + 0.22);
    float st = fbm(P / vec2(16.0, 11.0) + uSeed * 3.0);
    vec3 fc = st > 0.58 ? vec3(0.29, 0.39, 0.28) : st > 0.44 ? vec3(0.17, 0.27, 0.23) : vec3(0.1, 0.17, 0.16);
    if (uTreeD > 0.0) {   // lush forested slopes: deep pine, shaded blue-green, mossy olive, sunlit green along the lit spurs
      float lc = L + 0.25 * (st - 0.5);
      fc = lc > 0.62 ? vec3(0.227, 0.329, 0.157) : lc > 0.46 ? vec3(0.145, 0.239, 0.129) : st > 0.5 ? vec3(0.071, 0.149, 0.094) : vec3(0.063, 0.137, 0.129);
      dense = max(dense, uTreeD * smoothstep(fl - 20.0, fl + 60.0, P.y) * (1.0 - 0.7 * steep)) * (1.0 - rockM);
      fc = mix(fc, col * vec3(0.7, 0.8, 0.72), uSage);                                            // distant ranges: sage, in their haze
      fc *= 1.0 - 0.28 * smoothstep(0.5, 0.75, fbm3(P / vec2(40.0, 26.0) + uSeed * 1.9));        // dark pockets between clusters
      fc = mix(fc, vec3(0.8, 0.84, 0.9) * (0.75 + 0.3 * L), 0.6 * uTSnow); }
    col = mix(col, fc, clamp(dense * 1.4, 0.0, 1.0) * (0.75 + 0.25 * L));
    // single trees on jittered cells; the chance falls with height above the tree line, steepness, and in clearings
    // single trees on jittered cells whose size grows with nearness (perspective): rows of cells get taller down the
    // slope (size s(y) = s0 * exp(k (y - y0)) between uTY0 and uTY1); the chance falls with height above the tree line,
    // steepness, crags and clearings. Each tree casts a small dark shadow at its base.
    float s0 = uTS0 > 0.0 ? uTS0 : uTree, s1 = uTS1 > 0.0 ? uTS1 : uTree, kk = log(s1 / s0) / max(1.0, uTY1 - uTY0), c0 = 1.1 * s0;
    float Rr = abs(kk) < 1e-5 ? (P.y - uTY0) / c0 : (1.0 - exp(-kk * (P.y - uTY0))) / (kk * c0);
    float jr = floor(Rr), tm = 0.0, lit = 0.0, tier = 0.0, shd = 0.0;
    if (uSpr < 0.5) for (int j = -1; j <= 3; j++) {
      float rj = jr + float(j), ya = abs(kk) < 1e-5 ? uTY0 + rj * c0 : uTY0 - log(max(1e-4, 1.0 - kk * c0 * rj)) / kk;
      float yb = abs(kk) < 1e-5 ? ya + c0 : uTY0 - log(max(1e-4, 1.0 - kk * c0 * (rj + 1.0))) / kk;
      float ch = max(1.0, yb - ya), cw = ch * 0.73, ic = floor(P.x / cw);
      for (int i = -1; i <= 1; i++) for (int m = 0; m < 3; m++) {
        if (m > 0 && uTreeD < 0.5) continue;
        vec2 id = vec2(ic + float(i), rj) + float(m) * vec2(0.37, 0.71); float h1 = h21(id + uSeed), h2 = h21(id * 1.7 + 3.1 + uSeed), h3 = h21(id * 2.3 + 7.7);
        vec2 b = vec2((ic + float(i) + 0.1 + 0.8 * h2) * cw, ya + (0.2 + 0.75 * h3) * ch);
        float tpB = topAt(b.x); if (b.y < tpB + 6.0) continue;
        float above = (fl - b.y) / max(1.0, (uBase - tpB) * 0.4);
        float pr = uForest * (1.0 - smoothstep(-0.2, 0.9 + 1.2 * uTreeD, above)) * (1.0 - 0.8 * steep) * mix(smoothstep(0.45, 0.68, fbm3(b / 90.0 + uSeed)), 0.85, uTreeD);
        if (h1 > pr) continue;
        if (h21(id * 3.9 + 1.3) < rockM * 1.5) continue;
        float th = ch * (1.1 + 1.3 * h2), tw = th * 0.3; vec2 d = P - b;
        if (d.y >= 0.0 && d.y < th * 0.16 && abs(d.x - th * 0.08) < tw * 1.4) shd = max(shd, 1.0 - d.y / (th * 0.16));
        if (d.y < 0.0 && d.y > -th && abs(d.x) < tw * (1.0 + d.y / th) * (0.85 + 0.15 * sin(d.y * 1.3))) {
          tm = 1.0; lit = d.x < 0.0 ? 1.0 : 0.0; tier = step(fract(-d.y / (th * 0.26)), 0.55) * step(d.x, tw * 0.5); }
      }
    }
    col *= 1.0 - 0.38 * shd * (1.0 - tm);
    // tree colour from the slope's own colour (so haze and grade carry them): darker, greener, lit side warmer
    vec3 tc = mix(col * vec3(0.42, 0.52, 0.48), col * vec3(0.66, 0.76, 0.62), lit * (0.55 + 0.45 * L));
    tc = mix(tc, col * mix(vec3(0.62, 0.72, 0.64), vec3(0.85, 0.92, 0.82), lit), uSage);
    tc = mix(tc, col, 0.35 * (1.0 - uTreeD));                                                                      // soft, painted into the slope (not stuck on)
    tc = mix(tc, vec3(0.9, 0.93, 0.97), uTSnow * (0.45 + 0.5 * tier));                                     // snow on the branch tiers (winter variant)
    col = mix(col, tc, tm); }
  float hz = clamp(uHk + (1.0 - uHk) * (1.0 - exp(-clamp((P.y - (uBase - 90.0)) / 130.0, 0.0, 1.0) * 2.2)) * uMist, 0.0, 1.0);
  col = mix(col, uHaze, hz);
  O = vec4(col * a, a);
}`;

// ---- river: the rendered sky + ranges, flipped about the horizon, rippled sideways; the outer 25% of each bank blends
// into the dark green of the trees mirrored there; long thin horizontal glints. uMap: R across (0..1), B inside
export const RIVER = `
uniform sampler2D uMir, uMap; uniform float uYh, uT, uGl, uDark, uFlash, uIce, uRain, uSteel; uniform vec3 uSkyTop, uDeep, uGlint;
void main() {
  vec2 P = px(); vec4 m = at(uMap, P); float mask = m.b;
  if (mask < 0.01) { O = vec4(0.0); return; }
  float u = clamp(m.r / mask, 0.0, 1.0), d = clamp((P.y - uYh) / (uRes.y - uYh), 0.0, 1.0);
  float rip = sin(P.y * 0.9 + uT * 2.2) * (0.3 + 1.4 * d) + (fbm(vec2(P.x / 60.0, P.y / 4.0) + vec2(-uT * 0.3, 0.0)) - 0.5) * (2.0 + 12.0 * d);
  vec2 R = vec2(P.x + rip, max(1.0, 2.0 * uYh - P.y + 2.0));
  vec3 refl = vec3(0.0); for (int i = -2; i <= 2; i++) refl += smp(uMir, R + vec2(0.0, float(i) * 1.5 * (1.0 + 2.0 * d))).rgb; refl /= 5.0;
  // in the rain the surface is broken up: no crisp mirrored ridges (their dark silhouette flickered as the storm front moved)
  refl = mix(refl, uSkyTop * 0.9 + 0.06, 0.8 * uRain);
  vec3 col = refl * vec3(0.82, 0.9, 0.96);
  col = mix(col, uSkyTop * 0.85, 0.08 + 0.18 * d) * 0.92;
  col *= 1.0 - uDark;
  // clear weather: a clean sky-reflecting steel-blue / silver surface (not the muddy beige of a warm-sky mirror)
  col = mix(col, mix(vec3(0.24, 0.38, 0.54), vec3(0.72, 0.82, 0.93), smoothstep(0.3, 0.9, luma(refl))) , 0.9 * uSteel);
  // soft green tree reflections near the banks (no dark outline: weak and narrow in clear weather)
  float bank = smoothstep(0.0, 0.3 - 0.12 * uSteel, min(u, 1.0 - u));
  col = mix(mix(uDeep, col, 0.45 * uIce + 0.4 * uSteel), col, bank);
  float patchy = pow(smoothstep(0.45, 0.72, fbm3(vec2(P.x * 0.005, P.y * 0.03) + vec2(uT * 0.05, 0.0))), 2.0);          // shimmer comes in irregular patches
  float sx = 0.004 + 0.05 * pow(vn(vec2(P.y * 0.13, 3.0)), 2.0);                                                          // varied streak lengths
  float gn = fbm(vec2(P.x * sx + uT * 0.12, P.y * 0.42 - uT * 0.35));
  // clear weather: dark green shadow reflections along both banks, bright sunlit ripple streaks down the middle
  col += vec3(1.0, 0.96, 0.86) * 0.55 * uSteel * smoothstep(0.72, 0.9, gn) * smoothstep(0.15, 0.4, min(u, 1.0 - u));
  col += mix(uGlint, vec3(1.0, 0.97, 0.9), 0.5 * uSteel) * uGl * (1.0 + 1.6 * uSteel) * smoothstep(0.6 - 0.08 * uSteel, 0.8, gn) * smoothstep(0.55, 0.85, gn + 0.25 * patchy) * patchy * bank;
  // snow: icy steel-blue water, frosted white rims hugging both banks
  col = mix(col, vec3(0.22, 0.38, 0.56) * (0.8 + 0.25 * luma(refl)), 0.88 * uIce);
  col = mix(col, vec3(0.88, 0.92, 0.97), (1.0 - smoothstep(0.0, 0.11, min(u, 1.0 - u) + 0.03 * (vn(P / vec2(9.0, 3.0)) - 0.5))) * 0.85 * uIce);
  col = mix(col, vec3(0.86, 0.9, 1.0), uFlash * 0.4);
  O = vec4(col * mask, mask);
}`;

// ---- snow: broad drifts from low-frequency domain-warped noise (scale 2.5, 3 octaves) in scene space (fixed to the
// land), more where the surface faces up (open sky just above it), little in deep shade so dark trees and grass poke
// through; soft puffs on the sky-facing tops of leaf clusters. Never on the water.
export const SNOW = `
uniform sampler2D uC, uR, uGnd; uniform float uF, uZ, uSeedG, uRiv, uCap, uUp, uYh, uIcy, uOak, uCrownY; uniform vec2 uOff, uCe, uSc;
void main() {
  vec2 P = px(); vec4 c = at(uC, P);
  if (c.a < 0.01) { O = vec4(0.0); return; }
  vec2 S = (P - uSc) / uZ + uCe + uOff;
  float up = 0.0; for (int k = 1; k <= 4; k++) up += 1.0 - at(uC, P - vec2(0.0, float(k * k + 2) * uZ)).a; up /= 4.0;
  float upS = 0.5 * ((1.0 - at(uC, P - vec2(0.0, 3.0)).a) + (1.0 - at(uC, P - vec2(0.0, 6.0)).a));
  vec2 uv = S / uRes.x; uv.y *= 2.2;
  float fF = pow(uF, 0.6), n = warped3(uv * 2.5 + uSeedG) * 0.4 + 0.6 * fbm3(uv * 13.0 + uSeedG + 3.1);
  float th = mix(1.0, 0.43, fF);
  float lum = luma(c.rgb);
  float gnd = smoothstep(-4.0, 6.0, P.y - at(uGnd, vec2(P.x, 0.0)).r);   // blankets lie on the ground; crowns only get puffs
  float nb = n + 0.08 * up * uUp;
  float cover = smoothstep(th - 0.05, th + 0.13, nb) * smoothstep(0.08, 0.3, lum) * gnd * uCap;
  float puff = clamp(smoothstep(0.3, 0.7, upS) * uUp, 0.0, 1.0) * smoothstep(0.25, 0.7, uF);
  cover = max(cover, puff);
  if (uRiv > 0.5) cover *= 1.0 - at(uR, P).b;
  vec3 sc = mix(vec3(0.72, 0.77, 0.88), vec3(0.97, 0.98, 1.0), clamp(smoothstep(0.12, 0.5, lum) + 0.35 * up, 0.0, 1.0));
  sc *= mix(0.88, 1.0, smoothstep(th, th + 0.2, nb));
  // winter base: grass, forest and foliage desaturated 75% and pushed toward a pale icy slate-blue before the snow lands
  vec3 icy = vec3(lum) * vec3(0.8, 0.93, 1.16) + vec3(0.04, 0.08, 0.16);
  vec3 base = mix(c.rgb, icy, 0.75 * smoothstep(0.1, 0.8, uF) * uIcy);
  // frost cap on the hero oak: a soft white-blue wash over the lit (upper-left) side of the upper 45% of the crown
  float up1 = 1.0 - at(uC, P - vec2(0.0, 3.0)).a;
  float crown = (1.0 - gnd) * uOak, fr = crown * smoothstep(0.3, 0.36, lum) * (1.0 - smoothstep(uCrownY + 60.0, uCrownY + 190.0, P.y)) * smoothstep(0.3, 0.8, uF);
  base = mix(base, vec3(0.9, 0.94, 0.99), fr * 0.8 + crown * up1 * 0.8 * smoothstep(0.3, 0.8, uF) * (1.0 - smoothstep(uCrownY, uCrownY + 260.0, P.y)));
  vec3 col = mix(base, sc, cover * 0.96);
  O = vec4(col * c.a, c.a);
}`;

// ---- final paint pass: 4-quadrant Kuwahara (radius 3): each pixel takes the mean of its least-varied quadrant, so
// noise collapses into flat brush patches while edges stay sharp; plus a soft bloom of the brightest light
export const POST = `
uniform sampler2D uI; uniform float uBloom;
void main() {
  vec2 P = px(); const int r = 3;
  vec3 m[8]; vec3 q2[8]; float nn[8];
  for (int k = 0; k < 8; k++) { m[k] = vec3(0.0); q2[k] = vec3(0.0); nn[k] = 0.0; }
  vec3 c0 = at(uI, P).rgb;
  for (int j = -r; j <= r; j++) for (int i = -r; i <= r; i++) {
    if (i == 0 && j == 0) continue; float rr = float(i * i + j * j); if (rr > 12.5) continue;
    vec3 c = at(uI, P + vec2(i, j)).rgb; float an = atan(float(j), float(i)) + 3.14159265;
    int k = int(floor(an / 0.785398)) & 7; float wg = exp(-rr / 8.0);
    m[k] += c * wg; q2[k] += c * c * wg; nn[k] += wg;
  }
  float ws = 0.0; vec3 col = vec3(0.0);
  for (int k = 0; k < 8; k++) { if (nn[k] <= 0.0) continue; vec3 mu = (m[k] + c0) / (nn[k] + 1.0), v = abs((q2[k] + c0 * c0) / (nn[k] + 1.0) - mu * mu);
    float wq = 1.0 / (1.0 + pow((v.r + v.g + v.b) * 300.0, 2.0)); col += mu * wq; ws += wq; }
  col /= ws;
  O = vec4(col + uBloom * 0.0, 1.0);
}`;

// ---- after the valley's grade: in the snow, re-tint the water icy steel-blue (the frost grade desaturates it), keeping
// the frosted white rims along the banks
export const ICE = `
uniform sampler2D uI, uMap; uniform float uIce;
void main() {
  vec2 P = px(); vec4 c = at(uI, P); vec4 m = at(uMap, P);
  float u = clamp(m.r / max(m.b, 0.001), 0.0, 1.0), e = smoothstep(0.08, 0.2, min(u, 1.0 - u));
  vec3 steel = vec3(0.3, 0.45, 0.62) * (0.7 + 0.5 * luma(c.rgb));
  vec3 col = mix(c.rgb, steel, m.b * e * 0.7 * uIce);
  O = vec4(col * c.a, c.a);
}`;

// ---- wind sway for a baked forest slice: the sway map holds, per tree pixel, its height in the tree (r), the tree's
// own phase (g) and its size (b). Higher up a tree moves more; a slow gust wave rolls across the valley.
export const SWAY = `
uniform sampler2D uC, uS; uniform float uT, uWind, uZ;
void main() {
  vec2 P = px(); vec4 s = at(uS, P);
  float on = step(0.05, s.a), h = s.r * on, ph = s.g * 6.2832, amp = s.b * on * 300.0 * uZ;   // canvas textures arrive straight (not premultiplied)
  float gust = 0.55 + 0.45 * sin(P.x * 0.004 - uT * 1.3);
  float off = amp * 0.028 * pow(h, 1.5) * (uWind * gust * 0.8 + 0.35 * sin(uT * (1.4 + 0.6 * s.g) + ph) * (0.35 + uWind));
  vec4 c = smp(uC, P + vec2(0.5) - vec2(off, 0.0));
  O = vec4(c.rgb * c.a, c.a);
}`;

// ---- which river pixels are still visible water (not covered by trees drawn after it): same format as the river map
// fog that stays out of the dark: the sheet's alpha falls to 18% over deep shadow (forest crevices keep their depth)
export const FOGKEEP = `
uniform sampler2D uC, uF; uniform float uK;
void main() {
  // shadow depth from a soft 5x5 neighbourhood (a single pixel gave hard fog edges along silhouettes), and where the
  // layer is still empty the fog is neither full nor kept out (empty = unknown, not bright)
  vec2 P = px(); vec4 f = at(uF, P);
  vec3 acc = vec3(0.0); float A = 0.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec4 c = at(uC, P + vec2(float(i), float(j) * 0.6) * 18.0); acc += c.rgb * c.a; A += c.a; }   // textures arrive straight
  float L = A > 0.01 ? dot(acc / A, vec3(0.299, 0.587, 0.114)) : 0.5;
  float keep = mix(0.55, 1.0, smoothstep(0.05, 0.3, L));
  float a = f.a * mix(1.0, mix(0.62, keep, clamp(A / 25.0, 0.0, 1.0)), uK);   // uK: how much the sheet respects the shadows
  O = vec4(f.rgb * a, a);                                                     // premultiplied out (straight in): no white fringe
}`;
// the crown's interior: where the blurred leaf silhouette is nearly solid (inside the crown, not at its rim)
export const SUBCAN = `
uniform sampler2D uB; uniform vec3 uCol;
void main() { vec2 P = px(); float k = smoothstep(0.6, 0.66, at(uB, P).a);
  // layered leaf masses, not a flat fill: dark interior with midtone clusters catching a little light
  float n = fbm3(P / 13.0), m = fbm3(P / 34.0 + 3.7);
  vec3 c = mix(uCol, vec3(0.16, 0.29, 0.13), smoothstep(0.52, 0.66, n) * smoothstep(0.35, 0.6, m)) * (0.85 + 0.3 * n);
  O = vec4(c * k, k); }`;
export const WVIS = `
uniform sampler2D uC, uSnap, uMap;
void main() {
  vec2 P = px(); vec4 a = at(uC, P), b = at(uSnap, P), m = at(uMap, P);
  float same = 1.0 - smoothstep(0.01, 0.05, length(a.rgb - b.rgb) + abs(a.a - b.a));
  O = vec4(m.r * same, 0.0, m.b * same, 1.0);
}`;
