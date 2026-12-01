export interface Point {
  x: number;
  y: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round4 = (n: number) => Math.round(n * 10000) / 10000;
const norm = (n: number) => round4(clamp01(Number.isFinite(n) ? n : 0));

/** Converts a pointer position to 0..1 fractions of the image rect. */
export function toFraction(clientX: number, clientY: number, rect: RectLike): Point {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return { x: norm((clientX - rect.left) / rect.width), y: norm((clientY - rect.top) / rect.height) };
}

/** CSS percentages for an absolutely positioned pin. */
export function toPercent(pin: Point): { left: string; top: string } {
  const pct = (n: number) => `${round4(clamp01(n) * 100)}%`;
  return { left: pct(pin.x), top: pct(pin.y) };
}

export function nudge(p: Point, dx: number, dy: number, step = 0.01): Point {
  return { x: norm(p.x + dx * step), y: norm(p.y + dy * step) };
}

/** The nodes and racks that have no pin on this plan yet. */
export function unpinned<N extends { id: number }, R extends { id: number }>(
  nodes: N[],
  racks: R[],
  pins: { node_id: number | null; rack_id: number | null }[],
): { nodes: N[]; racks: R[] } {
  const nodeIds = new Set(pins.map((p) => p.node_id).filter((v): v is number => v !== null));
  const rackIds = new Set(pins.map((p) => p.rack_id).filter((v): v is number => v !== null));
  return { nodes: nodes.filter((n) => !nodeIds.has(n.id)), racks: racks.filter((r) => !rackIds.has(r.id)) };
}
