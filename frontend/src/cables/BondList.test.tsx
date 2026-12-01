import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import type { Bond, Cable, Node } from "../api/types";
import BondList from "./BondList";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { updateBond: vi.fn(), deleteBond: vi.fn(), createBond: vi.fn() } };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const node = { id: 1, label: "sw-core" } as Node;
const cable = (id: number, mine: string, peer: string): Cable => ({
  id, canvas_id: 1,
  a: { node_id: 1, node_label: "sw-core", port_key: mine, side: "front" },
  b: { node_id: 2, node_label: "nas-1", port_key: peer, side: "front" },
  link_id: null, bond_id: 3, label: "", color: "", created_at: "", updated_at: "",
});
const cables = [cable(5, "lan:1", "eth:1"), cable(6, "lan:2", "eth:2")];
const bond = (ids: number[]): Bond => ({
  id: 3, canvas_id: 1, a_node_id: 1, b_node_id: 2, name: "lag0", mode: "lacp",
  link_id: 9, cable_ids: ids, created_at: "", updated_at: "",
});

function setup(over: Partial<Parameters<typeof BondList>[0]> = {}) {
  const props = {
    node,
    bonds: { status: "ready" as const, data: [bond([5, 6])] },
    cables,
    readOnly: false,
    onRetry: vi.fn(),
    onSelectPeer: vi.fn(),
    onChanged: vi.fn(),
    ...over,
  };
  render(<BondList {...props} />);
  return props;
}

describe("BondList", () => {
  it("shows name, mode chip, peer button and member ports", () => {
    const p = setup();
    expect(screen.getByText("lag0")).toBeTruthy();
    expect(screen.getByText("LACP")).toBeTruthy();
    expect(screen.getByText(/lan:1 ↔ eth:1/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "nas-1" }));
    expect(p.onSelectPeer).toHaveBeenCalledWith(2);
  });

  it("needs a confirm before deleting", async () => {
    vi.mocked(api.deleteBond).mockResolvedValue(undefined);
    const p = setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete bond lag0" }));
    expect(api.deleteBond).not.toHaveBeenCalled();
    expect(screen.getByText("Delete bond? Cables stay.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(p.onChanged).toHaveBeenCalled());
    expect(api.deleteBond).toHaveBeenCalledWith(3);
  });

  it("renames inline", async () => {
    vi.mocked(api.updateBond).mockResolvedValue(bond([5, 6]));
    const p = setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit bond lag0" }));
    fireEvent.change(screen.getByLabelText("Bond name"), { target: { value: "core" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(p.onChanged).toHaveBeenCalled());
    expect(api.updateBond).toHaveBeenCalledWith(3, { name: "core" });
  });

  it("removes a member when 3 or more remain, else offers Delete", async () => {
    vi.mocked(api.updateBond).mockResolvedValue(bond([5, 6]));
    const three = [...cables, cable(7, "lan:3", "eth:3")];
    setup({ bonds: { status: "ready", data: [bond([5, 6, 7])] }, cables: three });
    fireEvent.click(screen.getByRole("button", { name: "Edit bond lag0" }));
    fireEvent.click(screen.getByRole("button", { name: /Remove lan:3/ }));
    await waitFor(() => expect(api.updateBond).toHaveBeenCalledWith(3, { cable_ids: [5, 6] }));
    cleanup();
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit bond lag0" }));
    fireEvent.click(screen.getByRole("button", { name: /Remove lan:2/ }));
    expect(screen.getByText("Delete bond? Cables stay.")).toBeTruthy();
    expect(api.updateBond).toHaveBeenCalledTimes(1);
  });

  it("shows a server detail inline", async () => {
    vi.mocked(api.deleteBond).mockRejectedValue(new ApiError(409, "Bond is busy", "x"));
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete bond lag0" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Bond is busy");
  });

  it("covers loading, error with Retry, empty and read-only", () => {
    setup({ bonds: { status: "loading" } });
    expect(screen.getByRole("status")).toBeTruthy();
    cleanup();
    const p = setup({ bonds: { status: "error", message: "x" } });
    expect(screen.getByRole("alert").textContent).toContain("Bonds unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(p.onRetry).toHaveBeenCalled();
    cleanup();
    setup({ bonds: { status: "ready", data: [] } });
    expect(screen.getByText(/No bonds\. Select two or more cables/)).toBeTruthy();
    cleanup();
    setup({ bonds: { status: "ready", data: [] }, readOnly: true });
    expect(screen.getByText("No bonds")).toBeTruthy();
    cleanup();
    setup({ readOnly: true });
    expect(screen.queryByRole("button", { name: /Edit|Delete/ })).toBeNull();
  });
});
