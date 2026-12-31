// What:  builds the page from the catalog and reacts to search and read marks.
// Why:   it is the only file that touches the DOM, so the logic in catalog.js,
//        progress.js and fresh.js can be tested without a browser.
// Where: loaded by index.html, tested by e2e/. The timelines are built once.
//        After that, only attributes and counts change, so keyboard focus and
//        scroll position are never lost to a rebuild.

import { searchPapers, sortPapers, validateCatalog } from './catalog.js';
import { OTHER, arxivUrl, fetchFeed, loadFeed, saveFeed } from './fresh.js';
import { STORAGE_KEY, countRead, loadRead, saveRead, withMark } from './progress.js';

const byId = (id) => document.getElementById(id);
const getStorage = () => localStorage;

const STORAGE_PROBLEMS = {
  ok: '',
  corrupt: 'Your saved read marks are damaged, so every paper shows as unread. The next paper you mark starts a new list.',
  unavailable: 'This browser isn’t saving your read marks. They will be gone when you reload or close this page.',
};

// Creates an element. Text goes in through append(), which never parses HTML.
function el(tag, props = {}, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

const showProblem = (text, id = 'problem') => {
  byId(id).textContent = text;
  byId(id).hidden = text === '';
};

// ---- Building ----

// "2015-12" -> 2015.92, so papers from the same year do not all share one spot.
function yearOf({ date }) {
  const [year, month = 1] = date.split('-').map(Number);
  return year + (month - 1) / 12;
}

// Returns a function that places a year on the map, from 0 (first paper) to 1 (last).
function timeScale(papers) {
  const years = papers.map(yearOf);
  const first = Math.min(...years);
  const span = Math.max(...years) - first || 1; // a single date must not divide by zero
  return (year) => (year - first) / span;
}

function place(element, position) {
  // Setting a style from script is allowed by the security policy. A style
  // attribute in HTML would not be.
  element.style.setProperty('--at', position);
  return element;
}

function buildAxis(papers, scale) {
  const years = papers.map((paper) => Math.floor(yearOf(paper)));
  const [first, last] = [Math.min(...years), Math.max(...years)];
  const between = [1960, 1980, 2000].filter((year) => year - first >= 10 && last - year >= 10);
  // The first and last years are whole, but a paper's month can fall outside them.
  const label = (year) => place(el('span', {}, String(year)), Math.min(1, Math.max(0, scale(year))));
  const axis = el('div', { className: 'axis' }, ...[...new Set([first, ...between, last])].map(label));
  axis.ariaHidden = 'true';
  return axis;
}

// One paper: its timeline entry, its dot on the map, and its checkbox.
function buildPaper(paper, scale, onMark) {
  // The visible label only says "Read". This tells screen reader users which paper
  // it is for, without hidden text whose spacing would depend on the CSS.
  const checkbox = el('input', { type: 'checkbox', ariaLabel: `Read: ${paper.title}` });
  checkbox.addEventListener('change', () => onMark(paper.id, checkbox.checked));
  const item = el('li', {},
    el('time', { dateTime: paper.date }, paper.date.slice(0, 4)),
    el('div', {},
      el('h3', {}, el('a', { href: paper.url }, paper.title)),
      el('p', { className: 'authors' }, paper.authors),
      ...(paper.early ? [el('p', { className: 'early' },
        el('strong', {}, 'Early pick'), ' Too new to know its lasting influence.')] : []),
      el('p', {}, paper.why)),
    el('label', { className: 'mark' }, checkbox, 'Read'));
  return { paper, item, checkbox, dot: place(el('span', { className: 'dot' }), scale(yearOf(paper))) };
}

// One track: its section, its row on the map, and its progress.
function buildTrack(track, entries) {
  const id = `track-${track.id}`;
  const count = el('p', { className: 'count' });
  const bar = el('progress', { ariaLabel: `${track.name}: papers read` });
  const heading = el('h2', { id: `${id}-name` }, track.name);
  const list = el('ol', {}, ...entries.map(({ item }) => item));
  list.setAttribute('role', 'list'); // Safari drops list semantics when bullets are hidden
  const section = el('section', { id }, el('header', {}, heading, el('p', {}, track.blurb), count, bar), list);
  section.setAttribute('aria-labelledby', heading.id);

  const dots = el('span', { className: 'dots' }, ...entries.map(({ dot }) => dot));
  dots.ariaHidden = 'true';
  const link = el('a', { href: `#${id}` }, track.name, dots);
  return { entries, section, link, row: el('li', {}, link), href: `#${id}`, count, bar };
}

// ---- Fresh papers ----

const formatDay = (day) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const formatTime = (time) => new Date(time).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });

