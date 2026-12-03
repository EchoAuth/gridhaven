import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router";
import Health, { keyValue } from "./Health";
import type { AgentOverview, HealthDeviceGroup, HealthItem } from "../api/types";
import { expectNoA11yViolations } from "../test/a11y";

function item(over: Partial<HealthItem> = {}): HealthItem {
  return {
    id: 1,
    node_id: 10,
    kind: "sensor",
    name: "CPU temp",
    source: "manual",
    data: { type: "temp", value: 48, unit: "C" },
    state: "ok",
    detail: "",
    observed_at: new Date(Date.now() - 120_000).toISOString(),
    warn_override: null,
    crit_override: null,
    updated_at: "2026-03-10T00:00:00Z",
    ...over,
  };
}

const cert = item({
  id: 2,
  kind: "cert",
  name: "web cert",
  source: "https-check",
  state: "warn",
  data: { expires_at: new Date(Date.now() + 23.2 * 86_400_000).toISOString() },
});

const groups: HealthDeviceGroup[] = [
  {
    node_id: 10,
    node_name: "nas-01",
    node_type: "nas",
    canvas_id: 2,
    canvas_name: "Rack",
    state: "warn",
    counts: { ok: 1, warn: 1, degraded: 0, unknown: 0 },
    items: [item(), cert],
  },
  {
    node_id: 11,
    node_name: "web-02",
    node_type: "server",
    canvas_id: 2,
    canvas_name: "Rack",
    state: "degraded",
    counts: { ok: 0, warn: 0, degraded: 1, unknown: 0 },
    items: [
      item({ id: 3, node_id: 11, kind: "pool", name: "tank", state: "degraded", data: { used_pct: 71, status: "degraded" } }),
    ],
  },
];

const agentRow: AgentOverview = {
  id: 1,
  name: "edge-vps",
  hostname: "edge",
  version: "0.1.0",
  last_seen_at: new Date(Date.now() - 20_000).toISOString(),
  node_id: 30,
  online: true,
  machine_id: "",
  os: "Debian 12",
  canvas_id: 2,
  health: "warn",
  problems: ["disk / 93%"],
  latest: {
    at: new Date().toISOString(),
    cpu_pct: 12.5,
    load1: 0.4,
    mem_pct: 40,
    swap_pct: 0,
    uptime_s: 1000,
    net_rx_bps: 1,
    net_tx_bps: 1,
    disks: [{ mount: "/", used_pct: 93 }],
    public_ip: "203.0.113.5",
  },
};

type Reply = unknown | Error | ((url: string, init?: RequestInit) => unknown);
function stubApi(summary: Reply, extra: (url: string, init?: RequestInit) => unknown = () => undefined) {
  const f = vi.fn((url: string, init?: RequestInit) => {
    let body: unknown;
    if (url.startsWith("/api/health-items/summary")) body = typeof summary === "function" ? summary(url, init) : summary;
    else if (url === "/api/canvases") body = [{ id: 2, name: "Rack" }];
    else if (url === "/api/canvases/2/nodes") body = [{ id: 10, label: "nas-01" }, { id: 11, label: "web-02" }];
    else body = extra(url, init) ?? {};
    if (body instanceof Error) {
      return Promise.resolve({ ok: false, status: body.name === "422" ? 422 : 500, statusText: "", json: () => Promise.resolve({ detail: body.message }) });
    }
    return Promise.resolve({ ok: true, status: 200, statusText: "", json: () => Promise.resolve(body) });
  });
  vi.stubGlobal("fetch", f);
  return f;
}
const calls = (f: ReturnType<typeof stubApi>, prefix: string) =>
  f.mock.calls.filter((c) => (c[0] as string).startsWith(prefix));

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
function setup(entry = "/health") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Health />
      <Where />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Health remote hosts", () => {
  const withAgents = (agents: unknown) => (url: string) => (url.startsWith("/api/agents") ? agents : undefined);

  it("lists agents above the device groups and counts their state", async () => {
    const f = stubApi(groups, withAgents([agentRow]));
    setup("/health?problems=1&canvas=2");
    const remote = within(await screen.findByRole("region", { name: "Remote hosts" }));
    const link = remote.getByRole("link", { name: "edge-vps" });
    expect(link.getAttribute("href")).toBe("/canvas/2?node=30");
    expect(remote.getByText("Needs a look")).toBeTruthy();
    expect(remote.getByText("disk / 93%")).toBeTruthy();
    expect(remote.getByText("12.5%")).toBeTruthy();
    expect(remote.getByText("93%")).toBeTruthy();
    expect(remote.getByText("20s ago")).toBeTruthy();
    expect(calls(f, "/api/agents")[0][0]).toBe("/api/agents?canvas_id=2&problems=true");
    await screen.findByText("CPU temp");
    // 1 warn from nas-01 group items (cert) + 1 agent
    expect(screen.getByText(/needs a look/, { selector: ".health__count" }).textContent).toContain("2");
  });

  it("is hidden when there are no agents", async () => {
    stubApi(groups, withAgents([]));
    setup();
    await screen.findByText("CPU temp");
    expect(screen.queryByRole("region", { name: "Remote hosts" })).toBeNull();
  });

  it("shows an inline error with Retry while the rest of the page works", async () => {
    let fail = true;
    const f = stubApi(groups, (url) => {
      if (!url.startsWith("/api/agents")) return undefined;
      return fail ? new Error("agents down") : [agentRow];
    });
    setup();
    await screen.findByText("CPU temp");
    const remote = await screen.findByRole("region", { name: "Remote hosts" });
    expect(within(remote).getByRole("alert").textContent).toContain("agents down");
    fail = false;
    fireEvent.click(within(remote).getByRole("button", { name: "Retry" }));
    await screen.findByRole("link", { name: "edge-vps" });
    expect(calls(f, "/api/agents").length).toBe(2);
  });

  it("shows two skeleton rows while loading", () => {
    stubApi(new Promise(() => {}), () => new Promise(() => {}));
    const { container } = setup();
    expect(container.querySelectorAll(".hl-remote .hl-skel").length).toBe(2);
  });
});

