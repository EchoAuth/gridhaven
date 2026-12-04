# Node agent

The Gridhaven node agent is a small Node program that runs on a host and reports its health to the
main station. Each agent appears as a node on the canvas, with a heartbeat check, 24 h trends in the
node drawer and a row in Health under "Remote hosts". It needs Node 22 or newer, or Docker.

The agent only makes outbound HTTPS or HTTP requests to your station. It opens no port.

## What it collects

Every interval (30 s by default) the agent reports:

- Uptime, CPU use, 1 minute load average, memory and swap use.
- Disk use for each real mount (ext4, xfs, btrfs, zfs, vfat, f2fs), at most 64.
- Network receive and transmit rates, summed over all interfaces except `lo`.
- Host name, OS name, kernel and agent version, sent when it enrols.

Optional collectors, each off until you configure it:

- Docker containers (`GRIDHAVEN_DOCKER`), at most 200.
- systemd unit states (`GRIDHAVEN_UNITS`).
- TLS certificate expiry for hosts you list (`GRIDHAVEN_TLS_HOSTS`).
- TCP and HTTP checks probed from the agent's network (`GRIDHAVEN_CHECKS`).
- Pending package updates, apt or dnf (`GRIDHAVEN_UPDATES`, on by default, every 6 h).

## Hardware inventory

The agent always reads the installed hardware from local files (no root, no config flag) and
sends it on the first report and then every 6 h:

- CPU model, physical cores and threads from `/proc/cpuinfo`.
- Installed RAM from `/proc/meminfo`, rounded to 0.5 GB.
- Disks from `/sys/block` (loop, ram, zram, device-mapper, md, optical and nbd devices skipped),
  with the kind guessed as NVMe, eMMC, HDD or SATA SSD. At most 64.
- Physical network cards from `/sys/class/net` (bridges, veth, docker and tunnels skipped) with
  MAC and link speed. At most 64.

The server stores these as installed specs with source `agent`. Manual values always win: a field
you set by hand is never overwritten and manual disk and NIC rows are kept. The agent replaces only
its own disk and NIC rows on each send. RAM slots are not read (that needs root `dmidecode`). With
`GRIDHAVEN_HOST_ROOT` set, the files are read under that root.

## Install

Create the agent in Settings, under "Agents" with Add agent. The token, the install one-liner and an
env file are shown once.

### One-liner (systemd hosts)

```sh
curl -fsSL https://gridhaven.example/agent/install.sh | sh -s -- --url https://gridhaven.example --token gha_... --name vps-1
```

The installer downloads the bundle from your station, checks its sha256, writes
`/etc/gridhaven-agent.env` and starts a hardened `gridhaven-agent.service` that runs as its own
user. Run it again without `--token` to upgrade and keep the settings. Options: `--url`,
`--token` or `--key`, `--name`, `--tags`, `--interval`, `--no-systemd`.

### npx

```sh
npx gridhaven-agent doctor --url https://gridhaven.example --token gha_...
npx gridhaven-agent --url https://gridhaven.example --token gha_... --name vps-1
```

### Docker and Compose

The image is published to GHCR for `linux/amd64` and `linux/arm64`. To report the host rather than
the container, it reads the host's `/proc` and disks through read-only mounts and
`GRIDHAVEN_HOST_ROOT=/host`:

```sh
docker run -d --name gridhaven-agent --restart unless-stopped \
  --pid host --network host \
  -v /proc:/host/proc:ro -v /:/host:ro,rslave -v /etc/machine-id:/host/etc/machine-id:ro \
  -v gridhaven-agent-state:/var/lib/gridhaven-agent \
  -e GRIDHAVEN_URL=https://gridhaven.example -e GRIDHAVEN_AGENT_TOKEN=gha_... -e AGENT_NAME=vps-1 \
  ghcr.io/OWNER/gridhaven-agent:latest
```

Or use [examples/agent-compose.yml](../examples/agent-compose.yml) with
[examples/agent.env.example](../examples/agent.env.example) copied to `agent.env`. Replace `OWNER`
with the GitHub owner that publishes the image.

Notes for the container:

