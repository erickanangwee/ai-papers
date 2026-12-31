# AI Papers

A static reading site for the papers that shaped AI, in timelines from earliest
to latest. See [PLAN.md](PLAN.md) for the design and progress.

## Run it

You need Node.js 24.2 or newer. Running the site needs no
install step; only the browser tests do.

```bash
npm start
```

Then open <http://localhost:3000>. Stop it with Ctrl+C.

If port 3000 is in use, find the process with `netstat -ano | findstr :3000` and
stop only that PID.

Edits to the page, styles, scripts or data show up when you reload the browser.
Restart the server only after changing `scripts/serve.mjs`.

## Test it

```bash
npm test
```

This covers the logic, data and server. The browser tests need a one-time setup:

```bash
npm ci
npx playwright install --only-shell chromium
```

`--only-shell` skips the full browser window, which the tests never open. That
cuts the space used from about 1 GB to about 330 MB.

Then run them. They start their own server, so port 3000 can stay in use:

```bash
npm run test:browser
```

## Publish it

Push to `main`. `.github/workflows/publish.yml` runs every test, then publishes
the site to GitHub Pages. If a test fails, nothing is published and the last good
version stays online. Progress shows in the repo's Actions tab.

A new copy of the repo needs one setting first: Settings > Pages > Source >
GitHub Actions. On the GitHub Free plan the repo must be public.

To undo a bad release, run `git revert <commit>` and push.

## Fresh papers

Refresh, at the bottom of the page, loads recent papers from Hugging Face. The
last good list is kept in the browser. If Hugging Face changes its format, the
page says so: compare a live answer with `test/fixtures/daily-papers.json`, then
fix `readEntry` in `src/fresh.js`.

Track tags come from each track's `keywords` in `data/papers.json`. A keyword
matches the start of a word, so `agent` also finds "agents".

## Add a paper

Add an entry to `papers` in `data/papers.json`:

- `date` is the first public release: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`.
- `track` must match the `id` of an entry in `tracks`.
- `url` must start with `https://`.
- `id` must be unique. Never change it later, because saved reading progress
  refers to it.
- `authors` uses surnames: `A`, `A and B`, or `A et al.` for three or more.
- `early` is optional. Add `"early": true` to show the "Early pick" label on a paper
  less than 12 months old. Leave it out otherwise, and remove it once the paper
  meets the evidence rule in [PLAN.md](PLAN.md).

The catalog holds at most 100 papers.

Then check it against its source. This needs the network and takes a few seconds:

```bash
npm run check-links
```

- `ok`: the title, authors and date match the source.
- `by hand`: the link is a PDF, blocks scripts or lacks citation details. Open it
  yourself. [PLAN.md](PLAN.md) lists the ones already reviewed.
- `broken`: the link is dead, or its page disagrees with your entry. The command fails.

## Layout

| Path | Purpose |
|---|---|
| `index.html` | The page skeleton and its security policy |
| `styles.css` | The whole look of the site |
| `fonts/` | The Bricolage Grotesque font and its license |
| `data/papers.json` | Curated tracks and papers |
| `src/catalog.js` | Validates, sorts and searches the catalog |
| `src/progress.js` | Loads, saves and counts read marks |
| `src/fresh.js` | Fetches, checks, tags and saves the fresh papers |
| `src/ui.js` | Builds the page; the only file that touches the DOM |
| `scripts/serve.mjs` | Local development server |
| `scripts/check-links.mjs` | Compares each paper with its source |
| `.github/workflows/publish.yml` | Tests, then publishes to GitHub Pages |
| `test/` | Logic, data and server tests |
| `e2e/` | Browser tests, set up by `playwright.config.js` |
