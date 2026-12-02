// Pure-Node deterministic verifier for Phase 1 film shots (shots/<id>/shot.json).
// Checks schema, frame range, camera volume containment, obstacle/part clearance,
// part references, lighting preset, lens bounds, smooth motion (bounded speed & acceleration),
// and ticket composition rules (exact pinhole camera projection at every frame).
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { decodeUtf8, finish, isMainModule, ITEM_ID_RE, readBaseJson, readBoundedFile, safeText } from './lib/common.mjs';
import { parseStrictJson } from './lib/strict-json.mjs';

export const STAGE = 'shot-check';
export const MAX_SHOT_BYTES = 32768;
export const ALLOWED_LICENCES = new Set(['CC0-1.0', 'CC-BY-4.0']);

const SHOT_KEYS = new Set([
  'shot_id',
  'title',
  'note',
  'licence',
  'scene',
  'fps',
  'frame_start',
  'frame_end',
  'lens_mm',
  'lighting_preset',
  'placed_parts',
  'camera_keyframes',
]);
const KF_KEYS = new Set(['frame', 'position', 'rotation_deg']);
const DISALLOWED_TEXT_RE = /[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/;

function isFiniteVec3(v) {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function checkText(name, value, minLen, maxLen) {
  if (typeof value !== 'string') throw new Error(`${name} is missing (needs ${minLen} to ${maxLen} characters)`);
  if (DISALLOWED_TEXT_RE.test(value)) throw new Error(`${name} contains disallowed control, bidi, or zero-width characters`);
  const t = value.trim();
  if (t.length < minLen || t.length > maxLen) {
    throw new Error(`${name} length ${t.length}, needs ${minLen} to ${maxLen} single-line characters`);
  }
  return t;
}

// Smooth cubic Catmull-Rom interpolation with clamped endpoint tangents (shared convention with render_film.py).
function catmullRom1D(p0, p1, p2, p3, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * u +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * u3
  );
}

// Unwrap angles in O(1) so interpolation takes the shortest angular path without 360-degree jumps.
function unwrapAngles(kfs) {
  const out = [];
  for (let i = 0; i < kfs.length; i++) {
    const cur = [...kfs[i].rotation_deg];
    if (i > 0) {
      for (let k = 0; k < 3; k++) {
        const prev = out[i - 1][k];
        const delta = (((cur[k] - prev + 180) % 360) + 360) % 360 - 180;
        cur[k] = prev + delta;
      }
    }
    out.push(cur);
  }
  return out;
}

export function sampleCameraPath(keyframes, frameStart, frameEnd) {
  const unwrapped = unwrapAngles(keyframes);
  const frames = [];
  const n = keyframes.length;
  for (let f = frameStart; f <= frameEnd; f++) {
    let seg = 0;
    while (seg < n - 2 && f > keyframes[seg + 1].frame) seg++;
    const f1 = keyframes[seg].frame;
    const f2 = keyframes[seg + 1].frame;
    const u = f2 === f1 ? 0 : Math.max(0, Math.min(1, (f - f1) / (f2 - f1)));
    const i0 = Math.max(0, seg - 1);
    const i1 = seg;
    const i2 = seg + 1;
    const i3 = Math.min(n - 1, seg + 2);

    const pos = [0, 0, 0];
    const rot = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      pos[k] = catmullRom1D(
        keyframes[i0].position[k],
        keyframes[i1].position[k],
        keyframes[i2].position[k],
        keyframes[i3].position[k],
        u,
      );
      rot[k] = catmullRom1D(
        unwrapped[i0][k],
        unwrapped[i1][k],
        unwrapped[i2][k],
        unwrapped[i3][k],
        u,
      );
    }
    frames.push({ frame: f, position: pos, rotation_deg: rot });
  }
  return frames;
}

