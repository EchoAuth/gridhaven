# Icon set and static faceplates (5a)

## Goal
Original SVG icons for every node type and link kind, plus a pure `Faceplate` component that
renders one device card. No @xyflow in this milestone. Milestone 5 failed because a composed
demo canvas clipped at 390 px; this one shows only a plain CSS grid, so nothing can overflow.

## Files
- `frontend/src/icons/nodes.tsx` (new): one component per `NodeType` (server, vm, container,
  switch, router, ap, nas, iot, service), plus `export const nodeIcons: Record<NodeType, Comp>`.
  Reuse the `Icon` wrapper pattern from `src/icons/nav.tsx` (move it to `src/icons/Icon.tsx` and
  import it in both files). viewBox `0 0 20 20`, stroke 1.5, `currentColor`, round caps, no fills
  except small 1-2 px indicator dots. Drawn by hand for this project: rack unit slots for server,
  dashed outline for vm, stacked boxes for container, port row for switch, arrows for router,
  arcs for ap, disk platters for nas, chip for iot, hexagon for service. Each must read at 16 px.
- `frontend/src/icons/links.tsx` (new): `linkGlyphs: Record<LinkKind, Comp>` for ethernet
  (solid line with RJ45 end), wifi (arcs), vlan (line with tag), virtual (dotted line).
- `frontend/src/canvas/Faceplate.tsx` + `faceplate.css` (new). Props:
  `{ type: NodeType; label: string; ip?: string; hostname?: string;
     status?: "ok" | "warn" | "down" | "unknown"; selected?: boolean }`.
  Layout: fixed width 184 px, min-height 56 px, `--g-alt` background, 1 px `--line` border,
  `--r-md` radius, 8 px padding. Left: 32 px icon tile (`--g-sunk`, icon 20 px). Right: label
  (`--t-small`, 500 weight, single line, `text-overflow: ellipsis`, `title` attr with full text),
  second line ip in `--font-mono` `--t-label` with class `num`, falling back to hostname, then
  type name. Status: 8 px dot top-right using `--ok/--warn/--down/--unknown`, with
  `aria-label="status: <s>"`; omitted when `status` undefined. `selected` adds a 2 px `--action`
  outline (outline, not border, so size never changes). `data-type` attr on the root.
- `frontend/src/pages/DevFaceplates.tsx` + route `dev/faceplates` in `src/routes.tsx` (child of
  AppShell, not in the sidebar nav).
- Tests: `src/icons/icons.test.tsx`, `src/canvas/Faceplate.test.tsx`.

## Gallery screen `/dev/faceplates`
- H1 "Faceplates". Section "Node types": `display: grid;
  grid-template-columns: repeat(auto-fill, minmax(184px, 1fr)); gap: var(--s-4)`, one Faceplate
  per type with realistic homelab labels (e.g. "pve-01", "10.0.10.11"; "unifi-u6-lite"; no lorem).
  One extra card with a 60-character label to show truncation.
- Section "States": the same server card with status ok, warn, down, unknown, none, selected.
- Section "Link kinds": a list, each row glyph (20 px) + kind name + one-line description.
- Page padding `--s-5`, `--s-3` below 600 px. Container `max-width: 100%`, no `overflow: hidden`.
- No empty/loading/error states: static data only.

## Taste rules
Tokens only (no hex/rgb literals, no emoji), 4/8 px rhythm, tabular numerals on IPs, one accent
(`--action`) used only for selection, calm dense tool look, no gradients or shadows beyond a
1 px border, icons original (not copied from Lucide/Tabler/homelable), works in dark and light.

## Acceptance
1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` all pass in `frontend/`.
2. Test: every `NodeType` key has an icon in `nodeIcons` and every `LinkKind` in `linkGlyphs`;
   each renders an `<svg>` with `aria-hidden="true"`.
3. Test: Faceplate shows label and ip; falls back to hostname, then type; status dot has the
   right aria-label and is absent without status; `selected` sets a class; long label has `title`.
4. `/dev/faceplates` at 1440x900 and 390x844, light and dark: no horizontal scrollbar
   (`document.documentElement.scrollWidth <= innerWidth`), no clipped card or text other than
   the intended ellipsis, 9 type cards + 6 state cards + 4 link rows visible.
5. `git diff --stat` touches only `frontend/`; backend tests untouched.
