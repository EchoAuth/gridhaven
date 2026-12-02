# Domains and Exposure UI (33b4)

## Goal
Two screens over the shipped 33b3 backend: `/domains` (domains, DNS records, expiry warnings) and `/exposure`
(what is reachable from outside, unintended rows flagged). Frontend only; no backend or API client changes
(`api.listDomains` ... `api.exposuresFromChecks` and types in `frontend/src/api/types.ts` already exist).

## Files
- Create `frontend/src/domains/domainFormat.ts` + `.test.ts`: `expiryLabel(d: Domain)` ("Expired 3 days ago",
  "Expires today", "12 days left", "No expiry date"), `expiryTone(state)` -> status token name (ok/warning/critical/
  expired->down/unknown->muted), `flagLabel(flag: ExposureFlag)` (Not intended / No target device / Admin port /
  Hostname under no known domain), `exposureTarget(e)` ("nas:8080", "nas", "No device"), `exposureEndpoint(e)`
  (tunnel: hostname; port_forward: `:<external_port>/<protocol>` with hostname prefix when set).
- Create `frontend/src/domains/fixtures.ts`, `frontend/src/domains/domains.css` (theme tokens only).
- Create `frontend/src/pages/Domains.tsx` + `Domains.test.tsx`, `frontend/src/pages/DomainForm.tsx`,
  `frontend/src/pages/DnsRecordForm.tsx`.
- Create `frontend/src/pages/Exposure.tsx` + `Exposure.test.tsx`, `frontend/src/pages/ExposureForm.tsx`,
  `frontend/src/domains/IngressImport.tsx` + `.test.tsx`.
- Change `frontend/src/routes.tsx` (lazy routes `/domains`, `/domains/:id`, `/exposure`), `frontend/src/icons/nav.tsx`
  (original `DomainsIcon`, `ExposureIcon`, same stroke style as `IpIcon`), `frontend/src/app/AppShell.tsx` (NAV entries
  "Domains" and "Exposure" after "IP addresses"; palette: "Go to Domains", "New domain" -> `/domains?new=1`,
  "Go to Exposure", "New exposure" -> `/exposure?new=1`, "Import tunnel ingress" -> `/exposure?import=1`),
  `frontend/src/app/AppShell.test.tsx`, `frontend/src/test/a11y.test.tsx`.
- Canvas choice: copy the `/ip` pattern (`?canvas=` param, else first canvas; canvas select in page header).

## /domains
- Summary line: "n domains, x expiring within 30 days, y expired" (tabular numerals).
- Table sorted by API order: name (mono, links to `/domains/:id`), registrar, expiry date + `expiryLabel` with a
  coloured dot AND text (non-colour cue), auto-renew yes/no, record count, row actions Edit / Delete (confirm).
  Rows with warning/critical/expired get a left border in the tone colour; a "Expiring only" toggle filters them.
- `DomainForm` (create/edit side panel): name, registrar, expires_at (date input, clearable), auto_renew, notes.
  Show API 409/422 `detail` inline. `?new=1` opens it.
- `/domains/:id`: header with name + expiry, records table (fqdn mono, type, value mono, ttl, proxied, device link
  to `/canvas/:canvasId?node=<id>` when node_id or node_label), add/edit/delete via `DnsRecordForm` (name default
  "@", type select of the 8 types, value, ttl, proxied, optional device select from canvas nodes, notes). Client
  check before submit: A value must look like IPv4, AAAA must contain ":"; server 422 detail still shown. 404:
  "Domain not found" + back link.

## /exposure
- Summary: "n exposures, k flagged". Toggle "Flagged only" (client filter on `flagged`).
- Table: kind, endpoint (`exposureEndpoint`, mono), target (`exposureTarget`, links to device), source chip
  (manual / tunnel ingress / check), intended switch (PATCH `intended`, optimistic, reverts + error on failure),
  flags as chips with text from `flagLabel` plus a warning icon; flagged rows get a left border in the warning tone.
- `ExposureForm`: kind select; hostname required for tunnel; external_port required for port_forward; protocol;
  device select; internal_port 1..65535; intended; notes. Validation messages inline before submit.
- Header actions: "New exposure", "Import tunnel ingress" (opens `IngressImport`), "Find from checks" (calls
  `exposuresFromChecks`, shows "Added n exposures", refetches).
- `IngressImport`: textarea for cloudflared `config.yml`; Preview (`dry_run:true`) lists would-be rows and errors with
  entry index; Import enabled only after a preview with zero errors and unchanged content; Import uses `dry_run:false`.

## States (both pages)
- Empty: one sentence on what the page tracks + primary button(s) (Domains: "Add domain"; Exposure: "Add exposure",
  "Import tunnel ingress"). No flagged rows: quiet "Nothing flagged" line.
- Loading: skeleton rows, no layout shift. Error: message + Retry. Share mode: read-only, every mutating control hidden.

## Taste rules
Calm dense ops console: theme tokens only, one accent, tabular numerals, mono for hostnames/IPs/ports, 4/8 px rhythm,
existing radius and button pair, visible focus rings, names on icon buttons, no emoji, gradients or glass. Status is
never colour alone. At 390 px tables scroll inside their own container, forms stack, no horizontal page scroll.
Works in all 7 themes.

## Acceptance
1. `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` pass; `cd backend && ruff check . && pytest -q` still pass.
2. domainFormat.test.ts covers every expiryLabel branch, every flagLabel, exposureTarget/exposureEndpoint per kind.
3. Domains.test.tsx (mocked api): empty, loading, error + Retry, expired row shows "Expired" text, "Expiring only"
   filter, create calls `createDomain` with canvas_id, 409 detail shown, delete confirm, record create with "@",
   A-record client validation blocks bad IPv4, `/domains/999` shows "Domain not found".
4. Exposure.test.tsx: flagged row shows "Admin port" chip, "Flagged only" filter, intended switch calls
   `updateExposure(id,{intended:true})` and reverts on error, tunnel without hostname blocked, "Find from checks" message.
5. IngressImport.test.tsx: Preview uses `dry_run:true`; errors show entry index; Import disabled before preview and after
   edits; Import uses `dry_run:false`.
6. Sidebar has "Domains" and "Exposure"; palette has the five commands; a11y passes for `/domains`, `/domains/1`,
   `/exposure`; share mode renders no mutating controls (test).
7. Do not commit, push or touch git; the loop commits after validation.