// Camera basis in glTF Y-up world coordinates:
// rotation_deg = [pitch, yaw, roll].
// At [0, 0, 0], camera looks along -Z, right is +X, up is +Y.
// Intrinsic YXZ Euler rotation: R = R_y(yaw) * R_x(pitch) * R_z(roll).
export function cameraBasis(rotationDeg) {
  const pitch = (rotationDeg[0] * Math.PI) / 180;
  const yaw = (rotationDeg[1] * Math.PI) / 180;
  const roll = (rotationDeg[2] * Math.PI) / 180;

  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);

  // Columns of R = Ry * Rx * Rz are camera local X (right), Y (up), Z (back = -forward)
  const right = [
    cy * cr + sy * sp * sr,
    cp * sr,
    -sy * cr + cy * sp * sr,
  ];
  const up = [
    -cy * sr + sy * sp * cr,
    cp * cr,
    sy * sr + cy * sp * cr,
  ];
  const back = [
    sy * cp,
    -sp,
    cy * cp,
  ];
  return { right, up, back };
}

export function projectPoint(worldPt, camPos, camRotDeg, lensMm, sensorWidthMm = 36.0, aspect = 16 / 9) {
  const { right, up, back } = cameraBasis(camRotDeg);
  const dx = worldPt[0] - camPos[0];
  const dy = worldPt[1] - camPos[1];
  const dz = worldPt[2] - camPos[2];

  const cx = dx * right[0] + dy * right[1] + dz * right[2];
  const cy = dx * up[0] + dy * up[1] + dz * up[2];
  const cz = dx * back[0] + dy * back[1] + dz * back[2]; // forward is -cz

  const depth = -cz;
  if (!(depth > 0.1) || !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(depth)) {
    return { inFront: false, depth: Number.isFinite(depth) ? depth : -Infinity, ndcX: Infinity, ndcY: Infinity };
  }
  const halfW = (sensorWidthMm * 0.5) / lensMm;
  const halfH = halfW / aspect;
  const ndcX = cx / (depth * halfW);
  const ndcY = cy / (depth * halfH);
  if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) {
    return { inFront: false, depth, ndcX: Infinity, ndcY: Infinity };
  }
  return {
    inFront: true,
    depth,
    ndcX,
    ndcY,
  };
}

function pointToBoxDistance(pt, box) {
  let sq = 0;
  for (let k = 0; k < 3; k++) {
    const v = pt[k];
    if (v < box.min[k]) sq += (box.min[k] - v) ** 2;
    else if (v > box.max[k]) sq += (v - box.max[k]) ** 2;
  }
  return Math.sqrt(sq);
}

