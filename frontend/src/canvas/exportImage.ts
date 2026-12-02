import { getNodesBounds, getViewportForBounds, type Node as RFNode } from "@xyflow/react";
import type { CanvasPattern, LayoutFile } from "../api/types";
import type { Theme } from "../themes";
import { resolvePattern } from "./canvasPattern";

export const IMAGE_PADDING = 32;
export const IMAGE_SCALE = 2;
export const IMAGE_MAX = 4096;

export interface ImageBounds {
  width: number;
  height: number;
  viewport: { x: number; y: number; zoom: number };
}

/** Output size and viewport transform that fit every node with 32 px padding. */
export function imageBounds(nodes: RFNode[]): ImageBounds {
  const b = getNodesBounds(nodes);
  const baseW = Math.max(1, b.width + IMAGE_PADDING * 2);
  const baseH = Math.max(1, b.height + IMAGE_PADDING * 2);
  let width = baseW * IMAGE_SCALE;
  let height = baseH * IMAGE_SCALE;
  const longest = Math.max(width, height);
  if (longest > IMAGE_MAX) {
    const k = IMAGE_MAX / longest;
    width *= k;
    height *= k;
  }
  width = Math.round(width);
  height = Math.round(height);
  const viewport = getViewportForBounds(b, width, height, 0.05, 4, IMAGE_PADDING * (width / baseW));
  return { width, height, viewport };
}

const HIDDEN = [
  "react-flow__minimap",
  "react-flow__controls",
  "react-flow__panel",
  "react-flow__handle",
  "editor-panel",
];

function keep(node: Node): boolean {
  if (!(node instanceof HTMLElement)) return true;
  return !HIDDEN.some((c) => node.classList.contains(c));
}

