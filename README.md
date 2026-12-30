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
stop only that PID. If it was a copy of this server, use Ctrl+C in its terminal
instead: `npm start` also runs a parent watcher process, which survives if you
stop only the PID on the port, and starts the server again when `serve.mjs`
changes.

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

## Layout

| Path | Purpose |
|---|---|
| `index.html` | The page (a placeholder for now) |
| `data/papers.json` | Curated tracks and papers |
| `src/catalog.js` | Validates the catalog |
| `scripts/serve.mjs` | Local development server |
| `test/` | Automated tests |
