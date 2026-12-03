import { describe, expect, it } from "vitest";
import { ClockSkew } from "../src/clock.js";

describe("ClockSkew", () => {
  it("corrects now() and warns beyond 30 s", () => {
    let local = 1_700_000_000_000;
    const c = new ClockSkew(() => local);
    expect(c.skewWarning()).toBeNull();
    c.observe(new Date(local + 120_000).toISOString());
    expect(c.offsetMs).toBe(120_000);
    expect(c.now().getTime()).toBe(local + 120_000);
    expect(c.skewWarning()).toMatch(/behind/);
    local += 5000;
    expect(c.now().getTime()).toBe(local + 120_000);
  });
  it("uses the median of the last 5 and ignores bad values", () => {
    const c = new ClockSkew(() => 0);
    for (const s of [1, 2, 3, 100, 4, 5]) c.observe(new Date(s * 1000).toISOString());
    c.observe("garbage");
    c.observe("");
    expect(c.offsetMs).toBe(4000); // last 5: 2,3,100,4,5 -> median 4
  });
  it("reads a zone-less server time as UTC", () => {
    const c = new ClockSkew(() => Date.parse("2030-01-01T00:00:00Z"));
    c.observe("2030-01-01T00:01:00");
    expect(c.offsetMs).toBe(60_000);
  });
});
