# Bonds UI (31d3b)

## Goal
Show bonds (LAGs) in the UI. On the Map, a bond is one edge with a member-count badge. In the device
drawer, bonds are listed with their members. Users can create a bond from selected cables, rename it,
change its mode, and delete it. The backend is already done (31d3a). Do not change backend code.

## API (already exists; use `api.*` in frontend/src/api/client.ts)
- `listBonds(canvasId)` returns `Bond[]`: `{id, canvas_id, a_node_id, b_node_id, name, mode, link_id, cable_ids}`
- `createBond(canvasId, {name, mode?, cable_ids})`: 201. Returns 422 with `detail` if there are fewer than
  2 cables, the cables do not all join the same two devices, or a cable has a patch-panel end. Returns
  409 if a cable is already in a bond.
- `updateBond(id, {name?, mode?, cable_ids?})` and `deleteBond(id)` (204). Deleting restores one link per cable.
- `Link.bond_id` and `Link.member_count` are already in the canvas detail. `Cable.bond_id` is in the cable list.
- `BondMode` = `"lacp" | "static" | "active-backup"`. Labels: "LACP", "Static", "Active-backup".

## Files
- `frontend/src/cables/useBonds.ts` (new): the same pattern as `useCables.ts` (loading/error/ready, retry, reload).
- `frontend/src/cables/BondList.tsx` + `BondList.test.tsx` (new): bonds that touch this node.
- `frontend/src/cables/BondForm.tsx` + `BondForm.test.tsx` (new): an inline form with name (1-40 chars,
  trimmed) and a mode select. It is used for both create and rename/edit.
- `frontend/src/cables/CableList.tsx` (+ test): add a selection checkbox per cable row (hidden when
  `readOnly`) and a "Bond selected (n)" button. The button is enabled only when 2 or more cables are
  selected, all of them have `bond_id === null`, and all go to the same peer node. If not, the button is
  disabled and shows a one-line reason with `aria-describedby`. Rows for cables already in a bond show a
  small "in <bond name>" chip and have no checkbox.
- `frontend/src/canvas/DeviceDrawer.tsx` (+ test): add a "Bonds" section after "Cables". Call `useBonds(canvasId)`.
  `cablesChanged` also reloads bonds. Bond changes reload cables, ports, bonds and call `onCablesChanged()`
  so the Map refetches links.
- `frontend/src/canvas/flowTypes.ts`, `toFlow.ts`, `LinkEdge.tsx` (+ tests): add `bondMembers?: number` to
  `LinkEdgeData`, taken from `link.member_count` when `link.bond_id` is set. When the value is 2 or more,
  LinkEdge draws a 2px thicker stroke and a small round badge "×n" (tabular numerals) at the label point.
  Show the badge even when labels are hidden. `aria-label` is "Bond of n links".
- `frontend/src/cables/cables.css`: styles that use the existing tokens only.

## BondList behaviour
- Each row shows the bond name, a mode chip, the peer device (a button that calls `onSelectPeer`), and the
  member ports as `mine ↔ peer` (use `cableView` from CableList).
- Row actions (hidden when `readOnly`) are Edit, which opens BondForm inline, and Delete, which needs an
  inline confirm ("Delete bond? Cables stay.").
- Edit can also remove a member with a small remove control on each member. If removing it would leave
  fewer than 2 members, offer Delete instead.
- States: loading (2 skeleton rows, `role="status"`), error ("Bonds unavailable" + Retry, `role="alert"`),
  empty ("No bonds. Select two or more cables to the same device and choose Bond selected."). When
  `readOnly` the empty text is just "No bonds".
- Show request errors inline with `role="alert"` and use the server `detail` text. Disable buttons while busy.

## Taste-skill rules (mandatory; read ~/.claude/skills/taste-skill/SKILL.md)
- Calm, dense, tool-like. Use the 4/8 px rhythm, one accent colour (the badge uses the accent and stays
  legible in every theme), and tabular numerals for the counts.
- No emoji, no gradients, no glass. Icons must be inline SVG or text. Inputs need visible focus rings.
- It must work at a 390 px drawer width with no horizontal scroll. Long names are truncated with ellipsis plus `title`.

## Acceptance criteria
1. `make lint test build` (or the ruff/pytest/eslint/vitest/tsc/vite equivalents) is green and the backend is unchanged.
2. A LinkEdge test: with `bondMembers: 3` the badge text is "×3" with aria-label "Bond of 3 links", and the
   badge is shown when labels are hidden. Without `bondMembers` there is no badge.
3. A toFlow test: a link with `bond_id: 5, member_count: 2` maps to `bondMembers: 2`.
4. CableList tests: selecting 2 cables to the same peer enables "Bond selected (2)". Selecting cables to
   different peers disables it and shows a reason. Bonded cables have no checkbox and show the chip.
5. BondForm/BondList tests: create calls `createBond` with the trimmed name, mode and selected ids. A 409/422
   `detail` is shown. Rename calls `updateBond({name})`. Delete needs confirm, then calls `deleteBond`. All of
   loading, error+Retry, empty, and readOnly (no actions) are covered.
6. A DeviceDrawer test: after a bond is created, cables and bonds are refetched and `onCablesChanged` is called.
7. Manual check with the demo seed: create a bond of 2 cables between the same two devices, and the Map shows
   one edge with "×2". Delete it and the two edges come back.
