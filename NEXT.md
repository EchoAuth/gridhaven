# Discovery scanner backend (12)

## Goal
Backend-only. Scan a subnet for live hosts (nmap when on PATH, pure-Python fallback), run scans as
background jobs, and park every found host in a review queue. Nothing lands on a canvas until accepted.
The queue is generic (`source` column) so the Proxmox import (milestone 15) can reuse it. No UI.

## Files
- `backend/gridhaven/models/discovery.py`: `ScanJob` (`scan_jobs`: id, cidr str(64), ports JSON list[int],
  method str `nmap|python`, status str `queued|running|done|failed|cancelled`, progress float 0..1,
  hosts_found int, error Text, started_at/finished_at nullable datetimes, timestamps) and `DiscoveredHost`
  (`discovered_hosts`: id, job_id FK nullable ON DELETE SET NULL, source str(16) default `scan`,
  ip str(64), hostname, mac, vendor, open_ports JSON list[int], suggested_type NodeType,
  status str `pending|accepted|ignored`, node_id FK nodes nullable SET NULL, meta_json, timestamps).
  Index on (status). No DB unique constraint; dedupe pending rows by (source, ip) in code.
  Export both from `models/__init__.py`.
- `backend/gridhaven/migrations/versions/0002_discovery.py`: creates both tables; downgrade drops them.
- `backend/gridhaven/discovery/__init__.py`, `discovery/scanner.py`:
  - `expand_cidr(cidr, max_hosts) -> list[str]` via `ipaddress`; reject non-IPv4 / larger than `max_hosts` (ValueError).
  - `async scan_nmap(cidr, ports) -> list[HostHit]`: `nmap -sn` (plus `-p` when ports given, `-oX -`),
    `create_subprocess_exec` only (no shell), parse XML with `xml.etree`; returns ip, hostname, mac, vendor, open_ports.
  - `async scan_python(hosts, ports, concurrency=64, timeout=0.6, on_progress)`: a host is alive if any TCP
    connect on ports (default `[22, 80, 443, 445, 3389, 8006, 8080]`) succeeds or is refused (ConnectionRefusedError = alive);
    reverse DNS via `loop.getnameinfo`/`socket.gethostbyaddr` in executor, failures ignored.
  - `suggest_type(hit) -> NodeType`: 8006 -> server, 53 -> router, 445/139/2049 -> nas, 1883 -> iot, 80/443 only -> service, else server.
  - `HostHit` dataclass.
- `backend/gridhaven/discovery/jobs.py`: `start_job(settings, job_id)` spawns an asyncio task; keeps a dict of
  running tasks for cancel. Picks nmap when `shutil.which("nmap")` and `settings.scan_prefer_nmap`, else python.
  Updates progress (python path), writes hosts with dedupe: if a `pending` row for same source+ip exists, update it.
  Publishes SSE events via `checks.events.publish`: `{"type": "scan.progress", "job_id", "progress", "hosts_found"}`
  and `{"type": "scan.finished", "job_id", "status"}`. Exceptions set status `failed` + error text.
- `backend/gridhaven/config.py`: `scan_max_hosts: int = 1024`, `scan_prefer_nmap: bool = True`. Add to `.env.example`.
- `backend/gridhaven/schemas/discovery.py`, `backend/gridhaven/api/discovery.py` (tag `discovery`), register in `main.py`.
- Tests: `backend/tests/test_scanner.py`, `backend/tests/test_api_discovery.py`.

## API
- `POST /api/discovery/scans` `{cidr: "192.168.1.0/24", ports?: [int]}` -> 202 ScanJobOut. 422 on bad/too-large CIDR
  or port outside 1..65535. Max 64 ports.
- `GET /api/discovery/scans` -> list newest first; `GET /api/discovery/scans/{id}`; `POST .../{id}/cancel` -> 200
  (409 if not queued/running); `DELETE .../{id}` -> 204 (keeps hosts, job_id nulled).
- `GET /api/discovery/hosts?status=pending&job_id=` -> list DiscoveredHostOut.
- `POST /api/discovery/hosts/{id}/accept` `{canvas_id, zone_id?, type?, label?, x?, y?}` -> 201 NodeOut. Creates Node
  (label = label or hostname or ip; ip, mac, hostname copied; meta_json.discovery = {open_ports, vendor, source}),
  sets host status `accepted` + node_id. 409 if not pending; 404 canvas; 422 zone not on canvas.
- `POST /api/discovery/hosts/{id}/ignore` -> 200; `POST /api/discovery/hosts/bulk` `{ids, action: "accept"|"ignore", canvas_id?}`
  -> `{accepted: [node ids], ignored: n, skipped: n}`; accept lays nodes out on a grid (x step 220, y step 140, 6 per row).
- `DELETE /api/discovery/hosts/{id}` -> 204.

## Acceptance criteria
1. `ruff check`, `ruff format --check`, `pytest` pass; migration up/down round-trips (extend test_migrations).
2. `expand_cidr("10.0.0.0/30", 1024)` returns 2 hosts; `/16` with max 1024 raises; IPv6 raises.
3. nmap XML parser tested against a fixture string (2 hosts, one with MAC/vendor and port 22 open).
4. `scan_python` test: start a local `asyncio.start_server` on 127.0.0.1 random port, scan `127.0.0.1/32`
   with that port -> one hit with that open port; progress callback reaches 1.0.
5. API test with scanner monkeypatched: POST scan -> job reaches `done`, hosts pending; re-scan does not duplicate
   pending rows; accept creates node on canvas with correct fields; accept twice -> 409; ignore and bulk work.
6. Bad CIDR, >max hosts, bad ports -> 422. Cancel of finished job -> 409.
7. All endpoints appear in `/openapi.json` under tag `discovery`. No frontend changes.
