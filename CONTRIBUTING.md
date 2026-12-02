# Contributing

Thanks for helping with Gridhaven. This page covers how to get a working checkout and what a good
pull request looks like.

## Prerequisites

- Python 3.12
- Node 20 or newer
- shellcheck, for the shell scripts

## Setup

```
make install
```

This installs the backend in editable mode with dev tools, and the frontend with `npm ci`.

Run the two halves side by side in separate terminals:

```
make dev-backend
make dev-frontend
```

The backend listens on port 8080 and the frontend dev server proxies to it.

## Checks

```
make lint test build
make shellcheck
```

`make lint` runs ruff and the frontend lint and typecheck. `make test` runs pytest and the frontend
tests. `make build` produces the frontend bundle. `make test-scripts` also runs the installer tests.

Canvas layout has a browser check that CI does not run (it needs the backend and Chromium). After
`make build`, run it from `frontend/` when you touch the canvas or the auto-layout engine:

```
cd frontend && npm run build && npm run check:layout
```

It starts a throwaway backend with the demo seed, opens the demo canvas at 1440x900 and fails if any
two devices or zones overlap or a device sits outside its zone. Set `CHROMIUM_PATH` if Chromium is not
at `/usr/bin/chromium`. It writes `docs/screenshots/canvas-layout-after.png`.

## Repository layout

- `backend/gridhaven/` - the FastAPI app: `api/` routes, `models/`, `schemas/`, `checks/`,
  `discovery/`, `imports/`, and the `migrations/` folder.
- `backend/tests/` - pytest suite.
- `frontend/` - the web UI.
- `scripts/` - the installer, the Proxmox script, release packaging and their tests.
- `docs/` - operator documentation.
- `ci/workflows/` - CI definitions. See the README for how they are used.

## Database migrations

Change the models, then generate a migration from `backend/`:

```
alembic revision --autogenerate -m "describe the change"
```

Read the generated file before committing it. `gridhaven migrate` applies migrations.

## Commit and PR conventions

- Use Conventional Commits titles, such as `feat: add node search` or `fix: keep scan progress`.
- Include tests with your change. A pull request without them will be asked to add some.
- Keep the docs in `docs/` in step with the code; a test checks that every setting and route is listed, and `python3 scripts/check-links.py` checks relative links and anchors.

## UI changes

- Use the design tokens. Do not add colours outside them.
- Keep spacing on the 4/8 px scale.
- Do not use emoji as icons.

## Licence

Gridhaven is released under the MIT licence. By contributing you agree your work is released under
the same terms.
