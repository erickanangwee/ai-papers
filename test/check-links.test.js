// Unit tests cover comparing and parsing: they are pure, and the arXiv fixture is
// a saved real response (it asked for a third, made-up ID, which arXiv left out).
// Integration tests cover checkPage over real HTTP against a local server, because
// status codes, headers and timeouts are where a mocked fetch would mislead.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { arxivId, checkArxiv, checkPage, compare, parseArxiv } from '../scripts/check-links.mjs';

const paper = {
  id: 'adam', title: 'Adam: A Method for Stochastic Optimization', authors: 'Kingma and Ba',
  date: '2014-12-22', url: 'https://arxiv.org/abs/1412.6980',
};
const source = {
  title: 'Adam: A Method for Stochastic Optimization', authors: ['Diederik P. Kingma', 'Jimmy Ba'],
  date: '2014-12-22',
};

test('compare accepts a match, ignoring case, accents and punctuation', () => {
  assert.deepEqual(compare(paper, source), []);
  assert.deepEqual(compare({ ...paper, title: 'ADAM - a method for stochastic optimization' }, source), []);
  assert.deepEqual(compare({ ...paper, authors: 'Ducharme' }, { ...source, authors: ['Ducharmé, R'] }), []);
});

test('compare accepts a less precise date than the source, but not a more precise one', () => {
  assert.deepEqual(compare({ ...paper, date: '2014' }, source), []);
  assert.deepEqual(compare({ ...paper, date: '2014-12' }, source), []);
  assert.match(compare(paper, { ...source, date: '2014-12' })[0], /date/);
});

for (const [field, value] of [['title', 'Adam'], ['date', '2015-12-22'], ['authors', 'Ba and Kingma'],
  ['authors', 'Kingma'], ['authors', 'Kingma et al.']]) {
  test(`compare reports a wrong ${field}: ${value}`, () => {
    const problems = compare({ ...paper, [field]: value }, source);
    assert.equal(problems.length, 1);
    assert.match(problems[0], new RegExp(field));
  });
}

test('compare expects "et al." for three or more authors', () => {
  const three = { ...source, authors: ['Kingma', 'Ba', 'Someone'] };
  assert.deepEqual(compare({ ...paper, authors: 'Kingma et al.' }, three), []);
  assert.match(compare(paper, three)[0], /authors/);
});

test('arxivId reads abstract pages only', () => {
  assert.equal(arxivId('https://arxiv.org/abs/1412.6980'), '1412.6980');
  for (const url of ['https://arxiv.org/pdf/1412.6980', 'https://arxiv.org/abs/1412.6980v9',
    'https://arxiv.org.evil.com/abs/1412.6980', 'https://example.com/']) {
    assert.equal(arxivId(url), null);
  }
});

test('parseArxiv reads a real response, using the first release date', async () => {
  const found = parseArxiv(await readFile(join(import.meta.dirname, 'fixtures', 'arxiv.xml'), 'utf8'));
  assert.deepEqual([...found.keys()].sort(), ['1412.6980', '2203.11171']);
  assert.deepEqual(found.get('1412.6980'), source); // published 2014, last updated 2017
});

test('checkArxiv calls a paper arXiv does not return broken', () => {
  const found = new Map([['1412.6980', source]]);
  assert.equal(checkArxiv(paper, found).status, 'ok');
  assert.equal(checkArxiv({ ...paper, title: 'Other' }, found).status, 'broken');
  assert.match(checkArxiv(paper, new Map()).detail, /not found/);
});

// --- integration ---

const HTML = { 'Content-Type': 'text/html' };
const tags = `<meta content="Cats &amp; Dogs: It&#39;s Big" name="citation_title"/>
  <meta name="citation_author" content="Doe, Jane"><meta name="citation_publication_date" content="1998/11">`;
const ROUTES = {
  '/good': [200, HTML, tags],
  '/untagged': [200, HTML, '<title>Just a moment...</title>'],
  '/paper.pdf': [200, { 'Content-Type': 'application/pdf' }, '%PDF-1.4'],
  '/moved': [302, { Location: '/good' }, ''],
  '/blocked': [403, HTML, ''],
  '/busy': [429, HTML, ''],
  '/missing': [404, HTML, ''],
};
let server;

before(async () => {
  server = createServer((req, res) => {
    if (req.url === '/hang') return; // never answers
    const [status, headers, body] = ROUTES[req.url];
    res.writeHead(status, headers).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const check = (path, changes = {}, timeout) => checkPage({
  title: "Cats & Dogs: It's Big", authors: 'Doe', date: '1998-11',
  url: `http://127.0.0.1:${server.address().port}${path}`, ...changes,
}, timeout);

for (const [path, status] of [['/good', 'ok'], ['/moved', 'ok'], ['/untagged', 'by hand'],
  ['/paper.pdf', 'by hand'], ['/blocked', 'by hand'], ['/busy', 'by hand'], ['/missing', 'broken']]) {
  test(`checkPage: ${path} is ${status}`, async () => {
    assert.equal((await check(path)).status, status);
  });
}

test('checkPage: a live page for a different paper is broken', async () => {
  const { status, detail } = await check('/good', { title: 'Birds' });
  assert.equal(status, 'broken');
  assert.match(detail, /title/);
});

test('checkPage: no answer in time, or no server, is broken rather than a crash', async () => {
  assert.equal((await check('/hang', {}, 100)).status, 'broken');
  assert.equal((await check('', { url: 'http://127.0.0.1:1/' })).status, 'broken');
});
