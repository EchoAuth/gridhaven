import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SystemSection from "./SystemSection";
import { stubFetch } from "./testutil";

const info = (tunnel: object) => ({
  app_name: "Gridhaven",
  version: "1.2.3",
  python: "3.12.1",
  database: "sqlite",
  data_dir: "/data",
  checks_enabled: true,
  uptime_s: 3 * 86400 + 4 * 3600,
  started_at: "2026-11-27T08:00:00Z",
  tunnel,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SystemSection", () => {
  it("renders headings, app info and a connected tunnel", async () => {
    stubFetch(() =>
      ({ body: info({ configured: true, state: "connected", connections: 4, metrics_url: "http://cf:2000/metrics", detail: null, checked_at: "2026-11-30T10:00:00Z" }) }),
    );
    render(<SystemSection />);
    expect(await screen.findByText("Connected")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "System" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Cloudflare Tunnel" })).toBeTruthy();
    expect(screen.getByText(/4 connections/)).toBeTruthy();
    expect(screen.getByText("3d 4h")).toBeTruthy();
    expect(screen.getByText("/data")).toBeTruthy();
  });

  it("shows the not_configured copy", async () => {
    stubFetch(() =>
      ({ body: info({ configured: false, state: "not_configured", connections: null, metrics_url: null, detail: null, checked_at: "2026-11-30T10:00:00Z" }) }),
    );
    render(<SystemSection />);
    expect(await screen.findByText("No tunnel token set. Add CF_TUNNEL_TOKEN to .env to connect.")).toBeTruthy();
  });

  it("refreshes on demand", async () => {
    const f = stubFetch(() =>
      ({ body: info({ configured: true, state: "unreachable", connections: null, metrics_url: null, detail: "no route", checked_at: "2026-11-30T10:00:00Z" }) }),
    );
    render(<SystemSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    expect(f.mock.calls.length).toBe(2);
    expect(await screen.findByText("Unreachable")).toBeTruthy();
  });

  it("shows error states with Retry on failure or malformed data", async () => {
    stubFetch(() => ({ body: {} }));
    render(<SystemSection />);
    expect((await screen.findAllByRole("button", { name: "Retry" })).length).toBe(2);
  });
});
