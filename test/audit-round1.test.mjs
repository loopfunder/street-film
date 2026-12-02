import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyShot } from '../tools/desk-check/shot-check.mjs';
import { createPresenceController } from '../src/presence.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(ROOT, 'desk/scene-manifest.json'), 'utf8'));
const specS003 = JSON.parse(readFileSync(join(ROOT, 'desk/items/s003.json'), 'utf8')).spec;

function baseShot(overrides = {}) {
  return {
    shot_id: 's003',
    title: 'Stone Window Morning Rise',
    note: 'A slow crane rising from street eye level to frame the dressed brownstone arch.',
    licence: 'CC0-1.0',
    scene: 'orchard-street',
    fps: 24,
    frame_start: 174,
    frame_end: 245,
    lens_mm: 50,
    lighting_preset: 'morning',
    placed_parts: ['a002'],
    camera_keyframes: [
      { frame: 174, position: [3.55, 4.15, 7.2], rotation_deg: [8.1, 0, 0] },
      { frame: 210, position: [3.55, 4.65, 7.2], rotation_deg: [4.1, 0, 0] },
      { frame: 245, position: [3.55, 5.15, 7.2], rotation_deg: [0.0, 0, 0] },
    ],
    ...overrides,
  };
}

describe('Independent security audit regressions (street-film)', () => {
  it('rejects 1e308 NaN-overflow yaw bypass and 1e20 infinite-loop yaw DoS immediately', () => {
    const t0 = Date.now();
    const r1 = verifyShot({
      itemId: 's003',
      spec: specS003,
      manifest,
      rawText: JSON.stringify(baseShot({
        camera_keyframes: [
          { frame: 174, position: [3.55, 4.15, 7.2], rotation_deg: [8.1, 1e308, 0] },
          { frame: 245, position: [3.55, 5.15, 7.2], rotation_deg: [0.0, 1e308, 0] },
        ],
      })),
    });
    assert.equal(r1.accepted, false);

    const r2 = verifyShot({
      itemId: 's003',
      spec: specS003,
      manifest,
      rawText: JSON.stringify(baseShot({
        camera_keyframes: [
          { frame: 174, position: [3.55, 4.15, 7.2], rotation_deg: [8.1, 0, 0] },
          { frame: 245, position: [3.55, 5.15, 7.2], rotation_deg: [0.0, 1e20, 0] },
        ],
      })),
    });
    assert.equal(r2.accepted, false);
    assert.ok(Date.now() - t0 < 500, 'huge yaw check must complete in O(1)');
  });

  it('rejects Unicode line separator \\u2028 in title or note', () => {
    const res = verifyShot({
      itemId: 's003',
      spec: specS003,
      manifest,
      rawText: JSON.stringify(baseShot({ title: 'Line\u2028Break' })),
    });
    assert.equal(res.accepted, false);
  });

  it('links createPresenceController cleanly and runs shot-check CLI + final.mjs --verify-gate', () => {
    assert.equal(typeof createPresenceController, 'function');
    const appSrc = readFileSync(join(ROOT, 'src/app.js'), 'utf8');
    assert.match(appSrc, /createPresenceController/);
    assert.doesNotMatch(appSrc, /\bcreatePresence\b/);

    const dir = mkdtempSync(join(tmpdir(), 'sf-cli-'));
    try {
      const shotText = JSON.stringify(baseShot(), null, 2);
      writeFileSync(join(dir, 'submission.json'), shotText);
      writeFileSync(join(dir, 'gate.json'), JSON.stringify({
        kind: 'add',
        path: 'shots/s003/shot.json',
        item_id: 's003',
        file: 'submission.json',
        bytes: Buffer.byteLength(shotText),
      }));
      execFileSync(process.execPath, [
        join(ROOT, 'tools/desk-check/shot-check.mjs'),
        '--gate', join(dir, 'gate.json'),
        '--specs', join(ROOT, 'desk/items'),
        '--manifest', join(ROOT, 'desk/scene-manifest.json'),
        '--out', dir,
      ]);
      const out = execFileSync(process.execPath, [
        join(ROOT, 'tools/desk-check/final.mjs'),
        '--out', dir,
        '--stage', 'shot-check',
        '--verify-gate',
      ], { encoding: 'utf8' });
      assert.match(out, /ACCEPTED: s003/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
