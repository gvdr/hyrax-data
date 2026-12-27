# Load and render performance

**Since 2026-12-27** the links of a hovered clade are drawn live from `data/hero.json` instead of 248 hover rasters (15 MB); the numbers below predate that and concern the first load, which it does not touch.

Measured on the site as it is served from GitHub Pages (HTTP/2, gzip, `Cache-Control: max-age=600`), with a local server that behaves the same way (`build/perf/server.mjs`), headless Chrome 157 with the cache off, **CPU throttled ×4** and a **"Fast 3G"-like network: 1.6 Mbit/s down, 750 kbit/s up, 150 ms round trip** (Lighthouse's mobile profile; `Network.emulateNetworkConditions` and `Emulation.setCPUThrottlingRate`). The browser has no GPU and the machine one core, so every canvas is rasterised in software: absolute times are pessimistic, ratios are the point. Each figure is the median of 3 runs (2 for metaweb and mobile, 1 for the DevTools "Fast 3G" row). Viewport 1440×900 unless said; mobile is 390 wide at density 2.

| Term | How it is measured |
|---|---|
| FCP | `first-contentful-paint` |
| Content | the first time `#view` holds the page (`.page`) |
| Hero visible | the hero's picture is drawn and two animation frames later have run (the browser has painted it); baseline: the canvas, new: the raster |
| Interactive (TTI) | a synthetic click is sent every 150 ms; TTI is the first one after the page is there (and the hero drawn) from which every later click is handled within 100 ms |
| Long tasks | `PerformanceObserver('longtask')`, tasks over 50 ms; names from a CPU profile (`Profiler`, 0.5 ms sampling) |
| TBT | sum of (task − 50 ms) over long tasks |
| CLS | `layout-shift`, no recent input |

## Before and after

Fast 3G, CPU ×4. "Before" is the site as it was; "after" the site with the changes below.

| `#/` overview, 1440×900 | before | after | target |
|---|---|---|---|
| First contentful paint | 0.72 s | **0.68 s** | < 1 s |
| Page content (hero text, filter, key) | 2.81 s | **1.74 s** | |
| **Hero visible** | 16.1 s (status removed at 4.9 s; the canvas painted at 16 s) | **2.0 s** | < 2.5 s |
| Long tasks (> 50 ms), count / total | 11 / 14.1 s | **4 / 0.29 s** | |
| Largest long task | 11.2 s (`compose`, hero.js) | **80 ms** | < 200 ms |
| Total blocking time | 13.5 s | **87 ms** | |
| **Interactive** | 17.0 s | **2.0 s** | < 3 s |
| Layout shift | 0 | 0 | ≈ 0 |
| Transferred, at hero / all | 539 / 539 kB | **241 / 419 kB** | |
| Requests | 27 | 24 | |
| Console errors | 0 | 0 | 0 |

| Other routes | before | after |
|---|---|---|
| `#/sets` content / table drawn | 2.89 s / 3.13 s | **1.39 s / 1.57 s** |
| `#/sets` largest long task, TBT | 769 ms, 0.95 s | **172 ms, 0.48 s** |
| `#/sets` interactive | 3.28 s | **1.79 s** |
| `#/set/sym_helminth_nhm_helminthr` (largest set, 1.7 MB gzipped) header | 2.54 s | **1.64 s** |
| same, figure drawn | 12.4 s | **11.3 s** (the file arrives at 9.9 s) |
| same, largest long task / TBT | 719 ms / 1.31 s | **483 ms / 1.04 s** |
| a small set (`web_barents_planque2014`), header / figure | n/a | 1.55 s / 1.84 s |
| `#/metaweb` content | 2.89 s | **1.53 s** (14 requests, was 28; 1 console error, a 404 for `data/metaweb/README.md`, gone) |
| `#/` at 390×900, hero picture drawn | 6.0 s | **1.9 s** |
| same, interactive | 6.2 s | 3.4 s (the example figure is drawn at 3.2 s because the emulated phone reports a 1152 px viewport; on a phone it waits for the scroll) |
| `#/` on the DevTools "Fast 3G" preset (562 ms round trip, 1.44 Mbit/s) | FCP 1.55 s, hero 22.0 s, interactive 22.9 s | FCP 1.57 s, **hero 3.2 s, interactive 3.3 s** |

Route sweep (`build/perf/sweep.mjs`): the main pages, `#/sets?kind=all`, an unknown id, and all 125 sets at 1440 and at 390 wide, in one page by hash change: 133 routes each, no console message of any kind, no failed request, no `null`, `undefined` or `NaN` in the text, a figure on every set.

## What the profile showed (before)

Longest tasks, from the CPU profile of the first run:

- `#/`: 11.2 s in `compose` (hero.js), the software rasterisation of the 38,000 curves the first time the canvas was drawn; 1.16 s in `prepare` (547 ms of bundling, 245 ms building the paths) and `paintEdges`; 768 ms in `route` (the overview built whole: ruler, plot, a 125-row table; 112 ms of it in `fmtInt`, which made a new `Intl` formatter on every call); 404 ms more of table layout.
- `#/sets`: 783 ms in `route` (the table), then 522, 386, 231 ms of layout and paint of the table and the ruler's 111 ticks, repainted every frame while they rose.
- the largest set: 1.12 s in `buildModel`, `layout` and `paintMatrix` in one task, after 270 and 190 ms of `JSON.parse` of the 10 MB file.
- the waterfall: `main.js → overview.js → (plot, settable, ruler, hero, example, …) → figure.js → place.js → newick.js`, five round trips of 150 ms (and the 0.9 MB `hero.json`, 0.2 MB gzipped, started at 2.5 s).

## What changed, ranked by gain

1. **The hero is a picture (`#/`: hero 16.1 s → 2.0 s, interactive 17 s → 2 s, TBT 13.5 s → 0.09 s).** The 38,000 bundled curves are drawn once, at build time, into WebP rasters: `assets/hero/{1x,2x}/<state>.webp` (every link of a state: all types, each of the 7 types, each with and without "Highlight deep time": 16 states) and `<state>-c<clade>.webp` (the state dimmed, that clade's links on top, a dot on each partner family; 120 of them). The page lays one on a canvas and draws the tree, the time rings, the axis, the clade arcs and the labels with vectors (3,700 strokes, a few ms). The edge bundling is computed in R (`build/hero.R`, which now also writes `build/hero-geom.bin`, the sampled curves, and `assets/hero/meta.json`), so the browser never computes it. The look is the same drawing: it is made by the same paint code, so the batches, widths and alphas are the original ones; the one change of order is that the tree is laid over the links instead of partly under them.
   - Sizes: the first raster is **74 kB (1x) or 268 kB (2x)**, `meta.json` 21 kB gzipped (was `hero.json`, 203 kB gzipped); a hover raster is 2 to 126 kB (1x) or 5 to 291 kB (2x) and comes when the clade is first hovered (the clade's arc and the reading line answer at once, the state's raster dimmed stands in until it arrives); a type or spotlight raster is 1 to 108 kB (1x), 5 to 327 kB (2x). The whole set is 4.7 MB (1x) and 11.6 MB (2x) in the repository, of which one visitor loads one to a dozen files.
   - Per-state rasters beat drawing the filtered subset in the browser: one batch per age and weight is stroked as a single path (overlaps within a batch are not added), so drawing the subset in chunks would change the picture, and drawing it whole is the 10 s task. A hover under a type filter is the same one file away.
   - Mobile uses the same pipeline: `assets/img/hero.webp`, 900 px, 105 kB (was 222 kB, 1200 px), drawn by `hero-raster.mjs`.
   - Deterministic: running `hero-raster.mjs` twice gives identical bytes (checked on the 137 files of the 1x set). `check.R` warns (`hero_rasters`) when `meta.json` does not match `hero.json` or a raster is missing.
2. **Flat waterfall and a lighter critical path (content 2.8 s → 1.7 s on every route).** `index.html` names the module graph of each route (`modulepreload`), and `index.json`, `assets.json`, the hero's `meta.json` and first raster (`as=image` with `imagesrcset="1x, 2x"`, or the poster on a phone) and a set's own JSON (`fetchpriority=low`) are `preload`ed from the first parse. `main.js` loads the index and the assets file together and imports only the route it needs (`overview.js`, `sets.js` are split; `main.js` no longer pulls the overview's whole graph on a set page). The font is not preloaded any more (with `font-display: swap`, a 29 kB file at the front of the queue made the first paint 0.84 to 1.0 s instead of 0.72 to 0.75 s).
3. **Below-the-fold work is not done until the reader gets there (TBT, largest long task).** The ruler, the quality plot and the sets table are built when their slot is within 400 px of the viewport (or on the first Tab), each in its own task; the example's text is there at once, its figure and code are fetched when the hero is drawn and the section is half a screen away, and drawn when it comes into view. Every slot has its final size (`.lazy-*`, `.ex-slot`), so nothing moves: CLS is 0 (0.003 after scrolling through everything). The hero's filter, hint and key keep their measured heights until `meta.json` fills them (`hero.css`), and `main` is at least a screen tall so the footer never shows and jumps.
4. **The sets table is made a screen at a time (`#/sets` largest task 769 → 172 ms, TBT 0.95 → 0.48 s).** 30 rows, then 30 more after each paint; row nodes are created on demand and only moved when out of place; the ruler of the sets page is built a frame after the table. The ruler's tick animation is composited (`will-change: transform`), so the page is no longer repainted for each of 111 ticks every frame. `fmtInt` uses one `Intl.NumberFormat` (it was 100 ms of every page).
5. **The set page is cut into tasks (largest set: largest task 719 → 483 ms; the rest is `JSON.parse`).** Text, provenance, model and figure are drawn in separate tasks.
6. Fixes on the way: `data/metaweb/README.md` was fetched with a `HEAD` and logged a 404 on every visit of the Metaweb (the file is not published; the probe is gone); a set page printed the word `null` under its download button (`Element.append(null)`).

## What is not met, and why

- **Set pages: header < 1 s and figure < 3 s for the largest set.** The header is at 1.6 s (1.55 s for a small set): before it, the link carries the page's own 130 kB gzipped (CSS, the 61 kB `index.json`, the route's modules, `assets.json`) after a 310 ms first byte and 150 ms round trips; at 1.6 Mbit/s that is 0.7 s of pure transfer. Preloading earlier moved the first paint (0.7 s → 1.0 s) but not the header, so the preloads stay behind the stylesheet. The largest set's figure cannot be at 3 s whatever the code does: its file is 1.7 MB gzipped (10 MB of JSON), which takes 8.6 s at this speed; it arrives at 9.9 s and is on screen 1.4 s later. Sets whose file is small meet the target (a 12 kB set: figure at 1.84 s). What would move it is the set files themselves, which `export.R` writes. In this one `taxon`, `name` and `resolved` are three strings per taxon, 290 kB gzipped each, `links.b` is 206 kB and the trees 421 kB. Making `name` and `resolved` sparse (schema 2, readers adapted in `figure.js` `taxaCol`, both shapes read) was tried and **does not help here**: 41,412 of 45,074 names differ from `taxon` ("X [group]"), so the export keeps full arrays for this set (10,046,401 bytes, 1.73 MB gzipped, identical to schema 1), and the re-measure is the same (header 1.64 s, figure 11.2 s). It helps sets where few names differ. A real saving here needs a different encoding of those strings (for example the `[group]` suffix stored once per group).
- `#/` on a phone, interactive 3.4 s (the example figure's draw at 3.2 s in the emulator; see above).
- First paint is 0.68 s here and 1.57 s on the DevTools "Fast 3G" preset: its 562 ms round trip makes the HTML and the stylesheet alone 1.1 s.

## Files

Changed: `index.html`; `assets/js/{main,overview,hero,example,settable,setpage,util,metaweb}.js`; `assets/css/{hero,site}.css`; `build/{hero.R,check.R,README.md}`; `DESIGN.md`; `.gitignore`.
New: `assets/js/{hero-paint,overview-below,sets}.js`; `assets/hero/meta.json`, `assets/hero/{1x,2x}/*.webp` (272 files, 16 MB); `build/hero-raster.mjs`, `build/hero-render.{html,js}`; `build/perf/` (the harness below); `assets/img/hero.webp` is rewritten. `build/hero-geom.bin` (7 MB) is written by `hero.R` and git-ignored.

## Running it again

```
cd site/build/perf
openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/perf/key.pem -out /tmp/perf/cert.pem -days 30 -subj /CN=localhost -addext subjectAltName=IP:127.0.0.1
node server.mjs <site dir> 8802 &                   # HTTP/2, gzip, max-age=600
export CHROME=/path/to/chrome LD_LIBRARY_PATH=...   # a Chrome that starts headless
./runall.sh after https://127.0.0.1:8802            # 3 runs per route into /tmp/perf/runs/
node report.mjs before after                        # medians; long tasks: `longTasks()` in report.mjs
node sweep.mjs https://127.0.0.1:8802 1440          # every route, console errors
node trace.mjs 'https://127.0.0.1:8802/#/sets' 1440 fast3g 8 /tmp/perf/t.json   # long tasks with Layout / Paint / script split
```

Captures after the change, at 1440 and 390 (overview at rest, hovered, with the type filter and the spotlight, below the fold; the largest set): `.impeccable/review/perf/`.

After the schema 2 export: the largest set re-measured (3 runs, same figures as above) and all 133 routes swept at 1440 and at 390 wide, no console message, failed request or `null`/`undefined`/`NaN` text.
