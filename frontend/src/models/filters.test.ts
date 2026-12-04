import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTERS,
  KIND_TO_NODE_TYPE,
  activeCount,
  fromSearchParams,
  toParams,
  toSearchParams,
} from "./filters";
import { KINDS } from "./kinds";

describe("model filters", () => {
  it("maps nothing to no params", () => {
    expect(toParams(EMPTY_FILTERS)).toEqual({});
    expect(activeCount(EMPTY_FILTERS)).toBe(0);
  });

  it("maps every filter to its API param", () => {
    const f = {
      vendor: "Lenovo",
      family: "ThinkCentre Tiny",
      form: "tiny" as const,
      ram: 64,
      bay25: true,
      nic: true,
    };
    expect(toParams(f)).toEqual({
      vendor: "Lenovo",
      family: "ThinkCentre Tiny",
      form_factor: "tiny",
      ram_min_gb: 64,
      bay_25: true,
      nic_min_mbps: 2500,
    });
    expect(activeCount(f)).toBe(6);
  });

  it("round-trips through URL keys", () => {
    const f = {
      vendor: "Dell",
      family: "",
      form: "micro" as const,
      ram: 32,
      bay25: true,
      nic: false,
    };
    const entries = Object.entries(toSearchParams(f)).filter(([, v]) => v) as [
      string,
      string,
    ][];
    const sp = new URLSearchParams(entries);
    expect(sp.get("form")).toBe("micro");
    expect(sp.get("bay25")).toBe("1");
    expect(sp.has("nic")).toBe(false);
    expect(fromSearchParams(sp)).toEqual(f);
  });

  it("ignores bad URL values", () => {
    const sp = new URLSearchParams("form=huge&ram=abc&bay25=0");
    expect(fromSearchParams(sp)).toEqual(EMPTY_FILTERS);
  });

  it("maps every kind to a node type", () => {
    for (const k of KINDS) expect(KIND_TO_NODE_TYPE[k]).toBeTruthy();
    expect(KIND_TO_NODE_TYPE.firewall).toBe("router");
    expect(KIND_TO_NODE_TYPE.mini_pc).toBe("server");
    expect(KIND_TO_NODE_TYPE.patch_panel).toBe("switch");
  });
});
