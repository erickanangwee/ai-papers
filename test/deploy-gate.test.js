// TEMPORARY, Session 6: fails on purpose, to prove that a failing test stops the
// deploy job in publish.yml. Remove it by reverting its commit.
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('deploy gate: this failure must block publishing', () => {
  assert.fail('deliberate failure');
});
