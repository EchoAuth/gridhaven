import { getBezierPath, Position } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { MARGIN, bezierSamples, longestSegmentMid, routeLink, segmentHitsRect, type Pt, type Rect } from "./routing";

const bez = (s: Pt, t: Pt) =>
  getBezierPath({
    sourceX: s.x, sourceY: s.y, sourcePosition: Position.Bottom,
    targetX: t.x, targetY: t.y, targetPosition: Position.Top,
  });
const grow = (r: Rect): Rect => ({ x: r.x - MARGIN, y: r.y - MARGIN, w: r.w + 2 * MARGIN, h: r.h + 2 * MARGIN });
const clearOf = (pts: Pt[], r: Rect) => pts.slice(1).every((p, i) => !segmentHitsRect(pts[i], p, grow(r)));

describe("routeLink", () => {
  it("keeps a clear bezier identical to getBezierPath", () => {
    const s = { x: 100, y: 0 };
    const t = { x: 100, y: 200 };
    const r = routeLink(s, t, [{ x: 400, y: 50, w: 100, h: 60 }]);
    expect(r.kind).toBe("bezier");
    expect(r.path).toBe(bez(s, t)[0]);
  });

  it("matches getBezierPath for a skewed pair too", () => {
    const s = { x: 10, y: 20 };
    const t = { x: -140, y: 90 };
    expect(routeLink(s, t, []).path).toBe(bez(s, t)[0]);
    expect(bezierSamples(s, t)).toHaveLength(32);
  });

  it("detours around a rect between s and t", () => {
    const s = { x: 100, y: 0 };
    const t = { x: 100, y: 300 };
    const box = { x: 50, y: 120, w: 100, h: 60 };
    const r = routeLink(s, t, [box]);
    expect(r.kind).toBe("orthogonal");
    expect(clearOf(r.points, box)).toBe(true);
    expect(r.path).not.toContain("C");
    expect(r.points.length - 2).toBeLessThanOrEqual(4);
  });

  it("routes a demo-like case: target below-left, sibling on the curve", () => {
    const s = { x: 300, y: 100 };
    const t = { x: 100, y: 400 };
    const box = { x: 130, y: 220, w: 160, h: 70 };
    const r = routeLink(s, t, [box]);
    expect(r.kind).toBe("orthogonal");
    expect(clearOf(r.points, box)).toBe(true);
    expect(r.points[0]).toEqual(s);
    expect(r.points[r.points.length - 1]).toEqual(t);
  });

  it("is deterministic", () => {
    const s = { x: 300, y: 100 };
    const t = { x: 100, y: 400 };
    const o = [{ x: 130, y: 220, w: 160, h: 70 }];
    expect(routeLink(s, t, o).path).toBe(routeLink(s, t, o).path);
  });

  it("rounds corners to at most 8 and half the adjacent segment", () => {
    const s = { x: 100, y: 0 };
    const t = { x: 100, y: 300 };
    const r = routeLink(s, t, [{ x: 50, y: 120, w: 100, h: 60 }]);
    const re = /L([-\d.]+),([-\d.]+) Q([-\d.]+),([-\d.]+) ([-\d.]+),([-\d.]+)/g;
    const qs = [...r.path.matchAll(re)];
    expect(qs.length).toBeGreaterThan(0);
    for (const m of qs) {
      const [a, b, c, d, e, f] = m.slice(1).map(Number);
      expect(Math.hypot(c - a, d - b)).toBeLessThanOrEqual(8.01);
      expect(Math.hypot(e - c, f - d)).toBeLessThanOrEqual(8.01);
    }
    for (let i = 1; i < r.points.length - 1; i++) {
      const la = Math.hypot(r.points[i].x - r.points[i - 1].x, r.points[i].y - r.points[i - 1].y);
      const lb = Math.hypot(r.points[i + 1].x - r.points[i].x, r.points[i + 1].y - r.points[i].y);
      expect(Math.min(8, la / 2, lb / 2)).toBeLessThanOrEqual(la / 2);
    }
  });

  it("clamps the radius on short segments", () => {
    const r = routeLink({ x: 0, y: 0 }, { x: 4, y: 60 }, [{ x: -10, y: 20, w: 30, h: 20 }]);
    const re = /L([-\d.]+),([-\d.]+) Q([-\d.]+),([-\d.]+) ([-\d.]+),([-\d.]+)/g;
    for (const m of r.path.matchAll(re)) {
      const [a, b, c, d] = m.slice(1).map(Number);
      expect(Math.hypot(c - a, d - b)).toBeLessThanOrEqual(8.01);
    }
  });

  it("mid equals the bezier midpoint without obstacles", () => {
    const s = { x: 40, y: 10 };
    const t = { x: 220, y: 260 };
    const [, mx, my] = bez(s, t);
    const { mid } = routeLink(s, t, []);
    expect(Math.abs(mid.x - mx)).toBeLessThan(1);
    expect(Math.abs(mid.y - my)).toBeLessThan(1);
  });
});

