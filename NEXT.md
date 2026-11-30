# Imports UI (14b)

## Goal
A `/import` screen that lets the user upload or paste CSV/JSON, pick a target canvas, run a dry-run
preview against the 14a backend, inspect per-row results and errors, then commit. No backend changes.

## Backend contract (already exists, do not change)
`POST /api/imports` body `{canvas_id:int, format:"csv"|"json", content:str, mode:"skip"|"update"="skip",
create_zones:bool=false, dry_run:bool=true}` returns `ImportReport`:
`{dry_run, committed, summary:{create,update,skip,error,links,zones}, rows:[{row,label,action:"create"|"update"|"skip"|"error",node_id|null,errors:string[],changes:{field:[old,new]}}], links:[{source,target,action:"create"|"skip"|"error",errors}], warnings:string[]}`.
Status codes: 200 ok; 404 unknown canvas; 413 too large (>1 MB / >2000 rows, `{detail}`); 422 parse error (`{detail}`);
**422 on commit with row errors returns the ImportReport itself as body (no `detail` key)**.

## Files
- `frontend/src/api/types.ts`: add `ImportFormat`, `ImportMode`, `ImportRequest`, `ImportSummary`, `ImportRow`, `ImportLink`, `ImportReport`.
- `frontend/src/api/client.ts`: add `api.imports.run(body: ImportRequest): Promise<ImportReport>`. It must resolve
  with the report when a 422 body has a `summary` key (commit rejected), and throw `ApiError` otherwise
  (use `request` plus a small wrapper, or a dedicated fetch). Add a test in `client.test.ts` for both 422 shapes.
- `frontend/src/imports/ImportSource.tsx`: tabs "Upload file" / "Paste"; file input accepts `.csv,.json`
  plus drag-and-drop zone; format auto-detected from extension or first non-space char (`[`/`{` = json), with
  a manual CSV/JSON segmented override; shows filename + byte size (tabular numerals); rejects >1 MB client-side.
  Link "Download sample CSV / JSON" pointing at inline sample strings (copy `examples/import-sample.*`).
- `frontend/src/imports/ImportOptions.tsx`: canvas select (from `api.canvases.list`, preselect `?canvas=<id>` query
  param or first canvas), mode radio "Skip existing" / "Update existing", checkbox "Create missing zones".
- `frontend/src/imports/PreviewTable.tsx`: summary strip (counts per action, links, zones, tabular numerals);
  filter chips All / Create / Update / Skip / Error; table columns Row, Label, Action (text badge, not colour-only),
  Details (errors in danger colour, or `field: old -> new` changes); separate collapsible Links table; warnings list.
- `frontend/src/imports/imports.css`, `frontend/src/pages/Import.tsx` (composes the three, owns state).
- `frontend/src/routes.tsx`: route `import` -> `Import`.
- `frontend/src/app/AppShell.tsx`: sidebar item "Import" after Discovery; palette commands `import:go`
  "Go to Import" (Navigate) and `import:file` "Import devices from file" (Devices).
- `frontend/src/icons/nav.tsx`: original `ImportIcon` (tray with down arrow, same stroke style as siblings).
- Tests: `frontend/src/imports/PreviewTable.test.tsx`, `frontend/src/pages/Import.test.tsx`.

## Flow and states
1. Empty: no content yet -> source panel with short instruction "CSV header: label,type,hostname,ip,mac,zone,parent,notes"
   and the sample links; Preview button disabled.
2. Any change to content/canvas/mode/create_zones invalidates the current preview (show "Preview is out of date").
3. Preview (`dry_run:true`): button shows loading state, inputs stay editable; result renders PreviewTable.
4. Error: 413/422/404/network -> inline error panel above table with the message and a Retry button; keep inputs.
5. Commit button enabled only with a fresh preview and `summary.error === 0`; label "Import N devices"
   (N = create+update). With errors, show "Fix N rows with errors before importing".
6. Commit (`dry_run:false`): on success show result banner with counts and a link "Open canvas" to `/canvas/:id`;
   on 422 report, re-render table from returned report and show its errors.
7. No canvases: empty state with link to `/canvas` to create one first.

## Taste-skill rules that apply
Dense tool-like layout, no centred hero; tokens only (no hard-coded colours), single accent for primary
button; tabular numerals on counts/row numbers/sizes; 4/8 px spacing; status conveyed by text + colour;
visible focus rings; works at 390 px (options stack, table scrolls horizontally inside its own container);
no emoji, no gradients, no glass cards; copy is specific, no lorem ipsum.

## Acceptance criteria
- `npm run lint`, `npm run test`, `npm run build` in `frontend/` pass; backend tests untouched and green.
- Visiting `/import` renders the screen; sidebar and palette both navigate to it.
- Pasting the sample CSV and clicking Preview calls `POST /api/imports` with `dry_run:true`, `format:"csv"`, and renders
  5 rows with summary counts (test with mocked fetch).
- A report with `summary.error > 0` disables commit and shows each row's error text (test).
- Editing the content after a preview disables commit until previewed again (test).
- Commit sends `dry_run:false`; success shows "Open canvas" link to the chosen canvas (test).
- 422 `{detail:"..."}` shows the detail in the error panel; 422 report body renders the table (client test).
- Manual: against the running backend with the seeded demo canvas, sample CSV preview then commit creates nodes visible on the canvas.
