# 26b Theme persistence and switchers

## Goal
Theme choice is stored server-side (setting key `ui.theme`) with localStorage as fallback and boot
cache, picked from a top-bar quick switcher menu (7 themes + System) and palette commands
`theme: <name>`. Replaces the dark/light toggle button. No backend migration (reuse `settings` table).

## Backend
- New `backend/gridhaven/api/settings_ui.py`: `router = APIRouter(prefix="/settings", tags=["settings"])`.
  - `GET /api/settings/ui` -> `200 {"theme": "graphite"|...|"system"}`; default `"system"` when no row.
  - `PUT /api/settings/ui` body `{"theme": str}` -> `200 {"theme": ...}`; upsert `Setting(key="ui.theme", value_json=<str>)`.
    Unknown theme -> 422. Allowed: `THEME_IDS = ("graphite","paper","blueprint","phosphor","dusk","slate-contrast","ink","system")`
    as a module constant; use a pydantic model with `Literal[...]`.
  - Both require a user (`UserDep`). With a share key: PUT must be rejected (existing GET-only rule);
    GET may be allowed but the client never calls it in share view.
- Register in `backend/gridhaven/main.py` on the `protected` router.
- New `backend/tests/test_api_settings_ui.py`: default system; PUT then GET round-trip; 422 on `"neon"`
  and on missing field; 401 unauthenticated; share key PUT rejected; Bearer token works.
- `docs/api.md`: add the two endpoints.

## Frontend
- `frontend/src/api/types.ts`: `export interface UiSettings { theme: ThemeChoice-like string }`.
- `frontend/src/api/client.ts`: `settings: { getUi(): Promise<UiSettings>, putUi(b: UiSettings) }`.
- `frontend/src/theme.ts`:
  - `export const THEME_CHOICES: ThemeChoice[]` (System first, then `THEMES` order).
  - `setTheme(choice, { sync = true })`: writes localStorage, applies, and if `sync` calls a
    registered syncer. `registerThemeSync(fn | null)` so theme.ts stays free of api imports.
  - Emit a `gridhaven:theme` window event after apply; export `useThemeChoice()` hook
    (`useSyncExternalStore`) returning the current choice.
  - `syncThemeFromServer(fetcher)`: on success with a valid id that differs from localStorage, call
    `setTheme(id, { sync:false })`; on any error keep localStorage silently.
- `frontend/src/app/ThemeSwitcher.tsx` (new): icon button in the top bar (`aria-label="Theme"`,
  `aria-haspopup="menu"`, `aria-expanded`) opening a `role="menu"` of 8 `role="menuitemradio"` items with
  `aria-checked`; each shows a 3-swatch strip (`g-main`, `action`, `ok` from tokens; System shows split
  Graphite/Paper) plus name. Arrow Up/Down/Home/End move focus, Enter/Space select, Escape closes and
  returns focus to the button, click outside closes. Selecting applies instantly and PUTs (not in
  readOnly). PUT failure: keep the local choice, show a small inline "Not saved to server" line in the
  menu for 4 s (no modal). Uses theme tokens only, 4/8 spacing, visible focus ring, works at 390 px
  (menu right-aligned, max-width `calc(100vw - 16px)`).
- `frontend/src/app/AppShell.tsx`: remove toggle button, `toggleTheme`, Sun/Moon usage and the
  `app:theme` command. Render `<ThemeSwitcher />`. After auth (not readOnly) call
  `registerThemeSync(c => api.settings.putUi({theme:c}))` and `syncThemeFromServer(api.settings.getUi)`
  once. Palette commands: one per choice, `id: "theme:<id>"`, label `theme: <Name>` (and `theme: System`),
  group `"App"`, run `setTheme(id)`; available in readOnly too (local only).
- Tests (vitest): `theme.test.ts` (sync on/off, server value applied, server error keeps local,
  invalid server value ignored); `app/ThemeSwitcher.test.tsx` (opens, 8 items, aria-checked, keyboard
  nav, Escape restores focus, select calls PUT, PUT failure shows message, readOnly does not PUT);
  update `AppShell.test.tsx` / `CommandPalette.test.tsx` for the removed toggle and new `theme:` commands.

## States
- Loading: menu usable immediately from localStorage; server value applied silently when it arrives.
- Error: server GET fails -> local choice stays, no UI noise. PUT fails -> inline note as above.
- Empty: no server row -> `system`.
Taste rules: calm tool-like menu, no colour-only cue (checked item has a check mark and aria-checked),
no new hardcoded colours, tabular/mono not needed, motion none or under 120 ms and off under
`prefers-reduced-motion`.

## Acceptance
1. `ruff check`, `ruff format --check`, `pytest` pass, incl. new test file.
2. `npm run lint`, typecheck, `npm test`, `npm run build` pass; bundle budget script still passes.
3. Choosing "Dusk" in the switcher sets `html[data-theme=dusk]` instantly and `GET /api/settings/ui`
   then returns `{"theme":"dusk"}`; reload in a fresh browser profile after login shows Dusk.
4. Palette lists 8 `theme:` commands; `theme: Ink` applies Ink.
5. No flash on load still holds (boot script in `index.html` unchanged and still reads localStorage).
6. Share view: switcher works locally, no PUT is sent.
Commit: `feat: 26b theme persistence and switchers`.
