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

Full options and troubleshooting: [docs/agent.md](../docs/agent.md).
