// What:  settings for the browser tests in e2e/.
// Why:   every test runs at a desktop and a phone width, so a layout that only
//        works at one of them fails.
// Where: read by `npm run test:browser`. Development only, never deployed.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  timeout: 15_000, // a passing test takes a few seconds, so fail well before the default 30
  forbidOnly: true, // a leftover test.only would silently skip everything else
  outputDir: 'node_modules/.cache/playwright', // already ignored by git
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
});
