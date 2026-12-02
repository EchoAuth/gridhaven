# Alerts

Gridhaven can send a message when a check keeps failing, and another when it recovers. Alerts are
opt-in: no service sends anything until you switch it on and add at least one target.

Open the page at `/alerts` in the sidebar under Monitor. The routes are listed in
[api.md](api.md#alerts). All alert routes need a signed-in user or an API token.

## How an alert works

1. A check fails. After `alert_threshold` failures in a row, an alert opens.
2. The alert waits `GRIDHAVEN_ALERT_FOLD_GRACE_S` seconds (default 30), so that services behind a
   failed device can fold under it. See [Root-cause folding](#root-cause-folding).
3. One message per target goes into the outbox.
4. When the check passes again, the alert resolves and a recovery message follows, if recovery
   messages are on and a down message was sent.

Alerts are recorded even when the master switch is off. Only sending is paused.

## Master switch

The master switch turns all sending on or off.

- Setting: the switch on the Alerts page, stored in the database (`PUT /api/alerts/master`).
- Environment default: `GRIDHAVEN_ALERTS_ENABLED` (default `true`), used while no setting is stored.

The stored setting wins over the environment. `GET /api/alerts/master` returns `source: setting`
or `source: env` so you can see which one applies. While the switch is off, messages wait in the
outbox and go out once it is on again. The sender runs inside the check scheduler, so
`GRIDHAVEN_CHECKS_ENABLED` must be on too.

## Per-service "Alert me"

Each check has an "Alert me" switch, off by default. Turn it on in the device drawer on the
Canvas, on the Services page, or in bulk (see [Bulk enable](#bulk-enable)). A check with the
switch off never opens an alert unless a [rule](#rules) matches it.

| Setting | Default | Meaning |
| --- | --- | --- |
| Threshold (`alert_threshold`) | 3 | Consecutive failures before an alert opens. 1 to 20. |
| Recovery (`alert_recovery`) | on | Send a message when the check recovers. |
| Cooldown (`alert_cooldown_s`) | 900 | Seconds after a recovery during which a new failure reopens the old alert and sends no new down message. 0 to 86400. |
| Quiet hours (`alert_quiet_start`, `alert_quiet_end`) | none | A daily window as `HH:MM`. Set both or neither. Messages due inside the window are held until it ends. |
| Targets (`alert_target_ids`) | every enabled target | Limit the check to some targets. |

Quiet hours are read in the server timezone, `GRIDHAVEN_TIMEZONE` (default `UTC`). A window may
cross midnight, for example 22:00 to 07:00.

## Targets

A target is a place to send messages. Add targets on the Alerts page. Disabled targets are skipped.
Config is stored as plain JSON. The secret is encrypted and never returned; the API only reports
`secret_set`. To change a secret, send a new one; leave it out to keep the stored one.

| Kind | Config fields | Secret fields |
| --- | --- | --- |
| `log` | none | none |
| `webhook` | none | `url` (http or https), required |
| `discord` | `username` (optional) | `url` (https), required |
| `slack` | none | `url` (https), required |
| `telegram` | `chat_id`, required | `token`, required |
| `ntfy` | `topic` (required), `server` (default `https://ntfy.sh`), `priority` 1 to 5 | `token`, optional |
| `gotify` | `server` (required), `priority` 0 to 10 | `token`, required |
| `smtp` | `host`, `port`, `from_addr`, `to_addrs` (1 to 10 addresses), all required; `username` and `tls` (`starttls` by default, `ssl` or `none`) optional | `password`, optional; login only happens with a password |

A missing or unknown field returns 422 and names the field. A duplicate target name returns 409.

### Send test

Use "Send test" on a target to send a message now. The result is `sent` or `failed`, with the
error text. A test needs no alert and works with the master switch off. A check's own "Send test"
sends to the targets that check uses, whether or not its switch is on. Test sends are stored as
`test` messages.

## Rules

A rule widens who alerts. A check alerts when its own switch is on or an enabled rule matches it.

| Scope | Matches |
| --- | --- |
| `everything` | Every check. |
| `zone` | Checks on devices in one zone. |
| `tag` | Checks on devices that carry the tag, ignoring case. |
| `service` | One check. |

A rule may name `target_ids`. Left empty, it uses every enabled target. A check's own target list
always wins over a rule. Rule names are unique. A rule that points at a missing zone or check is
refused with 422.

## Root-cause folding

Devices can have a parent, for example a VM on its host. When a check opens an alert and a parent
or a further ancestor already has an open alert, the new alert folds under it: it records the
root alert and sends no message of its own. If the parent fails after the children did, the
children's open alerts fold under it then, and their pending down messages are cancelled. The
Alerts page shows folded alerts under their root. Folding follows up to 8 levels.

## Outbox, retry and backoff

Messages wait in an outbox and go out in order of due time. If a send fails, the message is tried
again after 30 seconds, then 60, 120 and so on, doubling each time. After
`GRIDHAVEN_ALERT_MAX_ATTEMPTS` attempts (default 6) it is marked `failed` and the error stays on
the message. A message for a target that was disabled or deleted is cancelled. Open an alert to
see its messages, attempts and last error.

## YAML export

`GET /api/alerts/export.yaml` returns the setup as text: targets, rules, switched-on checks and
the master switch. It is meant for review and for keeping in version control. Secrets are never
included, and target config is exported as stored. Targets are referred to by name.

```yaml
targets:
- name: ops-chat
  kind: slack
  enabled: true
  config: {}
rules:
- name: core network
  enabled: true
  scope: tag
  zone: null
  tag: core
  check: null
  targets:
  - ops-chat
checks:
- label: tcp 192.0.2.10:443
  threshold: 3
  recovery: true
  cooldown_s: 900
  quiet_start: '22:00'
  quiet_end: '07:00'
  targets: null
master_enabled: true
```

The export is read-only. You cannot import it back.

## Bulk enable

To switch alerts on or off for many checks at once, use one selector:

- A selection of services on the Services page, or "Enable more" on the Alerts page.
- A zone.
- A tag.

Only the "Alert me" switch changes. Thresholds and the other settings stay as they are. Over the
API, `POST /api/checks/alert-switch` takes exactly one of `check_ids`, `zone_id` or `tag`, and an
optional `canvas_id` to narrow a zone or tag.

```sh
curl -X POST http://localhost:8080/api/checks/alert-switch \
  -H "Authorization: Bearer <your-api-token>" \
  -H "Content-Type: application/json" \
  -d '{"enabled": true, "tag": "core"}'
```
