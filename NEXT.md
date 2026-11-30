# Theme tokens and engine (26a)

## Goal
Replace the hard-wired dark/light pair with 7 themes defined as plain TS token files. Each theme
applies at runtime as CSS variables, loads without a flash, supports "System", and has a contrast
test that fails the build when a theme is below AA. No server persistence, no new switcher UI yet (that is 26b).

## Files
- `frontend/src/themes/types.ts`: `ThemeTokens` (record of token name to CSS colour string),
  `Theme = { id; name; scheme: "dark" | "light"; pattern: "dots" | "grid" | "lines" | "none"; fonts: { ui; mono }; tokens: ThemeTokens; minContrast: 4.5 | 7 }`.
- One file per theme: `graphite.ts` (dark default), `paper.ts` (light default), `blueprint.ts`, `phosphor.ts`
  (green terminal, mono UI font), `dusk.ts` (warm dark), `slate-contrast.ts` (`minContrast: 7`), `ink.ts` (e-ink mono, light, greys only, no accent hue).
  Colour values must be `#rrggbb` or `#rrggbbaa`, so the contrast test can parse them without a colour library.
  Graphite and Paper should match the current dark/light palettes in `src/styles/tokens.css`, converted to hex.
- `frontend/src/themes/index.ts`: `THEMES: Theme[]` in the order above, `getThemeById(id)`, `DEFAULT_DARK="graphite"`, `DEFAULT_LIGHT="paper"`.
  Adding a theme must mean adding one file and one import line.
- `frontend/src/themes/contrast.ts`: `parseHex`, `relativeLuminance`, `contrastRatio(fg, bg)` (WCAG 2.x formula; alpha composited over bg).
- `frontend/src/themes/themes.test.ts`: contrast and completeness tests (see criteria).
- Rewrite `frontend/src/theme.ts`: `ThemeChoice = ThemeId | "system"`; `getTheme()` reads localStorage `gridhaven.theme`
  (map legacy `"dark"` to graphite and `"light"` to paper), `resolveTheme()` returns a `Theme` (system means graphite or paper via `prefers-color-scheme`),
  `setTheme(choice)`, `applyTheme()`. `applyTheme` writes all tokens plus `--font-ui`, `--font-mono` and `--canvas-pattern` into a single
  `<style id="gh-theme">:root{...}</style>`. It sets `html[data-theme=<id>]` and `html[data-scheme=dark|light]` and the `color-scheme`, updates `meta[name=theme-color]`,
  and caches the generated CSS text in localStorage `gridhaven.theme.css`. When the choice is "system", it re-applies on `matchMedia` change.
- `frontend/index.html`: a small inline `<script>` in `<head>` before any stylesheet. It reads `gridhaven.theme.css` and `gridhaven.theme`
  and injects `<style id="gh-theme">` plus the `data-theme` and `data-scheme` attributes synchronously, in a try/catch. Keep it under 20 lines.
- `frontend/src/styles/tokens.css`: keep spacing, type and layout tokens. Keep a static Graphite fallback on `:root` and
  a Paper fallback under `@media (prefers-color-scheme: light)`, so a first visit without the cache does not flash. Remove the `[data-theme=...]` blocks.
- `AppShell.tsx`: the existing toggle button and the "Toggle theme" palette command flip between graphite and paper (by current `scheme`).
  Keep the aria-labels "Switch to light theme" and "Switch to dark theme". Update `AppShell.test.tsx` and `theme.test.ts` to expect `data-theme` to be `graphite`/`paper`.

## Required tokens (every theme defines all of them)
Existing: `g-main g-alt g-sunk ink muted line action action-hover action-ink ok warn down unknown danger danger-ink`.
New: `canvas-bg canvas-pattern-color face-bg face-edge face-ink face-muted link-ethernet link-wifi link-vlan link-virtual
zone-fill zone-edge zone-ink selection shadow degraded`. `shadow` is a colour (with alpha) and is used in a later milestone.

## Acceptance criteria (all testable with vitest)
1. `THEMES` has exactly 7 entries with unique ids: graphite, paper, blueprint, phosphor, dusk, slate-contrast, ink.
2. Every theme defines every required token, and every value matches `/^#[0-9a-f]{6}([0-9a-f]{2})?$/i`.
3. Contrast test: `ink` and `muted` on `g-main`, `g-alt` and `g-sunk`; `action-ink` on `action`; `danger-ink` on `danger`; `face-ink` and `face-muted` on `face-bg`;
   `zone-ink` on `zone-fill` composited over `canvas-bg`; `ok`, `warn`, `degraded`, `down` and `unknown` on `g-main` and `face-bg`, all at or above `theme.minContrast`.
   Link colours on `canvas-bg` must be at least 3:1. The failure message names the theme, the pair and the ratio.
4. `contrastRatio("#000000","#ffffff")` is 21 (to 2 dp). A unit test proves that a deliberately bad fake theme fails the checker function.
5. `setTheme("dusk")` sets `data-theme="dusk"` and `data-scheme="dark"`, writes `#gh-theme` that contains `--g-main:`, and caches the CSS in localStorage.
   `setTheme("system")` with a light `matchMedia` gives paper, and with a dark one gives graphite. A legacy stored `"light"` resolves to paper.
6. `index.html` contains the inline boot script. The production build has no flash: verify by hand with Phosphor stored and a reload.
7. `npm run lint`, `typecheck`, `test` and `build` pass. Backend is untouched, and the bundle budget from 24b still passes.

## UI and taste-skill rules
No new screen. The visual identity of each theme comes from its tokens only:
- Calm, tool-like console. One accent per theme. No purple-blue gradients and no neon glow, including in Phosphor (use flat green on near-black).
- Ink uses greys only. Status is distinguished by luminance here, and shape and label cues come in milestone 28.
- Every theme keeps the Geist and Geist Mono pairing, except Phosphor, which uses mono for UI. Tabular numerals are unchanged.
- Dark themes are not pure #000. Light themes are not pure #fff (except Ink and Slate Contrast if needed for contrast).
- Error state: if localStorage is unavailable or holds an unknown id, fall back silently to System.
