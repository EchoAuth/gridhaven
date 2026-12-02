import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import Exposure from "./Exposure";
import { exposure } from "../domains/fixtures";
import { mockApi, type Handler } from "../test/mockApi";
import { ReadOnlyContext } from "../auth/readOnly";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(entry: string, handler: Handler, readOnly = false) {
  const calls = mockApi((url, init) => {
    const r = handler(url, init);
    if (r) return r;
    if (url === "/api/canvases") return { body: [{ id: 2, name: "Lab" }] };
    if (url === "/api/canvases/2") return { body: { id: 2, name: "Lab", nodes: [{ id: 10, label: "nas" }] } };
    return undefined;
  });
  render(
    <ReadOnlyContext.Provider value={{ readOnly, base: "" }}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/exposure" element={<Exposure />} />
        </Routes>
      </MemoryRouter>
    </ReadOnlyContext.Provider>,
  );
  return calls;
}

const flaggedRow = exposure({
  id: 2,
  kind: "port_forward",
  hostname: "",
  external_port: 8443,
  protocol: "tcp",
  intended: false,
  flags: ["unintended", "admin_port"],
  flagged: true,
});

const list =
  (rows: unknown[] = [exposure(), flaggedRow]): Handler =>
  (url, init) =>
    url.startsWith("/api/exposures?") && (init.method ?? "GET") === "GET" ? { body: rows } : undefined;

describe("Exposure page", () => {
  it("shows loading, empty and error states", async () => {
    setup("/exposure", list([]));
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading exposures");
    expect(await screen.findByText("No exposures on this canvas")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add exposure" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Import tunnel ingress" }).length).toBe(1);
    cleanup();
    setup("/exposure", () => ({ status: 500, body: { detail: "boom" } }));
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("flags rows and filters to flagged only", async () => {
    setup("/exposure", list());
    expect(await screen.findByText("Admin port")).toBeTruthy();
    expect(screen.getByText("2 exposures, 1 flagged")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Flagged only"));
    expect(screen.queryByText("app.example.net")).toBeNull();
    expect(screen.getByText(":8443/tcp")).toBeTruthy();
  });

  it("shows a quiet line when nothing is flagged", async () => {
    setup("/exposure", list([exposure()]));
    expect(await screen.findByText("Nothing flagged")).toBeTruthy();
  });

  it("toggles intended optimistically and reverts on error", async () => {
    const calls = setup("/exposure", (url, init) => {
      if (init.method === "PATCH") return { status: 500, body: { detail: "nope" } };
      return list([flaggedRow])(url, init);
    });
    const sw = (await screen.findByRole("switch", { name: "Intended: :8443/tcp" })) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    fireEvent.click(sw);
    expect(sw.checked).toBe(true);
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    expect(calls.find((c) => c.method === "PATCH")!.url).toBe("/api/exposures/2");
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ intended: true });
    expect((await screen.findByRole("alert")).textContent).toContain("nope");
    await waitFor(() => expect(sw.checked).toBe(false));
  });

  it("blocks a tunnel without a hostname", async () => {
    const calls = setup("/exposure?new=1", list());
    fireEvent.click(await screen.findByRole("button", { name: "Create exposure" }));
    expect(await screen.findByText("Hostname is required for a tunnel")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("reports what Find from checks added", async () => {
    const calls = setup("/exposure", (url, init) => {
      if (init.method === "POST" && url.startsWith("/api/exposures/from-checks"))
        return { body: { created: 2, exposures: [] } };
      return list()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Find from checks" }));
    expect(await screen.findByText("Added 2 exposures")).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/exposures/from-checks?canvas_id=2")).toBe(true);
  });

  it("renders no mutating controls in share mode", async () => {
    setup("/exposure?new=1&import=1", list(), true);
    await screen.findByText("Admin port");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((screen.getAllByRole("switch")[0] as HTMLInputElement).disabled).toBe(true);
  });
});
