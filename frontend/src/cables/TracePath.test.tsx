import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import TracePath from "./TracePath";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { traceCable: vi.fn() } };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const hop = (node_id: number, node_label: string, port_key: string, side: "front" | "rear" = "front") => ({
  node_id,
  node_label,
  port_key,
  side,
});

describe("TracePath", () => {
  it("renders hops in order", async () => {
    vi.mocked(api.traceCable).mockResolvedValue({
      hops: [hop(1, "sw-core", "lan:3"), hop(3, "pp-1", "front:12"), hop(3, "pp-1", "rear:12", "rear"), hop(2, "nas-1", "eth:1")],
      cable_ids: [1, 2],
      complete: true,
    });
    render(<TracePath nodeId={1} portKey="lan:3" />);
    expect(screen.getByRole("status").textContent).toBe("Tracing...");
    const items = await screen.findAllByRole("listitem");
    expect(items.map((i) => i.textContent?.replace(/^->/, ""))).toEqual([
      "sw-corelan:3(front)",
      "pp-1front:12(front)",
      "pp-1rear:12(rear)",
      "nas-1eth:1(front)",
    ]);
    expect(screen.queryByText("unterminated")).toBeNull();
    expect(api.traceCable).toHaveBeenCalledWith(1, "lan", 3);
  });

  it("ends an incomplete path with an unterminated chip", async () => {
    vi.mocked(api.traceCable).mockResolvedValue({
      hops: [hop(1, "sw-core", "lan:3"), hop(3, "pp-1", "front:12")],
      cable_ids: [1],
      complete: false,
    });
    render(<TracePath nodeId={1} portKey="lan:3" />);
    const chip = await screen.findByText("unterminated");
    expect(chip.className).toContain("trace__chip--open");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("shows an error with a working Retry", async () => {
    vi.mocked(api.traceCable).mockRejectedValueOnce(new Error("boom")).mockResolvedValue({
      hops: [hop(1, "sw-core", "lan:3")],
      cable_ids: [],
      complete: true,
    });
    render(<TracePath nodeId={1} portKey="lan:3" />);
    expect((await screen.findByRole("alert")).textContent).toContain("Trace unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("list", { name: "Cable path" })).toBeTruthy());
  });
});
