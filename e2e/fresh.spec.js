// Integration tests: the real page, server, storage and security policy. Hugging
// Face's answers are simulated, because a timeout or an HTTP 429 cannot be produced
// on demand and the tests must not depend on, or add load to, someone else's API.
import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, test } from './server.js';

const real = JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'daily-papers.json'), 'utf8'));
const TOTAL = JSON.parse(readFileSync(join(ROOT, 'data', 'papers.json'), 'utf8')).papers.length;
const API = 'https://huggingface.co/**';
const CORS = { 'access-control-allow-origin': '*' };

const fresh = (page) => page.getByRole('region', { name: 'Fresh papers' });
const items = (page) => fresh(page).getByRole('listitem');
const refresh = (page) => fresh(page).getByRole('button', { name: 'Refresh' });
const problem = (page) => fresh(page).getByRole('alert');

const answer = (byMonth = real) => (route) => {
  const month = new URL(route.request().url()).searchParams.get('month');
  return route.fulfill({ headers: CORS, json: byMonth[month] ?? [] });
};

async function respond(page, handler) {
  await page.unroute(API);
  await page.route(API, handler);
}

// The timelines must keep working whatever the feed does.
async function expectTimelinesWork(page) {
  await expect(page.locator('main li')).toHaveCount(TOTAL);
  const box = page.getByRole('checkbox', { name: 'Read: Segment Anything', exact: true });
  await box.click();
  await expect(box).toBeChecked();
  await expect(refresh(page)).toBeEnabled();
}

test.beforeEach(async ({ page }) => {
  // The fixture's dates are fixed, so the page's clock must be too.
  await page.clock.setFixedTime('2026-12-30T18:00:00Z');
  await respond(page, answer());
});

test('nothing is requested from Hugging Face until Refresh is clicked', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => { if (request.url().includes('huggingface')) requests.push(request.url()); });
  await page.goto('/');
  await expect(fresh(page)).toContainText('Nothing loaded yet');
  expect(requests).toEqual([]);
  await refresh(page).click();
  await expect(items(page)).toHaveCount(6);
  expect(requests.sort()).toEqual(['2026-11', '2026-12'].map((month) =>
    `https://huggingface.co/api/daily_papers?month=${month}&limit=100`));
});

test('Refresh lists papers by upvotes, tagged and linked to arXiv', async ({ page }) => {
  await page.goto('/');
  await refresh(page).click();
  await expect(items(page)).toHaveCount(6);
  await expect(items(page).nth(1)).toContainText('258');
  await expect(items(page).nth(1)).toContainText('Agents and tool use');
  await expect(items(page).nth(1)).toContainText('Dec 25');
  await expect(items(page).nth(1).getByRole('link')).toHaveAttribute('href', 'https://arxiv.org/abs/2612.41291');
  await expect(problem(page)).toBeHidden();
  await expectTimelinesWork(page);
});

test('the list is still there after a reload, with the time it was loaded', async ({ page }) => {
  await page.goto('/');
  await refresh(page).click();
  await expect(items(page)).toHaveCount(6);
  await page.reload();
  await expect(items(page)).toHaveCount(6);
  await expect(fresh(page).getByRole('status')).toContainText(/loaded Dec 30, 2026/i);
});

test('the track menu filters the list, and can show an empty track', async ({ page }) => {
  await page.goto('/');
  await refresh(page).click();
  const menu = fresh(page).getByLabel('Track');
  await menu.selectOption('Agents and tool use');
  await expect(items(page).filter({ hasNotText: 'Agents and tool use' })).toHaveCount(0);
  await expect(items(page).first()).toBeVisible();
  await menu.selectOption('Retrieval');
  await expect(items(page)).toHaveCount(0);
  await expect(fresh(page).getByRole('status')).toContainText('0 of 6 papers');
  await menu.selectOption('All tracks');
  await expect(items(page)).toHaveCount(6);
});

test('hostile feed text is shown as text, and unreadable entries are counted', async ({ page }) => {
  const [first, second, third] = structuredClone(real['2026-12']);
  first.paper.title = '<img src=x onerror="window.injected = true"><script>window.injected = true</script>';
  first.paper.authors = [{ name: '<b>Eve</b>' }];
  second.paper.id = 'javascript:alert(1)';
  await respond(page, answer({ '2026-12': [first, second, third] }));
  await page.goto('/');
  await refresh(page).click();
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).first().getByRole('link')).toHaveText(first.paper.title);
  await expect(items(page).first()).toContainText('<b>Eve</b>');
  await expect(fresh(page).locator('img, script, b')).toHaveCount(0);
  await expect(fresh(page).getByRole('status')).toContainText('1 unreadable entry left out');
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
});

const FAILURES = {
  'HTTP 429': [(route) => route.fulfill({ status: 429, headers: CORS, body: 'slow down' }), 'too many requests'],
  'HTTP 500': [(route) => route.fulfill({ status: 500, headers: CORS, body: 'oops' }), 'HTTP 500'],
  // The browser hides the status, so this looks like no network. The origin must be
  // wrong, not missing, because Playwright adds a permissive header if there is none.
  'an answer CORS blocks': [(route) => route.fulfill({
    status: 429, headers: { 'access-control-allow-origin': 'https://other.example' }, body: '',
  }), 'couldn’t be reached'],
  'text that is not JSON': [(route) => route.fulfill({ headers: CORS, body: '<html>' }), 'format'],
  'a new shape': [(route) => route.fulfill({ headers: CORS, json: { papers: [] } }), 'format'],
  'an empty list': [(route) => route.fulfill({ headers: CORS, json: [] }), 'no papers'],
};

