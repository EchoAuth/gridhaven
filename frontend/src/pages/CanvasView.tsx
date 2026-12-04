import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useLocation, useParams, useSearchParams } from "react-router";
import {
  Background,
  NodeChangeset,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useConnection,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  useViewportStore,
  type Connection,
  type IsValidConnection,
  type Node as RFNode,
  type NodeChange,
  type OnNodeDrag,
  type OnNodesChange,
  type Viewport,
} from "@xyflow/react";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import { DetailList } from "../canvas/ReadOnlyDetails";
import { CanvasSwitcher } from "../app/CanvasSwitcher";
import { useRegisterCommands } from "../app/commands";
import { isTypingTarget, useHotkeys } from "../app/hotkeys";
import ExportMenu, { type ExportMenuHandle } from "../canvas/ExportMenu";
import { downloadJson, exportCanvasImage, parseLayoutFile, slug } from "../canvas/exportImage";
import CanvasSearch, { type CanvasSearchHandle } from "../canvas/CanvasSearch";
import { TopbarActions } from "../app/TopbarActions";
import { ApiError, api } from "../api/client";
import type { CanvasDetail, CanvasPattern, Layout, Link as ApiLink, Node as ApiNode, NodeCreate } from "../api/types";
import type { Theme } from "../themes";
import { getTheme, resolveTheme } from "../theme";
import { getCanvasPattern } from "../canvas/canvasPattern";
import type {
  DeviceFlowNode,
  LinkFlowEdge,
  ZoneFlowNode,
} from "../canvas/flowTypes";
import EditorPanel from "../canvas/EditorPanel";
import LinkForm from "../canvas/LinkForm";
import NodeForm from "../canvas/NodeForm";
import DeviceDrawer from "../canvas/DeviceDrawer";
import MapHeader from "../canvas/MapHeader";
import RecentChanges from "../canvas/RecentChanges";
import UnresolvedNeighbours from "../canvas/UnresolvedNeighbours";
import { useCanvasActivity } from "../canvas/useCanvasActivity";
import { backgroundProps, useResolvedPattern } from "../canvas/canvasPattern";
import { autoLayout } from "../canvas/autoLayout";
import { lodForZoom, type Lod } from "../canvas/lod";
import { buildLayout } from "../canvas/layout";
import { agentCounts, autoCollapseZoneIds, readAutoCollapsed, writeAutoCollapsed } from "../canvas/agentZones";
import { CHIP_H, CHIP_W, collapseView, worstStatus } from "../canvas/collapse";
import { edgeTypes, nodeTypes } from "../canvas/registry";
import { applyLayoutToFlow, assignParallel, linkToEdge, nodeToFlow, toFlow } from "../canvas/toFlow";
import { LabelsContext } from "../canvas/LabelsContext";
import { formatSpeed } from "../canvas/LinkEdge";
import { labelSize, placeLabels } from "../canvas/edgeLabels";
import { ObstaclesContext } from "../canvas/ObstaclesContext";
import { useLinkStyle } from "../canvas/linkStyle";
import { AlignmentGuides } from "../canvas/AlignmentGuides";
import AlignToolbar from "../canvas/AlignToolbar";
import { alignBoxes, distributeBoxes, fitZone, type AlignOp, type DistributeOp, type Placement } from "../canvas/align";
import {
  GRID,
  setSnapEnabled,
  snapEnabled,
  snapDrag,
  toRelative,
  useSnapEnabled,
  type Box,
  type Guide,
} from "../canvas/snapGuides";
import { routeLink, type Rect } from "../canvas/routing";
import { reparentOnDrop, zoneAtCentre } from "../canvas/zoneDrop";
import { applySnapshot, sameLayout, snapshot, type LayoutSnapshot } from "../canvas/history";
import { useLayoutHistory } from "../canvas/useLayoutHistory";
import { RedoIcon, UndoIcon } from "../icons/nav";
import LiveIndicator from "../live/LiveIndicator";
import { toFaceplateStatus } from "../live/statusMap";
import { useLiveStatus } from "../live/useLiveStatus";
import "../canvas/flow.css";
import "./pages.css";
import "./canvas-view.css";

type State =
  | { status: "loading" }
  | { status: "error"; message: string; notFound: boolean }
  | { status: "ready"; detail: CanvasDetail };

type FlowNode = ZoneFlowNode | DeviceFlowNode;
const MULTI_KEYS = ["Shift", "Meta", "Control"];

type PanelState =
  | { mode: "closed" }
  | { mode: "create-node"; prefill?: Partial<NodeCreate> }
  | { mode: "node"; id: number }
| { mode: "edit-node"; id: number }
  | { mode: "link"; id: number };

const CLOSED: PanelState = { mode: "closed" };
const DISCARD = "Discard unsaved changes?";
const isField = (el: EventTarget | null) =>
  el instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);

function messageOf(e: unknown): string {
  return e instanceof ApiError || e instanceof Error
    ? e.message
    : "Request failed";
}

/** One PUT carrying the whole layout. */
export function saveLayout(
  canvasId: number,
  nodes: FlowNode[],
  viewport: Viewport,
  collapsed?: Set<string>,
): Promise<Layout> {
  return api.canvases.putLayout(canvasId, buildLayout(nodes, viewport, collapsed));
}

const LABELS_KEY = "gridhaven.canvas.labels";