export function verifyShot({ itemId, rawText, spec, manifest }) {
  const fail = (reason) => ({ stage: STAGE, item_id: itemId, accepted: false, reason });

  if (typeof rawText !== 'string' || !rawText.length) {
    return fail('shot.json is empty');
  }
  const bytes = Buffer.byteLength(rawText, 'utf8');
  if (bytes > MAX_SHOT_BYTES) {
    return fail(`shot.json is ${bytes} bytes, maximum allowed is ${MAX_SHOT_BYTES} bytes`);
  }

  let doc;
  try {
    doc = parseStrictJson(rawText, { maxDepth: 8, unsignedIntegers: false });
  } catch (err) {
    return fail(`shot.json is not valid JSON (${err.message})`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return fail('shot.json must be a JSON object');
  }
  for (const k of Object.keys(doc)) {
    if (!SHOT_KEYS.has(k)) {
      return fail(`shot.json has unknown key '${k}'`);
    }
  }

  if (doc.shot_id !== itemId) {
    return fail(`shot_id '${doc.shot_id ?? 'missing'}' does not match slot '${itemId}'`);
  }

  let title, note;
  try {
    title = checkText('title', doc.title, 3, 100);
    note = checkText('note', doc.note, 10, 240);
  } catch (err) {
    return fail(err.message);
  }

  if (typeof doc.licence !== 'string' || !ALLOWED_LICENCES.has(doc.licence)) {
    return fail(`licence '${doc.licence ?? 'missing'}' is not allowed (needed CC0-1.0 or CC-BY-4.0)`);
  }

  // Scene & manifest lookup
  const sceneName = doc.scene;
  if (sceneName !== spec.scene) {
    return fail(`scene '${sceneName ?? 'missing'}' does not match ticket scene '${spec.scene}'`);
  }
  const sceneCfg = manifest?.scenes?.[sceneName];
  if (!sceneCfg) {
    return fail(`unknown scene '${sceneName}' in scene manifest`);
  }

  // Frame timing & duration
  const fps = manifest.fps ?? 24;
  if (doc.fps !== fps) {
    return fail(`fps is ${doc.fps}, film requires exactly ${fps} fps`);
  }
  if (!Number.isInteger(doc.frame_start) || !Number.isInteger(doc.frame_end) || doc.frame_end <= doc.frame_start) {
    return fail('frame_start and frame_end must be integers with frame_end > frame_start');
  }
  if (doc.frame_start !== spec.frame_start) {
    return fail(`frame_start is ${doc.frame_start}, ticket requires ${spec.frame_start}`);
  }
  const durationFrames = doc.frame_end - doc.frame_start + 1;
  const minFrames = spec.min_frames ?? spec.duration_frames;
  const maxFrames = spec.max_frames ?? spec.duration_frames;
  if (durationFrames < minFrames || durationFrames > maxFrames) {
    return fail(`shot length is ${durationFrames} frames, ticket requires ${minFrames} to ${maxFrames} frames`);
  }

  // Lens bounds
  if (typeof doc.lens_mm !== 'number' || !Number.isFinite(doc.lens_mm)) {
    return fail('lens_mm must be a finite number');
  }
  const [minLens, maxLens] = spec.lens_range_mm ?? [24, 85];
  if (doc.lens_mm < minLens || doc.lens_mm > maxLens) {
    return fail(`lens_mm is ${doc.lens_mm} mm, ticket allows ${minLens} to ${maxLens} mm`);
  }

  // Lighting preset
  const allowedGlobalLights = new Set(manifest.lighting_presets ?? []);
  const allowedTicketLights = new Set(spec.allowed_lighting ?? [...allowedGlobalLights]);
  if (typeof doc.lighting_preset !== 'string' || !allowedGlobalLights.has(doc.lighting_preset)) {
    return fail(`lighting_preset '${doc.lighting_preset ?? 'missing'}' is not a recognized preset`);
  }
  if (!allowedTicketLights.has(doc.lighting_preset)) {
    return fail(`lighting_preset '${doc.lighting_preset}' does not fit this ticket's time of day (allowed: ${[...allowedTicketLights].join(', ')})`);
  }

  // Placed parts check
  if (!Array.isArray(doc.placed_parts) || doc.placed_parts.length === 0) {
    return fail('placed_parts must be a non-empty array of part IDs');
  }
  const seenParts = new Set();
  for (const pid of doc.placed_parts) {
    if (typeof pid !== 'string' || !sceneCfg.parts?.[pid]) {
      return fail(`placed_parts references unknown part '${pid}' in scene '${sceneName}'`);
    }
    if (seenParts.has(pid)) {
      return fail(`placed_parts lists '${pid}' more than once`);
    }
    seenParts.add(pid);
  }
  for (const req of spec.required_parts ?? []) {
    if (!seenParts.has(req)) {
      return fail(`placed_parts is missing required ticket part '${req}'`);
    }
  }

  // Keyframes schema
  if (!Array.isArray(doc.camera_keyframes) || doc.camera_keyframes.length < 2 || doc.camera_keyframes.length > 24) {
    return fail(`found ${doc.camera_keyframes?.length ?? 0} camera keyframes, needs 2 to 24`);
  }
  for (let i = 0; i < doc.camera_keyframes.length; i++) {
    const kf = doc.camera_keyframes[i];
    if (!kf || typeof kf !== 'object' || Array.isArray(kf)) {
      return fail(`camera_keyframes[${i}] must be an object`);
    }
    for (const k of Object.keys(kf)) {
      if (!KF_KEYS.has(k)) return fail(`camera_keyframes[${i}] has unknown key '${k}'`);
    }
    if (!Number.isInteger(kf.frame)) return fail(`camera_keyframes[${i}].frame must be an integer`);
    if (i > 0 && kf.frame <= doc.camera_keyframes[i - 1].frame) {
      return fail(`camera_keyframes must have strictly increasing frames (index ${i})`);
    }
    if (!isFiniteVec3(kf.position)) return fail(`camera_keyframes[${i}].position must be [x, y, z] finite numbers`);
    if (!isFiniteVec3(kf.rotation_deg)) return fail(`camera_keyframes[${i}].rotation_deg must be [pitch, yaw, roll] finite numbers`);
    if (!(Math.abs(kf.rotation_deg[0]) <= 75)) {
      return fail(`camera_keyframes[${i}] pitch ${kf.rotation_deg[0]} deg exceeds +/-75 deg limit`);
    }
    if (!(Math.abs(kf.rotation_deg[1]) <= 360)) {
      return fail(`camera_keyframes[${i}] yaw ${kf.rotation_deg[1]} deg exceeds +/-360 deg limit`);
    }
    if (!(Math.abs(kf.rotation_deg[2]) <= 8)) {
      return fail(`camera_keyframes[${i}] roll ${kf.rotation_deg[2]} deg exceeds +/-8 deg calm-horizon limit`);
    }
  }
  if (doc.camera_keyframes[0].frame !== doc.frame_start || doc.camera_keyframes[doc.camera_keyframes.length - 1].frame !== doc.frame_end) {
    return fail(`camera_keyframes must start at frame ${doc.frame_start} and end at frame ${doc.frame_end}`);
  }

  // Evaluate dense camera trajectory at every integer frame
  const samples = sampleCameraPath(doc.camera_keyframes, doc.frame_start, doc.frame_end);
  const vol = spec.camera_volume ?? sceneCfg.camera_volume;
  const clearance = spec.clearance_m ?? sceneCfg.clearance_m ?? 0.45;
  const obstacles = [
    ...(sceneCfg.static_obstacles ?? []),
    ...doc.placed_parts.map((pid) => ({ name: `part-${pid}`, ...sceneCfg.parts[pid].bounds })),
  ];

  // Volume, orientation & collision checks at every frame (fail closed on NaN)
  for (const s of samples) {
    if (!isFiniteVec3(s.position) || !isFiniteVec3(s.rotation_deg)) {
      return fail(`frame ${s.frame} camera interpolation produced non-finite coordinates`);
    }
    if (!(Math.abs(s.rotation_deg[0]) <= 75)) {
      return fail(`frame ${s.frame} interpolated pitch ${s.rotation_deg[0].toFixed(2)} deg exceeds +/-75 deg limit`);
    }
    if (!(Math.abs(s.rotation_deg[2]) <= 8)) {
      return fail(`frame ${s.frame} interpolated roll ${s.rotation_deg[2].toFixed(2)} deg exceeds +/-8 deg calm-horizon limit`);
    }
    for (let k = 0; k < 3; k++) {
      const axis = ['X', 'Y', 'Z'][k];
      if (!(s.position[k] >= vol.min[k] && s.position[k] <= vol.max[k])) {
        return fail(
          `frame ${s.frame} camera leaves allowed ${sceneName} volume on ${axis}: found ${s.position[k].toFixed(2)} m, allowed [${vol.min[k]}, ${vol.max[k]}] m`,
        );
      }
    }
    for (const obs of obstacles) {
      const d = pointToBoxDistance(s.position, obs);
      if (!(d >= clearance)) {
        return fail(
          `frame ${s.frame} camera clips or comes within ${d.toFixed(2)} m of '${obs.name}' (needs at least ${clearance.toFixed(2)} m clearance)`,
        );
      }
    }
  }

  // Motion smoothness: bounded velocity & bounded acceleration (quiet cinematic camera)
  const dt = 1 / fps;
  const maxSpeed = spec.motion?.max_speed_m_s ?? (sceneName === 'blender-city' ? 18.0 : 3.5);
  const maxAccel = spec.motion?.max_accel_m_s2 ?? (sceneName === 'blender-city' ? 12.0 : 4.0);
  const maxAngSpeed = spec.motion?.max_ang_speed_deg_s ?? 24.0;
  const maxAngAccel = spec.motion?.max_ang_accel_deg_s2 ?? 28.0;

  let peakSpeed = 0;
  let peakAccel = 0;
  let peakAngSpeed = 0;
  let peakAngAccel = 0;
  let totalTravel = 0;

  const vels = [];
  const angVels = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const vx = (b.position[0] - a.position[0]) / dt;
    const vy = (b.position[1] - a.position[1]) / dt;
    const vz = (b.position[2] - a.position[2]) / dt;
    const spd = Math.hypot(vx, vy, vz);
    totalTravel += spd * dt;
    if (spd > peakSpeed) peakSpeed = spd;
    if (!(spd <= maxSpeed)) {
      return fail(`frame ${b.frame} camera speed ${spd.toFixed(2)} m/s exceeds calm-motion cap ${maxSpeed.toFixed(2)} m/s`);
    }
    vels.push([vx, vy, vz]);

    const wx = (b.rotation_deg[0] - a.rotation_deg[0]) / dt;
    const wy = (b.rotation_deg[1] - a.rotation_deg[1]) / dt;
    const wz = (b.rotation_deg[2] - a.rotation_deg[2]) / dt;
    const angSpd = Math.hypot(wx, wy, wz);
    if (angSpd > peakAngSpeed) peakAngSpeed = angSpd;
    if (!(angSpd <= maxAngSpeed)) {
      return fail(`frame ${b.frame} camera angular speed ${angSpd.toFixed(2)} deg/s exceeds cap ${maxAngSpeed.toFixed(2)} deg/s`);
    }
    angVels.push([wx, wy, wz]);
  }

  for (let i = 1; i < vels.length; i++) {
    const ax = (vels[i][0] - vels[i - 1][0]) / dt;
    const ay = (vels[i][1] - vels[i - 1][1]) / dt;
    const az = (vels[i][2] - vels[i - 1][2]) / dt;
    const acc = Math.hypot(ax, ay, az);
    if (acc > peakAccel) peakAccel = acc;
    if (!(acc <= maxAccel)) {
      return fail(`frame ${samples[i + 1].frame} linear acceleration ${acc.toFixed(2)} m/s^2 exceeds smooth-motion cap ${maxAccel.toFixed(2)} m/s^2`);
    }

    const alx = (angVels[i][0] - angVels[i - 1][0]) / dt;
    const aly = (angVels[i][1] - angVels[i - 1][1]) / dt;
    const alz = (angVels[i][2] - angVels[i - 1][2]) / dt;
    const angAcc = Math.hypot(alx, aly, alz);
    if (angAcc > peakAngAccel) peakAngAccel = angAcc;
    if (!(angAcc <= maxAngAccel)) {
      return fail(`frame ${samples[i + 1].frame} angular acceleration ${angAcc.toFixed(2)} deg/s^2 exceeds smooth-motion cap ${maxAngAccel.toFixed(2)} deg/s^2`);
    }
  }

  const minTravel = spec.motion?.min_travel_m ?? 0.3;
  if (!(totalTravel >= minTravel)) {
    return fail(`camera moved ${totalTravel.toFixed(2)} m total, this shot requires subtle motion of at least ${minTravel.toFixed(2)} m`);
  }

  // Composition rules: keep specified targets inside frame across the required span
  const sensorW = manifest.sensor_width_mm ?? 36.0;
  const aspect = manifest.aspect_ratio ?? (16 / 9);
  for (const rule of spec.composition ?? []) {
    const margin = rule.min_margin ?? 0.05;
    const limit = 1.0 - margin;
    const spanStart = rule.frame_start ?? doc.frame_start;
    const spanEnd = rule.frame_end ?? doc.frame_end;
    for (const s of samples) {
      if (s.frame < spanStart || s.frame > spanEnd) continue;
      const p = projectPoint(rule.target, s.position, s.rotation_deg, doc.lens_mm, sensorW, aspect);
      if (!p.inFront || !(Math.abs(p.ndcX) <= limit && Math.abs(p.ndcY) <= limit)) {
        return fail(
          `composition rule failed on frame ${s.frame}: '${rule.label}' left frame (ndc [${p.ndcX.toFixed(2)}, ${p.ndcY.toFixed(2)}], allowed +/-${limit.toFixed(2)})`,
        );
      }
    }
  }

  return {
    stage: STAGE,
    item_id: itemId,
    accepted: true,
    summary: `${itemId}: ${sceneName}, ${durationFrames} frames (${(durationFrames / fps).toFixed(1)}s), ${doc.lens_mm}mm, ${doc.lighting_preset}, travel ${totalTravel.toFixed(2)}m, max accel ${peakAccel.toFixed(2)} m/s^2`,
    meta: { title, note, licence: doc.licence },
    stats: {
      scene: sceneName,
      frame_start: doc.frame_start,
      frame_end: doc.frame_end,
      duration_frames: durationFrames,
      duration_seconds: Math.round((durationFrames / fps) * 100) / 100,
      lens_mm: doc.lens_mm,
      lighting_preset: doc.lighting_preset,
      placed_parts: doc.placed_parts,
      keyframes: doc.camera_keyframes.length,
      travel_m: Math.round(totalTravel * 100) / 100,
      peak_speed_m_s: Math.round(peakSpeed * 100) / 100,
      peak_accel_m_s2: Math.round(peakAccel * 100) / 100,
      peak_ang_speed_deg_s: Math.round(peakAngSpeed * 100) / 100,
      peak_ang_accel_deg_s2: Math.round(peakAngAccel * 100) / 100,
      bytes,
    },
  };
}

