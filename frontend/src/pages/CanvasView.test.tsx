import { createElement } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NodeChangeset, type ReactFlowProps } from "@xyflow/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionsSlotContext } from "../app/TopbarActions";
import { ReadOnlyContext } from "../auth/readOnly";
import type { CanvasDetail } from "../api/types";
import type { DeviceFlowNode } from "../canvas/flowTypes";
import CanvasView, { saveLayout } from "./CanvasView";

vi.mock("html-to-image", () => ({ toPng: vi.fn(), toSvg: vi.fn() }));

let failLayout = false;
vi.mock("../canvas/autoLayout", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../canvas/autoLayout")>();
  return {
    ...actual,
    autoLayout: (...a: Parameters<typeof actual.autoLayout>) => {
      if (failLayout) throw new Error("boom");
      return actual.autoLayout(...a);
    },
  };
});

let flowProps: ReactFlowProps | undefined;
// jsdom never measures nodes, so tests that need the measured state force it.
let forceInitialized = false;
vi.mock("@xyflow/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@xyflow/react")>();
  return {
    ...actual,
    useNodesInitialized: (...a: Parameters<typeof actual.useNodesInitialized>) => {
      const real = actual.useNodesInitialized(...a);
      return forceInitialized || real;
    },
    ReactFlow: (props: ReactFlowProps) => {
      flowProps = props;
      return createElement(actual.ReactFlow, props);
    },
  };
});

const stamp = { created_at: "", updated_at: "" };
const detail: CanvasDetail = {
  id: 1,
  name: "Home lab",
  description: "",
  is_default: true,
  layout_saved: true,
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

function renderAt(path = "/canvas/1", readOnly = false) {
  const slot = document.createElement("div");
  document.body.appendChild(slot);
  const router = createMemoryRouter(
    [{ path: "/canvas/:id", element: <CanvasView /> }],
    {
      initialEntries: [path],
    },
  );
  render(
    <ActionsSlotContext.Provider value={slot}>
      <ReadOnlyContext.Provider value={{ readOnly, base: "" }}>
        <RouterProvider router={router} />
      </ReadOnlyContext.Provider>
    </ActionsSlotContext.Provider>,
  );
}

afterEach(() => {
  cleanup();
  forceInitialized = false;
  failLayout = false;
  vi.unstubAllGlobals();
});

describe("CanvasView agent zones", () => {
  const agentNodes = Array.from({ length: 13 }, (_, i) => ({
    ...detail.nodes[0],
    id: 100 + i,
    zone_id: 7,
    label: `agent-${i}`,
    meta: { agent: true },
  }));
  const zoned: CanvasDetail = {
    ...detail,
    node_count: 13,
    zones: [
      { id: 7, canvas_id: 1, name: "Fleet", kind: "zone", vlan_id: null, color: "", x: 0, y: 0, width: 400, height: 300, collapsed: false, ...stamp },
    ] as unknown as CanvasDetail["zones"],
    nodes: agentNodes,
  };

  it("collapses a big agent zone once, remembers it, and stays clean", async () => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(zoned)));
    renderAt();
    expect(await screen.findByText("0/13 online")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("gridhaven.autoCollapsed.1")!)).toEqual([7]);
    expect((screen.getByRole("button", { name: "Save layout" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Expand zone Fleet" }));
    cleanup();
    renderAt();
    expect(await screen.findByLabelText("Collapse zone Fleet")).toBeTruthy();
    expect(screen.queryByText("0/13 online")).toBeNull();
  });
});

describe("CanvasView", () => {
  it("shows a loading status first", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    renderAt();
    expect(screen.getByRole("status").textContent).toContain("Loading canvas");
  });

  it("shows the error and refetches on Retry", async () => {
    let detailCalls = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url !== "/api/canvases/1") return Promise.resolve(ok([]));
      detailCalls += 1;
      return Promise.resolve(
        detailCalls === 1
          ? fail(500, "Database offline")
          : ok({ ...detail, nodes: [] }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Database offline",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("This canvas is empty")).toBeTruthy();
    expect(detailCalls).toBe(2);
  });

  it("shows Canvas not found on 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(fail(404, "Canvas 9 not found")),
    );
    renderAt("/canvas/9");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Canvas not found",
    );
    expect(
      screen
        .getByRole("link", { name: "Back to canvases" })
        .getAttribute("href"),
    ).toBe("/canvas");
  });

  it("shows the empty panel for a canvas with no nodes or zones", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(ok({ ...detail, nodes: [] })),
    );
    renderAt();
    expect(await screen.findByText("This canvas is empty")).toBeTruthy();
  });

  it("renders the name and device labels, with Save layout disabled", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(detail)));
    renderAt();
    expect(await screen.findByText("Home lab")).toBeTruthy();
    expect(await screen.findByText("opnsense")).toBeTruthy();
    const save = screen.getByRole("button", {
      name: "Save layout",
    }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it("shows live status on the faceplate without marking the layout dirty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url === "/api/canvases/1/status"
            ? ok([{ node_id: 5, state: "down", checks: 1, last_seen: null, last_change_at: null }])
            : ok(detail),
        ),
      ),
    );
    renderAt();
    expect(await screen.findByLabelText("status: down")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Save layout" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });
});

