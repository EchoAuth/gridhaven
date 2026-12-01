import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type { Canvas, FloorPin, FloorPlan, Node, NodeType, Rack } from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import FloorPlanViewer, { PIN_MIME, type DropTarget } from "../floorplans/FloorPlanViewer";
import { unpinned, type Point } from "../floorplans/geometry";
import { RackIcon } from "../icons/nav";
import { ServerIcon, nodeIcons } from "../icons/nodes";
import { useLiveStatus } from "../live/useLiveStatus";
import Dialog from "../models/Dialog";
import FloorPlanForm from "./FloorPlanForm";
import "./pages.css";
import "../racks/racks.css";
import "../floorplans/floorplans.css";

const SKELETON_ROWS = 4;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string; notFound?: boolean }
  | { status: "ready"; data: T };

function Skeleton({ detail = false }: { detail?: boolean }) {
  return (
    <>
      <div className="rk-skeletons" aria-hidden="true">
        {detail ? (
          <span className="rk-skel fp-skel--panel" />
        ) : (
          Array.from({ length: SKELETON_ROWS }, (_, i) => <span key={i} className="rk-skel" />)
        )}
      </div>
      <div role="status" className="sr-only">
        Loading floor plans
      </div>
    </>
  );
}

function ErrorNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="notice">
      <p>{message}</p>
      <button type="button" className="btn btn--secondary" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

