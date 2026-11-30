import { describe, expect, it } from "vitest";
import { formatAbsolute, formatRelative, formatUptime } from "./format";

describe("formatUptime", () => {
  it("formats each range", () => {
    expect(formatUptime(0)).toBe("0s");
    expect(formatUptime(45)).toBe("45s");
    expect(formatUptime(59)).toBe("59s");
    expect(formatUptime(125)).toBe("2m 05s");
    expect(formatUptime(3600 + 300)).toBe("1h 05m");
    expect(formatUptime(2 * 3600 + 300)).toBe("2h 05m");
    expect(formatUptime(3 * 86400 + 4 * 3600)).toBe("3d 4h");
  });
  it("clamps bad input", () => {
    expect(formatUptime(-5)).toBe("0s");
    expect(formatUptime(Number.NaN)).toBe("0s");
  });
});

describe("dates", () => {
  const now = new Date("2026-11-30T12:00:00Z").getTime();
  it("formats relative", () => {
    expect(formatRelative("2026-11-30T11:59:50Z", now)).toBe("just now");
    expect(formatRelative("2026-11-30T11:55:00Z", now)).toBe("5m ago");
    expect(formatRelative("2026-11-30T09:00:00Z", now)).toBe("3h ago");
    expect(formatRelative("2026-11-27T12:00:00Z", now)).toBe("3d ago");
    expect(formatRelative("nope", now)).toBe("nope");
  });
  it("formats absolute", () => {
    expect(formatAbsolute("2026-11-30T12:00:00")).toBe("2026-11-30 12:00");
  });
});
