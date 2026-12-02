import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../api/client";
import type { Exposure } from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import {
  Banner,
  CanvasSelect,
  Confirm,
  ErrorNotice,
  Scroll,
  Skeleton,
  messageOf,
  useCanvases,
  useLoad,
} from "../domains/common";
import {
  exposureEndpoint,
  exposureTarget,
  flagLabel,
  kindLabel,
  sourceLabel,
} from "../domains/domainFormat";
import IngressImport from "../domains/IngressImport";
import { WarningIcon } from "../icons/nav";
import ExposureForm from "./ExposureForm";
import "./pages.css";
import "../racks/racks.css";
import "../domains/domains.css";

export default function ExposurePage() {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const [params, setParams] = useSearchParams();
  const { state: canvases, list, retry: retryCanvases } = useCanvases();
  const wanted = Number(params.get("canvas"));
  const canvasId = list.find((c) => c.id === wanted)?.id ?? list[0]?.id ?? null;
  const ready = canvases.status === "ready" && canvasId !== null;
  const exposures = useLoad(ready ? () => api.listExposures(canvasId) : null, `x${canvasId}`);
  const canvas = useLoad(
    ready && !readOnly ? () => Promise.resolve(api.canvases.get(canvasId)) : null,
    `cv${canvasId}`,
  );
  const nodes =
    canvas.state.status === "ready" && Array.isArray(canvas.state.data?.nodes)
      ? canvas.state.data.nodes
      : [];

  const [form, setForm] = useState<Exposure | "new" | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [del, setDel] = useState<Exposure | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [pending, setPending] = useState<Record<number, boolean>>({});
  const [finding, setFinding] = useState(false);

  const canWrite = !readOnly && canvasId !== null;
  const formOpen = canWrite && (form !== null || params.get("new") === "1");
  const importShown = canWrite && (importOpen || params.get("import") === "1");

  function dropParam(name: string) {
    if (!params.get(name)) return;
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        out.delete(name);
        return out;
      },
      { replace: true },
    );
  }
  const closeForm = () => {
    setForm(null);
    dropParam("new");
  };
  const closeImport = () => {
    setImportOpen(false);
    dropParam("import");
  };

  async function toggle(x: Exposure, intended: boolean) {
    setBanner(null);
    setPending((p) => ({ ...p, [x.id]: intended }));
    try {
      await api.updateExposure(x.id, { intended });
      exposures.reload();
    } catch (e) {
      setBanner(`Could not update ${exposureEndpoint(x)}: ${messageOf(e)}`);
    } finally {
      setPending((p) => {
        const out = { ...p };
        delete out[x.id];
        return out;
      });
    }
  }

  async function remove(x: Exposure) {
    setDel(null);
    setBanner(null);
    try {
      await api.deleteExposure(x.id);
    } catch (e) {
      setBanner(`Could not delete ${exposureEndpoint(x)}: ${messageOf(e)}`);
    }
    exposures.reload();
  }

  async function findFromChecks() {
    if (canvasId === null || finding) return;
    setFinding(true);
    setBanner(null);
    setInfo(null);
    try {
      const res = await api.exposuresFromChecks(canvasId);
      setInfo(`Added ${res.created} ${res.created === 1 ? "exposure" : "exposures"}`);
      exposures.reload();
    } catch (e) {
      setBanner(`Could not read checks: ${messageOf(e)}`);
    } finally {
      setFinding(false);
    }
  }

  const status =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? ({ status: "ready", data: [] as Exposure[] } as const)
        : exposures.state;
  const rows: Exposure[] =
    status.status === "ready" && Array.isArray(status.data) ? status.data : [];
  const flagged = rows.filter((x) => x.flagged).length;
  const shown = flaggedOnly ? rows.filter((x) => x.flagged) : rows;
  const empty = status.status === "ready" && canvasId !== null && rows.length === 0;

  return (
    <section className="racks dm" aria-labelledby="ex-title">
      <header className="racks__head">
        <h2 id="ex-title">Exposure</h2>
        <div className="racks__tools">
          <CanvasSelect
            list={list}
            value={canvasId}
            onChange={(v) =>
              setParams(
                (prev) => {
                  const out = new URLSearchParams(prev);
                  out.set("canvas", v);
                  return out;
                },
                { replace: true },
              )
            }
          />
          {canWrite && (
            <button
              type="button"
              className="btn btn--secondary"
              disabled={finding}
              onClick={() => void findFromChecks()}
            >
              Find from checks
            </button>
          )}
          {canWrite && !empty && (
            <>
              <button type="button" className="btn btn--secondary" onClick={() => setImportOpen(true)}>
                Import tunnel ingress
              </button>
              <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
                New exposure
              </button>
            </>
          )}
        </div>
      </header>

      {status.status === "loading" && <Skeleton label="Loading exposures" />}
      {status.status === "error" && (
        <ErrorNotice
          message={status.message}
          onRetry={canvases.status === "error" ? retryCanvases : exposures.reload}
        />
      )}
      <Banner message={banner} />
      {info && (
        <p role="status" className="rk-hint">
          {info}
        </p>
      )}

      {status.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">
            Exposures belong to a canvas. Create a canvas first, then track what is reachable here.
          </p>
        </div>
      )}

      {empty && (
        <div className="empty">
          <h3 className="empty__title">No exposures on this canvas</h3>
          <p className="page__lede">
            This page tracks what can be reached from outside your network, through tunnels and
            port forwards, and flags anything you did not mean to publish.
          </p>
          {!readOnly && (
            <div className="racks__tools">
              <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
                Add exposure
              </button>
              <button type="button" className="btn btn--secondary" onClick={() => setImportOpen(true)}>
                Import tunnel ingress
              </button>
            </div>
          )}
        </div>
      )}

      {status.status === "ready" && rows.length > 0 && (
        <>
          <div className="dm-bar">
            <p className="dm-summary">
              {rows.length} {rows.length === 1 ? "exposure" : "exposures"}, {flagged} flagged
            </p>
            <label className="dm-check">
              <input
                type="checkbox"
                checked={flaggedOnly}
                onChange={(e) => setFlaggedOnly(e.target.checked)}
              />
              Flagged only
            </label>
          </div>
          {flagged === 0 && <p className="rk-hint">Nothing flagged</p>}
          {shown.length > 0 && (
            <Scroll label="Exposures">
              <table className="dm-table">
                <thead>
                  <tr>
                    <th scope="col">Kind</th>
                    <th scope="col">Endpoint</th>
                    <th scope="col">Target</th>
                    <th scope="col">Source</th>
                    <th scope="col">Intended</th>
                    <th scope="col">Flags</th>
                    {!readOnly && (
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((x) => {
                    const intended = pending[x.id] ?? x.intended;
                    const endpoint = exposureEndpoint(x);
                    return (
                      <tr key={x.id} data-tone={x.flagged ? "warn" : undefined}>
                        <td>{kindLabel(x.kind)}</td>
                        <td className="dm-mono">{endpoint}</td>
                        <td className="dm-mono">
                          {x.node_id !== null ? (
                            <Link
                              className="dm-node"
                              to={`${base}/canvas/${x.canvas_id}?node=${x.node_id}`}
                            >
                              {exposureTarget(x)}
                            </Link>
                          ) : (
                            <span className="dm-dim">{exposureTarget(x)}</span>
                          )}
                        </td>
                        <td>
                          <span className="dm-chip">{sourceLabel(x.source)}</span>
                        </td>
                        <td>
                          <span className="dm-switch">
                            <input
                              type="checkbox"
                              role="switch"
                              checked={intended}
                              disabled={readOnly}
                              aria-label={`Intended: ${endpoint}`}
                              onChange={(e) => void toggle(x, e.target.checked)}
                            />
                            <span>{intended ? "Yes" : "No"}</span>
                          </span>
                        </td>
                        <td>
                          {x.flags.length === 0 ? (
                            <span className="dm-dim">None</span>
                          ) : (
                            <span className="dm-chips">
                              {x.flags.map((f) => (
                                <span key={f} className="dm-chip dm-chip--flag">
                                  <WarningIcon />
                                  {flagLabel(f)}
                                </span>
                              ))}
                            </span>
                          )}
                        </td>
                        {!readOnly && (
                          <td className="dm-actions">
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Edit ${endpoint}`}
                              onClick={() => setForm(x)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Delete ${endpoint}`}
                              onClick={() => setDel(x)}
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
          )}
        </>
      )}

      {formOpen && canvasId !== null && (
        <ExposureForm
          exposure={form !== null && form !== "new" ? form : null}
          canvasId={canvasId}
          nodes={nodes}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            exposures.reload();
          }}
        />
      )}
      {importShown && canvasId !== null && (
        <IngressImport
          canvasId={canvasId}
          onClose={closeImport}
          onImported={(r) => {
            closeImport();
            setInfo(`Added ${r.created} ${r.created === 1 ? "exposure" : "exposures"}`);
            exposures.reload();
          }}
        />
      )}
      {del && (
        <Confirm
          title="Delete exposure"
          action="Delete exposure"
          onCancel={() => setDel(null)}
          onConfirm={() => void remove(del)}
        >
          Delete the exposure {exposureEndpoint(del)}? This cannot be undone.
        </Confirm>
      )}
    </section>
  );
}
