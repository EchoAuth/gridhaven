import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Check } from "../api/types";
import ChecksSection from "./ChecksSection";

const check: Check = {
  id: 7,
  node_id: 3,
  kind: "tcp",
  target: "10.0.0.5",
  port: 22,
  expect_status: null,
  keyword: null,
  interval_s: 60,
  timeout_s: 5,
  enabled: true,
  alert_enabled: false,
  alert_threshold: 3,
  alert_recovery: true,
  alert_cooldown_s: 900,
  alert_quiet_start: null,
  alert_quiet_end: null,
  alert_target_ids: null,
  fail_count: 0,
  source: "server",
  remote_key: null,
  last_state: "up",
  last_change_at: null,
  created_at: "",
  updated_at: "",
};

type Route = [string, RegExp, number, unknown];

function mockFetch(routes: Route[]) {
  const f = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const hit = routes.find(([m, re]) => m === method && re.test(url));
    const [, , status, body] = hit ?? ["", /./, 404, { detail: "no route" }];
    return Promise.resolve({
      ok: status < 300,
      status,
      statusText: "",
      json: () => Promise.resolve(body),
    });
  });
  vi.stubGlobal("fetch", f);
  return f;
}

const calls = (f: ReturnType<typeof mockFetch>, method: string, re: RegExp) =>
  f.mock.calls.filter(([u, i]) => (i?.method ?? "GET") === method && re.test(u as string));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ChecksSection", () => {
  it("shows the empty state", async () => {
    mockFetch([["GET", /\/nodes\/3\/checks$/, 200, []]]);
    render(<ChecksSection nodeId={3} />);
    expect(
      await screen.findByText(
        "No checks yet. Add a ping, TCP or HTTP check to watch this device.",
      ),
    ).toBeTruthy();
  });

  it("renders rows", async () => {
    mockFetch([["GET", /\/nodes\/3\/checks$/, 200, [check]]]);
    render(<ChecksSection nodeId={3} />);
    expect(await screen.findByText("10.0.0.5:22")).toBeTruthy();
    expect(screen.getByText("up")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Run now" })).toBeTruthy();
  });

  it("marks agent checks with a chip and hides Run now", async () => {
    const remote: Check = { ...check, id: 9, source: "agent", remote_key: "tcp://10.0.0.5:22" };
    mockFetch([["GET", /\/nodes\/3\/checks$/, 200, [remote]]]);
    render(<ChecksSection nodeId={3} />);
    expect(await screen.findByText("via agent")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(
      screen.getByText("Will come back on the next report unless removed from GRIDHAVEN_CHECKS"),
    ).toBeTruthy();
  });

  it("edits an agent check with only the enabled switch and alert fields", async () => {
    const remote: Check = { ...check, id: 9, source: "agent", remote_key: "tcp://10.0.0.5:22" };
    const f = mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [remote]],
      ["GET", /\/alert-targets/, 200, []],
      ["PATCH", /\/checks\/9$/, 200, remote],
    ]);
    render(<ChecksSection nodeId={3} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.queryByLabelText("Target")).toBeNull();
    expect(screen.queryByLabelText("Interval (s)")).toBeNull();
    expect(screen.getByLabelText("Enabled")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    await waitFor(() => expect(calls(f, "PATCH", /\/checks\/9$/)).toHaveLength(1));
    const body = JSON.parse(calls(f, "PATCH", /\/checks\/9$/)[0]![1]!.body as string);
    expect(Object.keys(body)).not.toContain("target");
    expect(body.enabled).toBe(true);
    expect(body.alert_threshold).toBe(3);
  });

  it("adds a check with the right body and prefilled target", async () => {
    const created = { ...check, id: 8 };
    const f = mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, []],
      ["POST", /\/nodes\/3\/checks$/, 201, created],
    ]);
    const changed = vi.fn();
    render(<ChecksSection nodeId={3} defaultTarget="10.0.0.5" onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add check" }));
    expect((screen.getByLabelText("Target") as HTMLInputElement).value).toBe("10.0.0.5");
    fireEvent.click(screen.getByLabelText("TCP"));
    fireEvent.change(screen.getByLabelText("Port"), { target: { value: "22" } });
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    await waitFor(() => expect(calls(f, "POST", /checks$/)).toHaveLength(1));
    expect(JSON.parse(calls(f, "POST", /checks$/)[0][1]!.body as string)).toEqual({
      kind: "tcp",
      target: "10.0.0.5",
      port: 22,
      expect_status: null,
      keyword: null,
      interval_s: 60,
      timeout_s: 5,
      enabled: true,
      alert_enabled: false,
      alert_threshold: 3,
      alert_recovery: true,
      alert_cooldown_s: 900,
      alert_quiet_start: null,
      alert_quiet_end: null,
      alert_target_ids: null,
    });
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(await screen.findByText("10.0.0.5:22")).toBeTruthy();
  });

  it("blocks invalid input client-side", async () => {
    const f = mockFetch([["GET", /\/nodes\/3\/checks$/, 200, []]]);
    render(<ChecksSection nodeId={3} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add check" }));
    fireEvent.click(screen.getByLabelText("TCP"));
    fireEvent.change(screen.getByLabelText("Target"), { target: { value: "h" } });
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    expect(await screen.findByText("Port is required for TCP checks.")).toBeTruthy();
    expect(calls(f, "POST", /checks$/)).toHaveLength(0);
  });

  it("requires confirmation before deleting", async () => {
    const f = mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [check]],
      ["DELETE", /\/checks\/7$/, 204, undefined],
    ]);
    render(<ChecksSection nodeId={3} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(calls(f, "DELETE", /./)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    await waitFor(() => expect(calls(f, "DELETE", /checks\/7$/)).toHaveLength(1));
    expect(await screen.findByText(/No checks yet/)).toBeTruthy();
  });

  it("runs now and shows the returned state", async () => {
    const f = mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [check]],
      [
        "POST",
        /\/checks\/7\/run$/,
        200,
        { id: 1, check_id: 7, at: "", state: "down", latency_ms: null, detail: "refused" },
      ],
    ]);
    const changed = vi.fn();
    render(<ChecksSection nodeId={3} onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Run now" }));
    expect((await screen.findByRole("status")).textContent).toContain("down");
    expect(calls(f, "POST", /\/checks\/7\/run$/)).toHaveLength(1);
    expect(changed).toHaveBeenCalled();
  });

  it("shows server 422 detail inline", async () => {
    mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, []],
      [
        "POST",
        /\/nodes\/3\/checks$/,
        422,
        { detail: [{ loc: ["body", "target"], msg: "Target is not reachable by policy" }] },
      ],
    ]);
    render(<ChecksSection nodeId={3} defaultTarget="10.0.0.9" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add check" }));
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    expect(await screen.findByText("Target is not reachable by policy")).toBeTruthy();
  });

  it("shows a load error and retries", async () => {
    const f = mockFetch([["GET", /\/nodes\/3\/checks$/, 500, { detail: "boom" }]]);
    render(<ChecksSection nodeId={3} />);
    expect(await screen.findByText("boom")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(calls(f, "GET", /checks$/)).toHaveLength(2));
  });

  it("expands a row to show results", async () => {
    mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [check]],
      ["GET", /\/checks\/7\/results\?limit=50$/, 200, []],
    ]);
    render(<ChecksSection nodeId={3} />);
    fireEvent.click(await screen.findByRole("button", { name: /history/ }));
    expect(await screen.findByText("No results yet. The first run happens within one interval.")).toBeTruthy();
  });

  it("toggles the row alert switch optimistically and reverts on failure", async () => {
    const f = mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [check]],
      ["PATCH", /\/checks\/7$/, 500, { detail: "boom" }],
    ]);
    render(<ChecksSection nodeId={3} />);
    const sw = await screen.findByRole("switch", { name: /Alerts for TCP 10.0.0.5:22/ });
    fireEvent.click(sw);
    await waitFor(() => expect(calls(f, "PATCH", /checks\/7$/)).toHaveLength(1));
    expect(JSON.parse(calls(f, "PATCH", /checks\/7$/)[0][1]!.body as string)).toEqual({ alert_enabled: true });
    await screen.findByText(/Could not change alerts: boom/);
    expect(screen.getByRole("switch", { name: /Alerts for TCP/ }).getAttribute("aria-checked")).toBe("false");
  });

  it("sends a test and lists each target result", async () => {
    const f = mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [check]],
      [
        "POST",
        /\/checks\/7\/alert-test$/,
        200,
        [
          { status: "sent", detail: "", target_id: 1, target_name: "Phone" },
          { status: "failed", detail: "timeout", target_id: 2, target_name: "Mail" },
        ],
      ],
    ]);
    render(<ChecksSection nodeId={3} />);
    fireEvent.click(await screen.findByRole("button", { name: "Send test" }));
    await screen.findByText("Phone: ok");
    expect(screen.getByText("Mail: error, timeout")).toBeTruthy();
    expect(calls(f, "POST", /alert-test$/)).toHaveLength(1);
  });

  it("says so when a test has no targets", async () => {
    mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [check]],
      ["POST", /\/checks\/7\/alert-test$/, 200, []],
    ]);
    render(<ChecksSection nodeId={3} />);
    fireEvent.click(await screen.findByRole("button", { name: "Send test" }));
    expect(await screen.findByText(/No targets to send to\./)).toBeTruthy();
  });

  it("saves alert settings from the editor and blocks invalid ones", async () => {
    const f = mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [check]],
      ["GET", /\/alert-targets$/, 200, [{ id: 4, name: "Phone", kind: "ntfy", enabled: true }]],
      ["PATCH", /\/checks\/7$/, 200, { ...check, alert_enabled: true }],
    ]);
    render(<ChecksSection nodeId={3} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("switch", { name: "Alert me" }));
    fireEvent.change(screen.getByLabelText("Alert after N failed checks"), { target: { value: "21" } });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "22:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    expect(await screen.findByText("Enter a whole number from 1 to 20.")).toBeTruthy();
    expect(screen.getByText("Set both quiet times, or neither.")).toBeTruthy();
    expect(calls(f, "PATCH", /checks\/7$/)).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("Alert after N failed checks"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "06:00" } });
    fireEvent.change(screen.getByLabelText("Cooldown (minutes)"), { target: { value: "10" } });
    fireEvent.click(screen.getByLabelText("Only these"));
    fireEvent.click(await screen.findByLabelText("Phone"));
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    await waitFor(() => expect(calls(f, "PATCH", /checks\/7$/)).toHaveLength(1));
    expect(JSON.parse(calls(f, "PATCH", /checks\/7$/)[0][1]!.body as string)).toMatchObject({
      alert_enabled: true,
      alert_threshold: 5,
      alert_cooldown_s: 600,
      alert_quiet_start: "22:00",
      alert_quiet_end: "06:00",
      alert_target_ids: [4],
    });
  });

  it("shows the paused notice in the editor when the master switch is off", async () => {
    mockFetch([
      ["GET", /\/nodes\/3\/checks$/, 200, [check]],
      ["GET", /\/alerts\/master$/, 200, { enabled: false, source: "setting" }],
    ]);
    render(<ChecksSection nodeId={3} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByText(/Alert sending is paused for everything/)).toBeTruthy();
  });
});