describe("CanvasView connect", () => {
  const two: CanvasDetail = {
    ...detail,
    nodes: [
      detail.nodes[0],
      { ...detail.nodes[0], id: 6, label: "switch", x: 300 },
    ],
  };
  const link = {
    id: 9,
    canvas_id: 1,
    source_id: 5,
    target_id: 6,
    kind: "ethernet",
    label: "",
    vlan_id: null,
    speed_mbps: null,
    ...stamp,
  };
  const conn = (source: string, target: string) => ({
    source,
    target,
    sourceHandle: null,
    targetHandle: null,
  });
  const linkCalls = (m: ReturnType<typeof vi.fn>) =>
    m.mock.calls.filter(([url]) => String(url).endsWith("/links"));

  function setup(post: unknown) {
    const fetchMock = vi
      .fn()
      .mockImplementation((url: string, init?: RequestInit) => {
        if (init?.method === "POST") return Promise.resolve(post);
        if (url === "/api/canvases") return Promise.resolve(ok([]));
        return Promise.resolve(ok(two));
      });
    vi.stubGlobal("fetch", fetchMock);
    renderAt();
    return fetchMock;
  }

  it("creates a link and adds an edge", async () => {
    const fetchMock = setup(ok(link));
    await screen.findByText("switch");
    expect(flowProps?.edges).toHaveLength(0);
    await act(async () => flowProps?.onConnect?.(conn("n-5", "n-6")));
    const calls = linkCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(JSON.parse((calls[0][1] as RequestInit).body as string)).toEqual({
      source_id: 5,
      target_id: 6,
      kind: "ethernet",
    });
    expect(flowProps?.edges?.map((e) => e.id)).toEqual(["l-9"]);
  });

  it("makes no call for a self or duplicate connection", async () => {
    const fetchMock = setup(ok(link));
    await screen.findByText("switch");
    await act(async () => flowProps?.onConnect?.(conn("n-5", "n-5")));
    await act(async () => flowProps?.onConnect?.(conn("n-5", "n-6")));
    await act(async () => flowProps?.onConnect?.(conn("n-6", "n-5")));
    expect(linkCalls(fetchMock)).toHaveLength(1);
    expect(flowProps?.isValidConnection?.(conn("n-5", "n-6"))).toBe(false);
  });

  it("shows an alert when the API refuses", async () => {
    setup(fail(422, "Link refused"));
    await screen.findByText("switch");
    await act(async () => flowProps?.onConnect?.(conn("n-5", "n-6")));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Link refused",
    );
    expect(flowProps?.edges).toHaveLength(0);
  });
});

