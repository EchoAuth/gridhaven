# Alert rules and YAML export UI (32d3)

## Goal
Add an optional "Rules" section and an "Export YAML" button to `/alerts` (`frontend/src/pages/Alerts.tsx`).
The backend and typed client already exist: `api.alerts.rules.{list,create,update,remove}`,
`api.alerts.exportYaml()`, `api.alerts.targets.list()`, `api.services.list()`. Do not change the backend.

## Files
- Create `frontend/src/pages/AlertRuleForm.tsx`: dialog form, modelled on `AlertTargetForm.tsx` (same dialog markup, focus trap, Esc to close).
- Create `frontend/src/pages/AlertRuleForm.test.tsx`.
- Change `frontend/src/pages/Alerts.tsx`: add `RulesSection` between History and Targets, and an "Export YAML" button in the `al-head` row.
- Change `frontend/src/pages/Alerts.test.tsx`: tests for the rules table and export.
- Change `frontend/src/pages/alerts.css` only for new `al-rules*` classes, using existing tokens.
- Reuse `downloadText` from `frontend/src/models/download.ts`.

## API shapes (existing)
- `GET /api/alert-rules` returns `AlertRule[]`: `{id, name, enabled, scope: "everything"|"zone"|"tag"|"service", zone_id, tag, check_id, target_ids: number[]|null, created_at}`
- `POST /api/alert-rules` takes `AlertRuleCreate` and returns 201. It returns 409 if the name is taken and 422 with `detail` when validation fails.
- `PATCH /api/alert-rules/{id}` takes a partial body. `DELETE` returns 204.
- `GET /api/alerts/export.yaml` returns `text/yaml`. Secrets are never included.
- Each scope sends only its own field. Send `null` for the others: zone sends `zone_id`, tag sends `tag`, service sends `check_id`, and everything sends none of them.

## RulesSection
- Heading "Rules", followed by the lede "Optional. Rules add services to alerting by zone, tag or service. Per-service switches still work without them." Put an "Add rule" button (secondary) in the section head.
- Table columns: Name, Scope, Applies to, Targets, Enabled, Actions.
  - Applies to: "All services", "Zone <name>", "Tag <tag>", or "<node_name> - <kind> <target>[:port]". Resolve names from `api.services.list()` rows (zone_id/zone_name, check_id). Show "unknown zone #id" or "unknown service #id" if a name does not resolve.
  - Targets: "All enabled targets" when `target_ids` is null. Otherwise show the target names joined with ", ".
  - Enabled: an inline switch (`role="switch"`, `aria-checked`) that PATCHes `{enabled}`. It is disabled while the request is in flight, and on error it reverts and shows an inline `role="alert"` error.
  - Actions: Edit opens the form. Delete opens a confirm dialog ("Delete rule <name>?"), the same as the target delete.
- States:
  - Loading: `Skeleton` with label "Loading alert rules".
  - Error: `ErrorNotice` with a Retry button.
  - Empty: an `.empty` block titled "No rules" with the text "Rules are optional. Most setups only need the Alert me switch per service." and an "Add rule" button.
- Reload after any create, edit or delete, and call `onChanged()` so the summary refreshes.

## AlertRuleForm
- Fields:
  - Name: required, trimmed, max 80 characters.
  - Enabled: checkbox, default on.
  - Scope: a radio group of four options, "Everything", "Zone", "Tag" and "Service".
  - The scope-specific field:
    - Zone: a `<select>` of zones taken from the services rows, labelled "<zone> (<canvas>)".
    - Tag: a text input, lowercased on submit.
    - Service: a `<select>` of service rows, labelled "<node> - <kind> <target>".
  - Targets: a radio "All enabled targets" (sends `null`) or "Only these", which shows a checkbox per target and needs at least one ticked.
- Client validation runs before the request. Errors show beside each field (`aria-describedby`). Server 409 and 422 errors show the server `detail` in a form-level `role="alert"`.
- Submit says "Create rule" or "Save rule" and is disabled while saving. Cancel and Esc close the form without saving.
- If there are no zones, the Zone select shows "No zones yet" and is disabled. The same applies to Service with "No services yet".

## Export YAML
- Add a secondary "Export YAML" button in the header row. It calls `api.alerts.exportYaml()`, then `downloadText("gridhaven-alerts.yaml", text)`.
- The button shows "Exporting..." and is disabled while the request runs. On failure, show an inline `role="alert"` message "Could not export: <msg>".
- Hint text under the button: "Secrets are left out."

## Taste-skill rules
- Read `~/.claude/skills/taste-skill/SKILL.md` before styling.
- Dense, table-first, no cards-in-cards. Use the existing `.al-section`, `.btn`, `.empty` and table classes.
- Only one accent: the primary button in the form. Use the 4/8 px rhythm and tabular numerals.
- State is never colour-only: the switch shows an "On"/"Off" text label.
- Every new colour comes from a theme token, so all 7 themes stay at AA. No emoji, gradients or glass.
- At 390 px, the rules table scrolls horizontally inside its section, and the dialog goes full width.

## Acceptance criteria (vitest + Testing Library, API mocked)
1. With no rules, the empty state appears with an "Add rule" button. A rejected list call shows Retry, and clicking Retry refetches.
2. One rule of each scope shows the right "Applies to" text and target names. Null targets show "All enabled targets".
3. Creating a zone rule POSTs `{name, enabled:true, scope:"zone", zone_id, tag:null, check_id:null, target_ids:null}`.
4. Picking "Only these" with no target ticked blocks submit with a field error, and no request is sent.
5. A 409 from create shows the server detail in the form.
6. Toggling the enabled switch PATCHes `{enabled:false}`. On rejection the switch reverts and an error shows.
7. Delete asks for confirmation and then calls DELETE. Cancel sends nothing.
8. Export YAML calls `exportYaml` and `downloadText` with "gridhaven-alerts.yaml". On rejection, the error message appears.
9. `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` in `frontend/` all pass. Backend `pytest` stays green.
