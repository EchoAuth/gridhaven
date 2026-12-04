import type {
  AgentDetail,
  AgentRange,
  AgentListParams,
  AgentRelease,
  FleetListParams,
  HardwareListParams,
  HardwareOut,
  NodeSpecs,
  NodeSpecsUpdate,
  FleetOut,
  AgentOverview,
  AgentSummary,
  AgentToken,
  AgentTokenCreate,
  AgentTokenCreated,
  EnrolmentKey,
  EnrolmentKeyCreate,
  EnrolmentKeyCreated,
  Canvas,
  CanvasCreate,
  CanvasDetail,
  CanvasSummary,
  NodeEvent,
  CanvasUpdate,
  Check,
  CheckCreate,
  CheckResult,
  CheckUpdate,
  ServiceParams,
  AlertDetail,
  AlertBulkResult,
  AlertBulkSwitch,
  AlertMaster,
  AlertParams,
  AlertRule,
  AlertRuleCreate,
  AlertRuleUpdate,
  AlertRow,
  AlertSummary,
  AlertTarget,
  AlertTargetCreate,
  AlertTargetTest,
  AlertTargetUpdate,
  HealthDeviceGroup,
  HealthIngestBody,
  HealthIngestResult,
  HealthItem,
  HealthItemCreate,
  HealthItemUpdate,
  HealthParams,
  ServiceRow,
  AcceptBody,
  ApiTokenCreated,
  ApiTokenInfo,
  AuthStatus,
  ShareState,
  UiSettings,
  SystemInfo,
  LoginBody,
  SetupBody,
  BulkBody,
  BulkResult,
  DiscoveredHost,
  HostStatus,
  ImportReport,
  ImportRequest,
  ProxmoxImportBody,
  ProxmoxImportResult,
  ScanCreate,
  ScanJob,
  Layout,
  LayoutFile,
  Link,
  LinkCreate,
  LinkUpdate,
  Meta,
  DeviceModel,
  DeviceModelBody,
  DeviceModelSummary,
  ModelFacets,
  ModelListParams,
  Bond,
  BondCreate,
  BondUpdate,
  Cable,
  CableCreate,
  CableTrace,
  CableUpdate,
  IngestResult,
  NodePorts,
  ObservationBatch,
  PollResult,
  SnmpConfig,
  SnmpConfigIn,
  SnmpTestResult,
  UnresolvedNeighbour,
  PortRow,
  FloorPin,
  FloorPinCreate,
  FloorPinUpdate,
  FloorPlan,
  FloorPlanCreate,
  FloorPlanUpdate,
  MediaFile,
  MediaKind,
  MediaSummary,
  MediaUpdate,
  Rack,
  RackCreate,
  RackUnit,
  RackUnitCreate,
  RackUnitUpdate,
  RackUpdate,
  IpConflict,
  IpLease,
  LeaseImport,
  LeaseImportResult,
  DnsRecord,
  DnsRecordCreate,
  DnsRecordUpdate,
  BackupJobCreate,
  BackupJobOut,
  BackupJobUpdate,
  BackupNodeSummary,
  Domain,
  DomainCreate,
  DomainUpdate,
  OpsFilter,
  PendingUpdateCreate,
  PendingUpdateOut,
  PendingUpdateUpdate,
  UpdateNodeSummary,
  UpsCreate,
  UpsOut,
  UpsUpdate,
  ConfigCreateBody,
  ConfigCreateResult,
  ConfigDiff,
  ConfigFilter,
  ConfigSnapshotDetail,
  ConfigSnapshotOut,
  ConfigSnapshotUpdate,
  LogBatch,
  LogEntryOut,
  LogFilter,
  LogIngestResult,
  Exposure,
  ExposureCreate,
  ExposureUpdate,
  ExposuresFromChecksResult,
  IngressImport,
  IngressImportResult,
  Subnet,
  SubnetAddress,
  SubnetCreate,
  SubnetUpdate,
  Vlan,
  VlanCreate,
  VlanUpdate,
  PortUpdate,
  ResolveResult,
  Node,
  NodeCreate,
  PageCreate,
  SearchResult,
  PageRead,
  RevisionRead,
  RevisionSummary,
  PageSummary,
  PageUpdate,
  NodeStatus,
  NodeUpdate,
  Zone,
  ZoneCreate,
  ZoneUpdate,
} from "./types";

export class ApiError extends Error {
  status: number;
  detail: unknown;
  /** The raw parsed JSON error body, when there was one. */
  body: unknown;

  constructor(
    status: number,
    message: string,
    detail: unknown,
    body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.body = body;
  }
}

function describeDetail(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail.map((item) => {
      if (item && typeof item === "object") {
        const { loc, msg } = item as { loc?: unknown[]; msg?: unknown };
        const field = Array.isArray(loc)
          ? loc
              .filter((p) => p !== "body" && p !== "query" && p !== "path")
              .join(".")
          : "";
        const text = typeof msg === "string" ? msg : JSON.stringify(item);
        return field ? `${field}: ${text}` : text;
      }
      return String(item);
    });
    if (parts.length) return parts.join("; ");
  }
  return fallback;
}

