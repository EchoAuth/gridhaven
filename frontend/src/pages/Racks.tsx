import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type { Canvas, Rack, RackFace, RackUnit, RackUnitCreate } from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import Dialog from "../models/Dialog";
import MountForm from "../racks/MountForm";
import RackElevation, { OverBudgetIcon, PowerBar, powerLabel } from "../racks/RackElevation";
import RackForm from "./RackForm";
import "./pages.css";
import "../racks/racks.css";

const SKELETON_ROWS = 4;

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

type Load<T> = { status: "loading" } | { status: "error"; message: string; notFound?: boolean } | { status: "ready"; data: T };

function Skeleton() {
  return (
    <>
      <div className="rk-skeletons" aria-hidden="true">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <span key={i} className="rk-skel" />
        ))}
      </div>
      <div role="status" className="sr-only">
        Loading racks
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

function RackRow({ rack, base }: { rack: Rack; base: string }) {
  return (
    <li>
      <Link className="rk-row" to={`${base}/racks/${rack.id}`}>
        <span className="rk-row__name">{rack.name}</span>
        <span className="rk-row__loc">{rack.location || "No location"}</span>
        <span className="rk-row__u num">
          {rack.used_u}/{rack.height_u} U
        </span>
        <span className="rk-row__power num">
          {rack.power_budget_w === null
            ? powerLabel(rack.power_draw_w, null)
            : `${rack.power_draw_w} / ${rack.power_budget_w} W`}
        </span>
        <span className="rk-row__flag">
          {rack.power_over_budget && (
            <span className="rk-over">
              <OverBudgetIcon aria-hidden="true" />
              Over budget
            </span>
          )}
        </span>
      </Link>
    </li>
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

function RackList() {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { state: canvases, retry: retryCanvases } = useCanvases();
  const [formOpen, setFormOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ key: string; racks?: Rack[]; error?: string } | null>(null);

  const list = canvases.status === "ready" ? canvases.data : [];
  const wanted = Number(params.get("canvas"));
  const canvasId = list.find((c) => c.id === wanted)?.id ?? list[0]?.id ?? null;
  const requestKey = `${canvasId}|${version}`;

  useEffect(() => {
    if (canvasId === null) return;
    let live = true;
    Promise.resolve(api.listRacks(canvasId))
      .then((racks) => live && setResult({ key: requestKey, racks: Array.isArray(racks) ? racks : [] }))
      .catch((e: unknown) => live && setResult({ key: requestKey, error: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [canvasId, requestKey]);

  const racksLoad: Load<Rack[]> =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? { status: "ready", data: [] }
        : !result || result.key !== requestKey
          ? { status: "loading" }
          : result.racks
            ? { status: "ready", data: result.racks }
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
    <section className="racks" aria-labelledby="racks-title">
      <header className="racks__head">
        <h2 id="racks-title">Racks</h2>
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
              New rack
            </button>
          )}
        </div>
      </header>

      {racksLoad.status === "loading" && <Skeleton />}
      {racksLoad.status === "error" && <ErrorNotice message={racksLoad.message} onRetry={refetch} />}

      {racksLoad.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">Racks belong to a canvas. Create a canvas first, then add its racks here.</p>
        </div>
      )}

      {racksLoad.status === "ready" && canvasId !== null && racksLoad.data.length === 0 && (
        <div className="empty">
          <h3 className="empty__title">No racks on this canvas</h3>
          <p className="page__lede">
            A rack records which devices sit at which U, front and rear, and how much power they draw against the
            budget.
          </p>
          {!readOnly && (
            <button type="button" className="btn btn--primary" onClick={() => setFormOpen(true)}>
              New rack
            </button>
          )}
        </div>
      )}

      {racksLoad.status === "ready" && racksLoad.data.length > 0 && (
        <ul className="rk-list" aria-label="Racks">
          {racksLoad.data.map((r) => (
            <RackRow key={r.id} rack={r} base={base} />
          ))}
        </ul>
      )}

      {creating && (
        <RackForm
          rack={null}
          canvasId={canvasId}
          onClose={closeForm}
          onSaved={(r) => {
            closeForm();
            navigate(`${base}/racks/${r.id}`);
          }}
        />
      )}
    </section>
  );
}

function RackDetail({ id }: { id: number }) {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const [load, setLoad] = useState<{ key: string; load: Load<Rack> } | null>(null);
  const [version, setVersion] = useState(0);
  const [face, setFace] = useState<RackFace>("front");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [movingId, setMovingId] = useState<number | null>(null);
  const [mountAt, setMountAt] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [unmounting, setUnmounting] = useState<RackUnit | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const requestKey = `${id}|${version}`;
  useEffect(() => {
    let live = true;
    Promise.resolve(api.getRack(id))
      .then((data) => live && setLoad({ key: requestKey, load: { status: "ready", data } }))
      .catch(
        (e: unknown) =>
          live &&
          setLoad({
            key: requestKey,
            load: { status: "error", message: messageOf(e), notFound: e instanceof ApiError && e.status === 404 },
          }),
      );
    return () => {
      live = false;
    };
  }, [id, requestKey]);

  const state: Load<Rack> = !load || load.key !== requestKey ? { status: "loading" } : load.load;
  const refetch = useCallback(() => setVersion((v) => v + 1), []);
  const rack = state.status === "ready" ? state.data : null;

  // Keep the last good rack on screen while a refetch is in flight.
  const [shown, setShown] = useState<Rack | null>(null);
  if (rack && rack !== shown) setShown(rack);
  const current = rack ?? (shown && shown.id === id ? shown : null);

  const unitCanvas = useMemo(() => current?.canvas_id, [current]);

  /** Runs a mutation; any failure shows the server's reason and refetches so the elevation stays valid. */
  async function run(action: () => Promise<unknown>, what: string): Promise<boolean> {
    setBanner(null);
    try {
      await action();
      refetch();
      return true;
    } catch (e) {
      setBanner(`${what}: ${messageOf(e)}`);
      refetch();
      return false;
    }
  }

  function move(unit: RackUnit, u: number) {
    if (!current) return;
    setMovingId(null);
    if (u < 1 || u + unit.height_u - 1 > current.height_u || u === unit.position_u) return;
    void run(() => api.updateRackUnit(current.id, unit.id, { position_u: u }), `Could not move ${unit.node_label}`);
  }

  async function mount(body: RackUnitCreate) {
    if (!current) return;
    await api.mountRackUnit(current.id, body);
    setMountAt(null);
    setBanner(null);
    refetch();
  }

  async function confirmUnmount() {
    if (!current || !unmounting) return;
    const unit = unmounting;
    setUnmounting(null);
    setSelectedId(null);
    await run(() => api.unmountRackUnit(current.id, unit.id), `Could not unmount ${unit.node_label}`);
  }

  async function confirmDelete() {
    if (!current) return;
    try {
      await api.deleteRack(current.id);
      navigate(`${base}/racks?canvas=${current.canvas_id}`);
    } catch (e) {
      setDeleting(false);
      setBanner(`Could not delete ${current.name}: ${messageOf(e)}`);
    }
  }

  const back = (
    <Link className="rk-back" to={`${base}/racks${unitCanvas ? `?canvas=${unitCanvas}` : ""}`}>
      All racks
    </Link>
  );

  if (!current && state.status === "error" && state.notFound) {
    return (
      <section className="racks" aria-labelledby="racks-title">
        <h2 id="racks-title">Rack not found</h2>
        <p className="page__lede">This rack does not exist or was deleted.</p>
        <Link className="btn btn--secondary rk-back-btn" to={`${base}/racks`}>
          Back to racks
        </Link>
      </section>
    );
  }

  if (!current) {
    return (
      <section className="racks" aria-labelledby="racks-title">
        <h2 id="racks-title">Rack</h2>
        {state.status === "error" ? <ErrorNotice message={state.message} onRetry={refetch} /> : <Skeleton />}
      </section>
    );
  }

  const movingUnit = current.units.find((u) => u.id === movingId);

  return (
    <section className="racks" aria-labelledby="racks-title">
      <header className="racks__head">
        <div className="rk-title">
          {back}
          <h2 id="racks-title">{current.name}</h2>
          <p className="rk-sub num">
            {current.location ? `${current.location} · ` : ""}
            {current.used_u}/{current.height_u} U used
          </p>
        </div>
        <div className="racks__tools">
          <div className="rk-seg" role="group" aria-label="Elevation face">
            {(["front", "rear"] as const).map((f) => (
              <button key={f} type="button" aria-pressed={face === f} onClick={() => setFace(f)}>
                {f === "front" ? "Front" : "Rear"}
              </button>
            ))}
          </div>
          {!readOnly && (
            <>
              <button type="button" className="btn btn--secondary" onClick={() => setEditing(true)}>
                Edit rack
              </button>
              <button type="button" className="btn btn--secondary" onClick={() => setDeleting(true)}>
                Delete rack
              </button>
            </>
          )}
        </div>
      </header>

      {state.status === "error" && <ErrorNotice message={state.message} onRetry={refetch} />}
      {banner && (
        <div role="alert" className="notice">
          <p>{banner}</p>
        </div>
      )}

      <div className="rk-body">
        <div className="rk-panel">
          {movingUnit && (
            <div className="rk-moving" role="status">
              <span>
                Pick an empty U to move {movingUnit.node_label} to.
              </span>
              <button type="button" className="btn btn--secondary" onClick={() => setMovingId(null)}>
                Cancel move
              </button>
            </div>
          )}
          <RackElevation
            rack={current}
            face={face}
            selectedId={selectedId}
            movingId={movingId}
            readOnly={readOnly}
            onSelect={(uid) => {
              setSelectedId(uid);
              setMovingId(null);
            }}
            onMountAt={setMountAt}
            onMove={move}
            onStartMove={(u) => setMovingId(u.id)}
            onChangeFace={(u) =>
              void run(
                () => api.updateRackUnit(current.id, u.id, { face: u.face === "front" ? "rear" : "front" }),
                `Could not change face of ${u.node_label}`,
              )
            }
            onSetDraw={(u, w) =>
              void run(() => api.updateRackUnit(current.id, u.id, { power_draw_w: w }), `Could not set draw of ${u.node_label}`)
            }
            onUnmount={setUnmounting}
          />
        </div>
        <aside className="rk-side" aria-label="Rack summary">
          <h3 className="rk-side__h">Power</h3>
          <PowerBar rack={current} />
          {current.notes && (
            <>
              <h3 className="rk-side__h">Notes</h3>
              <p className="rk-notes">{current.notes}</p>
            </>
          )}
        </aside>
      </div>

      {mountAt !== null && (
        <MountForm rack={current} face={face} positionU={mountAt} onSubmit={mount} onClose={() => setMountAt(null)} />
      )}
      {editing && (
        <RackForm
          rack={current}
          canvasId={current.canvas_id}
          onClose={() => setEditing(false)}
          onSaved={(r) => {
            setEditing(false);
            setShown(r);
            refetch();
          }}
        />
      )}
      {unmounting && (
        <Dialog title="Unmount device" onClose={() => setUnmounting(null)}>
          <p className="page__lede">
            Unmount {unmounting.node_label} from U{unmounting.position_u}? The device stays on the canvas.
          </p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setUnmounting(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={confirmUnmount}>
              Unmount device
            </button>
          </div>
        </Dialog>
      )}
      {deleting && (
        <Dialog title="Delete rack" onClose={() => setDeleting(false)}>
          <p className="page__lede">Delete {current.name} and its {current.units.length} mounted units? Devices stay on the canvas.</p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setDeleting(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={confirmDelete}>
              Delete rack
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

export default function Racks() {
  const { id } = useParams();
  if (id === undefined) return <RackList />;
  const n = Number(id);
  return <RackDetail key={id} id={Number.isInteger(n) ? n : -1} />;
}
