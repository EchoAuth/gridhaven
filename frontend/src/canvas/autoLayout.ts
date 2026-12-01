import dagre from "@dagrejs/dagre";
import type { Layout, Link, Node, NodeType, Zone } from "../api/types";

// Only the fields the engine reads, so callers can pass live editor state as well as API rows.
// x and y are only read for children of a collapsed zone, which keep their relative positions.
type LNode = Pick<Node, "id" | "type" | "zone_id" | "parent_id"> & Partial<Pick<Node, "x" | "y">>;
type LLink = Pick<Link, "source_id" | "target_id">;
type LZone = Pick<Zone, "id"> & Partial<Pick<Zone, "collapsed" | "x" | "y" | "width" | "height">>;

export type Size = { w: number; h: number };

export const DEFAULT_SIZE: Size = { w: 200, h: 72 };
const RANK_SEP = 80;
const NODE_SEP = 48;
const ZONE_PAD = 24;
const ZONE_HEADER = 28;
const EMPTY_ZONE: Size = { w: 240, h: 120 };
/** A collapsed zone is arranged as this one box (the chip in collapse.ts). */
export const CHIP_SIZE: Size = { w: 200, h: 48 };

const RANK: Record<NodeType, number> = {
  router: 0,
  switch: 1,
  ap: 1,
  server: 2,
  nas: 2,
  vm: 3,
  container: 3,
  iot: 3,
  service: 4,
};

type Edge = [number, number];
type Placed = Map<string, { x: number; y: number; w: number; h: number }>;

/** Runs dagre on boxes (top-left origin out); node ids are strings. */
function arrange(boxes: Map<string, Size>, edges: [string, string][]): Placed {
  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: "TB",
    ranksep: RANK_SEP,
    nodesep: NODE_SEP,
    acyclicer: "greedy",
    marginx: 0,
    marginy: 0,
  });
  g.setDefaultEdgeLabel(() => ({}));
  // Even sizes keep every centre, and so every corner, on an integer: gaps stay exact.
  const even = (n: number) => 2 * Math.ceil(n / 2);
  const padded = new Map([...boxes].map(([id, s]) => [id, { w: even(s.w), h: even(s.h) }]));
  for (const [id, s] of padded) g.setNode(id, { width: s.w, height: s.h });
  for (const [a, b] of edges) g.setEdge(a, b);
  dagre.layout(g);
  const out: Placed = new Map();
  for (const [id, s] of padded) {
    const n = g.node(id);
    out.set(id, { x: n.x - s.w / 2, y: n.y - s.h / 2, w: s.w, h: s.h });
  }
  return out;
}

/** Orients each link and each unlinked parent pair from the lower rank to the higher. */
function orientedEdges(nodes: LNode[], links: LLink[]): Edge[] {
  const type = new Map(nodes.map((n) => [n.id, n.type]));
  const seen = new Set<string>();
  const out: Edge[] = [];
  const add = (a: number, b: number) => {
    if (a === b || !type.has(a) || !type.has(b)) return;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    const ra = RANK[type.get(a)!];
    const rb = RANK[type.get(b)!];
    out.push(ra <= rb ? [a, b] : [b, a]);
  };
  for (const l of links) add(l.source_id, l.target_id);
  for (const n of nodes) if (n.parent_id != null) add(n.parent_id, n.id);
  return out;
}

const key = (id: number) => `n${id}`;

