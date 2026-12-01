import { afterEach, describe, expect, it, vi } from "vitest";
import { setSnapEnabled, snapDrag, snapEnabled, toRelative, type Box } from "./snapGuides";

const o = (id: string, x: number, y: number, w = 100, h = 60): Box => ({ id, x, y, w, h });
const opts = { grid: null, threshold: 6 };

describe("snapDrag", () => {
  it("snaps the left edge to another left edge with one x guide", () => {
    const r = snapDrag(o("m", 203, 500), [o("a", 200, 0)], opts);
    expect(r.x).toBe(200);
    expect(r.guides.filter((g) => g.axis === "x")).toHaveLength(1);
    expect(r.guides[0].pos).toBe(200);
  });
  it("snaps centre to centre", () => {
    const r = snapDrag(o("m", 222, 500, 60), [o("a", 200, 0, 100)], opts);
    expect(r.x).toBe(220);
    expect(r.guides[0].pos).toBe(250);
  });
  it("snaps right edge to left edge", () => {
    const r = snapDrag(o("m", 96, 500), [o("a", 200, 0)], opts);
    expect(r.x).toBe(100);
    expect(r.guides[0].pos).toBe(200);
  });
  it("rounds to the grid outside the threshold", () => {
    const r = snapDrag(o("m", 13, 29), [o("a", 400, 400)], { grid: 8, threshold: 6 });
    expect(r.x).toBe(16);
    expect(r.y).toBe(32);
    expect(r.guides).toEqual([]);
  });
  it("returns the input when no grid and no match", () => {
    const r = snapDrag(o("m", 13, 29), [o("a", 400, 400)], opts);
    expect(r).toEqual({ x: 13, y: 29, guides: [] });
  });
  it("lets a guide beat the grid", () => {
    const r = snapDrag(o("m", 203, 500), [o("a", 203 + 2, 0)], { grid: 8, threshold: 6 });
    expect(r.x).toBe(205);
  });
  it("picks the nearest of two candidates", () => {
    const r = snapDrag(o("m", 203, 500), [o("a", 208, 0), o("b", 201, 100)], opts);
    expect(r.x).toBe(201);
    expect(r.guides[0].pos).toBe(201);
  });
  it("snaps x and y independently", () => {
    const r = snapDrag(o("m", 203, 500), [o("a", 200, 900)], { grid: 8, threshold: 6 });
    expect(r.x).toBe(200);
    expect(r.y).toBe(504);
    expect(r.guides).toHaveLength(1);
  });
  it("spans both boxes", () => {
    const r = snapDrag(o("m", 203, 500, 100, 60), [o("a", 200, 0, 100, 60)], opts);
    expect(r.guides[0]).toEqual({ axis: "x", pos: 200, from: 0, to: 560 });
    const h = snapDrag(o("m", 500, 303, 100, 60), [o("a", 0, 300, 100, 60)], opts);
    expect(h.guides[0]).toEqual({ axis: "y", pos: 300, from: 0, to: 600 });
  });
  it("ignores itself", () => {
    const r = snapDrag(o("m", 203, 5), [o("m", 200, 0)], opts);
    expect(r.guides).toEqual([]);
  });
});

describe("toRelative", () => {
  it("subtracts the parent position", () => {
    expect(toRelative({ x: 320, y: 200 }, { x: 300, y: 150 })).toEqual({ x: 20, y: 50 });
    expect(toRelative({ x: 5, y: 6 }, null)).toEqual({ x: 5, y: 6 });
  });
});

describe("snap preference", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });
  it("defaults on and persists", () => {
    expect(snapEnabled()).toBe(true);
    setSnapEnabled(false);
    expect(localStorage.getItem("gridhaven.snap")).toBe("0");
    expect(snapEnabled()).toBe(false);
    setSnapEnabled(true);
    expect(localStorage.getItem("gridhaven.snap")).toBe("1");
  });
  it("falls back to true when storage is unreadable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(snapEnabled()).toBe(true);
  });
});
