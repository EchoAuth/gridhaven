import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentDetail } from "../api/types";
import AgentSection from "./AgentSection";
import { formatRate, formatUptime } from "./format";

const detail: AgentDetail = {
  id: 1,
  name: "edge-vps",
  hostname: "edge",
  version: "0.1.0",
  last_seen_at: new Date(Date.now() - 12_000).toISOString(),
  node_id: 5,
  online: true,
  machine_id: "",
  os: "Debian 12",
  canvas_id: 1,
  health: "warn",
  problems: ["disk /var 95%"],
  latest: {
    at: new Date().toISOString(),
    cpu_pct: 12.5,
    load1: 0.42,
    mem_pct: 40,
    swap_pct: 1.5,
    uptime_s: 3 * 86_400 + 4 * 3600 + 120,
    net_rx_bps: 1500,
    net_tx_bps: 800,
    disks: [
      { mount: "/", used_pct: 10 },
      { mount: "/var", used_pct: 95 },
    ],
    public_ip: "203.0.113.5",
  },
  history: [
    { at: "2026-03-10T00:00:00Z", cpu_pct: 10, mem_pct: 40 },
    { at: "2026-03-10T00:05:00Z", cpu_pct: 20, mem_pct: 41 },
  ],
};

function stub(replies: { status: number; body: unknown }[]) {
  let i = 0;
  const f = vi.fn(() => {
    const r = replies[Math.min(i++, replies.length - 1)];
    return Promise.resolve({ ok: r.status < 300, status: r.status, statusText: "", json: () => Promise.resolve(r.body) });
  });
  vi.stubGlobal("fetch", f);
  return f;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AgentSection", () => {
  it("shows skeleton rows while loading", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<AgentSection nodeId={5} />);
    expect(screen.getByRole("status", { name: "Loading agent" }).children.length).toBe(3);
  });

  it("shows an error and Retry refetches", async () => {
    const f = stub([
      { status: 500, body: { detail: "boom" } },
      { status: 200, body: detail },
    ]);
    render(<AgentSection nodeId={5} />);
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("Online");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("shows an empty state with a link to the agent settings", async () => {
    stub([{ status: 200, body: { ...detail, latest: null, history: [], online: false, health: "unknown", problems: [] } }]);
    render(<AgentSection nodeId={5} />);
    await screen.findByText(/No report yet/);
    expect(screen.getByRole("link", { name: "Open agent settings" }).getAttribute("href")).toBe("/settings#agents");
  });

  it("shows the reported values, disks, problems and sparklines", async () => {
    const f = stub([{ status: 200, body: detail }]);
    render(<AgentSection nodeId={5} />);
    await screen.findByText("Online");
    expect(f.mock.calls[0] as unknown[]).toContain("/api/nodes/5/agent");
    expect(screen.getByText("v0.1.0")).toBeTruthy();
    expect(screen.getByText("Debian 12")).toBeTruthy();
    expect(screen.getByText("reported 12s ago")).toBeTruthy();
    expect(screen.getByText("12.5%")).toBeTruthy();
    expect(screen.getByText("0.42")).toBeTruthy();
    expect(screen.getByText("3 d 4 h")).toBeTruthy();
    expect(screen.getByText("1.5 KB/s")).toBeTruthy();
    expect(screen.getByText("203.0.113.5")).toBeTruthy();
    expect(screen.getByText("disk /var 95%")).toBeTruthy();
    expect(screen.getByRole("meter", { name: "Disk /var used" }).getAttribute("aria-valuenow")).toBe("95");
    expect(screen.getAllByRole("img", { name: /over the last 24 hours/ }).length).toBe(2);
  });

  it("refetches when the refresh token changes", async () => {
    const f = stub([{ status: 200, body: detail }]);
    const { rerender } = render(<AgentSection nodeId={5} refreshToken={0} />);
    await screen.findByText("Online");
    rerender(<AgentSection nodeId={5} refreshToken={1} />);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
  });
});

describe("agent formatters", () => {
  it("formats uptime and rates", () => {
    expect(formatUptime(90_000)).toBe("1 d 1 h");
    expect(formatUptime(3700)).toBe("1 h 1 m");
    expect(formatUptime(null)).toBe("n/a");
    expect(formatRate(812)).toBe("812 B/s");
    expect(formatRate(3_200_000)).toBe("3.2 MB/s");
  });
});
