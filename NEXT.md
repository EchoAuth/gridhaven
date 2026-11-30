# Canvas search, keyboard shortcuts and command palette (8)

## Goal
Keyboard-first navigation from the brief: `/` search, `n` new node, `g` then `c` canvas, plus a command
palette (Ctrl/Cmd+K). Frontend only. No backend or API changes. No new npm dependencies.

## Files
- NEW `frontend/src/app/hotkeys.ts`: pure helpers plus a `useHotkeys(bindings)` hook.
  - `isTypingTarget(el)` is true for INPUT, SELECT, TEXTAREA and contentEditable elements.
  - `createSequenceMatcher(sequences: string[], timeoutMs = 1000)` returns `feed(key, now) => string | null`.
    `"g c"` matches when `g` and then `c` arrive within the timeout. Single keys like `"n"` match at once.
  - The hook adds one `keydown` listener on `document`. It ignores events with ctrl, meta or alt held
    (the palette combo is handled separately), events from typing targets, and `e.defaultPrevented`.
    It calls `preventDefault()` when a binding fires.
- NEW `frontend/src/app/commands.tsx`: `CommandsProvider` and `useRegisterCommands(cmds, deps)`.
  `type Command = { id: string; label: string; group: "Navigate" | "Canvas" | "Devices" | "App"; hint?: string; run: () => void }`.
  Pages register commands while mounted and unregister them on unmount.
- NEW `frontend/src/app/fuzzy.ts`: `fuzzyScore(query, text): number | null` (case-insensitive subsequence
  match; a contiguous or word-start match scores higher; null means no match) and
  `rank<T>(query, items, text: (t) => string): T[]`.
- NEW `frontend/src/app/CommandPalette.tsx` + `palette.css`: a modal dialog (`role="dialog"`, `aria-modal`,
  labelled "Command palette") with a combobox input (`role="combobox"`, `aria-controls` the listbox,
  `aria-activedescendant`) and a `role="listbox"` of `role="option"` rows grouped under small group headings.
  ArrowUp/ArrowDown move the selection and wrap. Enter runs the command and closes. Escape or a backdrop
  click closes. Focus returns to the element that opened it. Each row shows the label left and the
  `hint` (the shortcut) right in a mono `kbd` style.
- CHANGE `frontend/src/app/AppShell.tsx`: wrap the shell in `CommandsProvider`. Ctrl+K and Cmd+K toggle
  the palette (this works even inside inputs). `g c` navigates to `/canvas`. Built-in commands:
  Navigate to Canvas, Discovery, Docs and Settings; one "Open canvas: <name>" per canvas from
  `api.canvases.list()`, fetched when the palette opens; Toggle theme. Add a top-bar icon button,
  aria-label "Command palette", title "Command palette (Ctrl K)", with a new search/command icon in `icons/nav.tsx`.
- NEW `frontend/src/canvas/CanvasSearch.tsx`: a search field in the canvas bar (`type="search"`,
  aria-label "Search devices", placeholder "Search devices", a `/` kbd hint inside it). It matches
  device label, hostname and IP using `fuzzy.rank`. Results appear in a dropdown list (max 8,
  showing type icon, label, mono IP). Enter or click on a result centres the canvas on that node
  (`setCenter` with the current zoom, `duration: 200`; respect `prefers-reduced-motion` by passing 0),
  selects it and opens its editor panel through the existing `requestPanel`. Escape clears the field and
  then blurs it. Under 640 px the field collapses to an icon button that expands it.
- CHANGE `frontend/src/pages/CanvasView.tsx`: mount `CanvasSearch` in the canvas bar. `/` focuses it and
  `n` runs `requestPanel({ mode: "create-node" })`. Register these Canvas commands: Add device (hint `N`),
  Save layout (hint `Ctrl S`, disabled when not dirty, so it is not registered then), Search devices
  (hint `/`), Fit view. Register one Devices command per device: "Go to device: <label>" with the same
  behaviour as picking a search result.
- Tests (vitest, Testing Library):
  - `hotkeys.test.ts`: sequence timeout, the typing-target guard, modifier guard.
  - `fuzzy.test.ts`: ordering, no-match, case.
  - `CommandPalette.test.tsx`: opens on Ctrl+K, filters, arrow and Enter run the command, Escape closes
    and restores focus, the empty-result state.
  - Extend `CanvasView.test.tsx`: `/` focuses the search, `n` opens the create panel, `n` typed inside
    an input does nothing, a search result opens that node's panel.

## States
- Palette with no query: all commands, grouped. While the canvases are loading, a "Loading canvases"
  row (muted). If the fetch fails, a muted "Canvases unavailable" row and the other commands still work.
  No match: the line "No commands match "<q>"" and nothing else.
- Canvas search with an empty query shows no dropdown. No match: "No devices match" in muted text.
  An empty canvas: the field is disabled and shows the placeholder "No devices yet".

## Taste rules that apply
One accent colour (only the selected palette row and the focus rings use it). Tokens from
`styles/tokens.css` for all colours, radii and spacing (4/8 rhythm). Tabular, mono numerals for IPs and
kbd hints. No glass blur on the backdrop: use a flat scrim from the tokens. Every control is named and
has a visible focus state. Motion is 120 to 160 ms opacity and transform, and is removed under
`prefers-reduced-motion`. It must work in both themes and at 390 px (the palette is full-width with
an 8 px inset).

## Acceptance
1. `make lint test build`, or the equivalent frontend `lint`, `typecheck`, `test` and `build` scripts, pass.
   The backend is untouched.
2. On `/canvas/:id`, pressing `/` focuses "Search devices". Typing part of a seeded device's IP lists it,
   and Enter opens its editor panel.
3. `n` opens the Add device panel. `g` then `c` from any route lands on `/canvas`. None of them fire while
   the focus is in a text field.
4. Ctrl+K opens the palette from any route. "Open canvas: <name>" navigates there. Escape closes it.
5. The palette and the search are fully keyboard operable, and the ARIA roles are as listed above.
