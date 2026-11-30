# Polish: 390 px layout and accessibility (24a)

## Goal
Every screen works at a 390 x 844 viewport with no horizontal page scroll, and passes a basic
accessibility audit: names on every control, visible focus, sensible landmarks and headings.
Frontend only. No new dependencies except `axe-core` (devDependency) for tests.

## Screens in scope
`/setup`, `/login`, `/canvas`, `/canvas/:id` (with editor panel open), `/discovery`, `/import`,
`/docs`, `/docs/:slug` (edit, preview, history), `/settings`, `/share/:key/canvas/:id`, NotFound.
Also the command palette and canvas search overlays.

## Files to create or change
- `frontend/src/styles/base.css`: global `:focus-visible` ring using the accent token
  (2 px outline, 2 px offset) applied to `a, button, input, select, textarea, [tabindex]`;
  remove any `outline: none` that has no replacement. `html, body { overflow-x: hidden }` is NOT
  allowed as a fix; fix the overflowing element instead.
- Per-screen CSS (`app/shell.css`, `pages/*.css`, `canvas/editor.css`, `checks/checks.css`,
  `discovery/discovery.css`, `imports/imports.css`, `docs/docs.css`, `settings/settings.css`):
  at `max-width: 479px` tables become horizontally scrollable inside their own wrapper
  (`.table-scroll { overflow-x: auto }`), forms stack to one column, toolbars wrap, side panels
  (node editor, docs links/backlinks, history) become full-width sheets with a close button,
  touch targets min 40 px high. Long hostnames/URLs/slugs use `overflow-wrap: anywhere`.
- Components: every icon-only button gets `aria-label`; every input has a `<label>` or
  `aria-label`; each page has exactly one `<h1>`; status badges carry text for screen readers
  (`aria-label` or visually hidden text, not colour alone); live regions (`aria-live="polite"`)
  for save results, scan progress and SSE connection indicator; dialogs/palette use
  `role="dialog"`, `aria-modal="true"`, focus trap and focus return to the trigger on close.
- `frontend/src/test/a11y.ts`: helper `expectNoA11yViolations(container)` running axe-core with
  rules `button-name, label, link-name, image-alt, aria-*, heading-order, landmark-one-main,
  duplicate-id` (disable `color-contrast`, jsdom cannot compute it).
- `frontend/src/test/a11y.test.tsx`: renders AppShell + each page in scope (reuse the existing
  mocked-client patterns from page tests) and calls the helper; one test per screen.
- Do not add Playwright or a browser test to CI in this milestone (README screenshots are 25).

## Taste-skill rules that apply
Calm dense ops console stays dense on mobile: no enlarged hero spacing, keep 4/8 px rhythm,
tabular numerals in tables, one accent colour used for focus ring. No new decorative elements.
Empty, loading and error states must remain visible and readable at 390 px (do not hide them).

## Acceptance criteria (testable)
1. `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` all pass.
2. `a11y.test.tsx` has one test per screen listed above (11 screens + palette) with zero
   violations for the enabled rules.
3. At 390 x 844 in headless Chromium against the built app with demo seed, for every screen in
   scope `document.documentElement.scrollWidth <= 390` (no page-level horizontal scroll).
4. Tab from page load: first stop is the skip link; every focused control shows a visible ring.
5. Opening and closing the command palette with the keyboard returns focus to the previous
   element; Escape closes it; Tab cycles inside it.
6. Node editor panel and docs side panels are reachable and closable at 390 px.
7. No `outline: none` / `outline: 0` remains in CSS without a `:focus-visible` replacement
   (`grep` check).
8. No backend changes; existing tests keep passing.
