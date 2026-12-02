import { describe, expect, it } from "vitest";
import { readNavPages, readThemeIds } from "../../scripts/pages-list.mjs";
import { THEMES } from "../themes";
import { NAV } from "./nav";

describe("screenshot page lists", () => {
  it("reads the nav pages in order", () => {
    expect(readNavPages().map((p) => p.to)).toEqual(NAV.map((n) => n.to));
  });
  it("reads the theme ids in THEMES order", () => {
    expect(readThemeIds()).toEqual(THEMES.map((t) => t.id));
  });
});
