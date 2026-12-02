import type { IpConflictKind } from "../api/types";

const clamp01 = (u: number) =>
  Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 0;

/** 0.4567 -> "46%"; clamps to 0..100. */
export function utilPercent(u: number): string {
  return `${Math.round(clamp01(u) * 100)}%`;
}

export type UtilLevel = "ok" | "warn" | "full";

export function utilLevel(u: number): UtilLevel {
  const v = clamp01(u);
  if (v >= 0.95) return "full";
  if (v >= 0.8) return "warn";
  return "ok";
}

const V4 = /^\d{1,3}(\.\d{1,3}){3}$/;

function v4Parts(ip: string): number[] | null {
  if (!V4.test(ip)) return null;
  return ip.split(".").map(Number);
}

/** Numeric IPv4 compare; anything else falls back to a string compare. */
export function compareIp(a: string, b: string): number {
  const pa = v4Parts(a);
  const pb = v4Parts(b);
  if (pa && pb) {
    for (let i = 0; i < 4; i++) {
      if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
  }
  if (pa) return -1;
  if (pb) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

const CONFLICT_LABELS: Record<IpConflictKind, string> = {
  duplicate_node_ip: "Two devices share this IP",
  lease_mac_mismatch: "Lease MAC differs from device",
  lease_duplicate_ip: "Several leases for one IP",
};

export function conflictLabel(kind: IpConflictKind): string {
  return CONFLICT_LABELS[kind] ?? kind;
}

/** "static" for no expiry, "expired" in the past, else "in 12 min", "in 3 h" or "in 2 d". */
export function relativeExpiry(
  iso: string | null,
  now: Date | number = Date.now(),
): string {
  if (iso === null) return "static";
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "static";
  const ms = at - (typeof now === "number" ? now : now.getTime());
  if (ms <= 0) return "expired";
  const min = ms / 60_000;
  if (min < 60) return `in ${Math.max(1, Math.round(min))} min`;
  const h = min / 60;
  if (h < 48) return `in ${Math.round(h)} h`;
  return `in ${Math.round(h / 24)} d`;
}

/**
 * Finds which form field a server message names. `fields` maps a field key to
 * the words that identify it; the first key (in order) with a match wins.
 */
export function fieldOfError(
  message: string,
  fields: Record<string, string[]>,
): string | null {
  const m = message.toLowerCase();
  for (const [key, words] of Object.entries(fields)) {
    if (words.some((w) => m.includes(w))) return key;
  }
  return null;
}
