# Security policy

## Supported versions

Security fixes go into the latest release and the `main` branch. Older versions are not patched.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

- Use GitHub's private vulnerability reporting: **Security** tab, then **Report a vulnerability**.
- Or email [contact@echoauth.dev](mailto:contact@echoauth.dev) with the subject `Gridhaven security`.

Include the version, how you run Gridhaven, the steps to reproduce, and what an attacker gains. A
proof of concept helps. This is a small project: expect an answer within a few days, and a fix on a
best-effort basis. Please give us time to ship a fix before you publish details.

## Hardening your deployment

- Create the admin account right after the first start, before the port is reachable from outside.
  Set `GRIDHAVEN_SETUP_TOKEN` to require a token for that step.
- Set `GRIDHAVEN_SECRET_KEY` to a long random value (`openssl rand -hex 32`). It signs sessions and
  encrypts stored SNMP credentials. Gridhaven refuses to start with the placeholder from
  `.env.example`.
- Serve it over HTTPS (a reverse proxy or the Cloudflare tunnel) and set `GRIDHAVEN_COOKIE_SECURE=true`.
- Failed logins are rate limited, see `GRIDHAVEN_LOGIN_MAX_FAILURES` in
  [docs/configuration.md](docs/configuration.md).
- Keep the read-only share link and API tokens secret, and revoke tokens you no longer use.
- Mount the Docker socket into the node agent only if you want container reporting: it gives the
  agent full control of Docker.
