# Agent nodes on Map, Services and Health (34b3)

Goal: agent-backed nodes (`node.meta.agent === true`, created by `backend/gridhaven/agents.py::ensure_node`)
look like cloud/VPS hosts on the Map, show their latest metrics in the device drawer, and show up on
the Services and Health pages. Agents are never polled. Their heartbeat check (`kind=agent`) cannot be run.

## Backend
- `backend/gridhaven/schemas/agents.py` (new, export from `schemas/__init__.py`):
  - `AgentMetricOut`: at, cpu_pct, load1, mem_pct, swap_pct, uptime_s, net_rx_bps, net_tx_bps (all nullable),
    `disks: list[dict]` (from `disks_json`, passed through), public_ip: str.
  - `AgentOverview(AgentSummary)` (reuse `api/agent_tokens.AgentSummary`) plus `os: str` (from
    `last_report_json.get("os", "")`), `canvas_id: int | None` (node's canvas), `latest: AgentMetricOut | None`,
    `health: Literal["ok","warn","degraded","unknown"]`, `problems: list[str]`.
  - `AgentDetail(AgentOverview)` plus `history: list[AgentPoint]`, where AgentPoint is {at, cpu_pct, mem_pct}.
- Rules for health, in `gridhaven/agents.py::agent_health(agent, latest, now) -> (state, problems)`:
  never reported: unknown, []. Offline: degraded, ["offline"]. Any disk `used_pct >= 90`:
  warn, "disk {mount} {pct}%". `mem_pct >= 95`: warn, "memory {pct}%". Otherwise ok.
- `backend/gridhaven/api/agents.py`:
  - `GET /api/agents?canvas_id=&problems=` returns `list[AgentOverview]` sorted by severity
    (degraded, warn, unknown, ok), then name. `problems=true` keeps only warn and degraded. The latest
    metric per agent comes from one grouped query (max `at`), not N+1. Read access works the same as
    `/api/services` (session, token or share key).
  - `GET /api/nodes/{node_id}/agent` returns `AgentDetail`. The history covers the last 24 h, oldest first,
    with at most 288 points (stride-downsample). 404 `"Not an agent node"` if no agent has that node_id.
- `schemas/services.py::ServiceRow`: add `agent: bool`, true when the node's `meta_json.get("agent") is True`.
- Tests in `backend/tests/test_agents_overview.py`: list empty; list with an online agent plus metrics
  (latest values, health ok); full disk gives warn and a problem string; stale last_seen gives degraded; never
  reported gives unknown; problems filter; canvas filter; node endpoint returns history capped at 288 and is
  ordered; 404 for a plain node; share key GET works and an unauthenticated GET gets 401. In
  `test_api_services.py`, assert `agent` is true for the heartbeat row.

## Frontend
- `frontend/src/api/types.ts` + `client.ts`: `AgentMetric`, `AgentOverview`, `AgentDetail`, `AgentHealth`;
  `api.agents.list(params?)`, `api.agents.forNode(nodeId)`; `ServiceRow.agent: boolean`.
- `frontend/src/canvas/agentNode.ts`: `isAgentNode(node): boolean` (meta.agent === true), with a unit test.
- `frontend/src/icons/nodes.tsx`: original `CloudIcon` (20x20 grid, same stroke style as the other icons).
  Add it to the `/dev/faceplates` gallery.
- `Faceplate.tsx`: optional `agent?: boolean`. When set, use the CloudIcon glyph and the class `faceplate--agent`.
  If there is no ip or hostname, the sub line reads "agent". `DeviceNode.tsx` passes it in. `DeviceDrawer.tsx` uses
  CloudIcon in the header and shows Kind as "Remote host (agent)" for agent nodes.
- `frontend/src/agents/AgentSection.tsx` (new, plus `agents.css`): a drawer section "Agent", rendered in
  DeviceDrawer above ChecksSection only for agent nodes. It refetches when `checksTick` changes.
  - Loading: skeleton rows. Error: message plus a "Retry" button. Empty (no `latest`): "No report yet" and
    a link to `/settings#agents`.
  - Ready: online/offline dot, version, OS, "reported 12 s ago"; a key/value grid with CPU %, load, memory %,
    swap %, uptime (e.g. "3 d 4 h"), net rx/tx (formatted bytes/s), public IP; one bar per disk mount
    showing mount and % used; 24 h CPU and memory sparklines that reuse `checks/Sparkline.tsx`; problem
    strings shown as warning lines.
- `pages/Services.tsx`: the kind filter gains "agent" (label "Agent heartbeat"). Agent rows show the kind "AGENT"
  with a small CloudIcon. The run-now button is disabled with title "Set by agent reports". Bulk "test
  selected" skips agent rows.
- `pages/Health.tsx`: a "Remote hosts" section above the device groups, from `api.agents.list` with the
  same canvas and problems filters. Each row has the CloudIcon, the name linking to the node on its canvas,
  a health pill, the problem strings, CPU/mem/max-disk %, and last seen. The counts bar includes agent states.
  The section is hidden when the list is empty. On error it shows an inline message plus Retry, and the
  rest of the page still works. While loading it shows 2 skeleton rows.
- Tests (vitest): AgentSection loading, error with retry, empty and ready; Faceplate with `agent`
  renders the cloud glyph; the Services agent row has run-now disabled; Health renders the Remote hosts
  section and hides it when there are no agents.

## Taste-skill rules (app UI subset)
One system: reuse the existing drawer section, pill, sparkline and button styles, with no new radius or
colour. Tabular numerals (`num`) on all metrics. Every control has a name. Visible focus ring. 44 px
targets at 390 px. Under reduced motion nothing animates. No violet. Copy: headings name things and
buttons are a verb plus an object.

## Acceptance
1. `make lint test build` (ruff, pytest, eslint, tsc, vitest, vite build) is green.
2. `GET /api/agents` and `GET /api/nodes/{id}/agent` behave as specified, covered by the pytest list above.
3. With a seeded agent plus one report, the Map shows the node with a cloud glyph, the drawer Agent section
   shows the reported CPU/mem/disk, Services lists its AGENT row with run-now disabled, and Health
   lists it under Remote hosts.
4. No existing test is weakened or removed.
