// Integration tests: the real page, data and dev server in a real browser. Only
// failures that cannot be produced on demand (blocked storage, no network) are faked.
import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, test } from './server.js';

const { tracks, papers } = JSON.parse(readFileSync(join(ROOT, 'data', 'papers.json'), 'utf8'));
const KEY = 'ai-papers:read';
const visionTotal = papers.filter((paper) => paper.track === 'vision').length;

const items = (page) => page.locator('main li');
const track = (page, name) => page.getByRole('region', { name, exact: true });
const readBox = (page, title) => page.getByRole('checkbox', { name: `Read: ${title}`, exact: true });
const search = (page) => page.getByRole('searchbox');
const savedMarks = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);

async function open(page, path = '/') {
  await page.goto(path);
  await expect(items(page)).toHaveCount(papers.length);
}

test('shows every track in order, with its papers from earliest to latest', async ({ page }) => {
  await open(page);
  await expect(page.locator('main h2')).toHaveText(tracks.map(({ name }) => name));
  for (const { id, name } of tracks) {
    const dates = await track(page, name).locator('time').evaluateAll((all) => all.map((time) => time.dateTime));
    // Text order is date order. Comparing with the data also proves none is missing.
    expect(dates).toEqual(papers.filter((paper) => paper.track === id).map(({ date }) => date).sort());
  }
});

test('every paper links to its own source', async ({ page }) => {
  await open(page);
  const links = await page.locator('main h3 a').evaluateAll((all) =>
    all.map((link) => [link.textContent, link.getAttribute('href')]));
  expect(Object.fromEntries(links)).toEqual(Object.fromEntries(papers.map(({ title, url }) => [title, url])));
});

// The data is changed on its way to the page, so this holds whichever papers are early.
test('only papers marked early show the "Early pick" label', async ({ page }) => {
  const early = ['Adam: A Method for Stochastic Optimization', 'Segment Anything'];
  await page.route('**/data/papers.json', (route) => route.fulfill({ json: {
    tracks,
    papers: papers.map(({ early: _, ...paper }) => (early.includes(paper.title) ? { ...paper, early: true } : paper)),
  } }));
  await open(page);
  const labelled = items(page).filter({ has: page.getByText('Early pick', { exact: true }) });
  await expect(labelled.locator('h3')).toHaveText(early);
});

test('search filters papers, tracks and the map, and clearing it restores them', async ({ page }) => {
  await open(page);
  await search(page).fill('sparck');
  await expect(items(page).filter({ visible: true })).toHaveCount(1);
  await expect(page.getByText('1 paper matches')).toBeVisible();
  await expect(track(page, 'Retrieval')).toBeVisible();
  await expect(track(page, 'Vision')).toBeHidden();
  // A map row must not link to a hidden track.
  await expect(page.locator('nav a[href]')).toHaveCount(1);

  await search(page).fill('');
  await expect(items(page).filter({ visible: true })).toHaveCount(papers.length);
  await expect(page.locator('nav a[href]')).toHaveCount(tracks.length);
});

test('a search with no results says so, and shows the query as plain text', async ({ page }) => {
  await open(page);
  await search(page).fill('<img src=x>zzz');
  await expect(page.getByText('No papers match “<img src=x>zzz”')).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
});

test('a map row jumps to its track, and so does a shared link', async ({ page }) => {
  await open(page);
  await page.getByRole('navigation', { name: 'Tracks' }).getByRole('link', { name: 'Efficiency' }).click();
  await expect(page.getByRole('heading', { name: 'Efficiency' })).toBeInViewport();

  await page.goto('about:blank');
  await open(page, '/#track-alignment');
  await expect(page.getByRole('heading', { name: 'Alignment', exact: true })).toBeInViewport();
});

test('read marks and counts survive a reload, and can be undone', async ({ page }) => {
  await open(page);
  await readBox(page, 'Segment Anything').click();
  const check = async (done) => {
    await expect(readBox(page, 'Segment Anything')).toBeChecked({ checked: done === 1 });
    await expect(track(page, 'Vision')).toContainText(`${done} of ${visionTotal} read`);
    await expect(page.getByRole('banner')).toContainText(`${done} of ${papers.length} read`);
  };
  await check(1);
  await page.reload();
  await check(1);
  await readBox(page, 'Segment Anything').click();
  await page.reload();
  await check(0);
});

