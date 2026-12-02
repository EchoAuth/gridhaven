import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import type { UpsOut } from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import { useNow } from "../canvas/relativeTime";
import { Banner, CanvasSelect, Confirm, ErrorNotice, Scroll, Skeleton, messageOf, useLoad } from "../domains/common";
import OpsEmpty from "../ops/OpsEmpty";
import StateChip from "../ops/StateChip";
import { absoluteTime, observedLabel, pctLabel, runtimeLabel, sourceLabel, upsStateLabel, upsStateTone } from "../ops/opsFormat";
import { useOps } from "../ops/useOps";
import UpsForm from "./UpsForm";
import "./pages.css";
import "../racks/racks.css";
import "../domains/domains.css";
import "../ops/ops.css";

export default function Power() {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const ops = useOps();
  const { canvasId, canvases } = ops;
  const ready = canvases.status === "ready" && canvasId !== null;
  const list = useLoad(ready ? () => api.listUps({ canvas_id: canvasId }) : null, `ups${canvasId}`);

  const [form, setForm] = useState<UpsOut | "new" | null>(null);
  const [del, setDel] = useState<UpsOut | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const now = useNow(60_000);

  const canWrite = !readOnly && canvasId !== null;
  const formOpen = canWrite && (form !== null || ops.params.get("new") === "1");
  const closeForm = () => {
    setForm(null);
    if (ops.params.get("new")) ops.patch((out) => out.delete("new"));
  };

  async function remove(u: UpsOut) {
    setDel(null);
    setBanner(null);
    try {
      await api.deleteUps(u.id);
    } catch (e) {
      setBanner(`Could not delete ${u.name}: ${messageOf(e)}`);
    }
    list.reload();
  }

  const status =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? ({ status: "ready", data: [] as UpsOut[] } as const)
        : list.state;
  const rows: UpsOut[] = status.status === "ready" && Array.isArray(status.data) ? status.data : [];
  const onBattery = rows.filter((r) => r.state === "on_battery").length;
  const warning = rows.filter((r) => r.state === "warn").length;
  const empty = status.status === "ready" && canvasId !== null && rows.length === 0;
  const addButton = (
    <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
      Add UPS
    </button>
  );

  return (
    <section className="racks ops" aria-labelledby="pw-title">
      <header className="racks__head">
        <h2 id="pw-title">Power</h2>
        <div className="racks__tools">
          <CanvasSelect list={ops.list} value={canvasId} onChange={ops.setCanvas} />
          {canWrite && !empty && addButton}
        </div>
      </header>

      {status.status === "loading" && <Skeleton label="Loading UPS devices" />}
      {status.status === "error" && (
        <ErrorNotice
          message={status.message}
          onRetry={canvases.status === "error" ? ops.retryCanvases : list.reload}
        />
      )}
      <Banner message={banner} />

      {status.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">UPS devices belong to a canvas. Create a canvas first, then track them here.</p>
        </div>
      )}

      {empty && (
        <OpsEmpty
          title="No UPS on this canvas"
          tracks="This page tracks each UPS, its load, battery and remaining runtime."
          action={!readOnly && <div className="racks__tools">{addButton}</div>}
        />
      )}

      {status.status === "ready" && rows.length > 0 && (
        <>
          <p className="ops-summary">
            {rows.length} UPS, {onBattery} on battery, {warning} warning
          </p>
          <Scroll label="UPS devices">
            <table className="ops-table">
              <thead>
                <tr>
                  <th scope="col">Device</th>
                  <th scope="col">Name</th>
                  <th scope="col">Load</th>
                  <th scope="col" className="ops-num-col">
                    Battery
                  </th>
                  <th scope="col" className="ops-num-col">
                    Runtime
                  </th>
                  <th scope="col" className="ops-num-col">
                    Warn below
                  </th>
                  <th scope="col">Observed</th>
                  <th scope="col">State</th>
                  <th scope="col">Source</th>
                  {!readOnly && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => {
                  const tone = upsStateTone(u.state);
                  return (
                    <tr key={u.id} data-tone={tone}>
                      <td>
                        <Link to={`${base}/canvas/${canvasId}?node=${u.node_id}`}>{u.node_label}</Link>
                      </td>
                      <td className="ops-mono">{u.name}</td>
                      <td>
                        <span className="ops-load">
                          <span className="ops-load__track" aria-hidden="true">
                            <span
                              className="ops-load__fill"
                              data-high={u.load_pct !== null && u.load_pct >= 80}
                              style={{ width: `${Math.min(100, Math.max(0, u.load_pct ?? 0))}%` }}
                            />
                          </span>
                          <span className="num">{pctLabel(u.load_pct)}</span>
                        </span>
                      </td>
                      <td className="num ops-num-col">{pctLabel(u.battery_pct)}</td>
                      <td className="num ops-num-col">{runtimeLabel(u.runtime_s)}</td>
                      <td className="num ops-num-col">{runtimeLabel(u.warn_runtime_s)}</td>
                      <td className="num" title={absoluteTime(u.observed_at)}>
                        {observedLabel(u.observed_at, now)}
                      </td>
                      <td>
                        <StateChip label={upsStateLabel(u.state)} tone={tone} />
                      </td>
                      <td>
                        <span className="ops-source">{sourceLabel(u.source)}</span>
                      </td>
                      {!readOnly && (
                        <td className="ops-actions">
                          <button
                            type="button"
                            className="btn btn--secondary"
                            aria-label={`Edit ${u.name}`}
                            onClick={() => setForm(u)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn--secondary"
                            aria-label={`Delete ${u.name}`}
                            onClick={() => setDel(u)}
                          >
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Scroll>
        </>
      )}

      {formOpen && (
        <UpsForm
          ups={form !== null && form !== "new" ? form : null}
          nodes={ops.nodes}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            list.reload();
          }}
        />
      )}
      {del && (
        <Confirm
          title="Delete UPS"
          action="Delete UPS"
          onCancel={() => setDel(null)}
          onConfirm={() => void remove(del)}
        >
          Delete {del.name} on {del.node_label}? A plugin that still reports it will add it back.
        </Confirm>
      )}
    </section>
  );
}
