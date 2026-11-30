import type { Node as RFNode } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("html-to-image", () => ({ toPng: vi.fn(), toSvg: vi.fn() }));

import { IMAGE_MAX, imageBounds, parseLayoutFile, slug } from "./exportImage";

const node = (id: string, x: number, y: number, w = 100, h = 50): RFNode => ({
  id,
  position: { x, y },
  data: {},
  width: w,
  height: h,
  measured: { width: w, height: h },
});

const file = {
  format: "gridhaven.layout",
  version: 1,
  canvas_id: 1,
  canvas_name: "Lab",
  exported_at: "2026-01-01T00:00:00Z",
  layout: { viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], zones: [] },
};

describe("parseLayoutFile", () => {
  it("accepts a valid file", () => {
    expect(parseLayoutFile(JSON.stringify(file))).toEqual(file);
  });
  it("rejects bad JSON", () => {
    expect(() => parseLayoutFile("{nope")).toThrow("Not a Gridhaven layout file");
  });
  it("rejects a wrong format or version", () => {
    expect(() => parseLayoutFile(JSON.stringify({ ...file, format: "x" }))).toThrow(
      "Not a Gridhaven layout file",
    );
    expect(() => parseLayoutFile(JSON.stringify({ ...file, version: 2 }))).toThrow(
      "Not a Gridhaven layout file",
    );
    expect(() => parseLayoutFile("null")).toThrow("Not a Gridhaven layout file");
  });
});

describe("imageBounds", () => {
  it("is twice the bounds plus 32 px padding either side, nodes fully inside", () => {
    const b = imageBounds([node("a", 0, 0), node("b", 300, 100)]);
    expect(b.width).toBe((400 + 64) * 2);
    expect(b.height).toBe((150 + 64) * 2);
    // Left/top node edge sits at 32 css px = 64 output px with the fitted zoom.
    expect(b.viewport.x).toBeCloseTo(64, 0);
    expect(b.viewport.y).toBeCloseTo(64, 0);
    expect(b.viewport.zoom).toBeCloseTo(2, 1);
  });
  it("caps the longest side at 4096", () => {
    const b = imageBounds([node("a", 0, 0), node("b", 10000, 0)]);
    expect(b.width).toBe(IMAGE_MAX);
    expect(b.height).toBeLessThan(IMAGE_MAX);
  });
});

describe("slug", () => {
  it("lowercases and trims", () => {
    expect(slug("  Home Lab! ")).toBe("home-lab");
  });
});
