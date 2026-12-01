import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasSummary } from "../api/types";
import { mockApi } from "../test/mockApi";
import MapHeader, { SCAN_POLL_MS } from "./MapHeader";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const summary: CanvasSummary = {
  nodes: 14,
  up: 12,
  down: 2,
  degraded: 0,
  unknown: 0,
  links: 18,
  last_scan_at: new Date(Date.now() - 3 * 60_000).toISOString(),
  last_scan_cidr: "10.0.0.0/24",
};

function setup(over: Partial<React.ComponentProps<typeof MapHeader>> = {}) {
  const props = {
    state: { status: "ready" as const, data: summary },
    onRetry: vi.fn(),
    onScanned: vi.fn(),
    ...over,
  };
  render(
    <MemoryRouter>
      <MapHeader {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe("MapHeader", () => {
  beforeEach(() => {
    mockApi(() => undefined);
  });

  it("shows skeletons while loading", () => {
    setup({ state: { status: "loading" } });
    expect(screen.getByRole("region", { name: "Map status" }).getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers Retry on error", () => {
    const props = setup({ state: { status: "error" } });
    expect(screen.getByText("Status unavailable")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it("reads Never scanned without a scan", () => {
    setup({ state: { status: "ready", data: { ...summary, last_scan_at: null, last_scan_cidr: null } } });
    expect(screen.getByText("Never scanned")).toBeTruthy();
  });

  it("shows the scan age and the counts", () => {
    setup();
    expect(screen.getByText("Scanned 3m ago")).toBeTruthy();
    expect(screen.getByText("12 up")).toBeTruthy();
    expect(screen.getByText("2 down")).toBeTruthy();
    expect(screen.getByText("18 links")).toBeTruthy();
  });

  it("still shows zero down", () => {
    setup({ state: { status: "ready", data: { ...summary, down: 0, links: 1 } } });
    expect(screen.getByText("0 down")).toBeTruthy();
    expect(screen.getByText("1 link")).toBeTruthy();
  });

  it("hides Scan now when read-only", () => {
    setup({ readOnly: true });
    expect(screen.queryByText("Scan now")).toBeNull();
  });

  it("links to Discovery when no range is known", () => {
    setup({ state: { status: "ready", data: { ...summary, last_scan_at: null, last_scan_cidr: null } } });
    const link = screen.getByRole("link", { name: "Scan now" });
    expect(link.getAttribute("href")).toBe("/discovery");
  });

  it("starts a scan on the last range, shows Scanning, then refetches when it finishes", async () => {
    vi.useFakeTimers();
    let polls = 0;
    const calls = mockApi((url, init) => {
      if (init.method === "POST" && url.endsWith("/discovery/scans")) return { status: 202, body: { id: 9, status: "queued" } };
      if (url.endsWith("/discovery/scans/9")) {
        polls += 1;
        return { body: { id: 9, status: polls < 2 ? "running" : "done" } };
      }
      return undefined;
    });
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Scan now" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toBe("/api/discovery/scans");
    expect(post?.body).toEqual({ cidr: "10.0.0.0/24" });
    const busy = screen.getByRole("button", { name: "Scanning…" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
    });
    expect(props.onScanned).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Scanning…" })).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
    });
    expect(props.onScanned).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Scan now" })).toBeTruthy();
  });

  it("says so when the scan cannot start", async () => {
    mockApi(() => ({ status: 422, body: { detail: "CIDR too large" } }));
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Scan now" }));
    expect((await screen.findByRole("alert")).textContent).toContain("CIDR too large");
    expect(screen.getByRole("button", { name: "Scan now" })).toBeTruthy();
  });
});
