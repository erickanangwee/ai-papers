// Integration tests: ways GitHub Pages differs from the dev server, so a mistake
// would break only the published site.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { createSiteServer } from '../scripts/serve.mjs';
import { ROOT, test } from './server.js';

const BASE = '/ai-papers';

// Pages serves the site from /ai-papers/, so a path such as "/styles.css" fails there.
test('works from a subfolder, as on GitHub Pages', async ({ page }) => {
  const site = createSiteServer(ROOT);
  const pages = createServer((req, res) => {
    if (!req.url.startsWith(`${BASE}/`)) return res.writeHead(404).end();
    req.url = req.url.slice(BASE.length);
    site.emit('request', req, res);
  });
  await new Promise((resolve) => pages.listen(0, '127.0.0.1', resolve));

  try {
    const failed = [];
    page.on('response', (response) => { if (!response.ok()) failed.push(response.url()); });
    await page.goto(`http://127.0.0.1:${pages.address().port}${BASE}/`);
    await expect(page.locator('main li').first()).toBeVisible();
    // Resolves once the fonts have loaded or failed, so a missing font is seen too.
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    // Browsers ask for /favicon.ico at the domain root, which the site does not control.
    expect(failed.filter((url) => !url.endsWith('/favicon.ico'))).toEqual([]);
  } finally {
    pages.closeAllConnections();
    await new Promise((resolve) => pages.close(resolve));
  }
});

// Pages lets browsers reuse files for 10 minutes without asking. The dev server sends
// no-store, and page.route() turns the browser's cache off, so this needs a real server.
test('a newly published paper list shows on the next visit', async ({ page }) => {
  const catalog = JSON.parse(readFileSync(join(ROOT, 'data', 'papers.json'), 'utf8'));
  let papers = catalog.papers.slice(1); // an older list, one paper shorter
  const answers = [];
  const site = createSiteServer(ROOT);
  const pages = createServer((req, res) => {
    if (req.url !== '/data/papers.json') return site.emit('request', req, res);
    const etag = `"${papers.length}"`;
    const status = req.headers['if-none-match'] === etag ? 304 : 200;
    answers.push(status);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=600', ETag: etag });
    res.end(status === 200 ? JSON.stringify({ ...catalog, papers }) : undefined);
  });
  await new Promise((resolve) => pages.listen(0, '127.0.0.1', resolve));

  try {
    const visit = async () => {
      await page.goto('about:blank');
      await page.goto(`http://127.0.0.1:${pages.address().port}/`);
      await expect(page.locator('#summary')).toContainText(`${papers.length} papers in`);
    };
    await visit();
    await visit();
    ({ papers } = catalog);
    await visit();
    // 304 means "unchanged, use your copy", so the check costs almost nothing.
    expect(answers).toEqual([200, 304, 200]);
  } finally {
    pages.closeAllConnections();
    await new Promise((resolve) => pages.close(resolve));
  }
});
