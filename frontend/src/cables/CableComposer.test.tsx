import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import type { Cable, Node } from "../api/types";
import { clearModelCache } from "../models/useModel";
import { eight, grp, mk } from "../models/panelLayout.fixtures";
import CableComposer from "./CableComposer";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { models: { get: vi.fn() }, createCable: vi.fn() } };
});

const patch = mk("pp-24", [grp({ id: "front", type: "rj45", count: 12 })], { kind: "patch_panel" });
const node = (over: Partial<Node>): Node => ({
  id: 1,
  canvas_id: 1,
  zone_id: null,
  parent_id: null,
  type: "switch",
  label: "sw-core",
  hostname: "",
  ip: "10.0.0.2",
  mac: "",
  notes: "",
  x: 0,
  y: 0,
  meta: {},
  created_at: "",
  updated_at: "",
  model_slug: "sw-8",
  ...over,
});
const a = node({});
const nas = node({ id: 2, label: "nas-1", ip: "10.0.0.9", type: "nas", model_slug: "sw-8" });
const pp = node({ id: 3, label: "pp-1", ip: "", type: "switch", model_slug: "pp-24" });
const bare = node({ id: 4, label: "bare", model_slug: null });

const cable = (over: Partial<Cable> = {}): Cable => ({
  id: 9,
  canvas_id: 1,
  a: { node_id: 2, node_label: "nas-1", port_key: "lan:5", side: "front" },
  b: { node_id: 7, node_label: "x", port_key: "lan:1", side: "front" },
  link_id: null,
  bond_id: null,
  label: "",
  color: "",
  created_at: "",
  updated_at: "",
  ...over,
});

function setup(over: Partial<Parameters<typeof CableComposer>[0]> = {}) {
  vi.mocked(api.models.get).mockImplementation(async (slug: string) => (slug === "pp-24" ? patch : eight));
  const props = {
    node: a,
    canvasId: 1,
    nodes: [a, nas, pp, bare],
    cables: [] as Cable[],
    onCreated: vi.fn(),
    onCancel: vi.fn(),
    ...over,
  };
  render(<CableComposer {...props} />);
  return props;
}

const port = (end: string, key: string) => {
  const g = screen.getByRole("group", { name: end });
  return g.querySelector(`[data-port-key="${key}"]`) as SVGGElement;
};

