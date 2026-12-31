# AI Papers: master plan

A public, static reading site for the papers that shaped AI. Curated timelines
run from earliest to latest, and a separate "Fresh" feed refreshes live.

Status: planned 2026-12-28. Session 1 done 2026-12-30. Session 2 done
2026-12-30, paper list approved. Session 3 done 2026-12-30. Session 4
done 2026-12-30. Session 5 done 2026-12-30. Session 6 done
2026-12-31: the site is live. Session 7 done 2026-12-31:
98 papers are live. Session 8 done 2026-12-31: scratch and Playwright temp files
removed; the test browser and `node_modules/` kept for the early-pick reviews.

## Decisions

| Topic | Choice |
|---|---|
| Hosting | GitHub Pages, public static site |
| Refresh | Separate Fresh feed; it never changes the curated timelines |
| Launch scope | 60-80 papers in 12 tracks; raised to at most 100 in Session 7, now 98 |
| Look | Bright, bold gradients with an editorial feel |
| Personal features | Read/unread, progress per track, search, "why it mattered" note |
| Left out | Login, PDF hosting, personal notes, ratings |
| Stack | Plain HTML, CSS and JavaScript; no build step or runtime dependencies |

**Changed from the original question list:** FastAPI and SQLite are dropped,
because GitHub Pages only serves files. A JSON file replaces the paper
database, and the browser's `localStorage` holds reading progress.

## Goals and constraints

- Every curated paper links to a place where it can be read, free if possible.
- Within a track, papers always appear from earliest to latest.
- If the feed is down, the curated site still works fully.
- Everything in the repo and on the site is public. No secrets, no personal data.
- One person can maintain it: adding a paper means editing one JSON file.

## Architecture

```
data/papers.json --> src/catalog.js --+
 (curated, in git)   (sort, search)   |
                                      +--> src/ui.js --> index.html + styles.css
localStorage <-----> src/progress.js -+
 (read marks)                         |
Hugging Face API --> src/fresh.js ----+
 (live, on refresh)  (validate, tag)
```

| Component | What it is | Why it is needed |
|---|---|---|
| `data/papers.json` | Tracks and papers | Single source of truth, reviewable in git diffs |
| `src/catalog.js` | Pure validate, sort and search functions | Testable without a browser |
| `src/progress.js` | Loads and saves read marks | Keeps storage failures away from the UI |
| `src/fresh.js` | Fetches, validates and tags new papers | The only code that touches untrusted data |
| `src/ui.js` | Builds the page | The only code that touches the DOM |
| `scripts/serve.mjs` | Small local server on port 3000 | JavaScript modules do not load from `file://`; sends `no-store` to avoid stale code |
| `scripts/check-links.mjs` | Checks each curated link | Finds dead or wrong links before you publish |

### How refresh works

The browser calls `https://huggingface.co/api/daily_papers?month=YYYY-MM&limit=100`
for each month the last 30 days touch: usually two, one on the 31st, three on
1 March. It does this only when the reader clicks Refresh. Results are deduplicated, limited to the last 30 days, sorted by
upvotes and tagged with a track by keyword. Papers that match no track go under
"Other". The last good result is cached with its time, so a failed refresh shows
the older list, clearly labelled, plus the error.

To promote a fresh paper into a timeline, add it to `data/papers.json`.

### Evidence, checked 2026-12-28

- Hugging Face allowed a cross-origin request from a `github.io` origin.
- `month=` returned results sorted by upvotes. `limit` above 100 returned HTTP 400.
- All 100 IDs in the sampled page were arXiv IDs.
- The arXiv API sent no cross-origin header, so a browser cannot read it directly.
- Semantic Scholar returned HTTP 429 without an API key.
- GitHub Pages works with public repos on the Free plan; private repos need a
  paid plan (GitHub Docs, checked 2026-12-30).
- arXiv asks for at most one API request every three seconds, encourages linking
  to abstract pages, and restricts re-hosting PDFs.

### Assumptions, not proven

- The Hugging Face endpoint keeps its current shape. We have not found a
  stability promise, so `fresh.js` checks every field it uses.
- Upvotes are a fair signal of interest. They do not measure importance.

### Alternatives rejected

