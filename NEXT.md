# 32c2a. Alert target kinds and per-service Send test

## Goal
Add Discord, Slack, Telegram, ntfy, Gotify and SMTP alert targets next to `log` and `webhook`.
Each kind validates its own config and secret. Secrets are encrypted at rest and never returned.
Add a per-service "Send test" endpoint. Backend and typed client only. No UI and no migration:
`alert_targets.kind` is a non-native String(16) enum.

## Files
- `backend/gridhaven/models/alert.py`: add `AlertKind` values `discord slack telegram ntfy gotify smtp`.
- `backend/gridhaven/schemas/alert.py`: change `TargetSecret` to an optional-field model:
  `url`, `token`, `password` (all `str | None`, max 2000). Add `KIND_RULES` (see below).
- `backend/gridhaven/api/alerts.py`: change `_seal(kind, secret, config)` to validate per kind
  and encrypt only the non-null fields as JSON. Add `_validate_config(kind, config)` and call it
  on create and on PATCH (PATCH validates config against the stored kind). Errors use `unprocessable`.
- `backend/gridhaven/alerts/senders.py`: add `send_discord`, `send_slack`, `send_telegram`,
  `send_ntfy`, `send_gotify`, `send_smtp`, and register them in `SENDERS`. Reuse one private
  `_post(url, *, json=None, content=None, headers=None, label)` helper that maps httpx errors to
  `SendError` without echoing URLs or tokens, like `send_webhook`.
- `backend/gridhaven/api/checks.py`: `POST /api/checks/{check_id}/alert-test` -> `list[AlertTargetTest]`.
- `frontend/src/api/types.ts`, `client.ts`: extend `AlertTargetKind`, update `AlertTargetCreate.secret`
  to `{url?, token?, password?}`, add `AlertTargetTest.target_id?`/`target_name?`, and add
  `api.checks.alertTest(id)`. Update `client.test.ts`.
- `docs/api.md`, `docs/configuration.md`: a table of the kinds with their config and secret fields.
- Tests: `backend/tests/test_alert_senders.py` (new) and additions to `test_api_alerts.py`.

## Kind rules (config is stored plain; secret is encrypted)
| kind | config (required / optional) | secret (required) | request |
|---|---|---|---|
| discord | - / `username` | `url` (https) | POST url `{"content": text, "username"?}` |
| slack | - | `url` (https) | POST url `{"text": text}` |
| telegram | `chat_id` (str) | `token` | POST `https://api.telegram.org/bot{token}/sendMessage` `{"chat_id", "text"}` |
| ntfy | `server` (http/https, default `https://ntfy.sh`), `topic` / `priority` 1-5 | `token` optional | POST `{server}/{topic}` with the text as the body, `Title: Gridhaven`, `Priority`, plus `Authorization: Bearer` only when a token is set |
| gotify | `server` (http/https) / `priority` 0-10 | `token` | POST `{server}/message` with header `X-Gotify-Key`, body `{"title":"Gridhaven","message","priority"}` |
| smtp | `host`, `port` (1-65535), `from_addr`, `to_addrs` (list of 1-10 emails) / `username`, `tls`: `starttls`, `ssl` or `none` (default `starttls`) | `password` optional | stdlib `smtplib` in `asyncio.to_thread`, subject `Gridhaven: <first line>`, timeout `TIMEOUT_S` |
| webhook/log | unchanged | unchanged | unchanged |

A Telegram error must never include the bot token. Map `smtplib.SMTPException` and `OSError` to
`SendError(f"smtp failed: {type(exc).__name__}")`. Add `SMTP_FACTORY` module hooks
(`smtplib.SMTP`, `smtplib.SMTP_SSL`) that tests can monkeypatch, alongside `HTTP_TRANSPORT`.
Any status >= 400 raises `SendError("<kind> answered HTTP <code>")`.

## Per-service Send test
`POST /api/checks/{id}/alert-test`: 404 if the check is unknown. Targets are
`check.alert_target_ids` if set, otherwise every enabled target. If there are no targets, return 422
`"no alert targets configured"`. Each target is sent one test message reading
`TEST: Gridhaven alert for <node label> <kind> <target>`. Each one is stored as an `AlertMessage`
(kind `test`, sent or failed) through the same path as `test_target`, so factor out a shared helper.
The endpoint works whether or not `alert_enabled` is set on the check.
Response: `[{target_id, target_name, status: "sent"|"failed", detail}]`. The existing target test
response also gains `target_id` and `target_name`.

## Acceptance criteria (all tests must use MockTransport or a fake SMTP class, no network)
1. Each new kind posts the exact URL, headers and JSON/body shown above (one test per kind).
2. Creating a target with a missing required config or secret field returns 422 with a message
   naming the field. A non-http(s) Discord/Slack URL or ntfy/Gotify server returns 422.
3. `GET /api/alert-targets` never contains the URL, token or password values. A test asserts that
   the raw secret strings appear nowhere in the response text. `secret_set` is true when stored.
4. A PATCH with only `config` keeps the old secret. A PATCH with `secret` replaces it.
5. A Telegram HTTP failure produces a `last_error` that does not contain the token (test asserts it).
6. SMTP: the fake server records starttls/login/send_message calls. `tls=ssl` uses the SSL factory.
   With no password, login is skipped.
7. The check alert-test sends to the selected targets only, stores the `AlertMessage` rows and
   returns per-target statuses. With no targets it returns 422, and an unknown check returns 404.
8. `ruff check`, `ruff format --check`, `pytest`, and frontend lint/typecheck/vitest/build all pass.
