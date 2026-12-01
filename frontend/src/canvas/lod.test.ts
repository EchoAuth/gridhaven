import { describe, expect, it } from "vitest";
import { lodForZoom } from "./lod";

describe("lodForZoom", () => {
  it("uses plain thresholds without a previous level", () => {
    expect(lodForZoom(0.59)).toBe("far");
    expect(lodForZoom(0.6)).toBe("mid");
    expect(lodForZoom(1)).toBe("mid");
    expect(lodForZoom(1.2)).toBe("mid");
    expect(lodForZoom(1.21)).toBe("detail");
  });
  it("treats NaN and 0 as far", () => {
    expect(lodForZoom(Number.NaN)).toBe("far");
    expect(lodForZoom(0)).toBe("far");
    expect(lodForZoom(Number.NaN, "detail")).toBe("far");
  });
  it("keeps far until 0.65", () => {
    expect(lodForZoom(0.62, "far")).toBe("far");
    expect(lodForZoom(0.64, "far")).toBe("far");
    expect(lodForZoom(0.65, "far")).toBe("mid");
    expect(lodForZoom(0.66, "far")).toBe("mid");
  });
  it("keeps detail until 1.15", () => {
    expect(lodForZoom(1.17, "detail")).toBe("detail");
    expect(lodForZoom(1.16, "detail")).toBe("detail");
    expect(lodForZoom(1.15, "detail")).toBe("mid");
    expect(lodForZoom(1.14, "detail")).toBe("mid");
  });
  it("leaves mid at the plain boundaries", () => {
    expect(lodForZoom(0.59, "mid")).toBe("far");
    expect(lodForZoom(0.61, "mid")).toBe("mid");
    expect(lodForZoom(1.2, "mid")).toBe("mid");
    expect(lodForZoom(1.21, "mid")).toBe("detail");
  });
  it("still jumps across levels on a big zoom step", () => {
    expect(lodForZoom(2, "far")).toBe("detail");
    expect(lodForZoom(0.3, "detail")).toBe("far");
  });
});
