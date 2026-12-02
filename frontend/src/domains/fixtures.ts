import type { DnsRecord, Domain, Exposure } from "../api/types";

export const domain = (over: Partial<Domain> = {}): Domain => ({
  id: 1,
  canvas_id: 2,
  name: "example.net",
  registrar: "Gandi",
  expires_at: "2027-03-01T00:00:00Z",
  auto_renew: true,
  notes: "",
  days_left: 90,
  expiry_state: "ok",
  record_count: 3,
  ...over,
});

export const record = (over: Partial<DnsRecord> = {}): DnsRecord => ({
  id: 5,
  domain_id: 1,
  name: "nas",
  fqdn: "nas.example.net",
  type: "A",
  value: "10.0.0.5",
  ttl: 300,
  proxied: false,
  node_id: 10,
  node_label: "nas-01",
  notes: "",
  ...over,
});

export const exposure = (over: Partial<Exposure> = {}): Exposure => ({
  id: 1,
  canvas_id: 2,
  kind: "tunnel",
  hostname: "app.example.net",
  external_port: null,
  protocol: "https",
  node_id: 10,
  node_label: "nas",
  internal_port: 8080,
  intended: true,
  source: "manual",
  notes: "",
  last_seen_at: null,
  flags: [],
  flagged: false,
  ...over,
});
