// Integration test: reads the real workflow file, because a copy of its file
// list here could drift from what is actually published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SITE_ENTRIES } from '../scripts/serve.mjs';

const WORKFLOW = join(import.meta.dirname, '..', '.github', 'workflows', 'publish.yml');

test('publishes exactly the files the dev server serves', async () => {
  const copy = (await readFile(WORKFLOW, 'utf8')).match(/cp -r (.+) _site\s/);
  assert.ok(copy, 'publish.yml has no "cp -r ... _site" line');
  assert.deepEqual(copy[1].split(' ').sort(), [...SITE_ENTRIES].sort());
});