function main() {
  let out;
  try {
    const { values } = parseArgs({
      options: {
        gate: { type: 'string' },
        specs: { type: 'string' },
        manifest: { type: 'string' },
        out: { type: 'string' },
      },
    });
    out = values.out;
    if (!values.gate || !values.specs || !values.manifest || !out) {
      throw new Error('shot-check requires --gate, --specs, --manifest and --out');
    }
    const gate = readBaseJson(values.gate, { unsignedIntegers: false });
    if (!gate || typeof gate.item_id !== 'string' || !ITEM_ID_RE.test(gate.item_id)) {
      throw new Error('invalid gate receipt');
    }
    if (gate.kind === 'remove') {
      return finish(out, {
        stage: STAGE,
        item_id: gate.item_id,
        accepted: true,
        summary: `removal of ${gate.item_id} accepted`,
      });
    }
    if (gate.kind !== 'add' || typeof gate.file !== 'string' || !gate.file) {
      throw new Error('invalid gate submission receipt');
    }
    const rawBuf = readBoundedFile(join(dirname(values.gate), gate.file), MAX_SHOT_BYTES, { nonExecutable: true });
    const decoded = decodeUtf8(rawBuf);
    if (decoded.reason) throw new Error(decoded.reason);
    const item = readBaseJson(join(values.specs, `${gate.item_id}.json`), { unsignedIntegers: false });
    const manifest = readBaseJson(values.manifest, { unsignedIntegers: false });
    const res = verifyShot({
      itemId: gate.item_id,
      rawText: decoded.text,
      spec: item.spec,
      manifest,
    });
    return finish(out, res);
  } catch (error) {
    return finish(out, {
      stage: STAGE,
      item_id: 'unknown',
      accepted: false,
      reason: safeText(error.message),
    });
  }
}

if (isMainModule(import.meta)) process.exitCode = main();
