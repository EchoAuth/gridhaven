import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import type { BackupJobOut } from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import { Banner, CanvasSelect, Confirm, ErrorNotice, Scroll, Skeleton, messageOf, useLoad } from "../domains/common";
import OpsEmpty from "../ops/OpsEmpty";
import StateChip from "../ops/StateChip";
import {
  absoluteTime,
  ageLabel,
  backupStateLabel,
  backupStateTone,
  backupStatusLabel,
  bytesLabel,
  sourceLabel,
} from "../ops/opsFormat";
import { useOps } from "../ops/useOps";
import BackupForm from "./BackupForm";
import "./pages.css";
import "../racks/racks.css";
import "../domains/domains.css";
import "../ops/ops.css";

export default function Backups() {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const ops = useOps();
  const { canvasId, canvases } = ops;
  const problems = ops.flag("problems");
  const ready = canvases.status === "ready" && canvasId !== null;
  const jobs = useLoad(
    ready ? () => api.listBackups({ canvas_id: canvasId, problems }) : null,
    `bk${canvasId}|${problems}`,
  );

  const [form, setForm] = useState<BackupJobOut | "new" | null>(null);
  const [del, setDel] = useState<BackupJobOut | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const canWrite = !readOnly && canvasId !== null;
  const formOpen = canWrite && (form !== null || ops.params.get("new") === "1");
  const closeForm = () => {
    setForm(null);
    if (ops.params.get("new")) ops.patch((out) => out.delete("new"));
  };

  async function remove(j: BackupJobOut) {
    setDel(null);
    setBanner(null);
    try {
      await api.deleteBackup(j.id);
    } catch (e) {
      setBanner(`Could not delete ${j.name}: ${messageOf(e)}`);
    }
    jobs.reload();
  }

  const status =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? ({ status: "ready", data: [] as BackupJobOut[] } as const)
        : jobs.state;
  const rows: BackupJobOut[] = status.status === "ready" && Array.isArray(status.data) ? status.data : [];
  const failed = rows.filter((r) => r.state === "failed").length;
  const overdue = rows.filter((r) => r.state === "warn").length;
  const devices = new Set(rows.map((r) => r.node_id)).size;
  const loaded = status.status === "ready" && canvasId !== null;
  const empty = loaded && rows.length === 0 && !problems;
  const addButton = (
    <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
      Add backup job
    </button>
  );

  return (
    <section className="racks ops" aria-labelledby="bk-title">
      <header className="racks__head">
        <h2 id="bk-title">Backups</h2>
        <div className="racks__tools">
          <CanvasSelect list={ops.list} value={canvasId} onChange={ops.setCanvas} />
          {canWrite && !empty && addButton}
        </div>
      </header>

      {status.status === "error" && (
        <ErrorNotice
          message={status.message}
          onRetry={canvases.status === "error" ? ops.retryCanvases : jobs.reload}
        />
      )}
      <Banner message={banner} />

      {status.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">Backup jobs belong to a canvas. Create a canvas first, then track its jobs here.</p>
        </div>
      )}

      {empty && (
        <OpsEmpty
          title="No backup jobs on this canvas"
          tracks="This page tracks each backup job, when it last ran and whether it is overdue."
          action={!readOnly && <div className="racks__tools">{addButton}</div>}
        />
      )}

      {canvasId !== null && status.status !== "error" && !empty && (
        <>
          <div className="ops-bar">
            <p className="ops-summary">
              {loaded
                ? `${rows.length} ${rows.length === 1 ? "job" : "jobs"} on ${devices} ${devices === 1 ? "device" : "devices"}, ${failed} failed, ${overdue} overdue`
                : "\u00a0"}
            </p>
            <div className="ops-filters" role="group" aria-label="Filter backup jobs">
              <button
                type="button"
                className="ops-toggle"
                aria-pressed={problems}
                onClick={() => ops.setFlag("problems", !problems)}
              >
                Problems only
              </button>
            </div>
          </div>
          {loaded && rows.length === 0 ? (
            <p className="rk-hint">Nothing to worry about</p>
          ) : (
            loaded && (
            <Scroll label="Backup jobs">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th scope="col">Device</th>
                    <th scope="col">Name</th>
                    <th scope="col">Tool</th>
                    <th scope="col">Target</th>
                    <th scope="col">Last run</th>
                    <th scope="col">Last status</th>
                    <th scope="col" className="ops-num-col">
                      Size
                    </th>
                    <th scope="col" className="ops-num-col">
                      Max age h
                    </th>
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
                  {rows.map((j) => {
                    const tone = backupStateTone(j.state);
                    return (
                      <tr key={j.id} data-tone={tone}>
                        <td>
                          <Link to={`${base}/canvas/${canvasId}?node=${j.node_id}`}>{j.node_label}</Link>
                        </td>
                        <td className="ops-mono">{j.name}</td>
                        <td>{j.tool || "-"}</td>
                        <td className="ops-mono">
                          <span className="ops-trunc" title={j.target || undefined}>
                            {j.target || "-"}
                          </span>
                        </td>
                        <td className="num" title={absoluteTime(j.last_run_at)}>
                          {ageLabel(j.age_hours)}
                        </td>
                        <td>{backupStatusLabel(j.last_status)}</td>
                        <td className="num ops-num-col">{bytesLabel(j.last_size_bytes)}</td>
                        <td className="num ops-num-col">{j.max_age_hours}</td>
                        <td>
                          <StateChip label={backupStateLabel(j.state)} tone={tone} />
                        </td>
                        <td>
                          <span className="ops-source">{sourceLabel(j.source)}</span>
                        </td>
                        {!readOnly && (
                          <td className="ops-actions">
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Edit ${j.name} on ${j.node_label}`}
                              onClick={() => setForm(j)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Delete ${j.name} on ${j.node_label}`}
                              onClick={() => setDel(j)}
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
            )
          )}
        </>
      )}

      {status.status === "loading" && <Skeleton label="Loading backup jobs" />}

      {formOpen && (
        <BackupForm
          job={form !== null && form !== "new" ? form : null}
          nodes={ops.nodes}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            jobs.reload();
          }}
        />
      )}
      {del && (
        <Confirm
          title="Delete backup job"
          action="Delete job"
          onCancel={() => setDel(null)}
          onConfirm={() => void remove(del)}
        >
          Delete {del.name} on {del.node_label}? A plugin that still reports it will add it back.
        </Confirm>
      )}
    </section>
  );
}
