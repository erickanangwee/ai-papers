// What:  the Playwright test object, extended with a private copy of the dev server.
// Why:   both browser test files need the real site on a free port.
// Where: imported by e2e/*.spec.js. Development only, never deployed.
import { test as base } from '@playwright/test';
import { join } from 'node:path';
import { createSiteServer } from '../scripts/serve.mjs';

export const ROOT = join(import.meta.dirname, '..');

export const test = base.extend({
  // Each worker gets its own server on a free port, so port 3000 is never touched.
  siteURL: [async ({}, use) => {
    const server = createSiteServer(ROOT);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await use(`http://127.0.0.1:${server.address().port}`);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }, { scope: 'worker' }],
  baseURL: async ({ siteURL }, use) => use(siteURL),
});