- It runs as uid 10002. The state volume must stay writable by that user.
- systemd units and package updates describe the container, not the host: leave `GRIDHAVEN_UNITS`
  empty and set `GRIDHAVEN_UPDATES=0`.
- Mount paths in reports are host paths, without the `/host` prefix.

### Manual bundle

Download `gridhaven-agent.mjs` and its `.sha256` from `https://gridhaven.example/agent/`, check the
checksum, and run it with `node gridhaven-agent.mjs --env-file /etc/gridhaven-agent.env`. The
bundle has no dependencies. Build it yourself with `cd agent && npm ci && npm run build`.

## Configuration

Every setting is a flag, an environment variable, or a line in an env file. The order of precedence
is flag, then environment, then env file. Without `--env-file` the agent reads
`/etc/gridhaven-agent.env`, then `./.env`.

| Flag | Variable | Default | Meaning |
| --- | --- | --- | --- |
| `--url` | `GRIDHAVEN_URL` | required | Main station URL, `http://` or `https://`. |
| `--token` | `GRIDHAVEN_AGENT_TOKEN` | | Per-host token, starts with `gha_`. |
| `--key` | `GRIDHAVEN_ENROLMENT_KEY` | | Fleet enrolment key, starts with `ghk_`. One of token or key is required. |
| `--name` | `AGENT_NAME` | host name | Node name. |
| `--tags` | `AGENT_TAGS` | empty | Comma separated tags. |
| `--interval` | `GRIDHAVEN_INTERVAL` | `30` | Seconds between reports, clamped to 10-3600. The station can adjust it. |
| `--state-dir` | `GRIDHAVEN_STATE_DIR` | `/var/lib/gridhaven-agent` | Where `state.json` and the offline buffer live. |
| `--host-root` | `GRIDHAVEN_HOST_ROOT` | empty | Read `<root>/proc/...` and disks under `<root>`. Set to `/host` in Docker. |
| `--units` | `GRIDHAVEN_UNITS` | empty | systemd units to report. A bare name gets `.service`. |
| `--tls-hosts` | `GRIDHAVEN_TLS_HOSTS` | empty | `host` or `host:port` entries, port 443 by default, at most 50. |
| `--checks` | `GRIDHAVEN_CHECKS` | empty | Remote checks, see below. At most 20. |
| | `GRIDHAVEN_DOCKER` | off | `1` or `true` reports Docker containers. |
| | `GRIDHAVEN_DOCKER_SOCKET` | `/var/run/docker.sock` | Docker socket path. |
| | `GRIDHAVEN_UPDATES` | on | `0` turns pending-update checks off. |
| | `GRIDHAVEN_UPDATES_EVERY` | `21600` | Seconds between update checks, at least 600. |
| `--self-update` | `GRIDHAVEN_SELF_UPDATE` | off | `1`, `true` or `yes` lets the agent replace its own bundle, see Self-update. |
| `--env-file` | | see above | Env file to read. |
| `--once` | | | Report once and exit. |

Lists are comma separated, for example `GRIDHAVEN_UNITS=nginx,sshd.service,backup.timer` and
`GRIDHAVEN_TLS_HOSTS=example.com,intranet.example:8443`.

### Remote checks

`GRIDHAVEN_CHECKS` is a list of entries separated by `;`. An entry is `tcp://host:port`, or an
`http://` or `https://` URL followed by optional `|status=NNN` and `|keyword=TEXT` options:

```sh
GRIDHAVEN_CHECKS="tcp://db.internal:5432;https://app.example/health;https://app.example/|status=200|keyword=Sign in"
```

`status` is the expected HTTP status (100-599). `keyword` must appear in the first 64 KiB of the
body. An entry that does not parse stops the agent with a config error, so typos show at start.

## Tokens and enrolment keys

- A token (`gha_`) belongs to one host. Create it under Agents, then Add agent. It can be rotated or
  revoked without touching other hosts.
- An enrolment key (`ghk_`) is for fleets. Hosts present the key once, the station issues each one
  its own `gha_` token, and the agent stores it in `state.json`. The key needs a readable
  `/etc/machine-id` so the same host does not enrol twice. After that first run the key is not
  needed.

