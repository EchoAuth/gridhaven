import { useEffect, useId, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, putNodeSpecs } from "../api/client";
import type {
  Canvas,
  DeviceModel,
  NodeSpecsUpdate,
  NodeType,
} from "../api/types";
import { NODE_TYPES, TYPE_LABELS } from "../canvas/NodeForm";
import Dialog from "./Dialog";
import { KIND_TO_NODE_TYPE } from "./filters";

type CanvasState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; canvases: Canvas[] };

const messageOf = (e: unknown) =>
  e instanceof Error ? e.message : "Request failed";

/** Creates a device on a chosen canvas from a catalog model, with its installed specs filled in. */
export default function AddDeviceDialog({
  model,
  onClose,
}: {
  model: DeviceModel;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const ids = useId();
  const cpuOptions = model.specs?.cpu_options ?? [];
  const [canvases, setCanvases] = useState<CanvasState>({ status: "loading" });
  const [tries, setTries] = useState(0);
  const [canvasId, setCanvasId] = useState("");
  const [name, setName] = useState(`${model.vendor} ${model.name}`);
  const [type, setType] = useState<NodeType>(KIND_TO_NODE_TYPE[model.kind]);
  const [cpu, setCpu] = useState(cpuOptions.length === 1 ? "0" : "");
  const [ram, setRam] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.canvases
      .list()
      .then((list) => {
        if (!live) return;
        setCanvases({ status: "ready", canvases: list });
        setCanvasId(
          (cur) =>
            cur ||
            String((list.find((c) => c.is_default) ?? list[0])?.id ?? ""),
        );
      })
      .catch(
        (e: unknown) =>
          live && setCanvases({ status: "error", message: messageOf(e) }),
      );
    return () => {
      live = false;
    };
  }, [tries]);

  const ramNum = ram.trim() === "" ? null : Number(ram);
  const ramBad = ramNum !== null && (!Number.isInteger(ramNum) || ramNum < 1);
  const ready = canvases.status === "ready" && canvases.canvases.length > 0;
  const canSubmit =
    ready && canvasId !== "" && name.trim() !== "" && !ramBad && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    let node;
    try {
      node = await api.nodes.create(Number(canvasId), {
        type,
        label: name.trim(),
        model_slug: model.slug,
      });
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
      return;
    }
    const specs: NodeSpecsUpdate = {};
    const chosen = cpu === "" ? undefined : cpuOptions[Number(cpu)];
    if (chosen) {
      specs.cpu_model = chosen.name;
      if (chosen.cores != null) specs.cpu_cores = chosen.cores;
      if (chosen.threads != null) specs.cpu_threads = chosen.threads;
    }
    if (ramNum !== null) specs.ram_installed_gb = ramNum;
    if (model.specs?.ram?.slots != null)
      specs.ram_slots_total = model.specs.ram.slots;
    let notice: string | undefined;
    if (Object.keys(specs).length > 0) {
      try {
        await putNodeSpecs(node.id, specs);
      } catch {
        notice = "Device created, specs not saved";
      }
    }
    void navigate(
      `/canvas/${canvasId}?node=${node.id}`,
      notice ? { state: { notice } } : undefined,
    );
  }

  return (
    <Dialog title="Add device" onClose={onClose}>
      {canvases.status === "loading" && (
        <div
          className="mdialog__skeleton"
          role="status"
          aria-label="Loading canvases"
        />
      )}
      {canvases.status === "error" && (
        <div role="alert" className="mdialog__stack">
          <p className="mdialog__error">{canvases.message}</p>
          <div className="mdialog__actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setCanvases({ status: "loading" });
                setTries((n) => n + 1);
              }}
            >
              Retry
            </button>
          </div>
        </div>
      )}
      {canvases.status === "ready" && canvases.canvases.length === 0 && (
        <div className="mdialog__stack">
          <p className="mdialog__plain">Create a canvas first</p>
          <div className="mdialog__actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onClose}
            >
              Cancel
            </button>
            <Link className="btn btn--primary" to="/">
              Go to canvases
            </Link>
          </div>
        </div>
      )}
      {ready && (
        <form className="mdialog__form" onSubmit={(e) => void submit(e)}>
          <label className="mdialog__field" htmlFor={`${ids}-canvas`}>
            <span>Canvas</span>
            <select
              id={`${ids}-canvas`}
              className="mdialog__input"
              required
              value={canvasId}
              onChange={(e) => setCanvasId(e.target.value)}
            >
              {canvases.canvases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="mdialog__field" htmlFor={`${ids}-name`}>
            <span>Name</span>
            <input
              id={`${ids}-name`}
              className="mdialog__input"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="mdialog__field" htmlFor={`${ids}-type`}>
            <span>Type</span>
            <select
              id={`${ids}-type`}
              className="mdialog__input"
              value={type}
              onChange={(e) => setType(e.target.value as NodeType)}
            >
              {NODE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          {cpuOptions.length > 0 && (
            <label className="mdialog__field" htmlFor={`${ids}-cpu`}>
              <span>CPU</span>
              <select
                id={`${ids}-cpu`}
                className="mdialog__input"
                value={cpu}
                onChange={(e) => setCpu(e.target.value)}
              >
                <option value="">None</option>
                {cpuOptions.map((c, i) => (
                  <option key={`${c.name}-${i}`} value={String(i)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="mdialog__field" htmlFor={`${ids}-ram`}>
            <span>RAM installed (GB)</span>
            <input
              id={`${ids}-ram`}
              className="mdialog__input mdialog__mono"
              inputMode="numeric"
              value={ram}
              aria-invalid={ramBad || undefined}
              onChange={(e) => setRam(e.target.value)}
            />
            {ramBad && (
              <span className="mdialog__hint">Whole number of GB</span>
            )}
          </label>
          {error && (
            <p className="mdialog__error" role="alert">
              {error}
            </p>
          )}
          <div className="mdialog__actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={!canSubmit}
            >
              {busy ? "Creating" : "Create device"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
