import { isAgentNode } from "./agentNode";
import type { CanvasDetail, Layout, Link, Node, Zone } from "../api/types";
import type { FaceplateService } from "./Faceplate";
import type { DeviceFlowNode, LinkFlowEdge, ZoneFlowNode } from "./flowTypes";

export function linkToEdge(l: Link): LinkFlowEdge {
  return {
    id: `l-${l.id}`,
    source: `n-${l.source_id}`,
    target: `n-${l.target_id}`,
    type: "link",
    data: {
      kind: l.kind,
      label: l.label,
      vlanId: l.vlan_id,
      speedMbps: l.speed_mbps,
      parallelIndex: 0,
      parallelCount: 1,
      ...(l.bond_id != null && l.member_count != null ? { bondMembers: l.member_count } : {}),
    },
    zIndex: 0,
  };
}

/** Gives edges that share an unordered node pair an index 0..n-1 and the group size n. */
export function assignParallel(edges: LinkFlowEdge[]): LinkFlowEdge[] {
  const key = (e: LinkFlowEdge) =>
    e.source < e.target ? `${e.source}|${e.target}` : `${e.target}|${e.source}`;
  const counts = new Map<string, number>();
  for (const e of edges) counts.set(key(e), (counts.get(key(e)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return edges.map((e) => {
    const k = key(e);
    const index = seen.get(k) ?? 0;
    seen.set(k, index + 1);
    const count = counts.get(k) ?? 1;
    if (!e.data) return e;
    if (e.data.parallelIndex === index && e.data.parallelCount === count) return e;
    return { ...e, data: { ...e.data, parallelIndex: index, parallelCount: count } };
  });
}

/** `meta.services` as `{name, port}` pairs; anything malformed is dropped. */
export function servicesFromMeta(meta: Record<string, unknown> | undefined): FaceplateService[] {
  const raw = meta?.services;
  if (!Array.isArray(raw)) return [];
  const out: FaceplateService[] = [];
  for (const s of raw) {
    if (typeof s !== "object" || s === null) continue;
    const { name, port } = s as Record<string, unknown>;
    if (typeof name !== "string" || name === "") continue;
    if (typeof port !== "number" || !Number.isInteger(port) || port < 0) continue;
    out.push({ name, port });
  }
  return out;
}

export function nodeToFlow(node: Node, zones: Zone[]): DeviceFlowNode {
  const zone =
    node.zone_id != null ? zones.find((z) => z.id === node.zone_id) : undefined;
  const flow: DeviceFlowNode = {
    id: `n-${node.id}`,
    type: "device",
    zIndex: 1,
    position: zone
      ? { x: node.x - zone.x, y: node.y - zone.y }
      : { x: node.x, y: node.y },
    data: {
      type: node.type,
      label: node.label,
      ip: node.ip,
      hostname: node.hostname,
      services: servicesFromMeta(node.meta),
      ...(isAgentNode(node) ? { agent: true } : {}),
      apiId: node.id,
    },
  };
  if (zone) flow.parentId = `z-${zone.id}`;
  return flow;
}

export function toFlow(detail: CanvasDetail): {
  nodes: (ZoneFlowNode | DeviceFlowNode)[];
  edges: LinkFlowEdge[];
} {
  const zones: ZoneFlowNode[] = detail.zones.map((z) => ({
    id: `z-${z.id}`,
    type: "zone",
    position: { x: z.x, y: z.y },
    style: { width: z.width, height: z.height },
    zIndex: -1,
    selectable: true,
    draggable: true,
    data: {
      name: z.name,
      kind: z.kind,
      vlanId: z.vlan_id,
      color: z.color,
      collapsed: z.collapsed,
      childCount: detail.nodes.filter((n) => n.zone_id === z.id).length,
      worst: undefined,
    },
  }));

  const devices: DeviceFlowNode[] = detail.nodes.map((n) =>
    nodeToFlow(n, detail.zones),
  );

  const nodeIds = new Set(detail.nodes.map((n) => n.id));
  const edges: LinkFlowEdge[] = detail.links
    .filter((l) => nodeIds.has(l.source_id) && nodeIds.has(l.target_id))
    .map(linkToEdge);

  return { nodes: [...zones, ...devices], edges: assignParallel(edges) };
}

type PositionedNode = ZoneFlowNode | DeviceFlowNode;

export function fromFlowPositions(nodes: PositionedNode[]): {
  nodes: Layout["nodes"];
  zones: Layout["zones"];
} {
  const zonePos = new Map<string, { x: number; y: number }>();
  for (const n of nodes) if (n.type === "zone") zonePos.set(n.id, n.position);

  const outNodes: Layout["nodes"] = [];
  const outZones: Layout["zones"] = [];
  for (const n of nodes) {
    if (n.type === "zone") {
      // The stored box wins: a collapsed zone is measured at chip size but keeps its box.
      const w = Number(n.style?.width ?? n.measured?.width ?? n.width ?? 0);
      const h = Number(n.style?.height ?? n.measured?.height ?? n.height ?? 0);
      outZones.push({
        id: Number(n.id.slice(2)),
        x: Math.round(n.position.x),
        y: Math.round(n.position.y),
        width: Math.round(w),
        height: Math.round(h),
        collapsed: !!n.data.collapsed,
      });
    } else {
      const parent = n.parentId ? zonePos.get(n.parentId) : undefined;
      outNodes.push({
        id: Number(n.id.slice(2)),
        x: Math.round(n.position.x + (parent?.x ?? 0)),
        y: Math.round(n.position.y + (parent?.y ?? 0)),
        zone_id: parent && n.parentId ? Number(n.parentId.slice(2)) : null,
      });
    }
  }
  return { nodes: outNodes, zones: outZones };
}

/** Applies an absolute layout to live flow nodes: zone boxes, and device positions relative to their zone. */
export function applyLayoutToFlow<T extends PositionedNode>(nodes: T[], layout: Layout): T[] {
  const zones = new Map(layout.zones.map((z) => [`z-${z.id}`, z]));
  const devices = new Map(layout.nodes.map((n) => [`n-${n.id}`, n]));
  return nodes.map((n) => {
    if (n.type === "zone") {
      const z = zones.get(n.id);
      if (!z) return n;
      return { ...n, position: { x: z.x, y: z.y }, style: { ...n.style, width: z.width, height: z.height } };
    }
    const d = devices.get(n.id);
    if (!d) return n;
    const parent = n.parentId ? zones.get(n.parentId) : undefined;
    return { ...n, position: { x: d.x - (parent?.x ?? 0), y: d.y - (parent?.y ?? 0) } };
  });
}
