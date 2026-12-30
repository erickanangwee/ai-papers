// What:  compares every paper in data/papers.json with its source: is the link
//        alive, and do the title, authors and date match?
// Why:   a dead link is easy to spot, but a live link to the wrong paper is not.
// Where: run by hand with `npm run check-links` after editing papers.json. It
//        needs the network, so it is not part of `npm test`. Its functions are
//        imported by test/check-links.test.js.
//
// Results: "ok", "by hand" (alive or blocking scripts, so a person must look)
// and "broken". Only "broken" makes the command fail.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { validateCatalog } from '../src/catalog.js';

const ARXIV_API = 'https://export.arxiv.org/api/query';
const ARXIV_BATCH = 50;
const ARXIV_GAP_MS = 3000; // arXiv's API terms: one request every three seconds
const TIMEOUT_MS = 30_000;

// Sites answer scripts with these while still working in a browser.
const BLOCKED = new Set([202, 401, 403, 429, 503]);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) => text
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, dec, hex, name) =>
    name ? ENTITIES[name] ?? whole : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)))
  .replace(/\s+/g, ' ').trim();

// "Réjean" -> "rejean": sources disagree about accents, case and punctuation.
const plain = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "A", "A and B", or "A et al." for three or more. Names are surnames.
function authorsMatch(listed, found) {
  const names = listed.replace(/ et al\.$/, '').split(' and ');
  const countOk = listed.endsWith(' et al.')
    ? names.length === 1 && found.length > 2
    : names.length === found.length;
  return countOk && names.every((name, i) => plain(found[i]).includes(plain(name)));
}

/** Lists the ways a catalog paper disagrees with its source. */
export function compare(paper, source) {
  return [
    ...(plain(paper.title) === plain(source.title) ? [] : [`title is "${source.title}"`]),
    ...(authorsMatch(paper.authors, source.authors) ? []
      : [`authors are ${source.authors.slice(0, 3).join('; ')} (${source.authors.length} in all)`]),
    // "2014" agrees with "2014-12-22", but claiming a day the source lacks does not.
    ...(source.date.startsWith(paper.date) ? [] : [`date is ${source.date || 'not given'}`]),
  ];
}

const verdict = (problems) => (problems.length === 0
  ? { status: 'ok', detail: '' }
  : { status: 'broken', detail: `source disagrees: ${problems.join('; ')}` });

export const arxivId = (url) => /^https:\/\/arxiv\.org\/abs\/(\d{4}\.\d{4,5})$/.exec(url)?.[1] ?? null;

// Node has no XML parser. Regexes are enough for this one machine-made format,
// and the fixture test will fail if they stop matching it.
export function parseArxiv(xml) {
  const texts = (entry, tag) =>
    [...entry.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map((match) => decode(match[1]));
  return new Map([...xml.matchAll(/<entry>.*?<\/entry>/gs)].map(([entry]) => [
    /\/abs\/([\d.]+)/.exec(texts(entry, 'id')[0])?.[1],
    {
      title: texts(entry, 'title')[0],
      authors: texts(entry, 'name'),
      date: texts(entry, 'published')[0].slice(0, 10), // version 1, not the latest
    },
  ]));
}

export function checkArxiv(paper, found) {
  const source = found.get(arxivId(paper.url));
  return source ? verdict(compare(paper, source)) : { status: 'broken', detail: 'not found on arXiv' };
}

async function fetchArxiv(ids) {
  const found = new Map();
  // Each pass handles ids[start .. start + ARXIV_BATCH - 1]; slice stops at the end.
  for (let start = 0; start < ids.length; start += ARXIV_BATCH) {
    if (start > 0) await sleep(ARXIV_GAP_MS);
    const batch = ids.slice(start, start + ARXIV_BATCH);
    const res = await fetch(`${ARXIV_API}?max_results=${ARXIV_BATCH}&id_list=${batch.join(',')}`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`arXiv API answered HTTP ${res.status}. Try again later.`);
    for (const [id, source] of parseArxiv(await res.text())) found.set(id, source);
  }
  return found;
}

// Journals publish citation_* tags for Google Scholar.
function parseCitation(html) {
  const tags = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => tag);
  const values = (name) => tags
    .filter((tag) => new RegExp(`name=["']${name}["']`, 'i').test(tag))
    .map((tag) => decode(/content=(["'])(.*?)\1/is.exec(tag)?.[2] ?? ''));
  return {
    title: values('citation_title')[0],
    authors: values('citation_author'),
    date: (values('citation_publication_date')[0] ?? '').replaceAll('/', '-'),
  };
}

/** Checks one non-arXiv link. Never throws for a network failure: it reports it. */
export async function checkPage(paper, timeout = TIMEOUT_MS) {
  try {
    const res = await fetch(paper.url, { signal: AbortSignal.timeout(timeout) });
    const type = res.headers.get('content-type') ?? '';
    if (BLOCKED.has(res.status) || (res.ok && !type.includes('html'))) {
      await res.body?.cancel(); // do not download whole PDFs
      return { status: 'by hand', detail: res.ok ? `alive, but is ${type}` : `HTTP ${res.status}` };
    }
    if (!res.ok) return { status: 'broken', detail: `HTTP ${res.status}` };
    const source = parseCitation(await res.text());
    return source.title ? verdict(compare(paper, source))
      : { status: 'by hand', detail: 'alive, but has no citation tags' };
  } catch (error) {
    return { status: 'broken', detail: error.cause?.message ?? error.message };
  }
}

if (import.meta.main) {
  const file = join(import.meta.dirname, '..', 'data', 'papers.json');
  const { papers } = validateCatalog(JSON.parse(await readFile(file, 'utf8')));
  const ids = papers.map((paper) => arxivId(paper.url)).filter(Boolean);

  // Different sites, so pages can load at once while the arXiv requests wait their turn.
  const arxiv = fetchArxiv(ids);
  const results = await Promise.all(papers.map(async (paper) => ({
    paper, ...(arxivId(paper.url) ? checkArxiv(paper, await arxiv) : await checkPage(paper)),
  })));

  const groups = Object.groupBy(results, (result) => result.status);
  for (const status of ['by hand', 'broken']) {
    for (const { paper, detail } of groups[status] ?? []) {
      console.log(`${status}: ${paper.id}\n  ${paper.url}\n  ${detail}`);
    }
  }
  const count = (status) => groups[status]?.length ?? 0;
  console.log(`${papers.length} papers: ${count('ok')} ok, ${count('by hand')} by hand, ${count('broken')} broken`);
  process.exitCode = count('broken') > 0 ? 1 : 0;
}
