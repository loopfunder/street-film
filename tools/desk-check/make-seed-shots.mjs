// Generates the six quiet, cinematic Phase 1 seed shots (shots/s001, s002, s004, s013, s015, s024)
// covering all four acts of "Orchard Street to the Towers".
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// Compute exact [pitch, yaw, roll=0] in degrees (matching shot-check.mjs YXZ Euler looking along -Z)
// so camera at `pos` looks cleanly at `target`.
function lookAtDeg(pos, target) {
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const dz = target[2] - pos[2];
  const horiz = Math.hypot(dx, dz);
  // Forward is (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
  const yaw = (Math.atan2(-dx, -dz) * 180) / Math.PI;
  const pitch = (Math.atan2(dy, horiz) * 180) / Math.PI;
  return [
    Math.round(pitch * 100) / 100,
    Math.round(yaw * 100) / 100,
    0,
  ];
}

function makeLinearShot(id, { title, note, scene, lens_mm, lighting_preset, placed_parts, p0, p1, t0, t1 }) {
  const item = JSON.parse(readFileSync(join(ROOT, 'desk/items', `${id}.json`), 'utf8'));
  const f0 = item.spec.frame_start;
  const f1 = item.spec.frame_end;
  // 5 keyframes with gentle 25% smoothstep blend so Catmull-Rom produces cinema-smooth low acceleration
  const fracs = [0, 0.25, 0.5, 0.75, 1.0];
  const kfs = fracs.map((u, idx) => {
    const f = idx === 0 ? f0 : idx === fracs.length - 1 ? f1 : Math.round(f0 + u * (f1 - f0));
    const smooth = u * u * (3 - 2 * u);
    const s = 0.65 * u + 0.35 * smooth;
    const pos = [0, 1, 2].map((k) => Math.round((p0[k] + (p1[k] - p0[k]) * s) * 1000) / 1000);
    const tgt = [0, 1, 2].map((k) => t0[k] + (t1[k] - t0[k]) * s);
    return { frame: f, position: pos, rotation_deg: lookAtDeg(pos, tgt) };
  });

  const doc = {
    shot_id: id,
    title,
    note,
    licence: 'CC-BY-4.0',
    scene,
    fps: 24,
    frame_start: f0,
    frame_end: f1,
    lens_mm,
    lighting_preset,
    placed_parts,
    camera_keyframes: kfs,
  };
  const dir = join(ROOT, 'shots', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'shot.json'), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  console.log(`WROTE shots/${id}/shot.json (frames ${f0}..${f1}, ${scene}, ${lighting_preset})`);
}

// 1. s001: Opening wide at dawn along 103 Orchard Street (4.0 s, 96 frames)
makeLinearShot('s001', {
  title: 'Opening Wide at Dawn',
  note: 'Slow lateral dolly along empty 103 Orchard Street in soft rose-amber dawn light.',
  scene: 'orchard-street',
  lens_mm: 28,
  lighting_preset: 'dawn',
  placed_parts: ['a026', 'a002', 'a003', 'a001'],
  p0: [7.8, 2.2, 20.5],
  p1: [12.4, 2.5, 20.0],
  t0: [8.8, 3.8, 0.4],
  t1: [10.4, 4.1, 0.4],
});

// 2. s002: First light on the brownstone stoop (3.25 s, 78 frames)
makeLinearShot('s002', {
  title: 'First Light on the Stoop',
  note: 'Unhurried sidewalk glide past the brownstone entry stoop as morning light grazes the balusters.',
  scene: 'orchard-street',
  lens_mm: 48,
  lighting_preset: 'morning',
  placed_parts: ['a026', 'a002'],
  p0: [-0.2, 1.55, 5.4],
  p1: [2.8, 1.65, 5.7],
  t0: [1.85, 1.15, 0.75],
  t1: [1.85, 1.25, 0.75],
});

// 3. s004: Shadows under the fire escape (3.5 s, 84 frames)
makeLinearShot('s004', {
  title: 'Shadows Under the Fire Escape',
  note: 'Quiet upward-glancing sidewalk drift beneath the cast-iron fire-escape balcony and brick relief.',
  scene: 'orchard-street',
  lens_mm: 42,
  lighting_preset: 'afternoon',
  placed_parts: ['a003', 'a002', 'a001'],
  p0: [10.8, 1.7, 7.6],
  p1: [15.4, 2.1, 7.2],
  t0: [14.3, 4.6, 0.55],
  t1: [14.6, 4.8, 0.55],
});

// 4. s013: Blender City skyline approach at golden hour (4.0 s, 96 frames)
makeLinearShot('s013', {
  title: 'Skyline Approach at Golden Hour',
  note: 'Unhurried harbor approach as the six Blender towers catch low amber sunlight over the grid.',
  scene: 'blender-city',
  lens_mm: 36,
  lighting_preset: 'golden-hour',
  placed_parts: ['p001', 'p002', 'p003', 'p013', 'p014', 'p015'],
  p0: [-76.0, 56.0, -24.0],
  p1: [-92.0, 48.0, -44.0],
  t0: [-190.0, 29.0, -168.0],
  t1: [-190.0, 31.0, -168.0],
});

// 5. s015: Avenue beneath the Beacon Spire and Meridian Clock Tower at dusk (3.83 s, 92 frames)
makeLinearShot('s015', {
  title: 'Avenue Beneath the Spire and Clock',
  note: 'Quiet twilight glide approaching the glowing Meridian clock dials and Beacon Spire crown.',
  scene: 'blender-city',
  lens_mm: 32,
  lighting_preset: 'dusk',
  placed_parts: ['p001', 'p002', 'p003', 'p013', 'p014', 'p015'],
  p0: [-124.0, 14.0, -78.0],
  p1: [-140.0, 17.5, -94.0],
  t0: [-208.0, 36.0, -189.0],
  t1: [-209.0, 39.0, -189.0],
});

// 6. s024: Closing wide in blue hour (3.67 s, 88 frames)
makeLinearShot('s024', {
  title: 'Closing Wide in Blue Hour',
  note: 'Serene pull-back over the illuminated blue-hour skyline as all six towers stand quiet against dusk.',
  scene: 'blender-city',
  lens_mm: 34,
  lighting_preset: 'blue-hour',
  placed_parts: ['p001', 'p002', 'p003', 'p013', 'p014', 'p015'],
  p0: [-90.0, 46.0, -40.0],
  p1: [-78.0, 53.0, -24.0],
  t0: [-190.0, 30.0, -168.0],
  t1: [-190.0, 28.0, -168.0],
});
