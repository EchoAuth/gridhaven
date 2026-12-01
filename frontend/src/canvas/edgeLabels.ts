export interface LabelBox {
  id: string;
  /** Centre of the label at the edge midpoint, flow coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Obstacle {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Rect = { x: number; y: number; w: number; h: number };

const hit = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const GAP = 4;
const MAX_STEPS = 4;

/**
 * Picks a spot for each label: its midpoint, else shifted along y by +/-(h+4)*k, k=1..4.
 * A spot must clear every obstacle and every label already placed. Labels are handled in
 * edge id order; a label with no free spot maps to null.
 */
export function placeLabels(
  labels: LabelBox[],
  obstacles: Obstacle[],
): Map<string, { x: number; y: number } | null> {
  const out = new Map<string, { x: number; y: number } | null>();
  const placed: Rect[] = [];
  const sorted = [...labels].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const l of sorted) {
    const step = l.h + GAP;
    const offsets = [0];
    for (let k = 1; k <= MAX_STEPS; k++) offsets.push(step * k, -step * k);
    let found: { x: number; y: number } | null = null;
    for (const dy of offsets) {
      const cx = l.x;
      const cy = l.y + dy;
      const box = { x: cx - l.w / 2, y: cy - l.h / 2, w: l.w, h: l.h };
      if (obstacles.some((o) => hit(box, o)) || placed.some((p) => hit(box, p))) continue;
      found = { x: cx, y: cy };
      placed.push(box);
      break;
    }
    out.set(l.id, found);
  }
  return out;
}
