// Project-owned registry formatter for street-film.
// Validates every placed shots/<id>/shot.json, builds shots/index.json, and generates SVG storyboard cards.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject, readBaseJson } from '../desk-check/lib/common.mjs';
import { verifyShot } from '../desk-check/shot-check.mjs';
import { addedCredit, credit } from './history.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHOTS_DIR = join(ROOT, 'shots');
const INDEX_PATH = join(SHOTS_DIR, 'index.json');
const THUMBS_DIR = join(ROOT, 'thumbs');
const SEED_AUTHOR = '~film-seed';

const SEED_ARRIVALS = {
  s001: '2026-12-02T11:05:00Z',
  s002: '2026-12-02T11:12:00Z',
  s004: '2026-12-02T11:18:00Z',
  s013: '2026-12-02T11:25:00Z',
  s015: '2026-12-02T11:32:00Z',
  s024: '2026-12-02T11:40:00Z',
};

const LIGHT_SWATCH = {
  dawn: '#e7a98a',
  morning: '#d6c38d',
  afternoon: '#8eb3cf',
  'golden-hour': '#d88c4a',
  dusk: '#6a5d8e',
  'blue-hour': '#2d466d',
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderCardSvg(item, built) {
  const light = item.spec.allowed_lighting[0] ?? 'morning';
  const swatch = LIGHT_SWATCH[light] ?? '#8eb3cf';
  const shortTitle = item.title.length > 24 ? `${item.title.slice(0, 23)}…` : item.title;
  const dur = (item.spec.duration_frames / 24).toFixed(1);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 150" width="240" height="150">
  <defs><clipPath id="h"><rect x="10" y="6" width="160" height="22"/></clipPath></defs>
  <rect width="240" height="150" rx="8" fill="#181b21" stroke="#343a46" stroke-width="1"/>
  <rect x="10" y="34" width="220" height="84" rx="4" fill="${swatch}" fill-opacity="0.22" stroke="${swatch}" stroke-width="1.2"/>
  <rect x="26" y="48" width="188" height="56" rx="2" fill="none" stroke="#e8e2d5" stroke-opacity="0.45" stroke-dasharray="${built ? 'none' : '4 3'}"/>
  <g clip-path="url(#h)">
    <text x="12" y="21" font-family="ui-sans-serif,system-ui,sans-serif" font-size="8.6" font-weight="600" fill="#f3efe6">${esc(item.item_id.toUpperCase())} ${esc(shortTitle)}</text>
  </g>
  <rect x="174" y="9" width="56" height="16" rx="8" fill="${swatch}"/>
  <text x="202" y="20" text-anchor="middle" font-family="ui-monospace,monospace" font-size="7.2" font-weight="600" fill="#111317">${esc(light.toUpperCase())}</text>
  <text x="120" y="80" text-anchor="middle" font-family="ui-monospace,monospace" font-size="8.5" fill="#f3efe6">${esc(item.spec.scene)} · ${dur}s (${item.spec.duration_frames}f)</text>
  <text x="12" y="137" font-family="ui-monospace,monospace" font-size="7.5" fill="#b4b9c2">F ${item.spec.frame_start}..${item.spec.frame_end} · ${item.spec.lens_range_mm[0]}-${item.spec.lens_range_mm[1]}mm</text>
  <text x="228" y="137" text-anchor="end" font-family="ui-monospace,monospace" font-size="7.5" fill="${swatch}">${built ? 'ACCEPTED' : 'OPEN'}</text>
</svg>
`;
}

export function buildIndexData(root = ROOT, { local = false } = {}) {
  const project = loadProject(join(root, 'desk/project.json'));
  const kit = readBaseJson(join(root, 'desk/kit.json'));
  const manifest = readBaseJson(join(root, 'desk/scene-manifest.json'), { unsignedIntegers: false });
  const seedSet = new Set(kit.seedIds ?? []);
  const itemsDir = join(root, 'desk/items');
  const shotsDir = join(root, 'shots');
  const itemFiles = readdirSync(itemsDir).filter((f) => /^s\d{3}\.json$/.test(f)).sort();

  const items = [];
  let totalFrames = 0;

  for (const file of itemFiles) {
    const item = readBaseJson(join(itemsDir, file), { unsignedIntegers: false });
    const id = item.item_id;
    totalFrames += item.spec.duration_frames;
    const shotFile = join(shotsDir, id, 'shot.json');

    let built = false;
    let builder = null;
    let arrivedAt = null;
    let shot = null;
    let stats = null;

    let preview = `thumbs/slot-${id}.svg`;
    if (existsSync(shotFile)) {
      const rawText = readFileSync(shotFile, 'utf8');
      const verdict = verifyShot({ itemId: id, rawText, spec: item.spec, manifest });
      if (!verdict.accepted) {
        throw new Error(`shots/${id}/shot.json: ${verdict.reason}`);
      }
      built = true;
      let author = seedSet.has(id) ? SEED_AUTHOR : 'contributor';
      if (!local && !seedSet.has(id)) {
        const rec = addedCredit(`shots/${id}/shot.json`, root);
        const resolved = credit(rec, project.desk_bot_id);
        if (resolved) author = resolved;
      }
      builder = author;
      arrivedAt = SEED_ARRIVALS[id] ?? null;
      shot = {
        shotUrl: `shots/${id}/shot.json`,
        title: verdict.meta.title,
        note: verdict.meta.note,
        licence: verdict.meta.licence,
      };
      stats = verdict.stats;
      const fileHash = createHash('sha256').update(rawText).digest('hex');
      const stillPaths = [`shots/stills/${id}-${fileHash}.jpg`, `shots/stills/${id}.jpg`];
      preview = stillPaths.find(path => existsSync(join(root, path))) ?? preview;
    }

    items.push({
      id,
      item_id: id,
      act: item.act,
      title: item.title,
      tier: item.spec.tier,
      points: item.points,
      scene: item.spec.scene,
      frame_start: item.spec.frame_start,
      frame_end: item.spec.frame_end,
      duration_frames: item.spec.duration_frames,
      duration_seconds: Math.round((item.spec.duration_frames / 24) * 100) / 100,
      built,
      builder,
      arrivedAt,
      preview,
      detail: item.detail,
      shot,
      stats,
    });
  }

  const builtItems = items.filter((i) => i.built);
  return {
    version: 1,
    project: project.slug,
    film_title: 'Orchard Street to the Towers',
    fps: manifest.fps,
    total_storyboard_frames: totalFrames,
    total_storyboard_seconds: Math.round((totalFrames / manifest.fps) * 100) / 100,
    release_video: 'release/street-film-v0.mp4',
    counts: {
      total: items.length,
      built: builtItems.length,
      open: items.length - builtItems.length,
    },
    credits: builtItems.map((it) => ({
      shot_id: it.id,
      title: it.shot?.title ?? it.title,
      scene: it.scene,
      lighting: it.stats?.lighting_preset ?? '',
      maker: it.builder || SEED_AUTHOR,
    })),
    items,
  };
}

export function main() {
  const local = process.argv.includes('--local');
  const index = buildIndexData(ROOT, { local });
  mkdirSync(THUMBS_DIR, { recursive: true });
  for (const it of index.items) {
    const itemDoc = readBaseJson(join(ROOT, 'desk/items', `${it.id}.json`), { unsignedIntegers: false });
    writeFileSync(join(THUMBS_DIR, `slot-${it.id}.svg`), renderCardSvg(itemDoc, it.built), 'utf8');
  }
  writeFileSync(INDEX_PATH, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  console.log(`INDEX OK: ${index.counts.built} accepted shots, ${index.counts.open} open (${index.total_storyboard_seconds}s full storyboard)`);
  return index;
}