export function download(url: string, fileName: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export interface ExportBackground {
  color: string;
  image: string | null;
  size: string | null;
  position: string | null;
}

/**
 * The canvas ground as CSS: the theme's `canvas-bg` plus its pattern (the user's override, else
 * the theme's), sized by the viewport zoom and offset by its x/y. Gaps match the on-screen canvas.
 */
export function exportBackground(
  theme: Theme,
  pattern: CanvasPattern,
  viewport: { x: number; y: number; zoom: number },
): ExportBackground {
  const color = theme.tokens["canvas-bg"];
  const ink = theme.tokens["canvas-pattern-color"];
  const kind = resolvePattern(pattern, theme);
  const z = viewport.zoom;
  const position = `${viewport.x}px ${viewport.y}px`;
  const px = (n: number) => `${+(n * z).toFixed(3)}px`;
  switch (kind) {
    case "dots":
      return {
        color,
        image: `radial-gradient(circle, ${ink} ${px(1)}, transparent ${px(1.5)})`,
        size: `${px(16)} ${px(16)}`,
        position,
      };
    case "grid":
      return {
        color,
        image: `linear-gradient(${ink} ${px(0.5)}, transparent ${px(0.5)}), linear-gradient(90deg, ${ink} ${px(0.5)}, transparent ${px(0.5)})`,
        size: `${px(16)} ${px(16)}`,
        position,
      };
    case "lines":
      return {
        color,
        image: `linear-gradient(${ink} ${px(1)}, transparent ${px(1)}), linear-gradient(90deg, ${ink} ${px(1)}, transparent ${px(1)})`,
        size: `${px(64)} ${px(64)}`,
        position,
      };
    default:
      return { color, image: null, size: null, position: null };
  }
}

function background(el: HTMLElement, theme: Theme): string {
  const cs = getComputedStyle(el);
  return (
    cs.getPropertyValue("--canvas-bg").trim() ||
    theme.tokens["canvas-bg"] ||
    cs.getPropertyValue("--g-main").trim() ||
    cs.backgroundColor ||
    "#ffffff"
  );
}

let fontCss: Promise<string> | null = null;

/** Geist and Geist Mono as embedded CSS, built once per session. */
function fonts(target: HTMLElement): Promise<string> {
  if (!fontCss) {
    fontCss = import("html-to-image").then((m) => m.getFontEmbedCSS(target)).catch(() => {
      fontCss = null;
      return "";
    });
  }
  return fontCss;
}

/** Marks the SVG root with the theme id; `url` is the data URL toSvg returns. */
export function tagSvg(url: string, themeId: string): string {
  const i = url.indexOf(",");
  if (i < 0) return url;
  const head = url.slice(0, i + 1);
  let body = url.slice(i + 1);
  let encoded = false;
  try {
    const d = decodeURIComponent(body);
    encoded = d !== body;
    body = d;
  } catch {
    /* not percent-encoded: leave as is */
  }
  const tagged = body.replace(/<svg\b/, `<svg data-theme="${themeId}"`);
  return head + (encoded ? encodeURIComponent(tagged) : tagged);
}

/**
 * Renders the viewport (what is on screen, unsaved moves included) in the given theme and
 * downloads it as `<name>-<theme-id>.<kind>`.
 */
export async function exportCanvasImage(
  kind: "png" | "svg",
  el: HTMLElement,
  nodes: RFNode[],
  name: string,
  theme: Theme,
  pattern: CanvasPattern,
): Promise<void> {
  const target = el.querySelector<HTMLElement>(".react-flow__viewport");
  if (!target) throw new Error("Nothing to export yet");
  const { width, height, viewport } = imageBounds(nodes);
  // The pattern sits on the transformed viewport layer, so it is laid out in flow units and the
  // transform scales it. A layer's box only grows right and down from the flow origin, so a
  // transparent border (painted by the background) reaches back to the output's top-left edge and
  // the transform moves the box origin back by the same amount.
  const bl = Math.max(0, Math.ceil(viewport.x / viewport.zoom));
  const bt = Math.max(0, Math.ceil(viewport.y / viewport.zoom));
  // Line patterns start half a tile in, so no line sits on the output's corner pixel.
  const half = resolvePattern(pattern, theme) === "lines" ? 32 : resolvePattern(pattern, theme) === "grid" ? 8 : 0;
  const bg = exportBackground(theme, pattern, { x: half, y: half, zoom: 1 });
  const style: Record<string, string> = {
    boxSizing: "content-box",
    width: `${Math.ceil(width / viewport.zoom)}px`,
    height: `${Math.ceil(height / viewport.zoom)}px`,
    borderStyle: "solid",
    borderColor: "transparent",
    borderWidth: `${bt}px 0 0 ${bl}px`,
    backgroundOrigin: "border-box",
    backgroundClip: "border-box",
    transform: `translate(${viewport.x - bl * viewport.zoom}px, ${viewport.y - bt * viewport.zoom}px) scale(${viewport.zoom})`,
  };
  if (bg.image && bg.size && bg.position) {
    style.backgroundImage = bg.image;
    style.backgroundSize = bg.size;
    style.backgroundPosition = bg.position;
  }
  const backgroundColor = background(el, theme);
  style.backgroundColor = backgroundColor;
  const fontEmbedCSS = await fonts(target);
  const options = { width, height, backgroundColor, filter: keep, style, fontEmbedCSS };
  let url: string;
  // Link flow animation is off in the output: strokes are solid and static.
  el.classList.add("is-exporting");
  // Output is always the mid level, whatever the zoom on screen.
  const lod = el.getAttribute("data-lod");
  el.setAttribute("data-lod", "mid");
  try {
    const { toPng, toSvg } = await import("html-to-image");
    url = kind === "png" ? await toPng(target, options) : tagSvg(await toSvg(target, options), theme.id);
  } catch {
    throw new Error("Could not render the canvas image");
  } finally {
    el.classList.remove("is-exporting");
    if (lod === null) el.removeAttribute("data-lod");
    else el.setAttribute("data-lod", lod);
  }
  download(url, `${name}-${theme.id}.${kind}`);
}

export function downloadJson(data: unknown, fileName: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  try {
    download(url, fileName);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const NOT_LAYOUT = "Not a Gridhaven layout file";

export function parseLayoutFile(text: string): LayoutFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(NOT_LAYOUT);
  }
  const o = data as Partial<LayoutFile> | null;
  if (!o || typeof o !== "object" || o.format !== "gridhaven.layout" || o.version !== 1) {
    throw new Error(NOT_LAYOUT);
  }
  return o as LayoutFile;
}

export const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
