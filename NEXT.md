# 28b Orthogonal link routing

## Goal
Add a user setting `ui.link_style` (`curved` | `orthogonal`, default `curved`). In `orthogonal` mode every
link is drawn as horizontal/vertical segments with 8 px rounded corners, still detouring around non-endpoint
cards. Edge labels sit on the midpoint of the longest segment. `check:layout` passes in both styles.

## Backend (`backend/gridhaven/api/settings_ui.py`, `backend/tests/test_api_settings_ui.py`)
- Add `LINK_STYLE_KEY = "ui.link_style"`, `LinkStyleLiteral = Literal["curved", "orthogonal"]`.
- `GET /api/settings/ui` -> `{"theme": str, "canvas_pattern": str, "link_style": "curved"|"orthogonal"}`.
  Unknown/corrupt stored value reads back as `"curved"`.
- `PUT /api/settings/ui` accepts optional `link_style`; partial updates keep other keys; invalid -> 422; 401 anon.
- Update every existing equality assertion in the test file to include `"link_style": "curved"`; add tests:
  default, round trip, partial, 422 on `"zigzag"`, corrupt stored value, 401.

## Frontend
- `src/api/types.ts`: `LinkStyle = "curved" | "orthogonal"`; add `link_style` to the UI settings types.
- New `src/canvas/linkStyle.ts` mirroring `canvasPattern.ts`: `LINK_STYLE_CHOICES`, `isLinkStyle`,
  `getLinkStyle`, `setLinkStyle(next, {sync?})`, `registerLinkStyleSync`, `syncLinkStyleFromServer`,
  `useLinkStyle()`; localStorage key `gridhaven.linkStyle`. Wire sync in `src/app/AppShell.tsx` like pattern.
- `src/canvas/routing.ts`:
  - `routeLink(s, t, obstacles, style: LinkStyle = "curved")`. `curved` = today's behaviour, unchanged.
  - `orthogonal`: always build orthogonal candidates (no bezier), reusing the existing lane/candidate search;
    the clear straight path when `s.x === t.x` is a single vertical segment. Corners via `roundedPath` (RADIUS 8,
    clamped to half the shorter adjacent segment). Never cross an inflated non-endpoint rect when a clear
    candidate exists. Route.kind is `"orthogonal"`.
  - Add `Route.labelAt: Pt`: curved -> same as `mid`; orthogonal -> midpoint of the longest segment of `points`
    (first one on ties). Export `longestSegmentMid(points: Pt[]): Pt`.
- `src/canvas/LinkEdge.tsx`: read `useLinkStyle()`, pass to `routeLink`, place label at `route.labelAt`.
  Animated flow (28a) must still work on the orthogonal path.
- `src/pages/CanvasView.tsx` (~line 562): pass the style to `routeLink` and seed `placeLabels` from `labelAt`.
- `src/settings/AppearanceSection.tsx`: "Link style" radio group (Curved, Orthogonal) under Canvas background,
  same pattern as the background picker: roving arrow-key focus, `role="radiogroup"`, aria-checked, revert +
  inline error text on save failure, disabled in read-only share view.
- Command palette: `link style: curved`, `link style: orthogonal`.

## UI states
- Settings: loading (control disabled while UI settings load), error (inline "Could not save link style",
  previous value restored), no empty state. Canvas with zero links is unchanged.
- Taste rules: one stroke weight (1.5 px) in both styles, no arrowheads, corners 8 px radius (not sharp, not
  loopy), no new colours, focus ring visible on radios, works at 390 px, labels never overlap cards.

## check-layout (`frontend/scripts/check-layout.mjs`)
- New flag `--style curved|orthogonal` (default curved): PUT `/api/settings/ui` with that `link_style` before
  loading the canvas. In orthogonal mode add rule `non-orthogonal edge`: parse each rendered edge `d`; every
  `L` segment must be horizontal or vertical (|dx|<0.5 or |dy|<0.5), `C` commands are offenders.
- Existing rules (`edge-through-node`, overlaps, handles, arrowheads, edges above nodes, `--labels`) run in both.
- Add npm script `check:layout:ortho` = `node scripts/check-layout.mjs --style orthogonal --labels --shot canvas-orthogonal.png`.

## Acceptance criteria
1. `cd backend && ruff check . && pytest` green, including the new settings tests.
2. `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` green.
3. Vitest `routing.test.ts`: orthogonal route for offset endpoints has only H/V segments (no `C` in path);
   a route blocked by a rect between endpoints does not intersect the inflated rect; corner radius <= 8;
   `longestSegmentMid` returns the midpoint of the longest segment; curved routes are byte-identical to before.
4. Vitest `linkStyle.test.ts`: default curved, localStorage persistence, invalid stored value -> curved,
   server sync calls `putUi({ link_style })`.
5. Vitest `AppearanceSection.test.tsx`: picking Orthogonal calls `putUi({ link_style: "orthogonal" })`; a
   rejected save reverts and shows the error; arrow keys move selection.
6. `npm run check:layout` and `npm run check:layout:ortho` both exit 0 against the real backend;
   `docs/screenshots/canvas-orthogonal.png` committed showing right-angle links with rounded corners.