## Bulk install

Settings, Agents, Add agent has two tabs for many hosts. Both create one reusable `ghk_` enrolment key that
expires in 24 hours and put it into generated text.

- **Many hosts (SSH).** List one host per line as `host`, `user@host` or `host name`. Blank lines and `#`
  comments are ignored, duplicates are dropped and the limit is 500 hosts. The default name is the host up to its
  first dot. The key is limited to as many uses as there are hosts. The result is a POSIX `sh` script that runs
  `ssh -o BatchMode=yes` to each host, installs the agent with `sudo`, then prints `ok N, failed M` with the
  failed hosts and exits 1 if any failed. A per-line user wins over the SSH user field.
- **Ansible.** A playbook for the `gridhaven_agents` group. It downloads the installer and runs it with
  `creates: /etc/gridhaven-agent.env` and `no_log: true`, so re-runs skip enrolled hosts. The key has no use
  limit. Keep it in ansible-vault rather than in plain text.

The key is shown once. Gridhaven only generates the text: it never runs SSH or Ansible, and nothing runs
server-side. Run the script or playbook from a machine that has access to your hosts.

## Offline buffer and backoff

When the station is unreachable the agent keeps reports in `buffer.jsonl` in the state directory,
up to 2880 reports or 2 MiB, and sends them as a backlog when the connection returns. Retries use
exponential backoff with full jitter, from 5 s up to 5 minutes, and honour `Retry-After`. On
SIGTERM the agent finishes the request in flight, saves its state and exits 0.

## Metric retention

The station keeps raw samples for `GRIDHAVEN_AGENT_METRICS_RAW_HOURS` (48). Every 5 minutes it
rolls complete 5 min and 1 h buckets up into avg and max values, and the hourly cleanup then
deletes raw samples that are rolled up and older than the raw window (the newest sample per agent
always stays). 5 min rollups live for `GRIDHAVEN_AGENT_METRICS_5M_DAYS` (7) and hourly rollups
for `GRIDHAVEN_AGENT_METRICS_DAYS` (30). `GET /api/nodes/{node_id}/agent?range=1h|24h|7d|30d`
reads the tier that fits the range.

## Versions and the Outdated badge

