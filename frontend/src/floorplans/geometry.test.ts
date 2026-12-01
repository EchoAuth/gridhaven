import { describe, expect, it } from "vitest";
import { nudge, toFraction, toPercent, unpinned } from "./geometry";

const rect = { left: 100, top: 50, width: 400, height: 200 };

describe("toFraction", () => {
  it("maps a point inside the rect and rounds to 4 decimals", () => {
    expect(toFraction(200, 100, rect)).toEqual({ x: 0.25, y: 0.25 });
    expect(toFraction(1, 2, { left: 0, top: 0, width: 3, height: 3 })).toEqual({ x: 0.3333, y: 0.6667 });
  });
  it("clamps to 0..1", () => {
    expect(toFraction(0, 0, rect)).toEqual({ x: 0, y: 0 });
    expect(toFraction(900, 900, rect)).toEqual({ x: 1, y: 1 });
  });
  it("handles an empty rect", () => {
    expect(toFraction(5, 5, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe("toPercent", () => {
  it("formats percentages", () => {
    expect(toPercent({ x: 0.25, y: 0.5 })).toEqual({ left: "25%", top: "50%" });
    expect(toPercent({ x: 0.3333, y: 1 })).toEqual({ left: "33.33%", top: "100%" });
  });
});

describe("nudge", () => {
  it("moves by the step without float noise", () => {
    expect(nudge({ x: 0.5, y: 0.5 }, 1, 0)).toEqual({ x: 0.51, y: 0.5 });
    expect(nudge({ x: 0.5, y: 0.5 }, 0, -1, 0.05)).toEqual({ x: 0.5, y: 0.45 });
  });
  it("clamps to 0..1", () => {
    expect(nudge({ x: 0.995, y: 0.002 }, 1, -1)).toEqual({ x: 1, y: 0 });
  });
});

describe("unpinned", () => {
  it("filters nodes and racks that already have a pin", () => {
    const out = unpinned(
      [{ id: 1 }, { id: 2 }, { id: 3 }],
      [{ id: 1 }, { id: 2 }],
      [
        { node_id: 2, rack_id: null },
        { node_id: null, rack_id: 1 },
      ],
    );
    expect(out.nodes.map((n) => n.id)).toEqual([1, 3]);
    expect(out.racks.map((r) => r.id)).toEqual([2]);
  });
  it("keeps everything when there are no pins", () => {
    expect(unpinned([{ id: 1 }], [{ id: 1 }], [])).toEqual({ nodes: [{ id: 1 }], racks: [{ id: 1 }] });
  });
});
