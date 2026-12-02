# Domains and Exposure backend (33b3)

Goal: data model and API for domains with DNS records and expiry, and an exposure list (what is reachable
from outside: tunnel hostnames, port forwards) with "unintended" flags. Backend + typed client only, no UI
(that is 33b4). Follow the style of `api/ipam.py` / `models/ipam.py` (33b1). No live DNS/WHOIS lookups.

## Files
- `backend/gridhaven/models/domains.py` (export from `models/__init__.py`), all with TimestampMixin:
  `Domain` (id, canvas_id FK CASCADE, name str(253) lowercased, no trailing dot; registrar str(120) "",
  expires_at DateTime(tz) nullable, auto_renew bool false, notes text; unique canvas_id+name).
  `DnsRecord` (id, domain_id FK CASCADE, name str(253) relative label, "@" for apex; type str(10) one of
  A|AAAA|CNAME|MX|TXT|NS|SRV|CAA; value str(1024); ttl int nullable; proxied bool false; node_id FK nodes
  SET NULL nullable; notes). `Exposure` (id, canvas_id FK CASCADE, kind "tunnel"|"port_forward"|"other";
  hostname str(253) "" (FQDN for tunnel); external_port int nullable (1..65535); protocol "tcp"|"udp"|
  "http"|"https"; node_id FK nodes SET NULL nullable; internal_port int nullable; intended bool true;
  source "manual"|"tunnel_ingress"|"check" default "manual"; notes; last_seen_at nullable).
- `backend/gridhaven/migrations/versions/0019_domains_exposure.py` (down_revision "0018"; lines <= 100).
- `backend/gridhaven/exposure/__init__.py`, `exposure/ingress.py` (pure: parse cloudflared `config.yml`
  ingress list with pyyaml `safe_load`), `exposure/flags.py` (pure: compute flags, see below).
- `backend/gridhaven/schemas/domains.py`, `backend/gridhaven/api/domains.py` (router tags "domains" and
  "exposure"), registered on the `protected` router in `main.py`.
- `seed.py`: demo domain `example.home` (expires in 20 days, so it shows as warning), A record `nas` ->
  NAS node IP linked to the NAS node; one intended tunnel exposure `grafana.example.home` -> grafana node
  port 3000; one port forward ext 22 -> NAS 22 with `intended=false`.
- `frontend/src/api/types.ts`, `client.ts`, `client.test.ts`; `docs/api.md` section.
- `backend/tests/test_exposure_ingress.py`, `test_exposure_flags.py`, `test_api_domains.py`; add tables to
  `test_migrations.py`.

## API
- `GET /api/domains?canvas_id=` -> `DomainOut[]` sorted by name: {id, canvas_id, name, registrar,
  expires_at, auto_renew, notes, days_left (int|null), expiry_state "ok"|"warning"|"critical"|"expired"|
  "unknown" (warning < 30 days, critical < 7, expired < 0, unknown if null), record_count}.
  `POST`, `GET/PATCH/DELETE /api/domains/{id}`. Invalid hostname -> 422; duplicate name on canvas -> 409.
- `GET /api/domains/{id}/records` -> `DnsRecordOut[]` {id, domain_id, name, fqdn, type, value, ttl,
  proxied, node_id, node_label, notes}; `POST /api/domains/{id}/records`, `PATCH/DELETE
  /api/dns-records/{id}`. Validation 422: A value must be IPv4, AAAA IPv6, unknown type, node from another
  canvas. If node_id is null and an A/AAAA value equals a node IP on the canvas, `node_label` is filled.
- `GET /api/exposures?canvas_id=&unintended_only=` -> `ExposureOut[]` {id, canvas_id, kind, hostname,
  external_port, protocol, node_id, node_label, internal_port, intended, source, notes, last_seen_at,
  flags: string[], flagged: bool}. `POST`, `PATCH/DELETE /api/exposures/{id}`.
  Validation 422: tunnel needs hostname; port_forward needs external_port; ports out of range.
- Flags (computed on read in `flags.py`): `unintended` (intended=false); `no_target` (node_id null);
  `admin_port` (internal or external port in {22, 23, 3389, 5900, 8006, 9090, 2375, 2376}, or hostname
  label starts with `ssh.`/`pve.`/`proxmox.`); `unknown_domain` (tunnel hostname not under any Domain on
  the canvas). `flagged` = any flag present.
- `POST /api/exposures/ingress-import` {canvas_id, content (YAML <= 256 KB), dry_run} -> {created,
  unchanged, errors: [{index, message}], exposures: ExposureOut[]}. Each `ingress` entry with `hostname`
  and `service` (e.g. `http://192.168.1.20:3000`, `ssh://10.0.0.5:22`) becomes kind tunnel,
  source tunnel_ingress, intended **false** until a human confirms; node matched by service IP/hostname
  to node ip/label. Catch-all entry without hostname (`http_status:404`) is skipped. Upsert key
  canvas_id+kind+hostname. Invalid YAML -> 422, not 500. dry_run writes nothing.
- `POST /api/exposures/from-checks?canvas_id=` -> {created, exposures}: for each HTTP(S) check whose URL
  host is under a Domain on the canvas, create (if missing) kind other, source check, intended false.
- Client: `listDomains, getDomain, createDomain, updateDomain, deleteDomain, listDnsRecords,
  createDnsRecord, updateDnsRecord, deleteDnsRecord, listExposures, createExposure, updateExposure,
  deleteExposure, importTunnelIngress, exposuresFromChecks`.

## Acceptance criteria
1. `cd backend && ruff check . && ruff format --check . && pytest` pass; `alembic upgrade head`,
   `downgrade -1`, `upgrade head` work on a fresh DB.
2. expiry_state: +40d ok, +20d warning, +3d critical, -1d expired, null unknown (frozen clock in test).
3. A record with value `not-an-ip` -> 422; duplicate domain -> 409; same domain on another canvas -> 201.
4. Ingress fixture with 3 hostnames + catch-all -> 3 created, re-import 3 unchanged, dry_run writes
   nothing, malformed YAML -> 422; an entry pointing at a known node IP gets that node_id.
5. Flags: intended=false port forward to port 22 -> flags contain `unintended` and `admin_port`;
   `unintended_only=true` returns only rows with intended=false.
6. All endpoints 401 without a session; client.test.ts covers every new method's path and verb;
   `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` pass.
