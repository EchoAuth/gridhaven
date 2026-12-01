import type { Node as RFNode } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("html-to-image", () => ({
  toPng: vi.fn(),
  toSvg: vi.fn(),
  getFontEmbedCSS: vi.fn(async () => "@font-face{font-family:Geist}"),
}));

import { getFontEmbedCSS, toPng, toSvg } from "html-to-image";
import { THEMES, getThemeById } from "../themes";
import {
  IMAGE_MAX,
  exportBackground,
  exportCanvasImage,
  imageBounds,
  parseLayoutFile,
  slug,
} from "./exportImage";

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

describe("exportBackground", () => {
  const vp = { x: 10, y: 20, zoom: 1 };
  it("uses each theme's canvas-bg", () => {
    for (const t of THEMES) {
      expect(exportBackground(t, "theme", vp).color).toBe(t.tokens["canvas-bg"]);
    }
  });
  it("draws dots from the pattern colour", () => {
    const t = THEMES.find((x) => x.pattern === "dots")!;
    const b = exportBackground(t, "theme", vp);
    expect(b.image).toContain("radial-gradient");
    expect(b.image).toContain(t.tokens["canvas-pattern-color"]);
    expect(b.position).toBe("10px 20px");
  });
  it("has no image for none, and an override beats the theme", () => {
    const t = THEMES.find((x) => x.pattern === "dots")!;
    expect(exportBackground(t, "none", vp).image).toBeNull();
    const g = exportBackground(t, "grid", vp);
    expect(g.image).toContain("linear-gradient");
    expect(g.image).not.toContain("radial-gradient");
  });
  it("scales the tile with zoom", () => {
    const t = THEMES[0];
    expect(exportBackground(t, "dots", { x: 0, y: 0, zoom: 1 }).size).toBe("16px 16px");
    expect(exportBackground(t, "dots", { x: 0, y: 0, zoom: 2 }).size).toBe("32px 32px");
  });
});

describe("exportCanvasImage", () => {
  function setup() {
    const el = document.createElement("div");
    el.style.setProperty("--canvas-bg", "#123456");
    const vpEl = document.createElement("div");
    vpEl.className = "react-flow__viewport";
    el.appendChild(vpEl);
    document.body.appendChild(el);
    const names: string[] = [];
    const hrefs: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
      hrefs.push(this.href);
    });
    return { el, names, hrefs };
  }
  it("themes the PNG options and file name", async () => {
    const { el, names } = setup();
    vi.mocked(toPng).mockResolvedValue("data:image/png;base64,AAAA");
    const theme = getThemeById("blueprint")!;
    await exportCanvasImage("png", el, [node("a", 0, 0)], "lab", theme, "theme");
    const opts = vi.mocked(toPng).mock.calls.at(-1)![1] as { backgroundColor: string; fontEmbedCSS: string; style: Record<string, string> };
    expect(opts.backgroundColor).toBe("#123456");
    expect(opts.style.backgroundImage).toBeTruthy();
    expect(opts.fontEmbedCSS).toContain("Geist");
    expect(names.at(-1)).toBe("lab-blueprint.png");
    await exportCanvasImage("png", el, [node("a", 0, 0)], "lab", theme, "theme");
    expect(getFontEmbedCSS).toHaveBeenCalledTimes(1);
  });
  it("omits the image for pattern none", async () => {
    const { el } = setup();
    vi.mocked(toPng).mockResolvedValue("data:image/png;base64,AAAA");
    await exportCanvasImage("png", el, [node("a", 0, 0)], "lab", THEMES[0], "none");
    const opts = vi.mocked(toPng).mock.calls.at(-1)![1] as { backgroundColor: string; fontEmbedCSS: string; style: Record<string, string> };
    expect(opts.style.backgroundImage).toBeUndefined();
  });
  it("tags the SVG root with the theme id", async () => {
    const { el, hrefs, names } = setup();
    vi.mocked(toSvg).mockResolvedValue(
      "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="x"></svg>'),
    );
    await exportCanvasImage("svg", el, [node("a", 0, 0)], "lab", getThemeById("ink")!, "theme");
    expect(decodeURIComponent(hrefs.at(-1)!)).toContain('data-theme="ink"');
    expect(names.at(-1)).toBe("lab-ink.svg");
  });
});
