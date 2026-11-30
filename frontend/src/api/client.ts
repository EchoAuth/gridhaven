import type {
  Canvas,
  CanvasCreate,
  CanvasDetail,
  CanvasUpdate,
  Check,
  CheckCreate,
  CheckResult,
  CheckUpdate,
  Layout,
  LayoutFile,
  Link,
  LinkCreate,
  LinkUpdate,
  Meta,
  Node,
  NodeCreate,
  NodeStatus,
  NodeUpdate,
  Zone,
  ZoneCreate,
  ZoneUpdate,
} from "./types";

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, message: string, detail: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

function describeDetail(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail.map((item) => {
      if (item && typeof item === "object") {
        const { loc, msg } = item as { loc?: unknown[]; msg?: unknown };
        const field = Array.isArray(loc)
          ? loc.filter((p) => p !== "body" && p !== "query" && p !== "path").join(".")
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

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  onResponse?: (res: Response) => void,
): Promise<T> {
  const init: RequestInit = { method, credentials: "same-origin", headers: {} };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  const res = await fetch(`/api${path}`, init);
  onResponse?.(res);
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    let detail: unknown;
    try {
      detail = ((await res.json()) as { detail?: unknown }).detail;
    } catch {
      detail = undefined;
    }
    throw new ApiError(
      res.status,
      describeDetail(detail, res.statusText || `Request failed (${res.status})`),
      detail,
    );
  }
  return (await res.json()) as T;
}

function children<T, C, U>(plural: string) {
  return {
    list: (canvasId: number) => request<T[]>("GET", `/canvases/${canvasId}/${plural}`),
    create: (canvasId: number, b: C) => request<T>("POST", `/canvases/${canvasId}/${plural}`, b),
    update: (id: number, b: U) => request<T>("PATCH", `/${plural}/${id}`, b),
    remove: (id: number) => request<void>("DELETE", `/${plural}/${id}`),
  };
}

export const api = {
  meta: () => request<Meta>("GET", "/meta"),
  canvases: {
    list: () => request<Canvas[]>("GET", "/canvases"),
    get: (id: number) => request<CanvasDetail>("GET", `/canvases/${id}`),
    create: (b: CanvasCreate) => request<Canvas>("POST", "/canvases", b),
    update: (id: number, b: CanvasUpdate) => request<Canvas>("PATCH", `/canvases/${id}`, b),
    remove: (id: number) => request<void>("DELETE", `/canvases/${id}`),
    /** `onFileName` receives the server's attachment name, when it sends one. */
    exportLayout: (id: number, onFileName?: (name: string) => void) =>
      request<LayoutFile>("GET", `/canvases/${id}/layout/export`, undefined, (res) => {
        const m = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "");
        if (m && onFileName) onFileName(m[1]);
      }),
    importLayout: (id: number, file: LayoutFile) =>
      request<Layout>("POST", `/canvases/${id}/layout/import`, file),
    status: (id: number) => request<NodeStatus[]>("GET", `/canvases/${id}/status`),
    getLayout: (id: number) => request<Layout>("GET", `/canvases/${id}/layout`),
    putLayout: (id: number, b: Layout) => request<Layout>("PUT", `/canvases/${id}/layout`, b),
  },
  zones: children<Zone, ZoneCreate, ZoneUpdate>("zones"),
  nodes: children<Node, NodeCreate, NodeUpdate>("nodes"),
  links: children<Link, LinkCreate, LinkUpdate>("links"),
  checks: {
    list: (nodeId: number) => request<Check[]>("GET", `/nodes/${nodeId}/checks`),
    create: (nodeId: number, b: CheckCreate) =>
      request<Check>("POST", `/nodes/${nodeId}/checks`, b),
    update: (id: number, b: CheckUpdate) => request<Check>("PATCH", `/checks/${id}`, b),
    remove: (id: number) => request<void>("DELETE", `/checks/${id}`),
    run: (id: number) => request<CheckResult>("POST", `/checks/${id}/run`),
    results: (id: number, limit = 50) =>
      request<CheckResult[]>("GET", `/checks/${id}/results?limit=${limit}`),
  },
};