test('two open tabs share marks instead of overwriting them', async ({ page, context }) => {
  const other = await context.newPage();
  await open(page);
  await open(other);
  await readBox(page, 'Segment Anything').click();
  await expect(readBox(other, 'Segment Anything')).toBeChecked();
  await readBox(other, 'Attention Is All You Need').click();
  await expect(readBox(page, 'Attention Is All You Need')).toBeChecked();
  expect((await savedMarks(page)).sort()).toEqual(['attention-is-all-you-need', 'segment-anything']);
});

test('a tab that missed an update still keeps the other tab\'s marks', async ({ page }) => {
  await open(page);
  // A page gets no storage event for its own writes, so this is a missed update.
  await page.evaluate((key) => localStorage.setItem(key, '["bert"]'), KEY);
  await readBox(page, 'Segment Anything').click();
  expect((await savedMarks(page)).sort()).toEqual(['bert', 'segment-anything']);
});

test('blocked storage gives a warning, and marks still work until the page closes', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('blocked', 'SecurityError'); },
  }));
  await open(page);
  await expect(page.getByText('isn’t saving your read marks')).toBeVisible();
  await readBox(page, 'Segment Anything').click();
  await expect(track(page, 'Vision')).toContainText(`1 of ${visionTotal} read`);
});

test('full storage gives a warning and keeps every unsaved mark on the page', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await open(page);
  await readBox(page, 'Segment Anything').click();
  await expect(page.getByText('isn’t saving your read marks')).toBeVisible();
  await readBox(page, 'Deep Residual Learning for Image Recognition').click();
  await expect(track(page, 'Vision')).toContainText(`2 of ${visionTotal} read`);
});

test('corrupt storage gives a warning that goes away after the next save', async ({ page }) => {
  await page.addInitScript((key) => {
    if (!sessionStorage.seeded) localStorage.setItem(key, '{broken');
    sessionStorage.seeded = 'yes';
  }, KEY);
  await open(page);
  const warning = page.getByText('saved read marks are damaged');
  await expect(warning).toBeVisible();
  await readBox(page, 'Segment Anything').click();
  await expect(warning).toBeHidden();
  await page.reload();
  await expect(readBox(page, 'Segment Anything')).toBeChecked();
});

for (const [name, respond] of Object.entries({
  'cannot be fetched': (route) => route.abort(),
  'is missing': (route) => route.fulfill({ status: 404, body: 'Not found' }),
  'is invalid': (route) => route.fulfill({ json: { tracks: [], papers: [{ id: 'x' }] } }),
})) {
  test(`shows a message when the paper list ${name}`, async ({ page }) => {
    await page.route('**/data/papers.json', respond);
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('The paper list didn’t load');
  });
}

test('the security policy allows the page and blocks injected scripts', async ({ page }) => {
  const errors = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  expect(await page.evaluate(() => document.fonts.load('16px Bricolage').then((fonts) => fonts.length))).toBe(1);
  expect(errors).toEqual([]);

  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
  });
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
  await expect.poll(() => errors.join()).toContain('Content Security Policy');
});

test('works by keyboard alone, with a visible focus ring', async ({ page }) => {
  await open(page);
  const ring = () => page.evaluate(() => {
    // The checkbox's ring is drawn on its label, which is the visible pill.
    const target = document.activeElement.closest('label') ?? document.activeElement;
    const { outlineStyle, outlineWidth } = getComputedStyle(target);
    return outlineStyle === 'none' ? 0 : parseFloat(outlineWidth);
  });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to papers' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Skip to papers' })).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(search(page)).toBeFocused();
  expect(await ring()).toBeGreaterThanOrEqual(2);
  await page.keyboard.type('segment anything');
  await page.keyboard.press('Enter'); // moves to the results
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Segment Anything', exact: true })).toBeFocused();
  expect(await ring()).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(readBox(page, 'Segment Anything')).toBeChecked();
  expect(await ring()).toBeGreaterThanOrEqual(2);
});

test('nothing scrolls sideways, down to 320 pixels wide', async ({ page }) => {
  await open(page);
  for (const width of [page.viewportSize().width, 320, 700, 900]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`)
      .toBeLessThanOrEqual(0);
  }
});

test('scrolling is smooth only for people who have not asked for less motion', async ({ page }) => {
  await open(page);
  const behavior = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await behavior()).toBe('smooth');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await behavior()).toBe('auto');
});
