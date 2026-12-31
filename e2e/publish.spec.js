// Integration test: GitHub Pages serves the site from /ai-papers/, not from /.
// A path such as "/styles.css" works on the dev server and breaks only there.
import { createServer } from 'node:http';
import { expect } from '@playwright/test';
import { createSiteServer } from '../scripts/serve.mjs';
import { ROOT, test } from './server.js';

const BASE = '/ai-papers';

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
