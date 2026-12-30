// Unit tests: validateCatalog is pure, so these need no files, network or browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCatalog } from '../src/catalog.js';

const track = { id: 'vision', name: 'Vision', blurb: 'Seeing.', keywords: ['image'] };
const paper = {
  id: 'resnet', track: 'vision', title: 'ResNet', authors: 'He et al.',
  date: '2015-12', url: 'https://arxiv.org/abs/1512.03385', why: 'Depth.',
};

// A valid catalog with one paper, whose fields can be overridden per test.
const withPaper = (overrides) => ({ tracks: [track], papers: [{ ...paper, ...overrides }] });
const withTrack = (overrides) => ({ tracks: [{ ...track, ...overrides }], papers: [paper] });

test('returns a valid catalog unchanged', () => {
  const catalog = withPaper({});
  assert.equal(validateCatalog(catalog), catalog);
});

for (const bad of [null, [], 'text', {}, { tracks: [] }, { tracks: [], papers: {} }]) {
  test(`rejects the wrong top-level shape: ${JSON.stringify(bad)}`, () => {
    assert.throws(() => validateCatalog(bad), TypeError);
  });
}

for (const field of Object.keys(paper)) {
  test(`rejects a paper whose ${field} is missing, blank or not text`, () => {
    for (const value of [undefined, '  ', 42]) {
      assert.throws(() => validateCatalog(withPaper({ [field]: value })),
        new RegExp(`${field} must be non-empty text`));
    }
  });
}

for (const field of ['id', 'name', 'blurb']) {
  test(`rejects a track with no ${field}`, () => {
    assert.throws(() => validateCatalog(withTrack({ [field]: undefined })),
      new RegExp(`${field} must be non-empty text`));
  });
}

test('rejects missing, empty or non-text keywords', () => {
  for (const keywords of [undefined, [], 'image', ['image', ''], [7]]) {
    assert.throws(() => validateCatalog(withTrack({ keywords })), /keywords must be/);
  }
});

test('rejects entries that are not objects', () => {
  assert.throws(() => validateCatalog({ tracks: [track], papers: [null] }), /papers\[0\].*object/);
  assert.throws(() => validateCatalog({ tracks: ['vision'], papers: [] }), /tracks\[0\].*object/);
});

for (const date of ['1958', '2015-12', '2015-12-10', '2024-02-29']) {
  test(`accepts date ${date}`, () => {
    assert.doesNotThrow(() => validateCatalog(withPaper({ date })));
  });
}

for (const date of ['15', '2015-1', '2015/12', 'Dec 2015', '2015-13', '2015-00',
  '2023-02-29', '2023-02-30', '2015-12-10T00:00', '2015-12\n']) {
  test(`rejects date ${JSON.stringify(date)}`, () => {
    assert.throws(() => validateCatalog(withPaper({ date })), /date/);
  });
}

test('rejects duplicate paper and track ids', () => {
  assert.throws(() => validateCatalog({ tracks: [track], papers: [paper, paper] }),
    /papers\[1\].*duplicate id "resnet"/);
  assert.throws(() => validateCatalog({ tracks: [track, track], papers: [] }),
    /tracks\[1\].*duplicate id "vision"/);
});

test('rejects an unknown track, including names built into every object', () => {
  for (const name of ['visoin', 'constructor']) {
    assert.throws(() => validateCatalog(withPaper({ track: name })), /unknown track/);
  }
});

for (const url of ['http://arxiv.org/abs/1', 'javascript:alert(1)', '//arxiv.org/abs/1', 'arxiv.org']) {
  test(`rejects non-HTTPS url ${url}`, () => {
    assert.throws(() => validateCatalog(withPaper({ url })), /url must be/);
  });
}

test('reports every problem at once', () => {
  assert.throws(() => validateCatalog(withPaper({ date: 'soon', url: 'nope', track: 'x' })),
    (error) => ['date', 'url', 'unknown track'].every((text) => error.message.includes(text)));
});
