import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router";
import Services, { coverageHint, formatPct, historySummary } from "./Services";
import type { HistoryBucket, ServiceRow } from "../api/types";
import { expectNoA11yViolations } from "../test/a11y";

class FakeEventSource {
  static last: FakeEventSource | undefined;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  listeners = new Map<string, (e: MessageEvent<string>) => void>();
  close = vi.fn();
  constructor(public url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(type, fn);
  }
  emit(type: string, data: unknown) {
    this.listeners.get(type)?.({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
}

const win = (pct: number | null, samples = 10, coverage_s = 86_400) => ({ pct, samples, coverage_s });

function history(up: number, down: number, none: number): HistoryBucket[] {
  const states = [
    ...Array<"up">(up).fill("up"),
    ...Array<"down">(down).fill("down"),
    ...Array<"none">(none).fill("none"),
  ];
  return states.map((state, i) => ({ start: `2026-03-10T${String(i).padStart(2, "0")}:00:00Z`, state }));
}

function row(over: Partial<ServiceRow> = {}): ServiceRow {
  return {
    check_id: 1,
    node_id: 10,
    node_name: "nas-01",
    node_ip: "10.0.0.5",
    node_type: "nas",
    canvas_id: 2,
    canvas_name: "Rack",
    zone_id: null,
    zone_name: null,
    kind: "tcp",
    target: "10.0.0.5",
    port: 443,
    agent: false,
    enabled: true,
    alert_enabled: false,
    interval_s: 60,
    state: "up",
    last_change_at: null,
    last_at: new Date(Date.now() - 120_000).toISOString(),
    last_latency_ms: 3.46,
    last_detail: "",
    uptime: { h24: win(100), d7: win(99.2, 100, 5 * 86_400), d30: win(null, 0, 0) },
    history: history(22, 1, 1),
    ...over,
  };
}

const down = row({ check_id: 2, node_name: "web-02", state: "down", kind: "http", target: "http://web-02", port: null });
const up = row();

type Handler = (url: string, init?: RequestInit) => unknown;
function stubApi(services: Handler) {
  const f = vi.fn((url: string, init?: RequestInit) => {
    const body = url.startsWith("/api/services")
      ? services(url, init)
      : url === "/api/canvases"
        ? [{ id: 2, name: "Rack" }]
        : {};
    if (body instanceof Error) {
      return Promise.resolve({ ok: false, status: 500, statusText: "", json: () => Promise.resolve({ detail: body.message }) });
    }
    return Promise.resolve({ ok: true, status: 200, statusText: "", json: () => Promise.resolve(body) });
  });
  vi.stubGlobal("fetch", f);
  return f;
}
const serviceCalls = (f: ReturnType<typeof stubApi>) =>
  f.mock.calls.map((c) => c[0] as string).filter((u) => u.startsWith("/api/services"));

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

function setup(entry = "/services") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Services />
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Services agent rows", () => {
  it("shows AGENT, disables run now and skips agent rows in bulk tests", async () => {
    const agentRow = row({ check_id: 9, node_name: "edge-vps", kind: "agent", target: "agent:abc", port: null, agent: true });
    const f = stubApi(() => [agentRow, up]);
    f.mockImplementation((url: string) => {
      const body = url.startsWith("/api/services")
        ? [agentRow, up]
        : url.startsWith("/api/checks/")
          ? []
          : url === "/api/canvases"
            ? []
            : {};
      return Promise.resolve({ ok: true, status: 200, statusText: "", json: () => Promise.resolve(body) });
    });
    setup();
    await screen.findByText("edge-vps");
    expect(screen.getByText("AGENT")).toBeTruthy();
    const run = screen.getByRole("button", { name: "Run check now for edge-vps agent" }) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    expect(run.title).toBe("Set by agent reports");
    expect((screen.getByRole("button", { name: "Run check now for nas-01 tcp" }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByLabelText("Select all services"));
    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    await screen.findByText(/Test sent for 1 service/);
    const tested = f.mock.calls.map((c) => c[0] as string).filter((u) => u.endsWith("/alert-test"));
    expect(tested).toEqual(["/api/checks/1/alert-test"]);
  });

  it("offers the Agent heartbeat kind filter", async () => {
    stubApi(() => [up]);
    setup();
    await screen.findByText("nas-01");
    expect(screen.getByRole("option", { name: "Agent heartbeat" })).toBeTruthy();
  });
});

describe("Services", () => {
  it("renders a row per check with status text, uptime, links and the strip", async () => {
    stubApi(() => [down, up]);
    setup();
    await screen.findByText("web-02");
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(3);
    const first = within(rows[1]);
    expect(first.getByText("Down")).toBeTruthy();
    expect(first.getByRole("link", { name: "web-02" }).getAttribute("href")).toBe("/canvas/2");
    const second = within(rows[2]);
    expect(second.getByText("Up")).toBeTruthy();
    expect(second.getByText("99.2%")).toBeTruthy();
    expect(second.getByText("100.0%")).toBeTruthy();
    expect(second.getByText("n/a")).toBeTruthy();
    expect(second.getByText("3.5 ms")).toBeTruthy();
    expect(second.getByText("2m ago")).toBeTruthy();
    expect(second.getByText("5d of data")).toBeTruthy();
    expect(second.getByRole("img").getAttribute("aria-label")).toBe("Last 24 h: 22 up, 1 down, 1 no data");
    expect(screen.getByText("2 checks")).toBeTruthy();
  });

  it("shows skeleton rows while loading", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    const { container } = setup();
    expect(screen.getByText("Loading services")).toBeTruthy();
    expect(container.querySelectorAll(".svc-row--skeleton")).toHaveLength(6);
  });

  it("shows the no-checks state with a link to the canvases", async () => {
    stubApi(() => []);
    setup();
    expect(await screen.findByText("No services yet")).toBeTruthy();
    expect(screen.getByText(/added from a device on the Map/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open canvases" }));
    expect(screen.getByTestId("where").textContent).toBe("/canvas");
  });

  it("shows no-match with Clear filters, which resets the URL", async () => {
    stubApi(() => []);
    setup("/services?q=zzz&kind=tcp");
    expect(await screen.findByText("No services match")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByTestId("where").textContent).toBe("/services");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    expect(await screen.findByText("No services yet")).toBeTruthy();
  });

  it("shows the error with Retry", async () => {
    let fail = true;
    stubApi(() => (fail ? new Error("Database offline") : [up]));
    setup();
    expect((await screen.findByRole("alert")).textContent).toContain("Database offline");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("nas-01")).toBeTruthy();
  });

  it("shows Everything is up when only-down is empty", async () => {
    stubApi(() => []);
    setup("/services?down=1");
    expect(await screen.findByText("Everything is up")).toBeTruthy();
  });

  it("lets the URL drive the filters and the request", async () => {
    const f = stubApi(() => [up]);
    setup("/services?q=nas&canvas=2&kind=tcp&down=1");
    await screen.findByText("nas-01");
    expect(serviceCalls(f)[0]).toBe("/api/services?canvas_id=2&state=down&kind=tcp&q=nas");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("nas");
    expect(screen.getByRole("button", { name: "Only down" }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByRole("combobox", { name: "Kind" }) as HTMLSelectElement).value).toBe("tcp");
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Canvas" }) as HTMLSelectElement).value).toBe("2"));
  });

  it("Only down updates the URL and refetches; selects write their params", async () => {
    const f = stubApi(() => [up]);
    setup();
    await screen.findByText("nas-01");
    fireEvent.click(screen.getByRole("button", { name: "Only down" }));
    expect(screen.getByTestId("where").textContent).toBe("/services?down=1");
    await waitFor(() => expect(serviceCalls(f).at(-1)).toBe("/api/services?state=down"));
    fireEvent.change(screen.getByRole("combobox", { name: "Kind" }), { target: { value: "http" } });
    expect(screen.getByTestId("where").textContent).toBe("/services?down=1&kind=http");
    fireEvent.click(screen.getByRole("button", { name: "Only down" }));
    expect(screen.getByTestId("where").textContent).toBe("/services?kind=http");
  });

  it("debounces the search into the URL and the request", async () => {
    const f = stubApi(() => [up]);
    setup();
    await screen.findByText("nas-01");
    vi.useFakeTimers();
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "n" } });
    fireEvent.change(input, { target: { value: "nas" } });
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByTestId("where").textContent).toBe("/services");
    act(() => vi.advanceTimersByTime(60));
    expect(screen.getByTestId("where").textContent).toBe("/services?q=nas");
    vi.useRealTimers();
    await waitFor(() => expect(serviceCalls(f).at(-1)).toBe("/api/services?q=nas"));
  });

