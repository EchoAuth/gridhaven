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
  /** Agent-backed remote host. */
  agent?: boolean;
  apiId: number;
}

export interface ZoneNodeData extends Record<string, unknown> {
  name: string;
  kind: ZoneKind;
  vlanId: number | null;
  color: string;
  collapsed: boolean;
  childCount: number;
  worst: FaceplateStatus | undefined;
  /** Agent node counts; absent when the zone holds no agent nodes. */
  agents?: { total: number; online: number; offline: number };
  onToggle?: (id: string) => void;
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
  /** Set on links re-anchored to a collapsed zone: how many real links it stands for. */
  count?: number;
  /** Members of the bond this edge stands for (2 or more draws the badge). */
  bondMembers?: number;
  /** Flow ids of the real links behind a re-anchored edge. */
  memberIds?: string[];
}

export type DeviceFlowNode = Node<DeviceNodeData, "device">;
export type ZoneFlowNode = Node<ZoneNodeData, "zone">;
export type LinkFlowEdge = Edge<LinkEdgeData, "link">;