describe("Health", () => {
  it("renders device groups with text state labels", async () => {
    stubApi(groups);
    const { container } = setup();
    await screen.findByText("CPU temp");
    const nas = within(screen.getByRole("region", { name: "nas-01" }));
    expect(nas.getAllByText("Needs a look").length).toBe(2); // device worst state + item
    expect(nas.getByText("48 C")).toBeTruthy();
    expect(nas.getByText("expires in 23 d")).toBeTruthy();
    expect(nas.getByText("https-check")).toBeTruthy();
    expect(nas.getAllByText("2m ago").length).toBe(2);
    const web = within(screen.getByRole("region", { name: "web-02" }));
    expect(web.getAllByText("Degraded").length).toBe(2);
    expect(web.getByText("71% used")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("formats key values", () => {
    const now = Date.now();
    expect(keyValue(item({ kind: "disk", data: { smart: "passed", wear_pct: 12 } }), now)).toBe("SMART passed, wear 12%");
    expect(
      keyValue(item({ kind: "pool", data: { used_pct: 71, status: "online", last_scrub_at: new Date(now - 9 * 86_400_000).toISOString() } }), now),
    ).toBe("71% used, scrub 9 d ago");
  });

  it("renders a systemd unit and a failed cert check", async () => {
    const unit = item({
      id: 20,
      kind: "unit",
      name: "nginx.service",
      source: "agent",
      data: { active: "active", sub: "running" },
    });
    const bad = item({
      id: 21,
      kind: "cert",
      name: "example.test:443",
      source: "agent",
      state: "degraded",
      data: { error: "connection refused" },
    });
    stubApi([{ ...groups[0], items: [unit, bad] }]);
    setup();
    await screen.findByText("nginx.service");
    const dev = within(screen.getByRole("region", { name: "nas-01" }));
    expect(dev.getByText("Systemd unit")).toBeTruthy();
    expect(dev.getByText("active (running)")).toBeTruthy();
    expect(dev.getByText("connection refused")).toBeTruthy();
    expect(dev.getAllByText("Agent").length).toBe(2);
    expect(keyValue(bad, Date.now())).toBe("connection refused");
  });

  it("offers the Systemd unit kind in the manual form", async () => {
    stubApi(groups);
    setup();
    await screen.findByText("CPU temp");
    fireEvent.click(screen.getAllByRole("button", { name: "Add item" })[0]);
    const dialog = await screen.findByRole("dialog", { name: "Add health item" });
    expect(within(dialog).getByRole("option", { name: "Systemd unit" })).toBeTruthy();
  });

  it("toggles Problems only through the URL and the request", async () => {
    const f = stubApi(groups);
    setup();
    await screen.findByText("CPU temp");
    fireEvent.click(screen.getByRole("button", { name: "Problems only" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/health?problems=1"));
    await waitFor(() => expect(calls(f, "/api/health-items/summary?problems=1")).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Problems only" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("starts toggled from ?problems=1", async () => {
    const f = stubApi(groups);
    setup("/health?problems=1");
    await screen.findByText("CPU temp");
    expect(screen.getByRole("button", { name: "Problems only" }).getAttribute("aria-pressed")).toBe("true");
    expect(calls(f, "/api/health-items/summary")[0][0]).toBe("/api/health-items/summary?problems=1");
  });

  it("shows skeleton rows while loading", () => {
    stubApi(() => new Promise(() => {}));
    setup();
    expect(screen.getByText("Loading health items")).toBeTruthy();
    expect(document.querySelectorAll(".hl-skel").length).toBeGreaterThan(0);
  });

  it("shows an error and Retry refetches", async () => {
    let n = 0;
    const f = stubApi(() => (n++ === 0 ? new Error("boom") : groups));
    setup();
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("CPU temp");
    expect(calls(f, "/api/health-items/summary")).toHaveLength(2);
  });

  it("shows the empty state with an Add item action", async () => {
    stubApi([]);
    setup();
    await screen.findByText("No health items yet");
    expect(screen.getAllByRole("button", { name: "Add item" }).length).toBe(2);
  });

  it("shows a calm empty state under Problems only", async () => {
    stubApi([]);
    setup("/health?problems=1");
    await screen.findByText("Nothing needs a look");
    fireEvent.click(screen.getByRole("button", { name: "Show all items" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/health"));
  });

  it("adds a sensor item with the right data", async () => {
    const f = stubApi(groups, (url, init) => (url === "/api/health-items" && init?.method === "POST" ? item({ id: 9 }) : undefined));
    setup();
    await screen.findByText("CPU temp");
    fireEvent.click(screen.getAllByRole("button", { name: "Add item" })[0]);
    const dialog = await screen.findByRole("dialog", { name: "Add health item" });
    await waitFor(() => expect((within(dialog).getByLabelText("Device") as HTMLSelectElement).value).toBe("10"));
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Intake temp" } });
    fireEvent.change(within(dialog).getByLabelText("Value"), { target: { value: "48" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(f, "/api/health-items").filter((c) => (c[1] as RequestInit | undefined)?.method === "POST")).toHaveLength(1));
    const post = calls(f, "/api/health-items").find((c) => (c[1] as RequestInit | undefined)?.method === "POST")!;
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({
      node_id: 10,
      kind: "sensor",
      name: "Intake temp",
      data: { type: "temp", value: 48, unit: "C" },
      warn_override: null,
      crit_override: null,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls(f, "/api/health-items/summary").length).toBe(2);
  });

  it("keeps the form open and shows a 422 message inline", async () => {
    const bad = new Error("value must be a number");
    bad.name = "422";
    stubApi(groups, (url, init) => (init?.method === "POST" && url === "/api/health-items" ? bad : undefined));
    setup();
    await screen.findByText("CPU temp");
    fireEvent.click(screen.getAllByRole("button", { name: "Add item" })[0]);
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect((within(dialog).getByLabelText("Device") as HTMLSelectElement).value).toBe("10"));
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "x" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("value must be a number");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("edits an item and refreshes", async () => {
    const f = stubApi(groups, (_url, init) => (init?.method === "PATCH" ? item() : undefined));
    setup();
    await screen.findByText("CPU temp");
    fireEvent.click(screen.getByRole("button", { name: "Edit CPU temp" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit health item" });
    expect((within(dialog).getByLabelText("Kind") as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Value"), { target: { value: "52" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(f, "/api/health-items/1")).toHaveLength(1));
    const [url, init] = calls(f, "/api/health-items/1")[0];
    expect((init as RequestInit).method).toBe("PATCH");
    expect(url).toBe("/api/health-items/1");
    expect(JSON.parse((init as RequestInit).body as string).data).toEqual({ type: "temp", value: 52, unit: "C" });
    await waitFor(() => expect(calls(f, "/api/health-items/summary").length).toBe(2));
  });

  it("confirms before deleting and refreshes", async () => {
    const f = stubApi(groups);
    setup();
    await screen.findByText("CPU temp");
    fireEvent.click(screen.getByRole("button", { name: "Delete CPU temp" }));
    expect(calls(f, "/api/health-items/1")).toHaveLength(0);
    const dialog = await screen.findByRole("dialog", { name: "Delete health item" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete item" }));
    await waitFor(() => expect(calls(f, "/api/health-items/1")).toHaveLength(1));
    expect((calls(f, "/api/health-items/1")[0][1] as RequestInit).method).toBe("DELETE");
    await waitFor(() => expect(calls(f, "/api/health-items/summary").length).toBe(2));
  });
});
