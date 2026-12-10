// Register the anime-weather compositions. Merge these <Composition>s into your project's src/Root.tsx
// (or use this file as src/Root.tsx in a fresh Remotion project).
// The scene uses WebGL2: add `Config.setChromiumOpenGlRenderer('angle');` to remotion.config.ts.
// Render with --timeout=300000: each browser tab paints the scene once (about 30-60 s) before its first frame.
import React from 'react';
import {Composition} from 'remotion';
import {HighlandScene} from './anime/highland/Highland';

// a mood written as numbers on top of a preset (what the skill makes from one sentence)
const AUTUMN_EVENING = {
  skyTop: [64, 60, 92], skyMid: [150, 118, 120], skyHor: [232, 146, 96], sunVis: 0.45, sunCol: [255, 170, 96],
  cumulus: 0.6, overcast: 0.6, rim: 1.0, rimCol: [255, 140, 60], warmth: 2.4, sat: 0.95, exposure: 0.9,
  haze: 0.55, hazeCol: [220, 150, 110], rain: 0.55, wind: 0.6,
} as const;

const HD = {fps: 30, width: 1920, height: 1080} as const;

export const RemotionRoot: React.FC = () => (
  <>
    {/* the 20 s arc: golden hour -> storm + lightning at 8.0 s -> cold mist -> snow, one continuous shot */}
    <Composition id="Weather-timelapse" component={HighlandScene} defaultProps={{mode: 'timelapse' as const}} durationInFrames={20 * 30} {...HD} />
    <Composition id="Weather-still" component={HighlandScene} defaultProps={{mode: 'timelapse' as const, at: 1.5}} durationInFrames={1} {...HD} />
    {/* one preset held (camera and wind still move): flat, golden_hour, storm, cold_mist, snow */}
    <Composition id="Weather-preset" component={HighlandScene} defaultProps={{mode: 'preset' as const, preset: 'golden_hour' as const}} durationInFrames={8 * 30} {...HD} />
    <Composition id="Weather-storm-still" component={HighlandScene} defaultProps={{mode: 'timelapse' as const, at: 6.5}} durationInFrames={1} {...HD} />
    <Composition id="Weather-mist-still" component={HighlandScene} defaultProps={{mode: 'preset' as const, preset: 'cold_mist' as const, at: 2}} durationInFrames={1} {...HD} />
    <Composition id="Weather-snow-still" component={HighlandScene} defaultProps={{mode: 'preset' as const, preset: 'snow' as const, at: 2}} durationInFrames={1} {...HD} />
    {/* before / after: preset a on the right, b revealed by a wipe from the left */}
    <Composition id="Weather-wipe" component={HighlandScene} defaultProps={{mode: 'wipe' as const, a: 'flat' as const, b: 'golden_hour' as const}} durationInFrames={6 * 30} {...HD} />
    {/* a new mood from one sentence: "autumn evening with light rain" */}
    <Composition id="Weather-autumn" component={HighlandScene} defaultProps={{mode: 'preset' as const, preset: 'golden_hour' as const, custom: AUTUMN_EVENING as never}} durationInFrames={8 * 30} {...HD} />
    <Composition id="Weather-autumn-still" component={HighlandScene} defaultProps={{mode: 'preset' as const, preset: 'golden_hour' as const, custom: AUTUMN_EVENING as never, at: 2}} durationInFrames={1} {...HD} />
  </>
);
