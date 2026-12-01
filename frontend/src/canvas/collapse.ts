import type { FaceplateStatus } from "./Faceplate";
import type { DeviceFlowNode, LinkFlowEdge, ZoneFlowNode } from "./flowTypes";

export const CHIP_W = 200;
export const CHIP_H = 48;

type FlowNode = ZoneFlowNode | DeviceFlowNode;

const SEVERITY: Record<FaceplateStatus, number> = { ok: 0, unknown: 1, warn: 2, down: 3 };

/** The most severe status of a set: down > warn > unknown > ok. Undefined when none is known. */
export function worstStatus(statuses: (FaceplateStatus | undefined)[]): FaceplateStatus | undefined {
  let worst: FaceplateStatus | undefined;
  for (const s of statuses) {
    if (s === undefined) continue;
    if (worst === undefined || SEVERITY[s] > SEVERITY[worst]) worst = s;
  }
  return worst;
}

const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * The canvas as drawn when some zones are chips. Stored zone sizes are never touched:
 * only the returned copies change, so expanding restores the original box.
 */
export function collapseView<N extends FlowNode>(
  nodes: N[],
  edges: LinkFlowEdge[],
  collapsedZoneIds: Set<string>,
): { nodes: N[]; edges: LinkFlowEdge[] } {
  if (collapsedZoneIds.size === 0) return { nodes, edges };

  const zoneOf = new Map<string, string>();
  for (const n of nodes) {
    if (n.type === "device" && n.parentId && collapsedZoneIds.has(n.parentId)) zoneOf.set(n.id, n.parentId);
  }

  const outNodes = nodes.map((n): N => {
    if (n.type === "zone" && collapsedZoneIds.has(n.id)) {
      return {
        ...n,
        style: { ...n.style, width: CHIP_W, height: CHIP_H },
        measured: { width: CHIP_W, height: CHIP_H },
        data: { ...n.data, collapsed: true },
      };
    }
    if (zoneOf.has(n.id)) return { ...n, hidden: true };
    return n;
  });

  const outEdges: LinkFlowEdge[] = [];
  const merged = new Map<string, number>();
  for (const e of edges) {
    const from = zoneOf.get(e.source);
    const to = zoneOf.get(e.target);
    if (!from && !to) {
      outEdges.push(e);
      continue;
    }
    if (from && from === to) {
      outEdges.push({ ...e, hidden: true });
      continue;
    }
    const source = from ?? e.source;
    const target = to ?? e.target;
    const key = pair(source, target);
    const at = merged.get(key);
    if (at === undefined) {
      merged.set(key, outEdges.length);
      outEdges.push({
        ...e,
        source,
        target,
        data: e.data && { ...e.data, parallelIndex: 0, parallelCount: 1, count: 1, memberIds: [e.id] },
      });
      continue;
    }
    const first = outEdges[at]!;
    const members = [...(first.data?.memberIds ?? [first.id]), e.id];
    outEdges[at] = {
      ...first,
      deletable: false,
      data: first.data && {
        ...first.data,
        label: `${members.length} links`,
        speedMbps: null,
        count: members.length,
        memberIds: members,
      },
    };
  }
  return { nodes: outNodes, edges: outEdges };
}
