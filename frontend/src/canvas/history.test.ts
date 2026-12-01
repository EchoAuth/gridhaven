import { describe, expect, it } from "vitest";
import type { DeviceFlowNode, ZoneFlowNode } from "./flowTypes";
import { applySnapshot, History, sameLayout, snapshot, type LayoutSnapshot } from "./history";

const zone = (id: number, x: number, w = 400, h = 300): ZoneFlowNode => ({
  id: `z-${id}`,
  type: "zone",
  position: { x, y: 0 },
  style: { width: w, height: h },
  data: { name: "Z", kind: "zone", vlanId: null, color: "", collapsed: false, childCount: 0, worst: undefined },
});
const dev = (id: number, x: number, parent?: number): DeviceFlowNode => ({
  id: `n-${id}`,
  type: "device",
  position: { x, y: 5 },
  ...(parent ? { parentId: `z-${parent}`, extent: "parent" as const } : {}),
  data: { type: "vm", label: `d${id}`, ip: "", hostname: "", services: [], apiId: id },
});
const snap = (x: number, dirty = false): LayoutSnapshot => snapshot([dev(1, x)], new Set(), dirty);

describe("History", () => {
  it("round-trips undo and redo", () => {
    const h = new History();
    h.push(snap(1));
    expect(h.canUndo).toBe(true);
    const back = h.undo(snap(2));
    expect(back).toEqual(snap(1));
    expect(h.canRedo).toBe(true);
    expect(h.redo(snap(1))).toEqual(snap(2));
    expect(h.canUndo).toBe(true);
    expect(h.canRedo).toBe(false);
  });

  it("returns null when empty", () => {
    const h = new History();
    expect(h.undo(snap(1))).toBeNull();
    expect(h.redo(snap(1))).toBeNull();
  });

  it("clears redo on push", () => {
    const h = new History();
    h.push(snap(1));
    h.undo(snap(2));
    h.push(snap(3));
    expect(h.canRedo).toBe(false);
  });

  it("drops the oldest past the limit", () => {
    const h = new History();
    for (let i = 0; i < 60; i++) h.push(snap(i));
    let last: LayoutSnapshot | null = null;
    let n = 0;
    for (let s = h.undo(snap(100)); s; s = h.undo(snap(100))) {
      last = s;
      n++;
    }
    expect(n).toBe(50);
    expect(last).toEqual(snap(10));
  });

  it("ignores a push equal to the top", () => {
    const h = new History();
    expect(h.push(snap(1))).toBe(true);
    expect(h.push(snap(1, true))).toBe(false);
    h.undo(snap(2));
    expect(h.canUndo).toBe(false);
  });

  it("marks every entry dirty and clears", () => {
    const h = new History();
    h.push(snap(1));
    h.undo(snap(2));
    h.markAllDirty();
    expect(h.redo(snap(1))?.dirty).toBe(true);
    h.clear();
    expect(h.canUndo || h.canRedo).toBe(false);
  });
});

describe("applySnapshot", () => {
  it("restores position, parent and zone size", () => {
    const before = snapshot([zone(1, 10, 400, 300), dev(1, 20, 1), dev(2, 30)], new Set(["z-1"]), true);
    const now = [zone(1, 99, 800, 600), dev(1, 77), dev(2, 55, 1)];
    const out = applySnapshot(now, before);
    const z = out.find((n) => n.id === "z-1")!;
    expect(z.position.x).toBe(10);
    expect(z.style).toMatchObject({ width: 400, height: 300 });
    const d1 = out.find((n) => n.id === "n-1")!;
    expect(d1.parentId).toBe("z-1");
    expect(d1.position.x).toBe(20);
    const d2 = out.find((n) => n.id === "n-2")!;
    expect(d2.parentId).toBeUndefined();
    expect(d2.extent).toBeUndefined();
    expect(before.collapsed).toEqual(["z-1"]);
    expect(before.dirty).toBe(true);
  });

  it("keeps new nodes and ignores deleted ids", () => {
    const before = snapshot([dev(1, 20), dev(2, 30)], new Set(), false);
    const created = dev(3, 500);
    const out = applySnapshot([dev(1, 99), created], before);
    expect(out.map((n) => n.id)).toEqual(["n-1", "n-3"]);
    expect(out[1]).toBe(created);
    expect(out[0]!.position.x).toBe(20);
  });
});

describe("sameLayout", () => {
  it("compares layout, not the dirty flag", () => {
    expect(sameLayout(snap(1, true), snap(1, false))).toBe(true);
    expect(sameLayout(snap(1), snap(2))).toBe(false);
  });
});
