# Canvas background pattern and status halo (28a)

## Goal
Make the canvas background follow the active theme's `pattern` (with a user override), give down and
degraded devices a visible halo that never relies on colour alone, and animate link flow between
healthy nodes only when the user allows motion. Themed faceplates, link kinds and edge labels shipped
in 26d/26e, so they are out of scope here.

## Backend
- `backend/gridhaven/api/settings_ui.py`: extend `UiSettings` with
  `canvas_pattern: Literal["theme","dots","grid","lines","none"] = "theme"`, stored under the key
  `ui.canvas_pattern`. `PUT /api/settings/ui` accepts partial bodies: every field is optional and
  only the fields sent are written. `GET` always returns both fields. Unknown or invalid stored values
  read back as the default. A body of only `{"theme": ...}` keeps working as before.
- `backend/tests/test_api_settings_ui.py`: tests for the default, round trip, partial PUT leaving the
  other field unchanged, 422 on a bad pattern, and 401 without a session.

## Frontend
- `frontend/src/api/types.ts`: `UiSettings { theme: string; canvas_pattern: CanvasPattern }` and
  `export type CanvasPattern = "theme"|"dots"|"grid"|"lines"|"none"`. Make the PUT body
  `Partial<UiSettings>`.
- New `frontend/src/canvas/canvasPattern.ts`: `getCanvasPattern()`, `setCanvasPattern(p)` (localStorage
  key `gridhaven.canvasPattern`, then server sync through the same syncer pattern as `theme.ts`),
  `useCanvasPattern()`, and the pure function `resolvePattern(choice, theme): "dots"|"grid"|"lines"|"none"`.
  Also add `backgroundProps(p)`: dots means `Dots` with gap 16 and size 1, grid means `Lines` with gap 16
  and lineWidth 0.5, lines means `Lines` with gap 64 and lineWidth 1, none means no `<Background>`.
  The colour is always `var(--canvas-pattern-color)`.
- `frontend/src/pages/CanvasView.tsx`: replace the hard-coded `BackgroundVariant.Dots` with the
  resolved pattern. Changing the theme or the override updates it instantly, without a reload.
  The share view (read-only) uses the same pattern logic.
- On boot, wherever the theme is synced from `GET /settings/ui`, also apply `canvas_pattern`.
- `frontend/src/settings/AppearanceSection.tsx`: add a "Canvas background" radiogroup below the theme
  cards with the options Theme default (shows the resolved name, for example "Theme default (dots)"),
  Dots, Grid, Lines and None. Each option gets a 40x28 swatch drawn with CSS, not an image. Use the same
  arrow, Home and End keyboard handling as the theme cards. The group is disabled in read-only mode.
- Status halo in `frontend/src/canvas/Faceplate.tsx` and `faceplate.css`:
  - Add the modifier class `faceplate--halo-down` (2 px solid ring in `var(--down)` with a 4 px soft
    outer glow at 35 % alpha) and `faceplate--halo-degraded` (2 px dashed ring in `var(--degraded)`).
    No halo for ok or unknown.
  - Non-colour cue: down cards show a small "DOWN" caps tag (600 weight, 10 px, tabular) next to the
    status dot. Degraded cards show "DEGRADED". Neither tag may overlap the name or IP; reserve the
    space the way the status dot already does. Keep the existing `aria-label` on the dot.
  - The halo must not change the card's layout box, so use outline/box-shadow and never border-width.
    `check:layout` bounding boxes must stay identical.
- Link flow in `frontend/src/canvas/LinkEdge.tsx` and `flow.css`: CanvasView sets
  `edge.data.flow = true` when both endpoint nodes have status `ok`. Flowing edges get the class
  `link-edge--flow`, which applies a `stroke-dasharray` and a `stroke-dashoffset` keyframe animation
  over 1.6 s, linear, infinite. Wrap this inside `@media (prefers-reduced-motion: no-preference)` so the
  stroke is solid and static otherwise. PNG/SVG export renders static strokes: the export root gets
  `.is-exporting`, which turns the animation off.

## Taste-skill rules
Calm ops-console look. One accent only, so the halo uses status tokens, never the accent. No glow on
healthy nodes. Keep the 4/8 rhythm in the new settings group, use tabular numerals, and no emoji. The
swatches use theme tokens so they read correctly in all 7 themes. The halo must still be visible in
Ink (mono) and Slate Contrast, which is why the dashed and solid cue plus the text tag exist.

## States
- Settings: while the UI settings load, the radiogroup shows the localStorage value. If the PUT fails,
  revert to the previous value and show an inline error line "Could not save background, retry",
  with a Retry button.
- Canvas: an empty canvas still shows the chosen pattern. Pattern "none" shows the flat `--canvas-bg`.

## Acceptance criteria
1. Backend `ruff check` and `pytest` pass, including the new settings tests.
2. Frontend `npm run lint`, `typecheck`, `test` and `build` pass, plus `npm run size` stays within budget.
3. Vitest checks that `resolvePattern("theme", graphite)` is `"dots"`, that an override wins over the
   theme, and that `backgroundProps("none")` is null.
4. Vitest checks that a Faceplate with status down has `faceplate--halo-down` and the text "DOWN",
   that degraded has `faceplate--halo-degraded` and "DEGRADED", and that ok has neither.
5. Vitest checks that a LinkEdge with `data.flow` has `link-edge--flow`, and that a CSS test or snapshot
   shows the animation only inside the `prefers-reduced-motion: no-preference` block.
6. Vitest checks that AppearanceSection renders 5 background options, that ArrowRight moves the
   selection, and that selecting one calls `putUi({canvas_pattern})`.
7. `npm run check:layout` still exits 0 against the real backend (no overlap or handle regressions).
8. Manual check in headless Chromium: switching Settings from Dots to Grid to None changes the canvas
   background with no reload. Save `docs/screenshots/canvas-halo.png` showing the demo canvas with
   at least one down node (seed or stub a failing check) in Graphite.
