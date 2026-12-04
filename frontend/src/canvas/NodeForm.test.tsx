import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import type { DeviceModelSummary, Node } from "../api/types";
import NodeForm from "./NodeForm";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    api: { nodes: { create: vi.fn(), update: vi.fn(), remove: vi.fn() }, models: { list: vi.fn(), facets: vi.fn() } },
  };
});

const summaries: DeviceModelSummary[] = [
  { slug: "mt-24", vendor: "Mikrotik", name: "CRS326", kind: "switch", height_u: 1, port_count: 26, builtin: true },
  { slug: "ubnt-udm", vendor: "Ubiquiti", name: "UDM-Pro", kind: "firewall", height_u: 1, port_count: 10, builtin: true },
];

const stamp = { created_at: "", updated_at: "" };
const existing: Node = {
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
  x: 1,
  y: 2,
  meta: {},
  ...stamp,
};

beforeEach(() => {
  vi.mocked(api.models.list).mockResolvedValue(summaries);
  vi.mocked(api.models.facets).mockResolvedValue({ vendors: ["Mikrotik", "Ubiquiti"], families: [], form_factors: ["tiny"] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("NodeForm create", () => {
  it("submits typed values with the position", async () => {
    const created = { ...existing, id: 9, label: "nas" };
    vi.mocked(api.nodes.create).mockResolvedValue(created);
    const onCreated = vi.fn();
    render(
      <NodeForm
        canvasId={1}
        getPosition={() => ({ x: 120.4, y: 80 })}
        onCreated={onCreated}
        onCancel={() => {}}
      />,
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Type"));
    type("Type", "nas");
    type("Label", " nas ");
    type("IP address", "10.0.0.12");
    fireEvent.click(screen.getByRole("button", { name: "Add device" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(api.nodes.create).toHaveBeenCalledWith(1, {
      type: "nas",
      label: "nas",
      hostname: "",
      ip: "10.0.0.12",
      mac: "",
      notes: "",
      x: 120,
      y: 80,
    });
  });

  it("shows client errors and does not call the API", () => {
    render(<NodeForm canvasId={1} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Add device" }));
    const label = screen.getByLabelText("Label");
    expect(label.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Label is required")).toBeTruthy();
    expect(api.nodes.create).not.toHaveBeenCalled();
  });
});

describe("NodeForm edit", () => {
  it("disables Save until dirty and sends only changed fields", async () => {
    vi.mocked(api.nodes.update).mockResolvedValue({ ...existing, label: "gateway" });
    const onSaved = vi.fn();
    render(<NodeForm canvasId={1} node={existing} onSaved={onSaved} onCancel={() => {}} />);
    const save = screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    type("Label", "gateway");
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.nodes.update).toHaveBeenCalledWith(5, { label: "gateway" });
  });

  it("shows a 422 under the IP field", async () => {
    vi.mocked(api.nodes.update).mockRejectedValue(
      new ApiError(422, "ip: invalid IP address", [
        { loc: ["body", "ip"], msg: "invalid IP address: '10.0.1'" },
      ]),
    );
    render(<NodeForm canvasId={1} node={existing} onCancel={() => {}} />);
    type("IP address", "10.0.1.9");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const msg = await screen.findByText("invalid IP address: '10.0.1'");
    const ip = screen.getByLabelText("IP address");
    expect(ip.getAttribute("aria-describedby")).toBe(msg.id);
    expect(screen.queryByRole("alert")).toBeNull();
    expect((ip as HTMLInputElement).value).toBe("10.0.1.9");
  });

  it("shows other errors in one alert and keeps the form filled", async () => {
    vi.mocked(api.nodes.update).mockRejectedValue(new ApiError(500, "Database offline", undefined));
    render(<NodeForm canvasId={1} node={existing} onCancel={() => {}} />);
    type("Label", "gw");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Database offline");
    expect((screen.getByLabelText("Label") as HTMLInputElement).value).toBe("gw");
  });

  it("deletes after confirm and names the links", async () => {
    vi.mocked(api.nodes.remove).mockResolvedValue(undefined);
    const confirm = vi.fn().mockReturnValue(true);
    vi.stubGlobal("confirm", confirm);
    const onDeleted = vi.fn();
    render(
      <NodeForm canvasId={1} node={existing} linkCount={2} onDeleted={onDeleted} onCancel={() => {}} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete device" }));
    expect(confirm.mock.calls[0][0]).toContain("2 links");
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(api.nodes.remove).toHaveBeenCalledWith(5);
  });

  it("does not delete when the confirm is refused", () => {
    vi.stubGlobal("confirm", vi.fn().mockReturnValue(false));
    render(<NodeForm canvasId={1} node={existing} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete device" }));
    expect(api.nodes.remove).not.toHaveBeenCalled();
  });

  it("reports dirty state", () => {
    const onDirty = vi.fn();
    render(<NodeForm canvasId={1} node={existing} onCancel={() => {}} onDirtyChange={onDirty} />);
    type("Notes", "rack 2");
    expect(onDirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });
});

describe("NodeForm optional meta fields", () => {
  it("merges Model, OS, Serial and Management URL into meta without dropping keys", async () => {
    const node = { ...existing, meta: { proxmox: { key: "node/pve" }, model: "old" } };
    vi.mocked(api.nodes.update).mockResolvedValue(node);
    render(<NodeForm canvasId={1} node={node} onCancel={() => {}} />);
    expect((screen.getByLabelText("Model (free text)") as HTMLInputElement).value).toBe("old");
    type("Model (free text)", "MS-01");
    type("OS", "Proxmox 8");
    type("Serial", "SN123");
    type("Management URL", "https://10.0.1.1:8006");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.nodes.update).toHaveBeenCalled());
    expect(api.nodes.update).toHaveBeenCalledWith(5, {
      meta: {
        proxmox: { key: "node/pve" },
        model: "MS-01",
        os: "Proxmox 8",
        serial: "SN123",
        mgmt_url: "https://10.0.1.1:8006",
      },
    });
  });

  it("removes a cleared key but keeps the rest", async () => {
    const node = { ...existing, meta: { keep: 1, model: "old" } };
    vi.mocked(api.nodes.update).mockResolvedValue(node);
    render(<NodeForm canvasId={1} node={node} onCancel={() => {}} />);
    type("Model (free text)", "");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.nodes.update).toHaveBeenCalledWith(5, { meta: { keep: 1 } }));
  });

  it("rejects a management URL that is not http(s)", () => {
    render(<NodeForm canvasId={1} node={existing} onCancel={() => {}} />);
    type("Management URL", "javascript:alert(1)");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText("Use a full http:// or https:// address")).toBeTruthy();
    expect(api.nodes.update).toHaveBeenCalledTimes(0);
  });
});

describe("NodeForm device model", () => {
  it("sends model_slug when a model is chosen and null for None", async () => {
    vi.mocked(api.nodes.update).mockResolvedValue({ ...existing, model_slug: "mt-24" });
    render(<NodeForm canvasId={1} node={existing} onCancel={() => {}} />);
    await screen.findByRole("option", { name: "Mikrotik CRS326" });
    expect(screen.getByRole("group", { name: "Switches" })).toBeTruthy();
    type("Device model", "mt-24");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.nodes.update).toHaveBeenCalledWith(5, { model_slug: "mt-24" }));

    vi.mocked(api.nodes.update).mockClear();
    vi.mocked(api.nodes.update).mockResolvedValue({ ...existing, model_slug: null });
    type("Device model", "");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.nodes.update).toHaveBeenCalledWith(5, { model_slug: null }));
  });

  it("includes model_slug on create and searches the catalog", async () => {
    vi.mocked(api.nodes.create).mockResolvedValue({ ...existing, id: 9 });
    render(<NodeForm canvasId={1} onCancel={() => {}} />);
    await screen.findByRole("option", { name: "Ubiquiti UDM-Pro" });
    fireEvent.change(screen.getByLabelText("Search device models"), { target: { value: "udm" } });
    await waitFor(() => expect(api.models.list).toHaveBeenCalledWith({ q: "udm" }));
    type("Label", "gw");
    type("Device model", "ubnt-udm");
    fireEvent.click(screen.getByRole("button", { name: "Add device" }));
    await waitFor(() => expect(api.nodes.create).toHaveBeenCalled());
    expect(vi.mocked(api.nodes.create).mock.calls[0][1]).toMatchObject({ model_slug: "ubnt-udm" });
  });

  it("shows a retry when the catalog fails", async () => {
    vi.mocked(api.models.list).mockRejectedValueOnce(new Error("down"));
    render(<NodeForm canvasId={1} onCancel={() => {}} />);
    expect(await screen.findByText(/Could not load models/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("option", { name: "Mikrotik CRS326" });
  });
});

describe("NodeForm model filters", () => {
  it("passes filters to the list and keeps the current model as an option", async () => {
    render(<NodeForm canvasId={1} node={{ ...existing, model_slug: "mt-24" }} onCancel={() => {}} />);
    await screen.findByRole("option", { name: "Mikrotik CRS326" });
    vi.mocked(api.models.list).mockResolvedValue([summaries[1]]);
    fireEvent.click(screen.getByRole("button", { name: "2.5G+ NIC" }));
    await waitFor(() => expect(api.models.list).toHaveBeenLastCalledWith({ nic_min_mbps: 2500 }));
    await waitFor(() => expect(screen.getAllByRole("option", { name: /CRS326|UDM-Pro/ })).toHaveLength(2));
    expect(screen.getByRole("option", { name: "Mikrotik CRS326" })).toBeTruthy();
  });

  it("sets the type from a picked model while the type is untouched", async () => {
    const mini: DeviceModelSummary = {
      slug: "m920q",
      vendor: "Lenovo",
      name: "M920q",
      kind: "mini_pc",
      height_u: 1,
      port_count: 2,
      builtin: true,
    };
    vi.mocked(api.models.list).mockResolvedValue([...summaries, mini]);
    render(<NodeForm canvasId={1} onCancel={() => {}} />);
    await screen.findByRole("option", { name: "Lenovo M920q" });
    type("Device model", "mt-24");
    expect((screen.getByLabelText("Type") as HTMLSelectElement).value).toBe("switch");
    type("Device model", "m920q");
    expect((screen.getByLabelText("Type") as HTMLSelectElement).value).toBe("server");
    type("Type", "nas");
    type("Device model", "mt-24");
    expect((screen.getByLabelText("Type") as HTMLSelectElement).value).toBe("nas");
  });
});
