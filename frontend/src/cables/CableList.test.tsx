import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import type { Cable, Node } from "../api/types";
import CableList from "./CableList";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { deleteCable: vi.fn(), createBond: vi.fn() } };
});

const node = { id: 1, label: "sw-core" } as Node;
const mk = (id: number, over: Partial<Cable> = {}): Cable => ({
  id,
  canvas_id: 1,
  a: { node_id: 1, node_label: "sw-core", port_key: "lan:3", side: "front" },
  b: { node_id: 2, node_label: "nas-1", port_key: "eth:1", side: "front" },
  link_id: null,
  bond_id: null,
  label: "uplink",
  color: "",
  created_at: "",
  updated_at: "",
  ...over,
});

const render_ = (over: Partial<Parameters<typeof CableList>[0]> = {}) => {
  const props = {
    node,
    state: { status: "ready" as const, data: [mk(5), mk(6, { a: { node_id: 8, node_label: "x", port_key: "a:1", side: "front" }, b: { node_id: 9, node_label: "y", port_key: "a:2", side: "front" } })] },
    readOnly: false,
    onRetry: vi.fn(),
    onSelectPeer: vi.fn(),
    onDeleted: vi.fn(),
    ...over,
  };
  render(<CableList {...props} />);
  return props;
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CableList", () => {
  it("lists only this node's cables, oriented from this node", () => {
    const p = render_();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("listitem").textContent).toContain("lan:3 -> nas-1 eth:1");
    expect(screen.getByText("uplink")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "nas-1" }));
    expect(p.onSelectPeer).toHaveBeenCalledWith(2);
  });

  it("orients a cable whose b end is this node", () => {
    const flipped = mk(5, {
      a: { node_id: 2, node_label: "nas-1", port_key: "eth:1", side: "front" },
      b: { node_id: 1, node_label: "sw-core", port_key: "lan:3", side: "front" },
    });
    render_({ state: { status: "ready", data: [flipped] } });
    expect(screen.getByRole("listitem").textContent).toContain("lan:3 -> nas-1 eth:1");
  });

  it("confirms inline, deletes and reports", async () => {
    vi.mocked(api.deleteCable).mockResolvedValue(undefined);
    const p = render_();
    fireEvent.click(screen.getByRole("button", { name: /Delete cable lan:3/ }));
    expect(screen.getByText("Delete cable?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(screen.queryByText("Delete cable?")).toBeNull();
    expect(api.deleteCable).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Delete cable lan:3/ }));
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(p.onDeleted).toHaveBeenCalled());
    expect(api.deleteCable).toHaveBeenCalledWith(5);
  });

  it("shows a delete failure inline", async () => {
    vi.mocked(api.deleteCable).mockRejectedValue(new Error("gone"));
    const p = render_();
    fireEvent.click(screen.getByRole("button", { name: /Delete cable lan:3/ }));
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect((await screen.findByRole("alert")).textContent).toBe("gone");
    expect(p.onDeleted).not.toHaveBeenCalled();
  });

  it("hides Delete when read-only", () => {
    render_({ readOnly: true });
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
  });

  it("renders loading, error and empty states", () => {
    const { unmount } = render(
      <CableList node={node} state={{ status: "loading" }} readOnly={false} onRetry={vi.fn()} onSelectPeer={vi.fn()} onDeleted={vi.fn()} />,
    );
    expect(screen.getByRole("status", { name: "Loading cables" })).toBeTruthy();
    unmount();
    const retry = vi.fn();
    const e = render(
      <CableList node={node} state={{ status: "error", message: "x" }} readOnly={false} onRetry={retry} onSelectPeer={vi.fn()} onDeleted={vi.fn()} />,
    );
    expect(screen.getByRole("alert").textContent).toContain("Cables unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalled();
    e.unmount();
    const empty = render(
      <CableList node={node} state={{ status: "ready", data: [] }} readOnly={false} onRetry={vi.fn()} onSelectPeer={vi.fn()} onDeleted={vi.fn()} />,
    );
    expect(screen.getByText("No cables yet. Use Add cable to connect a port.")).toBeTruthy();
    empty.unmount();
    render(
      <CableList node={node} state={{ status: "ready", data: [] }} readOnly onRetry={vi.fn()} onSelectPeer={vi.fn()} onDeleted={vi.fn()} />,
    );
    expect(screen.getByText("No cables")).toBeTruthy();
  });

  describe("bond selection", () => {
    const other = (id: number, peer: number) =>
      mk(id, { b: { node_id: peer, node_label: `p${peer}`, port_key: "e:1", side: "front" } });
    const btn = () => screen.getByRole("button", { name: /Bond selected/ }) as HTMLButtonElement;

    it("enables Bond selected for 2 cables to the same peer", () => {
      render_({ canvasId: 1, state: { status: "ready", data: [mk(5), mk(6)] } });
      expect(btn().disabled).toBe(true);
      const boxes = screen.getAllByRole("checkbox");
      fireEvent.click(boxes[0]);
      fireEvent.click(boxes[1]);
      expect(btn().textContent).toBe("Bond selected (2)");
      expect(btn().disabled).toBe(false);
    });

    it("disables it with a reason for different peers", () => {
      render_({ canvasId: 1, state: { status: "ready", data: [other(5, 2), other(6, 3)] } });
      screen.getAllByRole("checkbox").forEach((b) => fireEvent.click(b));
      expect(btn().disabled).toBe(true);
      const why = document.getElementById(btn().getAttribute("aria-describedby") ?? "");
      expect(why?.textContent).toMatch(/same device/);
    });

    it("gives bonded cables a chip and no checkbox, and hides selection when read-only", () => {
      const bonds = [{ id: 9, name: "lag0" }] as never;
      render_({ canvasId: 1, bonds, state: { status: "ready", data: [mk(5, { bond_id: 9 }), mk(6)] } });
      expect(screen.getAllByRole("checkbox")).toHaveLength(1);
      expect(screen.getByText("in lag0")).toBeTruthy();
      cleanup();
      render_({ canvasId: 1, readOnly: true });
      expect(screen.queryByRole("checkbox")).toBeNull();
      expect(screen.queryByRole("button", { name: /Bond selected/ })).toBeNull();
    });
  });
});
