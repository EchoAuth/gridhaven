# Checks in node panel (11b)

## Goal
In the canvas Device panel, the user can list, add, edit, delete and run status checks for the
selected node, and see each check's recent history (sparkline + results table). Frontend only; the
backend API from milestones 10/11a already exists. Do not change backend behaviour.

## Existing API (backend/gridhaven/api/checks.py, schemas/check.py)
- `GET /api/nodes/{node_id}/checks` -> `CheckRead[]`; `POST /api/nodes/{node_id}/checks` (201)
- `GET|PATCH|DELETE /api/checks/{id}` (DELETE 204); `POST /api/checks/{id}/run` -> `CheckResultRead`
- `GET /api/checks/{id}/results?limit=1..1000&since=ISO` -> newest first
- CheckRead: id, node_id, kind `icmp|tcp|http`, target, port, expect_status, keyword, interval_s,
  timeout_s, enabled, last_state `up|down|unknown`, last_change_at, created_at, updated_at
- CheckResultRead: id, check_id, at, state, latency_ms (nullable), detail
- Rules (mirror client-side): interval_s 10..86400, timeout_s 1..60 and < interval_s; tcp needs port
  1..65535, port only for tcp; http target starts with http:// or https://; expect_status 100..599
  and keyword only for http. 422 errors must be shown inline, not swallowed.

## Files
- `frontend/src/api/types.ts`: add `CheckKind`, `Check`, `CheckCreate`, `CheckUpdate`, `CheckResult`.
- `frontend/src/api/client.ts`: add `api.checks = { list(nodeId), create(nodeId, b), update(id, b),
  remove(id), run(id), results(id, limit=50) }` using existing `request`.
- `frontend/src/checks/validateCheck.ts` (+ `.test.ts`): pure validator returning field->message map.
- `frontend/src/checks/Sparkline.tsx` (+ test): inline SVG, one bar per result (oldest left), height
  from latency, colour from state tokens (up/down/unknown same tokens as canvas badges), `role="img"`
  with aria-label like "Last 50 results: 47 up, 3 down". No chart library.
- `frontend/src/checks/CheckForm.tsx` (+ test): kind segmented control; fields shown per kind
  (port for tcp; expect_status/keyword for http); interval/timeout number inputs; enabled toggle;
  Save/Cancel; visible labels; reuse `canvas/Field.tsx`.
- `frontend/src/checks/ChecksSection.tsx` (+ test): section rendered under NodeForm in the Device
  panel; list rows: state dot, kind, target(:port), interval, last change relative time, actions
  Run now / Edit / Delete (delete needs inline confirm). Expanding a row shows Sparkline + table of
  last 20 results (time, state, latency ms, detail). "Add check" button opens CheckForm inline.
- `frontend/src/checks/checks.css`: tokens only, 4/8 px spacing.
- `frontend/src/pages/CanvasView.tsx`: render `<ChecksSection nodeId={panel.id} />` in the node panel
  below NodeForm (not in "New device"). When a `check_state` SSE event for that node arrives, refetch
  the list (expose a callback or small event from `useLiveStatus`; keep its existing API working).
- After create/update/delete/run, refresh the canvas status badges (call the existing status refetch).

## States
- Loading: skeleton rows (no spinner-only blank). Error: inline message + Retry button.
- Empty: one line "No checks yet. Add a ping, TCP or HTTP check to watch this device." + Add check
  button with the node's host prefilled as target if the node has an address field.
- Run now: button shows busy state, disabled while running, result state flashes in the row.
- Results empty: "No results yet" in the expanded row.

## taste-skill rules that apply
Calm dense ops-console look; tabular numerals for latency/interval/times; one button pair and one
radius scale reused from editor.css; every control named, labels visible, focus ring visible;
colour never the only state signal (dot + text "up/down/unknown"); no emoji; works at 390 px
(rows wrap, table scrolls horizontally inside the panel); respects reduced motion.

## Acceptance criteria
1. `npm run lint`, `npm run test`, `npm run build` pass in frontend/; backend `pytest` and `ruff` pass.
2. validateCheck tests cover: timeout >= interval, tcp missing port, port on icmp, http target
   without scheme, keyword on tcp, valid cases for all three kinds.
3. ChecksSection tests (mocked fetch): empty state text; list renders rows; add check POSTs correct
   body; delete requires confirm then DELETEs; Run now POSTs `/run` and shows returned state;
   server 422 detail appears inline; load error shows Retry that refetches.
4. Sparkline test: renders N bars for N results and correct aria-label counts.
5. Client test: `api.checks.results(5, 20)` requests `/api/checks/5/results?limit=20`.
6. Manually: open demo canvas, select a node, add a TCP check, Run now updates its row and the
   canvas badge without page reload.
