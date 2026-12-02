import { describe, expect, it } from "vitest";
import {
  compareIp,
  conflictLabel,
  fieldOfError,
  relativeExpiry,
  utilLevel,
  utilPercent,
} from "./ipFormat";

describe("utilPercent", () => {
  it("rounds and clamps", () => {
    expect(utilPercent(0.4567)).toBe("46%");
    expect(utilPercent(0.005)).toBe("1%");
    expect(utilPercent(-1)).toBe("0%");
    expect(utilPercent(3)).toBe("100%");
    expect(utilPercent(Number.NaN)).toBe("0%");
  });
});

describe("utilLevel", () => {
  it("uses 0.8 and 0.95 thresholds", () => {
    expect(utilLevel(0.79)).toBe("ok");
    expect(utilLevel(0.8)).toBe("warn");
    expect(utilLevel(0.94)).toBe("warn");
    expect(utilLevel(0.95)).toBe("full");
    expect(utilLevel(1.5)).toBe("full");
  });
});

describe("compareIp", () => {
  it("compares IPv4 numerically", () => {
    expect(compareIp("10.0.0.9", "10.0.0.10")).toBeLessThan(0);
    expect(compareIp("10.0.1.0", "10.0.0.255")).toBeGreaterThan(0);
    expect(compareIp("10.0.0.1", "10.0.0.1")).toBe(0);
    expect(["10.0.0.10", "10.0.0.9", "10.0.0.2"].sort(compareIp)).toEqual([
      "10.0.0.2",
      "10.0.0.9",
      "10.0.0.10",
    ]);
  });
  it("falls back to string compare for IPv6", () => {
    expect(compareIp("fd00::1", "fd00::2")).toBeLessThan(0);
    expect(compareIp("fd00::2", "fd00::1")).toBeGreaterThan(0);
    expect(compareIp("fd00::1", "fd00::1")).toBe(0);
  });
});

describe("conflictLabel", () => {
  it("names every kind", () => {
    expect(conflictLabel("duplicate_node_ip")).toBe(
      "Two devices share this IP",
    );
    expect(conflictLabel("lease_mac_mismatch")).toBe(
      "Lease MAC differs from device",
    );
    expect(conflictLabel("lease_duplicate_ip")).toBe(
      "Several leases for one IP",
    );
  });
});

describe("relativeExpiry", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");
  it("handles static, past, hours and days", () => {
    expect(relativeExpiry(null, now)).toBe("static");
    expect(relativeExpiry("2026-01-01T11:00:00Z", now)).toBe("expired");
    expect(relativeExpiry("2026-01-01T12:30:00Z", now)).toBe("in 30 min");
    expect(relativeExpiry("2026-01-01T15:00:00Z", new Date(now))).toBe(
      "in 3 h",
    );
    expect(relativeExpiry("2026-01-03T12:00:00Z", now)).toBe("in 2 d");
  });
});

describe("fieldOfError", () => {
  const f = { dhcp_start: ["dhcp_start"], gateway: ["gateway"] };
  it("returns the first matching field or null", () => {
    expect(fieldOfError("Gateway is outside the subnet", f)).toBe("gateway");
    expect(fieldOfError("dhcp_start after dhcp_end", f)).toBe("dhcp_start");
    expect(fieldOfError("Something else", f)).toBeNull();
  });
});
