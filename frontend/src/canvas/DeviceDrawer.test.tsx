import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import type { CheckState, Link, Node } from "../api/types";
import DeviceDrawer from "./DeviceDrawer";
import { clearModelCache } from "../models/useModel";
import { poe24 } from "../models/panelLayout.fixtures";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { links: { create: vi.fn() }, models: { get: vi.fn() } } };
});
vi.mock("../checks/ChecksSection", () => ({ default: () => <section aria-label="Checks stub" /> }));
vi.mock("../docs/NodeDocsButton", () => ({
  default: () => <button type="button">Docs stub</button>,
}));

const node = (over: Partial<Node>): Node => ({
  id: 1,
  canvas_id: 1,
  zone_id: null,
  parent_id: null,
  type: "server",
  label: "pve-01",
  hostname: "pve-01.lan",
  ip: "10.0.0.5",
  mac: "AA:BB:CC:DD:EE:FF",
  notes: "",
  x: 0,
  y: 0,
  meta: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "",
  ...over,
});

const pve = node({ meta: { model: "MS-01", os: "Proxmox 8", discovery: { source: "scan", open_ports: [8006] } } });
const nas = node({ id: 2, type: "nas", label: "nas-01", ip: "10.0.0.9", hostname: "", mac: "" });
const sw = node({ id: 3, type: "switch", label: "core-sw", ip: "10.0.0.2", hostname: "", mac: "" });
const link = (over: Partial<Link>): Link => ({
  id: 10,
  canvas_id: 1,
  source_id: 1,
  target_id: 2,
  kind: "ethernet",
  label: "",
  vlan_id: null,
  speed_mbps: null,
  created_at: "",
  updated_at: "",
  ...over,
});

function renderDrawer(over: Partial<Parameters<typeof DeviceDrawer>[0]> = {}) {
  const props = {
    node: pve,
    canvasId: 1,
    nodes: [pve, nas, sw],
    links: [link({ vlan_id: 20, speed_mbps: 2500, label: "uplink" })],
    statuses: new Map<number, CheckState>([[1, "up"], [2, "down"]]),
    lastSeen: new Map<number, string | null>([[1, new Date(Date.now() - 12_000).toISOString()]]),
    readOnly: false,
    onEdit: vi.fn(),
    onSelectPeer: vi.fn(),
    onLinkCreated: vi.fn(),
    ...over,
  };
  render(<DeviceDrawer {...props} />);
  return props;
}

