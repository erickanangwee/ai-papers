// Unit tests: storage is passed in, so these need no browser. The stand-ins below
// are deliberate: a blocked or full localStorage cannot be produced on demand.
// Session 4 tests the real localStorage, in a browser, across a reload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, countRead, loadRead, saveRead, withMark } from '../src/progress.js';

const EMPTY = new Set();

// Like localStorage: text values, and null for a missing key.
function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
    keys: () => [...values.keys()],
  };
}
const fail = (name) => () => { throw new DOMException('no', name); };

test('a first visit has nothing read and no problem', () => {
  assert.deepEqual(loadRead(() => memoryStorage()), { read: EMPTY, status: 'ok' });
});

test('saved marks load again, under a key with the project prefix', () => {
  const storage = memoryStorage();
  assert.equal(saveRead(() => storage, new Set(['adam', 'bert'])), 'ok');
  assert.deepEqual(loadRead(() => storage), { read: new Set(['adam', 'bert']), status: 'ok' });
  assert.deepEqual(storage.keys(), [STORAGE_KEY]);
  assert.match(STORAGE_KEY, /^ai-papers:/);
});

for (const text of ['', '{"adam', 'null', '{"adam":true}', '"adam"', '["adam",7]']) {
  test(`corrupt storage is reported, not thrown: ${JSON.stringify(text)}`, () => {
    const storage = memoryStorage({ [STORAGE_KEY]: text });
    assert.deepEqual(loadRead(() => storage), { read: EMPTY, status: 'corrupt' });
    assert.equal(storage.getItem(STORAGE_KEY), text, 'loading must not overwrite it');
    saveRead(() => storage, new Set(['bert']));
    assert.deepEqual(loadRead(() => storage), { read: new Set(['bert']), status: 'ok' });
  });
}

test('blocked storage is reported, whether reading the property or using it fails', () => {
  const blocked = fail('SecurityError');
  for (const getStorage of [blocked, () => ({ getItem: blocked, setItem: blocked }), () => null]) {
    assert.deepEqual(loadRead(getStorage), { read: EMPTY, status: 'unavailable' });
    assert.equal(saveRead(getStorage, new Set(['adam'])), 'unavailable');
  }
});

test('full storage still loads old marks but reports the failed save', () => {
  const storage = { ...memoryStorage({ [STORAGE_KEY]: '["adam"]' }), setItem: fail('QuotaExceededError') };
  assert.deepEqual(loadRead(() => storage), { read: new Set(['adam']), status: 'ok' });
  assert.equal(saveRead(() => storage, new Set(['adam', 'bert'])), 'unavailable');
});

test('withMark adds and removes marks without changing the original', () => {
  const read = new Set(['adam']);
  assert.deepEqual(withMark(read, 'bert', true), new Set(['adam', 'bert']));
  assert.deepEqual(withMark(read, 'adam', true), new Set(['adam']));
  assert.deepEqual(withMark(read, 'adam', false), EMPTY);
  assert.deepEqual(withMark(read, 'bert', false), new Set(['adam']));
  assert.deepEqual(read, new Set(['adam']));
});

test('countRead counts the listed papers', () => {
  const papers = [{ id: 'adam' }, { id: 'bert' }, { id: 'clip' }];
  assert.deepEqual(countRead(papers, new Set(['adam', 'clip'])), { done: 2, total: 3 });
});

test('countRead gives 0 of 0 for an empty track', () => {
  assert.deepEqual(countRead([], new Set(['adam'])), { done: 0, total: 0 });
});

test('a removed paper is not counted, but its mark is kept in case it returns', () => {
  const storage = memoryStorage({ [STORAGE_KEY]: '["adam","removed"]' });
  const { read } = loadRead(() => storage);
  assert.deepEqual(countRead([{ id: 'adam' }], read), { done: 1, total: 1 });
  saveRead(() => storage, withMark(read, 'adam', false));
  assert.deepEqual(loadRead(() => storage).read, new Set(['removed']));
});
