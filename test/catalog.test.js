// Unit tests: validateCatalog is pure, so these need no files, network or browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchPapers, sortPapers, validateCatalog } from '../src/catalog.js';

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

test('accepts a paper marked early', () => {
  assert.doesNotThrow(() => validateCatalog(withPaper({ early: true })));
});

// "early": false could work, but one spelling per meaning keeps the file easy to search.
for (const early of [false, 'true', 1, null]) {
  test(`rejects early: ${JSON.stringify(early)}`, () => {
    assert.throws(() => validateCatalog(withPaper({ early })), /early must be true or left out/);
  });
}

test('reports every problem at once', () => {
  assert.throws(() => validateCatalog(withPaper({ date: 'soon', url: 'nope', track: 'x' })),
    (error) => ['date', 'url', 'unknown track'].every((text) => error.message.includes(text)));
});

// --- sorting ---

const ids = (papers) => papers.map(({ id }) => id);

test('sorts earliest first, with a less precise date before a more precise one', () => {
  const dates = ['2015-12-10', '2016', '2015', '1958', '2015-12', '2015-02'];
  assert.deepEqual(sortPapers(dates.map((date) => ({ title: 'T', date }))).map(({ date }) => date),
    ['1958', '2015', '2015-02', '2015-12', '2015-12-10', '2016']);
});

test('breaks date ties by title, ignoring case and accents', () => {
  const titles = ['Zebra', 'beta', 'Éclair', 'Alpha', 'Fig'];
  assert.deepEqual(sortPapers(titles.map((title) => ({ title, date: '2020' }))).map(({ title }) => title),
    ['Alpha', 'beta', 'Éclair', 'Fig', 'Zebra']);
});

test('sorting returns a new list and leaves the original alone', () => {
  const papers = [{ title: 'B', date: '2020' }, { title: 'A', date: '2010' }];
  const copy = structuredClone(papers);
  assert.notEqual(sortPapers(papers), papers);
  assert.deepEqual(papers, copy);
  assert.deepEqual(sortPapers([]), []);
});

// --- search ---

const shelf = [
  { ...paper, id: 'ppo', title: 'Proximal Policy Optimization Algorithms', authors: 'Schulman et al.', date: '2017-07-20', why: 'A stable method.' },
  { ...paper, id: 'chain-of-thought', title: 'Chain-of-Thought Prompting', authors: 'Wei et al.', date: '2022-01-28', why: 'Worked examples help.' },
  { ...paper, id: 'term-specificity', title: 'Term Specificity', authors: 'Spärck Jones', date: '1972', why: 'Rare words count for more.' },
];

for (const [query, expected, reason] of [
  ['PROXIMAL', ['ppo'], 'any case'],
  ['sparck', ['term-specificity'], 'an unaccented query for an accented name'],
  ['Spa\u0308rck', ['term-specificity'], 'an accent typed as a separate character'],
  ['ppo', ['ppo'], 'a common name found only in the id'],
  ['rare words', ['term-specificity'], 'the note'],
  ['2022', ['chain-of-thought'], 'the year'],
  ['chain of thought', ['chain-of-thought'], 'spaces for hyphens'],
  ['chain-of-thought', ['chain-of-thought'], 'hyphens as written'],
  ['prompt', ['chain-of-thought'], 'the start of a word, as someone types'],
  ['schulman 2017', ['ppo'], 'words from different fields'],
  ['jones term', ['term-specificity'], 'words in any order'],
  ['schulman 1972', [], 'nothing unless every word matches'],
  ['algorithms-schulman', [], 'no phrase that runs from one field into the next'],
  ['go', [], 'nothing from the middle of a word (al-go-rithms)'],
  ['28', [], 'nothing from the day of the month'],
  ['.*', ['ppo', 'chain-of-thought', 'term-specificity'], 'everything for punctuation alone, not as a pattern'],
  ['zzz', [], 'nothing when there are no results'],
  ['  ', ['ppo', 'chain-of-thought', 'term-specificity'], 'everything, in the given order, for a blank query'],
]) {
  test(`search ${JSON.stringify(query)} matches ${reason}`, () => {
    assert.deepEqual(ids(searchPapers(shelf, query)), expected);
  });
}

test('search rejects a query that is not text', () => {
  for (const query of [undefined, null, 7]) {
    assert.throws(() => searchPapers(shelf, query), { name: 'TypeError', message: /query must be text/ });
  }
});