function readLabels(): boolean {
  try {
    return localStorage.getItem(LABELS_KEY) === "1";
  } catch {
    return false;
  }
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** A connection is refused when it loops back or repeats a pair (either direction). */
function refuses(
  edges: { source: string; target: string }[],
  source: string | null,
  target: string | null,
): boolean {
  if (!source || !target || source === target) return true;
  const key = pairKey(source, target);
  return edges.some((e) => pairKey(e.source, e.target) === key);
}

/** Margin around the tree on the first fit and on "Fit view". */
// This xyflow version reads a numeric padding as pixels; a percentage string gives 12%.
const FIT_PADDING = "12%";

const miniMapColor = (n: RFNode) =>
  n.type === "device" ? `var(--type-${(n.data as { type?: string }).type ?? "router"})` : "var(--g-sunk)";

const miniMapClass = (n: RFNode) =>
  n.type === "zone" ? "mm-zone" : "mm-device";

function BackLink() {
  const base = useBasePath();
  return (
    <Link to={`${base}/canvas`} className="btn btn--secondary">
      Back to canvases
    </Link>
  );
}

function Editor({
  detail,
  justImported,
  onReloaded,
}: {
  detail: CanvasDetail;
  justImported: boolean;
  onReloaded: (d: CanvasDetail) => void;
}) {
  const readOnly = useReadOnly();
  // Level of detail from zoom; the selector returns the level, so this re-renders only when it changes.
  const lodRef = useRef<Lod>("mid");
  const lod = useViewportStore((s) => {
    lodRef.current = lodForZoom(s.transform[2], lodRef.current);
    return lodRef.current;
  });
  const [initial] = useState(() => toFlow(detail));
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(
    initial.nodes,
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<LinkFlowEdge>(
    initial.edges,
  );
  const edgesRef = useRef(edges);
  const [collapsed, setCollapsed] = useState(() => {
    const ids = new Set(detail.zones.filter((z) => z.collapsed).map((z) => `z-${z.id}`));
    const seen = readAutoCollapsed(detail.id);
    const fresh = autoCollapseZoneIds(detail, seen);
    if (fresh.length > 0) {
      for (const id of fresh) {
        ids.add(`z-${id}`);
        seen.add(id);
      }
      writeAutoCollapsed(detail.id, seen);
    }
    return ids;
  });
  const collapsedRef = useRef(collapsed);
  useEffect(() => {
    collapsedRef.current = collapsed;
  }, [collapsed]);
  const pendingRef = useRef(new Set<string>());
  const viewRef = useRef<HTMLDivElement>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const viewportRef = useRef<Viewport>(detail.viewport);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [imported, setImported] = useState(justImported);
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef<ExportMenuHandle>(null);

  const vp = detail.viewport;
  const hasSavedViewport = vp.zoom !== 1 || vp.x !== 0 || vp.y !== 0;
  const startedEmpty = detail.nodes.length === 0 && detail.zones.length === 0;
  const isEmpty = nodes.length === 0;
  const { screenToFlowPosition, setCenter, getZoom, fitView, getInternalNode, getNodes } = useReactFlow();
  const searchRef = useRef<CanvasSearchHandle>(null);
  const [records, setRecords] = useState(
    () => new Map(detail.nodes.map((n) => [n.id, n])),
  );
  const recordsRef = useRef(records);
  useEffect(() => {
    recordsRef.current = records;
  }, [records]);
  const ownsNode = useCallback((id: number) => recordsRef.current.has(id), []);
  const [panel, setPanel] = useState<PanelState>(CLOSED);
  // ?node=<id> opens that device's drawer once, right after load; unknown ids are ignored.
  const [searchParams] = useSearchParams();
  const nodeParam = useRef(searchParams.get("node"));
  const arrivalNotice = (useLocation().state as { notice?: string } | null)?.notice;
  const [noticeGone, setNoticeGone] = useState(false);
  useEffect(() => {
    const raw = nodeParam.current;
    nodeParam.current = null;
    if (raw === null || raw === "") return;
    const id = Number(raw);
    if (Number.isInteger(id) && recordsRef.current.has(id)) setPanel({ mode: "node", id });
  }, []);
  const panelRef = useRef(panel);
  useEffect(() => {
    panelRef.current = panel;
  }, [panel]);
  const [checksTick, setChecksTick] = useState(0);
  const onCheckState = useCallback((ev: { node_id: number }) => {
    const p = panelRef.current;
    if (p.mode === "node" && p.id === ev.node_id) setChecksTick((n) => n + 1);
  }, []);
  const [neighboursTick, setNeighboursTick] = useState(0);
  const [createdTick, setCreatedTick] = useState(0);
  const activity = useCanvasActivity(detail.id);
  const { refresh: refreshActivity } = activity;
  const { statuses, lastSeen, connection, refreshStatus } = useLiveStatus(
    detail.id,
    ownsNode,
    onCheckState,
    refreshActivity,
  );
  const panelDirtyRef = useRef(false);
  const onPanelDirty = useCallback((d: boolean) => {
    panelDirtyRef.current = d;
  }, []);

  const requestPanel = useCallback((next: PanelState) => {
    if (panelDirtyRef.current && !window.confirm(DISCARD)) return false;
    panelDirtyRef.current = false;
    setPanel(next);
    if (next.mode === "closed") viewRef.current?.focus();
    return true;
  }, []);
  const closePanel = useCallback(() => requestPanel(CLOSED), [requestPanel]);
  /** Closes without asking: the work is saved or the target is gone. */
  const forceClose = useCallback(() => {
    panelDirtyRef.current = false;
    setPanel(CLOSED);
    viewRef.current?.focus();
  }, []);

  const nodesRef = useRef(nodes);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  const history = useLayoutHistory({ nodesRef, collapsedRef, dirtyRef });
  const { record, pop: popHistory } = history;
  // The state before the current drag gesture, compared once the gesture has landed.
  const dragRef = useRef<{ before: LayoutSnapshot; pushed: boolean } | null>(null);
  const resizingRef = useRef(false);
  const [settleTick, setSettleTick] = useState(0);

  const [guides, setGuides] = useState<Guide[]>([]);
  const snapOn = useSnapEnabled();
  const toggleSnap = useCallback(() => setSnapEnabled(!snapEnabled()), []);

  /** Snaps dragged positions (grid, plus guides for a lone device); returns the changes to apply. */
  const snapChanges = useCallback(
    (changes: NodeChange<FlowNode>[]): NodeChange<FlowNode>[] | null => {
      const drags = changes.filter((c) => c.type === "position" && c.dragging && c.position);
      if (drags.length === 0 || readOnly || !snapEnabled()) {
        if (!drags.length && changes.some((c) => c.type === "position" && c.dragging === false)) setGuides([]);
        return null;
      }
      const single = drags.length === 1;
      let found: Guide[] = [];
      const out = changes.map((c) => {
        if (c.type !== "position" || !c.dragging || !c.position) return c;
        const internal = getInternalNode(c.id);
        if (!internal) return c;
        const parentAbs = internal.parentId
          ? getInternalNode(internal.parentId)?.internals.positionAbsolute
          : undefined;
        const abs = { x: c.position.x + (parentAbs?.x ?? 0), y: c.position.y + (parentAbs?.y ?? 0) };
        const w = internal.measured.width ?? 0;
        const h = internal.measured.height ?? 0;
        const guided = single && internal.type === "device";
        const others: Box[] = [];
        if (guided) {
          for (const n of getNodes()) {
            if (n.type !== "device" || n.id === c.id) continue;
            if (n.parentId && collapsedRef.current.has(n.parentId)) continue;
            const io = getInternalNode(n.id);
            if (!io || !io.measured.width || !io.measured.height) continue;
            const p = io.internals.positionAbsolute;
            others.push({ id: n.id, x: p.x, y: p.y, w: io.measured.width, h: io.measured.height });
          }
        }
        const r = snapDrag({ id: c.id, x: abs.x, y: abs.y, w, h }, others, {
          grid: GRID,
          threshold: 6 / getZoom(),
        });
        found = r.guides;
        return { ...c, position: toRelative(r, parentAbs) };
      });
      setGuides(single ? found : []);
      return out;
    },
    [readOnly, getInternalNode, getNodes, getZoom],
  );

  const handleNodesChange = useCallback<OnNodesChange<FlowNode>>(
    (rawChanges) => {
      const all = [...rawChanges];
      const snapped = snapChanges(all);
      onNodesChange(snapped ? new NodeChangeset<FlowNode>(snapped) : rawChanges);
      if (!readOnly) {
        for (const c of all) {
          if (c.type !== "dimensions" || c.resizing === undefined) continue;
          if (c.resizing && !resizingRef.current) {
            resizingRef.current = true;
            record();
          } else if (!c.resizing) {
            resizingRef.current = false;
          }
        }
      }
      for (const c of all) {
        if (
          !readOnly &&
          ((c.type === "position" && c.dragging === false) ||
          (c.type === "dimensions" && c.resizing === false))
        ) {
          setDirty(true);
          setSaved(false);
          break;
        }
      }
    },
    [onNodesChange, readOnly, snapChanges, record],
  );

  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  const isValidConnection = useCallback<IsValidConnection>(
    (c) => !refuses(edgesRef.current, c.source, c.target),
    [],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (refuses(edgesRef.current, c.source, c.target)) return;
      const key = pairKey(c.source, c.target);
      if (pendingRef.current.has(key)) return;
      pendingRef.current.add(key);
      setConnectError(null);
      api.links
        .create(detail.id, {
          source_id: Number(c.source.slice(2)),
          target_id: Number(c.target.slice(2)),
          kind: "ethernet",
        })
        .then((link) => setEdges((es) => assignParallel([...es, linkToEdge(link)])))
        .catch((e: unknown) => setConnectError(messageOf(e)))
        .finally(() => pendingRef.current.delete(key));
    },
    [detail.id, setEdges],
  );

  const markDropTarget = useCallback((zoneId: string | undefined) => {
    const root = viewRef.current;
    if (!root) return;
    root.querySelectorAll("[data-drop-target]").forEach((el) => {
      if (el.getAttribute("data-id") !== zoneId)
        el.removeAttribute("data-drop-target");
    });
    if (zoneId) {
      root
        .querySelector(`.react-flow__node[data-id="${zoneId}"]`)
        ?.setAttribute("data-drop-target", "");
    }
  }, []);

  const withDragged = useCallback((node: RFNode) => {
    return nodesRef.current.map((n) =>
      n.id === node.id ? (node as FlowNode) : n,
    );
  }, []);

  const onNodeDrag = useCallback<OnNodeDrag>(
    (_e, node) => {
      markDropTarget(
        node.type === "device"
          ? zoneAtCentre(withDragged(node), node.id)
          : undefined,
      );
    },
    [markDropTarget, withDragged],
  );

  const startGesture = useCallback(() => {
    if (readOnly) return;
    dragRef.current = record();
  }, [readOnly, record]);

  const endGesture = useCallback(() => {
    if (dragRef.current) setSettleTick((n) => n + 1);
  }, []);

  // A drag that ended where it started leaves no entry.
  useEffect(() => {
    const d = dragRef.current;
    if (!d || settleTick === 0) return;
    dragRef.current = null;
    if (d.pushed && sameLayout(d.before, snapshot(nodes, collapsed, dirty))) popHistory();
  }, [settleTick, nodes, collapsed, dirty, popHistory]);

  const onNodeDragStop = useCallback<OnNodeDrag>(
    (_e, node) => {
      markDropTarget(undefined);
      setGuides([]);
      if (node.type === "device") {
        const next = reparentOnDrop(withDragged(node), node.id);
        if (next) {
          setNodes(next);
          setDirty(true);
          setSaved(false);
        }
      }
      endGesture();
    },
    [markDropTarget, withDragged, setNodes, endGesture],
  );

  // ---- Auto layout ----
  const needsLayout = !detail.layout_saved && detail.nodes.length > 0;
  // A zone seeded at 0x0 never counts as measured, so also accept "every device has a size".
  const nodesInitialized = useNodesInitialized();
  const devicesMeasured = useMemo(() => {
    const devs = nodes.filter((n) => n.type === "device" && !(n.parentId && collapsed.has(n.parentId)));
    return devs.length > 0 && devs.every((n) => n.measured?.width && n.measured?.height);
  }, [nodes, collapsed]);
  const initialized = nodesInitialized || devicesMeasured;
  const [arranging, setArranging] = useState(false);
  const [layoutError, setLayoutError] = useState(false);
  const [fitTick, setFitTick] = useState(0);
  const autoRan = useRef(false);
  const arrangingRef = useRef(false);

  const runAutoLayout = useCallback(async () => {
    if (arrangingRef.current) return;
    const current = nodesRef.current;
    const devs = current.filter((n): n is DeviceFlowNode => n.type === "device");
    if (devs.length === 0) return;
    arrangingRef.current = true;
    setArranging(true);
    setLayoutError(false);
    // Let the "Arranging..." state paint before the (synchronous) engine runs.
    await new Promise((r) => window.setTimeout(r, 0));
    try {
      const parentPos = new Map(current.filter((n) => n.type === "zone").map((n) => [n.id, n.position]));
      const sizes = new Map<number, { w: number; h: number }>();
      for (const d of devs) {
        const m = getInternalNode(d.id)?.measured;
        if (m?.width && m?.height) sizes.set(d.data.apiId, { w: m.width, h: m.height });
      }
      const result = autoLayout(
        devs.map((d) => ({
          id: d.data.apiId,
          type: d.data.type,
          zone_id: d.parentId ? Number(d.parentId.slice(2)) : null,
          parent_id: recordsRef.current.get(d.data.apiId)?.parent_id ?? null,
          x: d.position.x + (parentPos.get(d.parentId ?? "")?.x ?? 0),
          y: d.position.y + (parentPos.get(d.parentId ?? "")?.y ?? 0),
        })),
        edgesRef.current.map((e) => ({
          source_id: Number(e.source.slice(2)),
          target_id: Number(e.target.slice(2)),
        })),
        current.flatMap((n) =>
          n.type === "zone"
            ? [
                {
                  id: Number(n.id.slice(2)),
                  collapsed: collapsedRef.current.has(n.id),
                  x: n.position.x,
                  y: n.position.y,
                  width: Number(n.style?.width ?? 0),
                  height: Number(n.style?.height ?? 0),
                },
              ]
            : [],
        ),
        sizes,
      );
      if (!readOnly) record();
      setNodes(applyLayoutToFlow(current, result));
      if (!readOnly) {
        setDirty(true);
        setSaved(false);
      }
      setFitTick((n) => n + 1);
    } catch {
      setLayoutError(true);
    } finally {
      arrangingRef.current = false;
      setArranging(false);
    }
  }, [getInternalNode, setNodes, readOnly, record]);

  const restore = useCallback(
    (snap: LayoutSnapshot | null) => {
      if (!snap) return false;
      // The ref is read by the next record; keep it in step before React re-renders.
      nodesRef.current = applySnapshot(nodesRef.current, snap);
      collapsedRef.current = new Set(snap.collapsed);
      dirtyRef.current = snap.dirty;
      setNodes(nodesRef.current);
      setCollapsed(collapsedRef.current);
      setDirty(snap.dirty);
      if (snap.dirty) setSaved(false);
      return true;
    },
    [setNodes],
  );
  const { undo: historyUndo, redo: historyRedo } = history;
  const undo = useCallback(() => restore(historyUndo()), [restore, historyUndo]);
  const redo = useCallback(() => restore(historyRedo()), [restore, historyRedo]);

  // ---- Multi-select align and distribute ----
  const selectedDevices = useMemo(
    () => nodes.filter((n) => n.type === "device" && n.selected && !(n.parentId && collapsed.has(n.parentId))),
    [nodes, collapsed],
  );
  const selectedIds = useMemo(() => selectedDevices.map((n) => n.id), [selectedDevices]);
  const selectedKey = selectedIds.join("|");
  const mixedZones = useMemo(() => new Set(selectedDevices.map((n) => n.parentId ?? "")).size > 1, [selectedDevices]);
  // The notice belongs to the selection it was raised for.
  const [alignFailedFor, setAlignFailedFor] = useState<string | null>(null);
  const alignError = alignFailedFor === selectedKey;

  const arrange = useCallback(
    (compute: (sel: Box[], obstacles: Box[], grid?: number) => Placement | null) => {
      if (readOnly) return;
      const current = nodesRef.current;
      const sel = current.filter((n) => n.type === "device" && n.selected && !(n.parentId && collapsedRef.current.has(n.parentId)));
      if (sel.length < 2 || new Set(sel.map((n) => n.parentId ?? "")).size > 1) return;
      const parentId = sel[0]!.parentId;
      const chosen = new Set(sel.map((n) => n.id));
      const boxOf = (n: FlowNode): Box => {
        const m = getInternalNode(n.id)?.measured;
        return { id: n.id, x: n.position.x, y: n.position.y, w: m?.width || 180, h: m?.height || 80 };
      };
      const siblings = current.filter((n) => n.type === "device" && n.parentId === parentId);
      const result = compute(
        sel.map(boxOf),
        siblings.filter((n) => !chosen.has(n.id)).map(boxOf),
        snapEnabled() ? GRID : undefined,
      );
      if (!result) {
        setAlignFailedFor(sel.map((n) => n.id).join("|"));
        return;
      }
      setAlignFailedFor(null);
      let grown: { w: number; h: number } | null = null;
      if (parentId) {
        const zone = current.find((n) => n.id === parentId);
        const w = Number(zone?.style?.width);
        const h = Number(zone?.style?.height);
        if (zone && w > 0 && h > 0) {
          grown = fitZone(
            { id: zone.id, x: 0, y: 0, w, h },
            siblings.map((n) => {
              const b = boxOf(n);
              const p = result[n.id];
              return p ? { ...b, ...p } : b;
            }),
          );
        }
      }
      const before = snapshot(current, collapsedRef.current, dirtyRef.current);
      const { pushed } = record();
      const next = current.map((n): FlowNode => {
        const p = result[n.id];
        if (p) return { ...n, position: { x: p.x, y: p.y } };
        if (grown && n.id === parentId) return { ...n, style: { ...n.style, width: grown.w, height: grown.h } };
        return n;
      });
      if (sameLayout(before, snapshot(next, collapsedRef.current, dirtyRef.current))) {
        if (pushed) popHistory();
        return;
      }
      nodesRef.current = next;
      setNodes(next);
      setDirty(true);
      setSaved(false);
    },
    [readOnly, getInternalNode, record, popHistory, setNodes],
  );
  const onAlign = useCallback(
    (op: AlignOp) => arrange((sel, obs, grid) => alignBoxes(sel, op, obs, grid)),
    [arrange],
  );
  const onDistribute = useCallback(
    (op: DistributeOp) => arrange((sel, obs, grid) => distributeBoxes(sel, op, obs, grid)),
    [arrange],
  );

  // Esc drops the selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isTypingTarget(e.target)) return;
      if (!nodesRef.current.some((n) => n.selected)) return;
      setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setNodes]);

  useEffect(() => {
    if (!needsLayout || !initialized || autoRan.current) return;
    autoRan.current = true;
    void runAutoLayout();
  }, [needsLayout, initialized, runAutoLayout]);

  useEffect(() => {
    if (fitTick === 0) return;
    // Zone boxes are re-measured a frame after the new sizes land: fit once they have.
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => void fitView({ padding: FIT_PADDING }));
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [fitTick, fitView]);

  const save = useCallback(async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveLayout(detail.id, nodesRef.current, viewportRef.current, collapsedRef.current);
      setDirty(false);
      setSaved(true);
      history.markAllDirty();
    } catch (e) {
      setSaveError(messageOf(e));
    } finally {
      setSaving(false);
    }
  }, [dirty, saving, detail.id, history]);

  useEffect(() => {
    if (panel.mode === "closed") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (panelDirtyRef.current && isField(e.target)) return;
      closePanel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [panel.mode, closePanel]);

  const getNewPosition = useCallback(() => {
    const r = viewRef.current?.getBoundingClientRect();
    return screenToFlowPosition({
      x: (r?.left ?? 0) + (r?.width ?? 0) / 2,
      y: (r?.top ?? 0) + (r?.height ?? 0) / 2,
    });
  }, [screenToFlowPosition]);

  const onNodeCreated = useCallback(
    (n: ApiNode) => {
      setRecords((m) => new Map(m).set(n.id, n));
      setNodes((ns) => [...ns, nodeToFlow(n, [])]);
      forceClose();
      refreshActivity();
      setCreatedTick((n) => n + 1);
    },
    [setNodes, forceClose, refreshActivity],
  );

  const onNodeSaved = useCallback(
    (n: ApiNode) => {
      setRecords((m) => new Map(m).set(n.id, n));
      const { data } = nodeToFlow(n, []);
      setNodes((ns) =>
        ns.map((f) => (f.id === `n-${n.id}` && f.type === "device" ? { ...f, data } : f)),
      );
      refreshActivity();
    },
    [setNodes, refreshActivity],
  );

  const dropNode = useCallback(
    (id: number) => {
      const fid = `n-${id}`;
      setRecords((m) => {
        const next = new Map(m);
        next.delete(id);
        return next;
      });
      setNodes((ns) => ns.filter((f) => f.id !== fid));
      setEdges((es) => assignParallel(es.filter((e) => e.source !== fid && e.target !== fid)));
      refreshActivity();
    },
    [setNodes, setEdges, refreshActivity],
  );

  const onLinkSaved = useCallback(
    (l: ApiLink) => {
      const { data } = linkToEdge(l);
      setEdges((es) =>
        assignParallel(es.map((e) => (e.id === `l-${l.id}` ? { ...e, data } : e))),
      );
    },
    [setEdges],
  );

  const onLinkCreated = useCallback(
    (l: ApiLink) => setEdges((es) => assignParallel([...es, linkToEdge(l)])),
    [setEdges],
  );

  const onCablesChanged = useCallback(() => {
    api.links
      .list(detail.id)
      .then((fresh) => {
        const ids = new Set(fresh.map((l) => `l-${l.id}`));
        setEdges((es) => {
          const have = new Set(es.map((e) => e.id));
          const kept = es.filter((e) => ids.has(e.id));
          const added = fresh.filter((l) => !have.has(`l-${l.id}`)).map(linkToEdge);
          return kept.length === es.length && added.length === 0 ? es : assignParallel([...kept, ...added]);
        });
      })
      .catch(() => {});
  }, [detail.id, setEdges]);

  const drawerLinks = useMemo<ApiLink[]>(
    () =>
      edges.map((e) => ({
        id: Number(e.id.slice(2)),
        canvas_id: detail.id,
        source_id: Number(e.source.slice(2)),
        target_id: Number(e.target.slice(2)),
        kind: e.data?.kind ?? "ethernet",
        label: e.data?.label ?? "",
        vlan_id: e.data?.vlanId ?? null,
        speed_mbps: e.data?.speedMbps ?? null,
        created_at: "",
        updated_at: "",
      })),
    [edges, detail.id],
  );

  const dropLink = useCallback(
    (id: number) => setEdges((es) => assignParallel(es.filter((e) => e.id !== `l-${id}`))),
    [setEdges],
  );

  const toggleZone = useCallback(
    (id: string) => {
      if (!readOnly) record();
      setCollapsed((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      });
      if (!readOnly) {
        setDirty(true);
        setSaved(false);
      }
    },
    [readOnly, record],
  );

  const toggleAllZones = useCallback(() => {
    const zoneIds = nodesRef.current.filter((n) => n.type === "zone").map((n) => n.id);
    if (zoneIds.length === 0) return;
    if (!readOnly) record();
    setCollapsed((prev) => (zoneIds.every((id) => prev.has(id)) ? new Set() : new Set(zoneIds)));
    if (!readOnly) {
      setDirty(true);
      setSaved(false);
    }
  }, [readOnly, record]);

  const toggleSelectedZone = useCallback(() => {
    const z = nodesRef.current.find((n) => n.type === "zone" && n.selected);
    if (z) toggleZone(z.id);
  }, [toggleZone]);

  const view = useMemo(() => {
    const statusOf = (n: DeviceFlowNode) => toFaceplateStatus(statuses.get(n.data.apiId));
    const kids = new Map<string, (ReturnType<typeof statusOf>)[]>();
    const kidAgents = new Map<string, { agent?: boolean; status?: ReturnType<typeof statusOf> }[]>();
    for (const n of nodes) {
      if (n.type === "device" && n.parentId) {
        const status = statusOf(n);
        kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), status]);
        kidAgents.set(n.parentId, [...(kidAgents.get(n.parentId) ?? []), { agent: n.data.agent, status }]);
      }
    }
    const withStatus = nodes.map((n): FlowNode => {
      if (n.type === "device") {
        const status = statusOf(n);
        return status === n.data.status ? n : { ...n, data: { ...n.data, status } };
      }
      const list = kids.get(n.id) ?? [];
      // Nothing known yet reads as unknown, never as healthy.
      const worst = list.length > 0 ? (worstStatus(list) ?? "unknown") : undefined;
      return {
        ...n,
        data: { ...n.data, collapsed: false, childCount: list.length, worst, agents: agentCounts(kidAgents.get(n.id) ?? []), onToggle: toggleZone },
      };
    });
    return collapseView(withStatus, edges, collapsed);
  }, [nodes, edges, statuses, collapsed, toggleZone]);
  const displayNodes = view.nodes;
  const viewEdges = view.edges;

  const [showLabels, setShowLabels] = useState(readLabels);
  const toggleLabels = useCallback(() => {
    setShowLabels((v) => {
      const next = !v;
      try {
        localStorage.setItem(LABELS_KEY, next ? "1" : "0");
      } catch {
        /* storage unavailable: the toggle still works for this session */
      }
      return next;
    });
  }, []);
  const labelsValue = useMemo(() => ({ showLabels }), [showLabels]);
  const connecting = useConnection().inProgress;

  const obstacles = useMemo(() => {
    const rects = new Map<string, Rect>();
    for (const n of displayNodes) {
      if (n.hidden) continue;
      if (n.type === "zone") {
        if (n.data.collapsed) rects.set(n.id, { x: n.position.x, y: n.position.y, w: CHIP_W, h: CHIP_H });
        continue;
      }
      const internal = getInternalNode(n.id);
      const w = internal?.measured.width;
      const h = internal?.measured.height;
      if (!internal || !w || !h) continue;
      const p = internal.internals.positionAbsolute;
      rects.set(n.id, { x: p.x, y: p.y, w, h });
    }
    return rects;
  // nodesInitialized: measurements arrive after the nodes themselves.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayNodes, getInternalNode, nodesInitialized]);

  const nodesReady = useNodesInitialized();
  const linkStyle = useLinkStyle();
  const { displayEdges, unplaced } = useMemo(() => {
    if (!nodesReady) return { displayEdges: viewEdges, unplaced: 0 };
    const rects = obstacles;
    const boxes = [];
    for (const e of viewEdges) {
      if (e.hidden) continue;
      const label = e.data?.label ?? "";
      const speed = e.data?.speedMbps ? formatSpeed(e.data.speedMbps) : "";
      if (!label && !speed) continue;
      const a = rects.get(e.source);
      const b = rects.get(e.target);
      if (!a || !b) continue;
      const dx = ((e.data?.parallelIndex ?? 0) - ((e.data?.parallelCount ?? 1) - 1) / 2) * 10;
      const others = [...rects].flatMap(([nid, r]) => (nid === e.source || nid === e.target ? [] : [r]));
      const { labelAt } = routeLink(
        { x: a.x + a.w / 2 + dx, y: a.y + a.h },
        { x: b.x + b.w / 2 + dx, y: b.y },
        others,
        linkStyle,
      );
      boxes.push({ id: e.id, x: labelAt.x, y: labelAt.y, ...labelSize(label, speed) });
    }
    const placed = placeLabels(boxes, [...rects.values()]);
    let missed = 0;
    for (const pos of placed.values()) if (pos === null) missed++;
    return {
      displayEdges: viewEdges.map((e) => {
        const pos = placed.get(e.id);
        return pos === undefined || !e.data ? e : { ...e, data: { ...e.data, labelPos: pos } };
      }),
      unplaced: missed,
    };
  }, [nodesReady, obstacles, viewEdges, linkStyle]);

  const flowEdges = useMemo(() => {
    const ok = new Set<string>();
    for (const n of nodes) {
      if (n.type === "device" && toFaceplateStatus(statuses.get(n.data.apiId)) === "ok") ok.add(n.id);
    }
    return displayEdges.map((e) => {
      const flow = ok.has(e.source) && ok.has(e.target);
      if (!e.data || !!e.data.flow === flow) return e;
      return { ...e, data: { ...e.data, flow } };
    });
  }, [displayEdges, nodes, statuses]);

  const bgProps = backgroundProps(useResolvedPattern());

  const devices = useMemo(
    () =>
      nodes.flatMap((n) =>
        n.type === "device"
          ? [{ id: n.data.apiId, type: n.data.type, label: n.data.label, hostname: n.data.hostname, ip: n.data.ip }]
          : [],
      ),
    [nodes],
  );

  const goToDevice = useCallback(
    (id: number) => {
      const fid = `n-${id}`;
      const internal = getInternalNode(fid);
      const pos = internal?.internals.positionAbsolute ?? nodesRef.current.find((n) => n.id === fid)?.position;
      if (pos) {
        const w = internal?.measured.width ?? 180;
        const h = internal?.measured.height ?? 80;
        const reduce =
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        void setCenter(pos.x + w / 2, pos.y + h / 2, { zoom: getZoom(), duration: reduce ? 0 : 200 });
      }
      setNodes((ns) => ns.map((n) => (n.selected === (n.id === fid) ? n : { ...n, selected: n.id === fid })));
      requestPanel({ mode: "node", id });
    },
    [getInternalNode, setCenter, getZoom, setNodes, requestPanel],
  );

  const focusSearch = useCallback(() => searchRef.current?.focus(), []);
  const addDevice = useCallback(() => requestPanel({ mode: "create-node" }), [requestPanel]);

  useHotkeys(
    readOnly
      ? { "/": focusSearch }
      : { "/": focusSearch, n: addDevice, l: () => void runAutoLayout() },
  );
  useHotkeys({ t: toggleLabels, z: toggleSelectedZone });
  // "#" needs Shift on many layouts, which useHotkeys ignores, so it has its own listener.
  useEffect(() => {
    if (readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "#" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      toggleSnap();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [readOnly, toggleSnap]);

  useEffect(() => {
    if (readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
      if (isTypingTarget(e.target)) return;
      const k = e.key.toLowerCase();
      let ran = false;
      if (k === "z") ran = e.shiftKey ? redo() : undo();
      else if (k === "y" && e.ctrlKey && !e.shiftKey) ran = redo();
      if (ran) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [readOnly, undo, redo]);

  const exportImage = useCallback(
    async (
      kind: "png" | "svg",
      theme: Theme = resolveTheme(getTheme()),
      pattern: CanvasPattern = getCanvasPattern(),
    ) => {
      const root = viewRef.current;
      if (!root || exporting) return;
      setExporting(true);
      setSaveError(null);
      try {
        await exportCanvasImage(kind, root, getNodes(), slug(detail.name) || "canvas", theme, pattern);
      } catch (e) {
        setSaveError(messageOf(e));
      } finally {
        setExporting(false);
      }
    },
    [exporting, getNodes, detail.name],
  );

  const exportLayoutJson = useCallback(async () => {
    setSaveError(null);
    try {
      let name = `gridhaven-${slug(detail.name) || "canvas"}-layout.json`;
      const file = await api.canvases.exportLayout(detail.id, (n) => {
        name = n;
      });
      downloadJson(file, name);
    } catch (e) {
      setSaveError(messageOf(e));
    }
  }, [detail.id, detail.name]);

  const importFile = useCallback(
    async (file: File) => {
      setSaveError(null);
      try {
        const parsed = parseLayoutFile(await file.text());
        if (dirty && !window.confirm("Discard unsaved layout changes and import?")) return;
        await api.canvases.importLayout(detail.id, parsed);
        history.clear();
        onReloaded(await api.canvases.get(detail.id));
      } catch (e) {
        setSaveError(messageOf(e));
      }
    },
    [dirty, detail.id, onReloaded, history],
  );

  const openImport = useCallback(() => exportRef.current?.openImport(), []);

  useEffect(() => {
    if (!imported) return;
    const t = window.setTimeout(() => setImported(false), 2000);
    return () => window.clearTimeout(t);
  }, [imported]);

  useRegisterCommands(
    [
      ...(readOnly
        ? []
        : [{ id: "canvas:add", label: "Add device", group: "Canvas" as const, hint: "N", run: addDevice }]),
      ...(dirty && !readOnly
        ? [{ id: "canvas:save", label: "Save layout", group: "Canvas" as const, hint: "Ctrl S", run: () => void save() }]
        : []),
      ...(readOnly
        ? []
        : [
            { id: "canvas:undo", label: "Canvas: Undo", group: "Canvas" as const, hint: "Ctrl+Z", run: () => void undo() },
            { id: "canvas:redo", label: "Canvas: Redo", group: "Canvas" as const, hint: "Ctrl+Shift+Z", run: () => void redo() },
          ]),
      ...(readOnly || isEmpty
        ? []
        : [{ id: "canvas:auto-layout", label: "Auto layout", group: "Canvas" as const, hint: "L", run: () => void runAutoLayout() }]),
      { id: "canvas:search", label: "Search devices", group: "Canvas", hint: "/", run: focusSearch },
      ...(isEmpty
        ? []
        : [
            { id: "canvas:export-png", label: "Export as PNG", group: "Canvas" as const, run: () => void exportImage("png") },
            { id: "canvas:export-svg", label: "Export as SVG", group: "Canvas" as const, run: () => void exportImage("svg") },
          ]),
      { id: "canvas:export-json", label: "Export layout JSON", group: "Canvas", run: () => void exportLayoutJson() },
      ...(readOnly
        ? []
        : [{ id: "canvas:import-json", label: "Import layout JSON", group: "Canvas" as const, run: openImport }]),
      { id: "canvas:labels", label: "Canvas: Toggle edge labels", group: "Canvas", hint: "T", run: toggleLabels },
      ...(readOnly
        ? []
        : [{ id: "canvas:snap", label: "Canvas: Toggle snap to grid", group: "Canvas" as const, hint: "#", run: toggleSnap }]),
      ...(nodes.some((n) => n.type === "zone")
        ? [{ id: "canvas:zones", label: "Collapse/expand all zones", group: "Canvas" as const, hint: "Z", run: toggleAllZones }]
        : []),
      { id: "canvas:fit", label: "Fit view", group: "Canvas", run: () => void fitView({ padding: FIT_PADDING }) },
      ...devices.map((d) => ({
        id: `device:${d.id}`,
        label: `Go to device: ${d.label}`,
        group: "Devices" as const,
        run: () => goToDevice(d.id),
      })),
    ],
    [readOnly, addDevice, runAutoLayout, dirty, save, focusSearch, fitView, devices, goToDevice, isEmpty, exportImage, exportLayoutJson, openImport, toggleLabels, toggleSnap, nodes, toggleAllZones, undo, redo],
  );

  useEffect(() => {
    if (!saved) return;
    const t = window.setTimeout(() => setSaved(false), 2000);
    return () => window.clearTimeout(t);
  }, [saved]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && dirty) {
        e.preventDefault();
        void save();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dirty, save]);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Discard unsaved layout changes?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  return (
    <LabelsContext.Provider value={labelsValue}>
    <ObstaclesContext.Provider value={obstacles}>
    <div
      className={connecting ? "canvas-view canvas-view--connecting" : "canvas-view"}
      ref={viewRef}
      data-lod={lod}
      tabIndex={-1}
    >
      <TopbarActions>
        <div className="canvas-bar">
          <CanvasSwitcher currentId={detail.id} name={detail.name} />
          <LiveIndicator connection={connection} />
          <CanvasSearch ref={searchRef} devices={devices} onPick={goToDevice} />
          <span className="canvas-bar__state" role="status" aria-live="polite">
            {dirty ? "Unsaved changes" : imported ? "Layout imported" : saved ? "Saved" : ""}
          </span>
          {(saveError ?? connectError) && (
            <span role="alert" className="canvas-bar__error">
              {saveError ?? connectError}
            </span>
          )}
          <button
            type="button"
            className="btn btn--secondary canvas-bar__toggle"
            aria-pressed={showLabels}
            aria-keyshortcuts="T"
            title="Labels (T)"
            disabled={isEmpty}
            onClick={toggleLabels}
          >
            Labels
          </button>
          {!readOnly && (
            <button
              type="button"
              className="btn btn--secondary canvas-bar__toggle"
              aria-pressed={snapOn}
              aria-keyshortcuts="#"
              title="Snap to grid (#)"
              disabled={isEmpty}
              onClick={toggleSnap}
            >
              Snap
            </button>
          )}
          {!readOnly && (
            <>
              <button
                type="button"
                className="btn btn--secondary"
                aria-label="Add device"
                onClick={() => requestPanel({ mode: "create-node" })}
              >
                Add<span className="canvas-bar__more"> device</span>
              </button>
              <span className="canvas-bar__history" role="group" aria-label="History">
                <button
                  type="button"
                  className="btn btn--secondary canvas-bar__icon"
                  aria-label="Undo"
                  aria-keyshortcuts="Control+Z"
                  title="Undo (Ctrl+Z)"
                  disabled={!history.canUndo}
                  onClick={() => void undo()}
                >
                  <UndoIcon />
                </button>
                <button
                  type="button"
                  className="btn btn--secondary canvas-bar__icon"
                  aria-label="Redo"
                  aria-keyshortcuts="Control+Shift+Z"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={!history.canRedo}
                  onClick={() => void redo()}
                >
                  <RedoIcon />
                </button>
              </span>
              <button
                type="button"
                className="btn btn--secondary"
                aria-keyshortcuts="L"
                disabled={isEmpty || arranging}
                {...(arranging ? {} : { "aria-label": "Auto layout" })}
                onClick={() => void runAutoLayout()}
              >
                {arranging ? (
                  "Arranging..."
                ) : (
                  <>
                    Auto<span className="canvas-bar__more"> layout</span>
                  </>
                )}
              </button>
              <ExportMenu
                ref={exportRef}
                empty={isEmpty}
                busy={exporting}
                dirty={dirty}
                onImage={(k, t, p) => void exportImage(k, t, p)}
                onExportLayout={() => void exportLayoutJson()}
                onImportFile={(f) => void importFile(f)}
              />
              <button
                type="button"
                className="btn btn--primary"
                disabled={!dirty || saving}
                aria-label="Save layout"
                onClick={() => void save()}
              >
                Save<span className="canvas-bar__more"> layout</span>
              </button>
            </>
          )}
        </div>
      </TopbarActions>

      <MapHeader
        state={activity.summary}
        readOnly={readOnly}
        onRetry={activity.retrySummary}
        onScanned={activity.refresh}
      />

      <ReactFlow
        nodes={displayNodes}
        edges={flowEdges}
        data-label-unplaced={unplaced}
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        elevateEdgesOnSelect={false}
        edgesReconnectable={!readOnly}
        deleteKeyCode={readOnly ? null : undefined}
        isValidConnection={isValidConnection}
        multiSelectionKeyCode={MULTI_KEYS}
        selectionKeyCode="Shift"
        selectionMode={SelectionMode.Full}
        onNodeClick={(e, n) => {
          if (e.shiftKey || e.metaKey || e.ctrlKey) return;
          if (n.type === "device")
            requestPanel({ mode: "node", id: Number(n.id.slice(2)) });
        }}
        onEdgeClick={(_e, edge) =>
          requestPanel({ mode: "link", id: Number(edge.id.slice(2)) })
        }
        onPaneClick={() => {
          if (panel.mode !== "closed") closePanel();
        }}
        onNodeDragStart={startGesture}
        onSelectionDragStart={startGesture}
        onSelectionDragStop={endGesture}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        {...(hasSavedViewport ? { defaultViewport: vp } : {})}
        onMoveEnd={(event, viewport) => {
          viewportRef.current = viewport;
          if (event && !readOnly) {
            setDirty(true);
            setSaved(false);
          }
        }}
        panOnScroll={false}
        zoomOnScroll
        proOptions={{ hideAttribution: false }}
      >
        {bgProps && <Background {...bgProps} />}
        {!hasSavedViewport && !startedEmpty && !needsLayout && <FitOnce />}
        <AlignmentGuides guides={guides} />
        {!readOnly && (
          <AlignToolbar ids={selectedIds} mixed={mixedZones} onAlign={onAlign} onDistribute={onDistribute} />
        )}
        <Controls showInteractive={false} position="bottom-right" />
        <MiniMap pannable zoomable nodeClassName={miniMapClass} nodeColor={miniMapColor} position="bottom-right" style={{ width: 160, height: 112 }} />
      </ReactFlow>

      <div className="canvas-dock">
        {!readOnly && (
          <UnresolvedNeighbours
            canvasId={detail.id}
            onPick={goToDevice}
            onAdd={(prefill) => requestPanel({ mode: "create-node", prefill })}
            refreshToken={neighboursTick}
            createdToken={createdTick}
            onResolved={onCablesChanged}
          />
        )}
        <RecentChanges state={activity.changes} onRetry={activity.retryChanges} onPick={goToDevice} />
      </div>

      {arrivalNotice && !noticeGone && (
        <div className="canvas-notice">
          <span role="alert" className="canvas-notice__error">
            {arrivalNotice}{" "}
            <button type="button" className="canvas-notice__btn" onClick={() => setNoticeGone(true)}>
              Dismiss
            </button>
          </span>
        </div>
      )}

      {alignError && (
        <div className="canvas-notice">
          <span role="alert" className="canvas-notice__error">
            Can't align without overlapping cards{" "}
            <button type="button" className="canvas-notice__btn" onClick={() => setAlignFailedFor(null)}>
              Dismiss
            </button>
          </span>
        </div>
      )}

      {layoutError && (
        <div className="canvas-notice">
          <span role="alert" className="canvas-notice__error">
            Auto layout failed{" "}
            <button type="button" className="canvas-notice__btn" onClick={() => void runAutoLayout()}>
              Retry
            </button>
          </span>
        </div>
      )}

      {isEmpty && panel.mode === "closed" && (
        <div className="canvas-empty">
          <div className="empty">
            <h3 className="empty__title">This canvas is empty</h3>
            <p className="page__lede">
              {readOnly ? "Nothing has been mapped here yet." : "Add a device to start mapping this network."}
            </p>
            {!readOnly && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => requestPanel({ mode: "create-node" })}
              >
                Add device
              </button>
            )}
            <BackLink />
          </div>
        </div>
      )}

      {!readOnly && panel.mode === "create-node" && (
        <EditorPanel title="New device" onClose={closePanel}>
          <NodeForm
            key={panel.prefill ? `new-${JSON.stringify(panel.prefill)}` : "new"}
            prefill={panel.prefill}
            canvasId={detail.id}
            getPosition={getNewPosition}
            onCreated={onNodeCreated}
            onCancel={closePanel}
            onDirtyChange={onPanelDirty}
          />
        </EditorPanel>
      )}

      {panel.mode === "node" && (
        <EditorPanel title="Device" onClose={closePanel} variant="sheet">
          {records.get(panel.id) ? (
            <DeviceDrawer
              key={panel.id}
              node={records.get(panel.id)!}
              canvasId={detail.id}
              nodes={Array.from(records.values())}
              links={drawerLinks}
              statuses={statuses}
              lastSeen={lastSeen}
              readOnly={readOnly}
              checksTick={checksTick}
              onChecksChanged={refreshStatus}
              onEdit={() => requestPanel({ mode: "edit-node", id: panel.id })}
              onSelectPeer={goToDevice}
              onLinkCreated={onLinkCreated}
              onCablesChanged={onCablesChanged}
              onPolled={() => {
                setNeighboursTick((n) => n + 1);
                onCablesChanged();
              }}
            />
          ) : (
            <Gone what="device" onClose={closePanel} />
          )}
        </EditorPanel>
      )}

      {!readOnly && panel.mode === "edit-node" && (
        <EditorPanel title="Edit device" onClose={closePanel}>
          {records.get(panel.id) ? (
            <NodeForm
              key={panel.id}
              canvasId={detail.id}
              node={records.get(panel.id)}
              linkCount={
                edges.filter(
                  (e) =>
                    e.source === `n-${panel.id}` || e.target === `n-${panel.id}`,
                ).length
              }
              onSaved={(n) => {
                onNodeSaved(n);
                panelDirtyRef.current = false;
                setPanel({ mode: "node", id: n.id });
              }}
              onDeleted={() => {
                dropNode(panel.id);
                forceClose();
              }}
              onGone={() => {
                dropNode(panel.id);
                panelDirtyRef.current = false;
              }}
              onCancel={() => requestPanel({ mode: "node", id: panel.id })}
              onDirtyChange={onPanelDirty}
            />
          ) : (
            <Gone what="device" onClose={closePanel} />
          )}
        </EditorPanel>
      )}

      {panel.mode === "link" && (
        <EditorPanel title="Link" onClose={closePanel}>
          {(() => {
            const edge = edges.find((e) => e.id === `l-${panel.id}`);
            if (!edge) return <Gone what="link" onClose={closePanel} />;
            const link: ApiLink = {
              id: panel.id,
              canvas_id: detail.id,
              source_id: Number(edge.source.slice(2)),
              target_id: Number(edge.target.slice(2)),
              kind: edge.data?.kind ?? "ethernet",
              label: edge.data?.label ?? "",
              vlan_id: edge.data?.vlanId ?? null,
              speed_mbps: edge.data?.speedMbps ?? null,
              created_at: "",
              updated_at: "",
            };
            const nameOf = (id: number) => records.get(id)?.label ?? "Unknown device";
            if (readOnly) {
              return (
                <DetailList
                  rows={[
                    ["From", nameOf(link.source_id)],
                    ["To", nameOf(link.target_id)],
                    ["Kind", link.kind],
                    ["Label", link.label],
                    ["VLAN", link.vlan_id === null ? "" : String(link.vlan_id)],
                    ["Speed", link.speed_mbps === null ? "" : `${link.speed_mbps} Mbps`],
                  ]}
                />
              );
            }
            return (
              <LinkForm
                key={panel.id}
                link={link}
                fromLabel={nameOf(link.source_id)}
                toLabel={nameOf(link.target_id)}
                onSaved={onLinkSaved}
                onDeleted={() => {
                  dropLink(panel.id);
                  forceClose();
                }}
                onGone={() => {
                  dropLink(panel.id);
                  panelDirtyRef.current = false;
                }}
                onDirtyChange={onPanelDirty}
              />
            );
          })()}
        </EditorPanel>
      )}
    </div>
    </ObstaclesContext.Provider>
    </LabelsContext.Provider>
  );
}

function Gone({ what, onClose }: { what: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);
  return (
    <div className="editor-panel__gone">
      <p>This {what} no longer exists</p>
      <button
        ref={closeRef}
        type="button"
        className="btn btn--secondary"
        onClick={onClose}
      >
        Close
      </button>
    </div>
  );
}

/** Fits the view once, after React Flow has measured the nodes. */
function FitOnce() {
  const initialized = useNodesInitialized();
  const { fitView } = useReactFlow();
  const done = useRef(false);
  useEffect(() => {
    if (!initialized || done.current) return;
    done.current = true;
    void fitView({ padding: FIT_PADDING });
  }, [initialized, fitView]);
  return null;
}

export default function CanvasView() {
  const { id } = useParams();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [rev, setRev] = useState(0);
  const num = Number(id);
  const invalidId = !Number.isInteger(num);

  useEffect(() => {
    let live = true;
    if (invalidId) return;
    api.canvases
      .get(num)
      .then((detail) => live && setState({ status: "ready", detail }))
      .catch(
        (e: unknown) =>
          live &&
          setState({
            status: "error",
            message: messageOf(e),
            notFound: e instanceof ApiError && e.status === 404,
          }),
      );
    return () => {
      live = false;
    };
  }, [num, invalidId, attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  const onReloaded = useCallback((detail: CanvasDetail) => {
    setState({ status: "ready", detail });
    setRev((n) => n + 1);
  }, []);

  const view: State = invalidId
    ? { status: "error", message: "Canvas not found", notFound: true }
    : state;

  if (view.status === "loading") {
    return (
      <div role="status" className="canvas-skeleton">
        <span className="sr-only">Loading canvas</span>
      </div>
    );
  }

  if (view.status === "error") {
    return (
      <div className="canvas-message">
        <div role="alert" className="notice">
          {view.notFound ? (
            <>
              <p>Canvas not found</p>
              <BackLink />
            </>
          ) : (
            <>
              <p>{view.message}</p>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={retry}
              >
                Retry
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <ReactFlowProvider key={`${view.detail.id}:${rev}`}>
      <Editor detail={view.detail} justImported={rev > 0} onReloaded={onReloaded} />
    </ReactFlowProvider>
  );
}
