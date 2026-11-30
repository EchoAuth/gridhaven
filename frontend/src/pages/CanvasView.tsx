import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useBlocker, useParams } from "react-router";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Node as RFNode,
  type OnNodesChange,
  type Viewport,
} from "@xyflow/react";
import { TopbarActions } from "../app/TopbarActions";
import { ApiError, api } from "../api/client";
import type { CanvasDetail, Layout } from "../api/types";
import type { DeviceFlowNode, ZoneFlowNode } from "../canvas/flowTypes";
import { buildLayout } from "../canvas/layout";
import { edgeTypes, nodeTypes } from "../canvas/registry";
import { toFlow } from "../canvas/toFlow";
import "../canvas/flow.css";
import "./pages.css";
import "./canvas-view.css";

type State =
  | { status: "loading" }
  | { status: "error"; message: string; notFound: boolean }
  | { status: "ready"; detail: CanvasDetail };

type FlowNode = ZoneFlowNode | DeviceFlowNode;

function messageOf(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : "Request failed";
}

/** One PUT carrying the whole layout. */
export function saveLayout(
  canvasId: number,
  nodes: FlowNode[],
  viewport: Viewport,
): Promise<Layout> {
  return api.canvases.putLayout(canvasId, buildLayout(nodes, viewport));
}

const miniMapClass = (n: RFNode) => (n.type === "zone" ? "mm-zone" : "mm-device");

function BackLink() {
  return (
    <Link to="/canvas" className="btn btn--secondary">
      Back to canvases
    </Link>
  );
}

function Editor({ detail }: { detail: CanvasDetail }) {
  const [initial] = useState(() => toFlow(detail));
  const [nodes, , onNodesChange] = useNodesState<FlowNode>(initial.nodes);
  const viewportRef = useRef<Viewport>(detail.viewport);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const vp = detail.viewport;
  const hasSavedViewport = vp.zoom !== 1 || vp.x !== 0 || vp.y !== 0;
  const isEmpty = detail.nodes.length === 0 && detail.zones.length === 0;

  const handleNodesChange = useCallback<OnNodesChange<FlowNode>>(
    (changes) => {
      onNodesChange(changes);
      for (const c of changes) {
        if (
          (c.type === "position" && c.dragging === false) ||
          (c.type === "dimensions" && c.resizing === false)
        ) {
          setDirty(true);
          setSaved(false);
          break;
        }
      }
    },
    [onNodesChange],
  );

  const nodesRef = useRef(nodes);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  const save = useCallback(async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveLayout(detail.id, nodesRef.current, viewportRef.current);
      setDirty(false);
      setSaved(true);
    } catch (e) {
      setSaveError(messageOf(e));
    } finally {
      setSaving(false);
    }
  }, [dirty, saving, detail.id]);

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
    <div className="canvas-view">
      <TopbarActions>
        <div className="canvas-bar">
          <span className="canvas-bar__name" title={detail.name}>
            {detail.name}
          </span>
          {dirty && <span className="canvas-bar__state">Unsaved changes</span>}
          {!dirty && saved && <span className="canvas-bar__state">Saved</span>}
          {saveError && (
            <span role="alert" className="canvas-bar__error">
              {saveError}
            </span>
          )}
          <button
            type="button"
            className="btn btn--primary"
            disabled={!dirty || saving}
            onClick={() => void save()}
          >
            Save layout
          </button>
        </div>
      </TopbarActions>

      <ReactFlow
        nodes={nodes}
        edges={initial.edges}
        onNodesChange={handleNodesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        {...(hasSavedViewport ? { defaultViewport: vp } : {})}
        onMoveEnd={(event, viewport) => {
          viewportRef.current = viewport;
          if (event) {
            setDirty(true);
            setSaved(false);
          }
        }}
        panOnScroll={false}
        zoomOnScroll
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="var(--line)" />
        {!hasSavedViewport && !isEmpty && <FitOnce />}
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeClassName={miniMapClass} />
      </ReactFlow>

      {isEmpty && (
        <div className="canvas-empty">
          <div className="empty">
            <h3 className="empty__title">This canvas is empty</h3>
            <p className="page__lede">
              Devices arrive in the next milestone, through the node editor or discovery.
            </p>
            <BackLink />
          </div>
        </div>
      )}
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
    // This xyflow version reads a numeric padding as pixels; a percentage string gives 15%.
    void fitView({ padding: "15%" });
  }, [initialized, fitView]);
  return null;
}

export default function CanvasView() {
  const { id } = useParams();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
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
              <button type="button" className="btn btn--secondary" onClick={retry}>
                Retry
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return <Editor key={view.detail.id} detail={view.detail} />;
}
