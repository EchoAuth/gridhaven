# Documentation backend (16)

Goal: REST API for markdown pages (free-form and one-per-node), explicit revisions, `[[wiki links]]`
with backlinks, and SQLite FTS5 full-text search. Backend only; no frontend changes. Models
`Page`/`PageRevision` already exist in `backend/gridhaven/models/docs.py` (do not change columns).

Files
- `backend/gridhaven/migrations/versions/0003_pages_fts.py` (rev "0003", down "0002"): create
  `pages_fts` as FTS5 external-content table: `CREATE VIRTUAL TABLE pages_fts USING fts5(title, body_md,
  content='pages', content_rowid='id', tokenize='unicode61 remove_diacritics 2')`, plus AFTER
  INSERT/UPDATE/DELETE triggers on `pages` keeping it in sync, then `INSERT INTO pages_fts(pages_fts)
  VALUES('rebuild')` to backfill seeded pages. Skip all of this when dialect is not sqlite. Downgrade
  drops triggers and table.
- `backend/tests/test_migrations.py`: ignore names starting with `pages_fts` in `_tables()` and pass
  an `include_name`/`include_object` filter to `compare_metadata` excluding them.
- `backend/gridhaven/docs/__init__.py`, `docs/links.py`: `extract_links(md) -> list[str]` parses
  `[[Target]]` and `[[Target|label]]` (ignore inside fenced/inline code), returns unique slugs via
  `slugify(text)` (lowercase, ASCII-fold, non-alnum runs -> `-`, trim `-`, max 120 chars).
- `backend/gridhaven/docs/search.py`: `search(session, q, limit)`; quote each user term as an FTS5
  string (escape `"`) so input like `foo"(` never raises; use `bm25` order and `snippet(pages_fts, 1,
  '<mark>', '</mark>', '…', 12)`. On non-sqlite fall back to `ILIKE` on title/body with no snippet.
- `backend/gridhaven/schemas/docs.py`, `backend/gridhaven/api/pages.py`, register router in
  `main.py` and add OpenAPI tag `{"name": "pages", "description": "Documentation pages, revisions,
  wiki links and search."}`.
- `backend/tests/test_api_pages.py`, `backend/tests/test_docs_links.py`.

API (all under `/api`, tag `pages`)
- `GET /pages?node_id=&q=` -> `PageSummary[]` `{id, slug, title, node_id, updated_at, rev}` sorted by
  title; `q` filters title substring (case-insensitive). `rev` = latest revision number.
- `POST /pages` body `{title, body_md="", slug?: str, node_id?: int}` -> 201 `PageRead`. Slug defaults to
  `slugify(title)`; 409 if slug taken or node already has a page; 422 if node_id missing or slug empty
  after slugify. Creates revision 1.
- `GET /pages/{id}` and `GET /pages/by-slug/{slug}` -> `PageRead` `{id, slug, title, body_md, node_id,
  rev, created_at, updated_at, links: [{slug, title|null, exists: bool}], backlinks: PageSummary[]}`.
- `GET /nodes/{node_id}/page` -> `PageRead` or 404 (for "open docs for this device").
- `PUT /pages/{id}` body `{title, body_md, slug?, base_rev: int}` -> `PageRead`. If `base_rev` != current
  rev return 409 `{detail: "conflict", current_rev}` (no silent overwrite). If title and body
  unchanged, return 200 with no new revision. Otherwise append revision rev+1.
- `DELETE /pages/{id}` -> 204 (revisions cascade).
- `GET /pages/{id}/revisions` -> `[{rev, title, created_at, size}]` newest first.
- `GET /pages/{id}/revisions/{rev}` -> `{rev, title, body_md, created_at}`.
- `POST /pages/{id}/revisions/{rev}/restore` body `{base_rev}` -> `PageRead`; writes a NEW revision
  copying that rev's title/body (history is never rewritten); same 409 rule.
- `GET /search?q=&limit=20` (limit 1..100) -> `[{page_id, slug, title, snippet}]`; empty/blank q ->
  `[]`.
- Backlinks are computed at read time: pages whose `extract_links(body_md)` contains this slug (no
  new table). Missing link targets show `exists: false`.

Acceptance criteria (pytest, run `cd backend && ruff check . && ruff format --check . && pytest`)
1. Migration upgrade/downgrade test still passes; models-match-migration test passes.
2. Create page -> rev 1; PUT with correct base_rev -> rev 2; PUT with stale base_rev -> 409 with
   `current_rev`; no-op PUT keeps rev.
3. Revisions list newest first; fetch rev 1; restore rev 1 creates rev 3 with rev 1 content.
4. Page A body `see [[Page B]] and [[nas|the NAS]]` -> A.links has `page-b` (exists) and `nas`
   (exists false until created); GET B shows A in backlinks. Links inside backticks ignored.
5. `/search?q=zfs` finds a page with "ZFS" in the body after create AND after update (triggers work);
   deleted page no longer found; `q='"foo('` returns 200; snippet contains `<mark>`.
6. Node page: create with node_id, `GET /nodes/{id}/page` returns it; second page for same node 409;
   deleting the node leaves the page with node_id null.
7. Demo seed pages are searchable after `upgrade_to_head` + seed (rebuild/triggers).
8. `/api/openapi.json` lists all endpoints under tag `pages`. Frontend lint/test/build untouched.
