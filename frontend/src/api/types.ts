export type NodeType =
  | "server"
  | "vm"
  | "container"
  | "switch"
  | "router"
  | "ap"
  | "nas"
  | "iot"
  | "service";
export type LinkKind = "ethernet" | "wifi" | "vlan" | "virtual";
export type ZoneKind = "zone" | "vlan";

export interface Meta {
  app_name: string;
  version: string;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface Canvas {
  id: number;
  name: string;
  description: string;
  is_default: boolean;
  layout_saved: boolean;
  viewport: Viewport;
  node_count: number;
  link_count: number;
  created_at: string;
  updated_at: string;
}

export interface Zone {
  id: number;
  canvas_id: number;
  name: string;
  kind: ZoneKind;
  vlan_id: number | null;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  collapsed: boolean;
  created_at: string;
  updated_at: string;
}

export interface Node {
  id: number;
  canvas_id: number;
  zone_id: number | null;
  parent_id: number | null;
  type: NodeType;
  label: string;
  hostname: string;
  ip: string;
  mac: string;
  notes: string;
  x: number;
  y: number;
  meta: Record<string, unknown>;
  model_slug?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Link {
  id: number;
  canvas_id: number;
  source_id: number;
  target_id: number;
  kind: LinkKind;
  label: string;
  vlan_id: number | null;
  speed_mbps: number | null;
  bond_id?: number | null;
  member_count?: number;
  created_at: string;
  updated_at: string;
}

export interface CanvasDetail extends Canvas {
  zones: Zone[];
  nodes: Node[];
  links: Link[];
}

export interface Layout {
  viewport: Viewport;
  nodes: { id: number; x: number; y: number; zone_id?: number | null }[];
  zones: {
    id: number;
    x: number;
    y: number;
    width: number;
    height: number;
    collapsed?: boolean;
  }[];
}

export interface LayoutFile {
  format: "gridhaven.layout";
  version: 1;
  canvas_id: number;
  canvas_name: string;
  exported_at: string;
  layout: Layout;
}

export interface CanvasCreate {
  name: string;
  description?: string;
  is_default?: boolean;
}
export type CanvasUpdate = Partial<CanvasCreate>;

export interface ZoneCreate {
  name: string;
  kind?: ZoneKind;
  vlan_id?: number | null;
  color?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}
export type ZoneUpdate = Partial<ZoneCreate>;

export interface NodeCreate {
  type: NodeType;
  label: string;
  hostname?: string;
  ip?: string;
  mac?: string;
  notes?: string;
  x?: number;
  y?: number;
  zone_id?: number | null;
  parent_id?: number | null;
  meta?: Record<string, unknown>;
  model_slug?: string | null;
}
export type NodeUpdate = Partial<NodeCreate>;

export interface LinkCreate {
  source_id: number;
  target_id: number;
  kind?: LinkKind;
  label?: string;
  vlan_id?: number | null;
  speed_mbps?: number | null;
}
export type LinkUpdate = Partial<LinkCreate>;

export type CheckState = "up" | "down" | "unknown";

export interface NodeStatus {
  node_id: number;
  state: CheckState;
  checks: number;
  last_seen: string | null;
  last_change_at: string | null;
}

export type NodeEventKind =
  "created" | "down" | "up" | "ip_changed" | "deleted";

export interface NodeEvent {
  id: number;
  node_id: number | null;
  node_label: string;
  kind: NodeEventKind;
  detail: string | null;
  at: string;
}

export interface CanvasSummary {
  nodes: number;
  up: number;
  down: number;
  degraded: number;
  unknown: number;
  links: number;
  last_scan_at: string | null;
  last_scan_cidr: string | null;
}

export interface CheckStateEvent {
  type: "check_state";
  check_id: number;
  node_id: number;
  state: CheckState;
  previous: CheckState;
  at: string;
}

export type CheckKind = "icmp" | "tcp" | "http" | "agent";

export interface Check {
  id: number;
  node_id: number;
  kind: CheckKind;
  target: string;
  port: number | null;
  expect_status: number | null;
  keyword: string | null;
  interval_s: number;
  timeout_s: number;
  enabled: boolean;
  alert_enabled: boolean;
  alert_threshold: number;
  alert_recovery: boolean;
  alert_cooldown_s: number;
  alert_quiet_start: string | null;
  alert_quiet_end: string | null;
  alert_target_ids: number[] | null;
  fail_count: number;
  source: "server" | "agent";
  remote_key: string | null;
  last_state: CheckState;
  last_change_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CheckCreate {
  kind: CheckKind;
  target: string;
  port?: number | null;
  expect_status?: number | null;
  keyword?: string | null;
  interval_s?: number;
  timeout_s?: number;
  enabled?: boolean;
  alert_enabled?: boolean;
  alert_threshold?: number;
  alert_recovery?: boolean;
  alert_cooldown_s?: number;
  alert_quiet_start?: string | null;
  alert_quiet_end?: string | null;
  alert_target_ids?: number[] | null;
}
export type CheckUpdate = Partial<CheckCreate>;

export interface CheckResult {
  id: number;
  check_id: number;
  at: string;
  state: CheckState;
  latency_ms: number | null;
  detail: string;
}

export type ScanStatus = "queued" | "running" | "done" | "failed" | "cancelled";

export interface ScanJob {
  id: number;
  cidr: string;
  ports: number[];
  method: "nmap" | "python";
  status: ScanStatus;
  progress: number;
  hosts_found: number;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScanCreate {
  cidr: string;
  ports?: number[];
}

export type HostStatus = "pending" | "accepted" | "ignored";

export interface DiscoveredHost {
  id: number;
  job_id: number | null;
  source: string;
  ip: string;
  hostname: string | null;
  mac: string | null;
  vendor: string | null;
  open_ports: number[];
  suggested_type: NodeType;
  status: HostStatus;
  node_id: number | null;
  meta: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ProxmoxImportBody {
  base_url: string;
  token_id: string;
  secret: string;
  verify_tls: boolean;
}

export interface ProxmoxImportResult {
  created: number;
  updated: number;
  nodes: number;
  vms: number;
  containers: number;
  specs_updated: number;
}

export interface ProxmoxMeta {
  key: string;
  kind: "node" | "qemu" | "lxc";
  vmid: number | null;
  pve_node: string;
  parent_key: string | null;
  status: string;
  cpus: number | null;
  maxmem: number | null;
}

export interface AcceptBody {
  canvas_id: number;
  zone_id?: number | null;
  type?: NodeType;
  label?: string;
  x?: number;
  y?: number;
}

export interface BulkBody {
  ids: number[];
  action: "accept" | "ignore";
  canvas_id?: number;
}

export interface BulkResult {
  accepted: number[];
  ignored: number[];
  skipped: number[];
}

export type ImportFormat = "csv" | "json";
export type ImportMode = "skip" | "update";

export interface ImportRequest {
  canvas_id: number;
  format: ImportFormat;
  content: string;
  mode?: ImportMode;
  create_zones?: boolean;
  dry_run?: boolean;
}

export interface ImportSummary {
  create: number;
  update: number;
  skip: number;
  error: number;
  links: number;
  zones: number;
}

export type ImportAction = "create" | "update" | "skip" | "error";

export interface ImportRow {
  row: number;
  label: string;
  action: ImportAction;
  node_id: number | null;
  errors: string[];
  changes: Record<string, [unknown, unknown]>;
}

export interface ImportLink {
  source: string;
  target: string;
  action: "create" | "skip" | "error";
  errors: string[];
}

export interface ImportReport {
  dry_run: boolean;
  committed: boolean;
  summary: ImportSummary;
  rows: ImportRow[];
  links: ImportLink[];
  warnings: string[];
}

export interface PageSummary {
  id: number;
  slug: string;
  title: string;
  node_id: number | null;
  updated_at: string;
  rev: number;
}

export interface PageLink {
  slug: string;
  title: string | null;
  exists: boolean;
}

export interface PageRead extends PageSummary {
  body_md: string;
  created_at: string;
  links: PageLink[];
  backlinks: PageSummary[];
}

export interface RevisionSummary {
  rev: number;
  title: string;
  created_at: string;
  size: number;
}

export interface RevisionRead {
  rev: number;
  title: string;
  body_md: string;
  created_at: string;
}

export interface SearchResult {
  page_id: number;
  slug: string;
  title: string;
  snippet: string;
}

export interface PageCreate {
  title: string;
  body_md?: string;
  slug?: string;
  node_id?: number | null;
}

export interface PageUpdate {
  title: string;
  body_md: string;
  slug?: string;
  base_rev: number;
}

export interface AuthStatus {
  setup_required: boolean;
  setup_token_required?: boolean;
  authenticated: boolean;
  username: string | null;
  share: boolean;
}

export interface SetupBody {
  username: string;
  password: string;
  setup_token?: string;
}

export interface LoginBody {
  username: string;
  password: string;
}

export type TunnelState =
  "not_configured" | "unknown" | "connected" | "disconnected" | "unreachable";

export interface TunnelInfo {
  configured: boolean;
  state: TunnelState;
  connections: number | null;
  metrics_url: string | null;
  detail: string | null;
  checked_at: string;
}

export interface SystemInfo {
  app_name: string;
  version: string;
  python: string;
  database: string;
  data_dir: string;
  checks_enabled: boolean;
  uptime_s: number;
  started_at: string;
  tunnel: TunnelInfo;
}

export interface ApiTokenInfo {
  id: number;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

export interface ApiTokenCreated extends ApiTokenInfo {
  token: string;
}

export interface AgentSummary {
  id: number;
  name: string;
  hostname: string | null;
  version: string | null;
  last_seen_at: string | null;
  node_id: number | null;
  online: boolean;
  machine_id: string | null;
  outdated?: boolean;
}

export interface AgentRelease {
  latest_version: string | null;
  sha256: string | null;
  outdated: number;
  total: number;
  rollout_pct: number;
  rollout_source: "setting" | "env";
  eligible: number;
}

export type AgentHealth = "ok" | "warn" | "degraded" | "unknown";

export interface AgentDisk {
  mount: string;
  used_bytes?: number;
  total_bytes?: number;
  used_pct?: number;
}

export interface AgentMetric {
  at: string;
  cpu_pct: number | null;
  load1: number | null;
  mem_pct: number | null;
  swap_pct: number | null;
  uptime_s: number | null;
  net_rx_bps: number | null;
  net_tx_bps: number | null;
  disks: AgentDisk[];
  public_ip: string;
}

export interface AgentOverview extends AgentSummary {
  os: string;
  canvas_id: number | null;
  latest: AgentMetric | null;
  health: AgentHealth;
  problems: string[];
}

export interface AgentPoint {
  at: string;
  cpu_pct: number | null;
  mem_pct: number | null;
  cpu_max?: number | null;
  mem_max?: number | null;
}

export type AgentRange = "1h" | "24h" | "7d" | "30d";

export interface AgentDetail extends AgentOverview {
  history: AgentPoint[];
}

export interface AgentListParams {
  canvas_id?: number;
  problems?: boolean;
}

export type FleetStatus =
  "online" | "offline" | "ok" | "warn" | "degraded" | "unknown";

export interface FleetListParams {
  zone_id?: number;
  tag?: string;
  status?: FleetStatus;
  problems?: boolean;
}

export interface FleetSpark {
  cpu: (number | null)[];
  mem: (number | null)[];
}

export interface FleetRow extends AgentOverview {
  tags: string[];
  zone_id: number | null;
  zone_name: string | null;
  load1: number | null;
  cpu_pct: number | null;
  mem_pct: number | null;
  disk_pct: number | null;
  uptime_s: number | null;
  containers_up: number | null;
  containers_total: number | null;
  updates_pending: number;
  updates_security: number;
  cert_days_min: number | null;
  spark: FleetSpark;
}

export interface FleetCounters {
  total: number;
  online: number;
  offline: number;
  problems: number;
  need_updates: number;
  outdated?: number;
}

export interface FleetOut {
  counters: FleetCounters;
  rows: FleetRow[];
}

export interface AgentToken {
  id: number;
  name: string;
  prefix: string;
  tags: string[];
  canvas_id: number | null;
  enrolment_key_id: number | null;
  created_at: string;
  last_used_at: string | null;
  agent: AgentSummary | null;
}

export interface AgentTokenCreated extends AgentToken {
  token: string;
}

export interface EnrolmentKey {
  id: number;
  name: string;
  prefix: string;
  canvas_id: number | null;
  tags: string[];
  expires_at: string | null;
  max_uses: number | null;
  uses: number;
  created_at: string;
  last_used_at: string | null;
  usable: boolean;
}

export interface EnrolmentKeyCreated extends EnrolmentKey {
  key: string;
}

export interface AgentTokenCreate {
  name: string;
  canvas_id?: number | null;
  tags: string[];
}

export interface EnrolmentKeyCreate extends AgentTokenCreate {
  expires_at?: string;
  max_uses?: number;
}

export interface ShareState {
  enabled: boolean;
  created_at: string | null;
  key?: string;
}

export type CanvasPattern = "theme" | "dots" | "grid" | "lines" | "none";

export type LinkStyle = "curved" | "orthogonal";

export interface UiSettings {
  /** A theme id or "system". */
  theme: string;
  /** "theme" follows the active theme's pattern. */
  canvas_pattern: CanvasPattern;
  link_style: LinkStyle;
}

export type DeviceKind =
  | "switch"
  | "router"
  | "firewall"
  | "ap"
  | "patch_panel"
  | "nas"
  | "server"
  | "mini_pc";
export type PortType =
  "rj45" | "sfp" | "sfp_plus" | "sfp28" | "qsfp" | "console" | "mgmt" | "usb";

export interface PortGroup {
  id: string;
  type: PortType;
  count: number;
  start: number;
  rows: number;
  numbering: "sequential" | "odd_top";
  speed_mbps: number | null;
  poe: string;
}

export interface ExpandedPort {
  number: number;
  label: string;
  group: string;
  type: PortType;
  speed_mbps: number | null;
  poe: boolean;
  row: number;
  col: number;
}

export interface DeviceModelSummary {
  slug: string;
  vendor: string;
  name: string;
  kind: DeviceKind;
  height_u: number;
  port_count: number;
  builtin: boolean;
  family?: string | null;
  form_factor?: FormFactor | null;
  ram_max_gb?: number | null;
  has_25_bay?: boolean;
  max_nic_mbps?: number | null;
}

export type FormFactor =
  | "tiny"
  | "micro"
  | "mini"
  | "sff"
  | "desktop"
  | "tower"
  | "1u"
  | "2u"
  | "4u"
  | "desktop_switch"
  | "rack_switch";

export interface ModelFacets {
  vendors: string[];
  families: string[];
  form_factors: FormFactor[];
}

export interface ModelListParams {
  kind?: DeviceKind;
  q?: string;
  vendor?: string;
  family?: string;
  form_factor?: FormFactor;
  ram_min_gb?: number;
  bay_25?: boolean;
  nic_min_mbps?: number;
}

export interface CpuOption {
  name: string;
  cores?: number | null;
  threads?: number | null;
  base_ghz?: number | null;
  boost_ghz?: number | null;
  tdp_w?: number | null;
}

export interface ModelSpecs {
  family?: string | null;
  form_factor?: FormFactor | null;
  release_year?: number | null;
  cpu_options?: CpuOption[];
  ram?: {
    type?: string | null;
    slots?: number | null;
    max_gb?: number | null;
    speed_mts?: number | null;
  } | null;
  storage?: {
    m2_nvme?: number | null;
    m2_sata?: number | null;
    bays_25?: number | null;
    bays_35?: number | null;
    pcie?: string | null;
  } | null;
  nics?: Array<{ count: number; speed_mbps: number; chipset?: string | null }>;
  video?: string | null;
  usb?: string | null;
  power_w?: number | null;
  power_type?: "adapter" | "internal" | "poe" | null;
  poe_budget_w?: number | null;
  vpro_amt?: boolean | null;
  dimensions_mm?: {
    w?: number | null;
    d?: number | null;
    h?: number | null;
  } | null;
  weight_kg?: number | null;
  source?: string | null;
  verified?: boolean;
}

export interface DeviceModel extends DeviceModelSummary {
  specs?: ModelSpecs | null;
  groups: PortGroup[];
  ports: ExpandedPort[];
}

export interface DeviceModelBody {
  slug: string;
  vendor: string;
  name: string;
  kind: DeviceKind;
  height_u: number;
  groups: Array<Partial<PortGroup> & Pick<PortGroup, "id" | "type" | "count">>;
  specs?: ModelSpecs | null;
}

export type PortSource =
  "manual" | "cable" | "lldp" | "cdp" | "snmp" | "mac" | "arp";
export type PortState = "up" | "down" | "disabled" | "unknown";
export type PanelState = "known" | "unidentified" | "nolink";

export interface PortObservation {
  source: PortSource;
  state: PortState;
  speed_mbps: number | null;
  poe_watts: number | null;
  vlan_id: number | null;
  connected_node_id: number | null;
  connected_port_key: string | null;
  mac: string;
  remote_chassis_id: string;
  remote_port_id: string;
  remote_name: string;
  remote_ip: string;
  remote_macs: string[];
  observed_at: string;
}

export type ObservedSource = "lldp" | "cdp" | "mac" | "arp";

export interface ObservationItem {
  port: string;
  state?: PortState;
  speed_mbps?: number;
  poe_watts?: number;
  vlan_id?: number;
  description?: string;
  chassis_id?: string;
  port_id?: string;
  name?: string;
  ip?: string;
  macs?: string[];
}

export interface ObservationBatch {
  source: ObservedSource;
  replace?: boolean;
  observed_at?: string;
  items: ObservationItem[];
}

export interface IngestResult {
  accepted: number;
  resolved: number;
  unresolved: number;
  removed: number;
  rejected: Array<{ index: number; error: string }>;
}

export type SnmpVersion = "2c" | "3";

export interface SnmpConfigIn {
  enabled?: boolean;
  version: SnmpVersion;
  host?: string;
  port?: number;
  interval_s?: number;
  timeout_s?: number;
  community?: string;
  v3_user?: string;
  v3_auth_proto?: "none" | "sha" | "sha256";
  v3_auth_key?: string;
  v3_priv_proto?: "none" | "aes" | "aes256";
  v3_priv_key?: string;
}

export interface SnmpConfig {
  node_id: number;
  enabled: boolean;
  version: SnmpVersion;
  host: string;
  port: number;
  interval_s: number;
  timeout_s: number;
  v3_user: string;
  v3_auth_proto: "none" | "sha" | "sha256";
  v3_priv_proto: "none" | "aes" | "aes256";
  has_secret: boolean;
  last_poll_at: string | null;
  last_ok_at: string | null;
  last_error: string;
}

export interface SnmpTestResult {
  ok: boolean;
  sys_name: string;
  sys_descr: string;
  interfaces: number;
  error: string;
}

export interface PollResult {
  ok: boolean;
  error: string;
  ports_matched: number;
  ports_unmatched: string[];
  snmp: IngestResult | null;
  lldp: IngestResult | null;
  mac: IngestResult | null;
}

export interface UnresolvedNeighbour {
  node_id: number;
  node_label: string;
  port_key: string;
  source: PortSource;
  chassis_id: string;
  port_id: string;
  name: string;
  ip: string;
  macs: string[];
  observed_at: string;
}

export interface ResolveResult {
  checked: number;
  resolved: number;
}

export interface PortConnection {
  node_id: number;
  label: string;
  port_key: string | null;
}

export interface PortRow {
  key: string;
  group: string;
  number: number;
  label: string;
  type: PortType;
  poe_capable: boolean;
  state: PortState;
  speed_mbps: number | null;
  poe_watts: number | null;
  vlan_id: number | null;
  tagged_vlans: number[];
  description: string;
  connected: PortConnection | null;
  panel_state: PanelState;
  sources: PortObservation[];
}

export interface NodePorts {
  node_id: number;
  model_slug: string | null;
  ports: PortRow[];
}

export interface PortUpdate {
  state?: PortState;
  speed_mbps?: number | null;
  poe_watts?: number | null;
  vlan_id?: number | null;
  tagged_vlans?: number[];
  description?: string;
  connected_node_id?: number | null;
  connected_port_key?: string | null;
}

export type CableSide = "front" | "rear";

export interface CableEnd {
  node_id: number;
  port_key: string;
  side: CableSide;
}

export interface CableEndRead extends CableEnd {
  node_label: string;
}

export interface CableCreate {
  a: CableEnd;
  b: CableEnd;
  label?: string;
  color?: string;
}

export interface CableUpdate {
  label?: string;
  color?: string;
}

export interface Cable {
  id: number;
  canvas_id: number;
  a: CableEndRead;
  b: CableEndRead;
  link_id: number | null;
  bond_id: number | null;
  label: string;
  color: string;
  created_at: string;
  updated_at: string;
}

export type BondMode = "lacp" | "static" | "active-backup";

export interface BondCreate {
  name: string;
  mode?: BondMode;
  cable_ids: number[];
}

export interface BondUpdate {
  name?: string;
  mode?: BondMode;
  cable_ids?: number[];
}

export interface Bond {
  id: number;
  canvas_id: number;
  a_node_id: number;
  b_node_id: number;
  name: string;
  mode: BondMode;
  link_id: number | null;
  cable_ids: number[];
  created_at: string;
  updated_at: string;
}

export interface TraceHop {
  node_id: number;
  node_label: string;
  port_key: string;
  side: CableSide;
}

export interface CableTrace {
  hops: TraceHop[];
  cable_ids: number[];
  complete: boolean;
}

export interface UptimeWindow {
  pct: number | null;
  samples: number;
  coverage_s: number;
}

export type HistoryState = "up" | "down" | "none";

export interface HistoryBucket {
  start: string;
  state: HistoryState;
}

export interface ServiceRow {
  check_id: number;
  node_id: number;
  node_name: string;
  node_ip: string | null;
  node_type: NodeType;
  canvas_id: number;
  canvas_name: string;
  zone_id: number | null;
  zone_name: string | null;
  kind: CheckKind;
  target: string;
  port: number | null;
  agent: boolean;
  enabled: boolean;
  alert_enabled: boolean;
  interval_s: number;
  state: CheckState;
  last_change_at: string | null;
  last_at: string | null;
  last_latency_ms: number | null;
  last_detail: string;
  uptime: { h24: UptimeWindow; d7: UptimeWindow; d30: UptimeWindow };
  history: HistoryBucket[];
}

export interface ServiceParams {
  canvas_id?: number;
  state?: CheckState;
  kind?: CheckKind;
  q?: string;
}

export type HealthKind =
  "cert" | "pool" | "psu" | "sensor" | "disk" | "container" | "unit";
export type HealthState = "ok" | "warn" | "degraded" | "unknown";

export interface HealthItem {
  id: number;
  node_id: number;
  kind: HealthKind;
  name: string;
  source: string;
  data: Record<string, unknown>;
  state: HealthState;
  detail: string;
  observed_at: string | null;
  warn_override: number | null;
  crit_override: number | null;
  updated_at: string;
}

export interface HealthDeviceGroup {
  node_id: number;
  node_name: string;
  node_type: NodeType;
  canvas_id: number;
  canvas_name: string;
  state: HealthState;
  counts: Record<HealthState, number>;
  items: HealthItem[];
}

export interface HealthParams {
  canvas_id?: number;
  node_id?: number;
  kind?: HealthKind;
  problems?: boolean;
}

export interface HealthItemCreate {
  node_id: number;
  kind: HealthKind;
  name: string;
  data: Record<string, unknown>;
  warn_override?: number | null;
  crit_override?: number | null;
}

export interface HealthItemUpdate {
  name?: string;
  data?: Record<string, unknown>;
  warn_override?: number | null;
  crit_override?: number | null;
}

export interface HealthObservation {
  kind: HealthKind;
  name: string;
  data: Record<string, unknown>;
  observed_at?: string;
}

export interface HealthIngestBody {
  source: string;
  items: HealthObservation[];
}

export interface HealthIngestResult {
  created: number;
  updated: number;
}

export type AlertTargetKind =
  | "log"
  | "webhook"
  | "discord"
  | "slack"
  | "telegram"
  | "ntfy"
  | "gotify"
  | "smtp";

/** Secret fields by kind: url (webhook, discord, slack), token (telegram, ntfy, gotify), password (smtp). */
export interface AlertTargetSecret {
  url?: string;
  token?: string;
  password?: string;
}
export type AlertState = "open" | "resolved";
export type AlertMessageKind = "down" | "recovery" | "test";
export type AlertMessageStatus = "pending" | "sent" | "failed" | "cancelled";

export interface AlertTarget {
  id: number;
  name: string;
  kind: AlertTargetKind;
  enabled: boolean;
  config: Record<string, unknown>;
  secret_set: boolean;
  created_at: string;
}

export interface AlertTargetCreate {
  name: string;
  kind: AlertTargetKind;
  enabled?: boolean;
  config?: Record<string, unknown>;
  secret?: AlertTargetSecret;
}

export interface AlertTargetUpdate {
  name?: string;
  enabled?: boolean;
  config?: Record<string, unknown>;
  /** Omit to keep the stored secret. */
  secret?: AlertTargetSecret;
}

export interface AlertTargetTest {
  status: "sent" | "failed";
  detail: string;
  target_id?: number;
  target_name?: string;
}

export interface AlertRow {
  id: number;
  check_id: number;
  node_id: number;
  node_label: string;
  check_label: string;
  state: AlertState;
  opened_at: string;
  resolved_at: string | null;
  duration_s: number;
  root_alert_id: number | null;
  folded_count: number;
  alert_count: number;
  message_status: AlertMessageStatus | null;
}

export interface AlertMessage {
  id: number;
  target_name: string;
  kind: AlertMessageKind;
  status: AlertMessageStatus;
  attempts: number;
  last_error: string;
  sent_at: string | null;
}

export interface AlertDetail extends AlertRow {
  children: AlertRow[];
  messages: AlertMessage[];
}

export interface AlertSummary {
  services_with_alerts: number;
  services_total: number;
  open: number;
  targets_enabled: number;
  master_enabled: boolean;
}

export interface AlertParams {
  state?: AlertState | "all";
  limit?: number;
}

export type AlertRuleScope = "everything" | "zone" | "tag" | "service";

export interface AlertRule {
  id: number;
  name: string;
  enabled: boolean;
  scope: AlertRuleScope;
  zone_id: number | null;
  tag: string | null;
  check_id: number | null;
  /** null means every enabled target. */
  target_ids: number[] | null;
  created_at: string;
}

export interface AlertRuleCreate {
  name: string;
  enabled?: boolean;
  scope: AlertRuleScope;
  zone_id?: number | null;
  tag?: string | null;
  check_id?: number | null;
  target_ids?: number[] | null;
}

export type AlertRuleUpdate = Partial<AlertRuleCreate>;

/** Exactly one of check_ids, zone_id or tag; canvas_id narrows zone and tag. */
export interface AlertBulkSwitch {
  enabled: boolean;
  check_ids?: number[];
  zone_id?: number;
  tag?: string;
  canvas_id?: number;
}

export interface AlertBulkResult {
  updated: number;
  check_ids: number[];
}

export interface AlertMaster {
  enabled: boolean;
  source: "setting" | "env";
}

export type RackFace = "front" | "rear";

export interface RackUnit {
  id: number;
  rack_id: number;
  node_id: number;
  node_label: string;
  node_type: NodeType;
  model_slug: string | null;
  position_u: number;
  height_u: number;
  top_u: number;
  face: RackFace;
  power_draw_w: number | null;
}

export interface Rack {
  id: number;
  canvas_id: number;
  name: string;
  location: string;
  height_u: number;
  power_budget_w: number | null;
  notes: string;
  units: RackUnit[];
  used_u: number;
  free_u: number;
  power_draw_w: number;
  power_over_budget: boolean;
  created_at: string;
  updated_at: string;
}

export interface RackCreate {
  canvas_id: number;
  name: string;
  location?: string;
  height_u?: number;
  power_budget_w?: number | null;
  notes?: string;
}

export interface RackUpdate {
  name?: string;
  location?: string;
  height_u?: number;
  power_budget_w?: number | null;
  notes?: string;
}

export interface RackUnitCreate {
  node_id: number;
  position_u: number;
  height_u?: number;
  face?: RackFace;
  power_draw_w?: number | null;
}

export interface RackUnitUpdate {
  position_u?: number;
  height_u?: number;
  face?: RackFace;
  power_draw_w?: number | null;
}

export interface FloorPin {
  id: number;
  floor_plan_id: number;
  node_id: number | null;
  rack_id: number | null;
  x: number;
  y: number;
  label: string;
  target_label: string;
  target_type: "node" | "rack";
  node_type: string | null;
  status: "up" | "down" | "unknown" | null;
}

export interface FloorPlan {
  id: number;
  canvas_id: number;
  name: string;
  notes: string;
  has_image: boolean;
  image_url: string | null;
  image_mime: string | null;
  image_width: number | null;
  image_height: number | null;
  pins: FloorPin[];
  created_at: string;
  updated_at: string;
}

export interface FloorPlanCreate {
  canvas_id: number;
  name: string;
  notes?: string;
}

export type MediaKind = "photo" | "manual";

export interface MediaFile {
  id: number;
  node_id: number;
  node_name: string;
  kind: MediaKind;
  title: string;
  original_name: string;
  mime: string;
  size_bytes: number;
  sha256: string;
  created_at: string;
  url: string;
}

export interface MediaSummary {
  total_files: number;
  total_bytes: number;
  photos: number;
  manuals: number;
  devices_with_media: number;
}

export interface MediaUpdate {
  title?: string;
}

export interface FloorPlanUpdate {
  name?: string;
  notes?: string;
}

/** Exactly one of node_id or rack_id. */
export interface FloorPinCreate {
  node_id?: number;
  rack_id?: number;
  x: number;
  y: number;
  label?: string;
}

export interface FloorPinUpdate {
  x?: number;
  y?: number;
  label?: string;
}

export interface Vlan {
  id: number;
  canvas_id: number;
  vid: number;
  name: string;
  notes: string;
  subnet_count: number;
}

export interface VlanCreate {
  canvas_id: number;
  vid: number;
  name?: string;
  notes?: string;
}

export interface VlanUpdate {
  vid?: number;
  name?: string;
  notes?: string;
}

export interface Subnet {
  id: number;
  canvas_id: number;
  cidr: string;
  name: string;
  vlan_id: number | null;
  vlan_vid: number | null;
  gateway: string;
  dhcp_start: string;
  dhcp_end: string;
  notes: string;
  size: number;
  used: number;
  free: number;
  /** 0..1 */
  utilisation: number;
  conflict_count: number;
}

export interface SubnetCreate {
  canvas_id: number;
  cidr: string;
  name?: string;
  vlan_id?: number | null;
  gateway?: string;
  dhcp_start?: string;
  dhcp_end?: string;
  notes?: string;
}

export interface SubnetUpdate {
  cidr?: string;
  name?: string;
  vlan_id?: number | null;
  gateway?: string;
  dhcp_start?: string;
  dhcp_end?: string;
  notes?: string;
}

export type LeaseSource = "dhcp" | "manual";

export interface SubnetAddress {
  ip: string;
  node_id: number | null;
  node_label: string | null;
  node_type: NodeType | null;
  mac: string | null;
  lease_hostname: string | null;
  lease_expires_at: string | null;
  lease_source: LeaseSource | null;
  in_dhcp_range: boolean;
  is_gateway: boolean;
  conflict: boolean;
}

export type IpConflictKind =
  "duplicate_node_ip" | "lease_mac_mismatch" | "lease_duplicate_ip";

export interface IpConflict {
  ip: string;
  kind: IpConflictKind;
  node_ids: number[];
  macs: string[];
  detail: string;
}

export interface IpLease {
  id: number;
  canvas_id: number;
  ip: string;
  mac: string;
  hostname: string;
  expires_at: string | null;
  source: LeaseSource;
  imported_at: string;
}

export type LeaseFormat = "dnsmasq" | "isc" | "csv";

export interface LeaseImport {
  canvas_id: number;
  format: LeaseFormat;
  content: string;
  dry_run?: boolean;
}

export interface LeaseImportResult {
  created: number;
  updated: number;
  unchanged: number;
  errors: { line: number; message: string }[];
  leases: IpLease[];
}

export type DomainExpiryState =
  "ok" | "warning" | "critical" | "expired" | "unknown";

export interface Domain {
  id: number;
  canvas_id: number;
  name: string;
  registrar: string;
  expires_at: string | null;
  auto_renew: boolean;
  notes: string;
  days_left: number | null;
  expiry_state: DomainExpiryState;
  record_count: number;
}

export interface DomainCreate {
  canvas_id: number;
  name: string;
  registrar?: string;
  expires_at?: string | null;
  auto_renew?: boolean;
  notes?: string;
}

export interface DomainUpdate {
  name?: string;
  registrar?: string;
  expires_at?: string | null;
  auto_renew?: boolean;
  notes?: string;
}

export type DnsRecordType =
  "A" | "AAAA" | "CNAME" | "MX" | "TXT" | "NS" | "SRV" | "CAA";

export interface DnsRecord {
  id: number;
  domain_id: number;
  name: string;
  fqdn: string;
  type: DnsRecordType;
  value: string;
  ttl: number | null;
  proxied: boolean;
  node_id: number | null;
  node_label: string | null;
  notes: string;
}

export interface DnsRecordCreate {
  name?: string;
  type: DnsRecordType;
  value: string;
  ttl?: number | null;
  proxied?: boolean;
  node_id?: number | null;
  notes?: string;
}

export interface DnsRecordUpdate {
  name?: string;
  type?: DnsRecordType;
  value?: string;
  ttl?: number | null;
  proxied?: boolean;
  node_id?: number | null;
  notes?: string;
}

export type ExposureKind = "tunnel" | "port_forward" | "other";
export type ExposureProtocol = "tcp" | "udp" | "http" | "https";
export type ExposureSource = "manual" | "tunnel_ingress" | "check";
export type ExposureFlag =
  "unintended" | "no_target" | "admin_port" | "unknown_domain";

export interface Exposure {
  id: number;
  canvas_id: number;
  kind: ExposureKind;
  hostname: string;
  external_port: number | null;
  protocol: ExposureProtocol;
  node_id: number | null;
  node_label: string | null;
  internal_port: number | null;
  intended: boolean;
  source: ExposureSource;
  notes: string;
  last_seen_at: string | null;
  flags: ExposureFlag[];
  flagged: boolean;
}

export interface ExposureCreate {
  canvas_id: number;
  kind: ExposureKind;
  hostname?: string;
  external_port?: number | null;
  protocol?: ExposureProtocol;
  node_id?: number | null;
  internal_port?: number | null;
  intended?: boolean;
  source?: ExposureSource;
  notes?: string;
  last_seen_at?: string | null;
}

export interface ExposureUpdate {
  kind?: ExposureKind;
  hostname?: string;
  external_port?: number | null;
  protocol?: ExposureProtocol;
  node_id?: number | null;
  internal_port?: number | null;
  intended?: boolean;
  source?: ExposureSource;
  notes?: string;
  last_seen_at?: string | null;
}

export interface IngressImport {
  canvas_id: number;
  content: string;
  dry_run: boolean;
}

export interface IngressImportResult {
  created: number;
  unchanged: number;
  errors: { index: number; message: string }[];
  exposures: Exposure[];
}

export interface ExposuresFromChecksResult {
  created: number;
  exposures: Exposure[];
}

export type BackupStatus = "success" | "failed" | "running" | "unknown";
export type BackupState = "ok" | "warn" | "failed" | "unknown";
export type UpsState = "ok" | "warn" | "on_battery" | "unknown";
export type UpdateState = "security" | "pending" | "ok";

export interface BackupJobOut {
  id: number;
  node_id: number;
  node_label: string;
  name: string;
  tool: string;
  target: string;
  last_run_at: string | null;
  last_status: BackupStatus;
  last_size_bytes: number | null;
  max_age_hours: number;
  source: string;
  notes: string;
  age_hours: number | null;
  state: BackupState;
  created_at: string;
  updated_at: string;
}

export interface BackupJobCreate {
  node_id: number;
  name: string;
  tool?: string;
  target?: string;
  last_run_at?: string | null;
  last_status?: BackupStatus;
  last_size_bytes?: number | null;
  max_age_hours?: number;
  notes?: string;
}

export interface BackupJobUpdate {
  name?: string;
  tool?: string;
  target?: string;
  last_run_at?: string | null;
  last_status?: BackupStatus;
  last_size_bytes?: number | null;
  max_age_hours?: number;
  notes?: string;
}

export interface BackupNodeSummary {
  node_id: number;
  node_label: string;
  jobs: number;
  newest_success_at: string | null;
  worst_state: BackupState;
}

export interface UpsOut {
  id: number;
  node_id: number;
  node_label: string;
  name: string;
  load_pct: number | null;
  runtime_s: number | null;
  battery_pct: number | null;
  on_battery: boolean;
  observed_at: string | null;
  warn_runtime_s: number;
  source: string;
  notes: string;
  state: UpsState;
  created_at: string;
  updated_at: string;
}

export interface UpsCreate {
  node_id: number;
  name: string;
  load_pct?: number | null;
  runtime_s?: number | null;
  battery_pct?: number | null;
  on_battery?: boolean;
  observed_at?: string | null;
  warn_runtime_s?: number;
  notes?: string;
}

export interface UpsUpdate {
  name?: string;
  load_pct?: number | null;
  runtime_s?: number | null;
  battery_pct?: number | null;
  on_battery?: boolean;
  observed_at?: string | null;
  warn_runtime_s?: number;
  notes?: string;
}

export interface PendingUpdateOut {
  id: number;
  node_id: number;
  node_label: string;
  package: string;
  current_version: string;
  new_version: string;
  security: boolean;
  manager: string;
  observed_at: string | null;
  source: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface PendingUpdateCreate {
  node_id: number;
  package: string;
  current_version?: string;
  new_version?: string;
  security?: boolean;
  manager?: string;
  observed_at?: string | null;
  notes?: string;
}

export interface PendingUpdateUpdate {
  package?: string;
  current_version?: string;
  new_version?: string;
  security?: boolean;
  manager?: string;
  observed_at?: string | null;
  notes?: string;
}

export interface UpdateNodeSummary {
  node_id: number;
  node_label: string;
  total: number;
  security_count: number;
  state: UpdateState;
}

export interface OpsFilter {
  canvas_id?: number;
  node_id?: number;
}

export interface ConfigSnapshotOut {
  id: number;
  node_id: number;
  node_label: string;
  name: string;
  sha256: string;
  size_bytes: number;
  source: string;
  notes: string;
  created_at: string;
}

export interface ConfigSnapshotDetail extends ConfigSnapshotOut {
  content: string;
}

export interface ConfigCreateBody {
  name: string;
  content: string;
  notes?: string;
  source?: string;
}

export interface ConfigSnapshotUpdate {
  name?: string;
  notes?: string;
}

export interface ConfigCreateResult {
  snapshot: ConfigSnapshotOut;
  created: boolean;
}

export interface ConfigDiff {
  a: ConfigSnapshotOut;
  b: ConfigSnapshotOut;
  diff: string;
  added: number;
  removed: number;
  identical: boolean;
}

export interface ConfigFilter extends OpsFilter {
  name?: string;
}

/** Syslog severity: 0 emergency down to 7 debug. */
export interface LogEntryOut {
  id: number;
  node_id: number;
  node_label: string;
  ts: string;
  received_at: string;
  severity: number;
  facility: string;
  app: string;
  host: string;
  message: string;
  source: string;
}

export interface LogLine {
  ts?: string;
  severity?: number;
  facility?: string;
  app?: string;
  host?: string;
  message: string;
}

export interface LogBatch {
  source: string;
  entries: LogLine[];
}

export interface LogIngestResult {
  accepted: number;
  pruned: number;
}

export interface LogFilter extends OpsFilter {
  severity_max?: number;
  q?: string;
  app?: string;
  since?: string;
  before_id?: number;
  limit?: number;
}

export type SpecSource = "manual" | "agent" | "proxmox" | "snmp";
export type StorageKind = "nvme" | "sata_ssd" | "hdd" | "emmc" | "other";
export type StorageHealth = "ok" | "warn" | "failed" | "unknown";

export interface NodeStorageSpec {
  id: number;
  device: string;
  kind: StorageKind;
  size_gb: number;
  health: StorageHealth;
  source: SpecSource;
}

export interface NodeNicSpec {
  id: number;
  name: string;
  mac: string | null;
  speed_mbps: number | null;
  source: SpecSource;
}

export interface NodeSpecs {
  node_id: number;
  model_slug: string | null;
  cpu_model: string | null;
  cpu_cores: number | null;
  cpu_threads: number | null;
  ram_installed_gb: number | null;
  ram_slots_total: number | null;
  ram_slots_free: number | null;
  sources: Record<string, SpecSource>;
  storage: NodeStorageSpec[];
  nics: NodeNicSpec[];
  updated_at: string | null;
}

/** PUT body: fields present are set (null clears); absent fields are untouched. */
export interface NodeSpecsUpdate {
  cpu_model?: string | null;
  cpu_cores?: number | null;
  cpu_threads?: number | null;
  ram_installed_gb?: number | null;
  ram_slots_total?: number | null;
  ram_slots_free?: number | null;
  storage?: Pick<NodeStorageSpec, "device" | "size_gb">[] &
    Partial<Pick<NodeStorageSpec, "kind" | "health">>[];
  nics?: { name: string; mac?: string | null; speed_mbps?: number | null }[];
}

export interface HardwareListParams {
  zone_id?: number;
  tag?: string;
  sort?: "name" | "cores" | "ram" | "storage";
  dir?: "asc" | "desc";
}

export interface HardwareTotals {
  devices: number;
  with_specs: number;
  cores: number;
  threads: number;
  ram_gb: number;
  storage_gb: number;
}

export interface HardwareRow {
  node_id: number;
  name: string;
  canvas_id: number;
  zone_id: number | null;
  model_slug: string | null;
  cpu_model: string | null;
  cpu_cores: number | null;
  cpu_threads: number | null;
  ram_installed_gb: number | null;
  ram_slots_free: number | null;
  storage_gb: number;
  storage_count: number;
  nic_count: number;
}

export interface HardwareOut {
  totals: HardwareTotals;
  rows: HardwareRow[];
}
