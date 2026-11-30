# Auth UI: setup, login, logout, route guard, share view (18c)

## Goal
Wire the existing auth backend (18a/18b) into the frontend. Today every protected `/api` call returns 401
in the browser. After this milestone: first run shows a setup screen, later visits show login, the top bar
has logout, any 401 sends the user to login, and `/share/:key` renders a read-only app. No backend changes.

## Backend contract (already exists, do not change)
- `GET /api/auth/status` -> `{setup_required: bool, authenticated: bool, username: string|null, share: bool}`
  (`share` is true when a valid key is sent via `X-Share-Key` header or `?share=` query param).
- `POST /api/auth/setup` `{username (1-80), password (10-256)}` -> 201 `{username}` + cookie; 409 if admin exists.
- `POST /api/auth/login` `{username, password}` -> 200 `{username}` + cookie; 401 bad creds; 409 setup required.
- `POST /api/auth/logout` -> 204. Share principal: GET only on canvases/zones/nodes/links/checks/pages/events; else 403.

## Files
- `frontend/src/api/types.ts`: add `AuthStatus`, `SetupBody`, `LoginBody`.
- `frontend/src/api/client.ts`: add `api.auth.{status,setup,login,logout}`. Add module-level share key
  `setShareKey(key|null)`; when set, `request()` sends header `X-Share-Key`. Add `onUnauthorized(cb)`
  registration; `request()` calls it on any 401 except for `/auth/*` paths, then still throws `ApiError`.
- `frontend/src/live/useLiveStatus.ts`, `frontend/src/discovery/useScanEvents.ts`: when a share key is set,
  open `EventSource("/api/events?share=<encoded key>")`. Export a small `eventsUrl()` helper from client.ts.
- `frontend/src/auth/AuthProvider.tsx` (new): context `{status, loading, error, refresh, login, setup, logout}`;
  loads `/auth/status` on mount; registers `onUnauthorized` to set status unauthenticated and navigate to
  `/login?next=<current path>`.
- `frontend/src/auth/RequireAuth.tsx` (new): wraps AppShell. loading -> full-height quiet "Checking session"
  line (no spinner hero); setup_required -> `<Navigate to="/setup">`; !authenticated -> `/login?next=...`.
- `frontend/src/pages/Setup.tsx`, `frontend/src/pages/Login.tsx`, `frontend/src/pages/auth.css` (new).
- `frontend/src/pages/ShareView.tsx` (new): reads `:key`, calls `setShareKey(key)` then `/auth/status`.
  `share:false` -> error state "This share link is invalid or was disabled". Valid -> renders AppShell in
  read-only mode with nested routes `/share/:key/canvas/:id`, `/share/:key/docs`, `/share/:key/docs/:slug`.
- `frontend/src/auth/readOnly.ts` (new): `ReadOnlyContext` + `useReadOnly()`.
- `frontend/src/app/AppShell.tsx`: top bar shows username + "Log out" button (calls logout, goes to `/login`);
  in read-only mode: hide logout, show a "Read-only" badge, nav limited to Canvas and Docs (links under
  `/share/:key/...`), palette omits mutating commands (new node, new page, import, scan).
- `CanvasView.tsx`, `EditorPanel.tsx`, `ChecksSection.tsx`, `PageEditor.tsx`, `Docs.tsx`, `CanvasHome.tsx`:
  when `useReadOnly()` is true hide create/edit/delete/save/run-now/history-restore controls, set
  `nodesDraggable={false}`, `nodesConnectable={false}`, and disable `n` shortcut. Docs open in preview mode.
- `frontend/src/routes.tsx`: add `/setup`, `/login` (outside the shell), `/share/:key/*`; wrap `/` in RequireAuth.
- Tests (new): `auth/AuthProvider.test.tsx`, `pages/Login.test.tsx`, `pages/Setup.test.tsx`,
  `pages/ShareView.test.tsx`; extend `api/client.test.ts`. Update existing tests that render routes so
  they mock `/api/auth/status` as authenticated.

## Screens and states
- Setup: left-aligned compact form panel on the app background (not a centred marketing hero): app name,
  one line "Create the admin account for this instance", username, password, confirm password. Client
  validation: password >= 10 chars, confirm matches (inline error under the field). States: idle, submitting
  (button disabled, label "Creating..."), error (409 -> "An admin already exists" + link to login; other ->
  message). Success -> `/canvas`.
- Login: same panel, username + password, "Sign in". 401 -> inline "Invalid username or password", password
  field cleared and focused. 409 -> redirect to `/setup`. Success -> `next` param (only same-origin paths
  starting with `/`, else `/canvas`). If already authenticated, redirect away.
- Share: loading line; invalid-key error state; network error state with Retry.
- taste-skill rules: use existing tokens from `styles/tokens.css` only, one accent for the primary button,
  4/8 px spacing, labels above inputs, visible focus rings, `autocomplete` (`username`, `current-password`,
  `new-password`), no gradients, no glass, no emoji, no illustration; works at 390 px width; both themes.

## Acceptance criteria
1. `cd frontend && npm run lint && npm test && npm run build` pass; `cd backend && pytest` still passes.
2. Status `setup_required:true` -> visiting `/canvas` lands on `/setup`; submitting creates admin and shows `/canvas`.
3. Status unauthenticated -> `/docs` redirects to `/login?next=%2Fdocs`; successful login returns to `/docs`.
4. Wrong password shows inline error without navigation; `next=https://evil.example` falls back to `/canvas`.
5. A 401 from any non-auth API call after load navigates to `/login` (unit test with mocked fetch).
6. Log out button calls `POST /api/auth/logout` and ends on `/login`.
7. `/share/<key>` with `share:true` sends `X-Share-Key` on every request, renders canvas list and docs, and
   no element with role button named Save layout / New node / Delete / Edit / New page / Run now exists.
8. `/share/<bad>` shows the invalid-link error state; Setup and Login render without overflow at 390 px.
