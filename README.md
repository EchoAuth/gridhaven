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

## API tokens

Create a token under `POST /api/tokens` (signed in as admin; the secret is shown once), then send it as a Bearer header:

```sh
curl -H "Authorization: Bearer gh_..." http://localhost:8080/api/canvases
```

A read-only share link (`POST /api/share`) works the same way with `X-Share-Key` or `?share=`. Locked out? Run `gridhaven reset-admin --password-stdin`.

## License

MIT. See [LICENSE](LICENSE).
