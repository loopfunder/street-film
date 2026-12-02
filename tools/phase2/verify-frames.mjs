// Phase 2 local frame verifier: deterministically samples K frames from a submission,
// decodes raw RGB pixels at low resolution (320x180) via ffmpeg, and verifies MAE, PSNR,
// global SSIM, worst-tile SSIM (local tampering defense), and luminance histogram correlation.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { isMainModule } from '../desk-check/lib/common.mjs';

export const DEFAULT_WIDTH = 320;
export const DEFAULT_HEIGHT = 180;
export const DEFAULT_THRESHOLDS = Object.freeze({
  maxMae: 0.085,
  minPsnrDb: 18.0,
  minSsim: 0.78,
  minWorstTileSsim: 0.50,
  minHistCorr: 0.85,
});

export function decodeFrameRgb(imagePath, width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT) {
  if (!existsSync(imagePath)) {
    throw new Error(`frame file does not exist: ${imagePath}`);
  }
  const buf = execFileSync(
    'ffmpeg',
    [
      '-v', 'error',
      '-i', imagePath,
      '-vf', `scale=${width}:${height}:flags=area`,
      '-f', 'rawvideo',
      '-pix_fmt', 'rgb24',
      '-frames:v', '1',
      'pipe:1',
    ],
    { maxBuffer: width * height * 3 + 65536 },
  );
  const expected = width * height * 3;
  if (buf.length !== expected) {
    throw new Error(`decoded ${buf.length} RGB bytes from ${imagePath}, expected ${expected}`);
  }
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

export function rgbToLuma(rgb, width, height) {
  const n = width * height;
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    y[i] = (0.2126 * rgb[o] + 0.7152 * rgb[o + 1] + 0.0722 * rgb[o + 2]) / 255.0;
  }
  return y;
}

function blockSsim(yA, yB, width, x0, y0, bw, bh) {
  const c1 = 0.01 * 0.01;
  const c2 = 0.03 * 0.03;
  const n = bw * bh;
  let muA = 0, muB = 0;
  for (let dy = 0; dy < bh; dy++) {
    const row = (y0 + dy) * width + x0;
    for (let dx = 0; dx < bw; dx++) {
      muA += yA[row + dx];
      muB += yB[row + dx];
    }
  }
  muA /= n;
  muB /= n;
  let varA = 0, varB = 0, cov = 0;
  for (let dy = 0; dy < bh; dy++) {
    const row = (y0 + dy) * width + x0;
    for (let dx = 0; dx < bw; dx++) {
      const da = yA[row + dx] - muA;
      const db = yB[row + dx] - muB;
      varA += da * da;
      varB += db * db;
      cov += da * db;
    }
  }
  varA /= n;
  varB /= n;
  cov /= n;
  return ((2 * muA * muB + c1) * (2 * cov + c2)) / ((muA * muA + muB * muB + c1) * (varA + varB + c2));
}

