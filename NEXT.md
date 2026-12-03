# Node agent core (34c1)

Goal: a working `gridhaven-agent` in `agent/` that enrols with the main station and posts metrics every
interval. Runtime: Node 22 built-ins only (no runtime deps). Dev deps allowed: typescript, vitest, esbuild,
eslint, @types/node. Out of scope (34c2): offline buffer, backoff, signals, doctor. Do not touch backend.

## Files
- `agent/package.json`: name `gridhaven-agent`, version `0.1.0`, `"type":"module"`, `"engines":{"node":">=22"}`,
  `bin: {"gridhaven-agent":"dist/gridhaven-agent.mjs"}`, scripts `lint`, `typecheck` (tsc --noEmit),
  `test` (vitest run), `build` (esbuild src/cli.ts --bundle --platform=node --target=node22 --format=esm
  --banner:js="#!/usr/bin/env node" --outfile=dist/gridhaven-agent.mjs). `dependencies` must be empty/absent.
- `agent/tsconfig.json` (strict, NodeNext), `agent/eslint.config.js`, `agent/.gitignore` (dist, node_modules).
- `agent/src/version.ts`: `export const VERSION` read from package.json at build (esbuild `--define` or import).
- `agent/src/config.ts`: `loadConfig(argv, env, readFile): Config`. Precedence flags > env > env file.
  Env file: `--env-file` path, else `/etc/gridhaven-agent.env`, else `./.env`; parse `KEY=value`, `#` comments,
  single/double quotes. Keys: `GRIDHAVEN_URL` (required, http/https, trailing slash stripped),
  `GRIDHAVEN_AGENT_TOKEN` (`gha_`), `GRIDHAVEN_ENROLMENT_KEY` (`ghk_`), `AGENT_NAME`, `AGENT_TAGS` (comma),
  `GRIDHAVEN_INTERVAL` (s, default 30, clamp 10..3600), `GRIDHAVEN_STATE_DIR` (default `/var/lib/gridhaven-agent`).
  Flags: `--url --token --key --name --tags --interval --state-dir --env-file --once`. Need token or key,
  else throw `ConfigError` with a clear message. Never log token/key values.
- `agent/src/state.ts`: `loadState/saveState(dir)` JSON `state.json` `{agent_uid, token?, node_id?}`, file mode
  0600, dir 0700, atomic write (tmp + rename). `agent_uid` = `crypto.randomUUID()` on first run.
  `machineId(readFile)`: sha256 hex of `/etc/machine-id` (fallback `/var/lib/dbus/machine-id`), else null.
- `agent/src/collect.ts`: pure parsers + a `collect(prev)` that reads files:
  `parseCpu(/proc/stat)` -> totals; `cpuPct(prev, cur)`; `parseLoad(/proc/loadavg)`;
  `parseMem(/proc/meminfo)` -> mem_pct (MemTotal-MemAvailable) and swap_pct (0 when no swap);
  `parseUptime(/proc/uptime)`; `parseNetDev(/proc/net/dev)` summing all ifaces except `lo`, `rateBps(prev,cur,dt)`
  (counter wrap -> 0); `parseMounts(/proc/mounts)` keeping real fs (ext4, xfs, btrfs, zfs, vfat, f2fs), dedupe
  device, max 64; disk sizes via `fs.statfs`. First sample: cpu_pct/net rates 0. All values >= 0.
- `agent/src/client.ts`: `Client(url, fetch)` with `enroll(token, body)` -> `POST /api/agent/enroll`,
  `enrollKey(key, body)` -> `POST /api/agent/enroll-key`, `report(token, body)` -> `POST /api/agent/report`.
  Bearer auth, JSON, `User-Agent: gridhaven-agent/<VERSION>`, 10 s timeout via AbortSignal.timeout.
  Non-2xx throws `HttpError{status, detail}`.
- `agent/src/agent.ts`: `runAgent(cfg, deps)`; ensure enrolled (key path: if state has no token, enrol with key,
  save returned `token` and `agent_uid`; token path: enroll with cfg token, uid from state), then loop:
  collect, report, sleep `next_in_s`. `--once` = one report then exit 0. 401 -> exit 2 with message;
  409 "not enrolled" -> re-enrol once. Other errors: log one line and keep looping (no backoff yet).
- `agent/src/cli.ts`: entry; `--help`, `--version`; logs one line per event to stdout, no secrets.
- `agent/tests/*.test.ts` with fixtures in `agent/tests/fixtures/` (real-looking /proc samples).
- `ci/workflows/ci.yml`: new `agent` job (Node 22, working-directory agent, npm ci, lint, typecheck, test, build).
- `Makefile`: `agent-test`, `agent-build` targets. Root README: one line pointing to `agent/` (docs come in 34e).

## API shapes (existing backend, match exactly)
- enroll body: `{agent_uid, name?, hostname, os, kernel, version, interval_s, machine_id?, tags[]}`
  (uid `^[A-Za-z0-9-]{8,64}$`, machine_id `^[a-f0-9]{64}$`, key path requires machine_id) ->
  `{agent_id, node_id, interval_s, server_time}`; enroll-key adds `{agent_uid, token, cloned}` (201).
  os = `/etc/os-release` PRETTY_NAME or `os.type()`; kernel = `os.release()`; hostname = `os.hostname()`.
- report body: `{agent_uid, sent_at (ISO), version, uptime_s:int, cpu_pct, load1, mem_pct, swap_pct,
  disks:[{mount, used_bytes, total_bytes}], net_rx_bps, net_tx_bps, public_ip:null}` -> 202 `{next_in_s}`.
  Keep body under 64 KiB.

## Acceptance criteria
1. In `agent/`: `npm ci && npm run lint && npm run typecheck && npm test && npm run build` all exit 0;
   `package.json` has no `dependencies`; built file starts with `#!/usr/bin/env node`.
2. Vitest covers: env file parsing + precedence + missing-credential error; each /proc parser on fixtures;
   cpuPct and rateBps incl. counter wrap; mount filtering/dedupe; state file mode 0600 and atomic write;
   machineId hash format; client sends Bearer + JSON and maps non-2xx to HttpError (mock fetch);
   key enrolment saves token and uid then reports with the token; 409 triggers exactly one re-enrol.
3. No test or log output contains a `gha_`/`ghk_` secret (assert on captured logs).
4. Manual smoke: with backend running and a token from Settings > Agents,
   `node dist/gridhaven-agent.mjs --url http://127.0.0.1:8000 --token gha_... --state-dir /tmp/gha --once`
   exits 0 and the agent's node shows metrics in the drawer.
5. Backend ruff/pytest and frontend checks unchanged and green; CI YAML valid.
