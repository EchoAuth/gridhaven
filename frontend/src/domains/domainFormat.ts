import type {
  Domain,
  DomainExpiryState,
  Exposure,
  ExposureFlag,
} from "../api/types";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function expiryLabel(d: Pick<Domain, "days_left" | "expiry_state">): string {
  const n = d.days_left;
  if (n === null || d.expiry_state === "unknown") return "No expiry date";
  if (n < 0) return `Expired ${plural(-n, "day")} ago`;
  if (n === 0) return "Expires today";
  return `${plural(n, "day")} left`;
}

export type StatusTone = "ok" | "warn" | "danger" | "down" | "muted";

/** Maps an expiry state to a theme status token (`var(--<tone>)`). */
export function expiryTone(state: DomainExpiryState): StatusTone {
  switch (state) {
    case "ok":
      return "ok";
    case "warning":
      return "warn";
    case "critical":
      return "danger";
    case "expired":
      return "down";
    default:
      return "muted";
  }
}

const FLAGS: Record<ExposureFlag, string> = {
  unintended: "Not intended",
  no_target: "No target device",
  admin_port: "Admin port",
  unknown_domain: "Hostname under no known domain",
};

export const flagLabel = (flag: ExposureFlag): string => FLAGS[flag] ?? flag;

type Target = Pick<Exposure, "node_label" | "internal_port">;

export function exposureTarget(e: Target): string {
  if (!e.node_label) return "No device";
  return e.internal_port != null ? `${e.node_label}:${e.internal_port}` : e.node_label;
}

type Endpoint = Pick<Exposure, "kind" | "hostname" | "external_port" | "protocol">;

export function exposureEndpoint(e: Endpoint): string {
  if (e.kind === "port_forward") {
    const port = e.external_port != null ? `:${e.external_port}/${e.protocol}` : `/${e.protocol}`;
    return `${e.hostname}${port}`;
  }
  return e.hostname || "-";
}

export const kindLabel = (k: Exposure["kind"]): string =>
  k === "tunnel" ? "Tunnel" : k === "port_forward" ? "Port forward" : "Other";

export const sourceLabel = (s: Exposure["source"]): string =>
  s === "tunnel_ingress" ? "Tunnel ingress" : s === "check" ? "Check" : "Manual";

/** YYYY-MM-DD part of an ISO timestamp, or "" when absent. */
export const dateOnly = (iso: string | null): string => (iso ? iso.slice(0, 10) : "");

export const looksLikeIpv4 = (v: string): boolean =>
  /^(\d{1,3})(\.\d{1,3}){3}$/.test(v) && v.split(".").every((p) => Number(p) <= 255);
