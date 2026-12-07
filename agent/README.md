# gridhaven-agent

Reports a host's health to a Gridhaven main station. Needs Node 22 or newer.

## Try it

```sh
npx gridhaven-agent doctor --url https://gridhaven.example --token gha_...
npx gridhaven-agent --url https://gridhaven.example --token gha_... --name vps-1
```

## Install as a service

On a systemd host, run the one-liner from the Add agent dialog in Gridhaven:

```sh
curl -fsSL https://gridhaven.example/agent/install.sh | sh -s -- --url https://gridhaven.example --token gha_... --name vps-1
```

It downloads the agent from your station, checks its sha256, and sets up a hardened
`gridhaven-agent.service` running as its own user.

## Docker

```sh
docker run -d --name gridhaven-agent --restart unless-stopped --pid host --network host \
  -v /proc:/host/proc:ro -v /:/host:ro,rslave -v /etc/machine-id:/host/etc/machine-id:ro \
  -v gridhaven-agent-state:/var/lib/gridhaven-agent \
  -e GRIDHAVEN_URL=https://gridhaven.example -e GRIDHAVEN_AGENT_TOKEN=gha_... \
  ghcr.io/echoauth/gridhaven-agent:latest
```

A compose file is in [examples/agent-compose.yml](../examples/agent-compose.yml).

Full options and troubleshooting: [docs/agent.md](../docs/agent.md).
