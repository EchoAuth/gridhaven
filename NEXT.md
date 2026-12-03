# 34h2 Agent self-update

## Goal
An agent that opts in with `GRIDHAVEN_SELF_UPDATE=1` gets an update offer from the server when it is
outdated. It downloads the bundle, checks its sha256, swaps it in atomically and exits so systemd
restarts it on the new version. It stays off under npx or Docker. No UI work in this milestone.

## Backend (`backend/gridhaven/`)
- `api/agent.py`: `ReportIn` gains `self_update: bool = False`. `ReportOut` gains
  `update: UpdateOffer | None = None`, where `UpdateOffer = {version: str, url: str, sha256: str}`.
- Offer only when all of these hold: `body.self_update` is true, `is_outdated(body.version, release.version)`,
  `release.sha256` is set (64 lowercase hex), and `settings.agent_dist_dir / "gridhaven-agent.mjs"` exists.
  `url` is the relative path `/agent/gridhaven-agent.mjs`, the route already served by `api/agent_files.py`.
- Add a helper `update_offer(version: str, self_update: bool) -> UpdateOffer | None` in `agent_release.py`
  and call it from `report()`. Enroll output stays unchanged.
- `backend/tests/test_agent_release.py`: add tests for offer present when outdated and opted in; absent
  when not opted in, when current, when sha256 is missing (pinned env version with no matching file),
  and when the bundle file is missing.

## Agent (`agent/`)
- `src/config.ts`: `selfUpdate: boolean` from `GRIDHAVEN_SELF_UPDATE` (`1`/`true`/`yes`), plus flag
  `--self-update`. Default is false.
- `src/client.ts`: `report()` returns `{ next_in_s: number; latest_version?: string | null;
  update?: { version: string; url: string; sha256: string } | null }`. Add
  `download(url: string): Promise<Uint8Array>` that resolves `url` against the base URL, caps the
  size at 20 MB (throws above it), and needs no auth header.
- New `src/selfupdate.ts`, built with injectable deps (fs ops, download, env, argv path) so it can be tested:
  - `selfUpdateBlocker(env, bundlePath, exists): string | null` returns the skip reason:
    `"npx"` when the path contains `/_npx/` or `npm_execpath` is set; `"docker"` when `/.dockerenv`
    exists or `GRIDHAVEN_IN_DOCKER=1`; `"not a bundle"` when the path does not end in `.mjs`.
  - `applyUpdate(offer, bundlePath, deps): Promise<"updated"|"skipped"|"failed">` does this: check that the
    offer sha256 is 64 hex; download; compute sha256 with `node:crypto`; on a mismatch log, record the
    error `self-update` and return "failed" without touching the file; otherwise write
    `<dir>/.gridhaven-agent.<rand>.tmp` (mode 0755), fsync, `rename` over the bundle, and return "updated".
    Any fs error (for example EACCES) removes the tmp file and returns "failed".
- `src/agent.ts`: send `self_update: cfg.selfUpdate && blocker === null` in every report. When the
  response has `update` and self-update is active, call `applyUpdate` at most once per offered version
  (do not retry a failed version until the process restarts). On "updated", log
  `updated to <v>, restarting` and return exit code 75 from `runAgent` (cli passes it to `process.exit`).
  On startup, log the blocker reason once if self-update was requested but is blocked.
- `agent/Dockerfile`: `ENV GRIDHAVEN_IN_DOCKER=1`.
- `agent/packaging/install.sh`: add an opt-in flag `--self-update` that writes `GRIDHAVEN_SELF_UPDATE=1` to the
  env file, `chown`s `$PREFIX` and the bundle to `$SVC_USER`, and adds `ReadWritePaths=$PREFIX` to the
  unit. Keep `Restart=on-failure` (exit 75 counts as a failure, so systemd restarts the agent). Without the flag,
  nothing changes. Keep the script shellcheck-clean.
- `agent/src/cli.ts` help text: document `--self-update`.
- Tests: new `agent/tests/selfupdate.test.ts` covers blockers, the success path with the rename, the sha
  mismatch that leaves the original intact, the EACCES path that cleans up tmp, and a bad offer sha.
  `agent/tests/agent.test.ts` covers exit code 75 after an update, the `self_update` flag in the body, and no second
  attempt for a failed version. `config.test.ts` covers the env and flag parsing.

## Docs
- `docs/agent.md`: a "Self-update" section (opt-in, checksum, exits 75 for the systemd restart, skipped in npx and
  Docker so update the image there, installer `--self-update`), plus a config table row.

## Acceptance criteria
1. `cd backend && ruff check . && ruff format --check . && pytest` passes, including the new offer tests.
2. `cd agent && npm run lint && npm run typecheck && npm test && npm run build` passes.
3. `shellcheck agent/packaging/install.sh` is clean, and `sh agent/packaging/install.sh --help` lists
   `--self-update`.
4. A report with `version: "0.0.1"`, `self_update: true` against a dist dir whose `version.json` has
   `0.1.0` and a sha returns `update.url == "/agent/gridhaven-agent.mjs"` and the same sha256.
5. A report without `self_update` never contains a non-null `update`.
6. A sha mismatch never modifies the bundle file (asserted in vitest by comparing bytes).
7. The existing frontend checks still pass (`cd frontend && npm run lint && npm test`).
8. Commit: `feat: Agent self-update (34h2)`.
