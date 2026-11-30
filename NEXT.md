# Frontend foundation: tokens, app shell, API client

Goal: replace the placeholder `App.tsx` with a real ops-console shell (sidebar, top bar, routes),
a token-based design system with dark/light themes, and a typed API client for the existing REST API.
No canvas rendering yet (milestone 6). Frontend only; no backend changes.

Files
- `frontend/package.json`: add `react-router` (v7, `createBrowserRouter`), `@fontsource-variable/geist`,
  `@fontsource-variable/geist-mono` (self-hosted fonts, no CDN). Keep `npm ci` lockfile in sync.
- `frontend/src/styles/tokens.css`: `:root` + `[data-theme="dark"]` / `[data-theme="light"]`.
  Spacing `--s-1..--s-8` = 4,8,12,16,24,32,48,64. Radius `--r-sm 4px`, `--r-md 6px`, `--r-lg 8px`.
  Colours: `--g-main`, `--g-alt` (panels), `--g-sunk` (canvas well), `--ink` (warm near-black in light,
  never #000; near-white in dark), `--muted`, `--line` (ink at 12-15%), one accent `--action`
  (teal/green family, OKLCH hue 150-200; NOT violet 270-330, no gradients), `--action-ink`,
  status tokens `--ok`, `--warn`, `--down`, `--unknown`. Type: `--font-ui: "Geist Variable"`,
  `--font-mono: "Geist Mono Variable"`, sizes `--t-label 13px`, `--t-small 14px`, `--t-body 16px`,
  `--t-h2 20px`, `--t-h1 24px`. `.num { font-variant-numeric: tabular-nums; }`.
- `frontend/src/styles/base.css`: box-sizing reset, body uses tokens, `:focus-visible` 2px `--action` ring
  (no animation), `.btn`, `.btn--primary` (only filled accent), `.btn--secondary`, `.icon-btn` (32px,
  aria-label required), `.skip-link`. Buttons: 1px lift-free "step" on hover (bg shift), press = translateY(1px).
  `prefers-reduced-motion` disables transitions.
- `frontend/src/theme.ts`: `getTheme()/setTheme(t: "dark"|"light"|"system")`, persists to
  `localStorage["gridhaven.theme"]`, sets `document.documentElement.dataset.theme`; default follows
  `prefers-color-scheme`.
- `frontend/src/api/types.ts`: TS types mirroring `backend/gridhaven/schemas/canvas.py`:
  `NodeType` = server|vm|container|switch|router|ap|nas|iot|service; `LinkKind` = ethernet|wifi|vlan|virtual;
  `ZoneKind` = zone|vlan; `Viewport`, `Canvas` (CanvasRead), `CanvasDetail`, `Zone`, `Node`, `Link`,
  `Layout`, plus `*Create` / `*Update` (Partial) shapes, `Meta {app_name, version}`.
- `frontend/src/api/client.ts`: `class ApiError extends Error {status; detail}` (parses FastAPI
  `{detail}` incl. 422 arrays into a readable message); `request<T>(method, path, body?)` with base `/api`,
  JSON, `credentials: "same-origin"`, 204 returns `undefined`. Exported `api` object:
  `meta()`, `canvases.list/get/create/update/remove/getLayout/putLayout`,
  `zones.list(canvasId)/create(canvasId,b)/update(id,b)/remove(id)`, same for `nodes` and `links`.
  Paths: `/canvases`, `/canvases/{id}`, `/canvases/{id}/layout`, `/canvases/{id}/{zones|nodes|links}`,
  `/{zones|nodes|links}/{id}`.
- `frontend/src/app/AppShell.tsx`: left sidebar (232px; collapses to an icon rail under 1024px and to a
  top bar + menu sheet under 640px) with app name from `/api/meta` (fallback "Gridhaven"), nav items
  Canvas, Discovery, Docs, Settings (`NavLink`, `aria-current="page"`), version in `.num` at the foot.
  Top bar 48px: page title, slot for actions, theme toggle `icon-btn` (aria-label "Switch to light theme"
  / "Switch to dark theme"). Icons: simple inline SVG drawn for this project, 1.5px stroke, currentColor,
  in `frontend/src/icons/nav.tsx` (no emoji, no icon library).
- `frontend/src/routes.tsx`: `/` redirects to `/canvas`; `/canvas`, `/discovery`, `/docs`, `/settings`;
  `*` = not-found view with link back to Canvas.
- `frontend/src/pages/CanvasHome.tsx`: calls `api.canvases.list()`. States: loading (skeleton rows,
  `role="status"` "Loading canvases"), error (`role="alert"` with ApiError message + Retry secondary button),
  empty ("No canvases yet" + one line on what a canvas holds + primary "New canvas" button that POSTs
  `{name:"Untitled canvas"}` and reloads), ready (list: name, description, node/link counts in `.num`,
  default marker). Other pages: one-line purposeful placeholder stating which milestone brings it.
- `frontend/src/main.tsx`, `App.tsx`: mount `RouterProvider`, import fonts + CSS. `index.html`: title
  "Gridhaven", `viewport-fit=cover`, `<meta name="theme-color">`.
- Tests (vitest, `frontend/src/**/*.test.ts(x)`), replacing `App.test.tsx`:
  `api/client.test.ts`, `theme.test.ts`, `pages/CanvasHome.test.tsx`, `app/AppShell.test.tsx`.

Taste-skill rules that apply (app UI subset): 90-95% neutral interface, one accent only on primary
button/focus/links/state; never violet/lavender, no gradients, no glass, no shadows on buttons; labels
13px/500 sentence case, no tracked capitals; nothing under 13px; body text 4.5:1+ contrast (ink 7:1);
spacing only from the 4/8 scale; every icon-only control has aria-label; one filled button per view;
headings step h1 > h2; visible focus ring; no fade-in-on-scroll.

Acceptance criteria
1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` all pass; backend `pytest` untouched and green.
2. client test: 204 resolves undefined; 404 `{detail:"Canvas not found"}` throws ApiError status 404 with that
   message; 422 array detail produces a message containing the field name; POST sends JSON body + header.
3. theme test: `setTheme("light")` sets `data-theme="light"` and persists; reload reads it back; "system"
   follows mocked `matchMedia`.
4. CanvasHome test covers loading, error+Retry (refetch called twice), empty (button posts then lists), ready
   (renders name and counts).
5. AppShell test: nav has 4 links, active route has `aria-current="page"`, theme button toggles its label.
6. With backend on :8080 and `GRIDHAVEN_SEED_DEMO=true`, `npm run dev` shows the seeded canvas at `/canvas`;
   layout usable at 390px width (no horizontal scroll).
7. No hard-coded colour hex values outside `tokens.css`; no files under `.github/`.
