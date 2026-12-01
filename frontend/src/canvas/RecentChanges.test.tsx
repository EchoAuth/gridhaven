import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NodeEvent } from "../api/types";
import RecentChanges, { CHANGES_OPEN_KEY, describeEvent } from "./RecentChanges";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const at = new Date(Date.now() - 4 * 60_000).toISOString();
const events: NodeEvent[] = [
  { id: 4, node_id: 2, node_label: "core-sw", kind: "down", detail: "icmp 10.0.0.2", at },
  { id: 3, node_id: 3, node_label: "nas", kind: "ip_changed", detail: "10.0.0.5 -> 10.0.0.6", at },
  { id: 2, node_id: 7, node_label: "ap-hall", kind: "created", detail: "via scan", at },
  { id: 1, node_id: null, node_label: "old-box", kind: "deleted", detail: null, at },
];

function setup(over: Partial<React.ComponentProps<typeof RecentChanges>> = {}) {
  const props = {
    state: { status: "ready" as const, data: events },
    onRetry: vi.fn(),
    onPick: vi.fn(),
    ...over,
  };
  render(<RecentChanges {...props} />);
  return props;
}
const toggle = () => screen.getByRole("button", { name: /^Recent changes/ });

describe("RecentChanges", () => {
  it("is collapsed by default and counts the events", () => {
    setup();
    expect(toggle().textContent).toContain("Recent changes (4)");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("core-sw went down").closest("[hidden]")).not.toBeNull();
  });

  it("reads each kind as a sentence", () => {
    setup();
    fireEvent.click(toggle());
    expect(screen.getByText("core-sw went down")).toBeTruthy();
    expect(screen.getByText("nas IP changed 10.0.0.5 -> 10.0.0.6")).toBeTruthy();
    expect(screen.getByText("New device ap-hall")).toBeTruthy();
    expect(screen.getByText("old-box was removed")).toBeTruthy();
    expect(describeEvent({ kind: "up", node_label: "pve", detail: null })).toBe("pve came back up");
  });

  it("gives each time an absolute title", () => {
    setup();
    fireEvent.click(toggle());
    const time = within(screen.getByText("core-sw went down").closest("li")!).getByText("4m ago");
    expect(time.getAttribute("title")).toBe(new Date(at).toLocaleString());
  });

  it("remembers open and closed", () => {
    setup();
    fireEvent.click(toggle());
    expect(localStorage.getItem(CHANGES_OPEN_KEY)).toBe("1");
    cleanup();
    setup();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle());
    expect(localStorage.getItem(CHANGES_OPEN_KEY)).toBe("0");
    cleanup();
    setup();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });

  it("picks the device of a clicked row, and leaves deleted ones inert", () => {
    const props = setup();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole("button", { name: /core-sw went down/ }));
    expect(props.onPick).toHaveBeenCalledWith(2);
    expect(screen.queryByRole("button", { name: /old-box/ })).toBeNull();
  });

  it("shows the empty message", () => {
    setup({ state: { status: "ready", data: [] } });
    fireEvent.click(toggle());
    expect(
      screen.getByText("No changes yet. New devices, outages and IP changes appear here."),
    ).toBeTruthy();
  });

  it("shows three skeleton rows while loading", () => {
    setup({ state: { status: "loading" } });
    fireEvent.click(toggle());
    expect(screen.getByLabelText("Loading changes").querySelectorAll("li")).toHaveLength(3);
  });

  it("shows an error with Retry", () => {
    const props = setup({ state: { status: "error" } });
    fireEvent.click(toggle());
    expect(screen.getByRole("alert").textContent).toContain("Could not load recent changes");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });
});
