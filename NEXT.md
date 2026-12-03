# Agent extra collectors, agent side (34d1)

## Goal
The node agent (`agent/`, TypeScript, Node 22 built-ins only, zero runtime deps) collects Docker containers,
systemd units, pending package updates and TLS cert expiry, and sends them as optional fields in each report.
Agent-only milestone: no backend change (ReportIn already has `extra="ignore"`; storage comes in 34d2).

## Files
- Create `agent/src/extras/docker.ts`, `systemd.ts`, `updates.ts`, `tls.ts`, `index.ts`.
- Change `agent/src/config.ts` (new options), `agent/src/agent.ts` (call extras, add to body; NOT to the
  offline buffer/backlog), `agent/src/client.ts` (ReportBody type), `agent/src/doctor.ts` (one line per enabled extra).
- Tests: `agent/tests/extras.docker.test.ts`, `extras.systemd.test.ts`, `extras.updates.test.ts`,
  `extras.tls.test.ts`, extend `config.test.ts` and `agent.test.ts`. Fixtures in `agent/tests/fixtures/`:
  `docker_containers.json`, `systemctl_show.txt`, `apt_simulate.txt`, `dnf_check_update.txt`,
  `tls_cert.pem` + `tls_key.pem` (self-signed, test-only, CN=localhost, generated once with openssl).
- Rebuild `agent/dist/gridhaven-agent.mjs`.

## Config (env, env file, flags)
- `GRIDHAVEN_DOCKER=1` enables Docker (default off); `GRIDHAVEN_DOCKER_SOCKET` default `/var/run/docker.sock`.
- `GRIDHAVEN_UNITS` / `--units` comma list, e.g. `nginx.service,sshd` (no suffix -> append `.service`); empty = off. Max 100.
- `GRIDHAVEN_UPDATES` default `1`; `0` disables. `GRIDHAVEN_UPDATES_EVERY` seconds, default 21600, min 600.
- `GRIDHAVEN_TLS_HOSTS` / `--tls-hosts` comma list `host` or `host:port` (default port 443). Max 50. Checked at
  most every 3600 s (cached between reports). Invalid entries -> ConfigError naming the entry.
- Config gains `docker: {socket} | null`, `units: string[]`, `updates: {everyS} | null`, `tlsHosts: {host,port}[]`.

## Report fields (all optional; omit key when the collector is disabled)
```ts
containers?: { name: string; image: string; state: string; health: "healthy"|"unhealthy"|"starting"|"none"; status: string }[] // max 200
units?: { name: string; active: string; sub: string }[]            // active e.g. active|inactive|failed
updates?: { manager: "apt"|"dnf"|"none"; checked_at: string; items: { package: string; current_version: string; new_version: string; security: boolean }[] } // max 500 items
certs?: { host: string; port: number; expires_at: string|null; days_left: number|null; issuer: string; subject: string; error?: string }[]
```

## Implementation rules
- Docker: `http.request({ socketPath, method: "GET", path: "/containers/json?all=1" })`, 5 s timeout. GET only,
  never any other endpoint/method. `name` = first of `Names` without leading `/`; `health` parsed from `Status`
  `(healthy)`/`(unhealthy)`/`(health: starting)`, else `none`. Pure `parseContainers(json)` exported.
- systemd: `execFile("systemctl", ["show", ...units, "--property=Id,ActiveState,SubState", "--no-pager"])`,
  5 s timeout; pure `parseSystemctlShow(text)` splitting blank-line blocks. Unknown unit -> `active:"inactive", sub:"dead"` as systemd reports it.
- Updates: detect `apt-get` then `dnf` on PATH (via injected `which`); apt: `apt-get -s -o Debug::NoLocking=1 upgrade`,
  parse `Inst pkg [cur] (new repo...)`, `security` true when the repo text contains `-security`; dnf:
  `dnf -q check-update` (exit 100 = updates available, not an error), parse `name.arch version repo`, current_version "".
  Neither found -> `manager:"none", items:[]`. 120 s timeout. Cached; re-run only after `everyS`.
- TLS: `tls.connect({ host, port, servername: host, rejectUnauthorized: false })`, 10 s timeout, read
  `getPeerCertificate()`; pure `certInfo(peer, now)` -> expires_at ISO, days_left floor, issuer/subject CN.
  Failure -> entry with nulls and `error` (max 200 chars), not a thrown error.
- All shell calls go through an injectable `exec(cmd, args, {timeoutMs})` so tests never spawn processes.
- A failing extra calls `addError("<docker|systemd|updates|tls>", e)` and is omitted; metrics report still sent.
- Extras run concurrently with `Promise.allSettled`; total extra time bounded by the per-collector timeouts.
- Runs unprivileged: no sudo, no writes outside the state dir.

## Acceptance criteria
1. `cd agent && npm run lint && npm run typecheck && npm test && npm run build` all exit 0.
2. Parsers return the expected arrays for every fixture (exact deep-equal in tests), incl. a dnf fixture with exit 100.
3. TLS test starts a local `tls.createServer` with the fixture cert on port 0 and gets a non-null `days_left`;
   an unreachable port yields an entry with `error` set.
4. Docker test uses a local `http.createServer` listening on a unix socket in a tmp dir; asserts only
   `GET /containers/json?all=1` was requested.
5. agent.test: with all extras disabled the report body has none of the four keys; with fakes enabled it has all
   four; a throwing docker fake adds a `docker:` error and the report is still sent; extras never appear in backlog.
6. Updates collector called twice within `everyS` runs `exec` once (cache).
7. Config tests: defaults, `GRIDHAVEN_UPDATES=0`, units suffixing, bad `GRIDHAVEN_TLS_HOSTS` entry -> ConfigError.
8. `agent/package.json` still has no `dependencies` field; backend `pytest` stays green untouched.
