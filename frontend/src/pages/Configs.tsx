import { useMemo, useState } from "react";
import { api } from "../api/client";
import type { ConfigSnapshotOut } from "../api/types";
import { useReadOnly } from "../auth/readOnly";
import { Banner, CanvasSelect, Confirm, ErrorNotice, Scroll, Skeleton, messageOf, useLoad } from "../domains/common";
import Dialog from "../models/Dialog";
import OpsEmpty, { CONFIGS_DOCS_URL } from "../ops/OpsEmpty";
import { absoluteTime, ageLabel, bytesLabel, hoursSince, sourceLabel } from "../ops/opsFormat";
import { useOps } from "../ops/useOps";
import ConfigDiffView from "./ConfigDiffView";
import ConfigForm from "./ConfigForm";
import "./pages.css";
import "../racks/racks.css";
import "../domains/domains.css";
import "../ops/ops.css";
import "../ops/configs.css";

function ConfigView({ id, onClose }: { id: number; onClose: () => void }) {
  const detail = useLoad(() => api.getConfig(id), `cfg${id}`);
  const [copied, setCopied] = useState(false);
  const s = detail.state;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function download(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}-${id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog title="View config snapshot" onClose={onClose} wide>
      {s.status === "loading" && <Skeleton label="Loading config" />}
      {s.status === "error" && <ErrorNotice message={s.message} onRetry={detail.reload} />}
      {s.status === "ready" && (
        <>
          <p className="ops-summary">
            <span className="ops-mono">{s.data.name}</span> on {s.data.node_label}
          </p>
          <pre className="cfg-pre" tabIndex={0} aria-label="Config content">
            {s.data.content}
          </pre>
        </>
      )}
      <div className="mdialog__actions">
        {copied && (
          <span role="status" className="ops-hint">
            Copied
          </span>
        )}
        {s.status === "ready" && (
          <>
            <button type="button" className="btn btn--secondary" onClick={() => void copy(s.data.content)}>
              Copy
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => download(s.data.name, s.data.content)}>
              Download
            </button>
          </>
        )}
        <button type="button" className="btn btn--primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

const newest = (a: ConfigSnapshotOut, b: ConfigSnapshotOut) =>
  b.created_at.localeCompare(a.created_at) || b.id - a.id;

export default function Configs() {
  const readOnly = useReadOnly();
  const ops = useOps();
  const { canvasId, canvases } = ops;
  const ready = canvases.status === "ready" && canvasId !== null;
  const snaps = useLoad(ready ? () => api.listConfigs({ canvas_id: canvasId }) : null, `cfg${canvasId}`);

  const [form, setForm] = useState<ConfigSnapshotOut | "new" | null>(null);
  const [del, setDel] = useState<ConfigSnapshotOut | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [compare, setCompare] = useState<[number, number] | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [nameFilter, setNameFilter] = useState("");

  const status =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? ({ status: "ready", data: [] as ConfigSnapshotOut[] } as const)
        : snaps.state;
  const data = status.status === "ready" && Array.isArray(status.data) ? (status.data as ConfigSnapshotOut[]) : null;
  const all: ConfigSnapshotOut[] = useMemo(() => (data ? [...data].sort(newest) : []), [data]);
  const loaded = status.status === "ready" && canvasId !== null;

  const groups = useMemo(() => {
    const m = new Map<number, { id: number; label: string; count: number }>();
    for (const s of all) {
      const g = m.get(s.node_id);
      if (g) g.count += 1;
      else m.set(s.node_id, { id: s.node_id, label: s.node_label, count: 1 });
    }
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [all]);

  const wantedNode = Number(ops.params.get("node"));
  const nodeId = groups.find((g) => g.id === wantedNode)?.id ?? groups[0]?.id ?? null;
  const deviceRows = all.filter((s) => s.node_id === nodeId);
  const names = [...new Set(deviceRows.map((s) => s.name))];
  const activeName = names.includes(nameFilter) ? nameFilter : "";
  const rows = activeName ? deviceRows.filter((s) => s.name === activeName) : deviceRows;
  const selected = picked.filter((id) => rows.some((r) => r.id === id));

  const canWrite = !readOnly && canvasId !== null;
  const formOpen = canWrite && (form !== null || ops.params.get("new") === "1");
  const empty = loaded && all.length === 0;
  const closeForm = () => {
    setForm(null);
    if (ops.params.get("new")) ops.patch((out) => out.delete("new"));
  };

  const toggle = (id: number) =>
    setPicked((prev) => {
      const cur = prev.filter((p) => rows.some((r) => r.id === p));
      if (cur.includes(id)) return cur.filter((p) => p !== id);
      return cur.length >= 2 ? [cur[1], id] : [...cur, id];
    });

  function runCompare() {
    const two = rows.filter((r) => selected.includes(r.id)).sort((x, y) => -newest(x, y));
    if (two.length === 2) setCompare([two[0].id, two[1].id]);
  }

  async function remove(s: ConfigSnapshotOut) {
    setDel(null);
    setBanner(null);
    try {
      await api.deleteConfig(s.id);
    } catch (e) {
      setBanner(`Could not delete ${s.name}: ${messageOf(e)}`);
    }
    setPicked((p) => p.filter((id) => id !== s.id));
    snaps.reload();
  }

  const addButton = (
    <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
      Add snapshot
    </button>
  );

  return (
    <section className="racks ops" aria-labelledby="cfg-title">
      <header className="racks__head">
        <h2 id="cfg-title">Configs</h2>
        <div className="racks__tools">
          <CanvasSelect list={ops.list} value={canvasId} onChange={ops.setCanvas} />
          {canWrite && !empty && addButton}
        </div>
      </header>

      {status.status === "error" && (
        <ErrorNotice
          message={status.message}
          onRetry={canvases.status === "error" ? ops.retryCanvases : snaps.reload}
        />
      )}
      <Banner message={banner} />

      {status.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">Config snapshots belong to a device on a canvas. Create a canvas first.</p>
        </div>
      )}

      {empty && (
        <OpsEmpty
          title="No config snapshots on this canvas"
          tracks="This page keeps versioned device configs and shows what changed between two of them."
          feed="Paste or upload a config, or push one over the API; see"
          docsUrl={CONFIGS_DOCS_URL}
          docsLabel="Configs and Logs in the API docs"
          action={canWrite && <div className="racks__tools">{addButton}</div>}
        />
      )}

      {status.status === "loading" && <Skeleton label="Loading config snapshots" />}

      {loaded && !empty && (
        <div className="cfg-layout">
          <nav aria-label="Devices with snapshots">
            <ul className="cfg-devices">
              {groups.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    className="cfg-device"
                    aria-current={g.id === nodeId ? "true" : undefined}
                    onClick={() => ops.patch((out) => out.set("node", String(g.id)))}
                  >
                    <span>{g.label}</span>
                    <span className="cfg-count">{g.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div className="cfg-main">
            <div className="ops-bar">
              <p className="ops-summary">
                {rows.length} {rows.length === 1 ? "snapshot" : "snapshots"}
                {selected.length === 2 ? ", 2 selected" : ", select two to compare"}
              </p>
              <div className="ops-filters">
                {names.length > 1 && (
                  <label className="rk-field">
                    <span className="sr-only">Filter by name</span>
                    <select value={activeName} onChange={(e) => setNameFilter(e.target.value)}>
                      <option value="">All names</option>
                      {names.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button type="button" className="btn btn--secondary" disabled={selected.length !== 2} onClick={runCompare}>
                  Compare
                </button>
              </div>
            </div>
            <Scroll label="Config snapshots">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">Compare</span>
                    </th>
                    <th scope="col">Name</th>
                    <th scope="col">Created</th>
                    <th scope="col" className="ops-num-col">
                      Size
                    </th>
                    <th scope="col">SHA-256</th>
                    <th scope="col">Source</th>
                    <th scope="col">Notes</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id} aria-selected={selected.includes(s.id)}>
                      <td>
                        <input
                          type="checkbox"
                          className="cfg-pick"
                          checked={selected.includes(s.id)}
                          aria-label={`Select ${s.name} #${s.id} to compare`}
                          onChange={() => toggle(s.id)}
                        />
                      </td>
                      <td className="ops-mono">{s.name}</td>
                      <td className="num" title={absoluteTime(s.created_at)}>
                        {(() => {
                          const h = hoursSince(s.created_at, Date.now());
                          return h === null ? "-" : ageLabel(h);
                        })()}
                      </td>
                      <td className="num ops-num-col">{bytesLabel(s.size_bytes)}</td>
                      <td className="ops-mono" title={s.sha256}>
                        {s.sha256.slice(0, 12)}
                      </td>
                      <td>
                        <span className="ops-source">{sourceLabel(s.source)}</span>
                      </td>
                      <td className="cfg-notes">{s.notes || "-"}</td>
                      <td className="ops-actions">
                        <button
                          type="button"
                          className="btn btn--secondary"
                          aria-label={`View ${s.name} #${s.id}`}
                          onClick={() => setView(s.id)}
                        >
                          View
                        </button>
                        {!readOnly && (
                          <>
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Edit ${s.name} #${s.id}`}
                              onClick={() => setForm(s)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Delete ${s.name} #${s.id}`}
                              onClick={() => setDel(s)}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          </div>
        </div>
      )}

      {formOpen && (
        <ConfigForm
          snapshot={form !== null && form !== "new" ? form : null}
          nodes={ops.nodes}
          defaultNode={nodeId}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            snaps.reload();
          }}
        />
      )}
      {view !== null && <ConfigView id={view} onClose={() => setView(null)} />}
      {compare && <ConfigDiffView a={compare[0]} b={compare[1]} onClose={() => setCompare(null)} />}
      {del && (
        <Confirm
          title="Delete config snapshot"
          action="Delete snapshot"
          onCancel={() => setDel(null)}
          onConfirm={() => void remove(del)}
        >
          Delete {del.name} #{del.id} from {del.node_label}? This cannot be undone.
        </Confirm>
      )}
    </section>
  );
}
