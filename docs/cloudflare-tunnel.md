# Cloudflare Tunnel

## What it gives you

A Cloudflare Tunnel publishes Gridhaven on a public HTTPS hostname without opening any inbound
port on your router or firewall. The `cloudflared` agent on your side dials out to Cloudflare, and
Cloudflare forwards requests for your hostname back through that connection.

## 1. Create the tunnel

1. Open the Cloudflare Zero Trust dashboard.
2. Go to Networks > Tunnels and choose Create a tunnel.
3. Pick the Cloudflared connector type and name the tunnel.
4. Copy the token shown on the install screen. Treat it like a password and never commit it.
   In this guide it appears as `<your-tunnel-token>`.

## 2. Add a public hostname

In the tunnel's Public Hostname tab, add a route:

- Subdomain and domain: the address people will visit, for example `grid.example.com`.
- Service type: `HTTP`.
- URL: `app:8080` for Docker (`app` is the compose service name), or `localhost:8080` for LXC and
  bare metal. If you changed `GRIDHAVEN_PORT`, use that port instead of 8080.

## 3. Docker

Add these lines to `.env` next to `docker-compose.yml`:

```
CF_TUNNEL_TOKEN=<your-tunnel-token>
COMPOSE_PROFILES=tunnel
GRIDHAVEN_TUNNEL_METRICS_URL=http://cloudflared:2000
```

Then start the stack:

```
docker compose up -d
```

The compose file runs cloudflared with `--metrics 0.0.0.0:2000`, which is what the metrics URL
above points at. The `tunnel` profile keeps cloudflared off until you ask for it.

## 4. LXC and bare metal

Rerun the installer with your token, either as a flag or as an environment variable:

```
sudo scripts/install.sh --tunnel-token <your-tunnel-token>
sudo CF_TUNNEL_TOKEN=<your-tunnel-token> scripts/install.sh
```

The installer adds a `cloudflared.service` unit that serves metrics on `127.0.0.1:20241`. Set this
in the Gridhaven environment file (see [configuration](configuration.md)) and restart the service:

```
GRIDHAVEN_TUNNEL_METRICS_URL=http://127.0.0.1:20241
```

On Proxmox, run the same installer command inside the container, or rerun
`scripts/proxmox-lxc.sh update --ctid <id>` from the host.

## 5. Mark cookies secure

Once the app is reached over HTTPS, set `GRIDHAVEN_COOKIE_SECURE=true` so the session cookie is only
sent over encrypted connections.

## 6. Verify

Open Settings and look at the Tunnel card. It shows Connected when cloudflared reports at least one
live connection. The token itself is never displayed anywhere in the app.

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Card shows "Not configured" | Neither a token nor a metrics URL is set. Set `GRIDHAVEN_TUNNEL_METRICS_URL` and, for Docker, the token. |
| Card shows "Disconnected" | cloudflared is running but has no live connection to Cloudflare. Check the token and outbound network access. |
| Card shows "Unreachable" | The metrics URL is wrong or cloudflared is down. Check `docker compose logs cloudflared` or `journalctl -u cloudflared`. |
| 502 at the public hostname | The service URL in the public hostname is wrong. Use the URL from step 2. |
