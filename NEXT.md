# Node and link editor side panel (7)

## Goal
On `/canvas/:id`, selecting a device or link opens a right-hand side panel with an edit form; an
"Add device" button opens the same panel with an empty create form. Create, edit and delete go to the
existing REST API (no backend changes). Nothing saves without the user pressing a button.

## Files
- Create `frontend/src/canvas/EditorPanel.tsx`: `<aside aria-label="Inspector">`, header (title + close
  button with `CloseIcon`, `aria-label="Close panel"`), body renders `NodeForm` or `LinkForm`.
- Create `frontend/src/canvas/NodeForm.tsx`, `frontend/src/canvas/LinkForm.tsx`.
- Create `frontend/src/canvas/validate.ts`: pure `validateNode(draft)` / `validateLink(draft)` returning
  `Partial<Record<field, string>>`, mirroring backend rules (below). Also `fieldErrors(ApiError)`
  mapping FastAPI 422 `detail[].loc` (last element) to field names; anything unmapped is a form error.
- Create `frontend/src/canvas/editor.css` (imported by EditorPanel): panel, `.field`, `.field__label`,
  `.field__error`, `.input`, `.select`, `.textarea`, `.btn--danger`. Tokens only (spacing `--s-*`,
  radius `--r-md`, colours from tokens.css); no new colours except a danger token pair added to
  `frontend/src/styles/tokens.css` for both themes.
- Change `frontend/src/canvas/toFlow.ts`: export `nodeToFlow(node: Node, zones: Zone[])` (extract the
  existing per-node conversion so create/update reuse it; keep `toFlow` output identical).
- Change `frontend/src/pages/CanvasView.tsx`: panel state
  `{ mode: "closed" } | { mode: "create-node" } | { mode: "node", id: number } | { mode: "link", id: number }`;
  `onNodeClick` (device only) / `onEdgeClick` open it; `onPaneClick` and Escape close it (Escape only
  when focus is not in a field with unsaved edits). "Add device" `btn--secondary` in the canvas bar
  before Save layout. Replace the empty-state lede with: "Add a device to start mapping this
  network." plus an "Add device" primary button. Panel sits over the canvas at width 360px,
  full-width sheet below 640px.
- Tests: `validate.test.ts`, `NodeForm.test.tsx`, `LinkForm.test.tsx`, extend `CanvasView.test.tsx`
  (mock `api` as the existing tests do).

## API (existing)
- `POST /api/canvases/{id}/nodes` body `{type, label, hostname, ip, mac, notes, x, y}` -> NodeRead 201
- `PATCH /api/nodes/{id}` body: only changed fields among `type,label,hostname,ip,mac,notes` -> NodeRead
- `DELETE /api/nodes/{id}` -> 204 (backend cascades its links)
- `PATCH /api/links/{id}` body: changed among `kind,label,vlan_id,speed_mbps` (null clears vlan/speed)
- `DELETE /api/links/{id}` -> 204
Use `api.nodes.*` / `api.links.*` from `src/api/client.ts`.

## Forms
- NodeForm fields: Type (select of 9 NodeType values, shows the `nodeIcons` glyph next to it), Label
  (required, max 120), Hostname (max 255), IP (IPv4 or IPv6, optional), MAC (`AA:BB:CC:DD:EE:FF`,
  optional), Notes (textarea). Zone and parent are not edited here (zone stays drag-to-zone).
- LinkForm: read-only "From -> To" device labels, Kind (4 LinkKind values with `linkGlyphs`), Label
  (max 120), VLAN ID (1-4094, optional), Speed Mbps (positive integer, optional, shown via `formatSpeed`).
- Buttons: create = "Add device" + "Cancel"; edit = "Save changes" (disabled until dirty or while
  saving), "Discard", and "Delete device"/"Delete link" (`btn--danger`, `window.confirm` first; device
  confirm text names how many links go with it).
- New device position: centre of the visible viewport via `useReactFlow().screenToFlowPosition`.
- Switching selection or closing with unsaved form edits asks `window.confirm("Discard unsaved changes?")`.

## States
- Saving: submit button reads "Saving...", fields disabled. Error: client errors under each field
  (`aria-describedby`, `aria-invalid`); server 422 mapped to fields; other errors in one
  `role="alert"` line above the buttons, form stays filled. Stale selection (node deleted elsewhere,
  404): panel shows "This device no longer exists" with Close.
- After save, canvas node/edge data updates in place (position untouched, layout dirty flag unchanged).
  After delete, node and its edges disappear; panel closes.

## Taste-skill rules that apply
Keyboard and head: every control named, visible labels, focus ring visible, no tabindex > 0, focus
moves to the first field on open and back to the canvas on close. One system: reuse `btn--primary`/
`btn--secondary`, one radius scale, no new card style. Copy: buttons are verb + object, errors under
their own field, no placeholder lorem or `.example` values (use real-looking hints like `10.0.0.12`
only as `placeholder`). Tap targets 44px at 390px. No violet, no glassmorphism, no emoji.

## Acceptance criteria
1. `make lint test build` (or ruff/pytest + npm lint/typecheck/test/build) all green.
2. validate.test: label empty -> error; `999.1.1.1` -> IP error; `fe80::1` ok; MAC `aa:bb:cc:dd:ee:ff` ok,
   `aabb` error; VLAN 0 and 4095 error; speed 0 error.
3. NodeForm.test: create submits `api.nodes.create` with typed values and x/y; edit sends only changed
   fields; 422 with `loc: ["body","ip"]` shows message under IP.
4. LinkForm.test: clearing VLAN sends `vlan_id: null`; Delete calls `api.links.remove` after confirm.
5. CanvasView.test: clicking a device opens the panel with its label; "Add device" on empty canvas
   opens the create form; after create the node renders; delete removes node and attached edges.
6. Manual: Escape closes panel; dark and light themes both readable; at 390px the panel is a full-width sheet.
7. Commit: `feat: node and link editor panel (7)`.
