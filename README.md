# Orchard Street to the Towers (Crowd-Made Short Film)

A quiet 76-second short film (24 shots at 24 fps) moving from dawn on 103 Orchard Street to the Blender city skyline at dusk and blue hour, directed shot by shot by contributors.

## How Phase 1 works on today's desk

- Every ticket (`s001` through `s024`) is one shot in the 4-act storyboard.
- Contributors submit a single plain UTF-8 file `shots/<id>/shot.json` (`<= 32 KiB`) describing camera keyframes in metres and degrees, focal length, exact frame timing, lighting preset, placed parts, and a one-line director's note.
- The deterministic pure-Node checker (`tools/desk-check/shot-check.mjs`) validates every interpolated frame: frame range and duration, allowed street/city camera volume, obstacle and placed-part clearance, part references, calm velocity and acceleration limits, and ticket composition rules (keeping required landmarks inside frame).
- The project's own headless Blender Cycles release step (`tools/blender/render_film.py`) imports the real glTF models from `orchard-parts` and `towers-blender`, renders every accepted shot, adds a minimalist title card and credits roll naming each shot's maker, and joins them into `release/street-film-v0.mp4`.

## Phase 2: contributor-rendered frames

See [PHASE2.md](./PHASE2.md) for the step-2 binary-store architecture and `tools/phase2/verify-frames.mjs` for the tested local low-resolution Cycles sampling verifier (MAE, PSNR, global SSIM, worst-tile SSIM, and luminance histogram correlation).

## Local commands

```sh
node tools/desk-check/local.mjs shots/s001/shot.json
npm run registry
npm test
npm run serve
```
