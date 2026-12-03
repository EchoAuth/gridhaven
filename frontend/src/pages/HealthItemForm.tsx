import { useEffect, useId, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Canvas, HealthItem, HealthItemCreate, HealthKind, Node } from "../api/types";
import Dialog from "../models/Dialog";

export const KIND_LABEL: Record<HealthKind, string> = {
  cert: "Certificate",
  pool: "Storage pool",
  psu: "Power supply",
  sensor: "Sensor",
  disk: "Disk",
  container: "Container",
  unit: "Systemd unit",
};
export const KINDS = Object.keys(KIND_LABEL) as HealthKind[];

type Values = Record<string, string>;

const OPTIONS: Record<string, string[]> = {
  "pool.status": ["online", "degraded", "faulted"],
  "psu.status": ["ok", "failed", "absent"],
  "sensor.type": ["temp", "fan"],
  "disk.smart": ["passed", "failed", "unknown"],
  "unit.active": ["active", "inactive", "failed", "activating"],
  "container.health": ["healthy", "unhealthy", "starting", "none"],
};

type Field = { key: string; label: string; type: "text" | "number" | "date" | "select"; required?: boolean };

const FIELDS: Record<HealthKind, Field[]> = {
  cert: [
    { key: "expires_at", label: "Expires on", type: "date", required: true },
    { key: "issuer", label: "Issuer", type: "text" },
    { key: "subject", label: "Subject", type: "text" },
  ],
  pool: [
    { key: "used_pct", label: "Used (%)", type: "number", required: true },
    { key: "status", label: "Status", type: "select", required: true },
    { key: "last_scrub_at", label: "Last scrub", type: "date" },
  ],
  psu: [
    { key: "status", label: "Status", type: "select", required: true },
    { key: "watts", label: "Watts", type: "number" },
  ],
  sensor: [
    { key: "type", label: "Sensor type", type: "select", required: true },
    { key: "value", label: "Value", type: "number", required: true },
    { key: "unit", label: "Unit", type: "text", required: true },
  ],
  disk: [
    { key: "smart", label: "SMART", type: "select", required: true },
    { key: "wear_pct", label: "Wear (%)", type: "number" },
    { key: "reallocated", label: "Reallocated sectors", type: "number" },
    { key: "temp_c", label: "Temperature (C)", type: "number" },
  ],
  container: [
    { key: "health", label: "Health", type: "select", required: true },
    { key: "status", label: "Status text", type: "text" },
  ],
  unit: [
    { key: "active", label: "Active state", type: "select", required: true },
    { key: "sub", label: "Sub state", type: "text", required: true },
  ],
};

const DEFAULTS: Partial<Record<HealthKind, Values>> = {
  pool: { status: "online" },
  psu: { status: "ok" },
  sensor: { type: "temp", unit: "C" },
  disk: { smart: "passed" },
  container: { health: "healthy" },
  unit: { active: "active", sub: "running" },
};

const DATE_KEYS = new Set(["expires_at", "last_scrub_at"]);

function toValues(kind: HealthKind, data: Record<string, unknown>): Values {
  const out: Values = { ...DEFAULTS[kind] };
  for (const f of FIELDS[kind]) {
    const v = data[f.key];
    if (v === undefined || v === null) continue;
    out[f.key] = DATE_KEYS.has(f.key) ? String(v).slice(0, 10) : String(v);
  }
  return out;
}

function toData(kind: HealthKind, v: Values): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const f of FIELDS[kind]) {
    const raw = (v[f.key] ?? "").trim();
    if (!raw) continue;
    if (f.type === "number") data[f.key] = Number(raw);
    else if (DATE_KEYS.has(f.key)) data[f.key] = `${raw}T00:00:00Z`;
    else data[f.key] = raw;
  }
  return data;
}

const num = (s: string): number | null => (s.trim() === "" ? null : Number(s));