describe("CanvasView editor panel", () => {
  const twoNodes: CanvasDetail = {
    ...detail,
    nodes: [
      detail.nodes[0],
      { ...detail.nodes[0], id: 6, label: "switch", type: "switch", x: 300 },
    ],
    links: [
      {
        id: 9,
        canvas_id: 1,
        source_id: 5,
        target_id: 6,
        kind: "ethernet",
        label: "uplink",
        vlan_id: null,
        speed_mbps: null,
        ...stamp,
      },
    ],
  };

  function setup(body: CanvasDetail, handler?: (url: string, init?: RequestInit) => unknown) {
    const fetchMock = vi
      .fn()
      .mockImplementation((url: string, init?: RequestInit) => {
        const custom = handler?.(url, init);
        if (custom) return Promise.resolve(custom);
        if (url === "/api/canvases" || String(url).startsWith("/api/models")) return Promise.resolve(ok([]));
        return Promise.resolve(ok(body));
      });
    vi.stubGlobal("fetch", fetchMock);
    renderAt();
    return fetchMock;
  }

  it("opens the panel with the device when it is clicked", async () => {
    setup(twoNodes);
    await screen.findByText("switch");
    expect(screen.queryByRole("complementary", { name: "Inspector" })).toBeNull();
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-5")!);
    });
    const panel = screen.getByRole("complementary", { name: "Inspector" });
    expect(within(panel).getByRole("heading", { name: "opnsense" })).toBeTruthy();
    expect(within(panel).getAllByText("10.0.1.1").length).toBeGreaterThan(0);
    expect(within(panel).getAllByText("Unknown").length).toBeGreaterThan(0);
    expect(within(panel).queryByLabelText("Label")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Edit" }));
    const form = screen.getByRole("complementary", { name: "Inspector" });
    expect((within(form).getByLabelText("Label") as HTMLInputElement).value).toBe("opnsense");
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    const back = screen.getByRole("complementary", { name: "Inspector" });
    expect(within(back).getByRole("heading", { name: "opnsense" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close panel" }));
    expect(screen.queryByRole("complementary", { name: "Inspector" })).toBeNull();
  });

  it("switches the drawer to the peer when a connection row is clicked", async () => {
    setup(twoNodes);
    await screen.findByText("switch");
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }));
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-5")!);
    });
    const panel = screen.getByRole("complementary", { name: "Inspector" });
    expect(within(panel).getByRole("heading", { name: "opnsense" })).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(panel).getByRole("button", { name: /switch/ }));
    });
    expect(within(panel).getByRole("heading", { name: "switch" })).toBeTruthy();
  });

  it("reconciles edges from links.list after a cable change without refetching the canvas", async () => {
    const cableRow = {
      id: 3,
      canvas_id: 1,
      a: { node_id: 5, node_label: "opnsense", port_key: "lan:1", side: "front" },
      b: { node_id: 6, node_label: "switch", port_key: "lan:2", side: "front" },
      link_id: 9,
      label: "",
      color: "",
      ...stamp,
    };
    const fresh = { ...twoNodes.links[0], id: 11 };
    const fetchMock = setup(twoNodes, (url, init) => {
      if (url === "/api/canvases/1/cables") return ok([cableRow]);
      if (url === "/api/cables/3" && init?.method === "DELETE") return ok(null);
      if (url === "/api/canvases/1/links") return ok([fresh]);
      return undefined;
    });
    await screen.findByText("switch");
    expect(flowProps?.edges?.map((e) => e.id)).toEqual(["l-9"]);
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-5")!);
    });
    const panel = screen.getByRole("complementary", { name: "Inspector" });
    const canvasFetches = () => fetchMock.mock.calls.filter((c) => c[0] === "/api/canvases/1").length;
    const before = canvasFetches();
    const x = flowProps!.nodes!.map((n) => n.position.x);
    await act(async () => {
      fireEvent.click(await within(panel).findByRole("button", { name: /Delete cable lan:1/ }));
    });
    await act(async () => {
      fireEvent.click(within(panel).getByRole("button", { name: "Yes" }));
    });
    await waitFor(() => expect(flowProps?.edges?.map((e) => e.id)).toEqual(["l-11"]));
    expect(canvasFetches()).toBe(before);
    expect(flowProps!.nodes!.map((n) => n.position.x)).toEqual(x);
  });

  it("shows a read-only drawer without Edit or Add cable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(url === "/api/canvases" ? ok([]) : ok(twoNodes)),
      ),
    );
    renderAt("/canvas/1", true);
    await screen.findByText("switch");
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-5")!);
    });
    const panel = screen.getByRole("complementary", { name: "Inspector" });
    expect(within(panel).getByRole("heading", { name: "opnsense" })).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Add cable" })).toBeNull();
  });

  it("closes on Escape", async () => {
    setup(twoNodes);
    await screen.findByText("switch");
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-5")!);
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.keyDown(screen.getByLabelText("Label"), { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Inspector" })).toBeNull();
  });

  it("keeps the panel open on Escape in a field with unsaved edits", async () => {
    setup(twoNodes);
    await screen.findByText("switch");
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-5")!);
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Label"), { target: { value: "edge" } });
    fireEvent.keyDown(screen.getByLabelText("Label"), { key: "Escape" });
    expect(screen.getByRole("complementary", { name: "Inspector" })).toBeTruthy();
  });

  it("asks before switching away from unsaved edits", async () => {
    setup(twoNodes);
    await screen.findByText("switch");
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirm);
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-5")!);
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Label"), { target: { value: "edge" } });
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-6")!);
    });
    expect(confirm).toHaveBeenCalledWith("Discard unsaved changes?");
    expect((screen.getByLabelText("Label") as HTMLInputElement).value).toBe("edge");
  });

  it("opens the link form from an edge click", async () => {
    setup(twoNodes);
    await screen.findByText("switch");
    await act(async () => {
      flowProps?.onEdgeClick?.({} as never, flowProps.edges!.find((e) => e.id === "l-9")!);
    });
    expect((screen.getByLabelText("Label") as HTMLInputElement).value).toBe("uplink");
    expect(screen.getByRole("button", { name: "Delete link" })).toBeTruthy();
  });

  it("adds a device on an empty canvas", async () => {
    const created = { ...detail.nodes[0], id: 11, label: "pi-hole", type: "service" as const };
    setup({ ...detail, nodes: [] }, (_url, init) =>
      init?.method === "POST" ? ok(created) : undefined,
    );
    await screen.findByText("Add a device to start mapping this network.");
    const buttons = screen.getAllByRole("button", { name: "Add device" });
    fireEvent.click(buttons[buttons.length - 1]);
    const panel = screen.getByRole("complementary", { name: "Inspector" });
    fireEvent.change(within(panel).getByLabelText("Label"), { target: { value: "pi-hole" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Add device" }));
    await waitFor(() => expect(flowProps?.nodes?.map((n) => n.id)).toEqual(["n-11"]));
    expect(await screen.findByText("pi-hole")).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Inspector" })).toBeNull();
    expect(screen.queryByText("This canvas is empty")).toBeNull();
  });

  it("deletes a device with its edges", async () => {
    setup(twoNodes, (_url, init) =>
      init?.method === "DELETE" ? { ok: true, status: 204, statusText: "" } : undefined,
    );
    vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
    await screen.findByText("switch");
    expect(flowProps?.edges).toHaveLength(1);
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-6")!);
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete device" }));
    await waitFor(() => expect(flowProps?.nodes?.map((n) => n.id)).toEqual(["n-5"]));
    expect(flowProps?.edges).toHaveLength(0);
    expect(screen.queryByRole("complementary", { name: "Inspector" })).toBeNull();
  });

  it("shows a stale notice when the device is gone", async () => {
    setup(twoNodes, (_url, init) =>
      init?.method === "PATCH" ? fail(404, "Node 5 not found") : undefined,
    );
    await screen.findByText("switch");
    await act(async () => {
      flowProps?.onNodeClick?.({} as never, flowProps.nodes!.find((n) => n.id === "n-5")!);
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Label"), { target: { value: "edge" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("This device no longer exists")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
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
      data: { type: "router", label: "gw", ip: "", hostname: "", services: [], apiId: 5 },
    };
    await saveLayout(1, [node], { x: 3.2, y: 4.7, zoom: 1.5 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/canvases/1/layout");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({
      viewport: { x: 3, y: 5, zoom: 1.5 },
      nodes: [{ id: 5, x: 10, y: 21, zone_id: null }],
      zones: [],
    });
  });
});

describe("CanvasView keyboard and search", () => {
  function setup(body: CanvasDetail = detail) {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(ok(url === "/api/canvases" ? [] : body)),
      ),
    );
    renderAt();
  }

  it("focuses the search on /", async () => {
    setup();
    await screen.findByText("opnsense");
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).toBe(
      screen.getByRole("combobox", { name: "Search devices" }),
    );
  });

  it("opens the create panel on n", async () => {
    setup();
    await screen.findByText("opnsense");
    fireEvent.keyDown(document.body, { key: "n" });
    expect(await screen.findByText("New device")).toBeTruthy();
  });

  it("ignores n typed inside an input", async () => {
    setup();
    await screen.findByText("opnsense");
    const input = screen.getByRole("combobox", { name: "Search devices" });
    fireEvent.keyDown(input, { key: "n" });
    expect(screen.queryByText("New device")).toBeNull();
  });

  it("opens a node's panel from a search result", async () => {
    // Reduced motion: no animated setCenter, which is timing-sensitive in jsdom.
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }));
    setup();
    await screen.findByText("opnsense");
    const input = screen.getByRole("combobox", { name: "Search devices" });
    fireEvent.change(input, { target: { value: "10.0.1" } });
    const opt = within(screen.getByRole("listbox", { name: "Device results" })).getByRole("option");
    expect(opt.textContent).toContain("opnsense");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Device")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "opnsense" })).toBeTruthy();
  });

  it("says when nothing matches and disables the field on an empty canvas", async () => {
    setup();
    await screen.findByText("opnsense");
    const input = screen.getByRole("combobox", { name: "Search devices" });
    fireEvent.change(input, { target: { value: "zzzz" } });
    expect(screen.getByText("No devices match “zzzz”")).toBeTruthy();
    cleanup();
    setup({ ...detail, nodes: [] });
    const empty = (await screen.findByPlaceholderText("No devices yet")) as HTMLInputElement;
    expect(empty.disabled).toBe(true);
  });
});

