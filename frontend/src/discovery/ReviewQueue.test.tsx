import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import ReviewQueue from "./ReviewQueue";

const canvas = {
  id: 7,
  name: "Home lab",
  description: "",
  is_default: true,
  viewport: { x: 0, y: 0, zoom: 1 },
  node_count: 0,
  link_count: 0,
  created_at: "",
  updated_at: "",
};

const host = (id: number, ip: string) => ({
  id,
  job_id: 1,
  source: "scan",
  ip,
  hostname: `h${id}`,
  mac: null,
  vendor: "Acme",
  open_ports: [22, 80],
  suggested_type: "server",
  status: "pending",
  node_id: null,
  meta: {},
  created_at: "",
  updated_at: "",
});

type Handler = (init: RequestInit) => { status?: number; body?: unknown };

function mockFetch(routes: Record<string, Handler>) {
  const f = vi.fn((url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${url}`;
    const h = routes[key];
    if (!h) return Promise.reject(new Error(`unmocked ${key}`));
    const { status = 200, body } = h(init);
    return Promise.resolve({
      ok: status < 400,
      status,
      statusText: "",
      json: () => Promise.resolve(body),
    });
  });
  vi.stubGlobal("fetch", f);
  return f;
}

const PENDING = "GET /api/discovery/hosts?status=pending";

function renderQueue() {
  return render(
    <MemoryRouter>
      <ReviewQueue jobId={null} onClearJob={() => {}} refreshKey={0} />
    </MemoryRouter>,
  );
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ReviewQueue", () => {
  it("shows the empty state", async () => {
    mockFetch({
      "GET /api/canvases": () => ({ body: [canvas] }),
      [PENDING]: () => ({ body: [] }),
    });
    renderQueue();
    expect(await screen.findByText(/Nothing to review/)).toBeTruthy();
  });

  it("renders rows and bulk accepts the selection onto the chosen canvas", async () => {
    const f = mockFetch({
      "GET /api/canvases": () => ({ body: [canvas] }),
      [PENDING]: () => ({
        body: [host(1, "10.0.0.1"), host(2, "10.0.0.2"), host(3, "10.0.0.3")],
      }),
      "POST /api/discovery/hosts/bulk": () => ({
        body: { accepted: [1, 2], ignored: [], skipped: [] },
      }),
    });
    renderQueue();
    expect(await screen.findByText("10.0.0.1")).toBeTruthy();
    await screen.findByRole("option", { name: "Home lab" });
    fireEvent.click(screen.getByLabelText("Select 10.0.0.1"));
    fireEvent.click(screen.getByLabelText("Select 10.0.0.2"));
    fireEvent.click(screen.getByRole("button", { name: "Accept selected" }));
    expect((await screen.findByRole("status", {})).textContent).toContain(
      "2 devices added to Home lab",
    );
    const call = f.mock.calls.find((c) =>
      String(c[0]).endsWith("/hosts/bulk"),
    )!;
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({
      ids: [1, 2],
      action: "accept",
      canvas_id: 7,
    });
    expect(screen.queryByText("10.0.0.1")).toBeNull();
    expect(screen.getByText("10.0.0.3")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Open canvas" }).getAttribute("href"),
    ).toBe("/canvas/7");
  });

  it("ignores a single row and removes it", async () => {
    const f = mockFetch({
      "GET /api/canvases": () => ({ body: [canvas] }),
      [PENDING]: () => ({ body: [host(1, "10.0.0.1"), host(2, "10.0.0.2")] }),
      "POST /api/discovery/hosts/1/ignore": () => ({
        body: { ...host(1, "10.0.0.1"), status: "ignored" },
      }),
    });
    renderQueue();
    await screen.findByText("10.0.0.1");
    fireEvent.click(screen.getByRole("button", { name: "Ignore 10.0.0.1" }));
    await waitFor(() => expect(screen.queryByText("10.0.0.1")).toBeNull());
    expect(
      f.mock.calls.some((c) => String(c[0]).endsWith("/hosts/1/ignore")),
    ).toBe(true);
    expect(screen.getByText("10.0.0.2")).toBeTruthy();
  });

  it("disables accept when there are no canvases", async () => {
    mockFetch({
      "GET /api/canvases": () => ({ body: [] }),
      [PENDING]: () => ({ body: [host(1, "10.0.0.1")] }),
    });
    renderQueue();
    await screen.findByText("10.0.0.1");
    const link = await screen.findByRole("link", {
      name: "Create a canvas first",
    });
    expect(link.getAttribute("href")).toBe("/canvas");
    expect(
      (
        screen.getByRole("button", {
          name: "Accept 10.0.0.1",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Accept selected",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("shows Retry on a load error and refetches", async () => {
    let n = 0;
    const f = mockFetch({
      "GET /api/canvases": () => ({ body: [canvas] }),
      [PENDING]: () =>
        n++ === 0
          ? { status: 500, body: { detail: "Scanner offline" } }
          : { body: [host(1, "10.0.0.1")] },
    });
    renderQueue();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Scanner offline",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("10.0.0.1")).toBeTruthy();
    expect(
      f.mock.calls.filter((c) => String(c[0]).includes("/hosts?")).length,
    ).toBe(2);
  });

  it("labels proxmox rows and filters by source", async () => {
    const lxc = {
      ...host(9, ""),
      source: "proxmox",
      ip: "",
      hostname: "ct-dns",
      open_ports: [],
      meta: {
        proxmox: {
          key: "lxc/105",
          kind: "lxc",
          vmid: 105,
          pve_node: "pve1",
          parent_key: "node/pve1",
        },
      },
    };
    mockFetch({
      "GET /api/canvases": () => ({ body: [canvas] }),
      [PENDING]: () => ({ body: [host(1, "10.0.0.1"), lxc] }),
    });
    renderQueue();
    expect(await screen.findByText("Proxmox LXC")).toBeTruthy();
    expect(screen.getByText("105").className).toContain("num");
    expect(screen.getByText("on pve1")).toBeTruthy();
    expect(screen.getByText("Unknown", { selector: "span.dim" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Accept.*ct-dns/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Proxmox" }));
    expect(screen.queryByText("10.0.0.1")).toBeNull();
    expect(screen.getByText("ct-dns")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Scan" }));
    expect(screen.getByText("10.0.0.1")).toBeTruthy();
    expect(screen.queryByText("ct-dns")).toBeNull();
  });

  it("shows the proxmox empty text", async () => {
    mockFetch({
      "GET /api/canvases": () => ({ body: [canvas] }),
      [PENDING]: () => ({ body: [host(1, "10.0.0.1")] }),
    });
    renderQueue();
    await screen.findByText("10.0.0.1");
    fireEvent.click(screen.getByRole("button", { name: "Proxmox" }));
    expect(
      screen.getByText(
        "No Proxmox devices pending. Import from Proxmox on the left.",
      ),
    ).toBeTruthy();
  });

  it("clears the selection when the source filter changes", async () => {
    mockFetch({
      "GET /api/canvases": () => ({ body: [canvas] }),
      [PENDING]: () => ({ body: [host(1, "10.0.0.1")] }),
    });
    renderQueue();
    await screen.findByText("10.0.0.1");
    fireEvent.click(screen.getByLabelText("Select 10.0.0.1"));
    expect(screen.getByText("1 selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Proxmox" }));
    expect(screen.queryByText("1 selected")).toBeNull();
  });
});