| Alternative | Why not |
|---|---|
| Scheduled GitHub Action that commits new papers | Refresh would not be live, it needs repo write access, and GitHub disables schedules after 60 days without activity in public repos |
| arXiv as the feed | Needs a server or scheduled job, and has no popularity signal |
| React | Adds a build step and dependencies this site does not need |
| FastAPI and SQLite | Cannot run on GitHub Pages |

**Main trade-off:** the feed depends on one provider and covers only papers its
community submits. In return there is no server, key or scheduled job to maintain.

## Data contract

```json
{
  "tracks": [{ "id": "transformers", "name": "Sequence models to transformers",
               "blurb": "...", "keywords": ["attention", "transformer"] }],
  "papers": [{ "id": "attention-is-all-you-need", "track": "transformers",
               "title": "Attention Is All You Need", "authors": "Vaswani et al.",
               "date": "2017-06", "url": "https://arxiv.org/abs/1706.03762",
               "why": "..." }]
}
```

- `date` is `YYYY`, `YYYY-MM` or `YYYY-MM-DD`: the paper's first public release.
  These strings sort correctly as text. Ties are broken by title.
- Each paper has one track, which keeps progress counts unambiguous.
- IDs are unique and never change, because read marks refer to them.

**Tracks:** neural network foundations; vision; sequence models to transformers;
LLMs and scaling; alignment; reasoning; agents and tool use; retrieval;
generative images and diffusion; multimodal; reinforcement learning; efficiency.

## Failure modes and hardening

| Risk | Response |
|---|---|
| Feed text contains HTML or script | Insert with `textContent`, never `innerHTML` |
| Feed supplies a hostile link | Ignore feed URLs; build arXiv links from IDs that match a strict pattern |
| Injection gets through anyway | Content Security Policy: own scripts only, connections only to self and Hugging Face |
| Feed is slow, down, rate limited or changes shape | Timeout, explicit error, cached list, curated site unaffected |
| `localStorage` is blocked, full or corrupt | Site stays usable and says progress is not being saved |
| Other projects on your `github.io` origin share storage | Prefix every key with `ai-papers:` |
| Vivid colors hurt reading | Text contrast of at least 4.5:1, visible focus, reduced-motion support |

Reading progress lives in one browser. It does not sync, and clearing site data
erases it.

## Sessions

Run each one in a new session. Each follows the same order: design check, tests
that fail for the right reason, implementation, then a suggested commit.

### Session 1: scaffold and data contract
- Create the folders, `package.json`, `.gitignore`, `README.md` and `serve.mjs`.
- Unit tests for validation: missing field, bad date, duplicate ID, unknown
  track, non-HTTPS URL. Then implement validation in `catalog.js`.
- Add three sample papers.
- **Done when:** `npm test` passes and port 3000 serves a placeholder page.

### Session 2: curate the papers
- Write `check-links.mjs`, spacing arXiv requests at least three seconds apart.
- Fill the 12 tracks. Check title, authors and date against each source page;
  do not rely on memory.
- Integration test: the real `papers.json` passes validation.
- **Done when:** there are 60-80 papers, every link is checked, and you have
  reviewed the list. Links that block scripts are checked by hand and listed.

**Result, 2026-12-30:** 77 papers. `npm run check-links` matched 68 with their
sources and found none broken. It cannot read the other 9:

