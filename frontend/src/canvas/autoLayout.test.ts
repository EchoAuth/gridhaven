import { describe, expect, it } from "vitest";
import type { Link, Node, NodeType, Zone } from "../api/types";
import { autoLayout } from "./autoLayout";

const T = "2026-01-01T00:00:00Z";
const node = (id: number, type: NodeType, zone_id: number | null, parent_id: number | null = null): Node => ({
  id,
  canvas_id: 1,
  zone_id,
  parent_id,
  type,
  label: `n${id}`,
  hostname: "",
  ip: "",
  mac: "",
  notes: "",
  x: 0,
  y: 0,
  meta: {},
  created_at: T,
  updated_at: T,
});
const link = (id: number, source_id: number, target_id: number): Link => ({
  id,
  canvas_id: 1,
  source_id,
  target_id,
  kind: "ethernet",
  label: "",
  vlan_id: null,
  speed_mbps: null,
  created_at: T,
  updated_at: T,
});
const zone = (id: number, name: string): Zone => ({
  id,
  canvas_id: 1,
  name,
  kind: "zone",
  vlan_id: null,
  color: "slate",
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  collapsed: false,
  created_at: T,
  updated_at: T,
});

// The demo seed: 3 zones, 10 nodes.
const zones = [zone(1, "Core"), zone(2, "Servers"), zone(3, "IoT")];
const nodes = [
  node(1, "router", 1),
  node(2, "switch", 1),
  node(3, "ap", 1),
  node(4, "server", 2),
  node(5, "nas", 2),
  node(6, "iot", 3),
  node(7, "vm", 2, 4),
  node(8, "vm", 2, 4),
  node(9, "container", 2, 4),
  node(10, "service", 2, 7),
];
const links = [
  link(1, 1, 2),
  link(2, 2, 3),
  link(3, 2, 4),
  link(4, 2, 5),
  link(5, 3, 6),
  link(6, 4, 7),
  link(7, 4, 8),
  link(8, 4, 9),
  link(9, 7, 10),
  link(10, 2, 4),
  link(11, 2, 3),
];

const W = 200;
const H = 72;
type R = { x: number; y: number; w: number; h: number };
const hit = (a: R, b: R) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("autoLayout", () => {
  const out = autoLayout(nodes, links, zones);
  const n = new Map(out.nodes.map((p) => [p.id, { x: p.x, y: p.y, w: W, h: H }]));
  const z = new Map(out.zones.map((p) => [p.id, { x: p.x, y: p.y, w: p.width, h: p.height }]));

  it("keeps nodes apart and zones apart", () => {
    const ns = [...n.values()];
    for (let i = 0; i < ns.length; i++)
      for (let j = i + 1; j < ns.length; j++) expect(hit(ns[i]!, ns[j]!)).toBe(false);
    const zs = [...z.values()];
    for (let i = 0; i < zs.length; i++)
      for (let j = i + 1; j < zs.length; j++) expect(hit(zs[i]!, zs[j]!)).toBe(false);
  });

  it("puts every zoned node inside its zone with 24 px padding and a label header", () => {
    for (const d of nodes) {
      const a = n.get(d.id)!;
      const b = z.get(d.zone_id!)!;
      expect(a.x - b.x).toBeGreaterThanOrEqual(24);
      expect(a.y - b.y).toBeGreaterThanOrEqual(24 + 28);
      expect(b.x + b.w - (a.x + a.w)).toBeGreaterThanOrEqual(24);
      expect(b.y + b.h - (a.y + a.h)).toBeGreaterThanOrEqual(24);
    }
  });

  it("keeps no device on a zone it does not belong to", () => {
    for (const d of nodes)
      for (const [id, b] of z) if (id !== d.zone_id) expect(hit(n.get(d.id)!, b)).toBe(false);
  });

  it("spaces ranked parents and children by at least 80 px", () => {
    for (const [a, b] of [
      [1, 2],
      [2, 4],
      [4, 7],
      [7, 10],
    ] as const) {
      const pa = n.get(a)!;
      expect(n.get(b)!.y - (pa.y + H)).toBeGreaterThanOrEqual(80);
    }
  });

  it("spaces siblings by at least 48 px", () => {
    const row = [7, 8, 9].map((id) => n.get(id)!).sort((a, b) => a.x - b.x);
    for (let i = 1; i < row.length; i++) expect(row[i]!.x - (row[i - 1]!.x + W)).toBeGreaterThanOrEqual(48);
  });

  it("orders ranks top to bottom", () => {
    const y = (id: number) => n.get(id)!.y;
    expect(y(1)).toBeLessThan(y(2));
    expect(y(2)).toBeLessThan(y(4));
    expect(y(4)).toBeLessThan(y(7));
    expect(y(7)).toBeLessThan(y(10));
  });

  it("is deterministic, integer and absolute", () => {
    expect(autoLayout(nodes, links, zones)).toEqual(out);
    for (const p of [...out.nodes, ...out.zones]) {
      expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
    }
    expect(out.viewport).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("uses measured sizes", () => {
    const wide = autoLayout(nodes, links, zones, new Map([[7, { w: 320, h: 100 }]]));
    const a = wide.nodes.find((p) => p.id === 7)!;
    const b = wide.nodes.find((p) => p.id === 8)!;
    expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(48 + 200);
  });

  it("copes with cycles, self loops, empty zones and loose nodes", () => {
    const res = autoLayout(
      [node(1, "switch", null), node(2, "switch", null), node(3, "vm", 9)],
      [link(1, 1, 2), link(2, 2, 1), link(3, 1, 1)],
      [zone(5, "empty")],
    );
    expect(res.zones[0]).toMatchObject({ width: 240, height: 120 });
    expect(res.nodes).toHaveLength(3);
    expect(res.nodes.find((p) => p.id === 3)!.zone_id).toBeNull();
  });

  it("arranges a collapsed zone as one chip-sized box and keeps its children's offsets", () => {
    const kid = { ...node(1, "server", 2), x: 1010, y: 540 };
    const below = node(2, "vm", null);
    const box = { ...zone(2, "Servers"), collapsed: true, x: 1000, y: 500, width: 640, height: 480 };
    const res = autoLayout([kid, below], [link(1, 1, 2)], [box]);
    const zc = res.zones[0]!;
    expect(zc).toMatchObject({ width: 640, height: 480, collapsed: true });
    // Ranked gap is measured from the 48 px chip, not the stored 480 px box.
    expect(res.nodes.find((p) => p.id === 2)!.y - (zc.y + 48)).toBe(80);
    const o = res.nodes.find((p) => p.id === 1)!;
    expect([o.x - zc.x, o.y - zc.y]).toEqual([10, 40]);
    const bare = autoLayout([kid, below], [link(1, 1, 2)], [{ ...zone(2, "Servers"), collapsed: true }]);
    expect(bare.zones[0]).toMatchObject({ width: 200, height: 48 });
  });

  it("returns an empty layout for empty input", () => {
    expect(autoLayout([], [], [])).toEqual({ viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], zones: [] });
  });
});
