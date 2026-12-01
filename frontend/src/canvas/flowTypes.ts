import type { Edge, Node } from "@xyflow/react";
import type { LinkKind, NodeType, ZoneKind } from "../api/types";
import type { FaceplateService, FaceplateStatus } from "./Faceplate";

export interface DeviceNodeData extends Record<string, unknown> {
  type: NodeType;
  label: string;
  ip: string;
  hostname: string;
  status?: FaceplateStatus;
  services: FaceplateService[];
  apiId: number;
}

export interface ZoneNodeData extends Record<string, unknown> {
  name: string;
  kind: ZoneKind;
  vlanId: number | null;
  color: string;
}

export interface LinkEdgeData extends Record<string, unknown> {
  kind: LinkKind;
  label: string;
  vlanId: number | null;
  speedMbps: number | null;
  parallelIndex: number;
  parallelCount: number;
  /** Placed label centre in flow coordinates; null: no free spot; absent: use the midpoint. */
  labelPos?: { x: number; y: number } | null;
  /** True when both endpoints are healthy: the stroke animates (motion allowed only). */
  flow?: boolean;
}

export type DeviceFlowNode = Node<DeviceNodeData, "device">;
export type ZoneFlowNode = Node<ZoneNodeData, "zone">;
export type LinkFlowEdge = Edge<LinkEdgeData, "link">;
