import type { LinkStyle } from "../api/types";

// Pure link routing: a bezier when it is clear, else a calm orthogonal detour around cards.
export type Pt = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export interface Route {
  path: string;
  mid: Pt;
  /** Where the label sits: `mid` when curved, the longest segment's midpoint when orthogonal. */
  labelAt: Pt;
  points: Pt[];
  kind: "bezier" | "orthogonal";
}

export const MARGIN = 8;
export const RADIUS = 8;
const CURVATURE = 0.25;
const LANE_GAP = 4;
const STUB = 16;

function controlOffset(distance: number): number {
  return distance >= 0 ? 0.5 * distance : CURVATURE * 25 * Math.sqrt(-distance);
}

/** Control points of xyflow's getBezierPath for Bottom -> Top, curvature 0.25. */
function controls(s: Pt, t: Pt): [Pt, Pt] {
  return [
    { x: s.x, y: s.y + controlOffset(t.y - s.y) },
    { x: t.x, y: t.y - controlOffset(t.y - s.y) },
  ];
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, u: number): Pt {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

export function bezierSamples(s: Pt, t: Pt, n = 32): Pt[] {
  const [c1, c2] = controls(s, t);
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) out.push(cubic(s, c1, c2, t, n === 1 ? 0 : i / (n - 1)));
  return out;
}

const inflate = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });

const pointInside = (p: Pt, r: Rect) =>
  p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;

/** True when the segment enters the open interior of the rect; touching an edge is a miss. */
export function segmentHitsRect(a: Pt, b: Pt, r: Rect): boolean {
  // Liang-Barsky against the open box.
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const checks: [number, number][] = [
    [-dx, a.x - r.x],
    [dx, r.x + r.w - a.x],
    [-dy, a.y - r.y],
    [dy, r.y + r.h - a.y],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q <= 0) return false;
    } else {
      const u = q / p;
      if (p < 0) {
        if (u > t1) return false;
        if (u > t0) t0 = u;
      } else {
        if (u < t0) return false;
        if (u < t1) t1 = u;
      }
    }
  }
  return t1 - t0 > 1e-9;
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

function dist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function simplify(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    out.push(p);
  }
  // Drop collinear middle points so bends are real corners.
  const res: Pt[] = [];
  for (const p of out) {
    while (res.length >= 2) {
      const a = res[res.length - 2];
      const b = res[res.length - 1];
      const cross = (b.x - a.x) * (p.y - b.y) - (b.y - a.y) * (p.x - b.x);
      if (cross !== 0) break;
      res.pop();
    }
    res.push(p);
  }
  return res;
}

const length = (pts: Pt[]) => pts.slice(1).reduce((sum, p, i) => sum + dist(pts[i], p), 0);

function midOf(pts: Pt[]): Pt {
  const half = length(pts) / 2;
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = dist(pts[i - 1], pts[i]);
    if (run + seg >= half && seg > 0) {
      const u = (half - run) / seg;
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * u,
        y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * u,
      };
    }
    run += seg;
  }
  return pts[pts.length - 1];
}

/** Midpoint of the longest segment of a polyline (the first one on ties). */
export function longestSegmentMid(points: Pt[]): Pt {
  if (points.length < 2) return points[0] ?? { x: 0, y: 0 };
  let best = 0;
  let bestLen = -1;
  for (let i = 1; i < points.length; i++) {
    const l = dist(points[i - 1], points[i]);
    if (l > bestLen) {
      bestLen = l;
      best = i;
    }
  }
  const a = points[best - 1];
  const b = points[best];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function roundedPath(pts: Pt[]): string {
  let d = `M${fmt(pts[0].x)},${fmt(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const c = pts[i];
    const b = pts[i + 1];
    const la = dist(a, c);
    const lb = dist(c, b);
    const r = Math.min(RADIUS, la / 2, lb / 2);
    const p1 = { x: c.x + ((a.x - c.x) / la) * r, y: c.y + ((a.y - c.y) / la) * r };
    const p2 = { x: c.x + ((b.x - c.x) / lb) * r, y: c.y + ((b.y - c.y) / lb) * r };
    d += ` L${fmt(p1.x)},${fmt(p1.y)} Q${fmt(c.x)},${fmt(c.y)} ${fmt(p2.x)},${fmt(p2.y)}`;
  }
  const end = pts[pts.length - 1];
  return `${d} L${fmt(end.x)},${fmt(end.y)}`;
}

export function routeLink(s: Pt, t: Pt, obstacles: Rect[], style: LinkStyle = "curved"): Route {
  const grown = obstacles.map((r) => inflate(r, MARGIN));
  const samples = bezierSamples(s, t, 32);
  const blocking = grown.filter((r) => samples.some((p) => pointInside(p, r)));
  const [c1, c2] = controls(s, t);
  const ortho = style === "orthogonal";
  if (!ortho && blocking.length === 0) {
    const mid = cubic(s, c1, c2, t, 0.5);
    return {
      path: `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${t.x},${t.y}`,
      mid,
      labelAt: mid,
      points: samples,
      kind: "bezier",
    };
  }

  const ys = [s.y + STUB, (s.y + t.y) / 2, t.y - STUB];
  const lanes = [s.x, t.x];
  // Orthogonal links dodge every card near the span, not just those a bezier would hit.
  const top = Math.min(s.y, t.y);
  const bottom = Math.max(s.y, t.y);
  const hazards = ortho ? grown.filter((r) => r.y < bottom && r.y + r.h > top) : blocking;
  for (const r of hazards) lanes.push(r.x - LANE_GAP, r.x + r.w + LANE_GAP);
  const cands: { pts: Pt[]; len: number; bends: number }[] = [];
  const seen = new Set<string>();
  for (const yA of ys) {
    for (const yB of ys) {
      if (yA > yB) continue;
      for (const lane of lanes) {
        const pts = simplify([
          s,
          { x: s.x, y: yA },
          { x: lane, y: yA },
          { x: lane, y: yB },
          { x: t.x, y: yB },
          t,
        ]);
        const key = pts.map((p) => `${p.x},${p.y}`).join(";");
        if (seen.has(key)) continue;
        seen.add(key);
        cands.push({ pts, len: length(pts), bends: pts.length - 2 });
      }
    }
  }
  cands.sort((a, b) => a.len - b.len || a.bends - b.bends);
  const clear = (pts: Pt[]) =>
    pts.slice(1).every((p, i) => grown.every((r) => !segmentHitsRect(pts[i], p, r)));
  const pick = cands.find((c) => clear(c.pts)) ?? cands[0];
  const mid = midOf(pick.pts);
  return {
    path: roundedPath(pick.pts),
    mid,
    labelAt: ortho ? longestSegmentMid(pick.pts) : mid,
    points: pick.pts,
    kind: "orthogonal",
  };
}
