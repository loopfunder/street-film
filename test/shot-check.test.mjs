import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyShot } from '../tools/desk-check/shot-check.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(ROOT, 'desk/scene-manifest.json'), 'utf8'));
const SEEDS = ['s001', 's002', 's004', 's013', 's015', 's024'];

function loadSeed(id) {
  return {
    rawText: readFileSync(join(ROOT, 'shots', id, 'shot.json'), 'utf8'),
    spec: JSON.parse(readFileSync(join(ROOT, 'desk/items', `${id}.json`), 'utf8')).spec,
  };
}

describe('Phase 1 deterministic shot verifier (shot-check.mjs)', () => {
  it('accepts all six seed shots across both Orchard Street and Blender City', () => {
    for (const id of SEEDS) {
      const { rawText, spec } = loadSeed(id);
      const res = verifyShot({ itemId: id, rawText, spec, manifest });
      assert.equal(res.accepted, true, `${id} rejected: ${res.reason}`);
    }
  });

  it('rejects wrong frame range or duration', () => {
    const { rawText, spec } = loadSeed('s002');
    const doc = JSON.parse(rawText);
    doc.frame_end -= 10;
    doc.camera_keyframes[doc.camera_keyframes.length - 1].frame = doc.frame_end;
    const res = verifyShot({ itemId: 's002', rawText: JSON.stringify(doc), spec, manifest });
    assert.equal(res.accepted, false);
    assert.match(res.reason, /shot length/i);
  });

  it('rejects camera leaving the allowed street volume', () => {
    const { rawText, spec } = loadSeed('s002');
    const doc = JSON.parse(rawText);
    doc.camera_keyframes[1].position = [1.0, 22.0, 5.5];
    const res = verifyShot({ itemId: 's002', rawText: JSON.stringify(doc), spec, manifest });
    assert.equal(res.accepted, false);
    assert.match(res.reason, /leaves allowed orchard-street volume/i);
  });

  it('rejects camera clipping through placed geometry', () => {
    const { rawText, spec } = loadSeed('s002');
    const doc = JSON.parse(rawText);
    // Stoop a026 center is [1.85, 1.05, 0.92]
    doc.camera_keyframes[2].position = [1.85, 1.1, 1.0];
    const res = verifyShot({ itemId: 's002', rawText: JSON.stringify(doc), spec, manifest });
    assert.equal(res.accepted, false);
    assert.match(res.reason, /clips or comes within/i);
  });

  it('rejects referencing a non-existent part or missing a required ticket part', () => {
    const { rawText, spec } = loadSeed('s002');
    const d1 = JSON.parse(rawText);
    d1.placed_parts.push('a999');
    assert.equal(verifyShot({ itemId: 's002', rawText: JSON.stringify(d1), spec, manifest }).accepted, false);

    const d2 = JSON.parse(rawText);
    d2.placed_parts = ['a002']; // drops required a026 stoop
    assert.equal(verifyShot({ itemId: 's002', rawText: JSON.stringify(d2), spec, manifest }).accepted, false);
  });

  it('rejects abrupt whip-pan or teleport acceleration spikes', () => {
    const { rawText, spec } = loadSeed('s002');
    const doc = JSON.parse(rawText);
    doc.camera_keyframes = [
      { frame: doc.frame_start, position: [0.0, 1.5, 5.5], rotation_deg: [-5, -18, 0] },
      { frame: doc.frame_start + 3, position: [4.5, 1.5, 5.5], rotation_deg: [-5, 30, 0] },
      { frame: doc.frame_end, position: [4.6, 1.5, 5.5], rotation_deg: [-5, 30, 0] },
    ];
    const res = verifyShot({ itemId: 's002', rawText: JSON.stringify(doc), spec, manifest });
    assert.equal(res.accepted, false);
    assert.match(res.reason, /speed|acceleration/i);
  });

  it('rejects camera aimed away so the ticket composition rule fails (stoop leaves frame)', () => {
    const { rawText, spec } = loadSeed('s002');
    const doc = JSON.parse(rawText);
    for (const kf of doc.camera_keyframes) {
      kf.rotation_deg = [0, 145, 0]; // facing away from the stoop
    }
    const res = verifyShot({ itemId: 's002', rawText: JSON.stringify(doc), spec, manifest });
    assert.equal(res.accepted, false);
    assert.match(res.reason, /composition rule failed.*the stoop/i);
  });

  it('rejects duplicate JSON keys and disallowed lighting preset for the shot act', () => {
    const { rawText, spec } = loadSeed('s002');
    const dup = '{"shot_id":"s002","shot_id":"s002"}';
    assert.equal(verifyShot({ itemId: 's002', rawText: dup, spec, manifest }).accepted, false);

    const doc = JSON.parse(rawText);
    doc.lighting_preset = 'blue-hour'; // s002 only allows dawn / morning
    const res = verifyShot({ itemId: 's002', rawText: JSON.stringify(doc), spec, manifest });
    assert.equal(res.accepted, false);
    assert.match(res.reason, /time of day/i);
  });
});
