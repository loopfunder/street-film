// Generates the 24 cohesive storyboard shot tickets (desk/items/s001.json..s024.json)
// forming one 76-second short film (1,824 frames @ 24 fps) across Orchard Street and the Blender city.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ITEMS_DIR = join(ROOT, 'desk/items');
const SEED_IDS = new Set(['s001', 's002', 's004', 's013', 's015', 's024']);

// 24 shots across 4 acts (1,824 frames = 76.0 s @ 24 fps).
const STORYBOARD = [
  // ACT I: Dawn on Orchard Street (frames 0..455, 19.0 s)
  {
    id: 's001', act: 'Act I · Dawn on Orchard Street', tier: 'standard', frames: 96,
    scene: 'orchard-street', lights: ['dawn', 'morning'], lens: [24, 38],
    req: ['a026', 'a002', 'a003', 'a001'],
    title: 'Opening Wide at Dawn',
    summary: 'A quiet, slow lateral dolly along empty 103 Orchard Street as first dawn light brushes the red-brick facade, brownstone stoop, window bay, fire escape, and corner kerb bollards.',
    why: 'Establishes the entire tenement block and morning atmosphere with a steady wide tracking move.',
    comp: [
      { label: 'the stoop', target: [1.85, 1.05, 0.92], min_margin: 0.06 },
      { label: 'the fire-escape balcony', target: [14.5, 4.5, 0.62], min_margin: 0.06 },
    ],
  },
  {
    id: 's002', act: 'Act I · Dawn on Orchard Street', tier: 'starter', frames: 78,
    scene: 'orchard-street', lights: ['dawn', 'morning'], lens: [38, 65],
    req: ['a026'],
    title: 'First Light on the Stoop',
    summary: 'An intimate sidewalk glide past the brownstone entry stoop as angled morning sun traces the bullnose sandstone steps, scrolled iron balusters, and brass newel collars.',
    why: 'A short, calm camera arc keeping the stoop squarely in frame makes an approachable starter shot.',
    comp: [{ label: 'the stoop', target: [1.85, 1.05, 0.92], min_margin: 0.12 }],
  },
  {
    id: 's003', act: 'Act I · Dawn on Orchard Street', tier: 'starter', frames: 72,
    scene: 'orchard-street', lights: ['dawn', 'morning'], lens: [45, 75],
    req: ['a002'],
    title: 'Dressed Stone Window Reveal',
    summary: 'A measured vertical crane rising past the ground-floor limestone belt course to rest on the arched brownstone window bay and its reflected morning sky.',
    why: 'A smooth single-axis rise aimed cleanly at the window hood keeps motion simple and calm.',
    comp: [{ label: 'the window bay', target: [3.55, 5.15, 0.22], min_margin: 0.12 }],
  },
  {
    id: 's004', act: 'Act I · Dawn on Orchard Street', tier: 'standard', frames: 84,
    scene: 'orchard-street', lights: ['morning', 'afternoon'], lens: [35, 58],
    req: ['a003', 'a002'],
    title: 'Shadows Under the Fire Escape',
    summary: 'A low upward drift along the sidewalk beneath the cast-iron fire-escape balcony as slatted floor grating casts crisp diagonal shadows onto the brick wall.',
    why: 'Balances an upward glance with gentle forward motion while holding the balcony grate cleanly inside frame.',
    comp: [{ label: 'the fire-escape balcony', target: [14.5, 4.5, 0.62], min_margin: 0.10 }],
  },
  {
    id: 's005', act: 'Act I · Dawn on Orchard Street', tier: 'starter', frames: 64,
    scene: 'orchard-street', lights: ['morning'], lens: [40, 70],
    req: ['a001'],
    title: 'Delancey Corner Bollards',
    summary: 'A knee-high slow push toward the matched pair of fluted cast-iron kerb bollards at the Delancey Street apron, letting the granite sidewalk texture fill the foreground.',
    why: 'Short focal-length push at pedestrian scale around a compact corner subject.',
    comp: [{ label: 'the corner bollards', target: [19.1, 0.58, 2.96], min_margin: 0.12 }],
  },
  {
    id: 's006', act: 'Act I · Dawn on Orchard Street', tier: 'starter', frames: 62,
    scene: 'orchard-street', lights: ['morning'], lens: [28, 45],
    req: ['a026', 'a002'],
    title: 'South Facade Elevation Glide',
    summary: 'A level eye-height pass across the southern storefront bay connecting the stoop handrails to the upper-floor window rhythm in clear morning light.',
    why: 'Steady parallel tracking shot along the sidewalk with gentle panning.',
    comp: [{ label: 'the stoop', target: [1.85, 1.05, 0.92], min_margin: 0.05 }],
  },

  // ACT II: Street Details in Morning & Afternoon (frames 456..895, 18.3 s)
  {
    id: 's007', act: 'Act II · Street Details', tier: 'starter', frames: 72,
    scene: 'orchard-street', lights: ['morning', 'afternoon'], lens: [45, 75],
    req: ['a003'],
    title: 'Wrought-Iron Baluster Study',
    summary: 'A slow horizontal drift parallel to the fire-escape railing scrollwork, letting parallax separate the front balusters from the mortar joints behind them.',
    why: 'Tight framing with slow lateral translation highlights foreground metalwork parallax.',
    comp: [{ label: 'the fire-escape balcony', target: [14.5, 4.5, 0.62], min_margin: 0.10 }],
  },
  {
    id: 's008', act: 'Act II · Street Details', tier: 'starter', frames: 72,
    scene: 'orchard-street', lights: ['afternoon'], lens: [35, 60],
    req: ['a026'],
    title: 'Steps in Afternoon Sun',
    summary: 'A quiet descending angle from the stoop landing back down to the sidewalk slab as warm afternoon shadows lengthen across the sandstone treads.',
    why: 'Controlled diagonal move keeping the entry stoop anchored in the lower third.',
    comp: [{ label: 'the stoop', target: [1.85, 1.05, 0.92], min_margin: 0.10 }],
  },
  {
    id: 's009', act: 'Act II · Street Details', tier: 'standard', frames: 76,
    scene: 'orchard-street', lights: ['afternoon'], lens: [32, 55],
    req: ['a002', 'a003'],
    title: 'Mid-Facade Brick Rhythm',
    summary: 'A smooth second-storey traverse across the central window bays linking the dressed limestone hood on the west end to the cast-iron balcony on the east.',
    why: 'Longer elevated tracking path demands smooth speed transitions and clean framing.',
    comp: [{ label: 'mid facade center', target: [9.5, 5.2, 0.15], min_margin: 0.08 }],
  },
  {
    id: 's010', act: 'Act II · Street Details', tier: 'starter', frames: 68,
    scene: 'orchard-street', lights: ['afternoon', 'golden-hour'], lens: [35, 60],
    req: ['a001', 'a003'],
    title: 'Curbline Looking South',
    summary: 'From the Delancey kerb bollards, look back along the entire granite curb and shadowed brick elevation as the afternoon sun drops toward the roofline.',
    why: 'Uses perspective depth along the curb with minimal camera rotation.',
    comp: [{ label: 'the corner bollards', target: [19.1, 0.58, 2.96], min_margin: 0.08 }],
  },
  {
    id: 's011', act: 'Act II · Street Details', tier: 'standard', frames: 76,
    scene: 'orchard-street', lights: ['afternoon', 'golden-hour'], lens: [28, 45],
    req: ['a002', 'a003'],
    title: 'Cornice Against the Sky',
    summary: 'Tilt gently upward from the upper window courses to the pressed-zinc roof cornice as warm late-day light turns the brick face deep ochre.',
    why: 'Smooth combined crane and upward tilt without exceeding calm angular acceleration.',
    comp: [{ label: 'upper facade and cornice', target: [10.1, 12.2, 0.15], min_margin: 0.08 }],
  },
  {
    id: 's012', act: 'Act II · Street Details', tier: 'standard', frames: 76,
    scene: 'orchard-street', lights: ['golden-hour'], lens: [24, 38],
    req: ['a026', 'a001', 'a002', 'a003'],
    title: 'Parting Glance at Orchard Street',
    summary: 'A slow pull-back across the roadway framing the full 103 Orchard Street facade in warm golden light before cutting outward to the tower district.',
    why: 'Clean transitional pull-back holding all four placed street elements inside a calm wide frame.',
    comp: [
      { label: 'the stoop', target: [1.85, 1.05, 0.92], min_margin: 0.05 },
      { label: 'the corner bollards', target: [19.1, 0.58, 2.96], min_margin: 0.05 },
    ],
  },

  // ACT III: The Blender City at Dusk (frames 896..1375, 20.0 s)
  {
    id: 's013', act: 'Act III · The City at Dusk', tier: 'showcase', frames: 96,
    scene: 'blender-city', lights: ['golden-hour', 'dusk'], lens: [30, 48],
    req: ['p001', 'p002', 'p003', 'p013', 'p014', 'p015'],
    title: 'Skyline Approach at Golden Hour',
    summary: 'A stately, unhurried glide across the harbor apron as the six Blender towers emerge together in low golden light, copper domes catching the last warmth.',
    why: 'Choreographs a sweeping city-scale arc keeping the full six-tower silhouette composed and steady.',
    comp: [
      { label: 'the Beacon Spire crown', target: [-231.0, 58.0, -189.0], min_margin: 0.06 },
      { label: 'the Spiral Belfry', target: [-147.0, 38.0, -147.0], min_margin: 0.06 },
    ],
  },
  {
    id: 's014', act: 'Act III · The City at Dusk', tier: 'standard', frames: 76,
    scene: 'blender-city', lights: ['golden-hour', 'dusk'], lens: [35, 60],
    req: ['p013', 'p014'],
    title: 'Lighthouse and Observatory Harbor Edge',
    summary: 'Glide past the fluted Harbor Lighthouse and across the plaza toward the ribbed copper dome and projecting brass telescope of the Observatory.',
    why: 'Connects two waterfront starter landmarks with a calm mid-height lateral pass.',
    comp: [{ label: 'the Observatory Dome', target: [-189.0, 18.0, -147.0], min_margin: 0.08 }],
  },
  {
    id: 's015', act: 'Act III · The City at Dusk', tier: 'showcase', frames: 92,
    scene: 'blender-city', lights: ['dusk'], lens: [28, 45],
    req: ['p001', 'p002', 'p014', 'p015'],
    title: 'Avenue Beneath the Spire and Clock',
    summary: 'Move quietly along the central boulevard at dusk as the Beacon Spire crown lantern and Meridian Clock Tower dials warm into amber glow against deep twilight.',
    why: 'Threading the avenue corridor while tilting smoothly up toward two tall landmarks requires exact clearance.',
    comp: [
      { label: 'the Meridian Clock dials', target: [-189.0, 39.0, -189.0], min_margin: 0.08 },
      { label: 'the Beacon Spire shaft', target: [-231.0, 44.0, -189.0], min_margin: 0.05 },
    ],
  },
  {
    id: 's016', act: 'Act III · The City at Dusk', tier: 'standard', frames: 72,
    scene: 'blender-city', lights: ['dusk'], lens: [38, 65],
    req: ['p003'],
    title: 'Conservatory Vaults in Twilight',
    summary: 'Orbit gently around the Glass Conservatory as its swept cast-iron ribs silhouette against the warming interior atrium and glowing upper cupola.',
    why: 'Controlled curved arc around a single radial glasshouse landmark.',
    comp: [{ label: 'the Glass Conservatory cupola', target: [-147.0, 30.0, -189.0], min_margin: 0.10 }],
  },
  {
    id: 's017', act: 'Act III · The City at Dusk', tier: 'standard', frames: 72,
    scene: 'blender-city', lights: ['dusk'], lens: [40, 70],
    req: ['p015'],
    title: 'Bells of the Spiral Belfry',
    summary: 'Ascend smoothly beside the helical stone buttresses of the Spiral Belfry to frame the four suspended bronze bells inside the illuminated open arches.',
    why: 'Vertical rise along the helical exterior keeping the open belfry chamber centered.',
    comp: [{ label: 'the belfry arches and bells', target: [-147.0, 50.0, -147.0], min_margin: 0.10 }],
  },
  {
    id: 's018', act: 'Act III · The City at Dusk', tier: 'standard', frames: 72,
    scene: 'blender-city', lights: ['dusk', 'blue-hour'], lens: [35, 60],
    req: ['p002', 'p003'],
    title: 'Clock Dials Over the Cross-Street',
    summary: 'Look across the boulevard from the Conservatory terraces toward the illuminated Roman dial of the Meridian Clock Tower as dusk deepens.',
    why: 'Steady foreground-to-background framing linking two adjacent towers across a 12 m street.',
    comp: [{ label: 'the Meridian Clock dials', target: [-189.0, 39.0, -189.0], min_margin: 0.10 }],
  },

  // ACT IV: Blue Hour & Closing Wide (frames 1376..1823, 18.7 s)
  {
    id: 's019', act: 'Act IV · Blue Hour & Closing', tier: 'starter', frames: 70,
    scene: 'blender-city', lights: ['blue-hour'], lens: [35, 60],
    req: ['p013'],
    title: 'Fresnel Beacon at Blue Hour',
    summary: 'Hold a quiet maritime watch below the Harbor Lighthouse as its glowing Fresnel lens shines steadily over the dark stone breakwater.',
    why: 'Minimal gentle drift focused on the glowing lantern room.',
    comp: [{ label: 'the lighthouse Fresnel lantern', target: [-231.0, 28.5, -147.0], min_margin: 0.10 }],
  },
  {
    id: 's020', act: 'Act IV · Blue Hour & Closing', tier: 'standard', frames: 74,
    scene: 'blender-city', lights: ['blue-hour'], lens: [32, 52],
    req: ['p001', 'p013', 'p014'],
    title: 'West Avenue Nocturne',
    summary: 'Walk slowly northward along the west boulevard past the Observatory stairs toward the towering glowing lantern crown of the Beacon Spire.',
    why: 'Pedestrian-scale avenue track with subtle upward tilt toward a 76 m spire.',
    comp: [{ label: 'the Beacon Spire lantern', target: [-231.0, 62.0, -189.0], min_margin: 0.08 }],
  },
  {
    id: 's021', act: 'Act IV · Blue Hour & Closing', tier: 'showcase', frames: 78,
    scene: 'blender-city', lights: ['blue-hour'], lens: [28, 44],
    req: ['p001', 'p002', 'p003', 'p013', 'p014', 'p015'],
    title: 'District Lanterns from Above',
    summary: 'A slow high crane rising away from the six-tower block as every lantern, clock dial, and observatory slit glows like embers across the dark grid.',
    why: 'High altitude pull-back framing all six illuminated landmarks with smooth deceleration.',
    comp: [
      { label: 'the district center', target: [-189.0, 28.0, -168.0], min_margin: 0.10 },
    ],
  },
  {
    id: 's022', act: 'Act IV · Blue Hour & Closing', tier: 'starter', frames: 70,
    scene: 'orchard-street', lights: ['dusk', 'blue-hour'], lens: [38, 60],
    req: ['a026', 'a002'],
    title: 'Return to Orchard Street at Dusk',
    summary: 'Return quietly to 103 Orchard Street in cool twilight as the brownstone stoop and upper window settle into evening stillness.',
    why: 'Soft return cut establishing continuity between the tower district and the home street.',
    comp: [{ label: 'the stoop', target: [1.85, 1.05, 0.92], min_margin: 0.10 }],
  },
  {
    id: 's023', act: 'Act IV · Blue Hour & Closing', tier: 'starter', frames: 68,
    scene: 'orchard-street', lights: ['blue-hour'], lens: [40, 68],
    req: ['a003', 'a001'],
    title: 'Quiet Ironwork at Nightfall',
    summary: 'Drift gently past the Delancey corner bollards toward the shadowed silhouette of the fire-escape balcony against the indigo sky.',
    why: 'Calm evening close-medium study before the final closing wide.',
    comp: [{ label: 'the fire-escape balcony', target: [14.5, 4.5, 0.62], min_margin: 0.08 }],
  },
  {
    id: 's024', act: 'Act IV · Blue Hour & Closing', tier: 'showcase', frames: 88,
    scene: 'blender-city', lights: ['blue-hour'], lens: [30, 46],
    req: ['p001', 'p002', 'p003', 'p013', 'p014', 'p015'],
    title: 'Closing Wide in Blue Hour',
    summary: 'A serene final pull-back over the quiet blue-hour skyline as all six Blender towers stand lit against the evening horizon, holding stillness before credits.',
    why: 'Concludes the film with unhurried framing and balanced negative space over the illuminated district.',
    comp: [
      { label: 'the Beacon Spire', target: [-231.0, 42.0, -189.0], min_margin: 0.06 },
      { label: 'the Spiral Belfry', target: [-147.0, 38.0, -147.0], min_margin: 0.06 },
    ],
  },
];