afterEach(() => {
  clearModelCache();
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("DeviceDrawer", () => {
  it("shows the header: name, model, IP, status word and last seen", () => {
    renderDrawer();
    expect(screen.getByRole("heading", { name: /pve-01/ })).toBeTruthy();
    expect(screen.getByText("MS-01")).toBeTruthy();
    expect(screen.getAllByText("10.0.0.5").length).toBeGreaterThan(0);
    expect(screen.getByText("Up")).toBeTruthy();
    expect(screen.getByText("seen 12s ago")).toBeTruthy();
  });

  it("shows Unknown and 'not checked yet' before status loads", () => {
    renderDrawer({ statuses: new Map(), lastSeen: new Map(), links: [] });
    expect(screen.getByText("Unknown")).toBeTruthy();
    expect(screen.getByText("not checked yet")).toBeTruthy();
  });

  it("lists details and omits empty values", () => {
    renderDrawer({ node: { ...pve, hostname: "", mac: "" } });
    expect(screen.getByText("OS")).toBeTruthy();
    expect(screen.getByText("Proxmox 8")).toBeTruthy();
    expect(screen.getByText("scan")).toBeTruthy();
    expect(screen.queryByText("Hostname")).toBeNull();
    expect(screen.queryByText("MAC")).toBeNull();
    expect(screen.queryByText("Serial")).toBeNull();
  });

  it("ticks the last-seen age once a second", () => {
    vi.useFakeTimers();
    renderDrawer({ lastSeen: new Map([[1, new Date(Date.now() - 12_000).toISOString()]]) });
    expect(screen.getByText("seen 12s ago")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText("seen 15s ago")).toBeTruthy();
  });

  it("calls onEdit from the Edit button", () => {
    const p = renderDrawer();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(p.onEdit).toHaveBeenCalled();
  });

  it("lists connections and selects the peer on click", () => {
    const p = renderDrawer();
    const row = screen.getByRole("button", { name: /nas-01/ });
    expect(row.textContent).toContain("Ethernet");
    expect(row.textContent).toContain("uplink");
    expect(row.textContent).toContain("VLAN 20");
    expect(within(row).getByText("Down")).toBeTruthy();
    fireEvent.click(row);
    expect(p.onSelectPeer).toHaveBeenCalledWith(2);
  });

  it("explains an empty connection list", () => {
    renderDrawer({ links: [] });
    expect(screen.getByText("No connections yet. Drag from a handle or use Add cable.")).toBeTruthy();
  });

  it("shows Manage only for an http(s) address", () => {
    renderDrawer({ node: node({ meta: { mgmt_url: "https://10.0.0.5:8006" } }) });
    const a = screen.getByRole("link", { name: "Manage" });
    expect(a.getAttribute("href")).toBe("https://10.0.0.5:8006/");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    cleanup();
    renderDrawer({ node: node({ type: "nas", meta: { mgmt_url: "javascript:alert(1)" } }) });
    expect(screen.queryByRole("link", { name: "Manage" })).toBeNull();
  });

  it("hides Edit and Add cable when read-only", () => {
    renderDrawer({ readOnly: true });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add cable" })).toBeNull();
    expect(screen.getByRole("heading", { name: /pve-01/ })).toBeTruthy();
  });

  it("creates a cable to the chosen device", async () => {
    const created = link({ id: 11, target_id: 3 });
    vi.mocked(api.links.create).mockResolvedValue(created);
    const p = renderDrawer();
    fireEvent.click(screen.getByRole("button", { name: "Add cable" }));
    fireEvent.change(screen.getByLabelText("Find device"), { target: { value: "core" } });
    const select = screen.getByLabelText("Connect to") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      "Choose a device",
      "core-sw (10.0.0.2)",
    ]);
    fireEvent.change(select, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(p.onLinkCreated).toHaveBeenCalledWith(created));
    expect(api.links.create).toHaveBeenCalledWith(1, { source_id: 1, target_id: 3, kind: "ethernet" });
  });

  it("refuses a duplicate pair inline", async () => {
    const p = renderDrawer();
    fireEvent.click(screen.getByRole("button", { name: "Add cable" }));
    fireEvent.change(screen.getByLabelText("Connect to"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Already connected");
    expect(api.links.create).not.toHaveBeenCalled();
    expect(p.onLinkCreated).not.toHaveBeenCalled();
  });

  it("maps a server 409 to the same message", async () => {
    vi.mocked(api.links.create).mockRejectedValue(new ApiError(409, "duplicate", "duplicate"));
    renderDrawer({ links: [] });
    fireEvent.click(screen.getByRole("button", { name: "Add cable" }));
    fireEvent.change(screen.getByLabelText("Connect to"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Already connected");
  });

  it("shows a Front panel section for a catalog model and prefers its name in the header", async () => {
    vi.mocked(api.models.get).mockResolvedValue({ ...poe24, vendor: "Mikrotik", name: "CRS326" });
    renderDrawer({ node: { ...pve, model_slug: "sw-24" } });
    expect(screen.getByRole("status", { name: "Loading front panel" })).toBeTruthy();
    const section = await screen.findByRole("region", { name: /Front panel/ });
    expect(section.querySelector("svg.front-panel__svg")).not.toBeNull();
    expect(screen.getAllByText("Mikrotik CRS326").length).toBeGreaterThan(0);
    expect(screen.queryByText("MS-01")).toBeNull();
  });

  it("shows Model unavailable with a working Retry", async () => {
    vi.mocked(api.models.get).mockRejectedValueOnce(new Error("boom")).mockResolvedValue(poe24);
    renderDrawer({ node: { ...pve, model_slug: "sw-24" } });
    expect(await screen.findByText("Model unavailable")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(document.querySelector("svg.front-panel__svg")).not.toBeNull());
    expect(screen.queryByText("Model unavailable")).toBeNull();
  });

  it("has no Front panel section without a model slug", () => {
    renderDrawer();
    expect(screen.queryByText("Front panel")).toBeNull();
    expect(api.models.get).not.toHaveBeenCalled();
  });
});