const buildFreshPaper = ({ id, title, authors, listed, upvotes }, trackName) => el('li', {},
  el('p', { className: 'votes' }, el('strong', {}, upvotes.toLocaleString('en')), upvotes === 1 ? ' upvote' : ' upvotes'),
  el('div', {},
    el('h3', {}, el('a', { href: arxivUrl(id) }, title)),
    el('p', { className: 'authors' }, authors),
    el('p', {}, `${trackName} · listed ${formatDay(listed)}`)));

function startFresh(tracks) {
  const names = new Map([...tracks.map(({ id, name }) => [id, name]), [OTHER, 'Other']]);
  // A saved feed may name a track that has since been removed.
  const nameOf = ({ track }) => names.get(track) ?? names.get(OTHER);
  const [button, menu] = [byId('fresh-refresh'), byId('fresh-track')];
  menu.append(el('option', { value: '' }, 'All tracks'),
    ...[...names.values()].map((name) => el('option', { value: name }, name)));

  let feed = null; // the last good list, kept on screen when a refresh fails
  let loading = false;

  function showFeed() {
    if (feed === null) {
      byId('fresh-status').textContent = 'Nothing loaded yet. Refresh gets the list from huggingface.co.';
      return;
    }
    const { papers, skipped, loadedAt } = feed;
    const shown = papers.filter((paper) => menu.value === '' || nameOf(paper) === menu.value);
    byId('fresh-list').replaceChildren(...shown.map((paper) => buildFreshPaper(paper, nameOf(paper))));
    byId('fresh-status').textContent = [
      menu.value === '' ? `${papers.length} papers` : `${shown.length} of ${papers.length} papers`,
      `loaded ${formatTime(loadedAt)}`,
      ...(skipped > 0 ? [`${skipped} unreadable ${skipped === 1 ? 'entry' : 'entries'} left out`] : []),
    ].join(', ') + '.';
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    showProblem('', 'fresh-problem');
    byId('fresh-status').textContent = 'Loading…';
    let problem = '';
    try {
      feed = await fetchFeed(tracks);
      try {
        saveFeed(getStorage, feed);
      } catch (error) {
        console.warn(error);
        problem = 'This browser couldn’t save this list. It will be gone when you reload or close this page.';
      }
    } catch (error) {
      console.error(error);
      problem = `${error.message} ${feed === null
        ? 'Try Refresh again later. The timelines above still work.'
        : `This is the older list from ${formatTime(feed.loadedAt)}.`}`;
    }
    loading = false;
    showFeed();
    showProblem(problem, 'fresh-problem');
  }

  try {
    feed = loadFeed(getStorage);
  } catch (error) {
    console.warn(error); // only a copy is lost, and Refresh replaces it
  }
  showFeed();
  // The button is never disabled, because that would drop keyboard focus.
  button.addEventListener('click', refresh);
  menu.addEventListener('change', showFeed);
  byId('fresh').hidden = byId('fresh-link').hidden = false;
}

// ---- Running ----

