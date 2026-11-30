# Auth backend core (18a)

## Goal
Single admin account with argon2 password, first-run setup, login/logout and a signed session
cookie. Every `/api` route except `health`, `meta`, `auth/*` and `/api/docs`/`openapi.json` returns
401 without a valid session. Backend only; no UI work in this milestone (frontend untouched).

## Files
- `backend/pyproject.toml`: add dependency `argon2-cffi`.
- `backend/gridhaven/config.py`: add `session_days: int = 14`, `cookie_secure: bool = False`.
- `.env.example`: add `GRIDHAVEN_SESSION_DAYS=14`, `GRIDHAVEN_COOKIE_SECURE=false` (comment: set true behind HTTPS/tunnel).
- `backend/gridhaven/auth/__init__.py` (new package):
  - `hash_password(pw) -> str`, `verify_password(hash, pw) -> bool` (argon2 `PasswordHasher`; never raise on mismatch).
  - `make_session(user, settings) -> str` and `read_session(value, settings) -> int | None` (user id).
    Stateless token: base64url of `"{user_id}.{issued_unix}.{fp}"` + `.` + HMAC-SHA256 hex signature
    keyed by `settings.secret_key`; `fp` = first 16 hex chars of sha256(user.password_hash) so a password
    change invalidates sessions. Reject bad signature (use `hmac.compare_digest`), expired
    (`session_days`), or fp mismatch. Stdlib only, no itsdangerous.
  - Cookie name constant `SESSION_COOKIE = "gh_session"`; attributes HttpOnly, SameSite=Lax, Path=/,
    Max-Age = session_days*86400, Secure = `cookie_secure`.
- `backend/gridhaven/api/deps.py`: add `current_user(request, session) -> User` dependency (401
  `{"detail": "Not authenticated"}` if missing/invalid) and `UserDep` alias.
- `backend/gridhaven/api/auth.py` (new router, tag `auth`, prefix `/auth`).
- `backend/gridhaven/main.py`: include auth router (public); include canvases, zones, nodes, links,
  checks, discovery, imports, pages, events with `dependencies=[Depends(current_user)]`; add `auth`
  to `OPENAPI_TAGS`. health and meta stay public. SPA fallback stays public.
- `backend/tests/conftest.py`: `client` fixture now runs setup (`admin` / `correct-horse-battery`)
  so it is authenticated; add `anon_client` fixture (no setup, no cookie). All existing tests must pass
  unchanged except where they build their own `TestClient` (test_health, test_scheduler): fix those only
  if they hit protected routes.
- `backend/tests/test_auth.py` (new).

## API
- `GET /api/auth/status` -> 200 `{"setup_required": bool, "authenticated": bool, "username": str|null}`
- `POST /api/auth/setup` body `{"username": str 1-80, "password": str >= 10}` -> 201 `{"username"}`
  and sets the cookie; 409 `{"detail": "Admin already exists"}` if any user exists; 422 on validation.
- `POST /api/auth/login` body `{"username","password"}` -> 200 `{"username"}`, sets cookie, updates
  `last_login_at`; 401 `{"detail": "Invalid username or password"}` (same message for both cases).
  Before setup: 409 `{"detail": "Setup required"}`.
- `POST /api/auth/logout` -> 204, deletes the cookie (works even when not logged in).
- `POST /api/auth/password` (requires session) body `{"current_password","new_password" >= 10}` -> 204,
  re-issues the cookie; 401 if current password is wrong.
- Password hashes never appear in any response or log line.

## Acceptance criteria (pytest)
1. Fresh DB: `/api/auth/status` reports `setup_required: true, authenticated: false`.
2. `anon_client` GET `/api/canvases` -> 401; GET `/api/health` and `/api/meta` -> 200;
   GET `/api/openapi.json` -> 200 and lists the `auth` tag.
3. Setup -> 201, cookie `gh_session` set with HttpOnly and SameSite=Lax; status then
   `authenticated: true`; second setup -> 409; password of 9 chars -> 422.
4. Stored `password_hash` starts with `$argon2`.
5. Login with wrong password -> 401; right password -> 200 and `/api/canvases` -> 200.
6. Logout -> 204, then `/api/canvases` -> 401.
7. Tampered cookie (one char changed) -> 401; cookie older than `session_days` (monkeypatch time) -> 401.
8. After `POST /api/auth/password`, the old cookie value -> 401, the new one -> 200, old password login -> 401.
9. `/api/events` (SSE) without a session -> 401.
10. `ruff check`, `ruff format --check` (if used in CI), full `pytest`, and frontend `npm run lint`,
    `npm test`, `npm run build` all green.

## Out of scope
API tokens, share link, CLI reset (18b); any frontend change (18c).