let shareKey: string | null = null;
let unauthorizedCb: (() => void) | null = null;

/** While set, every request carries the share key and the event stream is opened with it. */
export function setShareKey(key: string | null): void {
  shareKey = key;
}

export function getShareKey(): string | null {
  return shareKey;
}

/** Registers the handler called on a 401 from any non-auth path; returns an unregister function. */
export function onUnauthorized(cb: (() => void) | null): () => void {
  unauthorizedCb = cb;
  return () => {
    if (unauthorizedCb === cb) unauthorizedCb = null;
  };
}

export function eventsUrl(): string {
  return shareKey
    ? `/api/events?share=${encodeURIComponent(shareKey)}`
    : "/api/events";
}

async function send(
  method: string,
  path: string,
  body: unknown,
  accept: string | null,
  onResponse?: (res: Response) => void,
  rawBody?: Blob | FormData,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (shareKey) headers["X-Share-Key"] = shareKey;
  if (accept) headers["Accept"] = accept;
  const init: RequestInit = { method, credentials: "same-origin", headers };
  if (rawBody !== undefined) {
    init.body = rawBody;
    // A FormData body needs no header: the browser adds the multipart boundary.
    if (rawBody instanceof Blob) headers["Content-Type"] = rawBody.type;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`/api${path}`, init);
  onResponse?.(res);
  if (res.ok) return res;
  if (res.status === 401 && !path.startsWith("/auth/")) unauthorizedCb?.();
  let detail: unknown;
  let raw: unknown;
  try {
    raw = await res.json();
    detail = (raw as { detail?: unknown } | null)?.detail;
  } catch {
    detail = undefined;
  }
  throw new ApiError(
    res.status,
    describeDetail(detail, res.statusText || `Request failed (${res.status})`),
    detail,
    raw,
  );
}

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  onResponse?: (res: Response) => void,
): Promise<T> {
  const res = await send(method, path, body, null, onResponse);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Like `request`, but resolves the response body as text (YAML export). */
export async function requestText(
  method: string,
  path: string,
): Promise<string> {
  return (
    await send(method, path, undefined, "text/yaml, text/plain", undefined)
  ).text();
}

function children<T, C, U>(plural: string) {
  return {
    list: (canvasId: number) =>
      request<T[]>("GET", `/canvases/${canvasId}/${plural}`),
    create: (canvasId: number, b: C) =>
      request<T>("POST", `/canvases/${canvasId}/${plural}`, b),
    update: (id: number, b: U) => request<T>("PATCH", `/${plural}/${id}`, b),
    remove: (id: number) => request<void>("DELETE", `/${plural}/${id}`),
  };
}

const isReport = (b: unknown): b is ImportReport =>
  !!b && typeof b === "object" && "summary" in b && "rows" in b;

/** A rejected commit answers 422 with the report itself: resolve it, throw anything else. */
async function runImport(body: ImportRequest): Promise<ImportReport> {
  try {
    return await request<ImportReport>("POST", "/imports", body);
  } catch (e) {
    if (e instanceof ApiError && e.status === 422 && isReport(e.body))
      return e.body;
    throw e;
  }
}

function healthQuery(params: HealthParams): string {
  const qs = new URLSearchParams();
  if (params.canvas_id !== undefined)
    qs.set("canvas_id", String(params.canvas_id));
  if (params.node_id !== undefined) qs.set("node_id", String(params.node_id));
  if (params.kind) qs.set("kind", params.kind);
  if (params.problems) qs.set("problems", "1");
  return qs.toString();
}

function opsQuery(f: OpsFilter, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams();
  if (f.canvas_id !== undefined) p.set("canvas_id", String(f.canvas_id));
  if (f.node_id !== undefined) p.set("node_id", String(f.node_id));
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  const qs = p.toString();
  return qs ? `?${qs}` : "";
}

function hardwareQuery(params: HardwareListParams): string {
  const qs = new URLSearchParams();
  if (params.zone_id !== undefined) qs.set("zone_id", String(params.zone_id));
  if (params.tag) qs.set("tag", params.tag);
  if (params.sort) qs.set("sort", params.sort);
  if (params.dir) qs.set("dir", params.dir);
  const s = qs.toString();
  return s ? `?${s}` : "";
}

/** Download link for the hardware CSV; carries the share key when one is set. */
export function hardwareCsvUrl(params: HardwareListParams = {}): string {
  const q = hardwareQuery(params);
  if (!shareKey) return `/api/hardware.csv${q}`;
  return `/api/hardware.csv${q}${q ? "&" : "?"}share=${encodeURIComponent(shareKey)}`;
}

export const getNodeSpecs = (nodeId: number) =>
  request<NodeSpecs>("GET", `/nodes/${nodeId}/specs`);
export const putNodeSpecs = (nodeId: number, body: NodeSpecsUpdate) =>
  request<NodeSpecs>("PUT", `/nodes/${nodeId}/specs`, body);
export const listHardware = (params: HardwareListParams = {}) =>
  request<HardwareOut>("GET", `/hardware${hardwareQuery(params)}`);

export const api = {
  auth: {
    status: () => request<AuthStatus>("GET", "/auth/status"),
    setup: (b: SetupBody) =>
      request<{ username: string }>("POST", "/auth/setup", b),
    login: (b: LoginBody) =>
      request<{ username: string }>("POST", "/auth/login", b),
    logout: () => request<void>("POST", "/auth/logout"),
  },
  system: { get: () => request<SystemInfo>("GET", "/system") },
  tokens: {
    list: () => request<ApiTokenInfo[]>("GET", "/tokens"),
    create: (name: string) =>
      request<ApiTokenCreated>("POST", "/tokens", { name }),
    revoke: (id: number) => request<void>("DELETE", `/tokens/${id}`),
  },
  agentTokens: {
    list: () => request<AgentToken[]>("GET", "/agent-tokens"),
    create: (b: AgentTokenCreate) =>
      request<AgentTokenCreated>("POST", "/agent-tokens", b),
    revoke: (id: number) => request<void>("DELETE", `/agent-tokens/${id}`),
    rotate: (id: number) =>
      request<AgentTokenCreated>("POST", `/agent-tokens/${id}/rotate`),
  },
  agentRelease: () => request<AgentRelease>("GET", "/agent-release"),
  setAgentRollout: (pct: number) =>
    request<AgentRelease>("PUT", "/agent-release/rollout", {
      rollout_pct: pct,
    }),
  fleet: {
    list: (params: FleetListParams = {}) => {
      const qs = new URLSearchParams();
      if (params.zone_id !== undefined)
        qs.set("zone_id", String(params.zone_id));
      if (params.tag) qs.set("tag", params.tag);
      if (params.status) qs.set("status", params.status);
      if (params.problems) qs.set("problems", "true");
      const s = qs.toString();
      return request<FleetOut>("GET", s ? `/fleet?${s}` : "/fleet");
    },
  },
  agents: {
    rename: (id: number, name: string) =>
      request<AgentSummary>("PATCH", `/agents/${id}`, { name }),
    list: (params: AgentListParams = {}) => {
      const qs = new URLSearchParams();
      if (params.canvas_id !== undefined)
        qs.set("canvas_id", String(params.canvas_id));
      if (params.problems) qs.set("problems", "true");
      const s = qs.toString();
      return request<AgentOverview[]>("GET", s ? `/agents?${s}` : "/agents");
    },
    forNode: (nodeId: number, range?: AgentRange) =>
      request<AgentDetail>(
        "GET",
        range
          ? `/nodes/${nodeId}/agent?range=${range}`
          : `/nodes/${nodeId}/agent`,
      ),
  },
  enrolmentKeys: {
    list: () => request<EnrolmentKey[]>("GET", "/enrolment-keys"),
    create: (b: EnrolmentKeyCreate) =>
      request<EnrolmentKeyCreated>("POST", "/enrolment-keys", b),
    revoke: (id: number) => request<void>("DELETE", `/enrolment-keys/${id}`),
  },
  share: {
    get: () => request<ShareState>("GET", "/share"),
    /** Also used to rotate the key: the old one stops working. */
    enable: () => request<ShareState>("POST", "/share"),
    disable: () => request<void>("DELETE", "/share"),
  },
  settings: {
    getUi: () => request<UiSettings>("GET", "/settings/ui"),
    putUi: (b: Partial<UiSettings>) =>
      request<UiSettings>("PUT", "/settings/ui", b),
  },
  imports: { run: runImport },
  meta: () => request<Meta>("GET", "/meta"),
  canvases: {
    list: () => request<Canvas[]>("GET", "/canvases"),
    get: (id: number) => request<CanvasDetail>("GET", `/canvases/${id}`),
    create: (b: CanvasCreate) => request<Canvas>("POST", "/canvases", b),
    update: (id: number, b: CanvasUpdate) =>
      request<Canvas>("PATCH", `/canvases/${id}`, b),
    remove: (id: number) => request<void>("DELETE", `/canvases/${id}`),
    /** `onFileName` receives the server's attachment name, when it sends one. */
    exportLayout: (id: number, onFileName?: (name: string) => void) =>
      request<LayoutFile>(
        "GET",
        `/canvases/${id}/layout/export`,
        undefined,
        (res) => {
          const m = /filename="([^"]+)"/.exec(
            res.headers.get("Content-Disposition") ?? "",
          );
          if (m && onFileName) onFileName(m[1]);
        },
      ),
    importLayout: (id: number, file: LayoutFile) =>
      request<Layout>("POST", `/canvases/${id}/layout/import`, file),
    status: (id: number) =>
      request<NodeStatus[]>("GET", `/canvases/${id}/status`),
    summary: (id: number) =>
      request<CanvasSummary>("GET", `/canvases/${id}/summary`),
    changes: (id: number, limit = 20) =>
      request<NodeEvent[]>("GET", `/canvases/${id}/changes?limit=${limit}`),
    getLayout: (id: number) => request<Layout>("GET", `/canvases/${id}/layout`),
    putLayout: (id: number, b: Layout) =>
      request<Layout>("PUT", `/canvases/${id}/layout`, b),
  },
  pages: {
    list: (q?: string) =>
      request<PageSummary[]>(
        "GET",
        `/pages${q ? `?q=${encodeURIComponent(q)}` : ""}`,
      ),
    search: (q: string, limit = 20) =>
      request<SearchResult[]>(
        "GET",
        `/search?q=${encodeURIComponent(q)}&limit=${limit}`,
      ),
    forNode: (nodeId: number) =>
      request<PageRead>("GET", `/nodes/${nodeId}/page`),
    create: (b: PageCreate) => request<PageRead>("POST", "/pages", b),
    getBySlug: (slug: string) =>
      request<PageRead>("GET", `/pages/by-slug/${encodeURIComponent(slug)}`),
    update: (id: number, b: PageUpdate) =>
      request<PageRead>("PUT", `/pages/${id}`, b),
    remove: (id: number) => request<void>("DELETE", `/pages/${id}`),
    revisions: (id: number) =>
      request<RevisionSummary[]>("GET", `/pages/${id}/revisions`),
    revision: (id: number, rev: number) =>
      request<RevisionRead>("GET", `/pages/${id}/revisions/${rev}`),
    restore: (id: number, rev: number, baseRev: number) =>
      request<PageRead>("POST", `/pages/${id}/revisions/${rev}/restore`, {
        base_rev: baseRev,
      }),
  },
  models: {
    list: (params?: ModelListParams) => {
      const q = new URLSearchParams();
      if (params?.kind) q.set("kind", params.kind);
      if (params?.q) q.set("q", params.q);
      if (params?.vendor) q.set("vendor", params.vendor);
      if (params?.family) q.set("family", params.family);
      if (params?.form_factor) q.set("form_factor", params.form_factor);
      if (params?.ram_min_gb) q.set("ram_min_gb", String(params.ram_min_gb));
      if (params?.bay_25) q.set("bay_25", "true");
      if (params?.nic_min_mbps)
        q.set("nic_min_mbps", String(params.nic_min_mbps));
      const qs = q.toString();
      return request<DeviceModelSummary[]>(
        "GET",
        `/models${qs ? `?${qs}` : ""}`,
      );
    },
    facets: () => request<ModelFacets>("GET", "/models/facets"),
    get: (slug: string) =>
      request<DeviceModel>("GET", `/models/${encodeURIComponent(slug)}`),
    create: (b: DeviceModelBody) => request<DeviceModel>("POST", "/models", b),
    update: (slug: string, b: DeviceModelBody) =>
      request<DeviceModel>("PUT", `/models/${encodeURIComponent(slug)}`, b),
    remove: (slug: string) =>
      request<void>("DELETE", `/models/${encodeURIComponent(slug)}`),
    clone: (slug: string, b: { slug: string; name: string }) =>
      request<DeviceModel>(
        "POST",
        `/models/${encodeURIComponent(slug)}/clone`,
        b,
      ),
    exportYaml: (slug: string) =>
      requestText("GET", `/models/${encodeURIComponent(slug)}/yaml`),
    importYaml: (b: { yaml: string; overwrite?: boolean }) =>
      request<DeviceModel>("POST", "/models/import", {
        yaml: b.yaml,
        overwrite: b.overwrite ?? false,
      }),
  },
  listPorts: (nodeId: number) =>
    request<NodePorts>("GET", `/nodes/${nodeId}/ports`),
  putPort: (nodeId: number, group: string, number: number, b: PortUpdate) =>
    request<PortRow>(
      "PUT",
      `/nodes/${nodeId}/ports/${encodeURIComponent(group)}/${number}`,
      b,
    ),
  deletePort: (nodeId: number, group: string, number: number) =>
    request<void>(
      "DELETE",
      `/nodes/${nodeId}/ports/${encodeURIComponent(group)}/${number}`,
    ),
  ingestObservations: (nodeId: number, b: ObservationBatch) =>
    request<IngestResult>("POST", `/nodes/${nodeId}/ports/observations`, b),
  getSnmp: (nodeId: number) =>
    request<SnmpConfig>("GET", `/nodes/${nodeId}/snmp`),
  putSnmp: (nodeId: number, b: SnmpConfigIn) =>
    request<SnmpConfig>("PUT", `/nodes/${nodeId}/snmp`, b),
  deleteSnmp: (nodeId: number) =>
    request<void>("DELETE", `/nodes/${nodeId}/snmp`),
  testSnmp: (nodeId: number) =>
    request<SnmpTestResult>("POST", `/nodes/${nodeId}/snmp/test`),
  pollSnmp: (nodeId: number) =>
    request<PollResult>("POST", `/nodes/${nodeId}/snmp/poll`),
  unresolvedNeighbours: (canvasId: number) =>
    request<UnresolvedNeighbour[]>(
      "GET",
      `/canvases/${canvasId}/neighbours/unresolved`,
    ),
  resolveNeighbours: (canvasId: number) =>
    request<ResolveResult>("POST", `/canvases/${canvasId}/neighbours/resolve`),
  listCables: (canvasId: number) =>
    request<Cable[]>("GET", `/canvases/${canvasId}/cables`),
  createCable: (canvasId: number, b: CableCreate) =>
    request<Cable>("POST", `/canvases/${canvasId}/cables`, b),
  updateCable: (id: number, b: CableUpdate) =>
    request<Cable>("PATCH", `/cables/${id}`, b),
  deleteCable: (id: number) => request<void>("DELETE", `/cables/${id}`),
  listBonds: (canvasId: number) =>
    request<Bond[]>("GET", `/canvases/${canvasId}/bonds`),
  createBond: (canvasId: number, b: BondCreate) =>
    request<Bond>("POST", `/canvases/${canvasId}/bonds`, b),
  updateBond: (id: number, b: BondUpdate) =>
    request<Bond>("PATCH", `/bonds/${id}`, b),
  deleteBond: (id: number) => request<void>("DELETE", `/bonds/${id}`),
  listRacks: (canvasId: number) =>
    request<Rack[]>("GET", `/racks?canvas_id=${canvasId}`),
  getRack: (id: number) => request<Rack>("GET", `/racks/${id}`),
  createRack: (b: RackCreate) => request<Rack>("POST", "/racks", b),
  updateRack: (id: number, b: RackUpdate) =>
    request<Rack>("PATCH", `/racks/${id}`, b),
  deleteRack: (id: number) => request<void>("DELETE", `/racks/${id}`),
  mountRackUnit: (rackId: number, b: RackUnitCreate) =>
    request<RackUnit>("POST", `/racks/${rackId}/units`, b),
  updateRackUnit: (rackId: number, unitId: number, b: RackUnitUpdate) =>
    request<RackUnit>("PATCH", `/racks/${rackId}/units/${unitId}`, b),
  unmountRackUnit: (rackId: number, unitId: number) =>
    request<void>("DELETE", `/racks/${rackId}/units/${unitId}`),
  listFloorPlans: (canvasId: number) =>
    request<FloorPlan[]>("GET", `/floor-plans?canvas_id=${canvasId}`),
  getFloorPlan: (id: number) => request<FloorPlan>("GET", `/floor-plans/${id}`),
  createFloorPlan: (b: FloorPlanCreate) =>
    request<FloorPlan>("POST", "/floor-plans", b),
  updateFloorPlan: (id: number, b: FloorPlanUpdate) =>
    request<FloorPlan>("PATCH", `/floor-plans/${id}`, b),
  deleteFloorPlan: (id: number) =>
    request<void>("DELETE", `/floor-plans/${id}`),
  /** Sends the file as the raw request body with its own content type (png, jpeg or svg). */
  uploadFloorPlanImage: async (id: number, file: Blob): Promise<FloorPlan> =>
    (await (
      await send(
        "PUT",
        `/floor-plans/${id}/image`,
        undefined,
        null,
        undefined,
        file,
      )
    ).json()) as FloorPlan,
  listMedia: (q: { node_id?: number; kind?: MediaKind } = {}) => {
    const params = new URLSearchParams();
    if (q.node_id !== undefined) params.set("node_id", String(q.node_id));
    if (q.kind) params.set("kind", q.kind);
    const qs = params.toString();
    return request<MediaFile[]>("GET", `/media${qs ? `?${qs}` : ""}`);
  },
  getMedia: (id: number) => request<MediaFile>("GET", `/media/${id}`),
  /** Sends the file as the raw request body with its own content type. */
  uploadMedia: async (
    nodeId: number,
    file: File,
    title?: string,
  ): Promise<MediaFile> => {
    const params = new URLSearchParams({
      node_id: String(nodeId),
      filename: file.name,
    });
    if (title) params.set("title", title);
    return (await (
      await send("POST", `/media?${params}`, undefined, null, undefined, file)
    ).json()) as MediaFile;
  },
  updateMedia: (id: number, b: MediaUpdate) =>
    request<MediaFile>("PATCH", `/media/${id}`, b),
  deleteMedia: (id: number) => request<void>("DELETE", `/media/${id}`),
  mediaSummary: () => request<MediaSummary>("GET", "/media/summary"),
  /** The file URL for an img or link; carries the share key, since they cannot send headers. */
  mediaFileUrl: (m: Pick<MediaFile, "url">): string =>
    shareKey ? `${m.url}?share=${encodeURIComponent(shareKey)}` : m.url,
  deleteFloorPlanImage: (id: number) =>
    request<void>("DELETE", `/floor-plans/${id}/image`),
  /** The image URL for an img tag; carries the share key, since img cannot send headers. */
  floorPlanImageUrl: (plan: Pick<FloorPlan, "image_url">): string | null => {
    if (!plan.image_url) return null;
    if (!shareKey) return plan.image_url;
    return `${plan.image_url}&share=${encodeURIComponent(shareKey)}`;
  },
  createFloorPin: (planId: number, b: FloorPinCreate) =>
    request<FloorPin>("POST", `/floor-plans/${planId}/pins`, b),
  updateFloorPin: (id: number, b: FloorPinUpdate) =>
    request<FloorPin>("PATCH", `/floor-pins/${id}`, b),
  deleteFloorPin: (id: number) => request<void>("DELETE", `/floor-pins/${id}`),
  listVlans: (canvasId: number) =>
    request<Vlan[]>("GET", `/vlans?canvas_id=${canvasId}`),
  createVlan: (b: VlanCreate) => request<Vlan>("POST", "/vlans", b),
  updateVlan: (id: number, b: VlanUpdate) =>
    request<Vlan>("PATCH", `/vlans/${id}`, b),
  deleteVlan: (id: number) => request<void>("DELETE", `/vlans/${id}`),
  listSubnets: (canvasId: number) =>
    request<Subnet[]>("GET", `/subnets?canvas_id=${canvasId}`),
  getSubnet: (id: number) => request<Subnet>("GET", `/subnets/${id}`),
  createSubnet: (b: SubnetCreate) => request<Subnet>("POST", "/subnets", b),
  updateSubnet: (id: number, b: SubnetUpdate) =>
    request<Subnet>("PATCH", `/subnets/${id}`, b),
  deleteSubnet: (id: number) => request<void>("DELETE", `/subnets/${id}`),
  listSubnetAddresses: (id: number) =>
    request<SubnetAddress[]>("GET", `/subnets/${id}/addresses`),
  listIpConflicts: (canvasId: number) =>
    request<IpConflict[]>("GET", `/ip/conflicts?canvas_id=${canvasId}`),
  listLeases: (canvasId: number, subnetId?: number) =>
    request<IpLease[]>(
      "GET",
      `/ip/leases?canvas_id=${canvasId}${subnetId === undefined ? "" : `&subnet_id=${subnetId}`}`,
    ),
  deleteLease: (id: number) => request<void>("DELETE", `/ip/leases/${id}`),
  importLeases: (b: LeaseImport) =>
    request<LeaseImportResult>("POST", "/ip/leases/import", b),
  listBackups: (f: OpsFilter & { problems?: boolean } = {}) =>
    request<BackupJobOut[]>(
      "GET",
      `/backups${opsQuery(f, f.problems ? { problems: "true" } : {})}`,
    ),
  createBackup: (b: BackupJobCreate) =>
    request<BackupJobOut>("POST", "/backups", b),
  updateBackup: (id: number, b: BackupJobUpdate) =>
    request<BackupJobOut>("PATCH", `/backups/${id}`, b),
  deleteBackup: (id: number) => request<void>("DELETE", `/backups/${id}`),
  backupSummary: (canvasId?: number) =>
    request<BackupNodeSummary[]>(
      "GET",
      `/backups/summary${opsQuery({ canvas_id: canvasId })}`,
    ),
  listUps: (f: OpsFilter = {}) =>
    request<UpsOut[]>("GET", `/ups${opsQuery(f)}`),
  createUps: (b: UpsCreate) => request<UpsOut>("POST", "/ups", b),
  updateUps: (id: number, b: UpsUpdate) =>
    request<UpsOut>("PATCH", `/ups/${id}`, b),
  deleteUps: (id: number) => request<void>("DELETE", `/ups/${id}`),
  listUpdates: (f: OpsFilter & { security?: boolean } = {}) =>
    request<PendingUpdateOut[]>(
      "GET",
      `/updates${opsQuery(f, f.security ? { security: "true" } : {})}`,
    ),
  createUpdate: (b: PendingUpdateCreate) =>
    request<PendingUpdateOut>("POST", "/updates", b),
  updateUpdate: (id: number, b: PendingUpdateUpdate) =>
    request<PendingUpdateOut>("PATCH", `/updates/${id}`, b),
  deleteUpdate: (id: number) => request<void>("DELETE", `/updates/${id}`),
  updateSummary: (canvasId?: number) =>
    request<UpdateNodeSummary[]>(
      "GET",
      `/updates/summary${opsQuery({ canvas_id: canvasId })}`,
    ),
  listConfigs: (f: ConfigFilter = {}) =>
    request<ConfigSnapshotOut[]>(
      "GET",
      `/configs${opsQuery(f, f.name !== undefined ? { name: f.name } : {})}`,
    ),
  getConfig: (id: number) =>
    request<ConfigSnapshotDetail>("GET", `/configs/${id}`),
  createConfig: (nodeId: number, b: ConfigCreateBody) =>
    request<ConfigCreateResult>("POST", `/nodes/${nodeId}/configs`, b),
  uploadConfig: async (
    nodeId: number,
    file: Blob,
    name: string,
  ): Promise<ConfigCreateResult> => {
    const form = new FormData();
    form.append("file", file);
    form.append("name", name);
    return (await (
      await send(
        "POST",
        `/nodes/${nodeId}/configs/upload`,
        undefined,
        null,
        undefined,
        form,
      )
    ).json()) as ConfigCreateResult;
  },
  updateConfig: (id: number, b: ConfigSnapshotUpdate) =>
    request<ConfigSnapshotOut>("PATCH", `/configs/${id}`, b),
  deleteConfig: (id: number) => request<void>("DELETE", `/configs/${id}`),
  diffConfigs: (a: number, b: number) =>
    request<ConfigDiff>("GET", `/configs/diff?a=${a}&b=${b}`),
  listLogs: (f: LogFilter = {}) => {
    const extra: Record<string, string> = {};
    if (f.severity_max !== undefined)
      extra.severity_max = String(f.severity_max);
    if (f.q) extra.q = f.q;
    if (f.app) extra.app = f.app;
    if (f.since) extra.since = f.since;
    if (f.before_id !== undefined) extra.before_id = String(f.before_id);
    if (f.limit !== undefined) extra.limit = String(f.limit);
    return request<LogEntryOut[]>("GET", `/logs${opsQuery(f, extra)}`);
  },
  ingestLogs: (nodeId: number, b: LogBatch) =>
    request<LogIngestResult>("POST", `/nodes/${nodeId}/logs`, b),
  clearLogs: (nodeId: number) =>
    request<void>("DELETE", `/nodes/${nodeId}/logs`),
  listDomains: (canvasId: number) =>
    request<Domain[]>("GET", `/domains?canvas_id=${canvasId}`),
  getDomain: (id: number) => request<Domain>("GET", `/domains/${id}`),
  createDomain: (b: DomainCreate) => request<Domain>("POST", "/domains", b),
  updateDomain: (id: number, b: DomainUpdate) =>
    request<Domain>("PATCH", `/domains/${id}`, b),
  deleteDomain: (id: number) => request<void>("DELETE", `/domains/${id}`),
  listDnsRecords: (domainId: number) =>
    request<DnsRecord[]>("GET", `/domains/${domainId}/records`),
  createDnsRecord: (domainId: number, b: DnsRecordCreate) =>
    request<DnsRecord>("POST", `/domains/${domainId}/records`, b),
  updateDnsRecord: (id: number, b: DnsRecordUpdate) =>
    request<DnsRecord>("PATCH", `/dns-records/${id}`, b),
  deleteDnsRecord: (id: number) =>
    request<void>("DELETE", `/dns-records/${id}`),
  listExposures: (canvasId: number, unintendedOnly = false) =>
    request<Exposure[]>(
      "GET",
      `/exposures?canvas_id=${canvasId}${unintendedOnly ? "&unintended_only=true" : ""}`,
    ),
  createExposure: (b: ExposureCreate) =>
    request<Exposure>("POST", "/exposures", b),
  updateExposure: (id: number, b: ExposureUpdate) =>
    request<Exposure>("PATCH", `/exposures/${id}`, b),
  deleteExposure: (id: number) => request<void>("DELETE", `/exposures/${id}`),
  importTunnelIngress: (b: IngressImport) =>
    request<IngressImportResult>("POST", "/exposures/ingress-import", b),
  exposuresFromChecks: (canvasId: number) =>
    request<ExposuresFromChecksResult>(
      "POST",
      `/exposures/from-checks?canvas_id=${canvasId}`,
    ),
  traceCable: (nodeId: number, group: string, number: number) =>
    request<CableTrace>(
      "GET",
      `/nodes/${nodeId}/ports/${encodeURIComponent(group)}/${number}/trace`,
    ),
  zones: children<Zone, ZoneCreate, ZoneUpdate>("zones"),
  nodes: children<Node, NodeCreate, NodeUpdate>("nodes"),
  links: children<Link, LinkCreate, LinkUpdate>("links"),
  checks: {
    list: (nodeId: number) =>
      request<Check[]>("GET", `/nodes/${nodeId}/checks`),
    create: (nodeId: number, b: CheckCreate) =>
      request<Check>("POST", `/nodes/${nodeId}/checks`, b),
    update: (id: number, b: CheckUpdate) =>
      request<Check>("PATCH", `/checks/${id}`, b),
    remove: (id: number) => request<void>("DELETE", `/checks/${id}`),
    run: (id: number) => request<CheckResult>("POST", `/checks/${id}/run`),
    alertTest: (id: number) =>
      request<AlertTargetTest[]>("POST", `/checks/${id}/alert-test`),
    results: (id: number, limit = 50) =>
      request<CheckResult[]>("GET", `/checks/${id}/results?limit=${limit}`),
  },
  services: {
    list: (params: ServiceParams = {}) => {
      const qs = new URLSearchParams();
      if (params.canvas_id !== undefined)
        qs.set("canvas_id", String(params.canvas_id));
      if (params.state) qs.set("state", params.state);
      if (params.kind) qs.set("kind", params.kind);
      if (params.q?.trim()) qs.set("q", params.q.trim());
      const s = qs.toString();
      return request<ServiceRow[]>("GET", s ? `/services?${s}` : "/services");
    },
  },
  alerts: {
    list: (params: AlertParams = {}) => {
      const qs = new URLSearchParams();
      if (params.state) qs.set("state", params.state);
      if (params.limit !== undefined) qs.set("limit", String(params.limit));
      const s = qs.toString();
      return request<AlertRow[]>("GET", s ? `/alerts?${s}` : "/alerts");
    },
    get: (id: number) => request<AlertDetail>("GET", `/alerts/${id}`),
    summary: () => request<AlertSummary>("GET", "/alerts/summary"),
    rules: {
      list: () => request<AlertRule[]>("GET", "/alert-rules"),
      create: (b: AlertRuleCreate) =>
        request<AlertRule>("POST", "/alert-rules", b),
      update: (id: number, b: AlertRuleUpdate) =>
        request<AlertRule>("PATCH", `/alert-rules/${id}`, b),
      remove: (id: number) => request<void>("DELETE", `/alert-rules/${id}`),
    },
    bulk: (b: AlertBulkSwitch) =>
      request<AlertBulkResult>("POST", "/checks/alert-switch", b),
    master: {
      get: () => request<AlertMaster>("GET", "/alerts/master"),
      set: (enabled: boolean) =>
        request<AlertMaster>("PUT", "/alerts/master", { enabled }),
    },
    exportYaml: () => requestText("GET", "/alerts/export.yaml"),
    targets: {
      list: () => request<AlertTarget[]>("GET", "/alert-targets"),
      create: (b: AlertTargetCreate) =>
        request<AlertTarget>("POST", "/alert-targets", b),
      update: (id: number, b: AlertTargetUpdate) =>
        request<AlertTarget>("PATCH", `/alert-targets/${id}`, b),
      remove: (id: number) => request<void>("DELETE", `/alert-targets/${id}`),
      test: (id: number) =>
        request<AlertTargetTest>("POST", `/alert-targets/${id}/test`),
    },
  },
  health: {
    list: (params: HealthParams = {}) => {
      const qs = healthQuery(params);
      return request<HealthItem[]>(
        "GET",
        qs ? `/health-items?${qs}` : "/health-items",
      );
    },
    summary: (params: Pick<HealthParams, "canvas_id" | "problems"> = {}) => {
      const qs = healthQuery(params);
      return request<HealthDeviceGroup[]>(
        "GET",
        qs ? `/health-items/summary?${qs}` : "/health-items/summary",
      );
    },
    create: (b: HealthItemCreate) =>
      request<HealthItem>("POST", "/health-items", b),
    update: (id: number, b: HealthItemUpdate) =>
      request<HealthItem>("PATCH", `/health-items/${id}`, b),
    remove: (id: number) => request<void>("DELETE", `/health-items/${id}`),
    ingest: (nodeId: number, b: HealthIngestBody) =>
      request<HealthIngestResult>(
        "POST",
        `/nodes/${nodeId}/health/observations`,
        b,
      ),
  },
  discovery: {
    scans: {
      list: () => request<ScanJob[]>("GET", "/discovery/scans"),
      get: (id: number) => request<ScanJob>("GET", `/discovery/scans/${id}`),
      create: (b: ScanCreate) =>
        request<ScanJob>("POST", "/discovery/scans", b),
      cancel: (id: number) =>
        request<ScanJob>("POST", `/discovery/scans/${id}/cancel`),
      remove: (id: number) => request<void>("DELETE", `/discovery/scans/${id}`),
    },
    proxmox: (b: ProxmoxImportBody) =>
      request<ProxmoxImportResult>("POST", "/discovery/proxmox", b),
    hosts: {
      list: (params?: { status?: HostStatus; job_id?: number }) => {
        const q = new URLSearchParams();
        if (params?.status) q.set("status", params.status);
        if (params?.job_id !== undefined)
          q.set("job_id", String(params.job_id));
        const qs = q.toString();
        return request<DiscoveredHost[]>(
          "GET",
          `/discovery/hosts${qs ? `?${qs}` : ""}`,
        );
      },
      accept: (id: number, b: AcceptBody) =>
        request<Node>("POST", `/discovery/hosts/${id}/accept`, b),
      ignore: (id: number) =>
        request<DiscoveredHost>("POST", `/discovery/hosts/${id}/ignore`),
      remove: (id: number) => request<void>("DELETE", `/discovery/hosts/${id}`),
      bulk: (b: BulkBody) =>
        request<BulkResult>("POST", "/discovery/hosts/bulk", b),
    },
  },
};
