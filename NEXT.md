# Media backend (33c5)

Goal: store photos and PDF manuals per device (node). Raw-body upload, magic-byte checked,
size capped, files under the data dir. Follow the patterns in `api/floor_plans.py`
(`_read_capped`, 413/415) and `floor_images.py` (store/remove/read). No new dependencies (no Pillow).

## Files
- `backend/gridhaven/media_files.py` (new): `ALLOWED = {"image/png": "png", "image/jpeg": "jpg",
  "image/webp": "webp", "application/pdf": "pdf"}`; `sniff(data) -> str | None` by magic bytes
  (PNG `\x89PNG\r\n\x1a\n`, JPEG `\xff\xd8\xff`, WebP `RIFF....WEBP`, PDF `%PDF-`);
  `media_dir(data_dir)` = `data_dir/media`; `store(data_dir, node_id, ext, data) -> str` (random
  name `n<node_id>-<uuid4hex>.<ext>`), `read`, `remove` (both reject names containing `/` or `..`).
- `backend/gridhaven/models/media.py` (new) + export in `models/__init__.py`: `MediaFile` table
  `media_files`: id, node_id (FK nodes.id ondelete CASCADE, indexed), kind (`photo`|`manual`),
  title (str 200), original_name (str 255), mime, size_bytes, sha256 (64), stored_name (unique),
  created_at.
- `backend/gridhaven/migrations/versions/0022_media.py` (revision `"0022"`, down_revision `"0021"`);
  add `media_files` to the table list in `backend/tests/test_migrations.py`.
- `backend/gridhaven/config.py`: `media_max_bytes: int = 20 * 1024 * 1024`; document
  `GRIDHAVEN_MEDIA_MAX_BYTES` in `.env.example` and `docs/configuration.md`.
- `backend/gridhaven/schemas/media.py`, `backend/gridhaven/api/media.py` (tag `media`), register
  in `main.py`.
- `backend/gridhaven/api/nodes.py` `delete_node`: collect the node's `stored_name`s before delete,
  remove the files after commit.
- `frontend/src/api/types.ts`, `frontend/src/api/client.ts`, `frontend/src/api/client.test.ts`.
- `backend/tests/test_api_media.py`, `docs/api.md` (new `### Media` section).

## API (all require a session/token; GETs also allowed with share key like other GETs)
- `GET /api/media?node_id=&kind=` -> `MediaFileOut[]`, newest first.
  `MediaFileOut = {id, node_id, node_name, kind, title, original_name, mime, size_bytes, sha256,
  created_at, url}` where `url = "/api/media/{id}/file"`.
- `POST /api/media?node_id=1&title=...&filename=...` raw body, header `Content-Type` is the mime.
  kind is derived: images -> `photo`, PDF -> `manual`. title defaults to filename stem, or
  `"Untitled"`. Errors: 404 unknown node, 413 over cap (check Content-Length and streamed size),
  415 if Content-Type not in ALLOWED or sniffed type != declared type, 422 empty body.
  Same node + same sha256 already present -> 200 with the existing row (no new file); new -> 201.
- `GET /api/media/{id}` -> `MediaFileOut`; 404 if missing.
- `PATCH /api/media/{id}` body `{title?: str (1..200)}` -> `MediaFileOut`.
- `GET /api/media/{id}/file` -> bytes with stored mime, `Content-Disposition: inline;
  filename="<original_name>"` (quote-safe), `X-Content-Type-Options: nosniff`,
  `Cache-Control: private, max-age=3600`. 404 if row or file missing.
- `DELETE /api/media/{id}` -> 204, removes the file from disk after commit.
- `GET /api/media/summary` -> `{total_files, total_bytes, photos, manuals, devices_with_media}`
  (declare this route before `/media/{id}`).

## Client (client.ts)
`listMedia({node_id?, kind?})`, `getMedia(id)`, `uploadMedia(nodeId, file: File, title?)`
(raw fetch like `uploadFloorPlanImage`, send `file.type` as Content-Type, `filename=file.name`),
`updateMedia(id, {title})`, `deleteMedia(id)`, `mediaSummary()`, `mediaFileUrl(m)`.
Types `MediaFile`, `MediaKind`, `MediaSummary`, `MediaUpdate` in types.ts.

## Seed
No seed data (binary files). Leave `seed.py` alone.

## Acceptance criteria (pytest unless noted)
1. Upload a tiny PNG -> 201, kind `photo`, file exists under `data_dir/media`, GET file returns
   identical bytes with `image/png` and `nosniff` header.
2. Upload a minimal `%PDF-1.4` body as `application/pdf` -> kind `manual`.
3. Body `GIF89a...` with Content-Type `image/png` -> 415; `text/plain` -> 415; empty -> 422.
4. Body larger than `media_max_bytes` (monkeypatched small) -> 413, nothing stored.
5. Same bytes uploaded twice to one node -> second returns 200 with same id; one file on disk.
6. List filters by node_id and kind; summary counts match; PATCH title works; 404 on unknown id.
7. DELETE removes row and file; deleting the node removes its media rows and files.
8. Unauthenticated POST -> 401; share key GET list works, share key POST rejected.
9. `read`/`remove` with `../x` do nothing / return None (unit test).
10. vitest: `uploadMedia` sends raw body with file mime and query params; `listMedia` builds query.
11. `make lint test build` (ruff, ruff format --check, pytest, eslint, tsc, vitest, vite build) green.
