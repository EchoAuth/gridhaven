import type { PortObservation, PortRow } from "../api/types";

export const obs = (over: Partial<PortObservation> = {}): PortObservation => ({
  source: "lldp",
  state: "up",
  speed_mbps: null,
  poe_watts: null,
  vlan_id: null,
  connected_node_id: null,
  connected_port_key: null,
  mac: "",
  remote_chassis_id: "",
  remote_port_id: "",
  remote_name: "",
  remote_ip: "",
  remote_macs: [],
  observed_at: new Date(Date.now() - 120_000).toISOString(),
  ...over,
});

export const portRow = (over: Partial<PortRow> = {}): PortRow => ({
  key: "lan:1",
  group: "lan",
  number: 1,
  label: "1",
  type: "rj45",
  poe_capable: false,
  state: "unknown",
  speed_mbps: null,
  poe_watts: null,
  vlan_id: null,
  tagged_vlans: [],
  description: "",
  connected: null,
  panel_state: "nolink",
  sources: [],
  ...over,
});
