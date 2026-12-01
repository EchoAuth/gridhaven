# 26e Canvas node and zone cleanup

Goal: make the canvas match BRIEF "Canvas layout" (lines 90-98). Each node type gets its own hue, cards
become pills with a clear hierarchy, hosts show service chips, zones are soft tinted containers, and the
minimap and controls are small and themed. No layout, routing or label logic changes.

## Files
- `frontend/src/themes/types.ts`: add 9 tokens to `REQUIRED_TOKENS`: `type-router`, `type-switch`,
  `type-server`, `type-vm`, `type-container`, `type-service`, `type-nas`, `type-iot`, `type-ap`.
- `frontend/src/themes/*.ts` (all 7): set the values. The hue family stays the same in every theme and
  only the lightness changes. router neutral grey, switch green, server (hypervisor) orange, vm and container
  blue (container slightly lighter), service violet, nas teal, iot amber, ap rose.
- `frontend/src/themes/themes.test.ts`: in `checkTheme`, require each `type-*` to be >= 3:1 on `face-bg`
  and on `canvas-bg`, and require the 7 hue families (vm/container count as one) to be pairwise distinct.
  A simple rule is fine, e.g. hue angle difference >= 20 deg, router exempt as neutral.
- `frontend/src/canvas/Faceplate.tsx` + `faceplate.css`: the card becomes a pill (`--r-lg`, at least 12 px)
  with `1.5px solid var(--type-<type>)`. The icon tile is tinted (icon `color: var(--type-<type>)`,
  tile bg `color-mix(in oklab, var(--type-<type>) 14%, var(--face-bg))`). The name uses weight 600 with
  ellipsis and the IP sits beneath it in `--font-mono` tabular, falling back to hostname, then type. The status
  dot is 8 px at the top right inside the padding. `.faceplate__text` reserves right padding so the dot never
  covers text. Non-colour cue per status: ok = filled dot, warn = dot with 1.5 px ring, down = dot plus
  a "down" text tag (`.faceplate__down`, 11 px, `--down`), unknown = hollow ring. Keep aria-label.
  Selected = 2 px `--selection` outline offset 2 px. New optional prop `services?: {name: string; port: number}[]`
  renders up to 3 chips in a row below the IP (`SSH 22`, mono port), plus a `+N` chip when there are more.
- `frontend/src/canvas/flowTypes.ts`, `toFlow.ts` (+ test): `DeviceNodeData.services` comes from
  `node.meta.services`. Validate it as an array of `{name:string, port:int}`, ignore anything malformed,
  and use `[]` when absent. Pass it through `DeviceNode.tsx`.
- `backend/gridhaven/seed.py`: the hypervisor host gets `meta.services = [{"name":"SSH","port":22},
  {"name":"Proxmox","port":8006}]`, the NAS gets SSH 22 and SMB 445. Update the seed test if it asserts meta.
- `frontend/src/canvas/flow.css` `.flow-zone`: solid 1 px border at
  `color-mix(in oklab, var(--zone-color) 35%, transparent)`, fill `var(--zone-fill)` (or `--zone-color` at
  8% when a custom colour is set), `--r-lg` radius, no dashed border anywhere. The label sits top left
  at 12 px / weight 600 / `--zone-ink`, with the VLAN chip after it. Selected = solid `--selection` border.
- `frontend/src/pages/canvas-view.css` + `CanvasView.tsx`: MiniMap 160x112, Controls with 28 px buttons, both
  bottom-right (controls above the minimap, 8 px gap), themed `--g-alt` bg, `--line` border, no shadow.
  On mobile under 600 px, hide the minimap. Minimap node colour = the type token via `nodeColor`. Both the
  initial fit and "Fit view" use `padding: 0.12` (or a 48 px equivalent).
- `frontend/scripts/check-layout.mjs`: add rules. `status covers text` fails if a status dot rect
  intersects a `.faceplate__label` or `.faceplate__sub` rect. `dashed zone` fails if any `.flow-zone` has
  computed `border-style` `dashed`. `type outline` fails if a device card's border colour equals
  `--line`. `chip overflow` fails if a `.faceplate__chip` extends past its card.
- Screenshots: run `npm run check:layout -- --shot canvas-layout-after.png`, and also save
  `docs/screenshots/canvas-nodes-paper.png` (light theme via localStorage) so the light-theme result is checked.

## Acceptance criteria
1. Backend `ruff check`, `ruff format --check` and `pytest` pass. Frontend `lint`, `typecheck`, `test` and
   `build` pass, and the bundle budget still passes.
2. The theme test fails if any `type-*` token is missing or below 3:1, and all 7 themes pass.
3. Faceplate unit tests cover: the outline uses the type token (style/class per type); the name is
   weight 600 via class; the IP has the mono class; each status renders its distinct cue (class + `down` tag
   text); 5 services render 3 chips + `+2`; no services means no chip row.
4. The toFlow test covers valid, missing and malformed `meta.services`.
5. `npm run check:layout` exits 0 against the real backend with all old and new rules. The seeded
   hypervisor card shows `SSH 22` and `Proxmox 8006` chips with no node overlap.
6. The screenshots show coloured outlines per type, no dashed zones, a small minimap and controls at the
   bottom right, and the whole tree fitted with margin.

## UI states
The canvas loading, error and empty states are unchanged; check they still render with the new tokens.
A node with no IP or hostname shows its type in muted, non-mono text. A long name ellipsizes before the dot.

## taste-skill rules
Read `~/.claude/skills/taste-skill/SKILL.md`. Use one accent and keep the type hues muted, not neon. Use no
gradients, glass or glow, and no shadows on cards beyond `--shadow` on selection. Spacing follows the
4/8 rhythm, numerals are tabular, and status is never conveyed by colour alone. Check every theme, not just Graphite.
