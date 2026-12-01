import { useSyncExternalStore } from "react";

export type Box = { id: string; x: number; y: number; w: number; h: number };
export type Guide = { axis: "x" | "y"; pos: number; from: number; to: number };

export const GRID = 8;

type Hit = { delta: number; pos: number; other: Box };

/** Nearest alignment on one axis; ties go to the smaller id. */
function bestHit(
  start: number,
  size: number,
  others: Box[],
  threshold: number,
  axis: "x" | "y",
): Hit | null {
  const mine = [start, start + size / 2, start + size];
  let best: Hit | null = null;
  for (const o of others) {
    const s = axis === "x" ? o.x : o.y;
    const l = axis === "x" ? o.w : o.h;
    for (const t of [s, s + l / 2, s + l]) {
      for (const m of mine) {
        const delta = t - m;
        if (Math.abs(delta) > threshold) continue;
        if (
          !best ||
          Math.abs(delta) < Math.abs(best.delta) ||
          (Math.abs(delta) === Math.abs(best.delta) && o.id < best.other.id)
        ) {
          best = { delta, pos: t, other: o };
        }
      }
    }
  }
  return best;
}

export function snapDrag(
  moving: Box,
  others: Box[],
  opts: { grid: number | null; threshold: number },
): { x: number; y: number; guides: Guide[] } {
  const peers = others.filter((o) => o.id !== moving.id);
  const guides: Guide[] = [];
  let x = moving.x;
  let y = moving.y;

  const hx = bestHit(moving.x, moving.w, peers, opts.threshold, "x");
  if (hx) {
    x = moving.x + hx.delta;
    guides.push({
      axis: "x",
      pos: hx.pos,
      from: Math.min(moving.y, hx.other.y),
      to: Math.max(moving.y + moving.h, hx.other.y + hx.other.h),
    });
  } else if (opts.grid) {
    x = Math.round(moving.x / opts.grid) * opts.grid;
  }

  const hy = bestHit(moving.y, moving.h, peers, opts.threshold, "y");
  if (hy) {
    y = moving.y + hy.delta;
    guides.push({
      axis: "y",
      pos: hy.pos,
      from: Math.min(moving.x, hy.other.x),
      to: Math.max(moving.x + moving.w, hy.other.x + hy.other.w),
    });
  } else if (opts.grid) {
    y = Math.round(moving.y / opts.grid) * opts.grid;
  }

  // Spans use the snapped position so a guide always touches both boxes.
  for (const g of guides) {
    if (g.axis === "x" && hx) {
      g.from = Math.min(y, hx.other.y);
      g.to = Math.max(y + moving.h, hx.other.y + hx.other.h);
    } else if (g.axis === "y" && hy) {
      g.from = Math.min(x, hy.other.x);
      g.to = Math.max(x + moving.w, hy.other.x + hy.other.w);
    }
  }
  return { x, y, guides };
}

/** Absolute flow position back to the parent's coordinate space. */
export function toRelative(
  abs: { x: number; y: number },
  parentAbs?: { x: number; y: number } | null,
): { x: number; y: number } {
  return parentAbs ? { x: abs.x - parentAbs.x, y: abs.y - parentAbs.y } : { x: abs.x, y: abs.y };
}

const KEY = "gridhaven.snap";
const EVENT = "gridhaven:snap";

export function snapEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

export function setSnapEnabled(b: boolean): void {
  try {
    localStorage.setItem(KEY, b ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

export function useSnapEnabled(): boolean {
  return useSyncExternalStore(subscribe, snapEnabled, () => true);
}
