import { useEffect, useId, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Node, Rack, RackFace, RackUnitCreate } from "../api/types";
import Dialog from "../models/Dialog";

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

type Loaded = { nodes: Node[] } | { error: string };

export default function MountForm({
  rack,
  face: initialFace,
  positionU,
  onSubmit,
  onClose,
}: {
  rack: Rack;
  face: RackFace;
  positionU: number;
  /** Performs the mount; rejects with the server's message, which is shown here. */
  onSubmit: (body: RackUnitCreate) => Promise<void>;
  onClose: () => void;
}) {
  const uid = useId();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [nodeId, setNodeId] = useState("");
  const [position, setPosition] = useState(String(positionU));
  const [height, setHeight] = useState("");
  const [face, setFace] = useState<RackFace>(initialFace);
  const [draw, setDraw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    // A device can sit in one rack only, so list the canvas racks to find the mounted ones.
    Promise.all([api.nodes.list(rack.canvas_id), api.listRacks(rack.canvas_id)])
      .then(([nodes, racks]) => {
        if (!live) return;
        const mounted = new Set(racks.flatMap((r) => r.units.map((u) => u.node_id)));
        setLoaded({ nodes: nodes.filter((n) => !mounted.has(n.id)) });
      })
      .catch((e: unknown) => live && setLoaded({ error: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [rack.canvas_id]);

  const nodes = loaded && "nodes" in loaded ? loaded.nodes : [];
  const selected = nodeId || (nodes[0] ? String(nodes[0].id) : "");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const body: RackUnitCreate = { node_id: Number(selected), position_u: Number(position), face };
    if (height.trim() !== "") body.height_u = Number(height);
    if (draw.trim() !== "") body.power_draw_w = Number(draw);
    setBusy(true);
    setError(null);
    try {
      await onSubmit(body);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  const ready = loaded !== null && "nodes" in loaded;

  return (
    <Dialog title={`Mount at U${positionU}`} onClose={onClose}>
      {loaded === null && (
        <p role="status" className="page__lede">
          Loading devices
        </p>
      )}
      {loaded && "error" in loaded && (
        <p role="alert" className="form-error">
          {loaded.error}
        </p>
      )}
      {ready && nodes.length === 0 && (
        <p className="page__lede">Every device on this canvas is already mounted in a rack.</p>
      )}
      {ready && nodes.length > 0 && (
        <form className="mdialog__form" onSubmit={submit}>
          <label className="mdialog__field" htmlFor={`${uid}-node`}>
            Device
            <select id={`${uid}-node`} className="mdialog__input" value={selected} onChange={(e) => setNodeId(e.target.value)}>
              {nodes.map((n) => (
                <option key={n.id} value={String(n.id)}>
                  {n.label}
                </option>
              ))}
            </select>
          </label>
          <label className="mdialog__field" htmlFor={`${uid}-pos`}>
            Bottom U
            <input
              id={`${uid}-pos`}
              className="mdialog__input num"
              type="number"
              min={1}
              max={rack.height_u}
              required
              value={position}
              onChange={(e) => setPosition(e.target.value)}
            />
          </label>
          <label className="mdialog__field" htmlFor={`${uid}-h`}>
            Height (U), optional
            <input
              id={`${uid}-h`}
              className="mdialog__input num"
              type="number"
              min={1}
              max={rack.height_u}
              placeholder="Model default"
              value={height}
              onChange={(e) => setHeight(e.target.value)}
            />
          </label>
          <label className="mdialog__field" htmlFor={`${uid}-face`}>
            Face
            <select id={`${uid}-face`} className="mdialog__input" value={face} onChange={(e) => setFace(e.target.value as RackFace)}>
              <option value="front">Front</option>
              <option value="rear">Rear</option>
            </select>
          </label>
          <label className="mdialog__field" htmlFor={`${uid}-w`}>
            Power draw (W), optional
            <input
              id={`${uid}-w`}
              className="mdialog__input num"
              type="number"
              min={0}
              step="any"
              value={draw}
              onChange={(e) => setDraw(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              Mount device
            </button>
          </div>
        </form>
      )}
      {!(ready && nodes.length > 0) && (
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Close
          </button>
        </div>
      )}
    </Dialog>
  );
}
