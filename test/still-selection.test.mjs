import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIndexData } from '../tools/registry/registry-format.mjs';

test('a contributor still follows its accepted camera file through vacancy and replacement', t => {
  const source = fileURLToPath(new URL('../', import.meta.url));
  const scratch = mkdtempSync(join(tmpdir(), 'film-preview-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  cpSync(join(source, 'desk'), join(scratch, 'desk'), { recursive: true });
  const kitPath = join(scratch, 'desk/kit.json');
  const kit = JSON.parse(readFileSync(kitPath, 'utf8'));
  kit.seedIds = kit.seedIds.filter(id => id !== 's001');
  writeFileSync(kitPath, JSON.stringify(kit));
  const original = readFileSync(join(source, 'shots/s001/shot.json'));
  const digest = createHash('sha256').update(original).digest('hex');
  const still = 'shots/stills/s001-' + digest + '.jpg';
  mkdirSync(join(scratch, 'shots/stills'), { recursive: true });
  writeFileSync(join(scratch, still), '');
  const preview = () => buildIndexData(scratch, { local: true }).items.find(i => i.id === 's001').preview;
  assert.equal(preview(), 'thumbs/slot-s001.svg');
  mkdirSync(join(scratch, 'shots/s001'));
  const shot = join(scratch, 'shots/s001/shot.json');
  writeFileSync(shot, original);
  assert.equal(preview(), still);
  writeFileSync(shot, original.toString().replace(/"title"\s*:\s*"[^"]+"/, '"title":"Morning Window"'));
  assert.equal(preview(), 'thumbs/slot-s001.svg');
  // The existing film assembler also emits conventional still names.
  writeFileSync(join(scratch, 'shots/stills/s001.jpg'), '');
  assert.equal(preview(), 'shots/stills/s001.jpg');
});