  it("focuses the search with /", async () => {
    stubApi(() => [up]);
    setup();
    await screen.findByText("nas-01");
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  it("Run now posts the check and refetches", async () => {
    const f = stubApi(() => [up]);
    setup();
    await screen.findByText("nas-01");
    fireEvent.click(screen.getByRole("button", { name: "Run check now for nas-01 tcp" }));
    await waitFor(() => {
      const post = f.mock.calls.find((c) => c[0] === "/api/checks/1/run");
      expect((post?.[1] as RequestInit | undefined)?.method).toBe("POST");
    });
    await waitFor(() => expect(serviceCalls(f).length).toBeGreaterThanOrEqual(2));
  });

  it("refetches after a check_state event, debounced", async () => {
    const f = stubApi(() => [up]);
    setup();
    await screen.findByText("nas-01");
    const before = serviceCalls(f).length;
    const es = FakeEventSource.last!;
    expect(es.url).toBe("/api/events");
    vi.useFakeTimers();
    act(() => {
      es.emit("check_state", { check_id: 1 });
      es.emit("check_state", { check_id: 1 });
    });
    act(() => vi.advanceTimersByTime(400));
    expect(serviceCalls(f).length).toBe(before);
    act(() => vi.advanceTimersByTime(150));
    expect(serviceCalls(f).length).toBe(before + 1);
    vi.useRealTimers();
  });

  it("has no basic accessibility violations", async () => {
    stubApi(() => [down, up]);
    const { container } = setup();
    await screen.findByText("web-02");
    await expectNoA11yViolations(container);
  });
});

describe("Services alert switches", () => {
  const rows = [
    row({ check_id: 1, node_name: "a", zone_id: 5, zone_name: "Core" }),
    row({ check_id: 2, node_name: "b", zone_id: 5, zone_name: "Core" }),
    row({ check_id: 3, node_name: "c" }),
  ];
  function stub(opts: { master?: boolean; patchFails?: boolean; bulk?: unknown } = {}) {
    const f = vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      let status = 200;
      let body: unknown = {};
      if (url.startsWith("/api/services")) body = rows;
      else if (url === "/api/canvases") body = [];
      else if (url === "/api/alerts/master") body = { enabled: opts.master ?? true, source: "setting" };
      else if (method === "PATCH" && opts.patchFails) {
        status = 500;
        body = { detail: "boom" };
      } else if (url === "/api/checks/alert-switch") body = opts.bulk ?? { updated: 0, check_ids: [] };
      else if (url.endsWith("/alert-test")) body = [{ status: "sent", detail: "", target_id: 1 }];
      return Promise.resolve({ ok: status < 300, status, statusText: "", json: () => Promise.resolve(body) });
    });
    vi.stubGlobal("fetch", f);
    return f;
  }
  const hits = (f: ReturnType<typeof stub>, method: string, re: RegExp) =>
    f.mock.calls.filter(([u, i]) => ((i as RequestInit | undefined)?.method ?? "GET") === method && re.test(u as string));

