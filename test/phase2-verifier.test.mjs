import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compareRgbBuffers, selectSampledFrames } from '../tools/phase2/verify-frames.mjs';

function makeSyntheticSceneRgb(width, height, { shiftX = 0, bright = 1.0, noiseAmp = 0, banner = false } = {}) {
  const buf = new Uint8Array(width * height * 3);
  let rng = 1234567;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 0xffffffff) - 0.5;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = x + shiftX;
      // Sky gradient + warm architectural facade silhouette with windows
      let r = 90 + (y / height) * 90;
      let g = 110 + (y / height) * 70;
      let b = 155 - (y / height) * 40;
      if (y > height * 0.45 && sx > width * 0.22 && sx < width * 0.78) {
        r = 165 + ((sx % 24) < 3 ? -35 : 0);
        g = 135 + ((y % 18) < 2 ? -25 : 0);
        b = 110;
        if ((sx % 32) > 10 && (sx % 32) < 22 && (y % 28) > 8 && (y % 28) < 22) {
          r = 240; g = 210; b = 135; // lit window
        }
      }
      if (banner && y > 16 && y < 60 && x > 20 && x < 160) {
        r = 250; g = 30; b = 30; // injected red spam banner
      }
      const n = noiseAmp ? nextRand() * noiseAmp : 0;
      const o = (y * width + x) * 3;
      buf[o] = Math.max(0, Math.min(255, Math.round(r * bright + n)));
      buf[o + 1] = Math.max(0, Math.min(255, Math.round(g * bright + n)));
      buf[o + 2] = Math.max(0, Math.min(255, Math.round(b * bright + n)));
    }
  }
  return buf;
}

describe('Phase 2 low-resolution frame verifier (tools/phase2/verify-frames.mjs)', () => {
  const W = 320, H = 180;
  const ref = makeSyntheticSceneRgb(W, H);

  it('deterministically samples stratified frames from a submission digest', () => {
    const names = Array.from({ length: 96 }, (_, i) => `frame_${String(i).padStart(5, '0')}.jpg`);
    const s1 = selectSampledFrames(names, 3, 'deadbeef01');
    const s2 = selectSampledFrames(names, 3, 'deadbeef01');
    const s3 = selectSampledFrames(names, 3, 'cafebabe02');
    assert.deepEqual(s1, s2);
    assert.equal(s1.length, 3);
    assert.notDeepEqual(s1, s3);
  });

  it('accepts a genuine cross-device render with realistic Monte Carlo noise variance', () => {
    const sub = makeSyntheticSceneRgb(W, H, { bright: 1.02, noiseAmp: 12 });
    const res = compareRgbBuffers(sub, ref, W, H);
    assert.equal(res.accepted, true, `unexpected reject: ${res.reason}`);
    assert.ok(res.metrics.ssim > 0.82);
    assert.ok(res.metrics.psnr_db > 25);
  });

  it('rejects a blank / black frame substitution', () => {
    const blank = new Uint8Array(W * H * 3);
    const res = compareRgbBuffers(blank, ref, W, H);
    assert.equal(res.accepted, false);
    assert.match(res.reason, /SSIM|MAE|PSNR/i);
  });

  it('rejects a shifted / wrong-camera render', () => {
    const shifted = makeSyntheticSceneRgb(W, H, { shiftX: 48 });
    const res = compareRgbBuffers(shifted, ref, W, H);
    assert.equal(res.accepted, false);
    assert.match(res.reason, /SSIM|PSNR/i);
  });

  it('rejects a tampered frame with a localized injected watermark/banner via worst-tile SSIM', () => {
    const tampered = makeSyntheticSceneRgb(W, H, { banner: true });
    const res = compareRgbBuffers(tampered, ref, W, H);
    assert.equal(res.accepted, false);
    assert.match(res.reason, /worst 32x32 tile SSIM/i);
  });
});