for (const [name, [handler, message]] of Object.entries(FAILURES)) {
  test(`${name}: explained on a first visit, and the next Refresh recovers`, async ({ page }) => {
    await respond(page, handler);
    await page.goto('/');
    await refresh(page).click();
    await expect(problem(page)).toContainText(message);
    await expect(items(page)).toHaveCount(0);
    await expectTimelinesWork(page);
    await respond(page, answer());
    await refresh(page).click();
    await expect(items(page)).toHaveCount(6);
    await expect(problem(page)).toBeHidden();
  });

  test(`${name}: the saved list stays, labelled as older`, async ({ page }) => {
    await page.goto('/');
    await refresh(page).click();
    await expect(items(page)).toHaveCount(6);
    await respond(page, handler);
    await page.reload();
    await refresh(page).click();
    await expect(problem(page)).toContainText(message);
    await expect(problem(page)).toContainText('older list');
    await expect(items(page)).toHaveCount(6);
    await page.reload(); // the failure must not have replaced the saved copy
    await expect(items(page)).toHaveCount(6);
  });
}

test('one failed month fails the refresh, rather than passing off half a list', async ({ page }) => {
  await respond(page, (route) => (route.request().url().includes('2026-11')
    ? route.fulfill({ status: 500, headers: CORS, body: '' }) : answer()(route)));
  await page.goto('/');
  await refresh(page).click();
  await expect(problem(page)).toContainText('HTTP 500');
  await expect(items(page)).toHaveCount(0);
});

test('a slow answer times out, and a second click while waiting sends nothing', async ({ page }) => {
  // Shortens the real 15-second limit so the test does not wait for it.
  await page.addInitScript(() => {
    const original = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (ms) => { window.limit = ms; return original(1000); };
  });
  let requests = 0;
  await respond(page, () => { requests += 1; }); // never answers
  await page.goto('/');
  await refresh(page).click();
  await expect(fresh(page).getByRole('status')).toContainText('Loading');
  await refresh(page).click({ force: true });
  await expect(problem(page)).toContainText('too long');
  expect(requests).toBe(2); // one per month
  expect(await page.evaluate(() => window.limit)).toBe(15_000);
  await expectTimelinesWork(page);
});

test('offline, the saved list stays and the timelines work', async ({ page, context }) => {
  await page.goto('/');
  await refresh(page).click();
  await expect(items(page)).toHaveCount(6);
  await page.unroute(API); // a simulated answer would arrive even when offline
  await context.setOffline(true);
  await refresh(page).click();
  await expect(problem(page)).toContainText('couldn’t be reached');
  await expect(items(page)).toHaveCount(6);
  await expectTimelinesWork(page);
});

test('a damaged saved list is ignored, and Refresh replaces it', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('ai-papers:fresh', '{broken'));
  await page.reload();
  await expect(fresh(page)).toContainText('Nothing loaded yet');
  await refresh(page).click();
  await expect(items(page)).toHaveCount(6);
  await page.reload();
  await expect(items(page)).toHaveCount(6);
});

test('full storage: the list shows, with a note that it is not saved', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await page.goto('/');
  await refresh(page).click();
  await expect(items(page)).toHaveCount(6);
  await expect(problem(page)).toContainText('couldn’t save this list');
});

test('the security policy allows this one Hugging Face address and nothing else', async ({ page }) => {
  await page.route('https://**', (route) => route.fulfill({ headers: CORS, json: [] }));
  await page.goto('/');
  const reach = (url) => page.evaluate((to) => fetch(to).then(() => true, () => false), url);
  expect(await reach('https://huggingface.co/api/daily_papers?month=2026-12')).toBe(true);
  expect(await reach('https://huggingface.co/api/models')).toBe(false);
  expect(await reach('https://example.com/')).toBe(false);
});

test('the hero links to the feed, and so does a shared address', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'fresh papers' }).click();
  await expect(page.getByRole('heading', { name: 'Fresh papers' })).toBeInViewport();
  await page.goto('about:blank');
  await page.goto('/#fresh');
  await expect(page.getByRole('heading', { name: 'Fresh papers' })).toBeInViewport();
});

test('Refresh works by keyboard and keeps the focus', async ({ page }) => {
  await page.goto('/');
  await refresh(page).focus();
  await page.keyboard.press('Enter');
  await expect(items(page)).toHaveCount(6);
  await expect(refresh(page)).toBeFocused();
});

test('a long unbroken title does not make the page scroll sideways', async ({ page }) => {
  const long = structuredClone(real['2026-12'][0]);
  long.paper.title = 'x'.repeat(400);
  long.paper.upvotes = 123_456;
  await respond(page, answer({ '2026-12': [long] }));
  await page.goto('/');
  await refresh(page).click();
  await expect(items(page)).toHaveCount(1);
  for (const width of [page.viewportSize().width, 320, 700]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`)
      .toBeLessThanOrEqual(0);
  }
});
