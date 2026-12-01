import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UnresolvedNeighbour } from "../api/types";
import { mockApi, type Handler } from "../test/mockApi";
import UnresolvedNeighbours, { UNRESOLVED_OPEN_KEY, prefillFor } from "./UnresolvedNeighbours";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => localStorage.setItem(UNRESOLVED_OPEN_KEY, "1"));

const at = new Date(Date.now() - 5 * 60_000).toISOString();
const row = (over: Partial<UnresolvedNeighbour> = {}): UnresolvedNeighbour => ({
  node_id: 2,
  node_label: "core-sw",
  port_key: "lan:3",
  source: "lldp",
  chassis_id: "aa:bb:cc:00:11:22",
  port_id: "eth0",
  name: "printer",
  ip: "10.0.0.9",
  macs: ["aa:bb:cc:00:11:33", "aa:bb:cc:00:11:44"],
  observed_at: at,
  ...over,
});

const LIST = "/api/canvases/1/neighbours/unresolved";
function setup(handler: Handler) {
  const calls = mockApi(handler);
  const props = { canvasId: 1, onPick: vi.fn(), onAdd: vi.fn(), onResolved: vi.fn() };
  const view = render(<UnresolvedNeighbours {...props} />);
  return { calls, props, view };
}

describe("UnresolvedNeighbours", () => {
  it("shows two skeleton rows while loading", () => {
    setup(() => undefined);
    expect(screen.getByLabelText("Loading neighbours").querySelectorAll("li")).toHaveLength(2);
  });

  it("shows the empty state", async () => {
    setup((url) => (url === LIST ? { body: [] } : undefined));
    expect(await screen.findByText("Every observed neighbour matches a device.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Unresolved neighbours \(0\)/ })).toBeTruthy();
  });

  it("shows the error state and retries", async () => {
    let n = 0;
    setup((url) => (url === LIST ? (n++ === 0 ? { status: 500, body: {} } : { body: [row()] }) : undefined));
    expect(await screen.findByText("Could not load unresolved neighbours.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("printer")).toBeTruthy();
  });

  it("lists rows with source chip, remote identity and age", async () => {
    const { props } = setup((url) => (url === LIST ? { body: [row()] } : undefined));
    expect(await screen.findByText("printer")).toBeTruthy();
    expect(screen.getByText("LLDP")).toBeTruthy();
    expect(screen.getByText("10.0.0.9")).toBeTruthy();
    expect(screen.getByText("aa:bb:cc:00:11:33")).toBeTruthy();
    expect(screen.queryByText("aa:bb:cc:00:11:44")).toBeNull();
    expect(screen.getByText("aa:bb:cc:00:11:22")).toBeTruthy();
    expect(screen.getByText("5m ago")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open core-sw, port lan:3" }));
    expect(props.onPick).toHaveBeenCalledWith(2);
  });

  it("Add as device passes the prefill", async () => {
    const { props } = setup((url) => (url === LIST ? { body: [row()] } : undefined));
    fireEvent.click(await screen.findByRole("button", { name: /^Add as device/ }));
    expect(props.onAdd).toHaveBeenCalledWith({
      label: "printer",
      hostname: "printer",
      ip: "10.0.0.9",
      mac: "aa:bb:cc:00:11:33",
    });
  });

  it("falls back to ip, then mac, for the label", () => {
    expect(prefillFor(row({ name: "" })).label).toBe("10.0.0.9");
    expect(prefillFor(row({ name: "", ip: "" })).label).toBe("aa:bb:cc:00:11:33");
    expect(prefillFor(row({ name: "", ip: "", macs: [] })).label).toBe("aa:bb:cc:00:11:22");
  });

  it("after a device is created it re-resolves, then refetches the list and links", async () => {
    let resolved = false;
    const { calls, props, view } = setup((url, init) => {
      if (url === "/api/canvases/1/neighbours/resolve" && init.method === "POST") {
        resolved = true;
        return { body: { checked: 1, resolved: 1 } };
      }
      if (url === LIST) return { body: resolved ? [] : [row()] };
      return undefined;
    });
    expect(await screen.findByText("printer")).toBeTruthy();
    await act(async () => {
      view.rerender(<UnresolvedNeighbours {...props} createdToken={1} />);
    });
    await screen.findByText("Every observed neighbour matches a device.");
    const seq = calls.map((c) => `${c.method} ${c.url}`);
    const post = seq.indexOf("POST /api/canvases/1/neighbours/resolve");
    expect(post).toBeGreaterThan(0);
    expect(seq.slice(post + 1)).toContain(`GET ${LIST}`);
    await waitFor(() => expect(props.onResolved).toHaveBeenCalledTimes(1));
  });

  it("refetches when the refresh token changes", async () => {
    const { calls, props, view } = setup((url) => (url === LIST ? { body: [] } : undefined));
    await screen.findByText("Every observed neighbour matches a device.");
    view.rerender(<UnresolvedNeighbours {...props} refreshToken={1} />);
    await waitFor(() => expect(calls.filter((c) => c.url === LIST)).toHaveLength(2));
  });

  it("remembers its open state", async () => {
    localStorage.removeItem(UNRESOLVED_OPEN_KEY);
    setup((url) => (url === LIST ? { body: [row()] } : undefined));
    const toggle = await screen.findByRole("button", { name: /^Unresolved neighbours/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(localStorage.getItem(UNRESOLVED_OPEN_KEY)).toBe("1");
  });
});
