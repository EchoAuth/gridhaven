import { describe, expect, it } from "vitest";
import type { DeviceModel, DeviceModelBody } from "../api/types";
import { expandModel, parsePoe, validateModel } from "./expand";

// Body of the built-in mikrotik-crs326-24g-2s, as `GET /api/models/<slug>/yaml` exports it.
const crs: DeviceModelBody = {
  slug: "mikrotik-crs326-24g-2s",
  vendor: "MikroTik",
  name: "CRS326-24G-2S+RM",
  kind: "switch",
  height_u: 1,
  groups: [
    { id: "lan", type: "rj45", count: 24, start: 1, rows: 2, numbering: "odd_top", speed_mbps: 1000, poe: "" },
    { id: "sfp-plus", type: "sfp_plus", count: 2, start: 25, rows: 1, numbering: "sequential", speed_mbps: 10000, poe: "" },
    { id: "console", type: "console", count: 1, start: 1, rows: 1, numbering: "sequential", speed_mbps: null, poe: "" },
  ],
};

const ok = (b: DeviceModelBody) => {
  const r = expandModel(b);
  if ("errors" in r) throw new Error(r.errors.join("; "));
  return r as DeviceModel;
};
const errors = (b: DeviceModelBody) => {
  const r = expandModel(b);
  if (!("errors" in r)) throw new Error("expected errors");
  return r.errors;
};
const pos = (m: DeviceModel, group: string, number: number) => {
  const p = m.ports.find((x) => x.group === group && x.number === number)!;
  return [p.row, p.col];
};
const withGroup = (over: Record<string, unknown>, extra: Partial<DeviceModelBody> = {}): DeviceModelBody => ({
  ...crs,
  ...extra,
  groups: [{ id: "lan", type: "rj45", count: 8, ...over }],
});

describe("expandModel", () => {
  it("matches the backend positions for the CRS326 (odd_top over two rows)", () => {
    const m = ok(crs);
    expect(m.port_count).toBe(27);
    expect(m.ports).toHaveLength(27);
    expect(m.builtin).toBe(false);
    expect([1, 2, 3, 4].map((n) => pos(m, "lan", n))).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]);
    expect(pos(m, "lan", 23)).toEqual([0, 11]);
    expect(pos(m, "lan", 24)).toEqual([1, 11]);
    expect(pos(m, "sfp-plus", 25)).toEqual([0, 0]);
    expect(pos(m, "sfp-plus", 26)).toEqual([0, 1]);
    expect(pos(m, "console", 1)).toEqual([0, 0]);
    expect(m.ports[0]).toMatchObject({ label: "1", type: "rj45", speed_mbps: 1000, poe: false });
  });

  it("places sequential ports along rows", () => {
    const m = ok(withGroup({ rows: 2, count: 8 }));
    expect([1, 4, 5, 8].map((n) => pos(m, "lan", n))).toEqual([
      [0, 0],
      [0, 3],
      [1, 0],
      [1, 3],
    ]);
  });

  it("fills the defaults the backend fills", () => {
    const m = ok(withGroup({}));
    expect(m.groups[0]).toMatchObject({ start: 1, rows: 1, numbering: "sequential", speed_mbps: null, poe: "" });
  });

  it("marks PoE ports from the ranges", () => {
    const m = ok(withGroup({ poe: "1-2, 7" }));
    expect(m.ports.filter((p) => p.poe).map((p) => p.number)).toEqual([1, 2, 7]);
  });

  it("rejects a bad slug", () => {
    expect(errors({ ...crs, slug: "Bad Slug" })[0]).toMatch(/slug must match/);
    expect(errors({ ...crs, slug: "a" })[0]).toMatch(/slug must match/);
  });

  it("rejects duplicate group ids", () => {
    const e = errors({ ...crs, groups: [crs.groups[0], { ...crs.groups[1], id: "lan" }] });
    expect(e.some((m) => m.includes("duplicate group id 'lan'"))).toBe(true);
  });

  it("rejects totals outside 1..96", () => {
    expect(errors({ ...crs, groups: [] })[0]).toBe("a model needs 1 to 96 ports in total, got 0");
    const e = errors({
      ...crs,
      groups: [
        { id: "a", type: "rj45", count: 60 },
        { id: "b", type: "sfp", count: 40, start: 100 },
      ],
    });
    expect(e).toContain("a model needs 1 to 96 ports in total, got 100");
  });

  it("rejects number clashes within one port type only", () => {
    const clash = errors({
      ...crs,
      groups: [
        { id: "a", type: "rj45", count: 4 },
        { id: "b", type: "rj45", count: 4, start: 3 },
      ],
    });
    expect(clash).toEqual(["Group b: port numbers 3, 4 are used twice in rj45 groups"]);
    expect(
      ok({
        ...crs,
        groups: [
          { id: "a", type: "rj45", count: 4 },
          { id: "b", type: "sfp", count: 4 },
        ],
      }).port_count,
    ).toBe(8);
  });

  it("rejects bad PoE ranges with the backend wording", () => {
    expect(errors(withGroup({ poe: "x" }))).toEqual(["Group lan: invalid PoE range 'x'"]);
    expect(errors(withGroup({ poe: "4-2" }))[0]).toMatch(/backwards/);
    expect(errors(withGroup({ poe: "1-9" }))[0]).toMatch(/lies outside ports 1-8/);
    expect(errors(withGroup({ poe: "1-3,3" }))[0]).toMatch(/overlap/);
  });

  it("rejects out-of-range fields", () => {
    expect(errors(withGroup({ count: 0 }))[0]).toMatch(/count must be 1 to 96/);
    expect(errors(withGroup({ rows: 5 }))[0]).toMatch(/rows must be 1 to 4/);
    expect(errors(withGroup({ speed_mbps: 0 }))[0]).toMatch(/speed/);
    expect(errors(withGroup({ id: "Bad Id" }))[0]).toMatch(/id must match/);
    expect(errors(withGroup({}, { height_u: 5 }))[0]).toMatch(/height/);
    expect(errors(withGroup({}, { name: " " }))[0]).toMatch(/name/);
  });

  it("locates problems on their group and field", () => {
    expect(validateModel(withGroup({ poe: "x" }))).toEqual([
      { group: 0, field: "poe", message: "invalid PoE range 'x'" },
    ]);
  });
});

describe("parsePoe", () => {
  it("returns an empty set for blank input", () => {
    expect(parsePoe("  ", 1, 4).size).toBe(0);
  });
});
