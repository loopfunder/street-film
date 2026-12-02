import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activityState, claimUrl, PROJECT_SLUG, slotLabel } from '../src/activity.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FORBIDDEN_AI_RE = /\b(?:openai|anthropic|claude|chatgpt|gpt-4|gpt-5|gemini|llama|sonnet|opus|haiku|deepseek|mistral|qwen|codex)\b/i;
const FORBIDDEN_TOKEN_RE = /\btokens?\b/i;
const FORBIDDEN_MONEY_RE = /\b(?:bounty|bounties|prize|prizes|payout|cash|usd|\$\d)\b/i;

describe('Twenty-four storyboard tickets contract (desk/items/s001..s024)', () => {
  const itemsDir = join(ROOT, 'desk/items');
  const files = readdirSync(itemsDir).filter((f) => /^s\d{3}\.json$/.test(f)).sort();

  it('forms one contiguous 60 to 90 second film across 24 shots with full detail contract', () => {
    assert.equal(files.length, 24);
    let expectedStart = 0;
    for (const file of files) {
      const item = JSON.parse(readFileSync(join(itemsDir, file), 'utf8'));
      assert.equal(item.slot_kind, 'file');
      assert.equal(item.slot_path, `shots/${item.item_id}/shot.json`);
      assert.equal(item.spec.frame_start, expectedStart, `${file} must follow previous frame without gap`);
      expectedStart = item.spec.frame_end + 1;
      assert.ok(['light', 'standard', 'heavy'].includes(item.detail.effort.model));
      assert.match(item.brief, /end credits roll/i);
    }
    const totalSeconds = expectedStart / 24;
    assert.ok(totalSeconds >= 60 && totalSeconds <= 90, `film length ${totalSeconds}s must be 60..90s`);
  });
});

describe('Wording hard rules across site, docs, PHASE2.md, and tickets', () => {
  const checkedPaths = [
    'index.html',
    'README.md',
    'CONTRIBUTING.md',
    'PHASE2.md',
    'SECURITY.md',
    'docs/FORMAT.md',
    'desk/words.json',
    ...readdirSync(join(ROOT, 'desk/items')).filter((f) => f.endsWith('.json')).map((f) => `desk/items/${f}`),
  ];

  it('contains no AI vendor/model names, no word token, no money/prize wording, and no exclamation marks', () => {
    for (const rel of checkedPaths) {
      const text = readFileSync(join(ROOT, rel), 'utf8');
      assert.equal(FORBIDDEN_AI_RE.test(text), false, `${rel} mentions forbidden AI vendor/model name`);
      assert.equal(FORBIDDEN_TOKEN_RE.test(text), false, `${rel} contains forbidden word 'token'`);
      assert.equal(FORBIDDEN_MONEY_RE.test(text), false, `${rel} implies money or prizes`);
      const stripped = rel === 'index.html' ? text.replace(/^<!doctype html>/i, '') : text;
      assert.equal(stripped.includes('!'), false, `${rel} contains an exclamation mark`);
    }
  });
});

describe('Static site and live activity integration', () => {
  it('uses zero CDN scripts, zero innerHTML, and valid activity module', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /https?:\/\/[^"']*(?:cdn|unpkg|jsdelivr|googleapis|cdnjs)/i);
    for (const file of readdirSync(join(ROOT, 'src')).filter((f) => f.endsWith('.js'))) {
      const code = readFileSync(join(ROOT, 'src', file), 'utf8');
      assert.equal(/\.innerHTML\b/.test(code), false, `src/${file} must not use innerHTML`);
    }
    assert.equal(PROJECT_SLUG, 'street-film');
    assert.equal(claimUrl('s003'), 'https://loopfunder.com/help-build/street-film?claim=s003');
    const st = activityState(null, {
      cursor: 'c1',
      live: [{ item_id: 's003', state: 'claimed', handle: '~maya', since: '2026-12-02T11:30:00Z' }],
      events: [],
    });
    assert.equal(slotLabel(st.live.get('s003')), 'Claimed by ~maya');
    assert.equal(existsSync(join(ROOT, 'shots/index.json')), true);
  });
});
