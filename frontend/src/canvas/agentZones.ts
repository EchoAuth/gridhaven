import type { CanvasDetail } from "../api/types";
import type { FaceplateStatus } from "./Faceplate";
import { isAgentNode } from "./agentNode";

export const AUTO_COLLAPSE_AGENTS = 12;

export interface AgentCounts {
  total: number;
  online: number;
  offline: number;
}

/** online = status "ok", offline = status "down"; "warn"/"unknown"/undefined count in total only. */
export function agentCounts(children: { agent?: boolean; status?: FaceplateStatus }[]): AgentCounts | undefined {
  let total = 0;
  let online = 0;
  let offline = 0;
  for (const c of children) {
    if (!c.agent) continue;
    total += 1;
    if (c.status === "ok") online += 1;
    else if (c.status === "down") offline += 1;
  }
  return total > 0 ? { total, online, offline } : undefined;
}

/** Zone ids (API ids) holding MORE than `threshold` agent nodes and not in `seen`. */
export function autoCollapseZoneIds(
  detail: CanvasDetail,
  seen: Set<number>,
  threshold: number = AUTO_COLLAPSE_AGENTS,
): number[] {
  const counts = new Map<number, number>();
  for (const n of detail.nodes) {
    if (n.zone_id != null && isAgentNode(n)) counts.set(n.zone_id, (counts.get(n.zone_id) ?? 0) + 1);
  }
  return detail.zones.filter((z) => (counts.get(z.id) ?? 0) > threshold && !seen.has(z.id)).map((z) => z.id);
}

const key = (canvasId: number) => `gridhaven.autoCollapsed.${canvasId}`;

export function readAutoCollapsed(canvasId: number): Set<number> {
  try {
    const raw = localStorage.getItem(key(canvasId));
    if (!raw) return new Set();
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return new Set();
    return new Set(v.filter((x): x is number => typeof x === "number"));
  } catch {
    return new Set();
  }
}

export function writeAutoCollapsed(canvasId: number, ids: Set<number>): void {
  try {
    localStorage.setItem(key(canvasId), JSON.stringify([...ids]));
  } catch {
    /* storage unavailable: auto-collapse may repeat next load */
  }
}
