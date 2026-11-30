# Imports backend: JSON and CSV with dry-run (14a)

## Goal
Bulk-import devices (and optional links) into a canvas from JSON or CSV text. Every import can run
as a dry run that returns exactly what would change, writing nothing. Backend only, no UI.

## Files
- Create `backend/gridhaven/imports/__init__.py` and `backend/gridhaven/imports/parse.py`:
  `parse_csv(text) -> ParsedImport` and `parse_json(text) -> ParsedImport` (pure functions, no DB).
- Create `backend/gridhaven/imports/apply.py`: `plan_import(session, canvas_id, parsed, mode) -> ImportReport`
  and `apply_import(...)`, which runs the plan and writes it inside one transaction.
- Create `backend/gridhaven/schemas/imports.py` and `backend/gridhaven/api/imports.py`
  (router prefix `/imports`, tag `imports`). Register it in `backend/gridhaven/main.py`.
- Create `backend/tests/test_imports_parse.py` and `backend/tests/test_api_imports.py`.
- Optional: an `examples/import-sample.csv` and `examples/import-sample.json` (5 rows, realistic homelab).
No new dependencies: use stdlib `csv`, `json` and `ipaddress`. Do not add python-multipart.

## Input formats
CSV: a header row is required. The columns are case-insensitive and any order is allowed:
`label,type,hostname,ip,mac,zone,parent,notes`. Only `label` is required. If `type` is empty it
defaults to `server`, and it must be a `NodeType` value. Unknown columns are ignored and listed in `warnings`.
CSV has no links. Accept `,` or `;` as the delimiter (use `csv.Sniffer`, falling back to `,`) and a UTF-8 BOM.
JSON: `{"nodes":[{label,type,hostname,ip,mac,zone,parent,notes}], "links":[{source,target,kind,label}]}`.
`source`, `target` and `parent` refer to the `label` of another row or of an existing node on the canvas.
A bare top-level array is treated as `nodes`.
Validation for each row: `ip` parses with `ipaddress`, `mac` matches `^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$`
(store it lowercase with `:`), and `label` is 1 to 120 chars. The limit is 2000 rows and 1 MB of content.
`zone` is a zone name on the target canvas. If the name is unknown and `create_zones` is true, create the
zone in the plan. Otherwise that row gets an error.

## API
`POST /api/imports` with a JSON body:
```
{ "canvas_id": 1, "format": "csv"|"json", "content": "<text>",
  "mode": "skip"|"update"  (default "skip"), "create_zones": false, "dry_run": true }
```
Response 200 (the same shape for a dry run and a commit):
```
{ "dry_run": bool, "committed": bool,
  "summary": {"create": n, "update": n, "skip": n, "error": n, "links": n, "zones": n},
  "rows": [{"row": 2, "label": "...", "action": "create"|"update"|"skip"|"error",
            "node_id": int|null, "errors": ["ip: not a valid address"], "changes": {"ip": ["old","new"]}}],
  "links": [{"source": "...", "target": "...", "action": "create"|"skip"|"error", "errors": []}],
  "warnings": ["unknown column: rack"] }
```
- Matching: a row matches an existing node on the same canvas by `ip` (if it is non-empty). Otherwise it
  matches by case-insensitive `hostname`, and otherwise by case-insensitive `label`. If there is a match,
  `mode=skip` gives `skip` and `mode=update` gives `update`, which overwrites only non-empty fields.
  `changes` lists only the fields that really differ, and if nothing differs the row is a `skip`.
- Duplicate labels inside one file are an error on the second occurrence.
- A link is skipped if an identical source/target pair (either direction) already exists.
- New nodes are placed on a grid below the existing content: max existing y + 200, 6 columns, 220 by 140.
- `row` numbers are 1-based data rows. For CSV the header is row 1, so the first data row is 2.
- When `dry_run` is false and `summary.error > 0`, return 422 with the report and write nothing.
  The import is all-or-nothing.
- Errors: unknown canvas gives 404, malformed JSON or a CSV with no header or no `label` column gives 422
  with a readable `detail`, and content over the limits gives 413.
- Store `meta_json["import"] = {"format": "csv", "at": iso}` on the nodes it creates.

## Acceptance criteria (pytest)
1. `parse_csv` handles the BOM, `;` delimiter, mixed-case headers, and an unknown column (it adds a warning).
2. An invalid ip, mac or type produces per-row errors with the field name, and no exception.
3. A dry run on the seeded demo canvas returns the right summary and leaves the node, link and zone counts
   unchanged (assert this before and after).
4. A commit creates the nodes and links, and they show up in `GET /api/canvases/{id}`.
5. Importing the same file twice with `mode=skip` gives the second run all rows as `skip` and 0 creates.
   With `mode=update` and one changed ip, exactly one `update` comes back with `changes.ip`.
6. A commit with any error row returns 422 and the DB is unchanged.
7. Unknown zone: an error without `create_zones`, and a zone is created with it.
8. A JSON link to an unknown label gives a link error. A link to an existing canvas node by label works.
9. `ruff check`, `ruff format --check` and `pytest` are green. The frontend is untouched and still builds.
10. Commit `feat: Imports backend with dry-run preview (14a)`.
