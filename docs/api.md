# API

Gridhaven's UI is a client of its own HTTP API, so everything the UI does you can script.

- Interactive docs: `/api/docs`
- OpenAPI schema: `/api/openapi.json`

All paths below are relative to your server, for example `http://localhost:8080`.

## Authentication

- Session cookie: set when you log in through the UI or `POST /api/auth/login`.
- API token: send `Authorization: Bearer <your-api-token>`. Create tokens in Settings > API tokens.
  The secret is shown once, when the token is created; store it then.
- Share key: a read-only key, sent as the `X-Share-Key` header or the `?share=` query parameter.
  It only works for GET requests on canvases, zones, nodes, links, checks, pages and events.

Health, meta and the auth routes are public. Everything else needs one of the three credentials.

## Errors

Errors are JSON with a `detail` field: `{"detail": "..."}`.

| Status | Meaning |
| --- | --- |
| 401 | Missing or invalid credentials. |
| 429 | Too many failed logins from one address. The `Retry-After` header says how many seconds to wait. |
| 403 | A share key was used for a write or for a route it may not read. |
| 404 | The object does not exist. |
| 409 | Conflict. A stale page revision returns `{"detail": "conflict", "current_rev": N}`; slug clashes also return 409. |
| 422 | The request body or parameters failed validation. |

## Endpoints

### system

- `GET /api/health` - liveness check.
- `GET /api/meta` - app name and version.
- `GET /api/system` - runtime info, including the tunnel state.

### auth

- `GET /api/auth/status` - whether an admin exists and whether you are logged in.
- `POST /api/auth/setup` - create the first admin account. When `GRIDHAVEN_SETUP_TOKEN` is set the body must carry it as `setup_token` (403 otherwise). `GET /api/auth/status` shows `setup_token_required`.
- `POST /api/auth/login` - log in and receive the session cookie. After `GRIDHAVEN_LOGIN_MAX_FAILURES` failed attempts within `GRIDHAVEN_LOGIN_WINDOW_S` seconds, further attempts get 429 until the window passes.
- `POST /api/auth/logout` - end the session. This also invalidates every other session of the admin, so a copied cookie stops working. Sign in again on your other browsers.
- `POST /api/auth/password` - change the admin password.

### canvases

- `GET /api/canvases` - list canvases.
- `POST /api/canvases` - create a canvas.
- `GET /api/canvases/{canvas_id}` - read one canvas.
- `PATCH /api/canvases/{canvas_id}` - update a canvas.
- `DELETE /api/canvases/{canvas_id}` - delete a canvas.
- `GET /api/canvases/{canvas_id}/layout` - read the full layout: zones, nodes and links.
- `PUT /api/canvases/{canvas_id}/layout` - replace the layout in one call.
- `GET /api/canvases/{canvas_id}/layout/export` - export the layout as a document.
- `POST /api/canvases/{canvas_id}/layout/import` - import a layout document.

### zones

- `GET /api/canvases/{canvas_id}/zones` - list zones on a canvas.
- `POST /api/canvases/{canvas_id}/zones` - create a zone.
- `GET /api/zones/{zone_id}` - read one zone.
- `PATCH /api/zones/{zone_id}` - update a zone.
- `DELETE /api/zones/{zone_id}` - delete a zone.

### nodes

- `GET /api/canvases/{canvas_id}/nodes` - list nodes on a canvas.
- `POST /api/canvases/{canvas_id}/nodes` - create a node.
- `GET /api/nodes/{node_id}` - read one node.
- `PATCH /api/nodes/{node_id}` - update a node.
- `DELETE /api/nodes/{node_id}` - delete a node.

### links

- `GET /api/canvases/{canvas_id}/links` - list links on a canvas.
- `POST /api/canvases/{canvas_id}/links` - create a link.
- `GET /api/links/{link_id}` - read one link.
- `PATCH /api/links/{link_id}` - update a link.
- `DELETE /api/links/{link_id}` - delete a link.

### checks

- `GET /api/nodes/{node_id}/checks` - list checks on a node.
- `POST /api/nodes/{node_id}/checks` - create a check (`icmp`, `tcp` or `http`).
- `GET /api/checks/{check_id}` - read one check.
- `PATCH /api/checks/{check_id}` - update a check.
- `DELETE /api/checks/{check_id}` - delete a check.
- Alerts are opt-in per check: `alert_enabled` (default false), `alert_threshold` (consecutive failures, 1 to 20, default 3), `alert_recovery` (default true), `alert_cooldown_s` (0 to 86400, default 900), `alert_quiet_start` and `alert_quiet_end` (`HH:MM`, both or neither) and `alert_target_ids` (null means every enabled target). 422 for an unknown target id.
- `POST /api/checks/{check_id}/run` - run a check now and return the result.
- `GET /api/checks/{check_id}/results` - list recent results.
- `GET /api/canvases/{canvas_id}/status` - current check state for every node on a canvas.
- `GET /api/canvases/{canvas_id}/neighbours/unresolved` - non-manual port observations on the canvas with no resolved neighbour but some remote identity (`chassis_id`, `name`, `ip` or `macs`), newest first: `{node_id, node_label, port_key, source, chassis_id, port_id, name, ip, macs, observed_at}`.
- `POST /api/canvases/{canvas_id}/neighbours/resolve` - re-runs neighbour resolution over those unresolved rows (call it after adding a device) and returns `{checked, resolved}`. Needs a real user; a share key gets 401/403.
- `GET /api/canvases/{canvas_id}/summary` - node counts by state, link count and the last finished scan.

### services

Share keys cannot read this route.

- `GET /api/services` - every check across all canvases, one row each: node, canvas, zone, last result, uptime (`h24`, `d7`, `d30` as `{pct, samples, coverage_s}`, unknown results excluded) and 24 hourly history buckets. Filters `canvas_id`, `state`, `kind`, `q` (substring of node name, IP or target); down rows first.

### node events and changes

- `GET /api/canvases/{canvas_id}/changes` - newest device events (created, down, up, IP changed, deleted); `limit` 1-100, default 20.

### Health items

Per-device hardware and software health: certificates, storage pools, PSUs, sensors, disks and containers. The state is `ok`, `warn`, `degraded` or `unknown` and is re-evaluated on every read, so a certificate counts down without any write. Not available to share keys. The liveness route `GET /api/health` is separate.

Each item has `id`, `node_id`, `kind` (`cert`, `pool`, `psu`, `sensor`, `disk`, `container`), `name`, `source` (`manual`, `check` or a plugin name), `data`, `state`, `detail` (a short sentence such as `expires in 12 days`), `observed_at`, `warn_override`, `crit_override` and `updated_at`. `data` by kind:

- `cert`: `{expires_at, issuer?, subject?}`. Degraded when expired or under 7 days left, warn under 30.
- `pool`: `{used_pct, status: online|degraded|faulted, last_scrub_at?}`. Degraded when not online or 90% used, warn at 80% or a scrub older than 35 days.
- `psu`: `{status: ok|failed|absent, watts?}`. Failed is degraded, absent is warn.
- `sensor`: `{type: temp|fan, value, unit}`. Temperature warns at 70 and degrades at 85; a fan at 0 is degraded.
- `disk`: `{smart: passed|failed|unknown, wear_pct?, reallocated?, temp_c?}`. Failed is degraded; wear 90 or any reallocated sector warns; wear 98 degrades.
- `container`: `{health: healthy|unhealthy|starting|none, status?}`. Unhealthy is degraded, starting is warn.

