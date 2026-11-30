# Gridhaven

A self-hosted network canvas for mapping devices, links and zones, with live status checks and
per-device documentation. This repository is at the scaffold stage; the full README comes later.

## Development

- `make install` - install backend (editable, with dev extras) and frontend dependencies
- `make lint` - ruff and eslint, plus the TypeScript typecheck
- `make test` - pytest and vitest
- `make build` - build the frontend into `frontend/dist`
- `make dev-backend` - run the API on port 8080 with reload
- `make dev-frontend` - run the Vite dev server (proxies `/api` to port 8080)

## License

MIT. See [LICENSE](LICENSE).
