# Agent zones on the Map (34g3)

## Goal
Zones that hold agent nodes (`node.meta.agent === true`, see `canvas/agentNode.ts`) show online/offline
counts on the collapsed zone chip, and a zone with more than 12 agent nodes starts collapsed the first
time this browser opens the canvas. Frontend only; no backend or API changes.

## Files
- Create `frontend/src/canvas/agentZones.ts` (pure helpers) and `frontend/src/canvas/agentZones.test.ts`.
- Change `frontend/src/canvas/flowTypes.ts`: `ZoneNodeData` gets
  `agents?: { total: number; online: number; offline: number }` (absent when the zone has no agent nodes).
- Change `frontend/src/canvas/ZoneNode.tsx` and `ZoneNode.test.tsx` (chip rendering).
- Change `frontend/src/pages/CanvasView.tsx`: fill `agents` in the `view` memo (around line 824) and
  seed the initial `collapsed` state (around line 191) with auto-collapsed zones.
- Change `frontend/src/canvas/flow.css` only if the chip needs a style for the new text (reuse tokens).
- Add one line to `docs/agent.md` under the Map section describing the chip counts and auto-collapse.

## agentZones.ts API
```ts
export const AUTO_COLLAPSE_AGENTS = 12;
export interface AgentCounts { total: number; online: number; offline: number }
/** online = status "ok", offline = status "down"; "warn"/"unknown"/undefined count in total only. */
export function agentCounts(children: { agent?: boolean; status?: FaceplateStatus }[]): AgentCounts | undefined;
/** Zone ids (API ids) holding MORE than `threshold` agent nodes and not in `seen`. */
export function autoCollapseZoneIds(detail: CanvasDetail, seen: Set<number>, threshold?: number): number[];
/** localStorage key `gridhaven.autoCollapsed.<canvasId>` holding a JSON array of zone ids. Bad JSON -> empty set. */
export function readAutoCollapsed(canvasId: number): Set<number>;
export function writeAutoCollapsed(canvasId: number, ids: Set<number>): void;
```
All storage access wrapped in try/catch (private mode must not throw).

## Behaviour
- `view` memo: for each zone, compute `agentCounts` over its device children using `n.data.agent` and the
  same live `statusOf` already used for `worst`. Return `undefined` when no child is an agent.
- Collapsed chip, when `data.agents` is set: the count span reads `"{online}/{total} online"` instead of
  `"N devices"`; when `offline > 0`, append a second span `"{offline} offline"` styled with the existing
  down status token (text is the non-colour cue). The chip keeps `CHIP_W`/`CHIP_H`; names ellipsize.
  The span group has `aria-label` / `title` like `"14 devices, 12 of 13 agents online, 1 offline"`.
  Zones without agents render exactly as today. Expanded zones are unchanged.
- Initial `collapsed` state = zones with `z.collapsed` plus `autoCollapseZoneIds(detail, readAutoCollapsed(id))`.
  Immediately write the union of seen + newly auto-collapsed ids back via `writeAutoCollapsed`, so a user who
  expands the zone is not overridden on the next load. Auto-collapse does not set the dirty flag and does not
  push undo history; it is persisted on the next explicit Save like any collapse. Applies in the share view too.
- First-load auto-layout (`layout_saved === false`) runs after this, so it already sees the zone as collapsed.

## Acceptance criteria (vitest unless noted)
1. `agentCounts` returns undefined for no agents; counts ok/down/unknown mix correctly (e.g. 3 ok, 1 down,
   1 unknown -> total 5, online 3, offline 1); non-agent children are ignored.
2. `autoCollapseZoneIds`: zone with 13 agents -> included; exactly 12 -> not; 13 agents but id in `seen` ->
   not; agents in another zone or with `zone_id` null are not counted for this zone.
3. `readAutoCollapsed` returns empty set for missing key and for invalid JSON; write/read round-trips.
4. ZoneNode test: collapsed chip with `agents={total:13,online:12,offline:1}` shows "12/13 online" and
   "1 offline" and has the accessible label; without `agents` still shows "6 devices"; expanded zone
   shows neither.
5. CanvasView test: a canvas fixture with 13 agent nodes in one zone (not collapsed in API data) renders that
   zone as a collapsed chip on first mount and stores its id in localStorage; after clearing the chip
   state by toggling expand and re-mounting, it stays expanded (id is in `seen`). Save button is not
   shown as dirty after mount solely due to auto-collapse.
6. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` in `frontend/` pass; backend untouched.

## UI notes
Screen: Map canvas, collapsed zone chip. States: no agents (unchanged chip), all online (no offline span),
some offline (offline span), statuses not yet loaded (online 0, offline 0, "0/13 online" - acceptable,
worst dot already reads unknown). Taste rules: tabular numerals (`num` class) on counts, never colour alone
(offline is spelled out), no new colours outside theme tokens, no layout shift of the chip footprint, check
contrast of the offline text in all 7 themes via the existing contrast tokens.