`warn_override` and `crit_override` replace the default thresholds (days for certificates, percent for pools and disk wear, degrees for temperature). Items from plugins that have not been observed for 24 hours read as `unknown` with detail `stale`.

- `GET /api/health-items` - list items. Filters `canvas_id`, `node_id`, `kind`, `problems=1` (only warn and degraded).
- `GET /api/health-items/summary` - items grouped per device: `node_id`, `node_name`, `node_type`, `canvas_id`, `canvas_name`, `state` (worst of its items), `counts` (`ok`, `warn`, `degraded`, `unknown`) and `items`. Worst device first, then by name. Filters `canvas_id`, `problems=1` (drops healthy items and empty devices).
- `POST /api/health-items` - add a manual item from `{node_id, kind, name, data, warn_override?, crit_override?}`; returns 201. 404 for an unknown node, 409 for a duplicate, 422 for an invalid kind or `data` that does not match the kind.
- `PATCH /api/health-items/{item_id}` - update `name`, `data` or the overrides; same errors.
- `DELETE /api/health-items/{item_id}` - 204.
- `POST /api/nodes/{node_id}/health/observations` - plugin hook: `{source, items: [{kind, name, data, observed_at?}]}` upserts by node, kind, name and source and returns `{created, updated}`. `source` must not be `manual` and at most 500 items are accepted; 422 otherwise.

HTTPS checks also record the server certificate (expiry, issuer, subject) at most once every 6 hours as a `cert` item with source `check`, named `host:port`, on the check's device.

### alerts

Alerts need a signed-in user or API token; a share key gets 403. A check with `alert_enabled` false never creates alerts or messages. Messages wait in an outbox, are held through the check's quiet hours, and are retried with backoff.

- `GET /api/alerts` - alerts, roots first. Filters `state=open|resolved|all` (default `open`) and `limit` (default 100). Folded alerts carry their root in `root_alert_id`.
- `GET /api/alerts/summary` - `{services_with_alerts, services_total, open, targets_enabled, master_enabled}`.
- `GET /api/alerts/{alert_id}` - one alert with its `children` and `messages`.
- `GET /api/alerts/master`, `PUT /api/alerts/master` - the master switch `{enabled, source: setting|env}`; the stored setting wins over the environment default.
- `GET /api/alerts/export.yaml` - targets (never secrets), rules, switched-on checks and the master switch as `text/yaml`.
- `POST /api/checks/alert-switch` - body `{enabled, check_ids? | zone_id? | tag?, canvas_id?}`; exactly one selector (else 422), `canvas_id` narrows zone and tag, tags match case-insensitively; unknown ids or zone return 422. Only `alert_enabled` changes. Returns `{updated, check_ids}`.

### alert targets

- `GET /api/alert-targets` - list targets: `id`, `name`, `kind` (see the kinds table below), `enabled`, `config`, `secret_set`, `created_at`. The secret and webhook URL are never returned.
- `POST /api/alert-targets` - create from `{name, kind, enabled?, config?, secret?: {url}}`; returns 201. `config` and `secret` are checked per kind (table below); a missing or invalid field returns 422 naming it. A webhook needs an http or https `secret.url`; 409 for a duplicate name.
- `PATCH /api/alert-targets/{target_id}` - update; an omitted `secret` keeps the stored one, and a new `config` is validated against the stored kind.
- `DELETE /api/alert-targets/{target_id}` - 204.
- `POST /api/alert-targets/{target_id}/test` - send a test message now; returns `{status: sent|failed, detail, target_id, target_name}`.
- `POST /api/checks/{check_id}/alert-test` - send a test message to the check's `alert_target_ids`, or every enabled target when unset, whether or not `alert_enabled` is on. Each send is stored as a `test` message. Returns a list of `{target_id, target_name, status, detail}`; 404 for an unknown check, 422 `no alert targets configured` when there are none.

Alert target kinds. Config is stored as plain JSON; the secret is encrypted at rest and never returned (`secret_set` only). Unknown config or secret fields return 422.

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

### alert rules

- `GET /api/alert-rules`, `POST /api/alert-rules`, `PATCH /api/alert-rules/{rule_id}`, `DELETE /api/alert-rules/{rule_id}` - rules `{name, enabled, scope: everything|zone|tag|service, zone_id?, tag?, check_id?, target_ids?}`. A rule widens who alerts: a check alerts when its own switch is on or an enabled rule matches. `target_ids` null means every enabled target; a check's own `alert_target_ids` still wins. 422 when the scope fields do not fit or reference something missing, 409 for a duplicate name, 404 for an unknown id.

### discovery

- `GET /api/discovery/scans` - list scans.
- `POST /api/discovery/scans` - start a network scan.
- `GET /api/discovery/scans/{job_id}` - read one scan.
- `DELETE /api/discovery/scans/{job_id}` - delete a scan and its hosts.
- `POST /api/discovery/scans/{job_id}/cancel` - cancel a running scan.
- `GET /api/discovery/hosts` - list discovered hosts.
- `POST /api/discovery/hosts/bulk` - accept or ignore many hosts at once.
- `POST /api/discovery/hosts/{host_id}/accept` - turn a host into a node.
- `POST /api/discovery/hosts/{host_id}/ignore` - hide a host from the inbox.
- `DELETE /api/discovery/hosts/{host_id}` - delete a discovered host.
- `POST /api/discovery/proxmox` - import guests from a Proxmox VE host. Also reads CPU, RAM and disks; accepting a host or re-importing an accepted one writes them as specs with source `proxmox` (manual fields are kept) and the result's `specs_updated` counts the accepted hosts refreshed.

### imports

- `POST /api/imports` - import nodes from CSV or JSON content. Defaults to a dry run.

### pages

- `GET /api/pages` - list documentation pages.
- `POST /api/pages` - create a page.
- `GET /api/pages/by-slug/{slug}` - read a page by its slug.
- `GET /api/pages/{page_id}` - read a page.
- `PUT /api/pages/{page_id}` - update a page; send `base_rev` or get a 409.
- `DELETE /api/pages/{page_id}` - delete a page.
- `GET /api/nodes/{node_id}/page` - read the page attached to a node.
- `GET /api/pages/{page_id}/revisions` - list revisions.
- `GET /api/pages/{page_id}/revisions/{rev}` - read one revision.
- `POST /api/pages/{page_id}/revisions/{rev}/restore` - restore a revision as a new one.
- `GET /api/search` - full-text search across pages.

### events

- `GET /api/events` - Server-Sent Events stream of live changes. See below.

### tokens

- `GET /api/tokens` - list API tokens (secrets are never returned).
- `POST /api/tokens` - create a token; the secret appears once in the response.
- `DELETE /api/tokens/{token_id}` - revoke a token.

### share

