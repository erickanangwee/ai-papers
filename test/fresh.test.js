// Unit tests: pure functions, with the clock and storage passed in. The network is
// tested in e2e/fresh.spec.js, because CORS, CSP and timeouts exist only in a browser.
// The fixture holds seven entries cut from real responses for 2026-12 and 2026-11,
// saved on 2026-12-30. Only the fields near the ones we read were kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRESH_KEY, OTHER, arxivUrl, loadFeed, monthsToFetch, readFeed, saveFeed } from '../src/fresh.js';

const read = (...path) => JSON.parse(readFileSync(join(import.meta.dirname, ...path), 'utf8'));
const real = read('fixtures', 'daily-papers.json');
const { tracks } = read('..', 'data', 'papers.json');
const NOW = Date.parse('2026-12-30T18:00:00Z');

// A real entry with some of its paper fields changed.
const entry = (changes = {}) => ({ ...real['2026-12'][0], paper: { ...real['2026-12'][0].paper, ...changes } });
const good = entry({ id: '2612.00001' });
const parse = (...entries) => readFeed(entries, tracks, NOW);
const trackOf = (title, summary = '') => parse(entry({ title, summary })).papers[0].track;

test('the real response becomes a list sorted by upvotes, without papers over 30 days old', () => {
  const { papers, skipped } = readFeed([...real['2026-11'], ...real['2026-12']], tracks, NOW);
  assert.equal(skipped, 0);
  assert.deepEqual(papers.map(({ id, upvotes }) => [id, upvotes]), [
    ['2612.22573', 303], ['2612.41291', 258], ['2612.23279', 256],
    ['2612.39766', 245], ['2612.37536', 229], ['2611.35081', 117],
  ]);
  assert.deepEqual(papers[1], {
    id: '2612.41291',
    title: '3DGameAgentBench: Evaluating Coding Agents under Changing Game Requirements',
    authors: `${real['2026-12'][1].paper.authors[0].name} et al.`,
    listed: '2026-12-25',
    upvotes: 258,
    track: 'agents',
  });
});

test('months to fetch are the ones the 30-day window touches', () => {
  const months = (date) => monthsToFetch(Date.parse(`${date}T12:00:00Z`));
  assert.deepEqual(months('2026-12-30'), ['2026-12', '2026-11']);
  assert.deepEqual(months('2027-01-01'), ['2027-01', '2026-12'], 'January rolls back a year');
  assert.deepEqual(months('2026-12-31'), ['2026-12']);
  assert.deepEqual(months('2027-03-01'), ['2027-03', '2027-02', '2027-01'], 'February is short');
});

test('the 30-day window includes its first day and not the day before', () => {
  const listed = (day) => entry({ id: `2612.000${day.slice(-2)}`, submittedOnDailyAt: `${day}T00:00:00.000Z` });
  const { papers, skipped } = parse(listed('2026-11-30'), listed('2026-11-29'));
  assert.deepEqual(papers.map((paper) => paper.listed), ['2026-11-30']);
  assert.equal(skipped, 0, 'an old paper is not a malformed one');
});

test('a paper listed twice appears once, with its higher vote count', () => {
  const { papers } = parse(entry({ upvotes: 5 }), entry({ upvotes: 9 }), entry({ upvotes: 7 }));
  assert.deepEqual(papers.map(({ upvotes }) => upvotes), [9]);
});

test('authors read "A", "A and B" or "A et al."', () => {
  const authors = (...names) => parse(entry({ authors: names.map((name) => ({ name })) })).papers[0].authors;
  assert.equal(authors('Ada L'), 'Ada L');
  assert.equal(authors('Ada L', 'Alan T'), 'Ada L and Alan T');
  assert.equal(authors('Ada L', 'Alan T', 'Grace H'), 'Ada L et al.');
});

