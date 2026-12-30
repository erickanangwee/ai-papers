# AI Papers

A static reading site for the papers that shaped AI, in timelines from earliest
to latest. See [PLAN.md](PLAN.md) for the design and progress.

## Run it

You need Node.js 24.2 or newer. There is nothing to install.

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

## Add a paper

Add an entry to `papers` in `data/papers.json`:

- `date` is the first public release: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`.
- `track` must match the `id` of an entry in `tracks`.
- `url` must start with `https://`.
- `id` must be unique. Never change it later, because saved reading progress
  refers to it.
- `authors` uses surnames: `A`, `A and B`, or `A et al.` for three or more.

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
| `index.html` | The page (a placeholder for now) |
| `data/papers.json` | Curated tracks and papers |
| `src/catalog.js` | Validates, sorts and searches the catalog |
| `src/progress.js` | Loads, saves and counts read marks |
| `scripts/serve.mjs` | Local development server |
| `scripts/check-links.mjs` | Compares each paper with its source |
| `test/` | Automated tests |
