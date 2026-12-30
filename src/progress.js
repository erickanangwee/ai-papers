// What:  loads, saves, changes and counts read marks.
// Why:   localStorage can be blocked, full or corrupt. Handling that here means
//        the page always gets a usable set of marks plus a status to show.
// Where: used by the tests, and later by src/ui.js, which passes
//        `() => localStorage`. It touches no DOM and no other global.

// All sites on one github.io account share storage, so the prefix avoids clashes.
export const STORAGE_KEY = 'ai-papers:read';

/**
 * Returns { read: Set of paper ids, status }. Status is one of:
 * - 'ok'
 * - 'corrupt': the saved text is unusable. It stays in place until the next save.
 * - 'unavailable': storage is blocked, so marks will not outlive the page.
 *
 * Takes a function because just reading `localStorage` can throw when blocked.
 */
export function loadRead(getStorage) {
  let text;
  try {
    text = getStorage().getItem(STORAGE_KEY);
  } catch {
    return { read: new Set(), status: 'unavailable' };
  }
  if (text === null) return { read: new Set(), status: 'ok' }; // first visit
  try {
    const ids = JSON.parse(text);
    if (Array.isArray(ids) && ids.every((id) => typeof id === 'string')) {
      return { read: new Set(ids), status: 'ok' };
    }
  } catch {
    // Not JSON: corrupt, like JSON of the wrong shape.
  }
  return { read: new Set(), status: 'corrupt' };
}

/** Saves every mark. Returns 'ok', or 'unavailable' if storage is blocked or full. */
export function saveRead(getStorage, read) {
  const text = JSON.stringify([...read]);
  try {
    getStorage().setItem(STORAGE_KEY, text);
    return 'ok';
  } catch {
    return 'unavailable';
  }
}

/** Returns a new set with one paper marked read or unread. */
export function withMark(read, id, isRead) {
  const next = new Set(read);
  if (isRead) next.add(id);
  else next.delete(id);
  return next;
}

/**
 * Counts read papers in a list: one track, or the whole catalog. It counts from
 * the papers, not the marks, so marks for removed papers cannot push done past total.
 */
export const countRead = (papers, read) =>
  ({ done: papers.filter(({ id }) => read.has(id)).length, total: papers.length });
