// What:  pure functions over the curated catalog: validate, sort and search.
// Why:   data/papers.json is edited by hand, so mistakes must be loud and early,
//        and order and search are easiest to trust when tested without a page.
// Where: used by the tests, scripts/check-links.mjs, src/fresh.js and src/ui.js. No DOM,
//        files or network here, so the same code runs in Node and in the browser.

const TRACK_TEXT = ['id', 'name', 'blurb'];
const PAPER_TEXT = ['id', 'track', 'title', 'authors', 'date', 'url', 'why'];

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isText = (value) => typeof value === 'string' && value.trim() !== '';

// Accepts YYYY, YYYY-MM or YYYY-MM-DD, and only dates that exist.
export function isDate(text) {
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(text)) return false;
  const full = text + '0000-01-01'.slice(text.length); // "2015-12" -> "2015-12-01"
  const parsed = new Date(`${full}T00:00:00Z`);
  // Date can roll 30 February over to 2 March, so check that it round-trips.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(full);
}

const isHttps = (text) => URL.canParse(text) && new URL(text).protocol === 'https:';

const textProblems = (entry, fields) =>
  fields.filter((field) => !isText(entry[field])).map((field) => `${field} must be non-empty text`);

function trackProblems(track) {
  const { keywords } = track;
  const keywordsOk = Array.isArray(keywords) && keywords.length > 0 && keywords.every(isText);
  return [
    ...textProblems(track, TRACK_TEXT),
    ...(keywordsOk ? [] : ['keywords must be a non-empty list of text']),
  ];
}

// The isText checks avoid reporting the same blank field twice.
function paperProblems(paper, trackIds) {
  const { track, date, url, early } = paper;
  return [
    ...textProblems(paper, PAPER_TEXT),
    ...(isText(track) && !trackIds.has(track) ? [`unknown track "${track}"`] : []),
    ...(isText(date) && !isDate(date) ? [`date "${date}" must be a real YYYY, YYYY-MM or YYYY-MM-DD`] : []),
    ...(isText(url) && !isHttps(url) ? [`url must be a full https:// address, got "${url}"`] : []),
    ...(early === undefined || early === true ? [] : ['early must be true or left out']),
  ];
}

// Checks each entry in a list and labels its problems, e.g. "papers[3] (resnet): ...".
function listProblems(listName, entries, problemsOf) {
  const seen = new Set();
  return entries.flatMap((entry, index) => {
    if (!isObject(entry)) return [`${listName}[${index}]: must be an object`];
    const problems = problemsOf(entry);
    if (isText(entry.id)) {
      if (seen.has(entry.id)) problems.push(`duplicate id "${entry.id}"`);
      seen.add(entry.id);
    }
    const label = isText(entry.id) ? ` (${entry.id})` : '';
    return problems.map((problem) => `${listName}[${index}]${label}: ${problem}`);
  });
}

/**
 * Returns the catalog unchanged if it is valid.
 * Throws TypeError for the wrong overall shape, or one Error listing every
 * problem, so a long hand-edited file can be fixed in one pass.
 */
export function validateCatalog(catalog) {
  if (!isObject(catalog) || !Array.isArray(catalog.tracks) || !Array.isArray(catalog.papers)) {
    throw new TypeError('Catalog must be an object with "tracks" and "papers" lists');
  }
  const trackIds = new Set(catalog.tracks.map((track) => track?.id));
  const problems = [
    ...listProblems('tracks', catalog.tracks, trackProblems),
    ...listProblems('papers', catalog.papers, (paper) => paperProblems(paper, trackIds)),
  ];
  if (problems.length > 0) throw new Error(`Invalid catalog:\n- ${problems.join('\n- ')}`);
  return catalog;
}

/** Folds case, accents and punctuation: "Spärck-Jones" -> "sparck jones". */
export const plainText = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Returns a new list, earliest first. Expects validated papers. */
export function sortPapers(papers) {
  // Dates compare as text, and "2015" sorts before "2015-12". The fixed 'en'
  // locale gives every visitor the same order for ties.
  return papers.toSorted((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.title.localeCompare(b.title, 'en');
  });
}

// One searchable string per paper. The id is included because it often holds the
// common name ("ppo"). Only the year of the date is, or "12" would match December.
// Every word follows a space, so a term can be matched at the start of a word. The
// newline between fields stops a phrase from matching across two of them.
const searchText = ({ id, title, authors, why, date }) =>
  [id, title, authors, why, date.slice(0, 4)].map((field) => ` ${plainText(field)}`).join('\n');

/**
 * Returns the papers that contain every word of the query, in their given order.
 * Words match from their start, so "go" does not find "algorithm". A hyphenated
 * word matches as a phrase. A query with no letters or digits matches everything.
 */
export function searchPapers(papers, query) {
  if (typeof query !== 'string') throw new TypeError('query must be text');
  const terms = query.split(/\s+/).map(plainText).filter(Boolean);
  return papers.filter((paper) => {
    const text = searchText(paper);
    return terms.every((term) => text.includes(` ${term}`));
  });
}