afterEach(() => {
  clearModelCache();
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("CableComposer", () => {
  it("click-click creates a cable between the chosen ports", async () => {
    const made = cable();
    vi.mocked(api.createCable).mockResolvedValue(made);
    const p = setup();
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    fireEvent.click(port("From sw-core", "lan:3"));
    expect(screen.getByText("Pick a device to cable to")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cable to"), { target: { value: "2" } });
    await waitFor(() => expect(port("To nas-1", "lan:1")).toBeTruthy());
    fireEvent.click(port("To nas-1", "lan:1"));
    expect(screen.getByRole("status").textContent).toBe("sw-core lan:3 -> nas-1 lan:1");
    fireEvent.click(screen.getByRole("button", { name: "Create cable" }));
    await waitFor(() => expect(p.onCreated).toHaveBeenCalledWith(made));
    expect(api.createCable).toHaveBeenCalledWith(1, {
      a: { node_id: 1, port_key: "lan:3", side: "front" },
      b: { node_id: 2, port_key: "lan:1", side: "front" },
    });
  });

  it("drags from a port and drops on the other panel", async () => {
    vi.mocked(api.createCable).mockResolvedValue(cable());
    setup();
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Cable to"), { target: { value: "2" } });
    await waitFor(() => expect(port("To nas-1", "lan:2")).toBeTruthy());
    const target = port("To nas-1", "lan:2");
    document.elementFromPoint = vi.fn(() => target);
    fireEvent.pointerDown(port("From sw-core", "lan:3"), { clientX: 1, clientY: 1 });
    expect(document.querySelector(".composer__line line")).not.toBeNull();
    fireEvent.pointerUp(window, { clientX: 5, clientY: 50 });
    expect(document.querySelector(".composer__line line")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create cable" }));
    await waitFor(() => expect(api.createCable).toHaveBeenCalled());
    expect(vi.mocked(api.createCable).mock.calls[0][1]).toEqual({
      a: { node_id: 1, port_key: "lan:3", side: "front" },
      b: { node_id: 2, port_key: "lan:2", side: "front" },
    });
    // @ts-expect-error cleanup of the stub
    delete document.elementFromPoint;
  });

  it("drops through a pointerup on the target port itself", async () => {
    setup();
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Cable to"), { target: { value: "2" } });
    await waitFor(() => expect(port("To nas-1", "lan:2")).toBeTruthy());
    fireEvent.pointerDown(port("From sw-core", "lan:3"));
    fireEvent.pointerUp(port("To nas-1", "lan:2"));
    expect(screen.getByRole("status").textContent).toBe("sw-core lan:3 -> nas-1 lan:2");
  });

  it("offers Front/Rear on a patch panel end and sends rear", async () => {
    vi.mocked(api.createCable).mockResolvedValue(cable());
    setup();
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    expect(screen.queryByRole("group", { name: /Side of/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Cable to"), { target: { value: "3" } });
    const toggle = await screen.findByRole("group", { name: "Side of pp-1" });
    expect(within(toggle).getByRole("button", { name: "Front" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(toggle).getByRole("button", { name: "Rear" }));
    fireEvent.click(port("From sw-core", "lan:3"));
    fireEvent.click(port("To pp-1", "front:12"));
    expect(screen.getByRole("status").textContent).toBe("sw-core lan:3 -> pp-1 front:12 (rear)");
    fireEvent.click(screen.getByRole("button", { name: "Create cable" }));
    await waitFor(() => expect(api.createCable).toHaveBeenCalled());
    expect(vi.mocked(api.createCable).mock.calls[0][1].b).toEqual({ node_id: 3, port_key: "front:12", side: "rear" });
  });

  it("marks cabled ports, refuses them, and shows a 409 inline keeping the selection", async () => {
    vi.mocked(api.createCable).mockRejectedValue(new ApiError(409, "dup", "dup"));
    setup({ cables: [cable()] });
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Cable to"), { target: { value: "2" } });
    await waitFor(() => expect(port("To nas-1", "lan:5")).toBeTruthy());
    expect(port("To nas-1", "lan:5").getAttribute("class")).toContain("fp-port--cabled");
    expect(port("From sw-core", "lan:5").getAttribute("class")).not.toContain("fp-port--cabled");
    fireEvent.click(port("From sw-core", "lan:3"));
    fireEvent.click(port("To nas-1", "lan:5"));
    expect(screen.getByRole("button", { name: "Create cable" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(port("To nas-1", "lan:6"));
    fireEvent.click(screen.getByRole("button", { name: "Create cable" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Port already cabled");
    expect(screen.getByRole("status").textContent).toBe("sw-core lan:3 -> nas-1 lan:6");
    expect(port("From sw-core", "lan:3").getAttribute("class")).toContain("fp-port--selected");
  });

  it("shows a 422 detail inline and sends the label", async () => {
    vi.mocked(api.createCable).mockRejectedValue(new ApiError(422, "Speeds do not match", "Speeds do not match"));
    setup();
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Cable to"), { target: { value: "2" } });
    await waitFor(() => expect(port("To nas-1", "lan:1")).toBeTruthy());
    fireEvent.click(port("From sw-core", "lan:3"));
    fireEvent.click(port("To nas-1", "lan:1"));
    const label = screen.getByLabelText("Label") as HTMLInputElement;
    expect(label.maxLength).toBe(120);
    fireEvent.change(label, { target: { value: " uplink " } });
    fireEvent.click(screen.getByRole("button", { name: "Create cable" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Speeds do not match");
    expect(vi.mocked(api.createCable).mock.calls[0][1].label).toBe("uplink");
  });

  it("disables the button while saving", async () => {
    vi.mocked(api.createCable).mockReturnValue(new Promise(() => {}));
    setup();
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Cable to"), { target: { value: "2" } });
    await waitFor(() => expect(port("To nas-1", "lan:1")).toBeTruthy());
    fireEvent.click(port("From sw-core", "lan:3"));
    fireEvent.click(port("To nas-1", "lan:1"));
    fireEvent.click(screen.getByRole("button", { name: "Create cable" }));
    const btn = await screen.findByRole("button", { name: "Creating..." });
    expect(btn.hasAttribute("disabled")).toBe(true);
  });

  it("Escape clears the selection", async () => {
    setup();
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    fireEvent.click(port("From sw-core", "lan:3"));
    expect(port("From sw-core", "lan:3").getAttribute("class")).toContain("fp-port--selected");
    fireEvent.keyDown(port("From sw-core", "lan:3"), { key: "Escape" });
    expect(port("From sw-core", "lan:3").getAttribute("class")).not.toContain("fp-port--selected");
  });

  it("filters the picker to other devices with a model", () => {
    setup();
    const select = screen.getByLabelText("Cable to") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      "Choose a device",
      "nas-1 (10.0.0.9)",
      "pp-1",
    ]);
    fireEvent.change(screen.getByLabelText("Find device"), { target: { value: "10.0.0.9" } });
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["Choose a device", "nas-1 (10.0.0.9)"]);
  });

  it("says so when no other device has a model", () => {
    setup({ nodes: [a, bare] });
    expect(screen.getByText("No other device has a model. Assign one in Edit.")).toBeTruthy();
  });

  it("shows the picked model's loading and error states", async () => {
    vi.mocked(api.models.get).mockImplementation((slug: string) =>
      slug === "sw-8" && vi.mocked(api.models.get).mock.calls.length > 1
        ? Promise.reject(new Error("boom"))
        : Promise.resolve(eight),
    );
    render(
      <CableComposer node={a} canvasId={1} nodes={[a, nas]} cables={[]} onCreated={vi.fn()} onCancel={vi.fn()} />,
    );
    await waitFor(() => expect(port("From sw-core", "lan:3")).toBeTruthy());
    vi.mocked(api.models.get).mockRejectedValue(new Error("boom"));
    clearModelCache();
    fireEvent.change(screen.getByLabelText("Cable to"), { target: { value: "2" } });
    expect(await screen.findByText("Model unavailable")).toBeTruthy();
  });
});
