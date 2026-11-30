# Documentation search and entry points (17c)

Goal: full-text search on `/docs` with highlighted snippets, palette entries for docs, and a "Docs"
button in the canvas node panel that opens or creates the device page. No new tables or migrations.

## Backend (small)
- `backend/gridhaven/docs/search.py`: in `_fts_query`, make the LAST term a prefix match
  (`"rout"*`) so search-as-you-type works; other terms stay exact quoted phrases. Escape `"` as now.
- `backend/tests/test_api_pages.py`: add tests: `GET /api/search?q=rout` finds a page whose body
  has "router"; snippet contains `<mark>`; `q=` blank returns `[]`; a query with `"` or `*` does not 500.

## Frontend: API
- `frontend/src/api/types.ts`: `export interface SearchResult { page_id: number; slug: string; title: string; snippet: string }`
- `frontend/src/api/client.ts` under `api.pages`:
  `search: (q: string, limit = 20) => request<SearchResult[]>("GET", "/search?q=...&limit=...")` (encode q),
  `forNode: (nodeId: number) => request<PageRead>("GET", "/nodes/${nodeId}/page")`.
- `client.test.ts`: one test each for the two URLs.

## Frontend: search on /docs
- New `frontend/src/docs/Snippet.tsx`: `<Snippet text={snippet} />` splits on literal `<mark>` /
  `</mark>` and renders text nodes plus `<mark>` elements. NEVER `dangerouslySetInnerHTML`. Any other
  markup in the snippet (e.g. `<script>`) renders as literal text.
- New `frontend/src/docs/SearchResults.tsx`: props `{ q: string }`. Debounce 200 ms, call
  `api.pages.search(q)`, ignore stale responses. States: loading (2 skeleton rows, `role="status"`),
  error (`role="alert"` + Retry), empty ("No page text matches “q”."), results as `<ul>` of links to
  `/docs/:slug` with title (bold) and `<Snippet>` below in muted text, 2-line clamp.
- `PageList.tsx`: rename input label/placeholder to "Search pages" (`aria-label="Search pages"`),
  give it `ref` support (forwardRef or `inputRef` prop) so it can be focused. When `filter` is non-empty,
  render existing title matches under a small heading "Titles" and `<SearchResults q={filter} />`
  under heading "In page text". Empty-filter behaviour is unchanged.
- `pages/Docs.tsx`: sync the filter with the URL search param `q` (`useSearchParams`, replace: true),
  so `/docs?q=nas` opens with results. Read `location.state`: `{ focusSearch?: number }` focuses the
  search input; `{ newPage?: number }` opens the New page form (`setCreating({title:"",slug:""})`).
  Key effects on the token value, as `pages/Discovery.tsx` does with `focusScan`.
- `docs.css`: `mark` uses accent-tinted background from tokens (no new colours), `border-radius: 2px`,
  inherits text colour. Headings use the existing small-caps/label style of the app.

## Frontend: palette
- `app/commands.tsx`: add `"Docs"` to `Command["group"]`; `CommandPalette.tsx` GROUPS order
  `Navigate, Canvas, Devices, Docs, App`.
- `app/AppShell.tsx` `useRegisterCommands`: `docs:search` "Search docs" ->
  `navigate("/docs", { state: { focusSearch: Date.now() } })`; `docs:new` "New docs page" ->
  `navigate("/docs", { state: { newPage: Date.now() } })`. Both group `"Docs"`.

## Frontend: node panel
- New `frontend/src/docs/NodeDocsButton.tsx`: props `{ nodeId: number; nodeName: string }`.
  On mount calls `api.pages.forNode(nodeId)`. States: loading (button disabled, label "Docs"),
  found (label "Open docs", navigates to `/docs/:slug`), missing/404 (label "Create docs page"),
  error (inline muted text + Retry). Create: `api.pages.create({ title: nodeName, node_id: nodeId,
  body_md: "" })`; on 409 whose detail mentions slug, retry once with `slug: slugify(name)+"-"+nodeId`
  (`docs/slug.ts`); on 409 "node already has a page" refetch `forNode` and navigate. Then navigate.
  Busy state disables the button. Errors shown inline with `role="alert"`.
- `pages/CanvasView.tsx`: render `<NodeDocsButton key={`docs-${panel.id}`} ...>` between `NodeForm`
  and `ChecksSection` in the "Device" panel. Navigation passes through the existing layout blocker.

## Tests (vitest)
- `docs/Snippet.test.tsx`: marks rendered as `<mark>`; `<script>x</script>` appears as text, no script element.
- `docs/SearchResults.test.tsx`: results with snippet; empty; error + Retry calls again.
- `pages/Docs.test.tsx`: `/docs?q=nas` shows "In page text" results; palette state `newPage` opens form.
- `docs/NodeDocsButton.test.tsx`: found -> "Open docs" navigates; 404 -> create called with node_id
  then navigates; slug 409 retries with suffixed slug.
- `app/CommandPalette.test.tsx` or `AppShell.test.tsx`: "Search docs" and "New docs page" listed under Docs.

## Taste-skill rules
Dense ops-console list, no cards; 4/8 px rhythm; one accent (only for `mark` tint and focus ring);
tabular numerals unchanged; purposeful empty copy (no lorem); no emoji; works at 390 px (results
wrap, button full-width in panel); visible focus states; both themes legible.

## Acceptance
1. `make lint test build` (ruff, pytest, eslint, tsc, vitest, vite build) all green.
2. `GET /api/search?q=rout` returns the router page with `<mark>` in snippet.
3. Typing in /docs search shows title matches and full-text matches with highlighted terms; URL has `?q=`.
4. Palette shows "Search docs" (focuses input) and "New docs page" (opens form) under group Docs.
5. Node panel "Docs" button opens an existing device page or creates one linked via `node_id`.
6. No `dangerouslySetInnerHTML` added (grep).
