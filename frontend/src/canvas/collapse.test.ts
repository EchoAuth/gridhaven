import { describe, expect, it } from "vitest";
import { CHIP_H, CHIP_W, collapseView, worstStatus } from "./collapse";
import type { DeviceFlowNode, LinkFlowEdge, ZoneFlowNode } from "./flowTypes";

const zone = (id: number, x: number, y: number): ZoneFlowNode => ({
  id: `z-${id}`,
  type: "zone",
  position: { x, y },
  style: { width: 400, height: 300 },
  data: { name: `Z${id}`, kind: "zone", vlanId: null, color: "", collapsed: false, childCount: 0, worst: undefined },
});
const dev = (id: number, parent?: number): DeviceFlowNode => ({
  id: `n-${id}`,
  type: "device",
  position: { x: 10, y: 10 },
  ...(parent ? { parentId: `z-${parent}` } : {}),
  data: { type: "vm", label: `d${id}`, ip: "", hostname: "", services: [], apiId: id },
});
const edge = (id: number, a: number, b: number): LinkFlowEdge => ({
  id: `l-${id}`,
  source: `n-${a}`,
  target: `n-${b}`,
  type: "link",
  data: { kind: "ethernet", label: "", vlanId: null, speedMbps: 1000, parallelIndex: 0, parallelCount: 1 },
});

const nodes = [zone(1, 50, 60), zone(2, 600, 60), dev(1, 1), dev(2, 1), dev(3, 2), dev(4)];
const collapsed = new Set(["z-1"]);

describe("worstStatus", () => {
  it("orders down > warn > unknown > ok", () => {
    expect(worstStatus(["ok", "unknown", "warn", "down"])).toBe("down");
    expect(worstStatus(["ok", "unknown", "warn"])).toBe("warn");
    expect(worstStatus(["ok", "unknown"])).toBe("unknown");
    expect(worstStatus(["ok", undefined])).toBe("ok");
  });
  it("is undefined with nothing known", () => {
    expect(worstStatus([])).toBeUndefined();
    expect(worstStatus([undefined])).toBeUndefined();
  });
});

describe("collapseView", () => {
  it("returns the input untouched when nothing is collapsed", () => {
    const edges = [edge(1, 1, 3)];
    const out = collapseView(nodes, edges, new Set());
    expect(out.nodes).toBe(nodes);
    expect(out.edges).toBe(edges);
  });

  it("makes the zone a chip at its own position and hides its children", () => {
    const out = collapseView(nodes, [], collapsed);
    const z = out.nodes.find((n) => n.id === "z-1") as ZoneFlowNode;
    expect(z.style).toMatchObject({ width: CHIP_W, height: CHIP_H });
    expect(z.position).toEqual({ x: 50, y: 60 });
    expect(z.data.collapsed).toBe(true);
    expect(out.nodes.filter((n) => n.hidden).map((n) => n.id)).toEqual(["n-1", "n-2"]);
    // Inputs are never mutated: the stored box comes back on expand.
    expect(nodes[0]!.style).toMatchObject({ width: 400, height: 300 });
  });

  it("re-anchors an edge endpoint to the zone and keeps the original id", () => {
    const out = collapseView(nodes, [edge(1, 1, 3), edge(2, 4, 2)], collapsed);
    expect(out.edges[0]).toMatchObject({ id: "l-1", source: "z-1", target: "n-3" });
    expect(out.edges[0]!.data?.memberIds).toEqual(["l-1"]);
    expect(out.edges[1]).toMatchObject({ source: "n-4", target: "z-1" });
  });

  it("merges duplicates between the same pair, either direction, into one counted edge", () => {
    const out = collapseView(nodes, [edge(1, 1, 3), edge(2, 2, 3), edge(3, 3, 1)], collapsed);
    expect(out.edges).toHaveLength(1);
    expect(out.edges[0]!.data).toMatchObject({ count: 3, memberIds: ["l-1", "l-2", "l-3"], label: "3 links" });
    expect(out.edges[0]!.deletable).toBe(false);
  });

  it("hides edges inside one collapsed zone and leaves outside edges alone", () => {
    const outside = edge(5, 3, 4);
    const out = collapseView(nodes, [edge(1, 1, 2), outside], collapsed);
    expect(out.edges[0]).toMatchObject({ id: "l-1", hidden: true, source: "n-1" });
    expect(out.edges[1]).toBe(outside);
  });

  it("leaves no visible edge on a hidden node", () => {
    const out = collapseView(nodes, [edge(1, 1, 3), edge(2, 1, 2), edge(3, 2, 4)], collapsed);
    const hidden = new Set(out.nodes.filter((n) => n.hidden).map((n) => n.id));
    for (const e of out.edges.filter((x) => !x.hidden)) {
      expect(hidden.has(e.source) || hidden.has(e.target)).toBe(false);
    }
  });
});