/** Pure top-down tree layout: nodes inside zones, zones and loose nodes arranged above them. */
export function autoLayout(
  nodes: LNode[],
  links: LLink[],
  zones: LZone[],
  sizes?: Map<number, Size>,
): Layout {
  const viewport = { x: 0, y: 0, zoom: 1 };
  if (nodes.length === 0 && zones.length === 0) return { viewport, nodes: [], zones: [] };

  const sortedNodes = [...nodes].sort((a, b) => a.id - b.id);
  const sortedZones = [...zones].sort((a, b) => a.id - b.id);
  const sizeOf = (id: number): Size => sizes?.get(id) ?? DEFAULT_SIZE;
  const zoneIds = new Set(sortedZones.map((z) => z.id));
  const zoneOf = (n: LNode) => (n.zone_id != null && zoneIds.has(n.zone_id) ? n.zone_id : null);
  const edges = orientedEdges(sortedNodes, links);

  // Level 1: each zone's children, relative to the zone's top-left corner.
  const zoneSize = new Map<number, Size>();
  const local = new Map<number, { x: number; y: number }>();
  const stored = new Map<number, Size>();
  for (const z of sortedZones) {
    const kids = sortedNodes.filter((n) => zoneOf(n) === z.id);
    if (z.collapsed) {
      // A chip: one small box at level 2, children keep where they are inside the stored box.
      zoneSize.set(z.id, CHIP_SIZE);
      if (z.width && z.height) stored.set(z.id, { w: z.width, h: z.height });
      for (const n of kids) {
        local.set(n.id, { x: (n.x ?? 0) - (z.x ?? 0), y: (n.y ?? 0) - (z.y ?? 0) });
      }
      continue;
    }
    if (kids.length === 0) {
      zoneSize.set(z.id, EMPTY_ZONE);
      continue;
    }
    const ids = new Set(kids.map((n) => n.id));
    const placed = arrange(
      new Map(kids.map((n) => [key(n.id), sizeOf(n.id)])),
      edges.filter(([a, b]) => ids.has(a) && ids.has(b)).map(([a, b]) => [key(a), key(b)]),
    );
    const boxes = [...placed.values()];
    const minX = Math.min(...boxes.map((b) => b.x));
    const minY = Math.min(...boxes.map((b) => b.y));
    const maxX = Math.max(...boxes.map((b) => b.x + b.w));
    const maxY = Math.max(...boxes.map((b) => b.y + b.h));
    zoneSize.set(z.id, {
      w: Math.ceil(maxX - minX + 2 * ZONE_PAD),
      h: Math.ceil(maxY - minY + 2 * ZONE_PAD + ZONE_HEADER),
    });
    for (const n of kids) {
      const p = placed.get(key(n.id))!;
      local.set(n.id, { x: p.x - minX + ZONE_PAD, y: p.y - minY + ZONE_PAD + ZONE_HEADER });
    }
  }

  // Level 2: zones and unzoned nodes, edges collapsed to that level.
  const zoneKey = (id: number) => `z${id}`;
  const owner = new Map<number, string>();
  const top = new Map<string, Size>();
  for (const z of sortedZones) top.set(zoneKey(z.id), zoneSize.get(z.id)!);
  for (const n of sortedNodes) {
    const z = zoneOf(n);
    owner.set(n.id, z != null ? zoneKey(z) : key(n.id));
    if (z == null) top.set(key(n.id), sizeOf(n.id));
  }
  const seen = new Set<string>();
  const topEdges: [string, string][] = [];
  for (const [a, b] of edges) {
    const from = owner.get(a)!;
    const to = owner.get(b)!;
    if (from === to || seen.has(`${from}>${to}`)) continue;
    seen.add(`${from}>${to}`);
    topEdges.push([from, to]);
  }
  const placedTop = arrange(top, topEdges);

  const outZones: Layout["zones"] = sortedZones.map((z) => {
    const p = placedTop.get(zoneKey(z.id))!;
    const s = stored.get(z.id) ?? zoneSize.get(z.id)!;
    const out = { id: z.id, x: Math.round(p.x), y: Math.round(p.y), width: s.w, height: s.h };
    return z.collapsed ? { ...out, collapsed: true } : out;
  });
  const outNodes: Layout["nodes"] = sortedNodes.map((n) => {
    const z = zoneOf(n);
    if (z == null) {
      const p = placedTop.get(key(n.id))!;
      return { id: n.id, x: Math.round(p.x), y: Math.round(p.y), zone_id: null };
    }
    const zp = placedTop.get(zoneKey(z))!;
    const l = local.get(n.id)!;
    return {
      id: n.id,
      x: Math.round(zp.x) + Math.round(l.x),
      y: Math.round(zp.y) + Math.round(l.y),
      zone_id: z,
    };
  });
  return { viewport, nodes: outNodes, zones: outZones };
}
