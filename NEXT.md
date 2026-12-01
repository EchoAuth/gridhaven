# 29b Undo/redo history for canvas layout

## Goal
Replace the one-shot, 8 s auto-layout undo toast with a bounded undo/redo history covering every
layout edit on `/canvas/:id`: device/zone drag (including snap), zone resize, zone drop (reparent),
collapse/expand (single, `z`, all), and auto-layout (button, `l`, first-load run). Frontend only.

## Files
- NEW `frontend/src/canvas/history.ts` (pure, no React):
  - `type LayoutSnapshot = { nodes: Record<string, { x: number; y: number; parentId?: string; width?: number; height?: number }>; collapsed: string[]; dirty: boolean }`
  - `snapshot(nodes: FlowNode[], collapsed: Set<string>, dirty: boolean): LayoutSnapshot`
  - `applySnapshot(current: FlowNode[], snap: LayoutSnapshot): FlowNode[]` - for each current node,
    restore position, `parentId` (drop `parentId`/`extent` when snapshot has none) and zone
    `style.width/height` from the snapshot; nodes missing from the snapshot (created since) are left
    unchanged; snapshot ids no longer present (deleted since) are ignored. Never resurrects nodes.
  - `class History` (or factory) with `limit = 50`: `push(before)`, `undo(current) -> LayoutSnapshot | null`,
    `redo(current) -> LayoutSnapshot | null`, `clear()`, `canUndo`, `canRedo`. `push` clears redo;
    oldest entry dropped past the limit. `undo` stores `current` on the redo stack and vice versa.
  - Skip no-op pushes: `push` ignores a snapshot equal to the current top (`sameLayout(a, b)`).
- NEW `frontend/src/canvas/history.test.ts` (vitest).
- NEW `frontend/src/canvas/useLayoutHistory.ts`: hook wrapping `History` with React state for
  `canUndo/canRedo`, `record()` (snapshot of refs before a change), `undo()`, `redo()`, `clear()`.
- CHANGE `frontend/src/pages/CanvasView.tsx`:
  - Record before each change: `onNodeDragStart` (one entry per drag gesture, multi-node drag = one
    entry), zone resize start, `toggleZone`, `toggleAllZones`, `runAutoLayout` (before applying).
    Zone drop is part of the drag entry (reparent happens in `onNodeDragStop`, same gesture).
  - A drag that ends where it started must not leave an entry (compare on drag stop, pop if same).
  - Undo/redo: `setNodes(applySnapshot(...))`, `setCollapsed(new Set(snap.collapsed))`, restore
    `dirty` from the snapshot (`setSaved(false)` when it becomes dirty). Do not refit the view.
  - After Save layout: keep history but set `dirty: true` on all stored entries (they differ from saved).
  - `clear()` on JSON layout import and when the canvas id changes.
  - Remove `UNDO_WINDOW_MS`, `undoRef`, `undoNotice`, the "Layout applied. Undo" notice and its
    Ctrl+Z listener. Keep the "Auto layout failed / Retry" notice.
  - Keys (document listener, skip `isTypingTarget`/`defaultPrevented`, editable only): Ctrl/Cmd+Z undo,
    Ctrl/Cmd+Shift+Z and Ctrl+Y redo; `preventDefault` only when the action ran.
  - Palette commands (editable only): "Canvas: Undo" hint `Ctrl+Z`, "Canvas: Redo" hint `Ctrl+Shift+Z`.
- CHANGE `frontend/src/pages/CanvasView.test.tsx`: replace the three toast tests (lines ~610-690) with
  history tests below. CHANGE canvas-bar CSS only if needed for the two new buttons.

## UI: top bar (canvas-bar, editable view only)
- Two icon buttons before "Auto layout": Undo and Redo. Draw two small original SVG arrows
  (curved back / forward, 16 px, `currentColor`, 1.5 px stroke) in `frontend/src/icons/nav.tsx`
  or a new `icons/actions.tsx`; no emoji, no icon font.
- `aria-label="Undo"` / `"Redo"`, `aria-keyshortcuts="Control+Z"` / `"Control+Shift+Z"`,
  `title="Undo (Ctrl+Z)"` / `"Redo (Ctrl+Shift+Z)"`, `disabled` when nothing to undo/redo.
- States: empty canvas or fresh load = both disabled; after one edit = Undo enabled; after undo =
  Redo enabled. Hidden in share/read-only view. No toast, no loading state (synchronous).
- Taste rules: calm tool-like console, uses existing `btn btn--secondary` tokens, visible focus ring,
  4/8 px spacing, 32 px hit area, fits the bar at 390 px with no horizontal page scroll.

## Acceptance criteria
1. `history.test.ts`: push/undo/redo round-trip; push after undo clears redo; limit 50 drops oldest;
   no-op push ignored; `applySnapshot` restores position, parentId and zone size, keeps nodes created
   after the snapshot, ignores deleted ids, restores collapsed list and dirty flag.
2. CanvasView tests: auto layout then Undo button restores previous positions and Redo reapplies;
   Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y do the same; toggling a zone collapse is undoable; buttons disabled
   on load of a saved canvas; Undo/Redo buttons absent in read-only; Ctrl+Z inside an input does
   nothing; no "Layout applied." text anywhere; first-load auto-layout can be undone.
3. Undo back to the state at load (layout_saved canvas, no save in between) shows no "Unsaved changes".
4. `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` pass;
   `npm run check:layout` still exits 0. Backend untouched (`ruff`, `pytest` still green).