const TIER_EFFORT = {
  starter: { points: 1, minutes: 12, model: 'light', label: 'light effort' },
  standard: { points: 3, minutes: 22, model: 'standard', label: 'standard effort' },
  showcase: { points: 6, minutes: 35, model: 'heavy', label: 'heavy effort' },
};

mkdirSync(ITEMS_DIR, { recursive: true });
let cursor = 0;

for (const s of STORYBOARD) {
  const frameStart = cursor;
  const frameEnd = cursor + s.frames - 1;
  cursor += s.frames;
  const eff = TIER_EFFORT[s.tier];
  const preview = SEED_IDS.has(s.id) ? `shots/stills/${s.id}.jpg` : `thumbs/slot-${s.id}.svg`;
  const motion = s.scene === 'blender-city'
    ? { min_travel_m: 4.0, max_speed_m_s: 16.0, max_accel_m_s2: 10.0, max_ang_speed_deg_s: 18.0, max_ang_accel_deg_s2: 20.0 }
    : { min_travel_m: 0.6, max_speed_m_s: 2.8, max_accel_m_s2: 3.2, max_ang_speed_deg_s: 16.0, max_ang_accel_deg_s2: 20.0 };

  const compSummary = s.comp.map((c) => `${c.label} stays inside frame`).join('; ');
  const needs = [
    `Single UTF-8 JSON file at shots/${s.id}/shot.json (<= 32 KiB, Phase 1 text-only desk format).`,
    `Scene: ${s.scene}; exact frames ${frameStart} to ${frameEnd} (${s.frames} frames, ${(s.frames / 24).toFixed(1)} s @ 24 fps).`,
    `Lens ${s.lens[0]} to ${s.lens[1]} mm; lighting preset in [${s.lights.join(', ')}].`,
    `Include placed parts [${s.req.join(', ')}]; keep camera inside scene volume with zero geometry clipping.`,
    `Calm motion: max speed ${motion.max_speed_m_s} m/s, max accel ${motion.max_accel_m_s2} m/s^2, |roll| <= 8 deg.`,
    `Composition rule: ${compSummary}.`,
  ];

  const brief = [
    `${s.act} — ${s.title}. ${s.summary}`,
    '',
    `Submit shots/${s.id}/shot.json covering frames ${frameStart} to ${frameEnd} (${s.frames} frames at 24 fps) in scene "${s.scene}" using lighting in [${s.lights.join(', ')}] and lens ${s.lens[0]} to ${s.lens[1]} mm. Reference placed parts [${s.req.join(', ')}] and keep ${compSummary}. Tone: quiet and real, with steady motion and zero trailer whip-pans. Verify locally with: node tools/desk-check/local.mjs shots/${s.id}/shot.json`,
    '',
    `Credit: your handle appears in the film's end credits roll beside shot ${s.id.toUpperCase()} (${s.title}) and on the storyboard page.`,
  ].join('\n');

  const doc = {
    item_id: s.id,
    title: s.title,
    act: s.act,
    brief,
    acceptance: `Automatic Phase 1 shot check: strict JSON <= 32 KiB, exact frame range ${frameStart}..${frameEnd} at 24 fps, valid scene '${s.scene}' and lighting preset, all referenced parts exist, camera stays inside volume without clipping obstacles or placed parts, smooth bounded velocity/acceleration, and composition rules (${compSummary}) hold on every frame.`,
    slot_path: `shots/${s.id}/shot.json`,
    slot_kind: 'file',
    check_kind: 'auto',
    points: eff.points,
    depends_on: [],
    spec: {
      tier: s.tier,
      act: s.act,
      scene: s.scene,
      frame_start: frameStart,
      frame_end: frameEnd,
      duration_frames: s.frames,
      min_frames: s.frames,
      max_frames: s.frames,
      lens_range_mm: s.lens,
      allowed_lighting: s.lights,
      required_parts: s.req,
      motion,
      composition: s.comp,
    },
    detail: {
      summary: s.summary,
      tier: s.tier,
      act: s.act,
      effort: { minutes: eff.minutes, model: eff.model, label: eff.label, why: s.why },
      frame_range: [frameStart, frameEnd],
      duration_seconds: Math.round((s.frames / 24) * 100) / 100,
      preview,
      needs,
    },
  };

  writeFileSync(join(ITEMS_DIR, `${s.id}.json`), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

console.log(`Generated ${STORYBOARD.length} storyboard tickets (${cursor} frames = ${(cursor / 24).toFixed(1)}s @ 24 fps)`);
