import { describe, expect, it } from "vitest";
import { labelSize, placeLabels } from "./edgeLabels";

const L = (id: string, x = 100, y = 100) => ({ id, x, y, w: 60, h: 20 });

describe("placeLabels", () => {
  it("keeps the midpoint when free", () => {
    expect(placeLabels([L("a")], []).get("a")).toEqual({ x: 100, y: 100 });
  });
  it("shifts when the midpoint hits a node", () => {
    const p = placeLabels([L("a")], [{ x: 60, y: 90, w: 80, h: 20 }]).get("a");
    expect(p).not.toBeNull();
    expect(p!.y).not.toBe(100);
  });
  it("separates labels sharing a midpoint", () => {
    const m = placeLabels([L("a"), L("b")], []);
    const a = m.get("a")!;
    const b = m.get("b")!;
    expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(20);
  });
  it("returns null when boxed in", () => {
    expect(placeLabels([L("a")], [{ x: 0, y: -200, w: 300, h: 600 }]).get("a")).toBeNull();
  });
  it("is deterministic regardless of input order", () => {
    const a = placeLabels([L("b"), L("a")], []);
    const b = placeLabels([L("a"), L("b")], []);
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });
});

describe("labelSize", () => {
  it("adds padding, glyph and text", () => {
    expect(labelSize("", "")).toEqual({ w: 28, h: 20 });
    expect(labelSize("", "1G")).toEqual({ w: 28 + 4 + 14, h: 20 });
    expect(labelSize("uplink", "10G")).toEqual({ w: 28 + 4 + 42 + 4 + 21, h: 20 });
  });
  it("caps at 160", () => {
    expect(labelSize("x".repeat(40), "10G").w).toBe(160);
  });
});
