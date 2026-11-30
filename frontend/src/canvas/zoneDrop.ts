import type { DeviceFlowNode, ZoneFlowNode } from "./flowTypes";

type FlowNode = ZoneFlowNode | DeviceFlowNode;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const num = (v: unknown): number =>
  typeof v === "number" ? v : Number(v ?? 0) || 0;

function sizeOf(n: FlowNode): { w: number; h: number } {
  return {
    w: num(n.measured?.width ?? n.width ?? n.style?.width),
    h: num(n.measured?.height ?? n.height ?? n.style?.height),
  };
}

function zoneRects(nodes: FlowNode[]): Map<string, Rect> {
  const out = new Map<string, Rect>();
  for (const n of nodes) {
    if (n.type !== "zone") continue;
    const { w, h } = sizeOf(n);
    out.set(n.id, { x: n.position.x, y: n.position.y, w, h });
  }
  return out;
}

/** The smallest zone containing the dragged device's centre, or undefined. */
export function zoneAtCentre(
  nodes: FlowNode[],
  draggedId: string,
): string | undefined {
  const dragged = nodes.find((n) => n.id === draggedId);
  if (!dragged || dragged.type !== "device") return undefined;
  const zones = zoneRects(nodes);
  const parent = dragged.parentId ? zones.get(dragged.parentId) : undefined;
  const { w, h } = sizeOf(dragged);
  const cx = dragged.position.x + (parent?.x ?? 0) + w / 2;
  const cy = dragged.position.y + (parent?.y ?? 0) + h / 2;
  let best: string | undefined;
  let bestArea = Infinity;
  for (const [id, r] of zones) {
    if (cx < r.x || cx > r.x + r.w || cy < r.y || cy > r.y + r.h) continue;
    const area = r.w * r.h;
    if (area < bestArea) {
      best = id;
      bestArea = area;
    }
  }
  return best;
}

/**
 * Re-parents a dropped device into the smallest zone under its centre (or out of any zone).
 * Returns a new node array, or null when its membership does not change.
 */
export function reparentOnDrop(
  nodes: FlowNode[],
  draggedId: string,
): FlowNode[] | null {
  const dragged = nodes.find((n) => n.id === draggedId);
  if (!dragged || dragged.type !== "device") return null;
  const target = zoneAtCentre(nodes, draggedId);
  if (
    target === dragged.parentId ||
    (target === undefined && !dragged.parentId)
  )
    return null;

  const zones = zoneRects(nodes);
  const from = dragged.parentId ? zones.get(dragged.parentId) : undefined;
  const to = target ? zones.get(target) : undefined;
  const position = {
    x: dragged.position.x + (from?.x ?? 0) - (to?.x ?? 0),
    y: dragged.position.y + (from?.y ?? 0) - (to?.y ?? 0),
  };
  const moved: DeviceFlowNode = { ...dragged, position };
  if (target) moved.parentId = target;
  else delete moved.parentId;

  const next = nodes.map((n) => (n.id === draggedId ? moved : n));
  // xyflow wants parents before children: zones first, otherwise stable order.
  return [
    ...next.filter((n) => n.type === "zone"),
    ...next.filter((n) => n.type !== "zone"),
  ];
}
