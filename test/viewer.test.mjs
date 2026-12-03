import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { after, before, test } from 'node:test';

const { STREET_FILM_PLAYWRIGHT_CORE: playwright, STREET_FILM_CHROMIUM: executablePath,
  STREET_FILM_INDEX: indexPath, STREET_FILM_SCREENSHOTS: screenshots } = process.env;
const browserTest = (name, run) => test(name, {
  skip: (!playwright || !executablePath) && 'Set STREET_FILM_PLAYWRIGHT_CORE and STREET_FILM_CHROMIUM for headless viewer tests',
  timeout: 20_000,
}, run);
const root = new URL('../', import.meta.url);
const types = new Map([
  ['.html', 'text/html'], ['.js', 'text/javascript'], ['.json', 'application/json'],
  ['.css', 'text/css'], ['.jpg', 'image/jpeg'], ['.svg', 'image/svg+xml'], ['.mp4', 'video/mp4'],
]);
const mount = '/street-film/';
let server;
let gallery;
let index;

before(async () => {
  if (!playwright || !executablePath) return;
  const bytes = await readFile(indexPath ?? new URL('shots/index.json', root));
  index = JSON.parse(bytes);
  server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (!pathname.startsWith(mount)) return res.writeHead(404).end();
    const file = pathname.slice(mount.length) || 'index.html';
    const asset = new URL(file, root);
    if (!asset.href.startsWith(root.href) || !types.has(extname(file))) return res.writeHead(404).end();
    try {
      const body = file === 'shots/index.json' ? bytes : await readFile(asset);
      res.writeHead(200, { 'Content-Type': types.get(extname(file)) }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  gallery = `http://127.0.0.1:${server.address().port}${mount}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function newPage(t, width) {
  const { chromium } = createRequire(import.meta.url)(playwright);
  const args = process.platform === 'darwin' ? ['--single-process', '--disable-gpu', '--disable-crashpad-for-testing'] : [];
  const browser = await chromium.launch({ executablePath, headless: true, args });
  const errors = [];
  let context;
  t.after(async () => {
    try {
      await context?.close();
    } finally {
      await browser.close();
    }
    assert.deepEqual(errors, []);
  });
  context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(3500);
  return page;
}

async function openWithPendingIndex(page, hash) {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route('**/shots/index.json', async (route) => {
    await pending;
    await route.continue();
  });
  try {
    const result = await page.goto(gallery + hash, { waitUntil: 'domcontentloaded' });
    assert.equal(result.status(), 200);
    assert.equal(await page.locator('#film-stats').textContent(), 'Loading storyboard...');
  } finally {
    release();
  }
  await page.locator('.shot-card').first().waitFor();
  await page.unroute('**/shots/index.json');
}

async function assertShot(page, item) {
  const card = page.locator(`article#${item.id}`);
  assert.equal(await card.count(), 1, `missing unique fragment target #${item.id}`);
  assert.equal(await card.locator('h3').textContent(), item.shot?.title ?? item.title);
  assert.equal(await card.locator('.claim-link').count(), item.built ? 0 : 1);
  await page.waitForFunction((id) => {
    const card = document.getElementById(id);
    const rect = card.getBoundingClientRect();
    return location.hash === '#' + id && document.activeElement === card
      && rect.top >= -1 && rect.top < innerHeight / 2;
  }, item.id);
}

async function assertSection(page, id) {
  await page.waitForFunction((id) => {
    const section = document.getElementById(id);
    const top = section.getBoundingClientRect().top;
    return location.hash === '#' + id && top >= -1 && top < innerHeight * 0.85;
  }, id);
}

async function capture(page, filename) {
  if (screenshots) await writeFile(join(screenshots, filename), await page.screenshot());
}

for (const width of [375, 1440]) {
  browserTest(`direct public shot fragments land after the async index at ${width}px`, async (t) => {
    const page = await newPage(t, width);
    const named = index.items.find((item) => item.id === (width === 375 ? 's005' : 's003'));
    const other = index.items.find((item) => item.built !== named.built);
    await openWithPendingIndex(page, '#' + named.id);
    await assertShot(page, named);
    await capture(page, `local-${width}-${named.id}-${named.built ? 'built' : 'vacant'}.png`);
    await page.goto(gallery + '?visit=2#' + other.id);
    await page.locator('.shot-card').first().waitFor();
    await assertShot(page, other);
    await capture(page, `local-${width}-${other.id}-${other.built ? 'built' : 'vacant'}.png`);
  });

  browserTest(`shot history, filters, and section links work together at ${width}px`, async (t) => {
    const page = await newPage(t, width);
    const built = index.items.find((item) => item.built && item.id === 's004');
    const vacant = index.items.find((item) => !item.built && item.scene === 'blender-city');
    await openWithPendingIndex(page, '#credits');
    await assertSection(page, 'credits');

    const filter = page.locator('#shot-filter');
    await page.locator('nav a[href="#storyboard"]').click();
    await assertSection(page, 'storyboard');
    await filter.focus();
    await filter.selectOption('open');
    assert.equal(new URL(page.url()).hash, '#storyboard');
    assert.equal(await page.locator('.shot-card:visible').count(), index.counts.open);
    await capture(page, `local-${width}-storyboard-open-filter.png`);
    await page.evaluate((id) => { location.hash = id; }, vacant.id);
    await assertShot(page, vacant);
    assert.equal(await filter.inputValue(), 'open');
    await page.evaluate((id) => { location.hash = id; }, built.id);
    await assertShot(page, built);
    assert.equal(await filter.inputValue(), 'all');

    await filter.focus();
    await filter.selectOption('orchard-street');
    assert.equal(new URL(page.url()).hash, '#' + built.id);
    await filter.selectOption('blender-city');
    assert.equal(new URL(page.url()).hash, '');
    assert.equal(await filter.evaluate((element) => element === document.activeElement), true);
    assert.equal(await page.locator('#' + built.id).isVisible(), false);
    assert.equal(await page.locator('#' + vacant.id).isVisible(), true);

    await page.goBack();
    await assertShot(page, vacant);
    assert.equal(await filter.inputValue(), 'blender-city');
    await page.goForward();
    await page.waitForURL(gallery);
    assert.equal(await filter.inputValue(), 'blender-city');
    await page.locator('nav a[href="#screening"]').click();
    await assertSection(page, 'screening');
    await page.locator('nav a[href="#credits"]').click();
    await assertSection(page, 'credits');
    await capture(page, `local-${width}-storyboard-credits.png`);
    await page.evaluate(() => { location.hash = 's999'; });
    await page.waitForURL(gallery + '#s999');
    await filter.selectOption('built');
    assert.equal(new URL(page.url()).hash, '#s999');
    assert.equal(await page.locator('.shot-card:visible').count(), index.counts.built);
  });
}

browserTest('screening stats distinguish storyboard acceptances from the v0 screening', async (t) => {
  const page = await newPage(t, 1440);
  await openWithPendingIndex(page, '');
  const stats = await page.locator('#film-stats').textContent();
  assert.doesNotMatch(stats, /rendered in v0/i);
  assert.match(stats, new RegExp(`${index.counts.built} accepted storyboard shots`));
  assert.match(stats, new RegExp(`${index.counts.open} open tickets`));
  assert.match(stats, new RegExp(`${index.total_storyboard_seconds}s full storyboard @ ${index.fps} fps`));
  assert.match(await page.locator('#screening .lede').textContent(), /six founding shots/i);
  assert.equal(await page.locator('#credits-list li').count(), index.credits.length);
  await capture(page, 'local-screening-stats.png');
});

browserTest('repeated activity updates a vacant card without taking scroll or link focus', async (t) => {
  const page = await newPage(t, 375);
  const target = index.items.find((item) => item.id === 's004');
  const vacant = index.items.find((item) => item.id === 's006');
  assert.equal(vacant.built, false);
  await page.clock.install();
  let poll = 0;
  await page.route('https://loopfunder.com/api/desk?**', async (route) => {
    poll += 1;
    const handles = ['~first', '~second', '~third'];
    await route.fulfill({ json: {
      cursor: String(poll),
      live: [{ item_id: vacant.id, state: 'claimed', handle: handles[poll - 1] }],
      events: [],
    } });
  });
  await openWithPendingIndex(page, '#' + target.id);
  const card = page.locator('.shot-card').filter({ hasText: vacant.detail.summary });
  const link = card.getByRole('link', { name: 'Claim shot' });
  assert.equal(await link.getAttribute('href'), 'https://loopfunder.com/help-build/street-film?claim=' + vacant.id);
  await page.locator('#live-toggle').check();
  await link.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
    element.focus({ preventScroll: true });
  });
  const start = await page.evaluate(() => ({ y: scrollY, hash: location.hash }));
  for (const handle of ['~first', '~second', '~third']) {
    await card.getByText('Claimed by ' + handle).waitFor();
    assert.equal(await link.evaluate((element) => element === document.activeElement), true);
    assert.deepEqual(await page.evaluate(() => ({ y: scrollY, hash: location.hash })), start);
    if (handle !== '~third') await page.clock.runFor(15_000);
  }
  assert.equal(poll, 3);
});
