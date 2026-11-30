# System info and tunnel status backend (19a)

## Goal
Back the Settings screen (19b) with one admin-only endpoint that reports app info and the
Cloudflare Tunnel state read from cloudflared's metrics server, and add typed frontend client
methods for system, tokens and share. No UI in this milestone. The tunnel token must never
appear in any response, log line or error message.

## Files
- `backend/gridhaven/config.py`: add `tunnel_metrics_url: str = ""` (env `GRIDHAVEN_TUNNEL_METRICS_URL`)
  and `tunnel_timeout_s: float = 2.0`.
- `backend/gridhaven/tunnel.py` (new): `async def tunnel_status(settings) -> TunnelStatus`.
- `backend/gridhaven/api/system.py` (new): `router = APIRouter(prefix="/system", tags=["system"])`,
  `GET ""` using `UserDep` (session or API token; share key gets 403 like `/api/share`).
- `backend/gridhaven/main.py`: include `system.router` in the `protected` router; record process start
  time (module-level `STARTED_AT = time.monotonic()` in `system.py` is fine).
- `backend/tests/test_system.py` (new).
- `.env.example`: add `GRIDHAVEN_TUNNEL_METRICS_URL=` with a comment
  `# cloudflared metrics, e.g. http://cloudflared:2000 (Docker) or http://127.0.0.1:20241 (bare metal)`.
- `frontend/src/api/types.ts`, `frontend/src/api/client.ts`, `frontend/src/api/client.test.ts`.

## Tunnel logic (`tunnel.py`)
- `configured = bool(settings.cf_tunnel_token) or bool(settings.tunnel_metrics_url)`.
- No metrics URL and no token: `state="not_configured"`, no HTTP call.
- Token set but no metrics URL: `state="unknown"`, `detail="Set GRIDHAVEN_TUNNEL_METRICS_URL to read tunnel state"`.
- Otherwise `httpx.AsyncClient(timeout=tunnel_timeout_s)`:
  1. `GET {url}/ready`: 200 with JSON `readyConnections > 0` -> `connected`; 503 or `readyConnections == 0`
     -> `disconnected`. Take `connections` from `readyConnections`.
  2. If `/ready` is 404, fall back to `GET {url}/metrics` and parse the Prometheus line
     `cloudflared_tunnel_ha_connections <n>` (ignore `#` lines); n > 0 -> `connected`, else `disconnected`.
  3. Connection error / timeout / other status -> `state="unreachable"`, `detail` = short class name
     message (e.g. "ConnectError"), never the URL query or token.
- Strip trailing `/` from the URL. Only report `metrics_url` scheme+host+port (no userinfo/query).

## API shape
`GET /api/system` -> 200
```json
{"app_name":"Gridhaven","version":"0.1.0","python":"3.12.x","database":"sqlite",
 "data_dir":"/data","checks_enabled":true,"uptime_s":123,"started_at":"<iso8601 UTC>",
 "tunnel":{"configured":true,"state":"connected","connections":4,
           "metrics_url":"http://cloudflared:2000","detail":null,"checked_at":"<iso8601 UTC>"}}
```
`state` is one of `not_configured | unknown | connected | disconnected | unreachable`.
Pydantic response models `TunnelOut`, `SystemOut` so it shows in OpenAPI under tag `system`.

## Frontend client
- types: `SystemInfo`, `TunnelState` (string union), `TunnelInfo`, `ApiTokenInfo`
  (`id,name,prefix,created_at,last_used_at`), `ApiTokenCreated` (+`token`), `ShareState`
  (`enabled, created_at, key?`).
- `api.system.get()`, `api.tokens.list()`, `api.tokens.create(name)`, `api.tokens.revoke(id)`,
  `api.share.get()`, `api.share.enable()` (POST, also used for rotate), `api.share.disable()`.

## Acceptance criteria
1. `make lint test build` (or ruff + pytest + eslint + vitest + vite build) all green.
2. pytest with `respx` or a monkeypatched `httpx` transport (no real network) covers: not_configured
   (no HTTP call made), unknown, `/ready` 200 with 4 connections -> connected/4, `/ready` 503 ->
   disconnected, `/ready` 404 + metrics `cloudflared_tunnel_ha_connections 2` -> connected/2,
   connect error -> unreachable.
3. With `CF_TUNNEL_TOKEN=secret-tunnel-token-xyz` set, the raw response text of `/api/system`
   does not contain `secret-tunnel-token-xyz` in any state (test asserts this).
4. `/api/system` returns 401 anonymous, 403 with a valid share key, 200 with session and with Bearer token.
5. `/api/system` appears in `/openapi.json` under tag `system`.
6. vitest: client methods call the right method + path (`GET /api/system`, `POST /api/tokens` with
   `{"name":...}`, `DELETE /api/tokens/3`, `POST`/`DELETE /api/share`).
7. No changes to the existing `/settings` placeholder route; that is 19b.
