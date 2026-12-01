# Per-service alert switches (32d2)

Goal: let the user turn alerts on/off per service and tune them where the service lives (Services page row,
node-panel check row, check editor), test-send per service, and bulk switch a selection, a zone or a tag.
Frontend only; all endpoints and client methods already exist. Do not change the backend.

## Existing API (use as is)
- `api.checks.update(id, { alert_enabled?, alert_threshold?, alert_recovery?, alert_cooldown_s?,
  alert_quiet_start?, alert_quiet_end?, alert_target_ids? })` -> `Check`. Limits: threshold 1-20,
  cooldown 0-86400 s, quiet times `HH:MM` and both-or-neither, `alert_target_ids: null` = all enabled targets.
- `api.checks.alertTest(id)` -> `AlertTargetTest[]` (one per target, ok/detail).
- `api.alerts.bulk({ enabled, check_ids? | zone_id? | tag?, canvas_id? })` -> `{ updated, check_ids }`.
- `api.alerts.targets.list()`, `api.alerts.master.get()`. `ServiceRow.alert_enabled` already present.

## Files
- Create `frontend/src/alerts/AlertSwitch.tsx`: extract the `role="switch"` button from `pages/Alerts.tsx`
  (props: `checked`, `onChange(next)`, `label` for aria-label, `size?: "small"`, `disabled?`, `busy?`).
  Move `.al-switch*` styles to `frontend/src/alerts/alerts.css`; make `pages/Alerts.tsx` use the component.
- Create `frontend/src/alerts/AlertSettingsFields.tsx`: fieldset "Alerts" for the check editor: Alert me
  switch, threshold (number, "after N failed checks"), send recovery (checkbox), cooldown (minutes input,
  stored as seconds), quiet hours (two `type="time"` inputs + "No quiet hours" clear), targets (radio
  "All targets" vs "Only these" with a checkbox list from `targets.list()`; empty list shows
  "No targets yet" with a link to `/alerts`). Fields other than the switch are disabled while it is off.
- Create `frontend/src/alerts/validateAlert.ts` (+ `.test.ts`): returns field errors for the limits above.
- Change `frontend/src/checks/CheckForm.tsx`: include `AlertSettingsFields`, send alert fields on create/update.
- Change `frontend/src/checks/ChecksSection.tsx`: small `AlertSwitch` in each check row (optimistic, revert +
  row error on failure), "Send test" button in the row menu, results shown inline per target (ok / error text).
- Change `frontend/src/pages/Services.tsx` + `services.css`: "Alert" column with `AlertSwitch` per row;
  a leading checkbox column with header select-all (indeterminate state); bulk bar shown when >= 1 selected:
  "n selected", "Alerts on", "Alerts off", "Send test" (sequential, summary toast), "Clear". Above the table a
  "Bulk by group" menu: "Alerts on/off for zone..." (zones from current rows) and "for tag..." (text input).
  Confirm dialog for zone/tag with the count returned. After bulk, update rows from `check_ids`.
- If the master switch is off, show a one-line notice on Services and in the check editor:
  "Alert sending is paused for everything. Turn it on in Alerts." with a link.
- Tests: `alerts/AlertSwitch.test.tsx`, `alerts/AlertSettingsFields.test.tsx`, extend
  `pages/Services.test.tsx` and `checks/ChecksSection.test.tsx`.

## States
- Switch: busy (aria-busy, disabled) while saving; on error revert and show inline `role="alert"` text.
- Targets list: loading skeleton line, error with Retry, empty with link.
- Bulk: buttons disabled while running; result "Alerts on for 4 services" in a polite live region.
- Send test with no targets: "No targets to send to. Add one in Alerts."

## Taste rules
- Reuse existing tokens; no new colours. Switch has a visible focus ring and a text cue (On/Off) not
  colour alone. Hit target >= 32 px on touch. Tabular numerals in counts. Sentence-case labels, no
  exclamation marks. At 390 px the bulk bar wraps and the table scrolls inside its own container only.

## Acceptance criteria
1. Toggling the switch in a Services row calls `checks.update(id, {alert_enabled})`; failure reverts it.
2. Selecting 3 rows and "Alerts on" calls `alerts.bulk({enabled:true, check_ids:[...]})` once.
3. Zone and tag bulk send `zone_id` / `tag` and show the returned count after confirmation.
4. Check editor saves threshold, recovery, cooldown (minutes -> seconds), quiet hours and target ids;
   invalid threshold 0 or 21, or only one quiet time, blocks save with a field error.
5. "Send test" in the node panel calls `checks.alertTest(id)` and lists each target's result.
6. Master switch off shows the paused notice on Services and in the editor.
7. Alerts page still works using the shared `AlertSwitch` (existing tests pass).
8. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass; backend ruff + pytest unchanged and green.