for (const [name, bad] of Object.entries({
  'null': null,
  'text': 'paper',
  'no paper': {},
  'no title': entry({ title: undefined }),
  'blank title': entry({ title: '  ' }),
  'title is a list': entry({ title: ['x'] }),
  'authors missing': entry({ authors: undefined }),
  'no authors': entry({ authors: [] }),
  'author without a name': entry({ authors: [{ name: 'Ada' }, {}] }),
  'null author': entry({ authors: [null] }),
  'date missing': entry({ submittedOnDailyAt: undefined }),
  'impossible date': entry({ submittedOnDailyAt: '2026-12-32T00:00:00.000Z' }),
  'date is a number': entry({ submittedOnDailyAt: NOW }),
  'upvotes as text': entry({ upvotes: '9' }),
  'negative upvotes': entry({ upvotes: -1 }),
  'summary is an object': entry({ summary: {} }),
  'id missing': entry({ id: undefined }),
  'id is a number': entry({ id: 2612.22573 }),
  'id is a script link': entry({ id: 'javascript:alert(1)' }),
  'id climbs out of /abs/': entry({ id: '../../evil' }),
  'id with a suffix': entry({ id: '2612.22573?x=1' }),
  'id with a new line': entry({ id: '2612.22573\n' }),
  'id with month 13': entry({ id: '2613.22573' }),
})) {
  test(`a malformed entry is skipped and counted: ${name}`, () => {
    const { papers, skipped } = parse(bad, good);
    assert.deepEqual(papers.map(({ id }) => id), ['2612.00001']);
    assert.equal(skipped, 1);
  });
}

test('a missing summary is fine, because it only helps to choose a track', () => {
  assert.equal(parse(entry({ title: 'Robot agents', summary: undefined })).papers[0].track, 'agents');
});

test('HTML in a title stays plain text, exactly as sent', () => {
  const title = '<img src=x onerror=alert(1)> & <b>bold</b>';
  assert.equal(parse(entry({ title })).papers[0].title, title);
});

test('an answer with nothing usable throws, so it cannot replace a good saved list', () => {
  for (const answer of [{ error: 'no' }, null, 'x', [null, {}]]) {
    assert.throws(() => readFeed(answer, tracks, NOW), /format/);
  }
  assert.throws(() => readFeed([], tracks, NOW), /no papers/);
  assert.throws(() => parse(entry({ submittedOnDailyAt: '2026-01-01T00:00:00.000Z' })), /no papers/);
});

test('the track comes from keywords, and the title outweighs the summary', () => {
  assert.equal(trackOf('Faster Diffusion'), 'diffusion');
  assert.equal(trackOf('Untitled', 'We study quantization.'), 'efficiency');
  assert.equal(trackOf('Quantization in practice', 'An agent. Another agent.'), 'efficiency');
  assert.equal(trackOf('A Chain-of-Thought study'), 'reasoning', 'hyphens do not matter');
  assert.equal(trackOf('A cooking study'), OTHER);
  assert.equal(trackOf('Storage and paragraphs'), OTHER, '"rag" must not match inside a word');
});

test('links are built only from well-formed arXiv ids', () => {
  assert.equal(arxivUrl('2612.22573'), 'https://arxiv.org/abs/2612.22573');
  assert.throws(() => arxivUrl('javascript:alert(1)'), TypeError);
});

// ---- The saved copy ----

function memoryStorage(text = null) {
  const values = new Map(text === null ? [] : [[FRESH_KEY, text]]);
  return () => ({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } });
}
const feed = { ...parse(good), loadedAt: NOW };

test('a feed survives saving and loading, under a key with the project prefix', () => {
  const storage = memoryStorage();
  assert.equal(loadFeed(storage), null, 'nothing saved yet');
  saveFeed(storage, feed);
  assert.deepEqual(loadFeed(storage), feed);
  assert.match(FRESH_KEY, /^ai-papers:/);
});

for (const [name, saved] of Object.entries({
  'not JSON': '{broken',
  'null': 'null',
  'no papers': JSON.stringify({ ...feed, papers: [] }),
  'bad time': JSON.stringify({ ...feed, loadedAt: 'yesterday' }),
  'time out of range': JSON.stringify({ ...feed, loadedAt: 1e300 }),
  'bad count': JSON.stringify({ ...feed, skipped: '<b>' }),
  'hostile id': JSON.stringify({ ...feed, papers: [{ ...feed.papers[0], id: 'javascript:alert(1)' }] }),
  'missing title': JSON.stringify({ ...feed, papers: [{ ...feed.papers[0], title: undefined }] }),
})) {
  test(`a damaged saved feed throws: ${name}`, () => {
    assert.throws(() => loadFeed(memoryStorage(saved)));
  });
}

test('blocked storage throws, so the page can say the list is not saved', () => {
  const blocked = () => { throw new DOMException('no', 'SecurityError'); };
  assert.throws(() => loadFeed(blocked), { name: 'SecurityError' });
  assert.throws(() => saveFeed(blocked, feed), { name: 'SecurityError' });
});
