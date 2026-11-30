# Polish: content and performance (24b)

## Goal
Ship a lean production bundle (route-level code splitting, dev-only gallery routes, enforced
budget) and make the demo seed and empty states feel finished. No new features, no API changes.

## 1. Route-level code splitting (`frontend/src/routes.tsx`)
- Keep `AppShell`, `AuthLayout`, `RequireAuth`, `Login`, `Setup`, `NotFound` eager.
- Load every other page with React Router's route `lazy` (`lazy: () => import("./pages/X").then(m => ({ Component: m.default }))`)
  or `React.lazy` + one `<Suspense>` inside `AppShell`'s `<main>` and in `ShareView`'s outlet.
  Pages: CanvasHome, CanvasView, Discovery, Import, Docs, Settings, ShareView, DevFaceplates, DevFlow.
- Suspense fallback: a quiet inline loader in the content area (reuse the existing loading text/style used
  by pages, e.g. `<p className="muted" role="status">Loading…</p>`), never a full-screen spinner;
  shell (sidebar, top bar) must stay rendered while a page chunk loads.
- `@xyflow/react`, `html-to-image`, `react-markdown`, `remark-gfm` must not be imported (directly or
  transitively) by any eager module. Move any shared helper that drags them in.
- Update tests that render `routes` (`AppShell.test.tsx`, `a11y.test.tsx`, `Setup.test.tsx`, others)
  to use `findBy*` / `await` where the lazy page now resolves asynchronously.

## 2. `/dev/*` routes dev-only
- In `routes.tsx`, include `dev/faceplates` and `dev/flow` only when `import.meta.env.DEV` is true
  (spread a conditional array) so the production build tree-shakes both pages and their CSS.
- `AppShell.tsx` line ~118: keep the "Faceplates" title special case working in dev only.
- Delete `frontend/src/pages/Placeholder.tsx` (unused).

## 3. Bundle budget
- New `frontend/scripts/check-bundle.mjs` (Node, no deps): reads `dist/index.html`, finds the entry
  `<script type="module" src>` and its `modulepreload` links, sums their raw byte sizes; also lists
  every `dist/assets/*.js`. Fails (exit 1) with a readable table if:
  entry + preloaded JS > 300 KB raw, or any single JS chunk > 450 KB raw. Prints sizes in KB with gzip
  size (`zlib.gzipSync`) as info. Thresholds are constants at the top of the file.
- `package.json`: `"size": "node scripts/check-bundle.mjs"`.
- `ci/workflows/ci.yml`: add `- run: npm run size` right after `npm run build` in the frontend job.
- Optionally use Vite `build.rollupOptions.output` chunking only if needed to meet the budget; prefer lazy routes.

## 4. Demo seed review (`backend/gridhaven/seed.py`, `backend/tests/test_seed.py`)
- Give the `Core` zone explicit `width=640, height=200` so all three core nodes sit inside it.
- Add checks: `core-sw` ICMP `192.168.1.2`; `nas-01` TCP `192.168.20.20` port 445;
  `ct-pihole` TCP `192.168.20.13` port 53. Total checks = 6, each on a distinct node.
- Add page `nas-01` (node-linked to nas-01, one revision) with real content: shares, backup target
  for pve-01, link `[[pve-01]]` and `[[network-overview]]`. In `OVERVIEW_MD` turn `nas-01` into `[[nas-01]]`;
  in `PVE_MD` add a line linking `[[nas-01]]` and `[[network-overview]]`. Pages = 3, revisions = 3.
- Update counts in `test_seed.py`; add a test that every `[[link]]` in seeded pages resolves to a seeded
  slug and that pve-01 has at least two backlinks (use the existing backlinks helper/API).

## 5. Empty-state review (copy only, keep existing classes)
Each must say what lives here and the next action; no "No data" style text. Fix if not met:
- `PageList.tsx` "No pages yet." (read-only variant): say "No pages have been written yet."
- `ChecksSection.tsx` "No results yet": "No results yet. The first run happens within one interval."
- `CommandPalette.tsx` and `CanvasSearch.tsx` no-match rows: include the query, e.g. `No matches for "x"`.
- Update affected test assertions.

## Taste-skill rules that apply
Calm tool-like loader (no spinner hero, no skeleton shimmer gradients), plain direct empty-state copy,
no emoji, existing tokens/spacing only (4/8 rhythm), layout must not shift when a lazy page resolves.

## Acceptance criteria
1. `cd frontend && npm run lint && npm run typecheck && npm test && npm run build && npm run size` all pass.
2. `dist/assets` contains more than one JS chunk; the entry chunk does not contain the strings
   `react-flow` / `xyflow` (grep) and no file under `dist` contains `DevFaceplates` or `dev/flow`.
3. Production build: navigating to `/dev/faceplates` renders the Not found page.
4. Lazy pages render inside the shell; a vitest asserts the sidebar is present while `/canvas` loads.
5. `cd backend && ruff check . && ruff format --check . && pytest` pass; seed has 6 checks, 3 pages,
   all wiki links resolve.
6. `rg -n "Placeholder" frontend/src` finds no import of the deleted component.
7. `.github/workflows/` is not created or modified.
