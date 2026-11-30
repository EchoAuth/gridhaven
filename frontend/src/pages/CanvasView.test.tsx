import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionsSlotContext } from "../app/TopbarActions";
import type { CanvasDetail } from "../api/types";
import type { DeviceFlowNode } from "../canvas/flowTypes";
import CanvasView, { saveLayout } from "./CanvasView";

const stamp = { created_at: "", updated_at: "" };
const detail: CanvasDetail = {
  id: 1,
  name: "Home lab",
  description: "",
  is_default: true,
  viewport: { x: 0, y: 0, zoom: 1 },
  node_count: 1,
  link_count: 0,
  ...stamp,
  zones: [],
  links: [],
  nodes: [
    {
      id: 5,
      canvas_id: 1,
      zone_id: null,
      parent_id: null,
      type: "router",
      label: "opnsense",
      hostname: "",
      ip: "10.0.1.1",
      mac: "",
      notes: "",
      x: 40,
      y: 60,
      meta: {},
      ...stamp,
    },
  ],
};

const ok = (body: unknown) => ({
  ok: true,
  status: 200,
  statusText: "",
  json: () => Promise.resolve(body),
});
const fail = (status: number, detail: string) => ({
  ok: false,
  status,
  statusText: "",
  json: () => Promise.resolve({ detail }),
});

function renderAt(path = "/canvas/1") {
  const slot = document.createElement("div");
  document.body.appendChild(slot);
  const router = createMemoryRouter([{ path: "/canvas/:id", element: <CanvasView /> }], {
    initialEntries: [path],
  });
  render(
    <ActionsSlotContext.Provider value={slot}>
      <RouterProvider router={router} />
    </ActionsSlotContext.Provider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CanvasView", () => {
  it("shows a loading status first", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    renderAt();
    expect(screen.getByRole("status").textContent).toContain("Loading canvas");
  });

  it("shows the error and refetches on Retry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(fail(500, "Database offline"))
      .mockResolvedValueOnce(ok({ ...detail, nodes: [] }));
    vi.stubGlobal("fetch", fetchMock);
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toContain("Database offline");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("This canvas is empty")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shows Canvas not found on 404", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(fail(404, "Canvas 9 not found")));
    renderAt("/canvas/9");
    expect((await screen.findByRole("alert")).textContent).toContain("Canvas not found");
    expect(screen.getByRole("link", { name: "Back to canvases" }).getAttribute("href")).toBe(
      "/canvas",
    );
  });

  it("shows the empty panel for a canvas with no nodes or zones", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok({ ...detail, nodes: [] })));
    renderAt();
    expect(await screen.findByText("This canvas is empty")).toBeTruthy();
  });

  it("renders the name and device labels, with Save layout disabled", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(detail)));
    renderAt();
    expect(await screen.findByText("Home lab")).toBeTruthy();
    expect(await screen.findByText("opnsense")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save layout" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });
});

describe("saveLayout", () => {
  it("sends exactly one PUT with the Layout shape", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok({}));
    vi.stubGlobal("fetch", fetchMock);
    const node: DeviceFlowNode = {
      id: "n-5",
      type: "device",
      position: { x: 10.4, y: 20.6 },
      data: { type: "router", label: "gw", ip: "", hostname: "", apiId: 5 },
    };
    await saveLayout(1, [node], { x: 3.2, y: 4.7, zoom: 1.5 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/canvases/1/layout");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({
      viewport: { x: 3, y: 5, zoom: 1.5 },
      nodes: [{ id: 5, x: 10, y: 21 }],
      zones: [],
    });
  });
});
