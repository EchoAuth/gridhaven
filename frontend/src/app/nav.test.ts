import { describe, expect, it } from "vitest";
import { appChildren } from "../routes";
import { NAV, NAV_GROUPS } from "./nav";

describe("nav", () => {
  it("has unique paths, each in exactly one group", () => {
    const paths = NAV.map((n) => n.to);
    expect(new Set(paths).size).toBe(paths.length);
    for (const n of NAV) expect(NAV_GROUPS.filter((g) => g.items.includes(n)).length).toBe(1);
  });

  it("matches the first segments of the app-shell routes", () => {
    const segs = new Set<string>();
    for (const r of appChildren) {
      const p = r.path;
      if (!p || p === "*" || p.startsWith("dev/") || p === "login" || p === "setup" || p.startsWith("share")) continue;
      segs.add(`/${p.split("/")[0]}`);
    }
    expect(new Set(NAV.map((n) => n.to))).toEqual(segs);
  });
});
