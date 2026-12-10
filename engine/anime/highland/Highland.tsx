// The Highland Overlook, 4-weather timelapse. Modes:
//   timelapse   the 20 s arc: golden hour -> storm + lightning -> cold mist -> snow (all numbers interpolated)
//   preset      one preset held for the whole shot (camera and wind still moving)
//   wipe        preset a on the left, preset b revealed by a moving vertical wipe over the live shot
// View options for explainer shots (all rendered natively by the engine): cam (close-up), flakes (snow layers on/off),
// mask (the storm front's mask shown white), custom (a preset with some numbers changed, e.g. a new mood).
import React, {useLayoutEffect, useRef} from 'react';
import {AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {paintHighland, compositeHighland, Highland as VScene, VIEW, LAYERS, LAYER_Y} from './paintHighland';
import {weatherAt, PRESETS, PresetName, flashAt, boltAt, Weather} from './weather';
import {W, H} from '../hillside/wind';

let SCENE: VScene | null = null;
let B: HTMLCanvasElement | null = null;

export type HighlandView = {cam?: {z: number; fx: number; fy: number}; flakes?: [number, number, number]; mask?: number};
// weather_t: pin the weather to one moment of the 20 s arc while the camera and wind keep moving (for wipes between
// any two moments, not only presets)
export type HighlandProps = {mode?: 'timelapse' | 'preset' | 'wipe'; preset?: PresetName; a?: PresetName; b?: PresetName; at?: number; weather_t?: number; wipeAt?: [number, number];
  view?: HighlandView; custom?: Partial<Weather>; wipeX?: number};   // wipeX: hold the wipe line here (0..1 of the width)

function withView<T>(v: HighlandView | undefined, capture: boolean, f: () => T): T {
  VIEW.cam = v?.cam ?? null; VIEW.flakes = v?.flakes ?? [1, 1, 1]; VIEW.mask = v?.mask ?? 0; VIEW.capture = capture;
  try { return f(); } finally { VIEW.cam = null; VIEW.flakes = [1, 1, 1]; VIEW.mask = 0; VIEW.capture = false; }
}

function paintFrame(c: HTMLCanvasElement, p: HighlandProps, t: number, wx: number) {
  const {mode = 'timelapse', preset = 'golden_hour', a = 'flat', b = 'golden_hour', weather_t, custom} = p;
  if (!SCENE) SCENE = paintHighland();
  const S = SCENE;
  if (mode === 'timelapse') { const wt = weather_t ?? t; const w = weatherAt(wt); compositeHighland(c, S, t, custom ? {...w, ...custom} : w, flashAt(wt), boltAt(wt), wt); return; }
  if (mode === 'preset') { const w = PRESETS[preset]; compositeHighland(c, S, t, custom ? {...w, ...custom} : w, preset === 'storm' ? flashAt(t) : 0, preset === 'storm' ? boltAt(t) : 0); return; }
  // wipe: b on the left of the wipe line, a on the right
  compositeHighland(c, S, t, PRESETS[a], a === 'storm' ? flashAt(t) : 0, a === 'storm' ? boltAt(t) : 0);
  if (wx > 0) {
    if (!B) { B = document.createElement('canvas'); B.width = W; B.height = H; }
    compositeHighland(B, S, t, PRESETS[b], b === 'storm' ? flashAt(t) : 0, b === 'storm' ? boltAt(t) : 0);
    const g = c.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(B, 0, 0, Math.round(wx), H, 0, 0, Math.round(wx), H);
  }
}

export const HighlandScene: React.FC<HighlandProps> = (props) => {
  const {mode = 'timelapse', at, wipeAt = [1.5, 3.5]} = props;
  const c = useRef<HTMLCanvasElement>(null);
  const frame = useCurrentFrame(), {fps} = useVideoConfig();
  const t = at ?? frame / fps;
  const wx = mode === 'wipe' ? props.wipeX !== undefined ? props.wipeX * W : interpolate(t, wipeAt, [0, W], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)}) : 0;
  const key = JSON.stringify([props.mode, props.preset, props.a, props.b, props.weather_t, props.view, props.custom]);
  useLayoutEffect(() => {
    if (!c.current) return;
    withView(props.view, false, () => paintFrame(c.current!, props, t, wx));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, wx, key]);
  return (
    <AbsoluteFill style={{backgroundColor: '#000'}}>
      <canvas ref={c} width={W} height={H} style={{width: W, height: H}} />
      {mode === 'wipe' && wx > 0 && wx < W && <div style={{position: 'absolute', left: wx - 1, top: 0, width: 2, height: H, background: 'rgba(255,245,230,0.85)'}} />}
    </AbsoluteFill>
  );
};

/** the same live frame split into its depth layers: sky, ranges, far / mid / near forest (the valley layer cut at the
 * forest's two depth splits), bluff + oak, corner. Each layer is its own canvas; `render(i, canvas)` places them. */
export const LAYER_NAMES = ['sky', 'mountain ranges', 'far trees', 'mid trees', 'near trees', 'bluff + oak', 'foreground'];
export function useHighlandLayers(p: HighlandProps, t: number, refs: React.RefObject<HTMLCanvasElement | null>[]) {
  const key = JSON.stringify([p.mode, p.preset, p.weather_t, p.view, p.custom]);
  useLayoutEffect(() => {
    if (!B) { B = document.createElement('canvas'); B.width = W; B.height = H; }
    withView(p.view, true, () => paintFrame(B!, {...p, mode: p.mode === 'wipe' ? 'preset' : p.mode}, t, 0));
    const split = [LAYER_Y.far, LAYER_Y.near];
    const src = [0, 1, 2, 2, 2, 3, 4];
    refs.forEach((r, i) => {
      const cv = r.current; if (!cv || !LAYERS[src[i]]) return;
      const g = cv.getContext('2d')!; g.clearRect(0, 0, W, H);
      if (src[i] !== 2) { g.drawImage(LAYERS[src[i]], 0, 0); return; }
      // valley: far = above the first split (with the river/floor), mid = between, near = below; soft 24 px seams
      const y0 = i === 2 ? -1 : split[0], y1 = i === 4 ? H + 1 : i === 2 ? split[0] : split[1];
      g.drawImage(LAYERS[2], 0, 0);
      g.globalCompositeOperation = 'destination-in';
      const gr = g.createLinearGradient(0, y0 - 12, 0, y1 + 12);
      const a = (y: number) => Math.max(0, Math.min(1, (y - (y0 - 12)) / (y1 - y0 + 24)));
      gr.addColorStop(0, i === 2 ? 'rgba(0,0,0,1)' : 'rgba(0,0,0,0)'); gr.addColorStop(a(y0 + 12), 'rgba(0,0,0,1)');
      gr.addColorStop(a(y1 - 12), 'rgba(0,0,0,1)'); gr.addColorStop(1, i === 4 ? 'rgba(0,0,0,1)' : 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, key]);
}
