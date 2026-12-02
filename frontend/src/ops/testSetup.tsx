import { render } from "@testing-library/react";
import type { ComponentType } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { ReadOnlyContext } from "../auth/readOnly";
import { mockApi, type Handler } from "../test/mockApi";

export const NODES = [
  { id: 10, label: "nas-01" },
  { id: 11, label: "pve-01" },
];

/** Mounts one Monitoring page at `path` with the canvas and device lookups answered. */
export function setupOps(path: string, Page: ComponentType, entry: string, handler: Handler, readOnly = false) {
  const calls = mockApi((url, init) => {
    const r = handler(url, init);
    if (r) return r;
    if (url === "/api/canvases") return { body: [{ id: 2, name: "Lab" }] };
    if (url === "/api/canvases/2") return { body: { id: 2, name: "Lab", nodes: NODES, links: [], zones: [] } };
    return undefined;
  });
  const out = render(
    <ReadOnlyContext.Provider value={{ readOnly, base: "" }}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path={path} element={<Page />} />
        </Routes>
      </MemoryRouter>
    </ReadOnlyContext.Provider>,
  );
  return { ...out, calls };
}
