import { getNodesBounds, getViewportForBounds, type Node as RFNode } from "@xyflow/react";
import { toPng, toSvg } from "html-to-image";
import type { LayoutFile } from "../api/types";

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

function background(el: HTMLElement): string {
  const v = getComputedStyle(el).getPropertyValue("--g-main").trim();
  return v || getComputedStyle(el).backgroundColor || "#ffffff";
}

/** Renders the viewport (what is on screen, unsaved moves included) and downloads it. */
export async function exportCanvasImage(
  kind: "png" | "svg",
  el: HTMLElement,
  nodes: RFNode[],
  fileName: string,
): Promise<void> {
  const target = el.querySelector<HTMLElement>(".react-flow__viewport");
  if (!target) throw new Error("Nothing to export yet");
  const { width, height, viewport } = imageBounds(nodes);
  const options = {
    width,
    height,
    backgroundColor: background(el),
    filter: keep,
    style: {
      width: `${width}px`,
      height: `${height}px`,
      transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
    },
  };
  let url: string;
  // Link flow animation is off in the output: strokes are solid and static.
  el.classList.add("is-exporting");
  // Output is always the mid level, whatever the zoom on screen.
  const lod = el.getAttribute("data-lod");
  el.setAttribute("data-lod", "mid");
  try {
    url = kind === "png" ? await toPng(target, options) : await toSvg(target, options);
  } catch {
    throw new Error("Could not render the canvas image");
  } finally {
    el.classList.remove("is-exporting");
    if (lod === null) el.removeAttribute("data-lod");
    else el.setAttribute("data-lod", lod);
  }
  download(url, fileName);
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
