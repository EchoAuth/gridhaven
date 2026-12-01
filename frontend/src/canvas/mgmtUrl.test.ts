import { describe, expect, it } from "vitest";
import type { Node } from "../api/types";
import { mgmtUrl } from "./mgmtUrl";

const node = (over: Partial<Node>): Node => ({
  id: 1,
  canvas_id: 1,
  zone_id: null,
  parent_id: null,
  type: "server",
  label: "pve-01",
  hostname: "",
  ip: "10.0.0.5",
  mac: "",
  notes: "",
  x: 0,
  y: 0,
  meta: {},
  created_at: "",
  updated_at: "",
  ...over,
});

describe("mgmtUrl", () => {
  it("returns null for a plain device", () => {
    expect(mgmtUrl(node({}))).toBeNull();
  });

  it("uses meta.mgmt_url when it is http or https", () => {
    expect(mgmtUrl(node({ meta: { mgmt_url: "http://10.0.0.5/admin" } }))).toBe("http://10.0.0.5/admin");
    expect(mgmtUrl(node({ meta: { mgmt_url: "https://nas.lan:5001" } }))).toBe("https://nas.lan:5001/");
  });

  it("never returns other schemes", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x", "file:///etc/passwd", "nope", "", 5]) {
      expect(mgmtUrl(node({ meta: { mgmt_url: bad } }))).toBeNull();
    }
    expect(mgmtUrl(node({ meta: { mgmt_url: "javascript:alert(1)", proxmox: { key: "node/a" } } }))).toBe(
      "https://10.0.0.5:8006/",
    );
  });

  it("falls back to the Proxmox UI for a hypervisor", () => {
    expect(mgmtUrl(node({ meta: { proxmox: { key: "node/pve" } } }))).toBe("https://10.0.0.5:8006/");
    expect(mgmtUrl(node({ meta: { discovery: { open_ports: [22, 8006] } } }))).toBe("https://10.0.0.5:8006/");
  });

  it("does not guess for other types or without an IP", () => {
    expect(mgmtUrl(node({ type: "vm", meta: { proxmox: { key: "qemu/100" } } }))).toBeNull();
    expect(mgmtUrl(node({ ip: "", meta: { proxmox: { key: "node/pve" } } }))).toBeNull();
  });
});
