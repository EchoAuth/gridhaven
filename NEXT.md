# Documentation history (17b)

## Goal
In the page editor at `/docs/:slug`, the user can open a History view, see every revision,
compare any revision with the current text as a line diff, and restore it. Frontend only;
the backend endpoints already exist. Nothing saves unless the user clicks Restore.

## Existing API (do not change backend)
- `GET /api/pages/{id}/revisions` -> `RevisionSummary[]` `{rev, title, created_at, size}`, newest first
- `GET /api/pages/{id}/revisions/{rev}` -> `RevisionRead` `{rev, title, body_md, created_at}`
- `POST /api/pages/{id}/revisions/{rev}/restore` body `{base_rev}` -> `PageRead`;
  409 when `base_rev` is stale (same conflict shape the editor's PUT already handles)

## Files
- `frontend/src/api/types.ts`: add `RevisionSummary`, `RevisionRead`.
- `frontend/src/api/client.ts`: under `pages` add `revisions(id)`, `revision(id, rev)`,
  `restore(id, rev, baseRev)`. Add cases to `client.test.ts` (URL, method, body).
- `frontend/src/docs/diff.ts` (new): `lineDiff(a: string, b: string): DiffLine[]` where
  `DiffLine = { kind: "same" | "add" | "del"; text: string; aLine?: number; bLine?: number }`.
  LCS on lines, no new dependency. `a` = old revision, `b` = current.
- `frontend/src/docs/diff.test.ts` (new): identical input, pure add, pure delete, mixed edit,
  empty strings, trailing newline handling.
- `frontend/src/docs/HistoryPanel.tsx` (new): props `{ page: PageRead; dirty: boolean;
  onRestored: (p: PageRead) => void }`. Left: revision list (rev number, title, relative time,
  size in bytes, `num` class for tabular numerals; current rev labelled "current").
  Right: diff of the selected revision vs the page's saved `body_md`, with a title-changed line
  if titles differ, and a "Restore rev N" button (disabled for the current rev).
- `frontend/src/docs/HistoryPanel.test.tsx` (new).
- `frontend/src/docs/PageEditor.tsx`: add a fourth tab "History" to the existing tablist
  (`edit | preview | split | history`). Restore success replaces editor state (base, title, body)
  with the returned page and shows "Restored rev N as rev M" in the status area.
- `frontend/src/docs/docs.css`: history + diff styles using existing tokens only.

## States
- Loading: skeleton rows in the list (no spinner over the whole editor).
- Empty: a page with only rev 1 shows the list with one row and the text
  "No earlier revisions. Each save adds one." in the diff area.
- Error: inline `notice` with the message and a Retry button; list or diff fail independently.
- Dirty editor: if the editor has unsaved changes, Restore asks for confirmation
  ("Discard unsaved changes and restore rev N?") via `window.confirm`; cancel does nothing.
- Conflict: restore returning 409 shows the editor's existing conflict notice; no data lost.

## Taste-skill rules
Dense ops-console look: monospace diff (Geist Mono), line numbers in a muted gutter, add/del
rows tinted with low-alpha success/danger tokens plus a `+`/`-` marker (colour is never the only
signal). One accent for the selected revision. 4/8 px spacing. No icons-as-emoji, no cards with
shadows, no gradients. Works at 390 px: list stacks above diff, diff scrolls horizontally.
Keyboard: list is a `listbox`; Up/Down move selection, Enter selects; focus ring visible.

## Acceptance criteria
1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` in `frontend/` pass;
   backend `ruff check`, `ruff format --check`, `pytest` still pass (no backend changes).
2. `lineDiff` tests cover the six cases above and pass.
3. HistoryPanel test: renders revisions from a mocked client, selecting rev 1 shows del/add rows
   with `+`/`-` markers; current rev's Restore button is disabled.
4. HistoryPanel test: Restore calls `pages.restore(id, rev, page.rev)` and calls `onRestored`
   with the response; with `dirty=true` and confirm returning false, restore is not called.
5. PageEditor test: History tab is reachable via the tablist; a 409 from restore shows the
   conflict notice.
6. Empty, loading and error states each have a test.
7. Manual: on the seeded demo, edit a page twice, open History, see 3 revisions, diff shows
   changes, restoring rev 1 creates a new rev with rev 1's text.
Do not commit; the loop commits after validation. Do not touch `NEXT.md` or `PLAN.md`.
