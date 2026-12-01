# Theme picker in Settings (milestone 27)

## Goal
Add an "Appearance" section to `/settings`: a grid of 8 preview cards (System + the 7 themes from
`THEMES`). Each card renders a mini canvas using the real `Faceplate` component and the real zone
CSS classes, scoped to that theme's tokens, so the user sees the theme before picking it. Clicking
or pressing Enter/Space on a card applies it via the existing `setTheme(choice)` (which already
persists to localStorage and syncs to `PUT /api/settings/ui`). No backend changes.

## Files
- `frontend/src/theme.ts`: add `export function themeVars(t: Theme): CSSProperties` returning
  `{ "--<token>": value, ..., "--font-ui", "--font-mono", colorScheme }` (same data as `themeCss`,
  as an inline style object). Refactor `themeCss` to share the token list; output must not change.
- `frontend/src/settings/ThemePreview.tsx` (new): `ThemePreview({ theme }: { theme: Theme })`.
  Wrapper `div.theme-preview` with `style={themeVars(theme)}`, `aria-hidden="true"`, `inert`.
  Contents: background `var(--canvas-bg)` with the theme's pattern (dots/grid/lines/none) drawn by
  CSS from `--canvas-pattern-color`; one zone box using classes `flow-zone` + `flow-zone__head` +
  `flow-zone__name` (import `../canvas/flow.css`), name "LAN"; inside it two `<Faceplate>`:
  router "gw-01" 10.0.0.1 status ok, server "nas-01" 10.0.0.20 status down with services
  `[{name:"smb",port:445}]`; one static SVG path between them, stroke `var(--link-ethernet)`,
  width 1.5, no marker. Scale with `transform: scale(.6)` inside a fixed 16:10 box, overflow hidden.
- `frontend/src/settings/AppearanceSection.tsx` (new): `section.settings__panel` with
  `aria-labelledby="appearance-h"`, h2 "Appearance". A `role="radiogroup"` labelled "Theme" holding
  8 `role="radio"` buttons (`aria-checked` = current choice from `useThemeChoice()`). Each button:
  preview on top, below it theme name (600 weight) + scheme tag ("Dark"/"Light", "AAA" for
  slate-contrast). System card: split preview (left half `DEFAULT_DARK`, right half `DEFAULT_LIGHT`)
  with caption "Follows your OS". Roving tabindex: only the checked card is tabbable; Arrow
  Left/Up/Right/Down move focus and select (wrap around), Home/End go to first/last.
  Read-only (`useReadOnly()` true): cards are `aria-disabled`, clicks ignored, note "Theme changes
  are disabled in the read-only view."
- `frontend/src/settings/settings.css`: `.theme-grid` (auto-fill, `minmax(168px,1fr)`, gap
  `var(--s-3)`), card styles, checked state = 2 px `var(--action)` outline + check icon (reuse
  `CheckIcon` from `../icons/nav`), focus-visible ring, hover border `var(--line)`. 390 px: 2 columns.
- `frontend/src/pages/Settings.tsx`: render `<AppearanceSection />` first in the left column.
  Support `location.state.focusTheme` (number): focus the checked card on change.
- `frontend/src/app/commands.tsx`: add palette entry "Settings: Appearance" navigating to
  `/settings` with `state: { focusTheme: Date.now() }`.
- `frontend/src/settings/AppearanceSection.test.tsx` (new), `frontend/src/theme.test.ts` (extend).

## Acceptance criteria
1. `npm run lint`, `typecheck`, `test`, `build`, `size` pass; backend ruff/pytest unchanged and green.
2. Test: 8 radios rendered, names match `THEMES` order after "System"; the current choice has
   `aria-checked="true"` and `tabIndex=0`, all others `-1`.
3. Test: clicking "Dusk" calls `setTheme("dusk")` (localStorage `gridhaven.theme` becomes "dusk",
   `document.documentElement.dataset.theme === "dusk"`); the mocked `api.settings.putUi` (in
   `src/api/client.ts`) is called once with `{ theme: "dusk" }`.
4. Test: ArrowRight from System selects Graphite; End selects Ink; ArrowRight from Ink wraps to System.
5. Test: each preview wrapper's inline style sets `--g-main` to that theme's token value, and
   contains a `.faceplate` element (real component) and a `.flow-zone` element.
6. Test: `themeCss` output for every theme is byte-identical to before the refactor (snapshot).
7. Test: read-only mode: click does not change the theme; the note is shown.
8. Axe-style vitest check (existing helper from 24a) reports no violations for the section.
9. Palette test: "Settings: Appearance" exists and navigates to `/settings`.

## UI states
- Empty: not applicable (themes are static); never render zero cards.
- Loading: none; previews are synchronous. Server sync failure is already surfaced by 26b; do not
  add a second error message.
- Error: if the stored choice is unknown, "System" is checked (follows `getTheme()` fallback).

## Taste-skill rules
Calm, dense tool-like grid, no hero text; one accent (`--action`) for the checked state only; 4/8
rhythm via `--s-*` tokens; no gradients except the System split, no glassmorphism, no emoji; card
text from tokens of the active app theme, preview interior from its own theme; respect
`prefers-reduced-motion` (no transition on select when reduced). Works at 390 px, no horizontal scroll.
