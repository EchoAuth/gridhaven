import type { Viewport } from "@xyflow/react";
import type { Layout } from "../api/types";
import type { DeviceFlowNode, ZoneFlowNode } from "./flowTypes";
import { fromFlowPositions } from "./toFlow";

export function buildLayout(nodes: (ZoneFlowNode | DeviceFlowNode)[], viewport: Viewport, collapsed?: Set<string>): Layout {
  const { nodes: n, zones } = fromFlowPositions(nodes);
  return {
    viewport: {
      x: Math.round(viewport.x),
      y: Math.round(viewport.y),
      zoom: Math.round(viewport.zoom * 100) / 100,
    },
    nodes: n,
    zones: collapsed ? zones.map((z) => ({ ...z, collapsed: collapsed.has(`z-${z.id}`) })) : zones,
  };
}
