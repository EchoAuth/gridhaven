import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  backgroundProps,
  getCanvasPattern,
  registerCanvasPatternSync,
  resolvePattern,
  setCanvasPattern,
  syncCanvasPatternFromServer,
} from "./canvasPattern";
import { THEMES, getThemeById } from "../themes";

const graphite = getThemeById("graphite")!;

beforeEach(() => {
  localStorage.clear();
  registerCanvasPatternSync(null);
});

describe("resolvePattern", () => {
  it("follows the theme by default", () => {
    expect(resolvePattern("theme", graphite)).toBe("dots");
    expect(resolvePattern("theme", getThemeById("blueprint")!)).toBe("grid");
  });
  it("lets an override win", () => {
    for (const t of THEMES) expect(resolvePattern("lines", t)).toBe("lines");
    expect(resolvePattern("none", graphite)).toBe("none");
  });
});

describe("backgroundProps", () => {
  it("maps each pattern", () => {
    const c = "var(--canvas-pattern-color)";
    expect(backgroundProps("dots")).toMatchObject({ gap: 16, size: 1, color: c });
    expect(backgroundProps("grid")).toMatchObject({ variant: "lines", gap: 16, lineWidth: 0.5, color: c });
    expect(backgroundProps("lines")).toMatchObject({ variant: "lines", gap: 64, lineWidth: 1, color: c });
  });
  it("is null for none", () => {
    expect(backgroundProps("none")).toBeNull();
  });
});

describe("storage and sync", () => {
  it("defaults to theme and ignores junk", () => {
    expect(getCanvasPattern()).toBe("theme");
    localStorage.setItem("gridhaven.canvasPattern", "stripes");
    expect(getCanvasPattern()).toBe("theme");
  });
  it("stores, then calls the syncer unless told not to", () => {
    const fn = vi.fn().mockResolvedValue({});
    registerCanvasPatternSync(fn);
    void setCanvasPattern("grid");
    expect(getCanvasPattern()).toBe("grid");
    expect(fn).toHaveBeenCalledWith("grid");
    void setCanvasPattern("none", { sync: false });
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("applies a valid server value without writing back", async () => {
    const fn = vi.fn();
    registerCanvasPatternSync(fn);
    await syncCanvasPatternFromServer(() => Promise.resolve({ canvas_pattern: "lines" }));
    expect(getCanvasPattern()).toBe("lines");
    await syncCanvasPatternFromServer(() => Promise.resolve({ canvas_pattern: "bogus" }));
    await syncCanvasPatternFromServer(() => Promise.reject(new Error("x")));
    expect(getCanvasPattern()).toBe("lines");
    expect(fn).not.toHaveBeenCalled();
  });
});
