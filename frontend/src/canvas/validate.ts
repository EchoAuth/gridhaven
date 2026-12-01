import { ApiError } from "../api/client";

export type NodeField =
  | "type"
  | "label"
  | "hostname"
  | "ip"
  | "mac"
  | "notes"
  | "model"
  | "os"
  | "serial"
  | "mgmt_url";
export type LinkField = "kind" | "label" | "vlan_id" | "speed_mbps";
export type Errors<F extends string> = Partial<Record<F, string>>;

export interface NodeDraft {
  type: string;
  label: string;
  hostname: string;
  ip: string;
  mac: string;
  notes: string;
  /** Stored in node.meta, not on the node itself. */
  model?: string;
  os?: string;
  serial?: string;
  mgmt_url?: string;
}

export interface LinkDraft {
  kind: string;
  label: string;
  vlan_id: string;
  speed_mbps: string;
}

const MAC_RE = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/;
const V4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const HEX_GROUP_RE = /^[0-9A-Fa-f]{1,4}$/;

export function isIPv4(v: string): boolean {
  return V4_RE.test(v);
}

export function isIPv6(v: string): boolean {
  if (!v.includes(":")) return false;
  const halves = v.split("::");
  if (halves.length > 2) return false;
  const parse = (part: string): string[] | null =>
    part === "" ? [] : part.split(":");
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  if (!head || !tail) return false;
  const groups = [...head, ...tail];
  let width = 0;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const last = i === groups.length - 1;
    if (last && g.includes(".")) {
      if (!isIPv4(g)) return false;
      width += 2;
    } else if (HEX_GROUP_RE.test(g)) {
      width += 1;
    } else {
      return false;
    }
  }
  return halves.length === 2 ? width < 8 : width === 8;
}

export function isIp(v: string): boolean {
  return isIPv4(v) || isIPv6(v);
}

export function validateNode(draft: NodeDraft): Errors<NodeField> {
  const e: Errors<NodeField> = {};
  const label = draft.label.trim();
  if (!label) e.label = "Label is required";
  else if (label.length > 120) e.label = "Label must be 120 characters or fewer";
  if (draft.hostname.trim().length > 255)
    e.hostname = "Hostname must be 255 characters or fewer";
  const ip = draft.ip.trim();
  if (ip && !isIp(ip)) e.ip = "Enter an IPv4 or IPv6 address, like 10.0.0.12";
  const mac = draft.mac.trim();
  if (mac && !MAC_RE.test(mac)) e.mac = "Use the form AA:BB:CC:DD:EE:FF";
  const mgmt = (draft.mgmt_url ?? "").trim();
  if (mgmt) {
    let ok: boolean;
    try {
      const proto = new URL(mgmt).protocol;
      ok = proto === "http:" || proto === "https:";
    } catch {
      ok = false;
    }
    if (!ok) e.mgmt_url = "Use a full http:// or https:// address";
  }
  for (const k of ["model", "os", "serial"] as const)
    if ((draft[k] ?? "").trim().length > 120) e[k] = "Keep this to 120 characters or fewer";
  return e;
}

export function validateLink(draft: LinkDraft): Errors<LinkField> {
  const e: Errors<LinkField> = {};
  if (draft.label.trim().length > 120)
    e.label = "Label must be 120 characters or fewer";
  const vlan = draft.vlan_id.trim();
  if (vlan) {
    const n = Number(vlan);
    if (!/^\d+$/.test(vlan) || n < 1 || n > 4094)
      e.vlan_id = "VLAN ID must be a whole number from 1 to 4094";
  }
  const speed = draft.speed_mbps.trim();
  if (speed) {
    if (!/^\d+$/.test(speed) || Number(speed) < 1)
      e.speed_mbps = "Speed must be a positive whole number of Mbps";
  }
  return e;
}

/** Maps FastAPI 422 `detail[].loc` (last element) to known fields; the rest is a form error. */
export function fieldErrors<F extends string>(
  err: unknown,
  fields: readonly F[],
): { fields: Errors<F>; form: string | null } {
  const out: Errors<F> = {};
  const unmapped: string[] = [];
  if (err instanceof ApiError && err.status === 422 && Array.isArray(err.detail)) {
    for (const item of err.detail as { loc?: unknown[]; msg?: unknown }[]) {
      const msg = typeof item?.msg === "string" ? item.msg : "Invalid value";
      const last = Array.isArray(item?.loc) ? item.loc[item.loc.length - 1] : undefined;
      const field = fields.find((f) => f === last);
      if (field) out[field] ??= msg;
      else unmapped.push(msg);
    }
    return { fields: out, form: unmapped.length ? unmapped.join("; ") : null };
  }
  const message =
    err instanceof Error ? err.message : "Request failed";
  return { fields: out, form: message };
}
