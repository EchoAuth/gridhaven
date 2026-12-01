import type { DeviceFlowNode, ZoneFlowNode } from "./flowTypes";

type FlowNode = ZoneFlowNode | DeviceFlowNode;

export interface NodeLayout {
  x: number;
  y: number;
  parentId?: string;
  width?: number;
  height?: number;
}

export interface LayoutSnapshot {
  nodes: Record<string, NodeLayout>;
  collapsed: string[];
  dirty: boolean;
}

export const HISTORY_LIMIT = 50;

const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : v == null ? NaN : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export function snapshot(nodes: FlowNode[], collapsed: Set<string>, dirty: boolean): LayoutSnapshot {
  const out: Record<string, NodeLayout> = {};
  for (const n of nodes) {
    const item: NodeLayout = { x: n.position.x, y: n.position.y };
    if (n.parentId) item.parentId = n.parentId;
    if (n.type === "zone") {
      const w = num(n.style?.width);
      const h = num(n.style?.height);
      if (w !== undefined) item.width = w;
      if (h !== undefined) item.height = h;
    }
    out[n.id] = item;
  }
  return { nodes: out, collapsed: [...collapsed].sort(), dirty };
}

/** Restores positions, parents and zone sizes; never adds or removes nodes. */
export function applySnapshot(current: FlowNode[], snap: LayoutSnapshot): FlowNode[] {
  const next = current.map((n): FlowNode => {
    const s = snap.nodes[n.id];
    if (!s) return n;
    const copy = { ...n, position: { x: s.x, y: s.y } } as FlowNode;
    if (s.parentId) {
      copy.parentId = s.parentId;
    } else {
      delete copy.parentId;
      delete copy.extent;
    }
    if (n.type === "zone" && (s.width !== undefined || s.height !== undefined)) {
      copy.style = {
        ...copy.style,
        ...(s.width !== undefined ? { width: s.width } : {}),
        ...(s.height !== undefined ? { height: s.height } : {}),
      };
    }
    return copy;
  });
  // xyflow wants parents before children.
  return [...next.filter((n) => n.type === "zone"), ...next.filter((n) => n.type !== "zone")];
}

/** Same arrangement (positions, parents, sizes, collapsed zones); the dirty flag is ignored. */
export function sameLayout(a: LayoutSnapshot, b: LayoutSnapshot): boolean {
  if (a.collapsed.length !== b.collapsed.length || a.collapsed.some((id, i) => id !== b.collapsed[i])) return false;
  const ka = Object.keys(a.nodes);
  if (ka.length !== Object.keys(b.nodes).length) return false;
  return ka.every((id) => {
    const x = a.nodes[id];
    const y = b.nodes[id];
    return (
      !!y &&
      x!.x === y.x &&
      x!.y === y.y &&
      x!.parentId === y.parentId &&
      x!.width === y.width &&
      x!.height === y.height
    );
  });
}

export class History {
  private past: LayoutSnapshot[] = [];
  private future: LayoutSnapshot[] = [];

  constructor(readonly limit = HISTORY_LIMIT) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Stores the state before a change. Returns false when it equals the top entry. */
  push(before: LayoutSnapshot): boolean {
    const top = this.past[this.past.length - 1];
    if (top && sameLayout(top, before)) return false;
    this.past.push(before);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    return true;
  }

  /** Removes the newest entry (a gesture that changed nothing). */
  pop(): void {
    this.past.pop();
  }

  undo(current: LayoutSnapshot): LayoutSnapshot | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(current);
    return prev;
  }

  redo(current: LayoutSnapshot): LayoutSnapshot | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(current);
    return next;
  }

  /** After a save every stored state differs from what is saved. */
  markAllDirty(): void {
    for (const s of [...this.past, ...this.future]) s.dirty = true;
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }
}
