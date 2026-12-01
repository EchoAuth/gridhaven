import { Background, BackgroundVariant, Controls, ReactFlow, useEdgesState, useNodesState } from "@xyflow/react";
import type { CanvasDetail, Link, Node, NodeType, Zone } from "../api/types";
import { edgeTypes, nodeTypes } from "../canvas/registry";
import { toFlow } from "../canvas/toFlow";
import "../canvas/flow.css";
import "./dev-flow.css";

const stamp = { created_at: "", updated_at: "" };

const zone = (id: number, name: string, kind: Zone["kind"], vlan: number | null, x: number, y: number, w: number, h: number): Zone => ({
  id, canvas_id: 1, name, kind, vlan_id: vlan, color: "", x, y, width: w, height: h, collapsed: false, ...stamp,
});

const dev = (id: number, type: NodeType, label: string, ip: string, x: number, y: number, zone_id: number | null): Node => ({
  id, canvas_id: 1, zone_id, parent_id: null, type, label, hostname: "", ip, mac: "", notes: "", x, y, meta: {}, ...stamp,
});

const link = (id: number, s: number, t: number, kind: Link["kind"], label = "", speed: number | null = null, vlan: number | null = null): Link => ({
  id, canvas_id: 1, source_id: s, target_id: t, kind, label, vlan_id: vlan, speed_mbps: speed, ...stamp,
});

const fixture: CanvasDetail = {
  id: 1,
  name: "fixture",
  description: "",
  is_default: false,
  layout_saved: true,
  viewport: { x: 0, y: 0, zoom: 1 },
  node_count: 7,
  link_count: 5,
  ...stamp,
  zones: [
    zone(1, "Core", "zone", null, 0, 0, 320, 300),
    zone(2, "Servers", "vlan", 20, 460, 0, 320, 300),
  ],
  nodes: [
    dev(1, "router", "opnsense", "10.0.1.1", 40, 56, 1),
    dev(2, "switch", "usw-24-poe", "10.0.1.2", 40, 176, 1),
    dev(3, "server", "pve-01", "10.0.20.11", 500, 56, 2),
    dev(4, "vm", "docker-host", "10.0.20.21", 500, 176, 2),
    dev(5, "ap", "unifi-u6-lite", "10.0.1.7", 40, 400, null),
    dev(6, "iot", "garage-sensor", "", 500, 400, null),
    dev(7, "nas", "tank", "10.0.20.40", 880, 120, null),
  ],
  links: [
    link(1, 1, 2, "ethernet", "", 1000),
    link(2, 2, 3, "vlan", "trunk", 10000, 20),
    link(3, 3, 4, "virtual"),
    link(4, 2, 5, "ethernet"),
    link(5, 5, 6, "wifi", "2.4 GHz"),
  ],
};

const initial = toFlow(fixture);

export default function DevFlow() {
  const [nodes, , onNodesChange] = useNodesState(initial.nodes);
  const [edges, , onEdgesChange] = useEdgesState(initial.edges);
  return (
    <div className="dev-flow">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="var(--line)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