function useCanvases() {
  const [state, setState] = useState<Load<Canvas[]>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.resolve(api.canvases.list())
      .then((list) => live && setState({ status: "ready", data: Array.isArray(list) ? list : [] }))
      .catch((e: unknown) => live && setState({ status: "error", message: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [attempt]);
  return { state, retry: () => setAttempt((n) => n + 1) };
}

function PlanRow({ plan, base }: { plan: FloorPlan; base: string }) {
  return (
    <li>
      <Link className="fp-row" to={`${base}/floor-plans/${plan.id}`}>
        <span className="fp-row__name">{plan.name}</span>
        <span className="fp-row__pins num">
          {plan.pins.length} {plan.pins.length === 1 ? "pin" : "pins"}
        </span>
        <span className="fp-row__img">{plan.has_image ? "Image" : "No image"}</span>
        <span className="fp-row__date num">{plan.updated_at.slice(0, 10)}</span>
      </Link>
    </li>
  );
}

function PlanList() {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { state: canvases, retry: retryCanvases } = useCanvases();
  const [formOpen, setFormOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ key: string; plans?: FloorPlan[]; error?: string } | null>(null);

  const list = canvases.status === "ready" ? canvases.data : [];
  const wanted = Number(params.get("canvas"));
  const canvasId = list.find((c) => c.id === wanted)?.id ?? list[0]?.id ?? null;
  const requestKey = `${canvasId}|${version}`;

  useEffect(() => {
    if (canvasId === null) return;
    let live = true;
    Promise.resolve(api.listFloorPlans(canvasId))
      .then((plans) => live && setResult({ key: requestKey, plans: Array.isArray(plans) ? plans : [] }))
      .catch((e: unknown) => live && setResult({ key: requestKey, error: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [canvasId, requestKey]);

  const plansLoad: Load<FloorPlan[]> =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? { status: "ready", data: [] }
        : !result || result.key !== requestKey
          ? { status: "loading" }
          : result.plans
            ? { status: "ready", data: result.plans }
            : { status: "error", message: result.error ?? "Request failed" };

  const creating = !readOnly && canvasId !== null && (formOpen || params.get("new") === "1");
  function closeForm() {
    setFormOpen(false);
    if (params.get("new")) {
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          out.delete("new");
          return out;
        },
        { replace: true },
      );
    }
  }

  const refetch = useCallback(() => {
    if (canvases.status === "error") retryCanvases();
    else setVersion((v) => v + 1);
  }, [canvases.status, retryCanvases]);

  return (
    <section className="racks floorplans" aria-labelledby="fp-title">
      <header className="racks__head">
        <h2 id="fp-title">Floor plans</h2>
        <div className="racks__tools">
          {list.length > 0 && (
            <label className="rk-field">
              <span className="sr-only">Canvas</span>
              <select
                value={canvasId ?? ""}
                onChange={(e) =>
                  setParams(
                    (prev) => {
                      const out = new URLSearchParams(prev);
                      out.set("canvas", e.target.value);
                      return out;
                    },
                    { replace: true },
                  )
                }
              >
                {list.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!readOnly && canvasId !== null && (
            <button type="button" className="btn btn--primary" onClick={() => setFormOpen(true)}>
              New floor plan
            </button>
          )}
        </div>
      </header>

      {plansLoad.status === "loading" && <Skeleton />}
      {plansLoad.status === "error" && <ErrorNotice message={plansLoad.message} onRetry={refetch} />}

      {plansLoad.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">Floor plans belong to a canvas. Create a canvas first, then add its plans here.</p>
        </div>
      )}

      {plansLoad.status === "ready" && canvasId !== null && plansLoad.data.length === 0 && (
        <div className="empty">
          <h3 className="empty__title">No floor plans on this canvas</h3>
          <p className="page__lede">
            A floor plan is an uploaded drawing of a room or building with pins that show where each device and rack
            sits and whether it is up.
          </p>
          {!readOnly && (
            <button type="button" className="btn btn--primary" onClick={() => setFormOpen(true)}>
              New floor plan
            </button>
          )}
        </div>
      )}

      {plansLoad.status === "ready" && plansLoad.data.length > 0 && (
        <ul className="rk-list" aria-label="Floor plans">
          {plansLoad.data.map((p) => (
            <PlanRow key={p.id} plan={p} base={base} />
          ))}
        </ul>
      )}

      {creating && (
        <FloorPlanForm
          plan={null}
          canvasId={canvasId}
          onClose={closeForm}
          onSaved={(p) => {
            closeForm();
            navigate(`${base}/floor-plans/${p.id}`);
          }}
        />
      )}
    </section>
  );
}

type Tray = { nodes: Node[]; racks: Rack[] } | { error: string } | null;

function PlanBody({
  plan,
  readOnly,
  base,
  selectedId,
  onSelect,
  run,
}: {
  plan: FloorPlan;
  readOnly: boolean;
  base: string;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  run: (action: () => Promise<unknown>, what: string) => Promise<boolean>;
}) {
  const { statuses } = useLiveStatus(plan.canvas_id);
  const [tray, setTray] = useState<Tray>(null);
  const [removing, setRemoving] = useState<FloorPin | null>(null);

  useEffect(() => {
    if (readOnly) return;
    let live = true;
    Promise.all([api.nodes.list(plan.canvas_id), api.listRacks(plan.canvas_id)])
      .then(([nodes, racks]) => live && setTray({ nodes, racks }))
      .catch((e: unknown) => live && setTray({ error: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [plan.canvas_id, readOnly]);

  const left = useMemo(
    () => (tray && "nodes" in tray ? unpinned(tray.nodes, tray.racks, plan.pins) : null),
    [tray, plan.pins],
  );

  async function place(target: DropTarget, at: Point, label: string) {
    let created: FloorPin | null = null;
    const ok = await run(async () => {
      created = await api.createFloorPin(plan.id, { ...target, x: at.x, y: at.y });
    }, `Could not place ${label}`);
    if (ok && created) onSelect((created as FloorPin).id);
  }

  const labelOf = (t: DropTarget) =>
    (t.node_id !== undefined
      ? tray && "nodes" in tray && tray.nodes.find((n) => n.id === t.node_id)?.label
      : tray && "racks" in tray && tray.racks.find((r) => r.id === t.rack_id)?.name) || "device";

  return (
    <div className="fp-body">
      <div className="rk-panel fp-panel">
        <FloorPlanViewer
          plan={plan}
          base={base}
          readOnly={readOnly}
          selectedId={selectedId}
          live={statuses}
          onSelect={onSelect}
          onMove={(pin, at) => run(() => api.updateFloorPin(pin.id, at), `Could not move ${pin.label || pin.target_label}`)}
          onDropTarget={(t, at) => void place(t, at, labelOf(t))}
          onRename={(pin, label) =>
            run(() => api.updateFloorPin(pin.id, { label }), `Could not rename ${pin.label || pin.target_label}`)
          }
          onRemove={setRemoving}
        />
      </div>

      {!readOnly && (
        <aside className="fp-tray" aria-label="Not on this plan">
          <h3 className="rk-side__h">Not on this plan</h3>
          {tray === null && <p className="rk-hint">Loading devices</p>}
          {tray && "error" in tray && <p className="rk-hint">Could not load devices: {tray.error}</p>}
          {left && left.nodes.length + left.racks.length === 0 && (
            <p className="rk-hint">Every device and rack on this canvas is pinned.</p>
          )}
          {left && left.nodes.length + left.racks.length > 0 && (
            <ul className="fp-tray__list">
              {left.nodes.map((n) => {
                const Icon = nodeIcons[n.type as NodeType] ?? ServerIcon;
                return (
                  <li
                    key={`n${n.id}`}
                    className="fp-item"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(PIN_MIME, JSON.stringify({ node_id: n.id }));
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                  >
                    <Icon className="fp-item__icon" />
                    <span className="fp-item__label">{n.label}</span>
                    <button
                      type="button"
                      className="btn btn--secondary fp-item__btn"
                      aria-label={`Place ${n.label}`}
                      onClick={() => void place({ node_id: n.id }, { x: 0.5, y: 0.5 }, n.label)}
                      disabled={!plan.has_image}
                    >
                      Place
                    </button>
                  </li>
                );
              })}
              {left.racks.map((r) => (
                <li
                  key={`r${r.id}`}
                  className="fp-item"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(PIN_MIME, JSON.stringify({ rack_id: r.id }));
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                >
                  <RackIcon className="fp-item__icon" />
                  <span className="fp-item__label">{r.name}</span>
                  <button
                    type="button"
                    className="btn btn--secondary fp-item__btn"
                    aria-label={`Place rack ${r.name}`}
                    onClick={() => void place({ rack_id: r.id }, { x: 0.5, y: 0.5 }, r.name)}
                    disabled={!plan.has_image}
                  >
                    Place
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}

      {removing && (
        <Dialog title="Remove pin" onClose={() => setRemoving(null)}>
          <p className="page__lede">
            Remove the pin for {removing.label || removing.target_label}? The {removing.target_type} itself is not
            deleted.
          </p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setRemoving(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                const pin = removing;
                setRemoving(null);
                onSelect(null);
                void run(() => api.deleteFloorPin(pin.id), `Could not remove ${pin.label || pin.target_label}`);
              }}
            >
              Remove pin
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function PlanDetail({ id }: { id: number }) {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const [state, setState] = useState<Load<FloorPlan>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removingImage, setRemovingImage] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [kept, setKept] = useState<FloorPlan | null>(null);

  const fetchPlan = useCallback(async (): Promise<void> => {
    try {
      const data = await api.getFloorPlan(id);
      setState({ status: "ready", data });
      setKept(data);
    } catch (e) {
      setState({ status: "error", message: messageOf(e), notFound: e instanceof ApiError && e.status === 404 });
    }
  }, [id]);

  useEffect(() => {
    let live = true;
    Promise.resolve(api.getFloorPlan(id))
      .then((data) => {
        if (!live) return;
        setState({ status: "ready", data });
        setKept(data);
      })
      .catch(
        (e: unknown) =>
          live && setState({ status: "error", message: messageOf(e), notFound: e instanceof ApiError && e.status === 404 }),
      );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  const current = state.status === "ready" ? state.data : kept && kept.id === id ? kept : null;

  /** Runs a mutation; any failure shows the server's reason and refetches the plan. */
  const run = useCallback(
    async (action: () => Promise<unknown>, what: string): Promise<boolean> => {
      setBanner(null);
      try {
        await action();
        await fetchPlan();
        return true;
      } catch (e) {
        setBanner(`${what}: ${messageOf(e)}`);
        await fetchPlan();
        return false;
      }
    },
    [fetchPlan],
  );

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !current) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setBanner("Image is larger than 10 MB. Choose a smaller PNG, JPEG or SVG.");
      return;
    }
    await run(() => api.uploadFloorPlanImage(current.id, file), "Could not upload the image");
  }

  async function confirmDelete() {
    if (!current) return;
    try {
      await api.deleteFloorPlan(current.id);
      navigate(`${base}/floor-plans?canvas=${current.canvas_id}`);
    } catch (e) {
      setDeleting(false);
      setBanner(`Could not delete ${current.name}: ${messageOf(e)}`);
    }
  }

  if (!current && state.status === "error" && state.notFound) {
    return (
      <section className="racks floorplans" aria-labelledby="fp-title">
        <h2 id="fp-title">Floor plan not found</h2>
        <p className="page__lede">This floor plan does not exist or was deleted.</p>
        <Link className="btn btn--secondary rk-back-btn" to={`${base}/floor-plans`}>
          Back to floor plans
        </Link>
      </section>
    );
  }

  if (!current) {
    return (
      <section className="racks floorplans" aria-labelledby="fp-title">
        <h2 id="fp-title">Floor plan</h2>
        {state.status === "error" ? (
          <ErrorNotice message={state.message} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <Skeleton detail />
        )}
      </section>
    );
  }

  return (
    <section className="racks floorplans" aria-labelledby="fp-title">
      <header className="racks__head">
        <div className="rk-title">
          <Link className="rk-back" to={`${base}/floor-plans?canvas=${current.canvas_id}`}>
            All floor plans
          </Link>
          <h2 id="fp-title">{current.name}</h2>
          <p className="rk-sub num">
            {current.pins.length} {current.pins.length === 1 ? "pin" : "pins"}
            {current.notes ? ` · ${current.notes}` : ""}
          </p>
        </div>
        {!readOnly && (
          <div className="racks__tools">
            {current.has_image && (
              <>
                <label className="btn btn--secondary fp-upload">
                  Upload image
                  <input
                    className="sr-only"
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml"
                    onChange={(e) => void upload(e)}
                  />
                </label>
                <button type="button" className="btn btn--secondary" onClick={() => setRemovingImage(true)}>
                  Remove image
                </button>
              </>
            )}
            <button type="button" className="btn btn--secondary" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => setDeleting(true)}>
              Delete
            </button>
          </div>
        )}
      </header>

      {state.status === "error" && <ErrorNotice message={state.message} onRetry={() => setAttempt((n) => n + 1)} />}
      {banner && (
        <div role="alert" className="notice">
          <p>{banner}</p>
        </div>
      )}

      {current.has_image ? (
        <PlanBody
          plan={current}
          readOnly={readOnly}
          base={base}
          selectedId={selectedId}
          onSelect={setSelectedId}
          run={run}
        />
      ) : readOnly ? (
        <div className="fp-drop fp-drop--static">This plan has no image yet.</div>
      ) : (
        <label className="fp-drop">
          <span>Upload a PNG, JPEG or SVG</span>
          <span className="fp-drop__hint">Up to 10 MB. Pins appear once the image is in place.</span>
          <input
            className="sr-only"
            type="file"
            accept="image/png,image/jpeg,image/svg+xml"
            onChange={(e) => void upload(e)}
          />
        </label>
      )}

      {editing && (
        <FloorPlanForm
          plan={current}
          canvasId={current.canvas_id}
          onClose={() => setEditing(false)}
          onSaved={(p) => {
            setEditing(false);
            setKept(p);
            void fetchPlan();
          }}
        />
      )}
      {removingImage && (
        <Dialog title="Remove image" onClose={() => setRemovingImage(false)}>
          <p className="page__lede">Remove the image from {current.name}? Its pins are kept but hidden until a new image is uploaded.</p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setRemovingImage(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setRemovingImage(false);
                setSelectedId(null);
                void run(() => api.deleteFloorPlanImage(current.id), "Could not remove the image");
              }}
            >
              Remove image
            </button>
          </div>
        </Dialog>
      )}
      {deleting && (
        <Dialog title="Delete floor plan" onClose={() => setDeleting(false)}>
          <p className="page__lede">
            Delete {current.name} and its {current.pins.length} pins? Devices and racks stay where they are.
          </p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setDeleting(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={confirmDelete}>
              Delete floor plan
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

export default function FloorPlans() {
  const { id } = useParams();
  if (id === undefined) return <PlanList />;
  const n = Number(id);
  return <PlanDetail key={id} id={Number.isInteger(n) ? n : -1} />;
}