| Paper | How it was checked |
|---|---|
| `logical-calculus` | PDF first page (a 1990 reprint); 1943 date from Crossref |
| `perceptron` | Crossref only. The APA page blocks scripts: **open it yourself** |
| `back-propagating-errors` | PDF read by eye; it is a scan |
| `deep-belief-nets` | PDF first page (author's copy); date from Crossref |
| `gradient-based-learning-documents` | PDF first page |
| `lstm` | PDF first page; month and authors from Crossref |
| `gpt-2` | PDF first page; date from OpenAI's announcement |
| `term-specificity` | PDF first page (a reprint); author from Crossref |
| `alphago` | PDF first page; date from Nature's page |

- arXiv is checked through its API, not its web pages: `robots.txt` asks for 15
  seconds between page visits, and the API returns 50 papers per request.
- The LeCun, LSTM and McCulloch PDFs are course copies on university sites, so
  they are the links most likely to disappear.
- Left out to stay under 80: VGG, T5, StyleGAN, DiT, DrQA, STaR, SWE-agent,
  Deep Compression, QLoRA.

### Session 3: catalog and progress logic
- Unit tests for sorting (mixed date precision, ties), search (case, accents,
  no results) and progress (empty track, removed paper, corrupt storage).
- **Done when:** all logic passes without a browser.

**Result, 2026-12-30:** sorting and search are in `catalog.js`, read marks in
`progress.js`. All tests run in Node, without a browser.

- Search looks at the ID, title, authors, note and year. Every word must match,
  from the start of a word.
- `loadRead` and `saveRead` return a status (`ok`, `corrupt` or `unavailable`).
  Session 4 must turn it into a visible message.
- **For Session 4:** two open tabs can overwrite each other's marks. Reload them
  on the browser's `storage` event, and test it with two pages.
- Common names must appear in the data to be found, so "ResNet", "ViT" and "MoE"
  were added to those papers' `why` notes.

### Session 4: the interface
- Agree palette, type and layout first, then build the hero, track navigation,
  timelines, search, read toggles and progress.
- Browser tests with Playwright (development only): order, links, search, and
  read marks surviving a reload.
- **Done when:** tests pass and it works at phone and desktop widths, by
  keyboard, and with reduced motion.

**Result, 2026-12-30:** the interface works. 118 Node tests pass, and 18 browser
tests pass at both 1280 and 390 pixels wide.

- Look: "Bright line". The gradient appears only where it means time; everything
  else is dark ink on white. The lowest text contrast calculated was 8:1. No
  automated test covers contrast, so recheck it if the colors change.
- Tested in Chromium only. Try Firefox and Safari by hand before publishing.
- **For Session 5:** the security policy in `index.html` allows connections only
  to this site. Add `https://huggingface.co` to `connect-src`.

### Session 5: Fresh feed
- Unit tests using a saved real response: deduplication, 30-day window,
  January rollover, malformed entries, bad IDs, HTML in titles.
- Browser tests for success, timeout, HTTP 429 and offline with a cached list.
  Responses are simulated here because real failures cannot be triggered on demand.
- One manual check against the live API.
- **Done when:** Refresh works live and every failure leaves the site usable.

**Result, 2026-12-30:** the feed works. A live refresh showed 106 papers.

- Nothing is requested until Refresh is clicked, so readers contact Hugging Face
  only by choice. The security policy allows that one API address, not the whole site.
- "Last 30 days" uses the day a paper was listed. The feed's `publishedAt` can be
  later than that day, so it is not used.
- A refresh with nothing usable, or with one failed month, counts as failed and
  keeps the saved list. Malformed entries are left out and counted on the page.
- Track tags are guesses: a title keyword counts five times a summary keyword.
  Some are wrong (a driving paper was tagged Alignment). Improve them by editing
  `keywords` in `data/papers.json`.
- Search covers the timelines only. The feed has its own track menu.
- A browser hides the status of an answer without a CORS header, so some rate
  limits may read "couldn't be reached". Not seen live, because we did not trigger one.

### Session 6: publish
- You create the GitHub repo and push. Confirm Pages plan requirements.
- Add a workflow that runs tests, then deploys only the site files, with
  minimal permissions.
- **Done when:** the public URL works, including refresh, and a failing test
  blocks deployment.

**Result, 2026-12-31:** live at <https://erickanangwee.github.io/ai-papers/>.

- [x] Create the repo, select GitHub Actions as the Pages source, and push.
- [x] Open the public URL, tick a paper, reload, and click Refresh. Checked by
  script in Chromium at 1280 and 390 pixels wide: 77 papers, the mark survived,
  and Refresh loaded 100 papers from the real API.
- [x] Compare the published files with the pushed commit: identical, and
  `PLAN.md`, `package.json` and `scripts/` are not published.
- [x] Push a failing test and confirm that deploy is skipped and the site stays up.
  Commit `1f067c2`, run 52916891287: test failed, deploy was skipped, no new
  deployment was created, and the live site still passed the checks above.
- [x] Revert that commit and confirm that publishing recovers. Commit `ef1456a`,
  run 52917149729: all tests passed, deploy ran, and the live files match the commit.

Not checked: Firefox and Safari. Try both by hand.

Choices:

- The test job runs npm packages but can only read the repo. The deploy job can
  publish but runs no npm packages.
- `test/publish.test.js` fails if the published files differ from those the dev
  server serves. `e2e/publish.spec.js` loads the site from `/ai-papers/`, as Pages does.
- Actions are pinned to commits, so updates are manual.
- Commits use GitHub's no-reply address, so no personal email is published.

### Session 7: recent papers

**Why:** 74 of the 77 papers are from 2023 or earlier, and eight tracks stop in
2023. Fresh covers only the last 30 days, so 2024 to late 2026 is nearly missing.

- Agree the rules before searching:
  - The limit is 100 papers. It is a ceiling, not a target.
  - A paper from 2024 onward needs evidence of influence: wide adoption, follow-up
    work, or many citations for its age. Record that evidence here.
  - Decide when a paper is new enough to be an "early pick", meaning its
    influence is not settled yet.
- Search for candidates in every track; do not rely on memory. Review each track's
  end date, but leave a track alone if nothing recent qualifies.
- Starting candidates, not yet checked: Llama 3, DeepSeek-V3, DeepSeekMath (GRPO),
  SWE-agent, Stable Diffusion 3, SAM 2, GraphRAG. Reconsider the papers left out
  in Session 2.
- You approve the list before it goes into `data/papers.json`.
- Tests first: at most 100 papers; an optional `early` field that must be `true`
  when present; a browser test that the "Early pick" label shows on those papers only.
- Add the label and the papers, then run `npm run check-links`.
- **Done when:** you have approved the list, every new link is checked, tests pass,
  and the live site shows the new papers with their labels.

**Rules, agreed 2026-12-31:**

- From 2024 onward, a paper needs at least 1,000 OpenAlex citations and one named
  example of other work building on it.
- An early pick was first released less than 12 months ago (in 2026 for this
  review). It needs two independent examples instead of the citations. The label is
  set by hand: review it when the paper turns one, then remove the label or the paper.
- No limit per track. 100 papers in all.

**Approved list, 2026-12-31:** 21 papers, making 98.
Citations were read from OpenAlex on that day. Adoption was read from arXiv
abstracts, not full papers. Numbers in the last column are arXiv IDs.

| Paper | arXiv | Track | Citations | Built on by |
|---|---|---|---|---|
| KAN | [2404.19756](https://arxiv.org/abs/2404.19756) | foundations | 5,284 | 2406.02918 (U-KAN) builds an image model from KAN layers |
| SAM 2 | [2408.00714](https://arxiv.org/abs/2408.00714) | vision | 7,758 | 2408.08870 (SAM2-UNet) uses it as an encoder |
| VGGT | [2503.11651](https://arxiv.org/abs/2503.11651) | vision | 3,514 | 2505.12549 (VGGT-SLAM) builds a mapping system on it |
| Mamba-2 | [2405.21060](https://arxiv.org/abs/2405.21060) | transformers | 2,857 | 2411.15242 (Zamba2) is a model family built on it |
| Llama 3 | [2407.21783](https://arxiv.org/abs/2407.21783) | llms | 34,049 | 2411.15124 (Tulu 3) trains further from Llama 3.1 |
| DeepSeek-V3 | [2412.19437](https://arxiv.org/abs/2412.19437) | llms | 10,674 | 2511.11505 speeds up a converted V3 architecture |
| DeepSeek-V4 (early) | [2606.19348](https://arxiv.org/abs/2606.19348) | llms | 2,254 | 2607.20145 trains it further; 2609.24698 adapts faster decoding to it |
| Alignment faking | [2412.14093](https://arxiv.org/abs/2412.14093) | alignment | 1,363 | 2506.18032 studies which models do it and why |
| Scaling sparse autoencoders | [2406.04093](https://arxiv.org/abs/2406.04093) | alignment | 1,318 | 2410.20526 (Llama Scope) modifies its TopK design |
| DeepSeekMath (GRPO) | [2402.03300](https://arxiv.org/abs/2402.03300) | reasoning | 15,031 | 2503.06749 (Vision-R1) trains with GRPO |
| On-policy self-distillation (early) | [2601.18734](https://arxiv.org/abs/2601.18734) | reasoning | 911 | 2607.24447 and 2611.19273 each extend OPSD |
| SWE-agent | [2405.15793](https://arxiv.org/abs/2405.15793) | agents | 4,871 | 2408.14354 (SWE-bench-java) uses it as the test agent |
| OSWorld | [2404.07972](https://arxiv.org/abs/2404.07972) | agents | 2,479 | 2501.12326 (UI-TARS) reports results on it |
| GraphRAG | [2404.16130](https://arxiv.org/abs/2404.16130) | retrieval | 4,472 | 2608.13050 applies Microsoft GraphRAG to security reports |
| Search-R1 | [2503.09516](https://arxiv.org/abs/2503.09516) | retrieval | 2,121 | 2602.19526 (Search-R1++) extends it |
| Stable Diffusion 3 | [2403.03206](https://arxiv.org/abs/2403.03206) | diffusion | 6,605 | 2505.05470 (Flow-GRPO) trains SD3.5, its successor |
| VAR | [2404.02905](https://arxiv.org/abs/2404.02905) | diffusion | 1,508 | 2411.10433 (M-VAR) extends it |
| Drifting (early) | [2602.04770](https://arxiv.org/abs/2602.04770) | diffusion | 231 | 2605.12183 speeds it up; 2603.28498 applies it to medical scans |
| OpenVLA | [2406.09246](https://arxiv.org/abs/2406.09246) | multimodal | 6,355 | 2412.10345 (TraceVLA) fine-tunes it |
| Genie | [2402.15391](https://arxiv.org/abs/2402.15391) | rl | 1,751 | 2409.06445 (GenieRedux) reimplements it |
| Mixtral | [2401.04088](https://arxiv.org/abs/2401.04088) | efficiency | 5,353 | 2403.01851 adapts it to Chinese |

- Below 1,000 citations: Muon (932), ColPali (745), Emergent Misalignment (574).
- Qualify on citations but left out as close to a listed paper: Qwen3, SAM 3, DAPO,
  π0, OpenHands, DeepSeek-V2.
- Left out in Session 2 and still out: VGG, T5, StyleGAN, DiT, DrQA, STaR, Deep
  Compression, QLoRA. They are from before 2024, so they do not fill this gap.
- OpenAlex without a key has a small daily budget shared by the network. It ran out
  after the counts were collected. Semantic Scholar answered HTTP 429.

**Result, 2026-12-31:** the papers, the `early` field, its label and the 100-paper
limit are in. `npm run check-links` matched 89 papers and found none broken; the
other 9 are the ones listed under Session 2. All 167 Node and 92 browser tests pass.

- [x] Push, then confirm that the live site shows 98 papers and three labels.
  Commit `16f69b1`, run 52958939342. Checked by script in Chromium at 1280 and 390
  pixels wide; a read mark survived a reload, and Refresh loaded 100 papers.
- [ ] Review the early picks when they turn one: on-policy self-distillation
  2027-01-26, Drifting 2027-02-04, DeepSeek-V4 2027-04-26.

### Session 8: clean-up
- Run the `cleanup-session` skill against the table below.
- Test the README steps from a fresh clone.

**Result, 2026-12-31:** verified, then about 1 GB of temporary files removed.

- A fresh clone of `fb81901` passed all 167 Node and 94 browser tests, and
  `npm start` served the page. `npm run check-links`: 89 ok, 9 by hand, 0 broken.
- The nine site files online are identical to that commit. `PLAN.md`,
  `package.json` and `scripts/serve.mjs` return 404.
- The repo has no deploy keys, secrets, variables, webhooks or caches. A search of
  the git history for common key formats found none. Published build files expire
  after a day.
- Removed: this session's scratch files, six scratch folders from earlier sessions,
  and Playwright's temp profile and transform cache. Running the browser tests
  recreates `%TEMP%/playwright-transform-cache` (under 1 MB, safe to delete).
- Kept on purpose: everything in the table below.
- README fix: `--only-shell` avoids downloading a full browser the tests never use.

## Resources to clean up

Add a row in the session that creates the resource.

| Where | What | Created in | How to remove |
|---|---|---|---|
| `%LOCALAPPDATA%/ms-playwright` | Playwright test browser, 329 MB | Session 4 | `npx playwright uninstall`, before deleting `node_modules/` |
| `node_modules/` | Playwright package, ignored by git | Session 4 | Delete the folder; `npm ci` restores it |
| GitHub | Public repo `erickanangwee/ai-papers` | Session 6 | Normally kept. Settings > General > Delete this repository |
| GitHub Pages | The public site | Session 6 | Normally kept. Settings > Pages > Unpublish site |
