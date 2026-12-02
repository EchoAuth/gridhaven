# Sidebar regroup and palette audit (33d1)

## Goal
The sidebar has 20 flat links (`NAV` in `frontend/src/app/AppShell.tsx`). Group them under
headings, make one module the single source for nav and palette navigation commands, and remove
the hand-written duplicate "Go to X" palette commands. Frontend only; no backend changes.

## Files
- Create `frontend/src/app/nav.ts`: exports `NAV_GROUPS` and a flat `NAV` derived from it.
  ```ts
  export type NavItem = { to: string; label: string; Icon: ComponentType; keywords?: string[] };
  export type NavGroup = { id: string; label: string; items: NavItem[] };
  ```
  Groups, in order (move the existing icon imports here):
  - Map: Canvas, Racks, Floor plans
  - Monitor: Services, Health, Alerts, Logs
  - Inventory: Models, Backups, Power, Updates, Configs, Media
  - Network: IP addresses, Domains, Exposure, Discovery, Import
  - Knowledge: Docs
  - System: Settings
  `SHARE_NAV` (Canvas, Docs) moves here too.
- Change `frontend/src/app/AppShell.tsx`: render `<nav aria-label="Primary">` as one
  `<div role="group" aria-labelledby=...>` per group with an `<h2 class="sidebar__group">`
  heading, then its NavLinks. In share mode render only groups with allowed items.
  Palette: generate `Navigate to <label>` from `NAV` (keep id `nav:<to>`, keep `G C` hint);
  delete every plain `*:go` "Go to X" command (34 matches of "Go to"/":go" today); keep
  filter/action commands such as "Services: only down", "New backup job", "Health: problems only".
  Navigation commands get `keywords` (group label plus item keywords) for fuzzy match if
  `commands.tsx` supports it; if not, add optional `keywords?: string[]` to the command type
  and include it in `fuzzy.ts` scoring input.
- Change `frontend/src/app/shell.css`: `.sidebar__group` heading style (label size token,
  muted colour, uppercase off, letter-spacing small, `--s-4` top, `--s-1` bottom). In the
  rail breakpoint (max-width 1023px) visually hide headings (same clip pattern as
  `.navlink__label`) and show a 1px `--g-border` separator between groups. At <=639px headings
  are visible again. Sidebar nav scrolls vertically (`overflow-y: auto`) when taller than viewport.
- Change `frontend/src/app/AppShell.test.tsx`: update the "twenty nav links" test, add tests below.
- Create `frontend/src/app/nav.test.ts`.

## Acceptance criteria
1. `nav.test.ts`: every `to` is unique; every item belongs to exactly one group; the set of
   `NAV` paths equals the set of first path segments of the app-shell child routes in
   `frontend/src/routes.tsx` (export that children array if it is not exported; paths there have
   no leading slash, e.g. `canvas`, `racks/:id`; ignore `login`, `setup`, `share/*`, `dev/*`, `*`).
2. AppShell test: 6 headings rendered in order Map, Monitor, Inventory, Network, Knowledge,
   System; still 20 links; active link has `aria-current="page"`.
3. Palette test: opening the palette lists exactly one "Navigate to X" per nav item and no
   command whose label starts with "Go to "; typing "monitor" surfaces Services/Health/Alerts/Logs.
4. Share mode test: only Map (Canvas) and Knowledge (Docs) groups render.
5. No horizontal page scroll at 390 px (existing a11y/layout tests still pass); headings are
   not announced twice (group `aria-labelledby` points at the heading).
6. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run size` pass;
   backend `ruff` and `pytest` untouched and green.

## UI states
Sidebar has no data loading: no empty/loading/error states beyond the existing meta version
footer. Palette keeps its existing "Loading canvases"/"Canvases unavailable" notice.

## Taste rules
- Hierarchy through type and spacing, not boxes: no group cards, no borders around groups.
- Use existing tokens only (`--t-label`, `--s-*`, `--g-*`); no new colours.
- 4/8 rhythm; keep 44 px touch targets on mobile.
- Visible focus rings unchanged; keyboard Tab order follows visual order.
- No icons on headings, no emoji, no all-caps shouting.
