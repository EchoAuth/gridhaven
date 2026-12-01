import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import type { Node } from "../api/types";
import NodeForm from "./NodeForm";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    api: { nodes: { create: vi.fn(), update: vi.fn(), remove: vi.fn() } },
  };
});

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
    expect((screen.getByLabelText("Model") as HTMLInputElement).value).toBe("old");
    type("Model", "MS-01");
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
    type("Model", "");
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
