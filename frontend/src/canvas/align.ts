import type { Box } from "./snapGuides";

export type AlignOp = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type DistributeOp = "horizontal" | "vertical";
export type Placement = Record<string, { x: number; y: number }>;

/** Clear space kept between cards after an arrange. */
export const MIN_GAP = 16;
const MAX_PUSHES = 50;

const snapTo = (v: number, grid?: number) => (grid ? Math.round(v / grid) * grid : Math.round(v));
const snapUp = (v: number, grid?: number) => (grid ? Math.ceil(v / grid) * grid : Math.ceil(v));

const flip = (b: Box): Box => ({ id: b.id, x: b.y, y: b.x, w: b.h, h: b.w });
const byId = (a: Box, b: Box) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function near(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.w + MIN_GAP &&
    b.x < a.x + a.w + MIN_GAP &&
    a.y < b.y + b.h + MIN_GAP &&
    b.y < a.y + a.h + MIN_GAP
  );
}

/**
 * Walks the boxes top to bottom (y in this frame) and pushes each one down
 * until it is clear of the placed boxes and the obstacles.
 */
function clear(boxes: Box[], obstacles: Box[], grid?: number): Box[] | null {
  const placed: Box[] = [];
  for (const src of [...boxes].sort((a, b) => a.y - b.y || byId(a, b))) {
    const box = { ...src };
    for (let pushes = 0; ; pushes++) {
      const hit = [...obstacles, ...placed].find((o) => near(box, o));
      if (!hit) break;
      if (pushes >= MAX_PUSHES) return null;
      box.y = snapUp(hit.y + hit.h + MIN_GAP, grid);
    }
    placed.push(box);
  }
  return placed;
}

function toPlacement(boxes: Box[]): Placement {
  const out: Placement = {};
  for (const b of boxes) out[b.id] = { x: b.x, y: b.y };
  return out;
}

function alignX(sel: Box[], op: "left" | "center" | "right", obstacles: Box[], grid?: number): Placement | null {
  const minX = Math.min(...sel.map((b) => b.x));
  const maxX = Math.max(...sel.map((b) => b.x + b.w));
  const moved = sel.map((b): Box => {
    const x = op === "left" ? minX : op === "right" ? maxX - b.w : (minX + maxX) / 2 - b.w / 2;
    return { ...b, x: snapTo(x, grid), y: snapTo(b.y, grid) };
  });
  const done = clear(moved, obstacles, grid);
  return done ? toPlacement(done) : null;
}

export function alignBoxes(sel: Box[], op: AlignOp, obstacles: Box[], grid?: number): Placement | null {
  if (sel.length === 0) return {};
  if (op === "left" || op === "center" || op === "right") return alignX(sel, op, obstacles, grid);
  const flipped = alignX(
    sel.map(flip),
    op === "top" ? "left" : op === "middle" ? "center" : "right",
    obstacles.map(flip),
    grid,
  );
  if (!flipped) return null;
  const out: Placement = {};
  for (const [id, p] of Object.entries(flipped)) out[id] = { x: p.y, y: p.x };
  return out;
}

function distributeX(sel: Box[], obstacles: Box[], grid?: number): Placement | null {
  const sorted = [...sel].sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2) || byId(a, b));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const span = last.x + last.w - first.x;
  const room = sorted.reduce((s, b) => s + b.w, 0);
  const ideal = (span - room) / (sorted.length - 1);
  const tight = ideal < MIN_GAP;
  const gap = tight ? MIN_GAP : ideal;

  const out: Box[] = [{ ...first, x: snapTo(first.x, grid), y: snapTo(first.y, grid) }];
  let cursor = first.x + first.w;
  for (let i = 1; i < sorted.length; i++) {
    const b = sorted[i]!;
    const prev = out[i - 1]!;
    const wanted = !tight && i === sorted.length - 1 ? b.x : cursor + gap;
    const x = Math.max(snapTo(wanted, grid), snapUp(prev.x + prev.w + MIN_GAP, grid));
    out.push({ ...b, x, y: snapTo(b.y, grid) });
    cursor += gap + b.w;
  }
  const done = clear(out, obstacles, grid);
  return done ? toPlacement(done) : null;
}

/** Needs 3 or more boxes; with fewer it changes nothing. */
export function distributeBoxes(
  sel: Box[],
  op: DistributeOp,
  obstacles: Box[],
  grid?: number,
): Placement | null {
  if (sel.length < 3) return toPlacement(sel);
  if (op === "horizontal") return distributeX(sel, obstacles, grid);
  const flipped = distributeX(sel.map(flip), obstacles.map(flip), grid);
  if (!flipped) return null;
  const out: Placement = {};
  for (const [id, p] of Object.entries(flipped)) out[id] = { x: p.y, y: p.x };
  return out;
}

/** The size a zone needs to hold its children with padding, or null when it already does. */
export function fitZone(zone: Box, children: Box[], pad = 24): { w: number; h: number } | null {
  let w = zone.w;
  let h = zone.h;
  for (const c of children) {
    w = Math.max(w, c.x + c.w + pad);
    h = Math.max(h, c.y + c.h + pad);
  }
  return w === zone.w && h === zone.h ? null : { w, h };
}
