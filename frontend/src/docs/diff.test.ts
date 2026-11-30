import { describe, expect, it } from "vitest";
import { lineDiff } from "./diff";

const kinds = (d: ReturnType<typeof lineDiff>) => d.map((l) => l.kind);

describe("lineDiff", () => {
  it("marks identical input as all same with both line numbers", () => {
    const d = lineDiff("a\nb", "a\nb");
    expect(kinds(d)).toEqual(["same", "same"]);
    expect(d[1]).toEqual({ kind: "same", text: "b", aLine: 2, bLine: 2 });
  });

  it("reports pure additions", () => {
    const d = lineDiff("a", "a\nb\nc");
    expect(kinds(d)).toEqual(["same", "add", "add"]);
    expect(d[2]).toEqual({ kind: "add", text: "c", bLine: 3 });
  });

  it("reports pure deletions", () => {
    const d = lineDiff("a\nb\nc", "a");
    expect(kinds(d)).toEqual(["same", "del", "del"]);
    expect(d[1]).toEqual({ kind: "del", text: "b", aLine: 2 });
  });

  it("handles a mixed edit", () => {
    const d = lineDiff("a\nb\nc\nd", "a\nB\nc\nd\ne");
    expect(kinds(d)).toEqual(["same", "del", "add", "same", "same", "add"]);
    expect(d[1].text).toBe("b");
    expect(d[2]).toMatchObject({ text: "B", bLine: 2 });
  });

  it("handles empty strings", () => {
    expect(lineDiff("", "")).toEqual([]);
    expect(kinds(lineDiff("", "x"))).toEqual(["add"]);
    expect(kinds(lineDiff("x", ""))).toEqual(["del"]);
  });

  it("ignores one trailing newline but keeps interior blank lines", () => {
    expect(kinds(lineDiff("a\n", "a"))).toEqual(["same"]);
    expect(kinds(lineDiff("a\n\nb\n", "a\n\nb"))).toEqual([
      "same",
      "same",
      "same",
    ]);
    expect(kinds(lineDiff("a", "a\n\n"))).toEqual(["same", "add"]);
  });
});