  it("toggles a row switch and reverts on failure", async () => {
    const f = stub({ patchFails: true });
    setup();
    const sw = await screen.findByRole("switch", { name: "Alerts for a tcp" });
    fireEvent.click(sw);
    await waitFor(() => expect(hits(f, "PATCH", /checks\/1$/)).toHaveLength(1));
    expect(JSON.parse(hits(f, "PATCH", /checks\/1$/)[0][1]!.body as string)).toEqual({ alert_enabled: true });
    await screen.findByText(/Could not change alerts: boom/);
    expect(screen.getByRole("switch", { name: "Alerts for a tcp" }).getAttribute("aria-checked")).toBe("false");
  });

  it("selects rows, shows the bulk bar and switches them in one call", async () => {
    const f = stub({ bulk: { updated: 3, check_ids: [1, 2, 3] } });
    setup();
    await screen.findByText("a");
    const all = screen.getByRole("checkbox", { name: "Select all services" }) as HTMLInputElement;
    fireEvent.click(screen.getByRole("checkbox", { name: "Select a tcp" }));
    expect(all.indeterminate).toBe(true);
    fireEvent.click(all);
    expect(all.checked).toBe(true);
    expect(screen.getByText("3 selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Alerts on" }));
    await screen.findByText("Alerts on for 3 services");
    expect(hits(f, "POST", /alert-switch$/)).toHaveLength(1);
    expect(JSON.parse(hits(f, "POST", /alert-switch$/)[0][1]!.body as string)).toEqual({ enabled: true, check_ids: [1, 2, 3] });
    expect(screen.getByRole("switch", { name: "Alerts for c tcp" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText("3 selected")).toBeNull();
  });

  it("sends a test for each selected row and summarises", async () => {
    const f = stub();
    setup();
    await screen.findByText("a");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select a tcp" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select b tcp" }));
    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    await screen.findByText("Test sent for 2 services: 2 delivered");
    expect(hits(f, "POST", /alert-test$/)).toHaveLength(2);
  });

  it("bulk by zone confirms, sends zone_id and shows the count", async () => {
    const f = stub({ bulk: { updated: 2, check_ids: [1, 2] } });
    setup();
    await screen.findByText("a");
    fireEvent.click(screen.getByRole("button", { name: "Bulk by group" }));
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Alerts off for zone..." }));
    expect(hits(f, "POST", /alert-switch$/)).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "Turn alerts off" }));
    await screen.findByText(/Alerts off for 2 services/);
    expect(JSON.parse(hits(f, "POST", /alert-switch$/)[0][1]!.body as string)).toEqual({ enabled: false, zone_id: 5 });
  });

  it("bulk by tag sends the tag", async () => {
    const f = stub({ bulk: { updated: 1, check_ids: [3] } });
    setup();
    await screen.findByText("a");
    fireEvent.click(screen.getByRole("button", { name: "Bulk by group" }));
    fireEvent.change(screen.getByLabelText("Tag"), { target: { value: "edge" } });
    fireEvent.click(screen.getByRole("button", { name: "Alerts on for tag..." }));
    fireEvent.click(await screen.findByRole("button", { name: "Turn alerts on" }));
    await screen.findByText(/Alerts on for 1 service in tag edge/);
    expect(JSON.parse(hits(f, "POST", /alert-switch$/)[0][1]!.body as string)).toEqual({ enabled: true, tag: "edge" });
  });

  it("shows the paused notice only when the master switch is off", async () => {
    stub({ master: false });
    setup();
    expect(await screen.findByText(/Alert sending is paused for everything/)).toBeTruthy();
    cleanup();
    stub({ master: true });
    setup();
    await screen.findByText("a");
    expect(screen.queryByText(/Alert sending is paused/)).toBeNull();
  });
});

describe("helpers", () => {
  it("formats percentages and never rounds downtime up to 100", () => {
    expect(formatPct(win(null))).toBe("n/a");
    expect(formatPct(win(99.123))).toBe("99.1%");
    expect(formatPct(win(99.98))).toBe("99.9%");
    expect(formatPct(win(100))).toBe("100.0%");
  });

  it("hints when retention covers less than the window", () => {
    const short = row({ uptime: { h24: win(1, 1, 86_400), d7: win(1, 1, 7 * 86_400), d30: win(1, 1, 14 * 86_400) } });
    expect(coverageHint(short)).toBe("14d of data");
    expect(coverageHint(row({ uptime: { h24: win(1, 1, 86_400), d7: win(1, 1, 7 * 86_400), d30: win(1, 1, 30 * 86_400 - 30) } }))).toBeNull();
  });

  it("summarises the history", () => {
    expect(historySummary(history(1, 2, 3))).toBe("Last 24 h: 1 up, 2 down, 3 no data");
  });
});
