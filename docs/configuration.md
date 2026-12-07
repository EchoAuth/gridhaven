# Configuration

Gridhaven reads its settings from environment variables. Defaults suit a trial run; set at least
`GRIDHAVEN_SECRET_KEY` for anything else.

## Variables

| Variable | Default | Description |
| --- | --- | --- |
| `GRIDHAVEN_APP_NAME` | `Gridhaven` | Name shown in the UI. |
| `GRIDHAVEN_PORT` | `8080` | HTTP port the server listens on. |
| `GRIDHAVEN_DATA_DIR` | `./data` | Directory holding the SQLite database. `/data` in the Docker image. |
| `GRIDHAVEN_SECRET_KEY` | none, required | Secret used to sign sessions. Generate one with `openssl rand -hex 32`. |
| `CF_TUNNEL_TOKEN` | empty | Cloudflare tunnel token. Only used to tell whether a tunnel is configured; never returned by the API. |
| `GRIDHAVEN_TUNNEL_METRICS_URL` | empty | cloudflared metrics address, for example `http://cloudflared:2000`. Empty means the Tunnel card cannot read state. |
| `GRIDHAVEN_TUNNEL_TIMEOUT_S` | `2.0` | Seconds to wait for the metrics endpoint. |
| `GRIDHAVEN_STATIC_DIR` | unset | Directory of built frontend files to serve. Set by the Docker image and installer. |
| `GRIDHAVEN_AGENT_DIST_DIR` | `<repo>/agent/dist` | Directory holding `gridhaven-agent.mjs`, its `.sha256` and `install.sh`, served under `/agent/`. Set by the Docker image and installer. |
| `GRIDHAVEN_DATABASE_URL` | unset | Full SQLAlchemy URL. When unset, SQLite at `<data dir>/gridhaven.db` is used. |
| `GRIDHAVEN_SEED_DEMO` | `false` | Fill an empty database with a demo canvas at startup. `.env.example` sets it to `true`. |
| `GRIDHAVEN_CHECKS_ENABLED` | `true` | Run the background health check scheduler. |
| `GRIDHAVEN_CHECK_RETENTION_DAYS` | `14` | Days of check results to keep. |
| `GRIDHAVEN_OBSERVATION_TTL_HOURS` | `24` | Hours before LLDP, CDP, MAC, ARP and SNMP port observations expire. Manual entries never do. |
| `GRIDHAVEN_SNMP_ENABLED` | `true` | Poll devices that have SNMP configured, read-only. Runs inside the scheduler, so it also needs `GRIDHAVEN_CHECKS_ENABLED`. Set `false` to stop background polling; the manual test and poll calls still work. |
| `GRIDHAVEN_ALERTS_ENABLED` | `true` | Master switch for sending alert messages. Alerts are still recorded when off; pending messages wait. Runs inside the scheduler, so it also needs `GRIDHAVEN_CHECKS_ENABLED`. |
| `GRIDHAVEN_ALERT_FOLD_GRACE_S` | `30` | Seconds a new alert waits before its first message, so dependent services can fold under a root cause. |
| `GRIDHAVEN_ALERT_MAX_ATTEMPTS` | `6` | Send attempts per message before it is marked failed. Retries back off from 30 seconds, doubling each time. |
| `GRIDHAVEN_TIMEZONE` | `UTC` | IANA timezone that per-check quiet hours are read in, for example `Europe/Berlin`. |
| `GRIDHAVEN_CHECK_TICK_S` | `1.0` | Seconds between scheduler passes over due checks. |
| `GRIDHAVEN_AGENT_METRICS_RAW_HOURS` | `48` | Hours of raw agent metric samples to keep. Older samples are rolled up into 5 min and 1 h buckets (avg and max) and then deleted, except the newest sample per agent. |
| `GRIDHAVEN_AGENT_METRICS_5M_DAYS` | `7` | Days of 5 min agent metric rollups to keep. |
| `GRIDHAVEN_AGENT_METRICS_DAYS` | `30` | Days of 1 h agent metric rollups to keep (and how far back a replayed backlog may reach). |
| `GRIDHAVEN_AGENT_RATE_PER_MIN` | `12` | Reports one agent token may send per minute; more get 429 with `Retry-After`. |
| `GRIDHAVEN_AGENT_INGEST_PER_S` | `50` | Reports per second the station accepts across all agent tokens; more get 429 `Server busy` with `Retry-After`. `0` means unlimited. |
| `GRIDHAVEN_AGENT_INGEST_BURST` | `100` | Reports the global limit lets through in a burst before it starts refusing. |
| `GRIDHAVEN_AGENT_LATEST_VERSION` | unset | The newest agent version to announce, as `major.minor.patch`. Beats `<dist>/version.json`; the checksum is only announced when `version.json` names the same version. Unset and no `version.json` means no version is announced and no agent is outdated. |
| `GRIDHAVEN_AGENT_ROLLOUT_PCT` | `100` | Percent of agents offered a self-update, chosen by a fixed bucket from each agent's uid. Clamped to 0..100; `0` pauses updates. Settings > Agents can override it. |
| `GRIDHAVEN_AGENT_JITTER_PCT` | `10` | Percent by which the `next_in_s` returned to each agent is randomly spread, so a large fleet does not report in lockstep. Clamped to 0..50; `0` turns it off. |
| `GRIDHAVEN_AGENT_METRIC_FLUSH_MS` | `1000` | Milliseconds between bulk writes of buffered agent metric samples. Reports are held in memory and inserted together; readers flush first, and the buffer is flushed on shutdown. `0` writes each sample inside the report request. |
| `GRIDHAVEN_AGENT_METRIC_BATCH_MAX` | `500` | Buffered samples that trigger an immediate bulk write before the timer fires. |
| `GRIDHAVEN_SCAN_MAX_HOSTS` | `1024` | Largest number of addresses a single network scan may cover. |
| `GRIDHAVEN_SCAN_PREFER_NMAP` | `true` | Use nmap for scans when it is installed. |
| `GRIDHAVEN_SESSION_DAYS` | `14` | Days a login session stays valid. |
| `GRIDHAVEN_COOKIE_SECURE` | `false` | Send the session cookie over HTTPS only. Set `true` behind HTTPS or a tunnel. |
| `GRIDHAVEN_LOGIN_MAX_FAILURES` | `5` | Failed logins one address may make within the window before it gets 429. A username may fail four times as often. `0` turns the limit off. |
| `GRIDHAVEN_LOGIN_WINDOW_S` | `300` | Length of that window in seconds. The counters live in memory and reset on restart. |
| `GRIDHAVEN_SETUP_TOKEN` | empty | When set, the first-run admin setup needs this token. Leave empty for the open setup form. |
| `GRIDHAVEN_FLOOR_PLAN_MAX_BYTES` | `10485760` | Largest accepted floor plan image upload in bytes (10 MiB). Larger uploads are rejected with 413. |
| `GRIDHAVEN_MEDIA_MAX_BYTES` | `20971520` | Largest accepted device photo or PDF manual upload in bytes (20 MiB). Larger uploads are rejected with 413. |
| `GRIDHAVEN_LOG_MAX_ROWS_PER_NODE` | `50000` | Most log rows kept per node. The oldest rows are pruned past this. |
| `GRIDHAVEN_LOG_RETENTION_DAYS` | `30` | Days a log row is kept before it is pruned. |
| `GRIDHAVEN_CONFIG_MAX_BYTES` | `1048576` | Largest accepted config upload in bytes (1 MiB). Larger uploads are rejected with 413. |
| `COMPOSE_PROFILES` | empty | Docker Compose profiles to enable. Use `tunnel` to start cloudflared. |
| `GRIDHAVEN_IMAGE_OWNER` | `echoauth` | Registry owner of the image that compose pulls. |
| `GRIDHAVEN_VERSION` | `latest` | Image tag for compose, and the release the installer fetches. |

