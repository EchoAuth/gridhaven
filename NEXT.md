# Backups, Power, Updates UI (33c2)

## Goal
Three table-first Monitoring screens over the shipped 33c1 backend: `/backups`, `/power`, `/updates`. Frontend
only. Do not change the backend or the API client: `api.listBackups ... api.updateSummary` and the types
(`BackupJobOut`, `UpsOut`, `PendingUpdateOut`, `BackupNodeSummary`, `UpdateNodeSummary`, `OpsFilter`) already
exist in `frontend/src/api/`. Follow `pages/Health.tsx` (32b) for the layout and `pages/Domains.tsx` (33b4) for
side-panel forms, canvas choice (`?canvas=` param, else first canvas, canvas select in the header) and share mode.

## Files
- Create `frontend/src/ops/opsFormat.ts` + `.test.ts`: `ageLabel(hours|null)` ("Never run", "Under 1 hour ago",
  "5 hours ago", "3 days ago"), `bytesLabel(n|null)` ("-", "512 B", "1.5 GiB"), `runtimeLabel(s|null)`
  ("-", "45 s", "30 min", "1 h 5 min"), `pctLabel(n|null)` ("-", "34 %"), `stateLabel` + `stateTone` for each of
  BackupState / UpsState / UpdateState (ok->ok, warn->warning, failed->down, on_battery->critical,
  security->critical, pending->warning, unknown->muted). Text labels: backup warn "Overdue", UPS warn "Warning",
  plus OK, Failed, Unknown, On battery, Security, Pending.
- Create `frontend/src/ops/StateChip.tsx` (dot + text, never colour alone), `frontend/src/ops/fixtures.ts`,
  `frontend/src/ops/ops.css` (theme tokens only).
- Create `frontend/src/pages/Backups.tsx` + `.test.tsx`, `pages/BackupForm.tsx`; `pages/Power.tsx` + `.test.tsx`,
  `pages/UpsForm.tsx`; `pages/Updates.tsx` + `.test.tsx`, `pages/UpdateForm.tsx`.
- Change `routes.tsx` (lazy `/backups`, `/power`, `/updates`), `icons/nav.tsx` (original `BackupsIcon`,
  `PowerIcon`, `UpdatesIcon`, same stroke style as `IpIcon`), `app/AppShell.tsx` (NAV "Backups", "Power",
  "Updates" after "Health"; palette "Go to Backups", "New backup job" -> `/backups?new=1`, "Backups: problems
  only" -> `/backups?problems=1`, "Go to Power", "New UPS" -> `/power?new=1`, "Go to Updates", "Updates:
  security only" -> `/updates?security=1`), `app/AppShell.test.tsx`, `test/a11y.test.tsx`.

## /backups
- Summary: "n jobs on d devices, f failed, w overdue" (tabular numerals). Toggle "Problems only" calls
  `listBackups({canvas_id, problems:true})` and syncs `?problems=1`.
- Table: device (link `/canvas/:canvasId?node=<id>`), name (mono), tool, target (mono, truncated with title),
  last run (`ageLabel` + absolute time in `title`), last status, size (`bytesLabel`), max age h, state chip,
  source chip (manual vs plugin name), actions Edit / Delete (confirm). Failed/warn rows get left border in tone.
- `BackupForm`: device select (canvas nodes, required), name (required), tool, target, last_run_at
  (datetime-local, clearable), last_status select, last_size_bytes (>= 0), max_age_hours (>= 1), notes.
  Rows with `source != "manual"` are read-only except notes and max_age_hours (hint text says why).

## /power
- Summary: "n UPS, b on battery, w warning". Table: device, name, load (bar + `pctLabel`), battery %, runtime
  (`runtimeLabel`), warn below (`runtimeLabel`), observed (`ageLabel`), state chip, source, actions.
- `UpsForm`: device, name, load_pct/battery_pct 0..100, runtime_s/warn_runtime_s >= 0, on_battery, notes.

## /updates
- Top: per-device summary table from `updateSummary` (device, total, security_count, state chip); clicking a
  row filters the package table by `node_id` (chip "Device: nas x" clears). Toggle "Security only" (`?security=1`).
- Package table: device, package (mono), current -> new version (mono), manager, security (chip "Security"
  with icon), observed, source, actions. `UpdateForm`: device, package, current/new version, manager, security,
  notes.

## All three forms
Client validation inline before submit (required fields, ranges); show API 404/409/422 `detail` inline; `?new=1`
opens the form. Delete uses the existing confirm dialog.

## States (each page)
- Empty: one sentence on what the page tracks and that plugins can push data (link to `docs/api.md` section
  "Backups, Power, Updates"), plus the primary "Add ..." button. Problems/security filter with no rows: quiet
  "Nothing to worry about" line. Loading: skeleton rows, no layout shift. Error: message + Retry.
- Share mode: read-only, every mutating control hidden.

## Taste rules
Calm dense ops console: theme tokens only, one accent, tabular numerals for all numbers, mono for names,
packages, versions, targets; 4/8 px rhythm, existing radius and button pair, visible focus rings, accessible
names on icon buttons, no emoji, gradients or glass. Status never colour alone. At 390 px tables scroll in their
own container, forms stack, no horizontal page scroll. Works in all 7 themes.

## Acceptance
1. `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` pass;
   `cd backend && ruff check . && pytest -q` still pass.
2. opsFormat.test.ts covers every branch of each label helper and every state's label + tone.
3. Backups.test.tsx (mocked api): empty, loading, error + Retry, failed row shows "Failed" text, "Problems only"
   calls `listBackups` with `problems:true`, create calls `createBackup` with node_id, 409 detail shown, delete
   confirm calls `deleteBackup`, plugin row disables name/tool/status fields.
4. Power.test.tsx: on_battery row shows "On battery", load 101 blocked client-side, edit calls `updateUps`.
5. Updates.test.tsx: summary row click filters by node, "Security only" calls `listUpdates` with `security:true`,
   create calls `createUpdate`.
6. Sidebar has the three entries; palette has the seven commands; a11y passes for `/backups`, `/power`,
   `/updates`; share mode renders no mutating controls (test).
7. Do not commit, push or touch git; the loop commits after validation.