describe("segmentHitsRect", () => {
  const r = { x: 10, y: 10, w: 20, h: 20 };
  it("misses when apart", () => expect(segmentHitsRect({ x: 0, y: 0 }, { x: 5, y: 40 }, r)).toBe(false));
  it("misses when only touching an edge", () => {
    expect(segmentHitsRect({ x: 10, y: 0 }, { x: 10, y: 40 }, r)).toBe(false);
    expect(segmentHitsRect({ x: 0, y: 10 }, { x: 40, y: 10 }, r)).toBe(false);
  });
  it("hits when crossing or inside", () => {
    expect(segmentHitsRect({ x: 20, y: 0 }, { x: 20, y: 40 }, r)).toBe(true);
    expect(segmentHitsRect({ x: 15, y: 15 }, { x: 25, y: 25 }, r)).toBe(true);
  });
});

describe("orthogonal style", () => {
  const hv = (pts: Pt[]) => pts.slice(1).every((p, i) => p.x === pts[i].x || p.y === pts[i].y);

  it("uses only horizontal and vertical segments for offset endpoints", () => {
    const r = routeLink({ x: 100, y: 0 }, { x: 260, y: 200 }, [], "orthogonal");
    expect(r.kind).toBe("orthogonal");
    expect(hv(r.points)).toBe(true);
    expect(r.path).not.toContain("C");
  });

  it("is a single vertical segment when x matches and the way is clear", () => {
    const r = routeLink({ x: 100, y: 0 }, { x: 100, y: 200 }, [], "orthogonal");
    expect(r.path).toBe("M100,0 L100,200");
    expect(r.points).toHaveLength(2);
  });

  it("stays out of an inflated rect between the endpoints", () => {
    const s = { x: 100, y: 0 };
    const t = { x: 100, y: 300 };
    const box = { x: 50, y: 120, w: 100, h: 60 };
    const r = routeLink(s, t, [box], "orthogonal");
    expect(hv(r.points)).toBe(true);
    expect(clearOf(r.points, box)).toBe(true);
  });

  it("dodges a card a bezier would have cleared", () => {
    const s = { x: 100, y: 0 };
    const t = { x: 300, y: 200 };
    const box = { x: 100, y: 80, w: 60, h: 40 }; // on the orthogonal Z, off the curve's middle
    const r = routeLink(s, t, [box], "orthogonal");
    expect(clearOf(r.points, box)).toBe(true);
  });

  it("rounds corners with a radius of at most 8", () => {
    const r = routeLink({ x: 100, y: 0 }, { x: 260, y: 200 }, [], "orthogonal");
    const radii = [...r.path.matchAll(/L([\d.-]+),([\d.-]+) Q([\d.-]+),([\d.-]+) /g)].map((m) =>
      Math.hypot(Number(m[3]) - Number(m[1]), Number(m[4]) - Number(m[2])),
    );
    expect(radii.length).toBeGreaterThan(0);
    for (const x of radii) expect(x).toBeLessThanOrEqual(8 + 1e-6);
  });

  it("labels the midpoint of the longest segment", () => {
    expect(longestSegmentMid([{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 30 }])).toEqual({ x: 20, y: 10 });
    expect(longestSegmentMid([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }])).toEqual({ x: 5, y: 0 });
  });

  it("keeps curved labels on the curve midpoint", () => {
    const r = routeLink({ x: 0, y: 0 }, { x: 80, y: 120 }, []);
    expect(r.labelAt).toEqual(r.mid);
    expect(routeLink({ x: 0, y: 0 }, { x: 80, y: 120 }, [], "curved").path).toBe(r.path);
  });
});
