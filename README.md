# Code Frames anime weather & lighting (free Claude skill)

Describe a mood in one sentence, get it as anime weather and light drawn entirely in code: golden hour, storm with
lightning, cold mist and snow on one valley, morphing in one continuous shot. From the Code Frames video
"How to Make Anime Weather & Lighting with Claude Code".

No AI images or video, no stock footage, no downloaded textures: every pixel comes from the code in `engine/`.

## You need
Claude Code, Node 18+ and a Remotion project (the skill offers to create one with `npx create-video@latest`).
Rendering is heavy; any recent computer works, it just takes a few minutes per clip.

## Install (Claude Code)
1. Download this repository (green **Code** button, **Download ZIP**) and unzip it.
2. Put the folder in your project at `.claude/skills/anime-weather/` (create the folders if they don't exist), so the
   file `.claude/skills/anime-weather/SKILL.md` exists.
3. Start Claude Code in that project and type one sentence, for example:
   "Use the anime-weather skill: autumn evening with light rain."

The first time, Claude copies `engine/anime/` into your project's `src/anime/`, turns on WebGL in
`remotion.config.ts` and registers the scenes.

## Try the examples
```
npx remotion still Weather-still out/golden.png --timeout=300000
npx remotion still Weather-autumn-still out/autumn.png --timeout=300000
npx remotion render Weather-timelapse out/four-weathers.mp4 --timeout=300000 --concurrency=4
```

## Change the skill itself
Say what you want every shot to have, for example "make the skill's default arc start at dawn". Claude edits the
**Defaults** in `SKILL.md`, and every shot after that follows.

## What's inside
- `SKILL.md`: the one-sentence-to-mood method, the ~30 numbers, the tricks and the defaults
- `engine/anime/highland/`: the scene, the five presets (`weather.ts`), the WebGL light and weather pass
- `engine/anime/hillside/`, `engine/anime/tree/`, `engine/anime/env/`: the trees, wind, grass, clouds, rocks and
  terrain the scene uses
- `engine/Root.example.tsx`: the ready-made compositions to register

Licence: MIT. Made by Code Frames (youtube.com/@codeframes).
