import { beforeEach, describe, expect, it } from "vitest";
import type { CanvasDetail } from "../api/types";
import { agentCounts, autoCollapseZoneIds, readAutoCollapsed, writeAutoCollapsed } from "./agentZones";

function mk(zoneAgents: Record<number, number>, nullAgents = 0): CanvasDetail {
  const nodes: unknown[] = [];
  let id = 1;
  for (const [z, n] of Object.entries(zoneAgents)) {
    for (let i = 0; i < n; i++) nodes.push({ id: id++, zone_id: Number(z), meta: { agent: true } });
  }
  for (let i = 0; i < nullAgents; i++) nodes.push({ id: id++, zone_id: null, meta: { agent: true } });
  const zones = Object.keys(zoneAgents).map((z) => ({ id: Number(z) }));
  return { zones, nodes } as unknown as CanvasDetail;
}

describe("agentCounts", () => {
  it("is undefined with no agents", () => {
    expect(agentCounts([])).toBeUndefined();
    expect(agentCounts([{ status: "ok" }])).toBeUndefined();
  });
  it("counts ok/down/unknown and ignores non-agents", () => {
    const a = (status?: "ok" | "down" | "unknown" | "warn") => ({ agent: true, status });
    expect(
      agentCounts([a("ok"), a("ok"), a("ok"), a("down"), a("unknown"), { status: "ok" }]),
    ).toEqual({ total: 5, online: 3, offline: 1 });
    expect(agentCounts([a("warn"), a(undefined)])).toEqual({ total: 2, online: 0, offline: 0 });
  });
});

describe("autoCollapseZoneIds", () => {
  it("includes more than 12, excludes exactly 12", () => {
    expect(autoCollapseZoneIds(mk({ 1: 13 }), new Set())).toEqual([1]);
    expect(autoCollapseZoneIds(mk({ 1: 12 }), new Set())).toEqual([]);
  });
  it("skips seen zones", () => {
    expect(autoCollapseZoneIds(mk({ 1: 13 }), new Set([1]))).toEqual([]);
  });
  it("does not mix zones or count null zone_id", () => {
    expect(autoCollapseZoneIds(mk({ 1: 7, 2: 7 }, 5), new Set())).toEqual([]);
  });
});

describe("auto-collapsed storage", () => {
  beforeEach(() => localStorage.clear());
  it("is empty for missing or invalid data", () => {
    expect(readAutoCollapsed(1).size).toBe(0);
    localStorage.setItem("gridhaven.autoCollapsed.1", "{nope");
    expect(readAutoCollapsed(1).size).toBe(0);
  });
  it("round-trips", () => {
    writeAutoCollapsed(2, new Set([3, 4]));
    expect([...readAutoCollapsed(2)]).toEqual([3, 4]);
  });
});
