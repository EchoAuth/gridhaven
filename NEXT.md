# Live status over SSE and node badges (11a)

## Goal
Push check state changes from the scheduler to the browser over Server-Sent Events, and show a live
status dot on every device faceplate in `/canvas/:id`. Check management UI is NOT part of this (11b).

## Backend
- New `backend/gridhaven/api/events.py`, router tag `events`, included in `main.py` like `checks`.
  - `GET /api/events` -> `StreamingResponse`, `media_type="text/event-stream"`, headers
    `Cache-Control: no-cache`, `X-Accel-Buffering: no`.
  - Uses `gridhaven.checks.events.subscribe()/unsubscribe()` (existing; unsubscribe in `finally`).
  - Pure async generator `sse_stream(queue, is_disconnected, ping_s=15.0)` yielding str frames:
    first `retry: 5000\n\n`; per event `event: <type>\ndata: <compact json>\n\n` (type from
    `event["type"]`, e.g. `check_state`); on `ping_s` idle timeout yield `: ping\n\n`; stop when
    `await is_disconnected()` is true.
- Existing payload from scheduler stays: `{type, check_id, node_id, state, previous, at}`.
- Tests `backend/tests/test_events.py`: drive `sse_stream` directly (no HTTP streaming):
  retry frame first; published event produces the exact frame; ping after `ping_s=0.01`;
  generator ends when disconnected; queue removed from subscribers afterwards. One route test
  asserting the endpoint is in `/openapi.json` with tag `events`.

## Frontend
- `frontend/src/api/types.ts`: `CheckState = "up" | "down" | "unknown"`;
  `NodeStatus {node_id:number; state:CheckState; checks:number}`;
  `CheckStateEvent {type:"check_state"; check_id; node_id; state; previous; at:string}`.
- `client.ts`: `api.canvases.status(id)` -> `GET /canvases/{id}/status` (`NodeStatus[]`).
- New `frontend/src/live/useLiveStatus.ts`: `useLiveStatus(canvasId) -> {statuses: Map<number,
  CheckState>, connection: "connecting" | "live" | "reconnecting"}`.
  - Fetch status on mount and on every `open` (catches up after reconnect).
  - `new EventSource("/api/events")`; on `check_state` whose `node_id` belongs to the canvas
    (or is already in the map), refetch status, debounced 250 ms (aggregate is server-side).
  - `onerror` -> `reconnecting` (browser auto-retries). Close on unmount / canvas change.
- New `frontend/src/live/statusMap.ts`: `toFaceplateStatus(s?: CheckState)`: up->`ok`,
  down->`down`, unknown->`unknown`, undefined (no checks) -> `undefined` (no dot drawn).
- `CanvasView.tsx`: merge status into device node `data.status` without marking layout dirty
  and without resetting positions/selection (derive at render or patch `data` only).
- New `frontend/src/live/LiveIndicator.tsx` + `live.css`, rendered inside the existing
  `TopbarActions`: small dot + text "Live" / "Connecting" / "Reconnecting", `role="status"`,
  `aria-live="polite"`, tokens `--ok`/`--warn`/`--unknown`.
- Faceplate status dot: add `title` and keep `aria-label` ("status: down"). A down node gets one
  short pulse when it changes to down (CSS animation, runs once, none under
  `prefers-reduced-motion`). No continuous blinking.

## States
- Loading: no dots until the first status fetch; indicator "Connecting".
- Error: status fetch fails -> indicator "Reconnecting", canvas still fully usable, no modal.
- Empty: canvas with no checks -> no dots, indicator still "Live".

## Taste-skill rules that apply
CSS tokens only (dark + light), one accent, no violet; status by colour AND text/label (never
colour alone); no random blinking, reduced motion respected; every control named; indicator fits
the top bar at 390 px (text may hide below 480 px, dot + aria label remain); 4/8 px spacing.

## Acceptance criteria
1. `ruff check`, `ruff format --check`, `pytest` pass; new tests in `test_events.py` pass.
2. `curl -N localhost:8000/api/events` prints `retry: 5000` immediately and `: ping` within 20 s;
   `POST /api/checks/{id}/run` that changes state prints an `event: check_state` frame.
3. Frontend lint, typecheck, vitest, build pass. New vitest with a mocked `EventSource`:
   `useLiveStatus` fetches status, a `check_state` message triggers one refetch (debounced),
   error sets `reconnecting`, unmount closes the source.
4. `statusMap` unit test covers all four mappings.
5. `CanvasView` test: status `[{node_id, state:"down"}]` renders a faceplate with
   `aria-label="status: down"`; the Save layout button stays clean (not dirty).
6. `LiveIndicator` test renders each of the three texts.
