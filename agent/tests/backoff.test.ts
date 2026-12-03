import { describe, expect, it } from "vitest";
import { nextDelayMs, retryAfterMs } from "../src/backoff.js";

describe("nextDelayMs", () => {
  it("grows then caps at 300 s", () => {
    const rand = () => 1;
    const d = [0, 1, 2, 3, 4, 5, 6, 7, 10].map((a) => nextDelayMs(a, { rand }));
    expect(d.slice(0, 4)).toEqual([5000, 10000, 20000, 40000]);
    expect(d.at(-1)).toBe(300_000);
    expect(d[6]).toBe(300_000);
  });
  it("applies full jitter with a 1 s floor", () => {
    expect(nextDelayMs(2, { rand: () => 0.5 })).toBe(10_000);
    expect(nextDelayMs(0, { rand: () => 0 })).toBe(1000);
  });
});

describe("retryAfterMs", () => {
  const now = Date.parse("2030-01-01T00:00:00Z");
  it("reads seconds and HTTP dates", () => {
    expect(retryAfterMs("7", now)).toBe(7000);
    expect(retryAfterMs("Tue, 01 Jan 2030 00:00:30 GMT", now)).toBe(30_000);
  });
  it("caps at 3600 s and ignores junk", () => {
    expect(retryAfterMs("999999", now)).toBe(3_600_000);
    expect(retryAfterMs("Mon, 01 Jan 2029 00:00:00 GMT", now)).toBe(0);
    expect(retryAfterMs("soon", now)).toBeNull();
    expect(retryAfterMs(undefined, now)).toBeNull();
  });
});
