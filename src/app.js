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

let liveMap = new Map();
const cards = new Map();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderGrid(items) {
  for (const item of items) {
    const card = el('article', `shot-card ${item.built ? 'is-built' : 'is-open'}`);
    card.id = item.id;
    card.tabIndex = -1;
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
    const status = el('span', '', item.built ? `${item.builder} · ${item.stats.lens_mm}mm · ${item.stats.lighting_preset}` : '');
    foot.appendChild(status);
    if (!item.built) {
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
    cards.set(item.id, { card, item, status });
  }
}

function applyFilter() {
  const filter = filterEl.value;
  for (const { card, item } of cards.values()) {
    const visible = filter === 'all' || filter === item.scene
      || (filter === 'built' && item.built) || (filter === 'open' && !item.built);
    card.hidden = !visible;
  }
}

function shotFromHash() {
  return cards.get(location.hash.slice(1));
}

function navigateToShot() {
  const target = shotFromHash();
  if (!target) return;
  if (target.card.hidden) {
    filterEl.value = 'all';
    applyFilter();
  }
  target.card.focus({ preventScroll: true });
  target.card.scrollIntoView();
}

function updateActivityLabels() {
  for (const { item, status } of cards.values()) {
    if (item.built) continue;
    const liveRow = liveMap.get(item.id);
    const label = liveRow ? slotLabel(liveRow) : `${item.detail.effort.model} effort · ${item.scene}`;
    if (status.textContent !== label) status.textContent = label;
  }
}

function renderCredits(credits) {
  creditsEl.replaceChildren();
  for (const row of credits) {
    const li = document.createElement('li');
    li.append(
      el('strong', '', `${row.shot_id.toUpperCase()} · ${row.title}`),
      el('span', '', ` — directed by ${row.maker} (${row.scene}, ${row.lighting})`),
    );
    creditsEl.appendChild(li);
  }
}

filterEl.addEventListener('change', () => {
  applyFilter();
  if (shotFromHash()?.card.hidden) {
    const url = new URL(location.href);
    url.hash = '';
    history.replaceState(history.state, '', url);
  }
});
window.addEventListener('hashchange', navigateToShot);

const activity = watchActivity({
  onUpdate(state) {
    liveMap = state.live;
    const latest = state.recent[0];
    liveStatusEl.textContent = latest
      ? `Live · ${latest.item_id.toUpperCase()} ${latest.kind} (${relativeTime(latest.at)})`
      : 'Live · connected to desk';
    updateActivityLabels();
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
  const indexData = await res.json();
  statsEl.textContent = `${indexData.counts.built} accepted storyboard shots · ${indexData.counts.open} open tickets · ${indexData.total_storyboard_seconds}s full storyboard @ ${indexData.fps} fps`;
  renderGrid(indexData.items);
  applyFilter();
  updateActivityLabels();
  renderCredits(indexData.credits ?? []);
  navigateToShot();
  // The storyboard pushes the existing credits anchor down when the index arrives.
  if (location.hash === '#credits') creditsEl.closest('section').scrollIntoView();
}

init().catch((err) => {
  statsEl.textContent = `Could not load storyboard index: ${err.message}`;
});
