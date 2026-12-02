// Project-owned local and registry check adapter for street-film (Phase 1 text-only shot.json).
import { join } from 'node:path';
import { readBaseJson } from './lib/common.mjs';
import { verifyShot } from './shot-check.mjs';

export async function runTemplateCheck(submission) {
  const item = readBaseJson(join(submission.root, 'desk/items', `${submission.itemId}.json`), { unsignedIntegers: false });
  const manifest = readBaseJson(join(submission.root, 'desk/scene-manifest.json'), { unsignedIntegers: false });
  return verifyShot({
    itemId: submission.itemId,
    rawText: submission.text,
    spec: item.spec,
    manifest,
  });
}
