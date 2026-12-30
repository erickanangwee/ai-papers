// What:  fetches recent papers from Hugging Face, checks and tags them, and keeps
//        a saved copy of the last good list.
// Why:   this is the only untrusted data on the site. Everything is checked here,
//        so the page never sees a field of the wrong type or a link it did not build.
// Where: used by src/ui.js. No DOM. Tested by test/fresh.test.js (the rules) and
//        e2e/fresh.spec.js (the network).

import { isDate, isObject, isText, plainText } from './catalog.js';

export const FRESH_KEY = 'ai-papers:fresh'; // prefixed, like the read marks
export const OTHER = 'other'; // the tag for papers that match no track

// index.html's security policy allows exactly this address. Change both together.
const API = 'https://huggingface.co/api/daily_papers';
const LIMIT = 100; // per month; the API refuses more
const TIMEOUT_MS = 15_000;
const WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;
const TITLE_WEIGHT = 5; // a keyword in the title says more than one in the summary

// New-style arXiv ids: year, month, a dot, then 4 or 5 digits.
const isArxivId = (id) => typeof id === 'string' && /^\d{2}(0[1-9]|1[0-2])\.\d{4,5}$/.test(id);
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
const isDay = (value) => typeof value === 'string' && value.length === 10 && isDate(value);

// UTC, because the API's dates are UTC.
const dayBefore = (now, days) => new Date(now - days * DAY_MS).toISOString().slice(0, 10);

/** Feed URLs are ignored. Links are built only from ids that match the pattern. */
export function arxivUrl(id) {
  if (!isArxivId(id)) throw new TypeError(`Not an arXiv id: ${id}`);
  return `https://arxiv.org/abs/${id}`;
}

/** Every month the window touches, newest first: usually two, three on 1 March. */
export function monthsToFetch(now) {
  const days = Array.from({ length: WINDOW_DAYS + 1 }, (_, ago) => dayBefore(now, ago));
  return [...new Set(days.map((day) => day.slice(0, 7)))];
}

// Counts keywords at the start of a word, so "agent" finds "agents" but "rag" does
// not find "storage". Expects text from plainText().
const countKeywords = (text, keywords) =>
  keywords.reduce((sum, keyword) => sum + ` ${text}`.split(` ${plainText(keyword)}`).length - 1, 0);

// A rough guess, good enough for browsing. On a tie, the earlier track wins.
function chooseTrack(title, summary, tracks) {
  const [titleText, summaryText] = [plainText(title), plainText(summary)];
  const best = tracks
    .map(({ id, keywords }) => ({
      id,
      score: TITLE_WEIGHT * countKeywords(titleText, keywords) + countKeywords(summaryText, keywords),
    }))
    .reduce((top, next) => (next.score > top.score ? next : top), { id: OTHER, score: 0 });
  return best.id;
}

function authorText([first, second, ...rest]) {
  if (rest.length > 0) return `${first} et al.`;
  return second ? `${first} and ${second}` : first;
}

const isPaper = (paper) => isObject(paper) && isArxivId(paper.id) && isDay(paper.listed)
  && isCount(paper.upvotes) && [paper.title, paper.authors, paper.track].every(isText);

// Turns one feed entry into our own shape, or null if any field we use is wrong.
function readEntry(entry, tracks) {
  const { id, title, authors, summary = '', submittedOnDailyAt, upvotes } = entry?.paper ?? {};
  const names = Array.isArray(authors) ? authors.map((author) => author?.name) : [];
  if (!isText(title) || names.length === 0 || !names.every(isText)) return null;
  if (typeof summary !== 'string' || typeof submittedOnDailyAt !== 'string') return null;
  const paper = {
    id,
    title,
    authors: authorText(names),
    // The day the community listed it. publishedAt is not used: it can be later
    // than this one, so it does not reliably mean the first release.
    listed: submittedOnDailyAt.slice(0, 10),
    upvotes,
    track: chooseTrack(title, summary, tracks),
  };
  return isPaper(paper) ? paper : null;
}

/**
 * Returns { papers, skipped }: recent papers with the most upvotes first, and how
 * many entries were malformed. Throws if nothing is usable, so that a changed API
 * is reported and never replaces a good saved list with an empty one.
 */
export function readFeed(entries, tracks, now) {
  if (!Array.isArray(entries)) throw new Error('Hugging Face changed its format.');
  const readable = entries.map((entry) => readEntry(entry, tracks)).filter((paper) => paper !== null);
  const skipped = entries.length - readable.length;
  if (skipped > 0 && readable.length === 0) throw new Error('Hugging Face changed its format.');

  const oldest = dayBefore(now, WINDOW_DAYS);
  const ranked = readable.filter(({ listed }) => listed >= oldest).sort((a, b) => b.upvotes - a.upvotes);
  // Ranked first, so the copy of a repeated paper that is kept has the most votes.
  const seen = new Set();
  const papers = ranked.filter(({ id }) => !seen.has(id) && seen.add(id));
  if (papers.length === 0) throw new Error(`Hugging Face sent no papers from the last ${WINDOW_DAYS} days.`);
  return { papers, skipped };
}

const HTTP_PROBLEMS = { 429: 'Hugging Face is getting too many requests. Wait a few minutes.' };

function networkProblem(error) {
  if (error.name === 'TimeoutError') return 'Hugging Face took too long to answer.';
  if (error instanceof SyntaxError) return 'Hugging Face changed its format.'; // not JSON
  // Browsers do not say whether this was the network, DNS or a missing CORS header.
  return 'Hugging Face couldn’t be reached.';
}

async function fetchMonth(month, signal) {
  let response;
  let entries;
  try {
    // no-cache: ask the server every time, or Refresh might show a stored answer.
    response = await fetch(`${API}?month=${month}&limit=${LIMIT}`, { signal, cache: 'no-cache' });
    if (response.ok) entries = await response.json();
  } catch (error) {
    throw new Error(networkProblem(error), { cause: error });
  }
  if (!response.ok) {
    throw new Error(HTTP_PROBLEMS[response.status] ?? `Hugging Face answered with an error (HTTP ${response.status}).`);
  }
  if (!Array.isArray(entries)) throw new Error('Hugging Face changed its format.');
  return entries;
}

/**
 * Returns { papers, skipped, loadedAt }. Throws an Error whose message can be shown
 * to the reader. One failed month fails it all: half a list would look complete.
 */
export async function fetchFeed(tracks, now = Date.now()) {
  const signal = AbortSignal.timeout(TIMEOUT_MS); // one limit, shared by every month
  const months = await Promise.all(monthsToFetch(now).map((month) => fetchMonth(month, signal)));
  return { ...readFeed(months.flat(), tracks, now), loadedAt: now };
}

/** Saves the last good feed. Throws if storage is blocked or full. */
export function saveFeed(getStorage, feed) {
  getStorage().setItem(FRESH_KEY, JSON.stringify(feed));
}

/**
 * Returns the saved feed, or null if none was ever saved. Throws if storage is
 * blocked or the copy is damaged. It is checked again because every site on the
 * same github.io address can write to this storage.
 */
export function loadFeed(getStorage) {
  const text = getStorage().getItem(FRESH_KEY);
  if (text === null) return null;
  const feed = JSON.parse(text);
  const ok = isObject(feed) && isCount(feed.skipped)
    && isCount(feed.loadedAt) && !Number.isNaN(new Date(feed.loadedAt).getTime())
    && Array.isArray(feed.papers) && feed.papers.length > 0 && feed.papers.every(isPaper);
  if (!ok) throw new Error('The saved feed is damaged');
  return feed;
}
