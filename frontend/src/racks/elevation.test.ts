import { describe, expect, it } from "vitest";
import { rack, unit } from "./fixtures";
import { canPlace, freeStarts, rows } from "./elevation";

describe("rows", () => {
  it("runs top-down from height_u to 1", () => {
    expect(rows(rack(), "front").map((r) => r.u)).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it("covers every U of a multi-U unit and marks only the top row as start", () => {
    const r = rows(rack([unit({ id: 7, position_u: 2, height_u: 3 })]), "front");
    expect(r.filter((x) => x.unit?.id === 7).map((x) => x.u)).toEqual([4, 3, 2]);
    expect(r.filter((x) => x.start).map((x) => x.u)).toEqual([4]);
    expect(r.find((x) => x.u === 1)?.unit).toBeUndefined();
  });

  it("keeps front and rear independent", () => {
    const rk = rack([unit({ id: 1, position_u: 1, face: "front" }), unit({ id: 2, position_u: 1, face: "rear" })]);
    expect(rows(rk, "front").find((x) => x.u === 1)?.unit?.id).toBe(1);
    expect(rows(rk, "rear").find((x) => x.u === 1)?.unit?.id).toBe(2);
    expect(rows(rack([unit({ face: "rear" })]), "front").every((x) => !x.unit)).toBe(true);
  });
});

describe("canPlace", () => {
  const rk = rack([unit({ id: 1, position_u: 3, height_u: 2 })]);
  it("checks bounds", () => {
    expect(canPlace(rk, "front", 1, 0)).toBe(false);
    expect(canPlace(rk, "front", 1, 1)).toBe(true);
    expect(canPlace(rk, "front", 2, 6)).toBe(false);
    expect(canPlace(rk, "front", 2, 5)).toBe(true);
    expect(canPlace(rk, "front", 0, 1)).toBe(false);
  });
  it("rejects overlap on the same face only", () => {
    expect(canPlace(rk, "front", 2, 2)).toBe(false);
    expect(canPlace(rk, "front", 1, 4)).toBe(false);
    expect(canPlace(rk, "front", 2, 1)).toBe(true);
    expect(canPlace(rk, "rear", 2, 3)).toBe(true);
  });
  it("ignores the unit being moved", () => {
    expect(canPlace(rk, "front", 2, 4)).toBe(false);
    expect(canPlace(rk, "front", 2, 4, 1)).toBe(true);
  });
});

describe("freeStarts", () => {
  it("lists bottom U positions where the height fits", () => {
    const rk = rack([unit({ position_u: 3, height_u: 2 })]);
    expect(freeStarts(rk, "front", 1)).toEqual([1, 2, 5, 6]);
    expect(freeStarts(rk, "front", 2)).toEqual([1, 5]);
    expect(freeStarts(rk, "rear", 6)).toEqual([1]);
    expect(freeStarts(rk, "front", 7)).toEqual([]);
  });
});
