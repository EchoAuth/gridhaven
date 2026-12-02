import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../routes";
import SnmpSection from "../ports/SnmpSection";
import { mockApi, status, type Handler } from "./mockApi";
import { expectNoA11yViolations } from "./a11y";

vi.mock("html-to-image", () => ({ toPng: vi.fn(), toSvg: vi.fn() }));

const stamp = { created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
const canvas = {
  id: 1,
  name: "Home lab",
  description: "Rack and VLANs",
  is_default: true,
  viewport: { x: 0, y: 0, zoom: 1 },
  node_count: 1,
  link_count: 0,
  ...stamp,
};
const detail = {
  ...canvas,
  zones: [],
  links: [],
  nodes: [
    {
      id: 5,
      canvas_id: 1,
      zone_id: null,
      parent_id: null,
      type: "server",
      label: "nas-01",
      mac: "",
      notes: "",
      meta: {},
      hostname: "nas-01.lan",
      ip: "10.0.0.5",
      x: 10,
      y: 10,
      ...stamp,
    },
  ],
};
const page = {
  id: 1,
  slug: "core-switch",
  title: "Core Switch",
  node_id: null,
  rev: 1,
  body_md: "# Core\n\nNotes",
  links: [],
  backlinks: [],
  ...stamp,
};

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(path: string, auth: Record<string, unknown> = {}, extra: Handler = () => undefined) {
  mockApi((url, init) => {
    const r = extra(url, init);
    if (r) return r;
    if (url === "/api/auth/status") return { body: status(auth) };
    if (url === "/api/meta") return { body: { app_name: "Gridhaven", version: "0.1.0" } };
    if (url === "/api/canvases") return { body: [canvas] };
    if (/^\/api\/canvases\/\d+$/.test(url)) return { body: detail };
    if (url.startsWith("/api/pages/by-slug/") || /^\/api\/pages\/\d+$/.test(url)) return { body: page };
    if (url.startsWith("/api/pages") && !url.includes("/")) return { body: [page] };
    return undefined;
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

describe("accessibility", () => {
  it("/setup", async () => {
    const { container } = mount("/setup", { setup_required: true, authenticated: false, username: null });
    await screen.findByRole("heading", { level: 1 });
    await expectNoA11yViolations(container);
  });
  it("/login", async () => {
    const { container } = mount("/login", { authenticated: false, username: null });
    await screen.findByRole("heading", { level: 1 });
    await expectNoA11yViolations(container);
  });
  it("/canvas", async () => {
    const { container } = mount("/canvas");
    await screen.findByText("Home lab");
    await expectNoA11yViolations(container);
  });
  it("/canvas/:id with the editor panel", async () => {
    const { container } = mount("/canvas/1");
    await screen.findByRole("heading", { level: 1 });
    fireEvent.click(await screen.findByRole("button", { name: /^Add/ }));
    await screen.findByRole("complementary", { name: "Inspector" });
    await expectNoA11yViolations(container);
  });
  it("/canvas/:id with the unresolved neighbours panel", async () => {
    localStorage.setItem("gridhaven.unresolved.open", "1");
    const row = {
      node_id: 5,
      node_label: "nas-01",
      port_key: "lan:1",
      source: "lldp",
      chassis_id: "aa:bb:cc:00:11:22",
      port_id: "eth0",
      name: "printer",
      ip: "10.0.0.9",
      macs: ["aa:bb:cc:00:11:33"],
      observed_at: new Date().toISOString(),
    };
    const { container } = mount("/canvas/1", {}, (url) =>
      url === "/api/canvases/1/neighbours/unresolved" ? { body: [row] } : undefined,
    );
    await screen.findByRole("heading", { level: 1 });
    await screen.findByText("printer");
    await expectNoA11yViolations(container);
  });
  it("the SNMP drawer section, setup form open", async () => {
    mockApi((url) => (url === "/api/nodes/5/snmp" ? { status: 404, body: { detail: "none" } } : undefined));
    const { container } = render(<SnmpSection nodeId={5} nodeIp="10.0.0.5" readOnly={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Set up SNMP" }));
    fireEvent.click(screen.getByLabelText("v3"));
    await expectNoA11yViolations(container);
  });
  it("/discovery", async () => {
    const { container } = mount("/discovery");
    await screen.findByRole("heading", { level: 1, name: "Discovery" });
    await new Promise((r) => setTimeout(r, 20));
    await expectNoA11yViolations(container);
  });
  it("/import", async () => {
    const { container } = mount("/import");
    await screen.findByRole("heading", { level: 1, name: "Import" });
    await expectNoA11yViolations(container);
  });
  it("/docs", async () => {
    const { container } = mount("/docs");
    await screen.findByRole("heading", { level: 1, name: "Docs" });
    await new Promise((r) => setTimeout(r, 20));
    await expectNoA11yViolations(container);
  });
  it("/docs/:slug", async () => {
    const { container } = mount("/docs/core-switch");
    await screen.findByRole("heading", { level: 1, name: "Docs" });
    await new Promise((r) => setTimeout(r, 50));
    await expectNoA11yViolations(container);
  });
  it("/racks and /racks/:id", async () => {
    const rack = {
      id: 1, canvas_id: 1, name: "R1", location: "Closet", height_u: 6, power_budget_w: 500, notes: "Top shelf",
      units: [{ id: 5, rack_id: 1, node_id: 5, node_label: "nas-01", node_type: "nas", model_slug: null, position_u: 2,
        height_u: 1, top_u: 2, face: "front", power_draw_w: 80 }],
      used_u: 1, free_u: 5, power_draw_w: 80, power_over_budget: false, ...stamp,
    };
    const extra: Handler = (url) => {
      if (url.startsWith("/api/racks?")) return { body: [rack] };
      if (url === "/api/racks/1") return { body: rack };
      return undefined;
    };
    const list = mount("/racks", {}, extra);
    await screen.findByText("Closet");
    await expectNoA11yViolations(list.container);
    cleanup();
    const one = mount("/racks/1", {}, extra);
    fireEvent.click(await screen.findByRole("button", { name: "nas-01, 1U at U2" }));
    await screen.findByRole("group", { name: "Actions for nas-01" });
    await expectNoA11yViolations(one.container);
  });
  it("/floor-plans and /floor-plans/:id", async () => {
    const fp = {
      id: 1, canvas_id: 1, name: "Ground floor", notes: "", has_image: true, image_url: "/api/floor-plans/1/image?v=1",
      image_mime: "image/png", image_width: 800, image_height: 400,
      pins: [{ id: 3, floor_plan_id: 1, node_id: 5, rack_id: null, x: 0.3, y: 0.4, label: "", target_label: "nas-01",
        target_type: "node", node_type: "nas", status: "up" }],
      ...stamp,
    };
    const extra: Handler = (url) => {
      if (url.startsWith("/api/floor-plans?")) return { body: [fp] };
      if (url === "/api/floor-plans/1") return { body: fp };
      return undefined;
    };
    const list = mount("/floor-plans", {}, extra);
    await screen.findByText("Ground floor");
    await expectNoA11yViolations(list.container);
    cleanup();
    const one = mount("/floor-plans/1", {}, extra);
    fireEvent.click(await screen.findByRole("button", { name: "nas-01, up" }));
    await screen.findByRole("group", { name: "Actions for nas-01" });
    await expectNoA11yViolations(one.container);
  });
  it("/ip and /ip/subnets/:id", async () => {
    const sn = {
      id: 1, canvas_id: 1, cidr: "10.0.0.0/24", name: "Lab LAN", vlan_id: 1, vlan_vid: 10, gateway: "10.0.0.1",
      dhcp_start: "10.0.0.100", dhcp_end: "10.0.0.200", notes: "", size: 254, used: 2, free: 252, utilisation: 0.46,
      conflict_count: 1,
    };
    const addr = {
      ip: "10.0.0.5", node_id: 5, node_label: "nas-01", node_type: "nas", mac: "aa:bb:cc:00:00:05", lease_hostname: null,
      lease_expires_at: null, lease_source: null, in_dhcp_range: false, is_gateway: false, conflict: true,
    };
    const extra: Handler = (url) => {
      if (url.startsWith("/api/subnets?")) return { body: [sn] };
      if (url.startsWith("/api/vlans?")) return { body: [{ id: 1, canvas_id: 1, vid: 10, name: "Servers", notes: "", subnet_count: 1 }] };
      if (url.startsWith("/api/ip/conflicts?"))
        return { body: [{ ip: "10.0.0.5", kind: "duplicate_node_ip", node_ids: [5], macs: [], detail: "shared" }] };
      if (url === "/api/subnets/1") return { body: sn };
      if (url === "/api/subnets/1/addresses") return { body: [addr] };
      if (url.startsWith("/api/ip/leases?")) return { body: [] };
      return undefined;
    };
    const list = mount("/ip", {}, extra);
    await screen.findByText("Lab LAN");
    await expectNoA11yViolations(list.container);
    cleanup();
    const one = mount("/ip/subnets/1", {}, extra);
    await screen.findByText("nas-01");
    await expectNoA11yViolations(one.container);
  });
  it("/domains, /domains/:id and /exposure", async () => {
    const dom = {
      id: 1, canvas_id: 1, name: "example.net", registrar: "Gandi", expires_at: "2027-03-01T00:00:00Z", auto_renew: true,
      notes: "", days_left: 5, expiry_state: "critical", record_count: 1,
    };
    const rec = {
      id: 5, domain_id: 1, name: "nas", fqdn: "nas.example.net", type: "A", value: "10.0.0.5", ttl: 300, proxied: false,
      node_id: 5, node_label: "nas-01", notes: "",
    };
    const exp = {
      id: 1, canvas_id: 1, kind: "port_forward", hostname: "", external_port: 8443, protocol: "tcp", node_id: 5,
      node_label: "nas-01", internal_port: 8443, intended: false, source: "check", notes: "", last_seen_at: null,
      flags: ["unintended", "admin_port"], flagged: true,
    };
    const extra: Handler = (url) => {
      if (url.startsWith("/api/domains?")) return { body: [dom] };
      if (url === "/api/domains/1") return { body: dom };
      if (url === "/api/domains/1/records") return { body: [rec] };
      if (url.startsWith("/api/exposures?")) return { body: [exp] };
      return undefined;
    };
    const list = mount("/domains", {}, extra);
    await screen.findByText("5 days left", { exact: false });
    await expectNoA11yViolations(list.container);
    cleanup();
    const one = mount("/domains/1", {}, extra);
    await screen.findByText("nas.example.net");
    await expectNoA11yViolations(one.container);
    cleanup();
    const ex = mount("/exposure", {}, extra);
    await screen.findByText("Admin port");
    await expectNoA11yViolations(ex.container);
  });
  it("/backups, /power and /updates", async () => {
    const stampRow = { created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
    const bk = {
      id: 1, node_id: 5, node_label: "nas-01", name: "nightly", tool: "restic", target: "s3:bucket/nas",
      last_run_at: "2026-01-01T03:00:00Z", last_status: "failed", last_size_bytes: 2048, max_age_hours: 26,
      source: "manual", notes: "", age_hours: 30, state: "failed", ...stampRow,
    };
    const pw = {
      id: 1, node_id: 5, node_label: "nas-01", name: "ups-main", load_pct: 85, runtime_s: 300, battery_pct: 60,
      on_battery: true, observed_at: "2026-01-01T03:00:00Z", warn_runtime_s: 600, source: "manual", notes: "",
      state: "on_battery", ...stampRow,
    };
    const up = {
      id: 1, node_id: 5, node_label: "nas-01", package: "openssl", current_version: "3.0.11", new_version: "3.0.13",
      security: true, manager: "apt", observed_at: "2026-01-01T03:00:00Z", source: "manual", notes: "", ...stampRow,
    };
    const extra: Handler = (url) => {
      if (url.startsWith("/api/backups?")) return { body: [bk] };
      if (url.startsWith("/api/ups?")) return { body: [pw] };
      if (url.startsWith("/api/updates/summary"))
        return { body: [{ node_id: 5, node_label: "nas-01", total: 1, security_count: 1, state: "security" }] };
      if (url.startsWith("/api/updates?")) return { body: [up] };
      return undefined;
    };
    const b = mount("/backups", {}, extra);
    await screen.findByText("nightly");
    await expectNoA11yViolations(b.container);
    cleanup();
    const p = mount("/power", {}, extra);
    await screen.findByText("ups-main");
    await expectNoA11yViolations(p.container);
    cleanup();
    const u = mount("/updates", {}, extra);
    await screen.findByText("openssl");
    await expectNoA11yViolations(u.container);
  });
  it("/configs and /logs", async () => {
    const snap = {
      id: 1, node_id: 5, node_label: "nas-01", name: "running-config", sha256: "a1b2c3d4e5f60718", size_bytes: 2048,
      source: "manual", notes: "", created_at: "2026-01-01T03:00:00Z",
    };
    const line = {
      id: 1, node_id: 5, node_label: "nas-01", ts: "2026-01-01T03:00:00Z", received_at: "2026-01-01T03:00:01Z",
      severity: 3, facility: "daemon", app: "sshd", host: "nas-01", message: "Connection reset", source: "syslog",
    };
    const extra: Handler = (url) => {
      if (url.startsWith("/api/configs?")) return { body: [snap] };
      if (url.startsWith("/api/logs?")) return { body: [line] };
      return undefined;
    };
    const c = mount("/configs", {}, extra);
    await screen.findByText("a1b2c3d4e5f6");
    await expectNoA11yViolations(c.container);
    cleanup();
    const l = mount("/logs", {}, extra);
    await screen.findByText("Connection reset");
    await expectNoA11yViolations(l.container);
  });
  it("/settings", async () => {
    const { container } = mount("/settings");
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    await new Promise((r) => setTimeout(r, 20));
    await expectNoA11yViolations(container);
  });
  it("/share/:key/canvas/:id", async () => {
    const { container } = mount("/share/abc/canvas/1", { authenticated: false, username: null, share: true });
    await screen.findByRole("heading", { level: 1 });
    await new Promise((r) => setTimeout(r, 50));
    await expectNoA11yViolations(container);
  });
  it("NotFound", async () => {
    const { container } = mount("/nope");
    await screen.findByRole("heading", { level: 1, name: "Not found" });
    await expectNoA11yViolations(container);
  });
  it("command palette", async () => {
    const { container } = mount("/canvas");
    await screen.findByText("Home lab");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    await screen.findByRole("dialog", { name: "Command palette" });
    await expectNoA11yViolations(container);
  });
});

describe("command palette keyboard", () => {
  it("traps Tab, closes on Escape and returns focus to the trigger", async () => {
    mount("/canvas");
    await screen.findByText("Home lab");
    const trigger = screen.getByRole("button", { name: "Command palette" });
    trigger.focus();
    fireEvent.click(trigger);
    const input = await screen.findByRole("combobox", { name: "Search commands" });
    fireEvent.keyDown(input, { key: "Tab" });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
