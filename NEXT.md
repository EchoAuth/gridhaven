# Configs and Logs UI (33c4)

## Goal
Two Monitoring screens over the shipped 33c3 backend: `/configs` and `/logs`. Frontend only. Do not change the
backend or the API client: `api.listConfigs`, `getConfig`, `createConfig`, `uploadConfig`, `updateConfig`,
`deleteConfig`, `diffConfigs`, `listLogs`, `clearLogs` and the types (`ConfigSnapshotOut`, `ConfigSnapshotDetail`,
`ConfigCreateResult`, `ConfigDiff`, `LogEntryOut`, `LogFilter`) already exist in `frontend/src/api/`. Reuse the
33c2 kit in `frontend/src/ops/` (`useOps`, `OpsEmpty`, `StateChip`, `FormBits`, `ops.css`, `opsFormat`,
`testSetup`), canvas choice (`?canvas=`, else first canvas, select in header) and share mode as in `pages/Backups.tsx`.

## Files
- Create `frontend/src/ops/logFormat.ts` + `.test.ts`: `severityLabel(0..7)` (Emergency, Alert, Critical, Error,
  Warning, Notice, Info, Debug), `severityTone` (0-3 down, 4 warning, 5-6 muted, 7 muted), `parseUnifiedDiff(text)`
  -> rows `{kind: "context"|"add"|"del"|"hunk", oldNo: number|null, newNo: number|null, text}` (skip `---`/`+++`
  headers), `sideBySide(rows)` -> pairs `{left: row|null, right: row|null}` (adjacent del/add blocks paired).
- Create `frontend/src/pages/Configs.tsx` + `.test.tsx`, `pages/ConfigForm.tsx`, `pages/ConfigDiffView.tsx`;
  `pages/Logs.tsx` + `.test.tsx`; extend `ops/fixtures.ts` with config/log fixtures.
- Change `routes.tsx` (lazy `/configs`, `/logs`), `icons/nav.tsx` (original `ConfigsIcon`, `LogsIcon`, same stroke
  style as `BackupsIcon`), `app/AppShell.tsx` (NAV "Configs", "Logs" after "Updates"; palette "Go to Configs",
  "New config snapshot" -> `/configs?new=1`, "Go to Logs", "Logs: errors only" -> `/logs?severity=3`),
  `app/AppShell.test.tsx`, `test/a11y.test.tsx`.

## /configs
- Left: devices with snapshots (from `listConfigs({canvas_id})`, grouped by `node_id`, count per device); selecting
  one syncs `?node=<id>`. Right: snapshot list for the device, newest first: name (mono), created (`ageLabel`-style
  relative + absolute in `title`), size (`bytesLabel`), sha256 first 12 chars (mono, full in `title`), source chip,
  notes, actions View / Edit / Delete (confirm). Name filter select when the device has more than one name.
- Two checkboxes per row select A and B (max two, oldest becomes A); "Compare" calls `diffConfigs(a, b)` and opens
  `ConfigDiffView`: header "+added -removed", toggle "Line" / "Side by side" (persist in localStorage
  `gridhaven.configs.diffMode`), line numbers, add/del rows tinted with a `+`/`-` gutter glyph (not colour alone).
  `identical: true` shows "These snapshots are identical". At < 720 px side by side falls back to line view.
- View: modal/panel with `getConfig` content in a mono `<pre>`, Copy and Download (`<name>-<id>.txt`) buttons.
- `ConfigForm` (side panel): device select (required), name (required, default "running-config"), mode tabs Paste
  (textarea, required) / Upload (file input, max 1 MiB checked client-side) and notes. Submit calls `createConfig` or
  `uploadConfig`; `created: false` shows "Same as an existing snapshot, nothing new saved" inline. Edit mode allows
  only name and notes (`updateConfig`). Show API 404/409/413/422 `detail` inline. `?new=1` opens it.

## /logs
- Filter bar: device select (All + canvas nodes), max severity select (All, <= Error 3, <= Warning 4, <= Notice 5,
  <= Info 6), text search (debounced 300 ms -> `q`), app input; each synced to the URL (`node`, `severity`, `q`, `app`).
- Table (newest first, `listLogs` limit 200): time (mono, tabular, local `HH:mm:ss` + date in `title`), device, severity
  chip (`StateChip` with `severityLabel`), app (mono), message (mono, wraps). "Load older" calls `listLogs` with
  `before_id` = smallest id and appends; hidden when fewer than `limit` returned.
- Auto-refresh toggle (default on, persisted in localStorage `gridhaven.logs.autoRefresh`): every 5 s fetch with
  `since` = newest `ts` and prepend new rows without dupes (by id); paused while the tab is hidden; "Live" / "Paused"
  text indicator. "Clear device logs" (only when one device chosen, confirm) calls `clearLogs`.

## States
- Empty: one sentence on what the page holds plus how to feed it (link to `docs/api.md` section "Configs and Logs";
  logs page mentions the syslog listener), primary "Add snapshot" button on configs. Filters with no rows: quiet
  "No log lines match these filters". Loading: skeleton rows, no layout shift. Error: message + Retry.
- Share mode: read-only; no add/edit/delete/clear/upload controls; View, Compare and filters remain.

## Taste rules
Calm dense ops console: theme tokens only, one accent, tabular numerals, mono for names, hashes, configs, log
messages; 4/8 px rhythm, existing radius and button pair, visible focus rings, accessible names on icon buttons, no
emoji, gradients or glass. Severity and diff state never colour alone. At 390 px the device list stacks above the
snapshot list, tables scroll in their own container, no horizontal page scroll. Works in all 7 themes.

## Acceptance
1. `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` pass;
   `cd backend && ruff check . && pytest -q` still pass.
2. logFormat.test.ts covers all 8 severities (label + tone), a diff with hunk/context/add/del and line numbers, and
   side-by-side pairing of uneven del/add blocks.
3. Configs.test.tsx (mocked api): empty, loading, error + Retry; paste create calls `createConfig` with node_id;
   `created:false` message; file over 1 MiB blocked; selecting two rows + Compare calls `diffConfigs` with older id
   as `a`; identical message; toggle to side by side; delete confirm calls `deleteConfig`.
4. Logs.test.tsx: severity "<= Error" calls `listLogs` with `severity_max: 3`; search debounced into `q`; "Load
   older" passes `before_id`; auto-refresh (fake timers) passes `since` and prepends without duplicates; turning it
   off stops polling; "Clear device logs" calls `clearLogs`.
5. Sidebar has both entries; palette has the four commands; a11y passes for `/configs` and `/logs`; share mode
   renders no mutating controls (test).
6. Do not commit, push or touch git; the loop commits after validation.
