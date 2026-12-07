# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.1.0] - 2026-12-07

First release. The README describes the feature set; the entries below are the changes made while
preparing it.

### Added

- Rate limit for failed logins (`GRIDHAVEN_LOGIN_MAX_FAILURES`, `GRIDHAVEN_LOGIN_WINDOW_S`).
- Optional `GRIDHAVEN_SETUP_TOKEN` that protects the first-run admin setup.
- Logging out now invalidates the session on the server (all sessions of that admin), so a copied cookie stops working.
- Security headers on every response (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
- `SECURITY.md`, `CODE_OF_CONDUCT.md`, issue and pull request templates.
- Ko-fi link and GitHub sponsor button.

### Changed

- CI workflows moved from `ci/workflows/` to `.github/workflows/`, where GitHub runs them.
- Gridhaven refuses to start with the `change-me` placeholder as `GRIDHAVEN_SECRET_KEY`.
- Repository, image and installer references point to `EchoAuth/gridhaven`.

### Fixed

- The agent host-root test failed in a fresh clone because `.gitignore` swallowed its `data` fixture directory.
- `GET /api/canvases/{id}/layout` and the layout export returned 500 on a fresh demo canvas, whose
  zones are not arranged yet (size 0).

### Removed

- Internal planning files (`BRIEF.md`, `PLAN.md`).
