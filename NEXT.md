# API tokens, share link and reset-admin (18b)

## Goal
Backend only. Add Bearer API tokens, a read-only share key, and a `gridhaven reset-admin` CLI.
Existing session auth (18a) stays unchanged. No frontend changes. No new migration needed:
`ApiToken` (models/auth.py) and `Setting` (models/setting.py) tables already exist.

## Files
- `backend/gridhaven/auth/__init__.py`: add `new_secret(prefix) -> str` (`prefix + secrets.token_urlsafe(32)`),
  `hash_secret(s) -> str` (sha256 hex; secrets are high-entropy so no argon2 here).
- `backend/gridhaven/api/deps.py`: replace `current_user` with `current_principal(request, session) -> Principal`
  (dataclass `kind: Literal["session","token","share"]`, `user: User | None`). Order:
  1. session cookie (existing logic) -> `session`;
  2. `Authorization: Bearer gh_...` -> lookup `ApiToken.token_hash == hash_secret(value)`, `revoked=False`;
     set `last_used_at` (commit at most once per minute per token) -> `token`, user = the single admin;
  3. share key from header `X-Share-Key` or query param `share` (EventSource cannot send headers),
     compared with `hmac.compare_digest` on hashes -> `share`.
  None match -> 401 `Not authenticated`. Keep `UserDep` = principal that is `session` or `token` (403 for share).
  Add `ReadDep`: any principal, but `share` only for GET/HEAD (else 403 `Read-only share link`).
- `backend/gridhaven/main.py`: protected router uses `current_principal` + share rule. Share may only GET
  canvases, zones, nodes, links, checks (incl. results), pages, events. Share on `/api/discovery*`,
  `/api/imports*`, `/api/tokens*`, `/api/share*` -> 403. Implement as a router-level dependency that
  checks `request.url.path` prefix, not per-route edits.
- `backend/gridhaven/api/tokens.py` (new, tag `tokens`, requires `UserDep`):
  - `POST /api/tokens` body `{"name": str 1..80}` -> 201
    `{"id","name","prefix","created_at","last_used_at":null,"token":"gh_..."}`. `token` returned only here.
    `prefix` = first 8 chars after `gh_`. Store only hash.
  - `GET /api/tokens` -> list of `{"id","name","prefix","created_at","last_used_at"}`, non-revoked, newest first.
    Never includes `token` or `token_hash`.
  - `DELETE /api/tokens/{id}` -> 204 (sets `revoked=True`); unknown or already revoked -> 404.
- `backend/gridhaven/api/share.py` (new, tag `share`, requires `UserDep`). Stored in `Setting` key
  `share_link` as `{"key_hash": str, "created_at": iso}`; absent = disabled.
  - `GET /api/share` -> `{"enabled": bool, "created_at": str|null}` (never the key).
  - `POST /api/share` -> 201 `{"enabled": true, "created_at", "key": "ghs_..."}`; enables or rotates
    (old key stops working immediately). Key shown only in this response.
  - `DELETE /api/share` -> 204, disables.
- `backend/gridhaven/api/auth.py`: `/api/auth/status` adds `"share": bool` = true when a valid share key
  was sent (header or query) and no session. Status stays public.
- `backend/gridhaven/cli.py`: subcommand `reset-admin [--username NAME] [--password-stdin] [--revoke-tokens]`.
  Migrates first (like others). Reads password from stdin when flag set, else `getpass` twice (must match).
  Min length 10 (same as setup). If no user exists: create it with `--username` (required then).
  If one exists: set new hash, optionally rename. Changing the hash invalidates old sessions
  (fingerprint already does this). `--revoke-tokens` revokes all tokens. Exit 1 with message on error.
  Prints `Admin password reset for <username>.`; never prints the password.
- Tests: `backend/tests/test_tokens.py`, `backend/tests/test_share.py`, `backend/tests/test_cli_reset_admin.py`.
  Use existing `client` / `anon_client` fixtures from conftest.
- `.env.example`: no change. `README.md`: one short "API tokens" paragraph with a curl example.

## Acceptance criteria (pytest)
1. Create token -> response has `token` starting `gh_`; DB row has no plaintext (assert secret not in `token_hash`).
2. List never contains `token`/`token_hash`; revoked tokens disappear from list.
3. `anon_client` with `Authorization: Bearer <token>` can GET `/api/canvases` and POST a canvas (200/201);
   after DELETE the same header gives 401; garbage bearer gives 401; `last_used_at` set after use.
4. Bearer can call `/api/tokens` (UserDep), but share key cannot (403).
5. Share: disabled by default (`enabled:false`); POST returns `key`; `anon_client` with `X-Share-Key`
   GETs `/api/canvases`, `/api/canvases/{id}/nodes`, `/api/pages` -> 200; same key via `?share=` works;
   POST/PATCH/DELETE with key -> 403; GET `/api/discovery/scans` or `/api/tokens` with key -> 403.
6. Rotate: old key -> 401, new key -> 200. DELETE disables: key -> 401. `GET /api/share` never has `key`.
7. `/api/auth/status` with valid share key and no cookie -> `"share": true, "authenticated": false`.
8. CLI: `main(["reset-admin","--password-stdin"])` with monkeypatched stdin resets the hash; old password
   login fails, new succeeds; an old session cookie now gets 401; short password -> exit 1;
   no user + no `--username` -> exit 1; `--revoke-tokens` revokes all tokens.
9. All existing tests pass; `ruff check` and `ruff format --check` clean; OpenAPI shows tags `tokens`, `share`.
10. Do not create files under `.github/workflows/`.
