# Media UI (33c6)

## Goal
Make the shipped Media backend (33c5) usable. Add a `/media` page with photos and PDF manuals grouped by
device, upload, rename and delete, plus a "Media" section in the canvas device drawer. Add a sidebar
entry and palette entries. No backend changes. The client methods already exist in
`frontend/src/api/client.ts`: `listMedia`, `uploadMedia(nodeId, file, title?)`, `updateMedia`,
`deleteMedia`, `mediaSummary` and `mediaFileUrl`. The types are `MediaFile` and `MediaSummary`.

## Files
- Create `frontend/src/pages/Media.tsx` and `frontend/src/pages/Media.test.tsx`.
- Create `frontend/src/media/MediaUpload.tsx`. It holds the device select (hidden when `nodeId` is passed), a file input with `accept="image/png,image/jpeg,image/webp,application/pdf"`, an optional title and an Upload button.
- Create `frontend/src/media/MediaSection.tsx`, the drawer section, and `frontend/src/media/media.css`.
- Create `frontend/src/media/mediaErrors.ts`, which maps an ApiError status to a message. 413 gives "File is larger than the server limit". 415 gives "Only PNG, JPEG, WebP or PDF files". 422 gives "File is empty". Any other status gives the server detail. Add `mediaErrors.test.ts`.
- Change `frontend/src/routes.tsx` to add a lazy `media` route.
- Change `frontend/src/icons/nav.tsx` to add `MediaIcon`. Draw an original SVG (a frame with a corner fold) in the same stroke style as `ConfigsIcon`.
- Change `frontend/src/app/AppShell.tsx` to add a sidebar entry `{ to: "/media", label: "Media" }` after Logs, and palette commands `media:go` "Go to Media" (to `/media`) and `media:upload` "Upload media" (to `/media?upload=1`).
- Change `frontend/src/canvas/DeviceDrawer.tsx` to render `<MediaSection nodeId readOnly />` after ChecksSection.
- Change `frontend/src/app/AppShell.test.tsx` and `frontend/src/canvas/DeviceDrawer.test.tsx` to add cases.

## /media screen
- Header: an h1 "Media", then a summary line from `mediaSummary()` with tabular numerals, e.g. "12 files, 4 devices, 38.2 MB" (use `bytesLabel` from `ops/opsFormat.ts`). Add an "Upload" button. When `?upload=1` is present, the upload panel opens with focus on the device select.
- Filters: a kind segmented control (All / Photos / Manuals) and a device select. Both are reflected in the query string (`kind`, `node`) and sent to `listMedia`.
- Body: one `<section>` per device, sorted by device name. Each h2 shows the device name and a file count.
  - Photos: a responsive grid of `<figure>`s, 4:3 thumbnails with `object-fit: cover` and `loading="lazy"`. The `src` is `api.mediaFileUrl(m)` and the `alt` is the title. The figcaption holds the title, the size and a relative date.
  - Manuals: a list of rows below the grid, each with a PDF glyph, title, original_name, size and date. The title is a link that opens the file in a new tab (`rel="noopener"`).
  - Each item has a Rename action (inline input, Enter saves, Esc cancels, 1 to 200 characters) and a Delete action that needs a confirm step ("Delete <title>?").
- States:
  - Loading: skeleton tiles at fixed size, so the layout does not shift.
  - Error: a message with Retry.
  - Empty, no media at all: OpsEmpty with the text "No photos or manuals yet. Upload a rack photo or a PDF manual for a device." plus the Upload button.
  - Empty, filtered: "No media matches these filters" with a Clear filters button.
  - Upload in progress: the button is disabled and reads "Uploading...".
  - Upload error: the message from mediaErrors, shown inline next to the form.
- Re-uploading the same file returns 200 with the existing row. Show the note "Already uploaded" and do not duplicate the tile.

## Drawer section
- `MediaSection` uses `<section className="drawer__section" aria-labelledby="media-<id>">`, titled "Media (n)". It holds a compact thumbnail strip of up to 6 photos plus a "+n more" link to `/media?node=<id>`, a list of manuals, and MediaUpload with a fixed nodeId.
- The section has loading, error (Retry) and empty states. The empty text is "No photos or manuals for this device".
- When readOnly (share view), hide upload, rename and delete. Thumbnails still render through mediaFileUrl, which appends the share key.

## Taste-skill rules
Keep the dense, tool-like layout: no hero, no glass cards, no gradients, no emoji. Use theme tokens only, so all 7 themes work, plus a 4/8 px rhythm and tabular numerals for sizes and counts. Use a visible focus ring on tiles and actions, give icon buttons accessible names, and use real `<button>` elements. At 390 px there is no horizontal page scroll and the grid falls to 2 columns.

## Acceptance criteria (all testable)
1. `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` passes. Backend ruff and pytest stay green.
2. Media.test.tsx, with a mocked api:
   - It renders groups per device with photo tiles (img src = file url) and manual links.
   - Each state renders: loading, error with Retry that refetches, empty and filtered-empty.
   - Changing the kind filter calls `listMedia({kind:"photo"})`.
   - Upload calls `uploadMedia(nodeId, file, title)`, and the new item appears.
   - A 415 rejection shows "Only PNG, JPEG, WebP or PDF files".
   - Rename calls `updateMedia(id,{title})`.
   - Delete with confirm calls `deleteMedia(id)` and removes the item.
3. The DeviceDrawer test shows the Media section with a count, and hides upload and delete when readOnly.
4. The AppShell test shows the sidebar link "Media". "Go to Media" navigates to `/media` and "Upload media" navigates to `/media?upload=1`.
5. The existing axe-style vitest check covers the Media page with no violations, and the page has no horizontal overflow at 390 px (follow the existing test pattern for other pages).
6. Update `docs/api.md`: add one line under Media pointing to the `/media` page. Also update the README page list if one exists.