describe("CanvasView layout import", () => {
  const layoutFile = {
    format: "gridhaven.layout",
    version: 1,
    canvas_id: 1,
    canvas_name: "Home lab",
    exported_at: "2026-01-01T00:00:00Z",
    layout: { viewport: { x: 0, y: 0, zoom: 1 }, nodes: [{ id: 5, x: 1, y: 2 }], zones: [] },
  };

  function setup() {
    let detailCalls = 0;
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "POST") return Promise.resolve(ok(layoutFile.layout));
      if (url === "/api/canvases/1") {
        detailCalls += 1;
        return Promise.resolve(ok(detail));
      }
      return Promise.resolve(ok([]));
    });
    vi.stubGlobal("fetch", fetchMock);
    renderAt();
    return { fetchMock, detailCalls: () => detailCalls };
  }
  const posts = (m: ReturnType<typeof vi.fn>) =>
    m.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST");
  const pick = (text: string) => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const f = new File([text], "layout.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [f] } });
  };

  it("imports a valid file, refetches and confirms", async () => {
    const { fetchMock, detailCalls } = setup();
    await screen.findByText("opnsense");
    pick(JSON.stringify(layoutFile));
    expect(await screen.findByText("Layout imported")).toBeTruthy();
    const p = posts(fetchMock);
    expect(p).toHaveLength(1);
    expect(String(p[0][0])).toBe("/api/canvases/1/layout/import");
    expect(detailCalls()).toBe(2);
    expect(
      (screen.getByRole("button", { name: "Save layout" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("shows an alert for a non-layout file and calls nothing", async () => {
    const { fetchMock } = setup();
    await screen.findByText("opnsense");
    const before = fetchMock.mock.calls.length;
    pick("not json");
    expect((await screen.findByRole("alert")).textContent).toContain("Not a Gridhaven layout file");
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it("aborts when dirty and the confirm is cancelled", async () => {
    const { fetchMock } = setup();
    await screen.findByText("opnsense");
    await act(async () => flowProps?.onMoveEnd?.(new MouseEvent("mouseup"), { x: 5, y: 5, zoom: 1 }));
    await screen.findByText("Unsaved changes");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    pick(JSON.stringify(layoutFile));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith("Discard unsaved layout changes and import?"),
    );
    expect(posts(fetchMock)).toHaveLength(0);
    confirm.mockRestore();
  });
});

describe("CanvasView auto layout", () => {
  const router = detail.nodes[0]!;
  const unsaved: CanvasDetail = {
    ...detail,
    layout_saved: false,
    node_count: 2,
    link_count: 1,
    nodes: [
      { ...router, x: 0, y: 0 },
      { ...router, id: 6, type: "switch", label: "core-sw", x: 0, y: 0 },
    ],
    links: [
      { id: 1, canvas_id: 1, source_id: 5, target_id: 6, kind: "ethernet", label: "", vlan_id: null, speed_mbps: null, ...stamp },
    ],
  };
  const pos = (id: string) => flowProps!.nodes!.find((n) => n.id === id)!.position;

  function setup(body: CanvasDetail, readOnly = false) {
    forceInitialized = true;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(ok(url === "/api/canvases" ? [] : body)),
      ),
    );
    renderAt("/canvas/1", readOnly);
  }

  it("arranges an unsaved canvas on load and marks it dirty without saving", async () => {
    setup(unsaved);
    expect(await screen.findByText("Unsaved changes")).toBeTruthy();
    expect(pos("n-5").y).toBeLessThan(pos("n-6").y);
    expect(pos("n-6").y - pos("n-5").y).toBeGreaterThanOrEqual(72 + 80);
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "PUT")).toBe(false);
    expect(screen.queryByText("Layout applied.", { exact: false })).toBeNull();
  });

  it("passes nodesConnectable false in the read-only share view and true when editable", async () => {
    setup({ ...unsaved, layout_saved: true }, true);
    await screen.findByText("core-sw");
    expect(flowProps?.nodesConnectable).toBe(false);
    cleanup();
    setup({ ...unsaved, layout_saved: true }, false);
    await screen.findByText("core-sw");
    expect(flowProps?.nodesConnectable).toBe(true);
  });

  it("leaves a saved canvas alone", async () => {
    setup({ ...unsaved, layout_saved: true });
    await screen.findByText("core-sw");
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(pos("n-5")).toEqual({ x: 0, y: 0 });
  });

  it("re-runs from the button and from l, and ignores l in a field", async () => {
    setup({ ...unsaved, layout_saved: true });
    await screen.findByText("core-sw");
    fireEvent.click(screen.getByRole("button", { name: "Auto layout" }));
    expect(await screen.findByText("Unsaved changes")).toBeTruthy();
    expect(pos("n-5").y).toBeLessThan(pos("n-6").y);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.queryByText("Unsaved changes")).toBeNull());
    expect(pos("n-6")).toEqual({ x: 0, y: 0 });

    fireEvent.keyDown(screen.getByRole("combobox", { name: "Search devices" }), { key: "l" });
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    fireEvent.keyDown(document.body, { key: "l" });
    expect(await screen.findByText("Unsaved changes")).toBeTruthy();
  });

  it("undoes the first-load layout with Undo and Ctrl+Z, and redoes it", async () => {
    setup(unsaved);
    await screen.findByText("Unsaved changes");
    const arranged = { ...pos("n-6") };
    expect(arranged).not.toEqual({ x: 0, y: 0 });
    expect(screen.queryByText("Layout applied.", { exact: false })).toBeNull();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    await waitFor(() => expect(pos("n-6")).toEqual({ x: 0, y: 0 }));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(pos("n-6")).toEqual(arranged));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    await waitFor(() => expect(pos("n-6")).toEqual({ x: 0, y: 0 }));
    fireEvent.keyDown(document.body, { key: "y", ctrlKey: true });
    await waitFor(() => expect(pos("n-6")).toEqual(arranged));
  });

  it("starts with both history buttons disabled on a saved canvas", async () => {
    setup({ ...unsaved, layout_saved: true });
    await screen.findByText("core-sw");
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(pos("n-5")).toEqual({ x: 0, y: 0 });
  });

  it("undoes and redoes auto layout with the buttons", async () => {
    setup({ ...unsaved, layout_saved: true });
    await screen.findByText("core-sw");
    fireEvent.click(screen.getByRole("button", { name: "Auto layout" }));
    await screen.findByText("Unsaved changes");
    const arranged = { ...pos("n-6") };
    const undo = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const redo = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;
    expect(undo.disabled).toBe(false);
    expect(redo.disabled).toBe(true);
    fireEvent.click(undo);
    await waitFor(() => expect(pos("n-6")).toEqual({ x: 0, y: 0 }));
    expect(undo.disabled).toBe(true);
    expect(redo.disabled).toBe(false);
    fireEvent.click(redo);
    await waitFor(() => expect(pos("n-6")).toEqual(arranged));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("does not undo from inside a field", async () => {
    setup({ ...unsaved, layout_saved: true });
    await screen.findByText("core-sw");
    fireEvent.click(screen.getByRole("button", { name: "Auto layout" }));
    await screen.findByText("Unsaved changes");
    const arranged = { ...pos("n-6") };
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Search devices" }), { key: "z", ctrlKey: true });
    expect(pos("n-6")).toEqual(arranged);
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("undoes and redoes a zone collapse", async () => {
    const zone = {
      id: 1, canvas_id: 1, name: "DMZ", kind: "zone" as const, vlan_id: null, color: "",
      x: 0, y: 0, width: 400, height: 300, collapsed: false, ...stamp,
    };
    setup({ ...unsaved, layout_saved: true, zones: [zone] });
    await screen.findByText("core-sw");
    const collapsedZone = () => (flowProps!.nodes!.find((n) => n.id === "z-1")!.data as { collapsed: boolean }).collapsed;
    act(() => flowProps!.onNodesChange!(new NodeChangeset([{ type: "select", id: "z-1", selected: true }]) as never));
    fireEvent.keyDown(document.body, { key: "z" });
    await waitFor(() => expect(collapsedZone()).toBe(true));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(collapsedZone()).toBe(false));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(collapsedZone()).toBe(true));
  });

  it("hides the history buttons in the read-only view", async () => {
    setup({ ...unsaved, layout_saved: true }, true);
    await screen.findByText("core-sw");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Redo" })).toBeNull();
  });

  it("shows an error with Retry and leaves positions unchanged on failure", async () => {
    failLayout = true;
    setup(unsaved);
    expect((await screen.findByRole("alert")).textContent).toContain("Auto layout failed");
    expect(pos("n-6")).toEqual({ x: 0, y: 0 });
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    failLayout = false;
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Unsaved changes")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lays out a read-only view without a button or a dirty state", async () => {
    setup(unsaved, true);
    await waitFor(() => expect(pos("n-6").y).toBeGreaterThan(pos("n-5").y));
    expect(screen.queryByRole("button", { name: "Auto layout" })).toBeNull();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("disables the button on an empty canvas", async () => {
    setup({ ...unsaved, nodes: [], links: [], node_count: 0, link_count: 0 });
    await screen.findByText("This canvas is empty");
    expect((screen.getByRole("button", { name: "Auto layout" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens the drawer of ?node=<id> once and ignores unknown ids", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(detail)));
    renderAt("/canvas/1?node=5");
    expect(await screen.findByText("Device")).toBeTruthy();
    cleanup();
    renderAt("/canvas/1?node=999");
    await screen.findByText("opnsense");
    expect(screen.queryByText("Device")).toBeNull();
  });

  it("toggles edge labels with t, persists, and ignores t inside an input", async () => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(detail)));
    renderAt();
    const btn = await screen.findByRole("button", { name: "Labels" });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(document, { key: "t" });
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem("gridhaven.canvas.labels")).toBe("1");
    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: "t" });
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    input.remove();
    fireEvent.keyDown(document, { key: "t" });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem("gridhaven.canvas.labels")).toBe("0");
  });

  it("has a Snap toggle that # flips and persists", async () => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(detail)));
    renderAt();
    const btn = await screen.findByRole("button", { name: "Snap" });
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(document, { key: "#", shiftKey: true });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem("gridhaven.snap")).toBe("0");
    localStorage.clear();
  });

  it("does not render Snap in the read-only view", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(detail)));
    renderAt("/canvas/1", true);
    await screen.findByRole("button", { name: "Labels" });
    expect(screen.queryByRole("button", { name: "Snap" })).toBeNull();
  });
});

