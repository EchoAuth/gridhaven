import type {
  IpConflict,
  IpLease,
  Subnet,
  SubnetAddress,
  Vlan,
} from "../api/types";

export const vlan = (over: Partial<Vlan> = {}): Vlan => ({
  id: 1,
  canvas_id: 2,
  vid: 10,
  name: "Servers",
  notes: "",
  subnet_count: 1,
  ...over,
});

export const subnet = (over: Partial<Subnet> = {}): Subnet => ({
  id: 1,
  canvas_id: 2,
  cidr: "10.0.0.0/24",
  name: "Lab LAN",
  vlan_id: 1,
  vlan_vid: 10,
  gateway: "10.0.0.1",
  dhcp_start: "10.0.0.100",
  dhcp_end: "10.0.0.200",
  notes: "",
  size: 254,
  used: 116,
  free: 138,
  utilisation: 0.4567,
  conflict_count: 0,
  ...over,
});

export const address = (over: Partial<SubnetAddress> = {}): SubnetAddress => ({
  ip: "10.0.0.5",
  node_id: 10,
  node_label: "nas-01",
  node_type: "nas",
  mac: "aa:bb:cc:00:00:05",
  lease_hostname: null,
  lease_expires_at: null,
  lease_source: null,
  in_dhcp_range: false,
  is_gateway: false,
  conflict: false,
  ...over,
});

export const conflict = (over: Partial<IpConflict> = {}): IpConflict => ({
  ip: "10.0.0.5",
  kind: "duplicate_node_ip",
  node_ids: [10, 11],
  macs: [],
  detail: "nas-01 and web-02 both use 10.0.0.5",
  ...over,
});

export const lease = (over: Partial<IpLease> = {}): IpLease => ({
  id: 7,
  canvas_id: 2,
  ip: "10.0.0.120",
  mac: "aa:bb:cc:00:01:20",
  hostname: "laptop",
  expires_at: null,
  source: "dhcp",
  imported_at: "2026-01-01T00:00:00Z",
  ...over,
});
