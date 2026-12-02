import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Logs from "./Logs";
import { logEntry } from "../ops/fixtures";
import { setupOps } from "../ops/testSetup";
import type { Handler } from "../test/mockApi";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

const setup = (entry: string, handler: Handler, readOnly = false) =>
  setupOps("/logs", Logs, entry, handler, readOnly);

const list =
  (rows: unknown[] = [logEntry()]): Handler =>
  (url) =>
    url.startsWith("/api/logs?") ? { body: rows } : undefined;

const logCalls = (calls: { url: string }[]) => calls.filter((c) => c.url.startsWith("/api/logs?"));

describe("Logs", () => {
  it("shows the loading skeleton", () => {
    setup("/logs", list());
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading");
  });

  it("shows the empty state mentioning syslog", async () => {
    setup("/logs", list([]));
    expect(await screen.findByText("No log lines on this canvas")).toBeTruthy();
    expect(screen.getByText(/syslog listener/)).toBeTruthy();
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/logs", (url, init) => {
      if (url.startsWith("/api/logs?") && fail) return { status: 500, body: { detail: "boom" } };
      return list()(url, init);
    });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Accepted publickey for admin")).toBeTruthy();
  });

  it("shows severity as text", async () => {
    setup("/logs", list([logEntry({ severity: 3, message: "disk failing" })]));
    const row = (await screen.findByText("disk failing")).closest("tr")!;
    expect(row.textContent).toContain("Error");
    expect(row.getAttribute("data-tone")).toBe("down");
  });

  it("filters by max severity", async () => {
    const { calls } = setup("/logs", list());
    await screen.findByText("Accepted publickey for admin");
    fireEvent.change(screen.getByRole("combobox", { name: "Severity" }), { target: { value: "3" } });
    await waitFor(() => expect(logCalls(calls).some((c) => c.url.includes("severity_max=3"))).toBe(true));
  });

  it("debounces search into q", async () => {
    const { calls } = setup("/logs", list());
    await screen.findByText("Accepted publickey for admin");
    const before = logCalls(calls).length;
    fireEvent.change(screen.getByLabelText("Search messages"), { target: { value: "fail" } });
    expect(logCalls(calls).length).toBe(before);
    await waitFor(() => expect(logCalls(calls).some((c) => c.url.includes("q=fail"))).toBe(true));
  });

  it("shows a quiet line when filters match nothing", async () => {
    setup("/logs?severity=3", list([]));
    expect(await screen.findByText("No log lines match these filters")).toBeTruthy();
  });

  it("loads older lines with before_id, hidden when the page is short", async () => {
    const page = Array.from({ length: 200 }, (_, i) => logEntry({ id: 500 - i, message: `line ${500 - i}` }));
    const { calls } = setup("/logs", (url) => {
      if (url.includes("before_id=")) return { body: [logEntry({ id: 300, message: "old line" })] };
      if (url.startsWith("/api/logs?")) return { body: page };
      return undefined;
    });
    await screen.findByText("line 500");
    fireEvent.click(screen.getByRole("button", { name: "Load older" }));
    expect(await screen.findByText("old line")).toBeTruthy();
    expect(logCalls(calls).some((c) => c.url.includes("before_id=301"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Load older" })).toBeNull();
  });

  it("auto-refreshes with since, prepends without duplicates, and stops when turned off", async () => {
    const first = [logEntry({ id: 2, ts: "2026-01-01T03:00:05Z", message: "second" }), logEntry({ id: 1, message: "first" })];
    let polled = 0;
    const { calls } = setup("/logs", (url) => {
      if (url.includes("since=")) {
        polled += 1;
        return { body: [logEntry({ id: 3, ts: "2026-01-01T03:00:09Z", message: "third" }), first[0]] };
      }
      if (url.startsWith("/api/logs?")) return { body: first };
      return undefined;
    });
    await screen.findByText("second");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    // the interval was created under real timers; re-arm it under fake ones
    fireEvent.click(screen.getByRole("button", { name: "Auto-refresh" }));
    fireEvent.click(screen.getByRole("button", { name: "Auto-refresh" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(await screen.findByText("third")).toBeTruthy();
    expect(screen.getAllByText("second").length).toBe(1);
    expect(logCalls(calls).some((c) => c.url.includes("since=2026-01-01T03%3A00%3A05Z"))).toBe(true);
    expect(screen.getByText("Live")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Auto-refresh" }));
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(localStorage.getItem("gridhaven.logs.autoRefresh")).toBe("0");
    const n = polled;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(polled).toBe(n);
  });

  it("clears one device's logs after confirming", async () => {
    const { calls } = setup("/logs?node=10", (url, init) => {
      if (init.method === "DELETE") return { status: 204 };
      return list()(url, init);
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Clear device logs" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Clear device logs" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Clear logs" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/nodes/10/logs")).toBe(true));
  });

  it("hides Clear when no device is chosen, and in share mode", async () => {
    setup("/logs", list());
    await screen.findByText("Accepted publickey for admin");
    expect(screen.queryByRole("button", { name: "Clear device logs" })).toBeNull();
    cleanup();
    setup("/logs?node=10", list(), true);
    await screen.findByText("Accepted publickey for admin");
    expect(screen.queryByRole("button", { name: "Clear device logs" })).toBeNull();
  });
});