- `GET /api/share` - read whether the share link is enabled.
- `POST /api/share` - enable the share link; the key appears once in the response.
- `DELETE /api/share` - disable the share link.

### settings

- `GET /api/settings/ui` - read the stored interface theme; `system` when none is set.
- `PUT /api/settings/ui` - store the theme (`graphite`, `paper`, `blueprint`, `phosphor`, `dusk`, `slate-contrast`, `ink` or `system`); other values return 422.

### Device models

Built-in models ship as YAML front-panel hints; custom models live in the database. A node references one through its `model_slug` field (null for none); an unknown slug returns 422. Share links cannot read these routes.

- `GET /api/models` - list models as `{slug, vendor, name, kind, height_u, port_count, builtin}`, sorted by vendor then name. Filters: `kind` (`switch`, `router`, `firewall`, `ap`, `patch_panel`, `nas`, `server`, `mini_pc`) and `q` (case-insensitive match on vendor, name or slug). Spec filters (models without specs fail them): `vendor` and `family` (case-insensitive exact), `form_factor` (422 when unknown), `ram_min_gb` (max RAM at least n), `bay_25` (true keeps models with a 2.5" bay) and `nic_min_mbps` (fastest NIC at least n). All filters combine with AND.
- `GET /api/models/facets` - `{vendors, families, form_factors}`, sorted and distinct over built-in and custom models.
- `POST /api/models` - create a custom model from `{slug, vendor, name, kind, height_u, groups}`; 409 when the slug is taken by a built-in or custom model, 422 when invalid.
- `GET /api/models/{slug}` - read one model with its `groups` and the expanded `ports` (`number`, `label`, `group`, `type`, `speed_mbps`, `poe`, `row`, `col`); 404 when unknown.
- `PUT /api/models/{slug}` - replace a custom model; the body slug must equal the path. Built-ins return 403.
- `DELETE /api/models/{slug}` - delete a custom model. Built-ins return 403; a model used by nodes returns 409 with the node count.
- `POST /api/models/{slug}/clone` - copy any model into a new custom one from `{slug, name}`; returns 201.
- `GET /api/models/{slug}/yaml` - download a model (built-in or custom) as `<slug>.yaml` (`text/yaml`); 404 when unknown.
- `POST /api/models/import` - create a custom model from `{yaml, overwrite}` (YAML up to 64 KiB, parsed with `safe_load`). 201 on create, 200 when `overwrite` replaces an existing custom model; 403 for a built-in slug, 409 when the custom slug exists and `overwrite` is false, 413 when too large, 422 with a readable message for bad YAML or an invalid model.

A port group has `id`, `type` (`rj45`, `sfp`, `sfp_plus`, `sfp28`, `qsfp`, `console`, `mgmt`, `usb`), `count`, `start`, `rows` (1 to 4), `numbering` (`sequential` or `odd_top`), `speed_mbps` and `poe` (a range list such as `1-4,7`). A model holds 1 to 96 ports in total.

### observations

Plugins and scripts push device facts in batches. Each batch names a `source`, which is never `manual`, and upserts rows for that node and source. Manual rows are never touched. Every one of these routes needs a signed-in user or API token.

| Route | Carries | Limit | Guide |
|---|---|---|---|
| `POST /api/nodes/{node_id}/ports/observations` | LLDP, CDP, MAC and ARP port data | 1024 items | [ports-and-cabling.md](ports-and-cabling.md#observation-ingest) |
| `POST /api/nodes/{node_id}/health/observations` | health items | 500 items | [Health items](#health-items) |
| `POST /api/nodes/{node_id}/backups/observations` | backup jobs | 500 items | [Backups, Power, Updates](#backups-power-updates) |
| `POST /api/nodes/{node_id}/ups/observations` | UPS devices | 500 items | [Backups, Power, Updates](#backups-power-updates) |
| `POST /api/nodes/{node_id}/updates/observations` | pending updates | 500 items | [Backups, Power, Updates](#backups-power-updates) |
| `POST /api/nodes/{node_id}/logs` | log entries | 2000 entries | [Configs and Logs](#configs-and-logs) |
| `POST /api/nodes/{node_id}/logs/raw` | syslog text | 2000 lines | [Configs and Logs](#configs-and-logs) |

Example, with a health item:

```
curl -X POST http://localhost:8080/api/nodes/12/health/observations \
  -H "Authorization: Bearer <your-api-token>" \
  -H "Content-Type: application/json" \
  -d '{"source": "my-agent", "items": [{"kind": "sensor", "name": "cpu temp", "data": {"type": "temp", "value": 54, "unit": "C"}}]}'
```

### Ports

Per-port observations for a node, merged with the front panel of its catalog model. Every observation has a `source` (`cable`, `manual`, `lldp`, `cdp`, `snmp`, `mac`, `arp`); `manual` is the only one you write here, `cable` comes from cables. Each field of the merged row takes the first non-null value in that priority order (`state`: the first one that is not `unknown`). Share keys can read these routes but not write.

- `GET /api/nodes/{node_id}/ports` - `{node_id, model_slug, ports}` with one row per port in catalog order. A node without a model, or whose model slug is no longer in the catalog, returns `ports: []`; 404 for an unknown node. A row holds `key` (`group:number`, for example `lan:3`), `group`, `number`, `label`, `type`, `poe_capable`, `state` (`up`, `down`, `disabled`, `unknown`), `speed_mbps`, `poe_watts`, `vlan_id`, `tagged_vlans`, `description`, `connected` (`{node_id, label, port_key}` or null), `panel_state` and `sources`. `panel_state` is `known` when `connected` is set, `unidentified` when the port is up or a MAC was seen, otherwise `nolink`. `sources` lists every observation (`source`, `state`, `speed_mbps`, `poe_watts`, `vlan_id`, `connected_node_id`, `connected_port_key`, `mac`, `remote_chassis_id`, `remote_port_id`, `remote_name`, `remote_ip`, `remote_macs`, `observed_at`), highest priority first.
- `POST /api/nodes/{node_id}/ports/observations` - ingest LLDP, CDP, MAC-table or ARP observations. Body `{source: lldp|cdp|mac|arp, replace?: false, observed_at?, items: [1..1024]}`; an item is `{port, state?, speed_mbps?, poe_watts?, vlan_id?, description?, chassis_id?, port_id?, name?, ip?, macs?}` where `port` is a `group:number` key or a model port label. Rows upsert by node, port and source. The neighbour resolves to a node on the same canvas by chassis MAC, any listed MAC, IP, then hostname or label; `port_id` selects the peer's port key. Invalid MACs are dropped. Returns `{accepted, resolved, unresolved, removed, rejected: [{index, error}]}`; items whose port is not in the model are rejected and the rest applied. `replace` deletes this node's rows of that source for ports absent from the batch. 404 unknown node; 409 no model; 422 for another source. Observations older than `GRIDHAVEN_OBSERVATION_TTL_HOURS` are purged.
- `PUT /api/nodes/{node_id}/ports/{group}/{number}` - upsert the manual observation and return the merged row. All body fields are optional: `state`, `speed_mbps` (above 0), `poe_watts` (0 to 100, PoE ports only), `vlan_id` (1 to 4094), `tagged_vlans` (unique, each 1 to 4094), `description`, `connected_node_id`, `connected_port_key`. 404 for an unknown node or a port not in the model; 409 when the node has no model; 422 for `poe_watts` on a non-PoE port, a connected node that is the node itself or on another canvas, or a `connected_port_key` without a node or not a port of that node's model.
- `DELETE /api/nodes/{node_id}/ports/{group}/{number}` - remove the manual observation; 204, or 404 when there is none.

### SNMP

Optional read-only SNMP polling per device. Polling needs `GRIDHAVEN_SNMP_ENABLED` (default on) and the check scheduler. Gridhaven only reads (GET-NEXT walks), never writes to a device. Every SNMP route needs a signed-in user or API token; a share key gets 403. Secrets are encrypted with a key derived from `GRIDHAVEN_SECRET_KEY` and never appear in a response, log or error. If the secret key changes, saved credentials stop working and must be entered again.

- `GET /api/nodes/{node_id}/snmp` - the node's settings: `node_id`, `enabled`, `version` (`2c` or `3`), `host` (blank means the node's IP), `port`, `interval_s`, `timeout_s`, `v3_user`, `v3_auth_proto`, `v3_priv_proto`, `has_secret`, `last_poll_at`, `last_ok_at`, `last_error`. 404 when not configured.
- `PUT /api/nodes/{node_id}/snmp` - create or replace the settings. Body `{enabled = true, version, host = "", port = 161, interval_s = 300 (60..86400), timeout_s = 2 (0.5..30), community?, v3_user?, v3_auth_proto = sha (none|sha|sha256), v3_auth_key? (8..64), v3_priv_proto = aes (none|aes|aes256), v3_priv_key? (8..64)}`. Omitted secret fields keep the stored secret. 422 when v2c has no community, v3 has no user or auth key (or priv key while `v3_priv_proto` is not `none`), or privacy is set without authentication.
- `DELETE /api/nodes/{node_id}/snmp` - remove the settings; 204. Deleting the node removes them too.
- `POST /api/nodes/{node_id}/snmp/test` - read sysName and sysDescr and count interfaces using the saved settings. Returns `{ok, sys_name, sys_descr, interfaces, error}`. Writes nothing.
- `POST /api/nodes/{node_id}/snmp/poll` - poll now. Returns `{ok, error, ports_matched, ports_unmatched, snmp, lldp, mac}`, where the last three are ingest results or `null`. A device that cannot be reached returns 200 with `ok: false`. 409 when the node has no device model.

A poll reads IF-MIB (name, description, admin and oper status, speed, alias), BRIDGE-MIB and Q-BRIDGE-MIB forwarding tables, and LLDP-MIB neighbours, and matches each interface to a model port by `ifName` then `ifDescr` (key or label; a slot/port name such as `Gi1/0/3` falls back to its last number when exactly one model port has that label). It replaces this node's `snmp`, `lldp` (when neighbours exist) and `mac` (when MACs were learned) observations; manual and cable entries are untouched. Interfaces with no matching model port are listed in `ports_unmatched`. Observations expire after `GRIDHAVEN_OBSERVATION_TTL_HOURS`, so keep the interval shorter than that.

### Cables

A cable joins two ports (`{node_id, port_key, side}`, `side` is `front` or `rear`; rear only on patch panels). Each cable between two non-panel nodes is synced to one Map link, and shows in the per-port view as a `cable` source, which outranks every other source.

- `GET /api/canvases/{canvas_id}/cables` - list cables ordered by id; each has `id`, `canvas_id`, `a`, `b` (with `node_label`), `link_id`, `label`, `color`, `created_at`, `updated_at`.
- `POST /api/canvases/{canvas_id}/cables` - create a cable from `{a, b, label, color}`; returns 201. 422 for a node on another canvas, a node without a device model, a `port_key` not in the model, a rear side on a non-panel, or both ends being the same port; 409 `port already cabled` when an end is in use. When a panel path becomes complete, one Map link labelled `via <panel>` joins its two end nodes.
- `PATCH /api/cables/{cable_id}` - update `label` or `color`; a changed label also renames the synced link while that link still carries the auto label.
- `DELETE /api/cables/{cable_id}` - delete a cable and its synced link; 204.
- `GET /api/nodes/{node_id}/ports/{group}/{number}/trace` - follow the cable from the front of a port through patch panels (at most 16 hops). Returns `{hops, cable_ids, complete}`; `complete` is false when the path ends at a missing cable.

Deleting a node removes its observations; deleting a connected node clears `connected_node_id` on the rows that pointed at it.

### Bonds

A bond groups cables that run directly between the same two devices (a LAG). It owns exactly one Map link, labelled `<name> (<n>x)`, which replaces its members' own links. Member cables report `bond_id` and a null `link_id`; the bond link reports `bond_id` and `member_count`.

- `GET /api/canvases/{canvas_id}/bonds` - list bonds ordered by id; each has `id`, `canvas_id`, `a_node_id`, `b_node_id` (`a_node_id < b_node_id`), `name`, `mode` (`lacp`, `static` or `active-backup`), `link_id`, `cable_ids`, `created_at`, `updated_at`.
- `POST /api/canvases/{canvas_id}/bonds` - create a bond from `{name, mode, cable_ids}`; returns 201. 422 for fewer than 2 distinct cables, a cable missing or on another canvas, a patch-panel end, or cables that do not all join the same two devices; 409 `cable already in a bond`.
- `PATCH /api/bonds/{bond_id}` - update `name`, `mode` or `cable_ids` (same rules). A removed member gets its own auto-labelled link back.
- `DELETE /api/bonds/{bond_id}` - delete the bond and its link, restoring one link per member; 204.

Deleting a member cable removes it from its bond; with fewer than 2 members left the bond is dissolved. `DELETE /api/links/{id}` on a bond link returns 409 `link belongs to a bond`. Share keys can read bonds but not change them.

### Racks

A rack belongs to a canvas and has a height in U (1 to 60, default 42). Devices are mounted at a bottom U position (1 is the lowest unit). Rack names are unique per canvas.

- `GET /api/racks?canvas_id=` - racks of a canvas sorted by name.
- `POST /api/racks` - create from `{canvas_id, name, location?, height_u?, power_budget_w?, notes?}`; returns 201. 409 for a duplicate name, 404 for an unknown canvas.
- `GET /api/racks/{rack_id}`, `PATCH /api/racks/{rack_id}` (partial), `DELETE /api/racks/{rack_id}` (204). Shrinking `height_u` below the top U of a mounted device returns 422 naming the device.
- `POST /api/racks/{rack_id}/units` - mount `{node_id, position_u, height_u?, face?, power_draw_w?}`; returns 201. Without `height_u` the height comes from the node's model (built-in catalog or custom model), or 1U when there is none. `face` is `front` (default) or `rear`.
- `PATCH /api/racks/{rack_id}/units/{unit_id}` - change `position_u`, `height_u`, `face` or `power_draw_w`; moving a device is a `position_u` change.
- `DELETE /api/racks/{rack_id}/units/{unit_id}` - unmount; 204.

Mounting and moving return 422 with a readable message when the node belongs to another canvas, the device would extend above the rack, or its units overlap another device on the same face (front and rear never conflict). A node already mounted in any rack returns 409. Deleting a node or a rack removes the mounted units.

A rack reports `units` (each with `node_label`, `node_type`, `model_slug`, `position_u`, `height_u`, `top_u`, `face`, `power_draw_w`), `used_u`, `free_u`, `power_draw_w` (the sum of known unit draws) and `power_over_budget` (true when a budget is set and the draw exceeds it).

### Floor plans

A floor plan belongs to a canvas, has an optional image and carries pins that place devices or racks on it. Names are unique per canvas. Pin positions `x` and `y` are fractions of the image (0 to 1, from the top left).

- `GET /api/floor-plans?canvas_id=` - plans of a canvas sorted by name. Share keys can read plans and their images.
- `POST /api/floor-plans` - create from `{canvas_id, name, notes?}`; returns 201. 409 for a duplicate name, 422 for an unknown canvas.
- `GET /api/floor-plans/{plan_id}`, `PATCH /api/floor-plans/{plan_id}` (`{name?, notes?}`), `DELETE /api/floor-plans/{plan_id}` (204, also removes the image file).
- `PUT /api/floor-plans/{plan_id}/image` - the raw request body is the image; `Content-Type` must be `image/png`, `image/jpeg` or `image/svg+xml` (no multipart). Returns the plan. 415 for another type, a body that does not match its type, or an SVG with a `DOCTYPE`/`ENTITY` or a non-`svg` root; 413 above `GRIDHAVEN_FLOOR_PLAN_MAX_BYTES`. Width and height are read from the file (SVG: `width`/`height`, else `viewBox`; null if unknown). A new upload replaces and deletes the old file.
- `GET /api/floor-plans/{plan_id}/image` - the stored image with its mime type and `X-Content-Type-Options: nosniff` (SVG also gets `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`). 404 when there is no image. `DELETE` on the same path clears it (204).
- `POST /api/floor-plans/{plan_id}/pins` - `{node_id?, rack_id?, x, y, label?}`; returns 201. Exactly one target, on the same canvas as the plan, and `x`/`y` within 0..1, otherwise 422. A target already pinned on the plan returns 409.
- `PATCH /api/floor-pins/{pin_id}` (`{x?, y?, label?}`) and `DELETE /api/floor-pins/{pin_id}` (204).

SVG uploads are sanitised before storing: `script`, `foreignObject`, `iframe`, `embed` and `object` elements, every `on*` attribute and any `href` that is not a `#` fragment or a `data:image/png|jpeg` URI are removed.

A plan reports `has_image`, `image_url` (`/api/floor-plans/{plan_id}/image?v=<updated_at epoch>`, null without an image), `image_mime`, `image_width`, `image_height` and `pins`. Each pin reports `target_label`, `target_type` (`node` or `rack`), `node_type` and `status` (the node's worst enabled check state, null for racks and for nodes without checks). Deleting a node, a rack or a canvas removes its pins.

### IP addresses

VLANs, subnets and DHCP leases belong to a canvas. VLAN ids are unique per canvas (1 to 4094); a subnet CIDR is normalised and unique per canvas (409 for a duplicate).

- `GET /api/vlans?canvas_id=` - VLANs with `subnet_count`. `POST /api/vlans` returns 201; `PATCH /api/vlans/{vlan_id}` and `DELETE /api/vlans/{vlan_id}` (204; subnets keep, their `vlan_id` becomes null).
- `GET /api/subnets?canvas_id=` - subnets sorted by network address, with `size`, `used`, `free`, `utilisation` (0 to 1) and `conflict_count`. `POST /api/subnets` returns 201; `GET`, `PATCH` and `DELETE` on `/api/subnets/{subnet_id}`. 422 for a bad CIDR, an overlap with another subnet of the canvas, a gateway or DHCP bound outside the subnet, `dhcp_start` after `dhcp_end`, or a VLAN of another canvas.
- `GET /api/subnets/{subnet_id}/addresses` - used addresses (nodes and unexpired leases) plus the gateway, sorted by IP.
- `GET /api/ip/conflicts?canvas_id=` - `duplicate_node_ip`, `lease_mac_mismatch` and `lease_duplicate_ip` findings. `service` nodes are ignored.
- `GET /api/ip/leases?canvas_id=&subnet_id=` and `DELETE /api/ip/leases/{lease_id}` (204).
- `POST /api/ip/leases/import` - `{canvas_id, format, content, dry_run}` with format `dnsmasq`, `isc` or `csv` (content up to 1 MB). Returns `created`, `updated`, `unchanged`, `errors` (with line numbers) and `leases`; a dry run writes nothing.

### Domains and exposure

Domains, DNS records and exposures belong to a canvas. Nothing is looked up live: the records and expiry dates are what you enter.

- `GET /api/domains?canvas_id=` - domains sorted by name with `days_left`, `expiry_state` (`ok`, `warning` under 30 days, `critical` under 7, `expired` once past, `unknown` without a date) and `record_count`. `POST /api/domains` returns 201; `GET`, `PATCH` and `DELETE` on `/api/domains/{domain_id}`. Names are lowercased without a trailing dot; an invalid hostname returns 422 and a duplicate on the canvas 409.
- `GET /api/domains/{domain_id}/records` - records with `fqdn` and `node_label` (the linked node, else the node whose IP equals an A or AAAA value). `POST /api/domains/{domain_id}/records` returns 201; `PATCH /api/dns-records/{record_id}` and `DELETE /api/dns-records/{record_id}` (204). `name` is a relative label, `@` for the apex; `type` is one of A, AAAA, CNAME, MX, TXT, NS, SRV, CAA. 422 for an A value that is not IPv4, an AAAA value that is not IPv6, or a node of another canvas.
- `GET /api/exposures?canvas_id=&unintended_only=` - what is reachable from outside, each with `flags` and `flagged`. `POST /api/exposures` returns 201; `PATCH /api/exposures/{exposure_id}` and `DELETE /api/exposures/{exposure_id}` (204). 422 when a tunnel has no hostname, a port forward has no `external_port`, a port is outside 1 to 65535, or the node belongs to another canvas.
- Flags are computed on read: `unintended` (`intended` is false), `no_target` (no node), `admin_port` (port 22, 23, 3389, 5900, 8006, 9090, 2375 or 2376, or a hostname starting `ssh.`, `pve.` or `proxmox.`) and `unknown_domain` (a tunnel hostname under no domain of the canvas).
- `POST /api/exposures/ingress-import` - `{canvas_id, content, dry_run}` with the text of a cloudflared `config.yml` (up to 256 KB). Each `ingress` entry with a `hostname` becomes a tunnel exposure with source `tunnel_ingress` and `intended` false until you confirm it; the node is matched by the service IP or name. Entries without a hostname are skipped, and existing hostnames are left as they are. Returns `created`, `unchanged`, `errors` (with entry index) and `exposures`; invalid YAML returns 422 and a dry run writes nothing.
- `POST /api/exposures/from-checks?canvas_id=` - creates an `other` exposure with source `check` and `intended` false for each HTTP check whose URL host is under a domain of the canvas. Returns `created` and `exposures`.

### Backups, Power, Updates

Three table-first Monitoring pages. Every row belongs to a node (404 for an unknown one), carries a `source` (`manual` for rows you enter, else the plugin that pushed it) and `notes`. All lists filter by `canvas_id` and `node_id`. `POST` creates a `manual` row (201; 409 for a duplicate key on the same node and source); `PATCH` cannot change `source` or `node_id` (422). Percentages must be within 0 to 100 and sizes, runtimes and ages not negative (422).

- `GET /api/backups?canvas_id=&node_id=&problems=` - jobs with `node_label`, `age_hours` (null when never run) and `state`: `ok` (success within `max_age_hours`), `warn` (success but older, or running for longer than `max_age_hours`), `failed`, `unknown` (never run). `problems=true` keeps only `warn` and `failed`. `POST /api/backups` returns 201; `PATCH /api/backups/{job_id}` and `DELETE /api/backups/{job_id}` (204). Unique per node, `name` and source.
- `GET /api/backups/summary?canvas_id=` - per node `jobs`, `newest_success_at` and `worst_state`; nodes without jobs are omitted.
- `GET /api/ups?canvas_id=&node_id=` - UPS devices with `node_label` and `state`: `on_battery`, `warn` (runtime under `warn_runtime_s`, load at 80 or more, or battery under 50), `ok`, or `unknown` when load, runtime and battery are all empty. `POST /api/ups` returns 201; `PATCH /api/ups/{ups_id}` and `DELETE /api/ups/{ups_id}` (204).
- `GET /api/updates?canvas_id=&node_id=&security=` - pending updates with `node_label`; `security=true` keeps the security ones. `POST /api/updates` returns 201; `PATCH /api/updates/{update_id}` and `DELETE /api/updates/{update_id}` (204). Unique per node, `package`, `manager` and source.
- `GET /api/updates/summary?canvas_id=` - per node `total`, `security_count` and `state` (`security`, `pending`, `ok`).
- Plugin ingest: `POST /api/nodes/{node_id}/backups/observations`, `POST /api/nodes/{node_id}/ups/observations` and `POST /api/nodes/{node_id}/updates/observations` take `{source, items}` (up to 500 items) and return `created`, `updated` and `removed`. A blank or `manual` source returns 422. Items upsert by the unique key within the node and source. For updates the batch is the full list: rows of that node and source missing from it are deleted and counted in `removed`. Manual rows are never touched.

### Configs and Logs

Config snapshots and log lines belong to a node (404 for an unknown one). Both lists filter by `canvas_id` and `node_id`.

- `GET /api/configs?canvas_id=&node_id=&name=` - snapshots newest first with `node_label`, `name`, `sha256`, `size_bytes`, `source` and `notes`, but no content. `GET /api/configs/{config_id}` adds `content`.
- `POST /api/nodes/{node_id}/configs` - `{name, content, notes, source}` (`name` defaults to `running`, `source` to `manual`). Returns 201 `{snapshot, created: true}`. When the newest snapshot of that node and `name` has the same sha256, nothing is stored and it returns 200 with the existing one and `created: false`. Content over `GRIDHAVEN_CONFIG_MAX_BYTES` (1 MiB) returns 413; content with a NUL byte or not valid UTF-8 returns 422.
- `POST /api/nodes/{node_id}/configs/upload` - multipart with `file` and form field `name`; the same results as above.
- `PATCH /api/configs/{config_id}` changes `name` and `notes`; `DELETE /api/configs/{config_id}` returns 204.
- `GET /api/configs/diff?a=&b=` - `{a, b, diff, added, removed, identical}` with a unified diff from `a` to `b`. The two snapshots may belong to different nodes; an unknown id returns 404.
- `GET /api/logs?canvas_id=&node_id=&severity_max=&q=&app=&since=&before_id=&limit=` - lines newest first. `severity_max=3` returns severities 0 to 3 (syslog: 0 emergency to 7 debug; outside 0 to 7 returns 422). `q` is a case-insensitive substring of the message, `app` an exact match, `since` an ISO time. For the next page pass the lowest `id` you have as `before_id`. `limit` defaults to 200, at most 1000 (422 above).
- `POST /api/nodes/{node_id}/logs` - `{source, entries}` with up to 2000 entries of `{ts, severity, facility, app, host, message}`. `ts` defaults to now, `severity` to 6; an empty message returns 422. The source must not be blank or `manual`. Returns `accepted` and `pruned`.
- `POST /api/nodes/{node_id}/logs/raw?source=` - a `text/plain` body of RFC 3164 or 5424 syslog lines (up to 2000; `source` defaults to `syslog`). The `<PRI>` becomes facility and severity, and the timestamp, host and app are read when present. A line that does not parse is kept whole at severity 6.
- `DELETE /api/nodes/{node_id}/logs` clears one node's lines (204).
- Retention: after each ingest and in the hourly sweep, lines older than `GRIDHAVEN_LOG_RETENTION_DAYS` (30) go, then each node keeps at most `GRIDHAVEN_LOG_MAX_ROWS_PER_NODE` (50000) lines, oldest first.

### Live events (SSE)

`GET /api/events` keeps the connection open and sends frames in the form
`event: <name>` then `data: <json>`. The server asks clients to retry after 5000 ms and sends a
`: ping` comment every 15 seconds while idle. Event names:

- `check_state` - a check changed state. Payload: `check_id`, `node_id`, `state`, `previous`, `at`
  (ISO 8601 timestamp).
- `scan.progress` - a scan advanced. Payload: `type`, `job_id`, `progress` (0 to 1), `hosts_found`.
- `scan.finished` - a scan ended. Payload: `type`, `job_id`, `status`.

Every payload is a JSON object that also carries its own `type`, equal to the event name.

```
curl -N -H "Authorization: Bearer <your-api-token>" http://localhost:8080/api/events
```

### Media

Photos and PDF manuals are stored per device (node) under `<data dir>/media`. Uploads are the raw request body (no multipart); `Content-Type` is the file's mime type and must be `image/png`, `image/jpeg`, `image/webp` or `application/pdf`. The bytes are checked against their magic numbers.

- `GET /api/media?node_id=&kind=` - files newest first, optionally filtered by device and `kind` (`photo` or `manual`). Each has `id`, `node_id`, `node_name`, `kind`, `title`, `original_name`, `mime`, `size_bytes`, `sha256`, `created_at` and `url` (`/api/media/{media_id}/file`). Share keys can read media.
- `POST /api/media?node_id=&title=&filename=` - upload; returns 201 with the new file. `kind` is `photo` for images and `manual` for PDF. `title` defaults to the filename without its extension, else `Untitled`. 404 for an unknown device, 415 for another type or a body that does not match its declared type, 422 for an empty body, 413 above `GRIDHAVEN_MEDIA_MAX_BYTES`. Uploading the same bytes to the same device again returns 200 with the existing file and stores nothing new.
- `GET /api/media/summary` - `{total_files, total_bytes, photos, manuals, devices_with_media}`.
- `GET /api/media/{media_id}`, `PATCH /api/media/{media_id}` (`{title?}`, 1 to 200 characters), `DELETE /api/media/{media_id}` (204, also removes the file).
- `GET /api/media/{media_id}/file` - the stored bytes with their mime type, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff` and `Cache-Control: private, max-age=3600`. 404 when the file is missing.

Deleting a device removes its media rows and files.

The web app shows these on the `/media` page, grouped by device, and in the Media section of the canvas device drawer.

### Agents

A remote node agent reports a host's metrics over HTTPS. The host appears as a server node in the "External" zone of the first canvas (or the token's canvas), with one `agent` heartbeat check. After 3 missed intervals the check goes down, which raises node events, live updates and per-service alerts like any other check. `agent` checks are created only by enrolling; `POST /api/nodes/{node_id}/checks` and `PATCH /api/checks/{check_id}` reject `kind: agent` with 422, and `POST /api/checks/{check_id}/run` does not run them.

Admin routes (session or API token):

- `GET /api/agent-tokens` - active tokens: `id`, `name`, `prefix`, `tags`, `canvas_id`, `created_at`, `last_used_at` and `agent` (null, or `{id, name, hostname, version, last_seen_at, node_id, online}`). The secret is never listed.
- `POST /api/agent-tokens` - `{name, canvas_id?, tags?}`; returns 201 with the row and `token` (prefix `gha_`), shown once. 422 for an unknown canvas.
- `DELETE /api/agent-tokens/{token_id}` - revoke; 204.
- `POST /api/agent-tokens/{token_id}/rotate` - issues a new secret on a new row with the same name, canvas and tags, points the agent at it and revokes the old row; 200 with the row and `token`. 404 for an unknown or revoked token. Rows also carry `enrolment_key_id`, and `agent` carries `machine_id` (first 12 characters).
- `GET /api/agents` - `?canvas_id=&problems=`; every agent with `os`, `canvas_id`, its `latest` metric sample, `errors` (the agent's last self-reported errors), `health` (`ok`, `warn`, `degraded`, `unknown`) and `problems` strings, sorted degraded, warn, unknown, ok, then by name. `problems=true` keeps warn and degraded. Readable with a session, an API token or a share key.
- `GET /api/agent-release` - `{latest_version, sha256, outdated, total, rollout_pct, rollout_source, eligible}`: the newest agent version the server announces (null when none is known), its bundle checksum when known, how many enrolled agents run an older version, and how many there are. `rollout_pct` is the staged self-update percentage, `rollout_source` is `setting` or `env`, and `eligible` counts outdated agents inside it. Needs a session or API token.
- `PUT /api/agent-release/rollout` - `{rollout_pct}` (0 to 100, else 422); stores the staged rollout percentage and returns the same body as the GET. Needs a session or API token. Every agent summary (`/api/agents`, `/api/agent-tokens`, fleet rows) also has `outdated: bool`.
- `GET /api/fleet` - `?zone_id=&tag=&status=&problems=`; every agent in one call for the Fleet page. `status` is `online`, `offline`, `ok`, `warn`, `degraded` or `unknown` (anything else gives 422); `tag` is an exact match on the agent token's tags; `zone_id` is the node's zone; `problems=true` keeps warn and degraded. Returns `{counters, rows}`. `counters` (`total`, `online`, `offline`, `problems`, `need_updates`, `outdated`) cover the filtered rows. Each row has the `/api/agents` fields plus `tags`, `zone_id`, `zone_name`, `load1`, `cpu_pct`, `mem_pct`, `disk_pct` (the fullest disk), `uptime_s`, `containers_up` and `containers_total` (agent container items, null when none), `updates_pending` and `updates_security`, `cert_days_min` (whole days to the nearest agent cert expiry, negative when expired, null when none) and `spark` (`cpu` and `mem`: 24 hourly averages of the last 24 hours, oldest first, null for an empty hour, 5 min rollups where raw samples are purged). Sorted like `/api/agents`. Readable with a session, an API token or a share key.
- `GET /api/nodes/{node_id}/agent` - the same overview plus `history` (`{at, cpu_pct, mem_pct, cpu_max, mem_max}`, oldest first, no duplicate times). Query `range` is `1h`, `24h` (default), `7d` or `30d`, anything else gives 422. `1h` and `24h` read raw samples (at most 288 points, `cpu_max` and `mem_max` are null) and fill a start of the window whose raw samples are already purged from 5 min rollups. `7d` reads 5 min rollups for the last `GRIDHAVEN_AGENT_METRICS_5M_DAYS` and hourly rollups before that (at most 336 points); `30d` reads hourly rollups (at most 720). Rollup points carry the bucket average in `cpu_pct` and `mem_pct` and the bucket peak in `cpu_max` and `mem_max`. 404 `Not an agent node` when no agent owns that node.
- `PATCH /api/agents/{agent_id}` - `{name}` (1 to 120 characters); renames the agent and its node label and returns the agent summary. 409 `Name already used` when another agent has that name; 404 for an unknown agent.
- `GET /api/enrolment-keys` - active keys: `id`, `name`, `prefix`, `canvas_id`, `tags`, `expires_at`, `max_uses`, `uses`, `created_at`, `last_used_at` and `usable` (not expired and not used up). The secret is never listed.
- `POST /api/enrolment-keys` - `{name, canvas_id?, tags?, expires_at?, max_uses?}` (`max_uses` 1 to 10000); returns 201 with the row and `key` (prefix `ghk_`), shown once. 422 for an unknown canvas or an `expires_at` in the past.
- `DELETE /api/enrolment-keys/{key_id}` - revoke; 204. Tokens already issued keep working.

An enrolment key lets many hosts enrol with one reusable secret; each host gets its own `gha_` token.

Agent routes send `Authorization: Bearer gha_...`. A missing, unknown or revoked token, and any `gh_` API token, gets 401; an agent token is not accepted anywhere else.

- `POST /api/agent/enroll` - `{agent_uid, name?, hostname, os, kernel, version, interval_s}`. `agent_uid` is 8 to 64 characters of letters, digits and `-`; `interval_s` is 10 to 3600. Returns `{agent_id, node_id, interval_s, server_time}`. Enrolling again with the same uid returns the same node; another uid on the same token gets 409, as does enrolling when there is no canvas.
- `POST /api/agent/enroll-key` - `Authorization: Bearer ghk_...` and the enroll body with `machine_id` (64 lowercase hex characters, a sha256 sent by the agent) required and optional `tags` (up to 20). 401 for a missing, unknown or revoked key; 403 `Enrolment key expired` or `Enrolment key used up`; 429 beyond the per-minute agent rate. A known `agent_uid` with the same `machine_id` is a re-install: the old token is revoked, a new one issued, the node kept and no use counted. A known `agent_uid` with another `machine_id` is a cloned image: a new agent with a server-made uid, token and node, counting one use. An unknown uid is a new agent and counts one use. New tokens take the key's canvas and tags plus the body tags. Returns 201 `{agent_id, node_id, agent_uid, token, interval_s, server_time, cloned}`; the agent must store the returned `agent_uid` and `token`. New agents with a name already in use get `-2`, `-3`... appended, here and on `/api/agent/enroll`, which also accepts `machine_id` and `tags`.
- `POST /api/agent/report` - `{agent_uid, sent_at, version, uptime_s, cpu_pct, load1, mem_pct, swap_pct, disks: [{mount, used_bytes, total_bytes}], net_rx_bps, net_tx_bps, public_ip?, backlog?, errors?, containers?, units?, updates?, certs?, checks?}`. `backlog` is up to 50 samples the agent buffered while offline, each the metric fields plus its own `sent_at` (more than 50 gives 422); they are stored at `sent_at` clamped to `[now - GRIDHAVEN_AGENT_METRICS_DAYS, now]`, a time the agent already has is skipped, and they do not touch `last_seen` or the heartbeat. `errors` is up to 10 strings of at most 200 characters the agent saw since its last good report, kept with the last report and returned as `errors` by `GET /api/agents`. The optional collector fields are each omitted when the collector is off, and an omitted key leaves existing rows alone. `containers` (up to 200 of `{name, image, state, health, status}`), `units` (up to 100 of `{name, active, sub}`) and `certs` (up to 50 of `{host, port, expires_at, days_left, issuer, subject, error}`) become health items of kind `container`, `unit` and `cert` with `source: "agent"`; a present list removes agent items of that kind that it no longer names (an empty list removes all), and never touches `manual` or `check` items. A cert with `error` and no expiry is degraded. `updates` is `{manager: apt|dnf|none, checked_at, items: [{package, current_version, new_version, security}]}` (up to 500); it upserts pending updates with `source: "agent"` observed at `checked_at`, removes the ones no longer listed, is skipped when `checked_at` is unchanged, and `manager: "none"` removes all agent rows for the node. `checks` (up to 20 of `{key, kind: tcp|http, target, port?, expect_status?, keyword?, state: up|down, latency_ms?, detail}`, more or a malformed item gives 422) are service checks the agent probed itself. Each is upserted on the agent's node as a `tcp` or `http` check with `source: "agent"` and `remote_key` set to `key`, and its result goes through the normal check path, so history, the Services page, live events and alerts all work. The scheduler never probes them. A present list removes agent checks on that node that it no longer names (an empty list removes all) and an omitted key leaves them alone. Such a check only accepts alert settings and `enabled` through `PATCH /api/checks/{id}` and refuses `POST /api/checks/{id}/run` with 422. When the agent goes silent they are recorded as `unknown` with detail `agent offline`. None of these are kept in the stored last report. Returns 202 `{next_in_s, latest_version}` (`latest_version` is the newest agent release the server knows, null when unknown; `POST /api/agent/enroll` and `/enroll-key` carry it too), the agent's interval jittered by `GRIDHAVEN_AGENT_JITTER_PCT` (never below 5). 409 when the agent is not enrolled or the uid differs, 413 above 256 KiB, 429 with `Retry-After` beyond `GRIDHAVEN_AGENT_RATE_PER_MIN` reports a minute per token, and 429 `Server busy` with `Retry-After` when the global cap (`GRIDHAVEN_AGENT_INGEST_PER_S`, `GRIDHAVEN_AGENT_INGEST_BURST`) is reached. Samples are stamped with server time, buffered in memory and written as one batch within `GRIDHAVEN_AGENT_METRIC_FLUSH_MS` (readers flush first, so they show up at once), kept raw for `GRIDHAVEN_AGENT_METRICS_RAW_HOURS`, then as 5 min rollups for `GRIDHAVEN_AGENT_METRICS_5M_DAYS` and as hourly rollups for `GRIDHAVEN_AGENT_METRICS_DAYS`.

### Hardware

- `GET /api/nodes/{node_id}/specs` - the hardware installed in one node: `node_id`, `model_slug` (the catalog model, null when unset), `cpu_model`, `cpu_cores`, `cpu_threads`, `ram_installed_gb`, `ram_slots_total`, `ram_slots_free`, `sources` (field to `manual`, `agent`, `proxmox` or `snmp`; only non-null fields), `storage` (`id`, `device`, `kind` of `nvme`, `sata_ssd`, `hdd`, `emmc` or `other`, `size_gb`, `health` of `ok`, `warn`, `failed` or `unknown`, `source`), `nics` (`id`, `name`, `mac`, `speed_mbps`, `source`) and `updated_at`. A node with nothing stored returns nulls and empty lists; an unknown node gives 404. Readable with a session, an API token or a share key.
- `PUT /api/nodes/{node_id}/specs` - the same scalar fields, all optional, plus optional `storage` and `nics` lists (rows without `id` or `source`). Fields in the body are set with source `manual` and `null` clears the field and its source; absent fields are untouched. A given `storage` or `nics` list replaces only the `manual` rows; rows from other sources stay. Returns the GET body. Gives 422 for `cpu_cores` or `cpu_threads` outside 1 to 1024, threads below cores, `ram_installed_gb` outside 0 to 16384, `ram_slots_free` above `ram_slots_total` (also against stored values), `size_gb` of 0 or less, an unknown `kind` or `health`, or a MAC that does not parse (`-` or `:` separators are accepted and stored as lower-case `aa:bb:cc:dd:ee:ff`). Needs a session or API token.
- `GET /api/hardware` - `?zone_id=&tag=&sort=&dir=`; installed hardware across the fleet. `sort` is `name` (default), `cores`, `ram` or `storage`, `dir` is `asc` or `desc`; devices without a value sort last. `tag` is an exact, case-insensitive match on the node's `meta.tags`. Returns `{totals, rows}`. `totals` has `devices` (rows returned), `with_specs` (rows with any stored spec, storage or NIC), and the sums `cores`, `threads`, `ram_gb` and `storage_gb` over those. Rows are every server and NAS plus any node with stored specs, each with `node_id`, `name`, `canvas_id`, `zone_id`, `model_slug`, `cpu_model`, `cpu_cores`, `cpu_threads`, `ram_installed_gb`, `ram_slots_free`, `storage_gb`, `storage_count` and `nic_count`. Readable with a session, an API token or a share key.
- `GET /api/hardware.csv` - the same filters and rows as `/api/hardware`, as `text/csv` with `Content-Disposition: attachment; filename="hardware.csv"`. The header row is the row keys above.

## Examples

Health check:

```
curl http://localhost:8080/api/health
```

List canvases with a token:

```
curl -H "Authorization: Bearer <your-api-token>" http://localhost:8080/api/canvases
```

Create a node:

```
curl -X POST http://localhost:8080/api/canvases/1/nodes \
  -H "Authorization: Bearer <your-api-token>" \
  -H "Content-Type: application/json" \
  -d '{"type": "server", "label": "nas-01", "ip": "192.0.2.20"}'
```

Run a check now:

```
curl -X POST http://localhost:8080/api/checks/1/run \
  -H "Authorization: Bearer <your-api-token>"
```

Import dry run (nothing is written until `dry_run` is `false`):

```
curl -X POST http://localhost:8080/api/imports \
  -H "Authorization: Bearer <your-api-token>" \
  -H "Content-Type: application/json" \
  -d '{"canvas_id": 1, "format": "csv", "content": "type,label,ip\nserver,nas-01,192.0.2.20", "dry_run": true}'
```
