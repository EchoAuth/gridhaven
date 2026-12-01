import { describe, expect, it } from "vitest";
import { formatAgo } from "./relativeTime";

const NOW = Date.parse("2026-01-10T12:00:00Z");
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();

describe("formatAgo", () => {
  it("says never for null, empty and unparseable values", () => {
    expect(formatAgo(null, NOW)).toBe("never");
    expect(formatAgo(undefined, NOW)).toBe("never");
    expect(formatAgo("", NOW)).toBe("never");
    expect(formatAgo("not a date", NOW)).toBe("never");
  });

  it("formats seconds, minutes, hours and days", () => {
    expect(formatAgo(ago(12), NOW)).toBe("12s ago");
    expect(formatAgo(ago(59), NOW)).toBe("59s ago");
    expect(formatAgo(ago(240), NOW)).toBe("4m ago");
    expect(formatAgo(ago(3 * 3600 + 5), NOW)).toBe("3h ago");
    expect(formatAgo(ago(2 * 86400 + 99), NOW)).toBe("2d ago");
  });

  it("clamps a time in the future to 0s", () => {
    expect(formatAgo(ago(-30), NOW)).toBe("0s ago");
  });
});
