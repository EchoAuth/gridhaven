import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import type { PendingUpdateOut, UpdateNodeSummary } from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import { useNow } from "../canvas/relativeTime";
import { Banner, CanvasSelect, Confirm, ErrorNotice, Scroll, Skeleton, messageOf, useLoad } from "../domains/common";
import { CloseIcon, WarningIcon } from "../icons/nav";
import OpsEmpty from "../ops/OpsEmpty";
import StateChip from "../ops/StateChip";
import { absoluteTime, observedLabel, sourceLabel, updateStateLabel, updateStateTone } from "../ops/opsFormat";
import { useOps } from "../ops/useOps";
import UpdateForm from "./UpdateForm";
import "./pages.css";
import "../racks/racks.css";
import "../domains/domains.css";
import "../ops/ops.css";

export default function Updates() {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const ops = useOps();
  const { canvasId, canvases } = ops;
  const security = ops.flag("security");
  const nodeParam = Number(ops.params.get("node"));
  const nodeId = Number.isInteger(nodeParam) && nodeParam > 0 ? nodeParam : null;
  const ready = canvases.status === "ready" && canvasId !== null;

  const summary = useLoad(ready ? () => api.updateSummary(canvasId) : null, `us${canvasId}`);
  const pkgs = useLoad(
    ready
      ? () =>
          api.listUpdates({
            canvas_id: canvasId,
            ...(nodeId !== null ? { node_id: nodeId } : {}),
            ...(security ? { security: true } : {}),
          })
      : null,
    `up${canvasId}|${nodeId}|${security}`,
  );

  const [form, setForm] = useState<PendingUpdateOut | "new" | null>(null);
  const [del, setDel] = useState<PendingUpdateOut | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const now = useNow(60_000);

  const canWrite = !readOnly && canvasId !== null;
  const formOpen = canWrite && (form !== null || ops.params.get("new") === "1");
  const closeForm = () => {
    setForm(null);
    if (ops.params.get("new")) ops.patch((out) => out.delete("new"));
  };
  const reload = () => {
    summary.reload();
    pkgs.reload();
  };

  async function remove(u: PendingUpdateOut) {
    setDel(null);
    setBanner(null);
    try {
      await api.deleteUpdate(u.id);
    } catch (e) {
      setBanner(`Could not delete ${u.package}: ${messageOf(e)}`);
    }
    reload();
  }

  const setNode = (id: number | null) =>
    ops.patch((out) => {
      if (id === null) out.delete("node");
      else out.set("node", String(id));
    });

  const status =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? ({ status: "ready", data: [] as PendingUpdateOut[] } as const)
        : pkgs.state;
  const rows: PendingUpdateOut[] = status.status === "ready" && Array.isArray(status.data) ? status.data : [];
  const sums: UpdateNodeSummary[] =
    summary.state.status === "ready" && Array.isArray(summary.state.data) ? summary.state.data : [];
  const loaded = status.status === "ready" && canvasId !== null;
  const filtered = security || nodeId !== null;
  const empty = loaded && rows.length === 0 && !filtered && sums.length === 0 && summary.state.status === "ready";
  const nodeName = sums.find((s) => s.node_id === nodeId)?.node_label ?? rows[0]?.node_label ?? `device ${nodeId}`;
  const totalSecurity = sums.reduce((n, s) => n + s.security_count, 0);
  const totalAll = sums.reduce((n, s) => n + s.total, 0);
  const addButton = (
    <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
      Add update
    </button>
  );

  return (
    <section className="racks ops" aria-labelledby="up-title">
      <header className="racks__head">
        <h2 id="up-title">Updates</h2>
        <div className="racks__tools">
          <CanvasSelect list={ops.list} value={canvasId} onChange={ops.setCanvas} />
          {canWrite && !empty && addButton}
        </div>
      </header>

      {status.status === "error" && (
        <ErrorNotice
          message={status.message}
          onRetry={canvases.status === "error" ? ops.retryCanvases : reload}
        />
      )}
      <Banner message={banner} />

      {status.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">Pending updates belong to a canvas. Create a canvas first, then track them here.</p>
        </div>
      )}

      {empty && (
        <OpsEmpty
          title="No pending updates on this canvas"
          tracks="This page tracks packages waiting to be updated on each device, and which are security fixes."
          action={!readOnly && <div className="racks__tools">{addButton}</div>}
        />
      )}

      {canvasId !== null && status.status !== "error" && !empty && (
        <>
          {sums.length > 0 && (
            <div className="ops-stack">
              <h3 className="ops-section-title">By device</h3>
              <Scroll label="Updates by device">
                <table className="ops-table ops-table--narrow">
                  <thead>
                    <tr>
                      <th scope="col">Device</th>
                      <th scope="col" className="ops-num-col">
                        Pending
                      </th>
                      <th scope="col" className="ops-num-col">
                        Security
                      </th>
                      <th scope="col">State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sums.map((s) => {
                      const tone = updateStateTone(s.state);
                      const picked = s.node_id === nodeId;
                      return (
                        <tr
                          key={s.node_id}
                          data-tone={tone}
                          aria-selected={picked}
                          onClick={(e) => {
                            if (e.target instanceof Element && e.target.closest("button, a")) return;
                            setNode(picked ? null : s.node_id);
                          }}
                        >
                          <td>
                            <button
                              type="button"
                              className="ops-row-button"
                              aria-pressed={picked}
                              aria-label={`Filter packages to ${s.node_label}`}
                              onClick={() => setNode(picked ? null : s.node_id)}
                            >
                              {s.node_label}
                            </button>
                          </td>
                          <td className="num ops-num-col">{s.total}</td>
                          <td className="num ops-num-col">{s.security_count}</td>
                          <td>
                            <StateChip label={updateStateLabel(s.state)} tone={tone} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Scroll>
            </div>
          )}

          <div className="ops-bar">
            <p className="ops-summary">
              {loaded
                ? `${rows.length} ${rows.length === 1 ? "package" : "packages"} shown, ${totalAll} pending in total, ${totalSecurity} security`
                : " "}
            </p>
            <div className="ops-filters" role="group" aria-label="Filter pending updates">
              {nodeId !== null && (
                <button
                  type="button"
                  className="ops-filter-chip"
                  aria-label={`Clear device filter: ${nodeName}`}
                  onClick={() => setNode(null)}
                >
                  Device: {nodeName}
                  <CloseIcon aria-hidden="true" width={12} height={12} />
                </button>
              )}
              <button
                type="button"
                className="ops-toggle"
                aria-pressed={security}
                onClick={() => ops.setFlag("security", !security)}
              >
                Security only
              </button>
            </div>
          </div>

          {loaded && rows.length === 0 ? (
            <p className="rk-hint">
              {security ? "Nothing to worry about" : "No pending updates for this device"}
            </p>
          ) : (
            loaded && (
              <Scroll label="Pending updates">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th scope="col">Device</th>
                      <th scope="col">Package</th>
                      <th scope="col">Version</th>
                      <th scope="col">Manager</th>
                      <th scope="col">Security</th>
                      <th scope="col">Observed</th>
                      <th scope="col">Source</th>
                      {!readOnly && (
                        <th scope="col">
                          <span className="sr-only">Actions</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((u) => (
                      <tr key={u.id} data-tone={u.security ? "critical" : undefined}>
                        <td>
                          <Link to={`${base}/canvas/${canvasId}?node=${u.node_id}`}>{u.node_label}</Link>
                        </td>
                        <td className="ops-mono">{u.package}</td>
                        <td className="ops-mono">
                          {u.current_version || "-"} {"→"} {u.new_version || "-"}
                        </td>
                        <td>{u.manager || "-"}</td>
                        <td>
                          {u.security ? (
                            <span className="ops-sec">
                              <WarningIcon aria-hidden="true" />
                              Security
                            </span>
                          ) : (
                            <span className="ops-dim">-</span>
                          )}
                        </td>
                        <td className="num" title={absoluteTime(u.observed_at)}>
                          {observedLabel(u.observed_at, now)}
                        </td>
                        <td>
                          <span className="ops-source">{sourceLabel(u.source)}</span>
                        </td>
                        {!readOnly && (
                          <td className="ops-actions">
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Edit ${u.package} on ${u.node_label}`}
                              onClick={() => setForm(u)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Delete ${u.package} on ${u.node_label}`}
                              onClick={() => setDel(u)}
                            >
                              Delete
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            )
          )}
        </>
      )}
      {status.status === "loading" && <Skeleton label="Loading pending updates" />}

      {formOpen && (
        <UpdateForm
          update={form !== null && form !== "new" ? form : null}
          nodes={ops.nodes}
          defaultNode={nodeId}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            reload();
          }}
        />
      )}
      {del && (
        <Confirm
          title="Delete pending update"
          action="Delete update"
          onCancel={() => setDel(null)}
          onConfirm={() => void remove(del)}
        >
          Delete {del.package} on {del.node_label}? A plugin that still reports it will add it back.
        </Confirm>
      )}
    </section>
  );
}
