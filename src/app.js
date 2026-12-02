// Interactive storyboard & screening room controller for street-film.
// Zero innerHTML usage: all text rendered via textContent.
import { claimUrl, relativeTime, slotLabel, watchActivity } from './activity.js';
import { createPresenceController } from './presence.js';

const statsEl = document.getElementById('film-stats');
const gridEl = document.getElementById('storyboard-grid');
const filterEl = document.getElementById('shot-filter');
const creditsEl = document.getElementById('credits-list');
const liveToggle = document.getElementById('live-toggle');
const presenceToggle = document.getElementById('presence-toggle');
const liveStatusEl = document.getElementById('live-status');

let indexData = null;
let liveMap = new Map();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderGrid() {
  if (!indexData) return;
  const f = filterEl.value;
  gridEl.replaceChildren();
  for (const item of indexData.items) {
    if (f === 'built' && !item.built) continue;
    if (f === 'open' && item.built) continue;
    if ((f === 'orchard-street' || f === 'blender-city') && item.scene !== f) continue;

    const card = el('article', `shot-card ${item.built ? 'is-built' : 'is-open'}`);
    const img = document.createElement('img');
    img.className = 'shot-thumb';
    img.src = item.preview;
    img.alt = `${item.id.toUpperCase()} ${item.title}`;
    card.appendChild(img);

    const body = el('div', 'shot-body');
    const top = el('div', 'shot-meta-top');
    top.append(
      el('span', '', `${item.id.toUpperCase()} · ${item.duration_seconds}s (${item.duration_frames}f)`),
      el('span', `badge badge-${item.tier}`, item.tier),
    );
    body.appendChild(top);
    body.appendChild(el('div', 'shot-act', item.act));
    body.appendChild(el('h3', 'shot-title', item.shot?.title ?? item.title));
    body.appendChild(el('p', 'shot-desc', item.shot?.note ?? item.detail.summary));

    const foot = el('div', 'shot-footer');
    if (item.built) {
      foot.appendChild(el('span', '', `${item.builder} · ${item.stats.lens_mm}mm · ${item.stats.lighting_preset}`));
    } else {
      const liveRow = liveMap.get(item.id);
      const statusText = liveRow ? slotLabel(liveRow) : `${item.detail.effort.model} effort · ${item.scene}`;
      foot.appendChild(el('span', '', statusText));
      const a = document.createElement('a');
      a.className = 'claim-link';
      a.href = claimUrl(item.id);
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'Claim shot';
      foot.appendChild(a);
    }
    body.appendChild(foot);
    card.appendChild(body);
    gridEl.appendChild(card);
  }
}

function renderCredits() {
  creditsEl.replaceChildren();
  for (const row of indexData.credits ?? []) {
    const li = document.createElement('li');
    li.append(
      el('strong', '', `${row.shot_id.toUpperCase()} · ${row.title}`),
      el('span', '', ` — directed by ${row.maker} (${row.scene}, ${row.lighting})`),
    );
    creditsEl.appendChild(li);
  }
}

filterEl.addEventListener('change', renderGrid);

const activity = watchActivity({
  onUpdate(state) {
    liveMap = state.live;
    const latest = state.recent[0];
    liveStatusEl.textContent = latest
      ? `Live · ${latest.item_id.toUpperCase()} ${latest.kind} (${relativeTime(latest.at)})`
      : 'Live · connected to desk';
    renderGrid();
  },
  onOffline() {
    liveStatusEl.textContent = 'Live feed unavailable offline';
  },
});
liveToggle.addEventListener('change', () => {
  activity.setLive(liveToggle.checked);
  if (!liveToggle.checked) liveStatusEl.textContent = 'Live desk feed paused';
});

const presence = createPresenceController({
  onChange(_peers, count) {
    liveStatusEl.textContent = count > 0 ? `${count} watching now` : 'Presence active';
  },
});
presenceToggle.addEventListener('change', () => presence.enable(presenceToggle.checked));

async function init() {
  const res = await fetch('./shots/index.json');
  indexData = await res.json();
  statsEl.textContent = `${indexData.counts.built} accepted shots rendered in v0 · ${indexData.counts.open} open tickets · ${indexData.total_storyboard_seconds}s full storyboard @ ${indexData.fps} fps`;
  renderGrid();
  renderCredits();
}

init().catch((err) => {
  statsEl.textContent = `Could not load storyboard index: ${err.message}`;
});
