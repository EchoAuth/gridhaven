import { describe, expect, it } from "vitest";
import { parseUnifiedDiff, severityLabel, severityTone, sideBySide } from "./logFormat";

describe("severity", () => {
  const expected = [
    ["Emergency", "down"],
    ["Alert", "down"],
    ["Critical", "down"],
    ["Error", "down"],
    ["Warning", "warning"],
    ["Notice", "muted"],
    ["Info", "muted"],
    ["Debug", "muted"],
  ];
  it.each(expected.map((e, i) => [i, ...e]))("severity %i", (s, label, tone) => {
    expect(severityLabel(s as number)).toBe(label);
    expect(severityTone(s as number)).toBe(tone);
  });
});

const DIFF = [
  "--- a",
  "+++ b",
  "@@ -1,4 +1,4 @@",
  " hostname r1",
  "-ntp 10.0.0.1",
  "+ntp 10.0.0.2",
  " end",
  "@@ -10,2 +10,3 @@",
  " x",
  "+y",
  " z",
  "",
].join("\n");

describe("parseUnifiedDiff", () => {
  it("skips headers and numbers lines", () => {
    const rows = parseUnifiedDiff(DIFF);
    expect(rows.map((r) => r.kind)).toEqual([
      "hunk", "context", "del", "add", "context", "hunk", "context", "add", "context",
    ]);
    expect(rows[1]).toMatchObject({ oldNo: 1, newNo: 1, text: "hostname r1" });
    expect(rows[2]).toMatchObject({ oldNo: 2, newNo: null, text: "ntp 10.0.0.1" });
    expect(rows[3]).toMatchObject({ oldNo: null, newNo: 2, text: "ntp 10.0.0.2" });
    expect(rows[4]).toMatchObject({ oldNo: 3, newNo: 3 });
    expect(rows[7]).toMatchObject({ oldNo: null, newNo: 11, text: "y" });
    expect(rows[8]).toMatchObject({ oldNo: 11, newNo: 12 });
  });
});

describe("sideBySide", () => {
  it("pairs uneven del and add blocks", () => {
    const rows = parseUnifiedDiff(
      ["@@ -1,4 +1,3 @@", " a", "-b1", "-b2", "-b3", "+c1", "+c2", " d", "+e"].join("\n"),
    );
    const pairs = sideBySide(rows);
    expect(pairs.map((p) => [p.left?.text ?? null, p.right?.text ?? null])).toEqual([
      ["@@ -1,4 +1,3 @@", "@@ -1,4 +1,3 @@"],
      ["a", "a"],
      ["b1", "c1"],
      ["b2", "c2"],
      ["b3", null],
      ["d", "d"],
      [null, "e"],
    ]);
  });
});
