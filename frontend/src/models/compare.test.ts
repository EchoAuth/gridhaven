import { beforeEach, describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { DeviceModel } from "../api/types";
import { compareRows, parseSlugs, useCompareSelection, MISSING } from "./compare";

export const mk = (slug: string, over: Partial<DeviceModel> = {}): DeviceModel => ({
  slug,
  vendor: "Lenovo",
  name: slug,
  kind: "server",
  height_u: 1,
  port_count: 4,
  builtin: true,
  groups: [],
  ports: [],
  ...over,
});

describe("parseSlugs", () => {
  it("trims, drops empties and duplicates, keeps four", () => {
    expect(parseSlugs(" a, b,,a ,c,d,e,f")).toEqual(["a", "b", "c", "d"]);
    expect(parseSlugs(null)).toEqual([]);
  });
});

describe("compareRows", () => {
  const find = (rows: ReturnType<typeof compareRows>, label: string) => rows.find((r) => r.label === label);

  it("flags only the differing row", () => {
    const a = mk("a", { specs: { ram: { max_gb: 32 } } });
    const b = mk("b", { specs: { ram: { max_gb: 64 } } });
    const rows = compareRows([a, b]);
    expect(find(rows, "Max RAM (GB)")?.differs).toBe(true);
    expect(find(rows, "Vendor")?.differs).toBe(false);
  });

  it("drops rows empty everywhere and shows a dash for missing values", () => {
    const a = mk("a", { specs: { ram: { type: "DDR4" } } });
    const b = mk("b");
    const rows = compareRows([a, b]);
    expect(find(rows, "RAM slots")).toBeUndefined();
    expect(find(rows, "RAM type")?.values).toEqual(["DDR4", MISSING]);
  });

  it("formats CPU and NIC lines", () => {
    const a = mk("a", {
      specs: {
        cpu_options: [
          { name: "i5-8500T", cores: 6, threads: 6, base_ghz: 2.1, boost_ghz: 3.5, tdp_w: 35 },
          { name: "i3-8100T" },
        ],
        nics: [{ count: 2, speed_mbps: 2500 }, { count: 1, speed_mbps: 100 }],
      },
    });
    const rows = compareRows([a]);
    expect(find(rows, "CPU options")?.values[0]).toBe("i5-8500T 6/6 2.1-3.5 GHz 35 W\ni3-8100T");
    expect(find(rows, "NICs")?.values[0]).toBe("2 x 2.5 GbE\n1 x 100 Mbps");
  });
});

describe("selection", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("caps at four and persists", () => {
    const { result } = renderHook(() => useCompareSelection());
    for (const s of ["a", "b", "c", "d"]) act(() => void result.current.toggle(s));
    let ok = true;
    act(() => {
      ok = result.current.toggle("e");
    });
    expect(ok).toBe(false);
    expect(result.current.selected).toEqual(["a", "b", "c", "d"]);
    expect(JSON.parse(window.sessionStorage.getItem("gridhaven.models.compare") ?? "[]")).toHaveLength(4);
    act(() => void result.current.toggle("a"));
    expect(result.current.has("a")).toBe(false);
    act(() => result.current.clear());
    expect(result.current.selected).toEqual([]);
  });
});
