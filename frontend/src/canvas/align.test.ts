import { describe, expect, it } from "vitest";
import { alignBoxes, distributeBoxes, fitZone, type Placement } from "./align";
import type { Box } from "./snapGuides";

const box = (id: string, x: number, y: number, w = 100, h = 50): Box => ({ id, x, y, w, h });
const three = [box("a", 10, 0, 100, 50), box("b", 200, 100, 60, 50), box("c", 400, 300, 120, 50)];

function overlaps(boxes: Box[], p: Placement, gap = 16): boolean {
  const m = boxes.map((b) => ({ ...b, ...p[b.id]! }));
  return m.some((a, i) =>
    m.slice(i + 1).some(
      (b) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap,
    ),
  );
}

describe("alignBoxes", () => {
  it("left", () => {
    const p = alignBoxes(three, "left", [])!;
    expect(Object.values(p).map((v) => v.x)).toEqual([10, 10, 10]);
  });
  it("center", () => {
    const p = alignBoxes(three, "center", [])!;
    // bbox 10..520 -> centre 265
    expect(p.a!.x + 50).toBe(265);
    expect(p.b!.x + 30).toBe(265);
    expect(p.c!.x + 60).toBe(265);
  });
  it("right", () => {
    const p = alignBoxes(three, "right", [])!;
    expect(p.a!.x + 100).toBe(520);
    expect(p.b!.x + 60).toBe(520);
    expect(p.c!.x + 120).toBe(520);
  });
  it("top", () => {
    const p = alignBoxes(three, "top", [])!;
    expect(Object.values(p).map((v) => v.y)).toEqual([0, 0, 0]);
  });
  it("middle", () => {
    const p = alignBoxes(three, "middle", [])!;
    // bbox 0..350 -> centre 175
    for (const id of ["a", "b", "c"]) expect(p[id]!.y + 25).toBe(175);
  });
  it("bottom", () => {
    const p = alignBoxes(three, "bottom", [])!;
    for (const id of ["a", "b", "c"]) expect(p[id]!.y + 50).toBe(350);
  });

  it("keeps stacked boxes apart when aligning left", () => {
    const s = [box("a", 0, 0), box("b", 50, 0), box("c", 120, 10)];
    const p = alignBoxes(s, "left", [])!;
    expect(overlaps(s, p)).toBe(false);
    expect(Object.values(p).every((v) => v.x === 0)).toBe(true);
  });

  it("clears an obstacle in the way", () => {
    const s = [box("a", 0, 0), box("b", 300, 0)];
    const wall = box("o", 0, 66, 100, 100);
    const p = alignBoxes(s, "left", [wall])!;
    for (const id of ["a", "b"]) {
      const m = { ...s.find((b) => b.id === id)!, ...p[id]! };
      const hit =
        m.x < wall.x + wall.w + 16 && wall.x < m.x + m.w + 16 && m.y < wall.y + wall.h + 16 && wall.y < m.y + m.h + 16;
      expect(hit).toBe(false);
    }
  });

  it("returns null when it cannot clear", () => {
    const s = [box("a", 0, 0), box("b", 300, 0)];
    const wall = Array.from({ length: 60 }, (_, i) => box(`o${i}`, 0, i * 66, 100, 50));
    expect(alignBoxes(s, "left", wall)).toBeNull();
  });

  it("rounds to whole pixels, or to the grid", () => {
    const s = [box("a", 3.4, 0, 101), box("b", 207.6, 100, 61)];
    const p = alignBoxes(s, "center", [])!;
    for (const v of Object.values(p)) {
      expect(Number.isInteger(v.x)).toBe(true);
    }
    const g = alignBoxes(s, "center", [], 8)!;
    for (const v of Object.values(g)) {
      expect(v.x % 8).toBe(0);
      expect(v.y % 8).toBe(0);
    }
  });
});

describe("distributeBoxes", () => {
  it("horizontal gives equal gaps and keeps the ends", () => {
    const s = [box("a", 0, 0), box("b", 110, 0), box("c", 500, 0)];
    const p = distributeBoxes(s, "horizontal", [])!;
    expect(p.a!.x).toBe(0);
    expect(p.c!.x).toBe(500);
    const g1 = p.b!.x - (p.a!.x + 100);
    const g2 = p.c!.x - (p.b!.x + 100);
    expect(Math.abs(g1 - g2)).toBeLessThanOrEqual(1);
  });
  it("vertical gives equal gaps", () => {
    const s = [box("a", 0, 0), box("b", 0, 60, 100, 80), box("c", 0, 400, 100, 30)];
    const p = distributeBoxes(s, "vertical", [])!;
    expect(p.a!.y).toBe(0);
    expect(p.c!.y).toBe(400);
    const g1 = p.b!.y - 50;
    const g2 = 400 - (p.b!.y + 80);
    expect(Math.abs(g1 - g2)).toBeLessThanOrEqual(1);
  });
  it("falls back to 16 px gaps without room", () => {
    const s = [box("a", 0, 0), box("b", 20, 0), box("c", 150, 0)];
    const p = distributeBoxes(s, "horizontal", [])!;
    expect(p.a!.x).toBe(0);
    expect(p.b!.x).toBe(116);
    expect(p.c!.x).toBe(232);
  });
  it("changes nothing with fewer than 3 boxes", () => {
    const s = [box("a", 0, 0), box("b", 300, 40)];
    expect(distributeBoxes(s, "horizontal", [])).toEqual({ a: { x: 0, y: 0 }, b: { x: 300, y: 40 } });
  });
});

describe("fitZone", () => {
  const zone = box("z", 0, 0, 400, 300);
  it("returns null when the children fit", () => {
    expect(fitZone(zone, [box("a", 20, 20, 100, 50)])).toBeNull();
  });
  it("grows only the sides that need it, with padding", () => {
    expect(fitZone(zone, [box("a", 350, 20, 100, 50)])).toEqual({ w: 474, h: 300 });
    expect(fitZone(zone, [box("a", 20, 260, 100, 50)], 10)).toEqual({ w: 400, h: 320 });
  });
});
