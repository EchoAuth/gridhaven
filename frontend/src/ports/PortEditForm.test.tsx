import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import type { Node } from "../api/types";
import PortEditForm from "./PortEditForm";
import { obs, portRow } from "./fixtures";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { putPort: vi.fn(), deletePort: vi.fn() } };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const peer = (id: number, label: string) => ({ id, label }) as Node;
const nodes = [peer(1, "sw"), peer(2, "nas-01")];
const row = portRow({ key: "lan:3", number: 3, label: "3", poe_capable: true });

const setup = (r = row) => {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(<PortEditForm nodeId={1} row={r} nodes={nodes} onSaved={onSaved} onCancel={onCancel} />);
  return { onSaved, onCancel };
};

describe("PortEditForm", () => {
  it("rejects VLAN 5000 inline without calling the API", () => {
    setup();
    fireEvent.change(screen.getByLabelText("VLAN (untagged)"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("VLAN must be between 1 and 4094")).toBeTruthy();
    expect(screen.getByLabelText("VLAN (untagged)").getAttribute("aria-invalid")).toBe("true");
    expect(api.putPort).not.toHaveBeenCalled();
  });

  it("rejects bad or duplicate tagged VLANs", () => {
    setup();
    const tagged = screen.getByLabelText("Tagged VLANs");
    fireEvent.change(tagged, { target: { value: "20, 20" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Tagged VLANs must be unique")).toBeTruthy();
    fireEvent.change(tagged, { target: { value: "20, 0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Each tagged VLAN must be between 1 and 4094")).toBeTruthy();
    expect(api.putPort).not.toHaveBeenCalled();
  });

  it("sends only the changed fields, then reports saved", async () => {
    vi.mocked(api.putPort).mockResolvedValue(row);
    const { onSaved } = setup();
    fireEvent.change(screen.getByLabelText("VLAN (untagged)"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Tagged VLANs"), { target: { value: "20, 30" } });
    fireEvent.change(screen.getByLabelText("Connected node"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Peer port"), { target: { value: "lan:7" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.putPort).toHaveBeenCalledWith(1, "lan", 3, {
      vlan_id: 10,
      tagged_vlans: [20, 30],
      connected_node_id: 2,
      connected_port_key: "lan:7",
    });
  });

  it("offers peers other than the device itself", () => {
    setup();
    const opts = Array.from((screen.getByLabelText("Connected node") as HTMLSelectElement).options).map((o) => o.textContent);
    expect(opts).toEqual(["Nothing", "nas-01"]);
  });

  it("says so when nothing changed", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("No changes to save");
    expect(api.putPort).not.toHaveBeenCalled();
  });

  it("keeps values and shows the server detail on a 422", async () => {
    vi.mocked(api.putPort).mockRejectedValue(new ApiError(422, "bad", "unknown connected node"));
    const { onSaved } = setup();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "uplink" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("unknown connected node");
    expect((screen.getByLabelText("Description") as HTMLInputElement).value).toBe("uplink");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("disables Save with 'Saving...' while the request is open", async () => {
    vi.mocked(api.putPort).mockReturnValue(new Promise(() => {}));
    setup();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const btn = await screen.findByRole("button", { name: "Saving..." });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it("hides PoE for a port that cannot supply it", () => {
    setup();
    expect(screen.getByLabelText("PoE (W)")).toBeTruthy();
    cleanup();
    setup(portRow({ poe_capable: false }));
    expect(screen.queryByLabelText("PoE (W)")).toBeNull();
  });

  it("offers Clear manual only with a manual source, and deletes", async () => {
    setup();
    expect(screen.queryByRole("button", { name: "Clear manual" })).toBeNull();
    cleanup();
    vi.mocked(api.deletePort).mockResolvedValue(undefined as never);
    const { onSaved } = setup(portRow({ key: "lan:3", number: 3, label: "3", sources: [obs({ source: "manual" })] }));
    fireEvent.click(screen.getByRole("button", { name: "Clear manual" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.deletePort).toHaveBeenCalledWith(1, "lan", 3);
  });

  it("cancels back to the table", () => {
    const { onCancel } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });
});
