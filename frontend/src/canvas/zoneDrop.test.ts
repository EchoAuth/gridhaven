import { describe, expect, it } from "vitest";
import type { DeviceFlowNode, ZoneFlowNode } from "./flowTypes";
import { reparentOnDrop } from "./zoneDrop";

const zone = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
): ZoneFlowNode => ({
  id,
  type: "zone",
  position: { x, y },
  style: { width: w, height: h },
  data: { name: id, kind: "zone", vlanId: null, color: "", collapsed: false, childCount: 0, worst: undefined },
});
const dev = (
  id: string,
  x: number,
  y: number,
  parentId?: string,
): DeviceFlowNode => ({
  id,
  type: "device",
  position: { x, y },
  measured: { width: 40, height: 20 },
  ...(parentId ? { parentId } : {}),
  data: { type: "router", label: id, ip: "", hostname: "", services: [], apiId: 1 },
});

const A = zone("z-1", 100, 100, 300, 300);
const B = zone("z-2", 500, 100, 200, 200);
const inner = zone("z-3", 150, 150, 100, 100);

describe("reparentOnDrop", () => {
  it("moves a free device into a zone, keeping absolute position", () => {
    const out = reparentOnDrop([A, dev("n-1", 200, 200)], "n-1")!;
    const d = out.find((n) => n.id === "n-1")!;
    expect(d.parentId).toBe("z-1");
    expect(d.position).toEqual({ x: 100, y: 100 });
  });

  it("moves a device out of its zone", () => {
    const out = reparentOnDrop([A, dev("n-1", 600, 20, "z-1")], "n-1")!;
    const d = out.find((n) => n.id === "n-1")!;
    expect(d.parentId).toBeUndefined();
    expect("parentId" in d).toBe(false);
    expect(d.position).toEqual({ x: 700, y: 120 });
  });

  it("moves a device from zone to zone", () => {
    const out = reparentOnDrop([A, B, dev("n-1", 410, 50, "z-1")], "n-1")!;
    const d = out.find((n) => n.id === "n-1")!;
    expect(d.parentId).toBe("z-2");
    expect(d.position).toEqual({ x: 10, y: 50 });
  });

  it("picks the smallest of overlapping zones", () => {
    const out = reparentOnDrop([A, inner, dev("n-1", 170, 170)], "n-1")!;
    expect(out.find((n) => n.id === "n-1")!.parentId).toBe("z-3");
  });

  it("returns null when membership is unchanged", () => {
    expect(reparentOnDrop([A, dev("n-1", 20, 20, "z-1")], "n-1")).toBeNull();
    expect(reparentOnDrop([A, dev("n-1", 900, 900)], "n-1")).toBeNull();
  });

  it("returns null for a zone or unknown id", () => {
    expect(reparentOnDrop([A, B], "z-1")).toBeNull();
    expect(reparentOnDrop([A], "n-9")).toBeNull();
  });

  it("keeps zones ahead of devices", () => {
    const out = reparentOnDrop([dev("n-1", 200, 200), A, B], "n-1")!;
    expect(out.map((n) => n.id)).toEqual(["z-1", "z-2", "n-1"]);
  });
});
