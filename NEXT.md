# Documentation UI core (17a)

## Goal
Replace the `/docs` placeholder with a working wiki: page list, create/delete, markdown editor with
explicit save (nothing saves on its own), preview with `[[wiki links]]`, links and backlinks.
History/diff/restore, full-text search and the node-panel button are milestone 17b. Leave them out.

## Backend (already exists, do not change): `backend/gridhaven/api/pages.py`
- `GET /api/pages?q=` -> `PageSummary[]` `{id, slug, title, node_id, updated_at, rev}` (q filters by title)
- `POST /api/pages` `{title, body_md?, slug?, node_id?}` -> 201 `PageRead`; 409 `{detail}` if slug taken
- `GET /api/pages/by-slug/{slug}` -> `PageRead` `{id, slug, title, body_md, node_id, rev, created_at,
  updated_at, links: {slug, title|null, exists}[], backlinks: PageSummary[]}`; 404 if missing
- `PUT /api/pages/{id}` `{title, body_md, slug?, base_rev}` -> `PageRead`; 409 `{detail:"conflict", current_rev}`
- `DELETE /api/pages/{id}` -> 204
- Slugs: lowercase ASCII, non-alphanumerics become `-` (see `docs/links.py` `slugify`). `[[Target|Label]]` links to slugify("Target").

## Files
- `frontend/package.json`: add `react-markdown` and `remark-gfm` (no raw HTML, no `rehype-raw`, no `dangerouslySetInnerHTML`).
- `frontend/src/api/types.ts`: `PageSummary`, `PageLink`, `PageRead`, `PageCreate`, `PageUpdate`.
- `frontend/src/api/client.ts`: `api.pages = { list(q?), create, getBySlug, update(id, b), remove }`.
  `update` on 409 must throw an `ApiError` whose `body.current_rev` is readable (current behaviour is fine if `body` holds JSON).
- `frontend/src/docs/slug.ts` (+ `slug.test.ts`): `slugify()` matching the backend; `wikiToMarkdown(md)`
  rewrites `[[Target]]` / `[[Target|Label]]` to `[Label](/docs/<slug>)`, skipping fenced and inline code.
- `frontend/src/docs/MarkdownView.tsx` (+ test): renders markdown with remark-gfm; internal `/docs/...` links
  use react-router `Link`; links to missing pages (from `PageRead.links[].exists === false`) get class `wikilink--missing`.
- `frontend/src/docs/PageList.tsx`: left column list (title, mono slug, relative updated time, "device" tag when `node_id`), title filter input.
- `frontend/src/docs/NewPageForm.tsx`: inline form (title, optional slug), shows 409/422 message inline.
- `frontend/src/pages/Docs.tsx` (+ `Docs.test.tsx`): routes `/docs` and `/docs/:slug`. Two-pane layout: list | page.
- `frontend/src/docs/PageEditor.tsx` (+ test): title input, Edit / Preview / Split tabs, textarea (mono font),
  Save button + Ctrl/Cmd+S, Delete with confirm, links/backlinks section under the preview.
- `frontend/src/docs/docs.css`; `frontend/src/routes.tsx`: replace the Docs placeholder with `Docs` for `docs` and `docs/:slug`.

## Behaviour
- Dirty = title or body differs from last loaded/saved `PageRead`. Show "Unsaved changes" text; Save disabled when clean.
- Guard: `beforeunload` + `useBlocker` with confirm, same pattern as `pages/CanvasView.tsx` (~line 497). Switching page in the list is also blocked while dirty.
- Save sends `base_rev` = loaded `rev`. On 409 conflict: keep the user's text, show an alert "This page changed
  elsewhere (now rev N). Reload to see it, or copy your text first." with a Reload button. Never overwrite silently.
- Clicking a missing wiki link opens `NewPageForm` prefilled with that title/slug.
- `/docs` with no slug: list plus a right pane prompting to pick or create a page.

## States
- List: loading (skeleton rows, no spinner wall), empty ("No pages yet. Device pages and free notes live here." + New page button), error with Retry.
- Page: loading, 404 ("No page called <slug>" + Create it button), error with Retry, saving (button label "Saving…", disabled), saved ("Saved" for 2 s).
- Preview of empty body: muted "Nothing written yet."

## Taste-skill rules (read `~/.claude/skills/taste-skill/SKILL.md`)
- Use existing tokens in `styles/tokens.css` only; one accent; works in dark and light themes.
- Dense tool layout, 4/8 px rhythm; prose column max ~72ch; mono for slugs and editor; tabular numerals for revs/times.
- No emoji, no gradients, no glass cards, no centred hero for the empty state (left-aligned, inside the pane).
- At 390 px: single column; list and page are separate views with a back link.
- Visible focus rings; tabs are a `role="tablist"`; all buttons have accessible names.

## Acceptance criteria
1. `cd frontend && npm ci && npm run lint && npm run typecheck && npm test && npm run build` all pass.
2. Backend `ruff check`, `ruff format --check`, `pytest` still pass (no backend changes expected).
3. `slug.test.ts`: `slugify("Core Switch 01")==="core-switch-01"`; `wikiToMarkdown("see [[NAS|box]] `[[x]]`")` links only NAS as `[box](/docs/nas)`.
4. `PageEditor` test: editing marks dirty; Save calls `api.pages.update` with `base_rev`; a 409 shows the conflict alert and keeps the text.
5. `Docs.test.tsx`: empty list state renders; creating a page navigates to `/docs/<slug>`; 404 slug shows "Create it".
6. `MarkdownView` test: a missing link has class `wikilink--missing`; no `<script>` from body text is rendered.
7. Manual: create two pages linked with `[[...]]`, backlink shows on the target; reload with unsaved text triggers the browser guard.
8. Commit: `feat: Documentation UI core (17a)`.