The server announces the newest agent version in every report response (`latest_version`). It reads it from `GRIDHAVEN_AGENT_LATEST_VERSION`, else from `version.json` in the agent dist directory (written by `npm run build` in `agent/`, holding the version and the bundle's sha256), else it announces nothing. An agent is outdated when its reported `major.minor.patch` is numerically lower than the latest: a leading `v` is ignored, `-prerelease` and `+build` suffixes are ignored (so `0.2.0-rc1` is not outdated against `0.2.0`), and anything unparsable is never outdated. Fleet and Settings > Agents show an "Outdated" chip on those agents. Agents can update themselves when you opt in, see below.

## Self-update

An agent started with `GRIDHAVEN_SELF_UPDATE=1` (or `--self-update`) tells the server so in each report. When it is outdated and the server has the bundle and its sha256 in the dist directory, the response carries an `update` offer (`version`, `url`, `sha256`). The agent downloads the bundle (20 MB at most, no credentials sent), checks the sha256, writes a temporary file beside the bundle, fsyncs it and renames it over the bundle. On a checksum mismatch or any file error it keeps the old bundle, records a `self-update` error and does not retry that version until it restarts. After a successful swap it logs `updated to <version>, restarting` and exits with code 75. Under systemd, `Restart=on-failure` counts that as a failure and starts the new version.

Self-update is skipped under npx and in Docker (the image sets `GRIDHAVEN_IN_DOCKER=1`), and when the running file is not a `.mjs` bundle; the agent logs why once. In Docker, update the image instead. The one-liner installer takes `--self-update`: it writes `GRIDHAVEN_SELF_UPDATE=1` to the env file, gives the service user ownership of the install folder and bundle, and adds the folder to the unit's `ReadWritePaths`. Without the flag nothing changes.

### Staged rollout

The server offers the update only to a share of agents. Each agent has a fixed bucket from 0 to 99 derived from its `agent_uid`, and gets the offer when its bucket is below the rollout percentage. Raising the percentage widens the same set of agents, nobody is reshuffled. The default is `GRIDHAVEN_AGENT_ROLLOUT_PCT` (100); set it in Settings > Agents to override it. `0` pauses updates for everyone. Outdated chips do not depend on the rollout.

## Large fleets

On the Map, a collapsed zone holding agent nodes shows `online/total online` (plus `N offline` when any are down), and a zone with more than 12 agent nodes starts collapsed the first time this browser opens the canvas.

The station jitters the `next_in_s` it returns to each agent by `GRIDHAVEN_AGENT_JITTER_PCT`
(10% by default, at most 50%), so agents drift apart instead of reporting together. A global
limit (`GRIDHAVEN_AGENT_INGEST_PER_S` and `GRIDHAVEN_AGENT_INGEST_BURST`) caps all reports; over it
the station answers 429 `Server busy` with `Retry-After`, which the agent honours. A host is marked
down only after three missed intervals, so jitter never flips a healthy agent.

## Load testing

`scripts/loadtest-agents.py` enrols simulated agents and reports as each of them, then prints one
JSON line with the request counts, error rate and p50, p95 and max latency. It exits 1 when p95
or the error rate is over its limit.

```sh
python scripts/loadtest-agents.py --url http://127.0.0.1:8080 --password "$GRIDHAVEN_LOADTEST_PASSWORD" \
  --agents 100 --reports 10 --p95-ms 500
```

Run it against a test station, not production: it creates one agent token per simulated agent.
Samples are written in batches, so a metric shows up within one flush tick
(`GRIDHAVEN_AGENT_METRIC_FLUSH_MS`, 1 s by default); the Health page and the API flush first, so
they never lag behind.

## doctor

```sh
gridhaven-agent doctor [options]
```

Takes the same options as the agent and checks the config, the URL scheme, whether the station is
reachable, the clock skew against the station, and that the state directory is writable. It prints
one `ok`, `warn` or `fail` line for each and exits 1 if any fails.

## Security notes

- The agent sends metrics only. It cannot run commands on the host and accepts no inbound
  connections.
- A token can only report for its own agent. Revoke it in Settings and the host stops being
  accepted.
- Use `https://` to the station. `doctor` warns when the URL is plain http and not on localhost.
- Store the token in an env file readable only by the agent user (the installer writes mode 600),
  not on a command line that other users can see in `ps`. `state.json` is also mode 600.
- In Docker, every host mount is read-only. The Docker socket mount in the example is commented
  out: access to the socket is close to root on the host, so enable it only if you want container
  reporting.
- The systemd unit runs as an unprivileged user with `NoNewPrivileges`, `ProtectSystem=strict`
  and the other hardening options.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `config error: GRIDHAVEN_URL is required` | The env file was not found. Pass `--env-file` or set the variable. |
| `no credentials` | Set `GRIDHAVEN_AGENT_TOKEN` or `GRIDHAVEN_ENROLMENT_KEY`. |
| `HTTP 401` on enrol | The token was revoked or mistyped. Create or rotate it in Settings. |
| `HTTP 409: no canvas` | The station has no canvas to place the node on. Create one first. |
| Agent shows offline | Run `doctor` on the host. Look at `journalctl -u gridhaven-agent` or `docker logs gridhaven-agent`. |
| Clock warning in `doctor` | Fix NTP on the host. A large skew makes backlog timestamps wrong. |
| Container shows its own memory or disks | `GRIDHAVEN_HOST_ROOT` is unset or `/proc` and `/` are not mounted at `/host`. |
| No Docker containers | `GRIDHAVEN_DOCKER=1`, the socket mounted, and the agent user allowed to read it. |

## Uninstall

systemd host:

```sh
curl -fsSL https://gridhaven.example/agent/install.sh | sh -s -- uninstall
```

This removes the service and the bundle and keeps the env file and state. To purge them too:
`rm -rf /etc/gridhaven-agent.env /var/lib/gridhaven-agent && userdel gridhaven-agent`.

Docker: `docker rm -f gridhaven-agent && docker volume rm gridhaven-agent-state`.

Then delete the agent in Settings, under Agents.