## Installer variables

These apply to `scripts/install.sh` only. Each flag overrides its variable.

| Variable | Flag | Description |
| --- | --- | --- |
| `GRIDHAVEN_VERSION` | `--version X` | Release to install. Default `latest`. |
| `GRIDHAVEN_TARBALL` | `--tarball PATH\|URL` | Use this release tarball instead of downloading. |
| `GRIDHAVEN_PORT` | `--port N` | HTTP port. Default `8080`. |
| `CF_TUNNEL_TOKEN` | `--tunnel-token T` | Adds `cloudflared.service`. |
| `GRIDHAVEN_PREFIX` | `--prefix DIR` | Install prefix. Default `/opt/gridhaven`. |
| `GRIDHAVEN_PYTHON` | none | Interpreter used to build the virtual environment. |
| `GRIDHAVEN_OS_RELEASE` | none | Path of the os-release file to read. Meant for tests. |
| none | `--purge` | With `uninstall`, also delete data and `/etc/gridhaven`. |
| none | `--no-systemd` | Skip systemctl, useradd, apt and the root check. |

The installer commands are `install` (default), `update`, `uninstall`, `print-unit` and `print-env`.

## Where `.env` lives

- Docker: a `.env` file in the repository root, next to `docker-compose.yml`. Start from
  `.env.example`.