describe("CanvasView align toolbar", () => {
  const router = detail.nodes[0]!;
  const trio: CanvasDetail = {
    ...detail,
    layout_saved: true,
    node_count: 3,
    nodes: [
      { ...router, id: 5, label: "opnsense", x: 40, y: 0 },
      { ...router, id: 6, type: "switch", label: "core-sw", x: 300, y: 200 },
      { ...router, id: 7, type: "server", label: "pve-1", x: 600, y: 400 },
    ],
  };
  const pos = (id: string) => flowProps!.nodes!.find((n) => n.id === id)!.position;
  const select = (...ids: string[]) =>
    act(() =>
      flowProps!.onNodesChange!(
        new NodeChangeset(ids.map((id) => ({ type: "select" as const, id, selected: true }))) as never,
      ),
    );

  function setup(readOnly = false) {
    forceInitialized = true;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url === "/api/canvases" ? [] : trio))),
    );
    renderAt("/canvas/1", readOnly);
  }
  const toolbar = () => screen.queryByRole("toolbar", { name: "Arrange selection" });

  it("shows the toolbar with 8 buttons once two devices are selected", async () => {
    setup();
    await screen.findByText("core-sw");
    expect(toolbar()).toBeNull();
    select("n-5");
    expect(toolbar()).toBeNull();
    select("n-6");
    const bar = await waitFor(() => {
      const t = toolbar();
      expect(t).not.toBeNull();
      return t!;
    });
    expect(within(bar).getAllByRole("button")).toHaveLength(8);
  });

  it("aligns left, then undoes and redoes with the keyboard", async () => {
    setup();
    await screen.findByText("core-sw");
    select("n-5", "n-6");
    fireEvent.click(await screen.findByRole("button", { name: "Align left" }));
    await waitFor(() => expect(pos("n-6").x).toBe(pos("n-5").x));
    expect(pos("n-5").x).toBe(40);
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    await waitFor(() => expect(pos("n-6").x).toBe(300));
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(pos("n-6").x).toBe(40));
  });

  it("disables distribute with two selected and enables it with three", async () => {
    setup();
    await screen.findByText("core-sw");
    select("n-5", "n-6");
    const dh = (await screen.findByRole("button", { name: "Distribute horizontally" })) as HTMLButtonElement;
    expect(dh.disabled).toBe(true);
    expect(dh.title).toBe("Select 3 or more");
    select("n-7");
    await waitFor(() => expect(dh.disabled).toBe(false));
  });

  it("does not open the editor panel on shift-click, but does on a plain click", async () => {
    setup();
    await screen.findByText("core-sw");
    const node = () => flowProps!.nodes!.find((n) => n.id === "n-6")!;
    await act(async () => {
      flowProps?.onNodeClick?.({ shiftKey: true } as never, node());
    });
    expect(screen.queryByRole("complementary", { name: "Inspector" })).toBeNull();
    await act(async () => {
      flowProps?.onNodeClick?.({ shiftKey: false } as never, node());
    });
    expect(screen.getByRole("complementary", { name: "Inspector" })).toBeTruthy();
  });

  it("omits the toolbar in read-only mode", async () => {
    setup(true);
    await screen.findByText("core-sw");
    select("n-5", "n-6");
    expect(toolbar()).toBeNull();
  });
});
