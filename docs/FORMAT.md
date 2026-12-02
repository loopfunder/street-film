# Shot Format: `shots/<id>/shot.json`

Each Phase 1 shot submission is a single strict UTF-8 JSON object (`<= 32 KiB`, no duplicate keys, no control/bidi/zero-width characters):

```json
{
  "shot_id": "s002",
  "title": "First Light on the Stoop",
  "note": "Unhurried sidewalk glide past the brownstone entry stoop as morning light grazes the balusters.",
  "licence": "CC-BY-4.0",
  "scene": "orchard-street",
  "fps": 24,
  "frame_start": 96,
  "frame_end": 173,
  "lens_mm": 48,
  "lighting_preset": "morning",
  "placed_parts": ["a026", "a002"],
  "camera_keyframes": [
    { "frame": 96, "position": [-0.2, 1.55, 5.4], "rotation_deg": [-6.12, -23.45, 0] },
    { "frame": 173, "position": [2.8, 1.65, 5.7], "rotation_deg": [-4.48, 10.87, 0] }
  ]
}
```

## Coordinate and camera convention

- Units: **metres** and **degrees**, glTF **Y up**.
- `rotation_deg = [pitch, yaw, roll]` uses intrinsic `Y -> X -> Z` Euler angles where `[0, 0, 0]` looks along `-Z` with `+X` right and `+Y` up.
- Between keyframes, position and unwrapped angles interpolate with clamped cubic Catmull-Rom splines matching both `tools/desk-check/shot-check.mjs` and `tools/blender/render_film.py`.
- Sensor width is `36 mm` at `16:9` aspect ratio.
- Allowed `lighting_preset` values: `dawn`, `morning`, `afternoon`, `golden-hour`, `dusk`, `blue-hour`.