function histCorrelation(yA, yB, bins = 32) {
  const hA = new Float64Array(bins);
  const hB = new Float64Array(bins);
  for (let i = 0; i < yA.length; i++) {
    const bA = Math.min(bins - 1, Math.max(0, Math.floor(yA[i] * bins)));
    const bB = Math.min(bins - 1, Math.max(0, Math.floor(yB[i] * bins)));
    hA[bA] += 1;
    hB[bB] += 1;
  }
  let meanA = 0, meanB = 0;
  for (let i = 0; i < bins; i++) { meanA += hA[i]; meanB += hB[i]; }
  meanA /= bins;
  meanB /= bins;
  let num = 0, denA = 0, denB = 0;
  for (let i = 0; i < bins; i++) {
    const da = hA[i] - meanA;
    const db = hB[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  if (denA < 1e-12 || denB < 1e-12) return denA === denB ? 1.0 : 0.0;
  return num / Math.sqrt(denA * denB);
}

export function compareRgbBuffers(rgbA, rgbB, width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT, thresholds = DEFAULT_THRESHOLDS) {
  const nBytes = width * height * 3;
  if (rgbA.length !== nBytes || rgbB.length !== nBytes) {
    throw new Error(`RGB buffer size mismatch (expected ${nBytes} bytes)`);
  }
  let absSum = 0;
  let sqSum = 0;
  for (let i = 0; i < nBytes; i++) {
    const d = (rgbA[i] - rgbB[i]) / 255.0;
    absSum += Math.abs(d);
    sqSum += d * d;
  }
  const mae = absSum / nBytes;
  const mse = sqSum / nBytes;
  const psnrDb = mse < 1e-12 ? 99.0 : 10 * Math.log10(1.0 / mse);

  const yA = rgbToLuma(rgbA, width, height);
  const yB = rgbToLuma(rgbB, width, height);

  // Global 8x8 windowed SSIM
  let ssimSum = 0;
  let ssimCount = 0;
  for (let y = 0; y + 8 <= height; y += 8) {
    for (let x = 0; x + 8 <= width; x += 8) {
      ssimSum += blockSsim(yA, yB, width, x, y, 8, 8);
      ssimCount += 1;
    }
  }
  const ssim = ssimSum / Math.max(1, ssimCount);

  // Worst 32x32 macro-tile SSIM (catches localized logo/banner/splice tampering)
  let worstTileSsim = 1.0;
  for (let y = 0; y + 32 <= height; y += 32) {
    for (let x = 0; x + 32 <= width; x += 32) {
      const s = blockSsim(yA, yB, width, x, y, 32, 32);
      if (s < worstTileSsim) worstTileSsim = s;
    }
  }

  const histCorr = histCorrelation(yA, yB);
  const t = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const reasons = [];
  if (mae > t.maxMae) reasons.push(`MAE ${mae.toFixed(4)} exceeds ceiling ${t.maxMae}`);
  if (psnrDb < t.minPsnrDb) reasons.push(`PSNR ${psnrDb.toFixed(2)} dB below floor ${t.minPsnrDb} dB`);
  if (ssim < t.minSsim) reasons.push(`SSIM ${ssim.toFixed(4)} below floor ${t.minSsim}`);
  if (worstTileSsim < t.minWorstTileSsim) reasons.push(`worst 32x32 tile SSIM ${worstTileSsim.toFixed(4)} below floor ${t.minWorstTileSsim}`);
  if (histCorr < t.minHistCorr) reasons.push(`luma histogram correlation ${histCorr.toFixed(4)} below floor ${t.minHistCorr}`);

  return {
    accepted: reasons.length === 0,
    reason: reasons.length ? reasons.join('; ') : null,
    metrics: {
      mae: Math.round(mae * 10000) / 10000,
      psnr_db: Math.round(psnrDb * 100) / 100,
      ssim: Math.round(ssim * 10000) / 10000,
      worst_tile_ssim: Math.round(worstTileSsim * 10000) / 10000,
      hist_corr: Math.round(histCorr * 10000) / 10000,
    },
  };
}

export function selectSampledFrames(frameNames, sampleCount, seedHex) {
  const sorted = [...frameNames].sort();
  if (sorted.length <= sampleCount) return sorted;
  const digest = createHash('sha256').update(String(seedHex || 'default-seed')).digest();
  const chosen = [];
  const used = new Set();
  // Stratified selection across K equal buckets so start, middle, and end are always audited
  for (let b = 0; b < sampleCount; b++) {
    const lo = Math.floor((b * sorted.length) / sampleCount);
    const hi = Math.max(lo + 1, Math.floor(((b + 1) * sorted.length) / sampleCount));
    const offset = digest.readUInt32BE((b * 4) % (digest.length - 3)) % (hi - lo);
    const idx = lo + offset;
    if (!used.has(idx)) {
      used.add(idx);
      chosen.push(sorted[idx]);
    }
  }
  return chosen;
}

export function verifyFramePair(submittedPath, referencePath, opts = {}) {
  const width = opts.width ?? DEFAULT_WIDTH;
  const height = opts.height ?? DEFAULT_HEIGHT;
  const rgbSub = decodeFrameRgb(submittedPath, width, height);
  const rgbRef = decodeFrameRgb(referencePath, width, height);
  return compareRgbBuffers(rgbSub, rgbRef, width, height, opts.thresholds);
}

export function verifyFrameDirectory({ submittedDir, referenceDir, sampleCount = 3, seed = 'phase2-audit', thresholds = DEFAULT_THRESHOLDS }) {
  const imgRe = /\.(?:png|jpe?g)$/i;
  const subFiles = readdirSync(submittedDir).filter((f) => imgRe.test(f)).sort();
  if (!subFiles.length) {
    return { accepted: false, reason: 'submitted directory contains 0 image frames', checked: [] };
  }
  const sampled = selectSampledFrames(subFiles, sampleCount, seed);
  const checked = [];
  for (const name of sampled) {
    const subPath = join(submittedDir, name);
    const refPath = join(referenceDir, name);
    if (!existsSync(refPath)) {
      return { accepted: false, reason: `missing reference frame '${name}'`, checked };
    }
    const res = verifyFramePair(subPath, refPath, { thresholds });
    checked.push({ frame: name, ...res });
    if (!res.accepted) {
      return { accepted: false, reason: `${name}: ${res.reason}`, checked };
    }
  }
  return { accepted: true, reason: null, checked };
}

if (isMainModule(import.meta)) {
  const { values } = parseArgs({
    options: {
      submitted: { type: 'string' },
      reference: { type: 'string' },
      samples: { type: 'string', default: '3' },
      seed: { type: 'string', default: 'phase2-audit' },
    },
  });
  if (!values.submitted || !values.reference) {
    console.error('Usage: node tools/phase2/verify-frames.mjs --submitted <dir> --reference <dir> [--samples 3] [--seed <hex>]');
    process.exit(2);
  }
  const result = verifyFrameDirectory({
    submittedDir: values.submitted,
    referenceDir: values.reference,
    sampleCount: Number(values.samples) || 3,
    seed: values.seed,
  });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.accepted ? 0 : 1);
}
