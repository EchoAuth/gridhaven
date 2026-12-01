import type { Node } from "../api/types";

function webUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

function record(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * Where "Manage" points: the explicit meta.mgmt_url when it is http(s); otherwise the
 * Proxmox web UI for a hypervisor. Never any other scheme.
 */
export function mgmtUrl(node: Pick<Node, "type" | "ip" | "meta">): string | null {
  const meta = node.meta ?? {};
  const explicit = webUrl(meta.mgmt_url);
  if (explicit) return explicit;
  if (node.type !== "server" || !node.ip.trim()) return null;
  const ports = record(meta.discovery)?.open_ports;
  const has8006 = Array.isArray(ports) && ports.some((p) => Number(p) === 8006);
  if (!meta.proxmox && !has8006) return null;
  const host = node.ip.trim();
  return webUrl(`https://${host.includes(":") ? `[${host}]` : host}:8006`);
}
