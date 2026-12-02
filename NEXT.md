# Docs for new pages (33d2)

## Goal
Write user docs for the pages added in 31-33, list features by sidebar group in the README,
tidy `docs/api.md`, and add a link checker to CI. Docs only plus one small check script and
tests. Do not change any application code under `frontend/src` or `backend/gridhaven`.

## Source of truth
- Sidebar groups and pages: `frontend/src/app/nav.ts` (`NAV_GROUPS`: Map, Monitor, Inventory,
  Network, Knowledge, System). Use those exact group and page labels.
- Behaviour: read the routers in `backend/gridhaven/api/*.py` and the page components. Document
  what the code does today; do not describe features that do not exist.

## Files
1. `README.md`, section `## Features`: replace the flat list with one `###` subsection per nav
   group in `NAV_GROUPS` order, one bullet per page (label in bold, one sentence). Keep the
   existing canvas/zoom/checks/discovery/docs/auth facts, moved under the right group. End the
   section with a link to `docs/pages.md`. Add links to the three new docs in the docs list
   or Contributing area.
2. `docs/pages.md` (new): short intro, then `## <Group>` per nav group and `### <Page label>`
   per page (all 20 nav items). Each page section: what it shows, main actions, where the data
   comes from (manual, checks, scan, SNMP, plugin ingest), and its route in backticks.
3. `docs/ports-and-cabling.md` (new): device models and front panels, port view and how
   sources merge (manual, cable, lldp, cdp, mac, arp, snmp; which wins), cables incl. patch
   panels and path trace, bonds (fold into one Map link, dissolve below 2 members), observation
   ingest endpoint with one curl example, SNMP v2c/v3 setup (read-only, credentials encrypted,
   never echoed, test/poll now), unresolved neighbours and "add as device".
4. `docs/alerts.md` (new): master switch (setting + env default), per-service "Alert me"
   (default off), threshold/recovery/cooldown/quiet hours, target kinds (log, webhook,
   Discord, Slack, Telegram, ntfy, Gotify, SMTP) with the config fields each needs, Send test,
   rules (everything/zone/tag/service), parent-chain root-cause folding, outbox retry/backoff,
   YAML export (secrets omitted), bulk enable by selection/zone/tag.
5. `docs/api.md`: move every endpoint group currently after `## Examples` (Ports, SNMP, Cables,
   Bonds, Racks, Floor plans, IP addresses, Domains and exposure, Backups/Power/Updates,
   Configs and Logs, Live events, Media) under `## Endpoints` as `###` headings; `## Examples`
   becomes the last section. Add `###` sections, if missing, for services, health items,
   alert targets, alert rules, observations, node events/changes. Every route must stay listed
   (existing test `test_api_doc_lists_every_route`).
6. `scripts/check-links.py` (new, stdlib only, Python 3.11+): scans `README.md`,
   `CONTRIBUTING.md`, `docs/**/*.md`. For each relative markdown link `[x](path#anchor)` and
   image: fail if the file does not exist; if an anchor is given, fail if no heading in the
   target slugifies (GitHub style: lowercase, drop punctuation except `-`, spaces to `-`) to it.
   Same-file `#anchor` links checked too. Skip `http(s):`, `mailto:` and links inside fenced
   code. Prints `file:line: broken link -> target` per failure, exits 1 if any, else prints
   `links ok (N checked)` and exits 0.
7. `backend/tests/test_docs_consistency.py`: add the three new docs to `DOC_FILES`; add a test
   that every nav label in `nav.ts` (parse `label: "..."` inside items) appears as a `### `
   heading in `docs/pages.md`; add a test that runs `scripts/check-links.py` via
   `subprocess` with `sys.executable` and asserts exit code 0.
8. `ci/workflows/ci.yml`: add step `python scripts/check-links.py` (run from repo root) to the
   shell/scripts job or a new `docs` job using `actions/setup-python`.

## Acceptance criteria
- `python3 scripts/check-links.py` exits 0 from repo root; introducing a broken link
  (e.g. `[x](docs/nope.md)` in a temp copy) makes it exit 1 with a `file:line` message.
  Add `scripts/tests/test_check_links.sh` doing this with a temp dir, also run in CI.
- `cd backend && ruff check . && ruff format --check . && pytest` all pass, including the new
  doc tests and `test_api_doc_lists_every_route`.
- `docs/pages.md` has a `###` section for each of the 20 nav pages; README Features has six
  `###` group headings in nav order.
- In `docs/api.md`, `## Examples` appears after every `###` endpoint section.
- No TODO/TBD/lorem in any doc. No secrets or real hostnames; use `192.0.2.x` / `example.com`.
- Frontend lint/typecheck/test/build unchanged and green.

## Style
Plain, short sentences; second person; no marketing words; tables for field lists; code
blocks for curl and YAML. No UI work, so no taste-skill rules apply.
