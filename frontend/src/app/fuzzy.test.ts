import { describe, expect, it } from "vitest";
import { fuzzyScore, rank } from "./fuzzy";

describe("fuzzyScore", () => {
  it("returns null for no match", () => {
    expect(fuzzyScore("xyz", "Open canvas")).toBeNull();
    expect(fuzzyScore("ba", "ab")).toBeNull();
  });

  it("is case-insensitive", () => {
    expect(fuzzyScore("CANVAS", "open canvas")).not.toBeNull();
  });

  it("matches subsequences", () => {
    expect(fuzzyScore("ocv", "Open canvas")).not.toBeNull();
  });

  it("scores contiguous and word-start higher", () => {
    const contiguous = fuzzyScore("can", "Open canvas") ?? 0;
    const scattered = fuzzyScore("can", "Clean the network") ?? 0;
    expect(contiguous).toBeGreaterThan(scattered);
    const wordStart = fuzzyScore("set", "Go to settings") ?? 0;
    const inside = fuzzyScore("set", "Reset") ?? 0;
    expect(wordStart).toBeGreaterThan(inside);
  });
});

describe("rank", () => {
  it("orders by score and drops misses", () => {
    const items = ["Toggle theme", "Navigate to Settings", "Add device", "Settings"];
    expect(rank("set", items, (s) => s)).toEqual(["Settings", "Navigate to Settings"]);
  });

  it("returns everything for an empty query", () => {
    expect(rank("", ["a", "b"], (s) => s)).toEqual(["a", "b"]);
  });
});