export default function HealthItemForm({
  item,
  canvases,
  defaultCanvasId,
  nodeName,
  onClose,
  onSaved,
}: {
  item: HealthItem | null;
  canvases: Canvas[];
  defaultCanvasId?: number;
  nodeName?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const uid = useId();
  const editing = item !== null;
  const [kind, setKind] = useState<HealthKind>(item?.kind ?? "sensor");
  const [name, setName] = useState(item?.name ?? "");
  const [values, setValues] = useState<Values>(item ? toValues(item.kind, item.data) : toValues("sensor", {}));
  const [warn, setWarn] = useState(item?.warn_override != null ? String(item.warn_override) : "");
  const [crit, setCrit] = useState(item?.crit_override != null ? String(item.crit_override) : "");
  const [pickedCanvas, setPickedCanvas] = useState<string | null>(null);
  const canvasId = pickedCanvas ?? String(defaultCanvasId ?? canvases[0]?.id ?? "");
  const [loaded, setLoaded] = useState<{ canvasId: string; nodes: Node[]; error: string | null } | null>(null);
  const [pickedNode, setPickedNode] = useState<{ canvasId: string; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (editing || !canvasId) return;
    let live = true;
    Promise.resolve(api.nodes.list(Number(canvasId)))
      .then((list) => live && setLoaded({ canvasId, nodes: Array.isArray(list) ? list : [], error: null }))
      .catch(
        (e: unknown) =>
          live && setLoaded({ canvasId, nodes: [], error: e instanceof Error ? e.message : "Could not load devices" }),
      );
    return () => {
      live = false;
    };
  }, [canvasId, editing]);

  const current = loaded && loaded.canvasId === canvasId ? loaded : null;
  const nodes = current?.nodes ?? [];
  const nodesError = current?.error ?? null;
  const nodeId = pickedNode?.canvasId === canvasId ? pickedNode.id : nodes[0] ? String(nodes[0].id) : "";

  function changeKind(next: HealthKind) {
    setKind(next);
    setValues(toValues(next, {}));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give the item a name.");
    if (!editing && !nodeId) return setError("Pick a device.");
    const overrides = { warn_override: num(warn), crit_override: num(crit) };
    setSaving(true);
    try {
      if (item) {
        await api.health.update(item.id, { name: name.trim(), data: toData(item.kind, values), ...overrides });
      } else {
        const body: HealthItemCreate = {
          node_id: Number(nodeId),
          kind,
          name: name.trim(),
          data: toData(kind, values),
          ...overrides,
        };
        await api.health.create(body);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not save the item");
      setSaving(false);
    }
  }

  const id = (s: string) => `${uid}-${s}`;
  const setVal = (k: string, v: string) => setValues((p) => ({ ...p, [k]: v }));

  return (
    <Dialog title={editing ? "Edit health item" : "Add health item"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        {editing ? (
          <p className="mdialog__hint hi-static">Device: {nodeName ?? `#${item.node_id}`}</p>
        ) : (
          <>
            <label className="mdialog__field" htmlFor={id("canvas")}>
              Canvas
              <select id={id("canvas")} className="mdialog__input" value={canvasId} onChange={(e) => setPickedCanvas(e.target.value)}>
                {canvases.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mdialog__field" htmlFor={id("node")}>
              Device
              <select id={id("node")} className="mdialog__input" value={nodeId} onChange={(e) => setPickedNode({ canvasId, id: e.target.value })}>
                {nodes.length === 0 && <option value="">No devices</option>}
                {nodes.map((n) => (
                  <option key={n.id} value={String(n.id)}>
                    {n.label || n.hostname || `Device ${n.id}`}
                  </option>
                ))}
              </select>
            </label>
            {nodesError && <p className="mdialog__error">{nodesError}</p>}
          </>
        )}
        <label className="mdialog__field" htmlFor={id("kind")}>
          Kind
          <select
            id={id("kind")}
            className="mdialog__input"
            value={kind}
            disabled={editing}
            onChange={(e) => changeKind(e.target.value as HealthKind)}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="mdialog__field" htmlFor={id("name")}>
          Name
          <input id={id("name")} className="mdialog__input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </label>
        {FIELDS[kind].map((f) => (
          <label key={f.key} className="mdialog__field" htmlFor={id(f.key)}>
            {f.label}
            {f.type === "select" ? (
              <select id={id(f.key)} className="mdialog__input" value={values[f.key] ?? ""} onChange={(e) => setVal(f.key, e.target.value)}>
                {OPTIONS[`${kind}.${f.key}`].map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id(f.key)}
                className="mdialog__input"
                type={f.type}
                step={f.type === "number" ? "any" : undefined}
                value={values[f.key] ?? ""}
                onChange={(e) => setVal(f.key, e.target.value)}
              />
            )}
          </label>
        ))}
        <div className="hi-pair">
          <label className="mdialog__field" htmlFor={id("warn")}>
            Warn at (optional)
            <input id={id("warn")} className="mdialog__input" type="number" step="any" value={warn} onChange={(e) => setWarn(e.target.value)} />
          </label>
          <label className="mdialog__field" htmlFor={id("crit")}>
            Critical at (optional)
            <input id={id("crit")} className="mdialog__input" type="number" step="any" value={crit} onChange={(e) => setCrit(e.target.value)} />
          </label>
        </div>
        {error && (
          <p role="alert" className="mdialog__error">
            {error}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