function start({ tracks, papers: unsorted }) {
  const papers = sortPapers(unsorted);
  const scale = timeScale(papers);
  const entries = papers.map((paper) => buildPaper(paper, scale, mark));
  const views = tracks.map((track) =>
    buildTrack(track, entries.filter(({ paper }) => paper.track === track.id)));

  let { read, status } = loadRead(getStorage);

  function showProgress() {
    for (const { paper, checkbox } of entries) checkbox.checked = read.has(paper.id);
    for (const view of views) {
      const { done, total } = countRead(view.entries.map(({ paper }) => paper), read);
      view.count.textContent = `${done} of ${total} read`;
      view.bar.max = total || 1; // max must be above zero, even for an empty track
      view.bar.value = done;
    }
    const { done, total } = countRead(papers, read);
    const years = papers.map(({ date }) => date.slice(0, 4));
    byId('summary').textContent =
      `${total} papers in ${tracks.length} tracks, from ${years[0]} to ${years.at(-1)}. ${done} of ${total} read.`;
    showProblem(STORAGE_PROBLEMS[status]);
  }

  // Takes in marks saved by another tab. If this tab cannot save, its own marks
  // exist only in memory, so they are kept.
  function reload() {
    if (status === 'unavailable') return;
    ({ read, status } = loadRead(getStorage));
    showProgress();
  }

  function mark(id, isRead) {
    // Start from what is saved now, not from what this tab last saw, or it would
    // erase marks made in another tab.
    const saved = loadRead(getStorage);
    const latest = status === 'ok' && saved.status === 'ok' ? saved.read : read;
    read = withMark(latest, id, isRead);
    status = saveRead(getStorage, read);
    showProgress();
  }

  function showMatches() {
    const query = byId('search').value.trim();
    const matches = new Set(searchPapers(papers, query));
    for (const { paper, item, dot } of entries) item.hidden = dot.hidden = !matches.has(paper);
    for (const { entries: own, section, link, href } of views) {
      const found = own.some(({ paper }) => matches.has(paper));
      section.hidden = !found;
      // A link without an href cannot be clicked or focused.
      if (found) link.href = href;
      else link.removeAttribute('href');
    }
    document.body.classList.toggle('searching', query !== '');
    byId('search-status').textContent = {
      0: `No papers match “${query}”. Try a title, a surname or a year.`,
      1: '1 paper matches',
    }[matches.size] ?? (query === '' ? '' : `${matches.size} papers match`);
  }

  byId('map').append(el('ul', {}, ...views.map(({ row }) => row)), buildAxis(papers, scale));
  byId('papers').append(...views.map(({ section }) => section));
  showProgress();
  showMatches(); // the browser may have kept a search from before a reload

  byId('search').addEventListener('input', showMatches);
  byId('search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    byId('papers').focus(); // also scrolls to the results
  });
  // Fires only for changes made in other tabs. The key is null when all is cleared.
  addEventListener('storage', ({ key }) => {
    if (key === STORAGE_KEY || key === null) reload();
  });
  // Coming back with the Back button can revive a page that was frozen, and a
  // frozen page misses storage events.
  addEventListener('pageshow', ({ persisted }) => {
    if (persisted) reload();
  });
  startFresh(tracks);
  // The browser looked for a shared link's track before it existed, so go there now.
  if (location.hash) byId(location.hash.slice(1))?.scrollIntoView();
}

async function loadCatalog() {
  // No leading slash: GitHub Pages serves the site from a subfolder.
  // GitHub Pages lets browsers reuse files for 10 minutes. no-cache asks first whether
  // the list has changed, so new papers show up as soon as they are published.
  const response = await fetch('data/papers.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`data/papers.json answered HTTP ${response.status}`);
  return validateCatalog(await response.json());
}

try {
  start(await loadCatalog());
} catch (error) {
  console.error(error); // the details, for whoever maintains the site
  byId('summary').textContent = '';
  byId('search-form').hidden = true;
  showProblem('The paper list didn’t load. Check your connection, then reload the page.');
}