- Installer: `/etc/gridhaven/gridhaven.env` (and `cloudflared.env` for the tunnel token). With a
  custom `--prefix`, the files live in `<prefix>/etc` instead. Restart the service after editing:
  `systemctl restart gridhaven`.

## Data and backups

Everything Gridhaven stores is in one SQLite file, `gridhaven.db`, inside the data directory. Docker
keeps it in the `data` volume mounted at `/data`. To back up, stop the app, copy `gridhaven.db`, and
start the app again. Restore by putting the file back while the app is stopped.

## Command line

The `gridhaven` command ships with the app. In Docker, run it with `docker compose exec app gridhaven ...`.

- `gridhaven migrate` applies database migrations up to the latest version.
- `gridhaven seed-demo` migrates, then fills an empty database with a demo canvas.
- `gridhaven reset-admin` sets a new admin password, or creates the admin when none exists. Options:
  `--username NAME`, `--password-stdin` to read the password from standard input, and
  `--revoke-tokens` to revoke every API token.

## Alert targets

Alert targets are managed through the API, not environment variables. Config is stored plain and each secret is encrypted with `GRIDHAVEN_SECRET_KEY`, so changing that key makes stored secrets unreadable.

| Kind | Config (required / optional) | Secret | Sends |
|---|---|---|---|
| `log` | none | none | writes to the server log |
| `webhook` | none | `url` (http or https) | POST JSON event |
| `discord` | - / `username` | `url` (https) | POST `{content, username?}` |
| `slack` | - | `url` (https) | POST `{text}` |
| `telegram` | `chat_id` | `token` | Bot API `sendMessage` |
| `ntfy` | `topic` / `server` (default `https://ntfy.sh`), `priority` 1-5 | `token` optional (Bearer) | POST text to `{server}/{topic}` |
| `gotify` | `server` / `priority` 0-10 | `token` (`X-Gotify-Key`) | POST `{server}/message` |
| `smtp` | `host`, `port`, `from_addr`, `to_addrs` (1-10 emails) / `username`, `tls` (`starttls` default, `ssl`, `none`) | `password` optional | mail via SMTP, login only with a password |

SMTP and ntfy/Gotify servers are called from the Gridhaven host, so they must be reachable from it. Every send has a 10 second timeout.

## Node agent

Set in `/etc/gridhaven-agent.env`, the environment, or the matching flag.

| Variable | Default | Meaning |
| --- | --- | --- |
| `GRIDHAVEN_CHECKS` | none | Remote service checks the agent probes from its own node and reports (flag `--checks`). Entries are separated by `;`, at most 20. `tcp://host:port` (host may be `[v6]`) and `http(s)://url`, which accepts the suffixes `\|status=NNN` (100-599) and `\|keyword=text` (1-255 characters). Each probe times out after 5 s; an HTTP check is up on a 200-399 status (or exactly `status`) and, with `keyword`, when the first 64 KiB of the body contain it. Redirects are not followed. An invalid entry stops the agent at start. |

Examples:

```
GRIDHAVEN_CHECKS=tcp://db.internal:5432;tcp://[::1]:6379
GRIDHAVEN_CHECKS=https://app.example.com/health|status=200|keyword=ok;tcp://10.0.0.5:22
```

The server turns each entry into a check on the agent's node, with history and alerts. Removing an entry removes its check on the next report.
