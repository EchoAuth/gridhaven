# Screenshots per theme (33d3)

## Goal
One Playwright script that captures every sidebar page from the real UI against the seeded demo backend,
in all 7 themes at 1440x900 plus Graphite at 390x844, and a README gallery built from those files.
No app code changes unless a page is broken at capture time (fix only that, minimal).

## Files
- Create `frontend/scripts/pages-shot.mjs` (reuse `harness.mjs`: `requireDist`, `startBackend`, `signIn`,
  `chromiumPath`, `outDir`, `BASE`; follow the structure of `services-shot.mjs`).
- Create `frontend/scripts/pages-list.mjs`: exports `readNavPages()` and `readThemeIds()`.
  - `readNavPages()` reads `frontend/src/app/nav.ts` as text and regex-extracts every `{ to: "...", label: "..." }`
    in order, returning `[{ to, label, slug }]` (slug = `to` without leading `/`, e.g. `floor-plans`).
  - `readThemeIds()` reads `frontend/src/themes/index.ts` `THEMES` order and each theme file's `id:` value
    (graphite, paper, blueprint, phosphor, dusk, slate-contrast, ink).
  - Throw if fewer than 20 pages or not exactly 7 themes (guards against a silent regex break).
- Create `frontend/src/app/pagesList.test.ts` (vitest): import `readNavPages`/`readThemeIds` and assert they equal
  `NAV.map(n => n.to)` and `THEMES.map(t => t.id)` exactly. Add `// @ts-expect-error` or a `.d.mts` if TS needs it.
- `frontend/package.json`: add `"screenshots:pages": "node scripts/pages-shot.mjs"`.
- `Makefile`: add target `screenshots-pages` (`cd frontend && npm run build && npm run screenshots:pages`), add to `.PHONY`.
- `README.md`: new section `## Every page` directly after the existing theme gallery (do not remove existing images).
- Output: `docs/screenshots/pages/<theme>/<slug>.jpg` and `docs/screenshots/pages/mobile/<slug>.jpg`.

## Script behaviour
1. One backend, one browser, one signed-in context per theme; set theme via both
   `localStorage.setItem("gridhaven.theme", id)` init script and `PUT /api/settings/ui {theme: id}`.
2. Before capturing, run every check once (`GET /api/services`, `POST /api/checks/{id}/run`) so Services,
   Health and Alerts show states, as `services-shot.mjs` does.
3. For `/canvas`, resolve the first canvas id via `GET /api/canvases` and visit `/canvas/<id>`; wait for
   `.react-flow__node` visible. For other pages: `goto` with `waitUntil: "networkidle"`, then wait until no
   `[aria-busy="true"]` remains (10 s timeout).
4. Fail the page (collect, keep going, exit 1 at end) if a visible `[role="alert"]` is present, if the
   `main` landmark is empty, or if any console `error` / `pageerror` fired on that page.
5. Viewport-only screenshot (not fullPage), `type: "jpeg", quality: 82`.
6. Mobile pass: Graphite, 390x844, same pages; additionally fail if
   `document.documentElement.scrollWidth > innerWidth`.
7. Flags: `--theme <id>` and `--page <slug>` to limit the run (repeatable); default is everything.
8. After the run, sum sizes under `docs/screenshots/pages/`; fail if over 25 MB. Print a summary line
   `pages: N, themes: 7, files: M, size: X MB, failures: K`.

## README gallery
- Table, one row per nav page grouped under the six nav group names (Map, Monitor, Inventory, Network,
  Knowledge, System) as bold row separators. Columns: Page, Graphite (image, `width="360"`), Mobile
  (image, `width="120"`), Other themes (text links to the 6 other jpgs).
- Every image has descriptive alt text ("The Racks page in the Graphite theme: rack elevation with mounted devices").
- One line under the heading: how to regenerate (`make screenshots-pages`).

## Acceptance criteria
1. `cd frontend && npm run build && npm run screenshots:pages` exits 0 and writes 7 x N + N files
   (N = nav pages, currently 20, so 160 files) under `docs/screenshots/pages/`; total size at most 25 MB.
2. `npm run screenshots:pages -- --theme paper --page racks` writes only `pages/paper/racks.jpg`.
3. `pagesList.test.ts` passes; adding a nav entry without updating anything else still passes (list is derived).
4. Every README image path under `docs/screenshots/pages/` exists (`python scripts/check-links.py` passes).
5. Manually opening 5 random images: correct theme colours, real seeded data, no spinner, no error banner.
6. Frontend lint, typecheck, vitest, build green; backend ruff + pytest untouched and green.
7. Commit the generated images together with the script: `feat: screenshots per theme (33d3)`.

## UI / taste rules
No new screens. Screenshots must show populated states (seeded data), never empty/loading/error; if a page
is empty on the demo seed, note it in the summary output rather than faking data.
