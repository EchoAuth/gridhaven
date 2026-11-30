import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { ApiError, api, request } from "../api/client";
import type {
  Canvas,
  DiscoveredHost,
  HostStatus,
  Node,
  NodeType,
  ProxmoxMeta,
} from "../api/types";
import { TYPE_LABELS, NODE_TYPES } from "../canvas/NodeForm";
import { nodeIcons } from "../icons/nodes";

const CANVAS_KEY = "gridhaven.discovery.canvas";
const TABS: { id: HostStatus; label: string }[] = [
  { id: "pending", label: "Pending" },
  { id: "accepted", label: "Accepted" },
  { id: "ignored", label: "Ignored" },
];

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; hosts: DiscoveredHost[] };

type Notice = { text: string; canvasId: number | null; tone: "ok" | "error" };

const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

function readStoredCanvas(): number | null {
  try {
    const n = Number(window.localStorage.getItem(CANVAS_KEY));
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

type SourceFilter = "all" | "scan" | "proxmox";
const SOURCES: { id: SourceFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "scan", label: "Scan" },
  { id: "proxmox", label: "Proxmox" },
];

const proxmoxOf = (h: DiscoveredHost): ProxmoxMeta | null =>
  h.source === "proxmox"
    ? ((h.meta as { proxmox?: ProxmoxMeta }).proxmox ?? null)
    : null;

const labelOf = (h: DiscoveredHost) => h.hostname || `host ${h.id}`;

function SourceCell({ h }: { h: DiscoveredHost }) {
  if (h.source !== "proxmox") return <>Scan</>;
  const m = proxmoxOf(h);
  if (!m || m.kind === "node") return <>Proxmox node</>;
  return (
    <>
      Proxmox {m.kind === "lxc" ? "LXC" : "VM"}
      {m.vmid !== null && m.vmid !== undefined && (
        <>
          {" "}
          <span className="num">{m.vmid}</span>
        </>
      )}
    </>
  );
}

const plural = (n: number) => `${n} ${n === 1 ? "device" : "devices"}`;

export default function ReviewQueue({
  jobId,
  onClearJob,
  refreshKey,
  onChanged,
}: {
  jobId: number | null;
  onClearJob: () => void;
  /** Bumped by the page when a scan finishes. */
  refreshKey: number;
  onChanged?: () => void;
}) {
  const [tab, setTab] = useState<HostStatus>("pending");
  const [source, setSource] = useState<SourceFilter>("all");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [canvases, setCanvases] = useState<Canvas[] | null>(null);
  const [canvasId, setCanvasId] = useState<number | null>(readStoredCanvas);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [types, setTypes] = useState<Map<number, NodeType>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [nodeCanvas, setNodeCanvas] = useState<Map<number, number>>(
    () => new Map(),
  );

  useEffect(() => {
    let live = true;
    api.canvases
      .list()
      .then((c) => live && setCanvases(c))
      .catch(() => live && setCanvases([]));
    return () => {
      live = false;
    };
  }, []);

  const activeCanvas = useMemo(() => {
    if (!canvases || canvases.length === 0) return null;
    return (
      canvases.find((c) => c.id === canvasId) ??
      canvases.find((c) => c.is_default) ??
      canvases[0]
    );
  }, [canvases, canvasId]);

  useEffect(() => {
    let live = true;
    api.discovery.hosts
      .list({ status: tab, ...(jobId !== null ? { job_id: jobId } : {}) })
      .then((hosts) => {
        if (!live) return;
        setLoad({ status: "ready", hosts });
        setSelected(new Set());
      })
      .catch(
        (e: unknown) =>
          live && setLoad({ status: "error", message: messageOf(e) }),
      );
    return () => {
      live = false;
    };
  }, [tab, jobId, refreshKey, attempt]);

  // Accepted rows link to the canvas their node lives on.
  useEffect(() => {
    if (load.status !== "ready" || tab !== "accepted") return;
    let live = true;
    for (const h of load.hosts) {
      if (h.node_id === null) continue;
      const nodeId = h.node_id;
      request<Node>("GET", `/nodes/${nodeId}`)
        .then(
          (n) =>
            live && setNodeCanvas((m) => new Map(m).set(nodeId, n.canvas_id)),
        )
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [load, tab]);

  const reload = useCallback(() => {
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  function pickCanvas(id: number) {
    setCanvasId(id);
    try {
      window.localStorage.setItem(CANVAS_KEY, String(id));
    } catch {
      /* storage unavailable */
    }
  }

  function switchTab(next: HostStatus) {
    if (next === tab) return;
    setTab(next);
    setLoad({ status: "loading" });
    setNotice(null);
  }

  const hosts = useMemo(
    () =>
      load.status === "ready"
        ? load.hosts.filter((h) => source === "all" || h.source === source)
        : [],
    [load, source],
  );
  const allSelected =
    hosts.length > 0 && hosts.every((h) => selected.has(h.id));
  const canAct = tab === "pending" && !busy;
  const canAccept = canAct && activeCanvas !== null;

  function removeRows(ids: number[]) {
    setLoad((l) =>
      l.status === "ready"
        ? { status: "ready", hosts: l.hosts.filter((h) => !ids.includes(h.id)) }
        : l,
    );
    setSelected((s) => {
      const next = new Set(s);
      ids.forEach((i) => next.delete(i));
      return next;
    });
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNotice(null);
    try {
      await work();
    } catch (e) {
      setNotice({ text: messageOf(e), canvasId: null, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  function done(accepted: number, skipped: number, ignored = 0) {
    const parts: string[] = [];
    if (accepted > 0 && activeCanvas)
      parts.push(`${plural(accepted)} added to ${activeCanvas.name}`);
    if (ignored > 0) parts.push(`${plural(ignored)} ignored`);
    if (skipped > 0)
      parts.push(`${skipped} skipped because they were no longer pending`);
    setNotice({
      text: parts.join(". "),
      canvasId: accepted > 0 && activeCanvas ? activeCanvas.id : null,
      tone: "ok",
    });
    onChanged?.();
  }

  const acceptOne = (h: DiscoveredHost) =>
    run(async () => {
      if (!activeCanvas) return;
      const type = types.get(h.id);
      await api.discovery.hosts.accept(h.id, {
        canvas_id: activeCanvas.id,
        ...(type && type !== h.suggested_type ? { type } : {}),
      });
      removeRows([h.id]);
      done(1, 0);
    });

  const ignoreOne = (h: DiscoveredHost) =>
    run(async () => {
      await api.discovery.hosts.ignore(h.id);
      removeRows([h.id]);
      done(0, 0, 1);
    });

  const bulkAccept = () =>
    run(async () => {
      if (!activeCanvas) return;
      const chosen = hosts.filter((h) => selected.has(h.id));
      // Rows with an edited type go one by one, as bulk carries no type.
      const edited = chosen.filter((h) => {
        const t = types.get(h.id);
        return t !== undefined && t !== h.suggested_type;
      });
      const plain = chosen.filter((h) => !edited.includes(h));
      let accepted = 0;
      let skipped = 0;
      const gone: number[] = [];
      for (const h of edited) {
        try {
          await api.discovery.hosts.accept(h.id, {
            canvas_id: activeCanvas.id,
            type: types.get(h.id),
          });
          accepted += 1;
          gone.push(h.id);
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) skipped += 1;
          else throw e;
        }
      }
      if (plain.length) {
        const res = await api.discovery.hosts.bulk({
          ids: plain.map((h) => h.id),
          action: "accept",
          canvas_id: activeCanvas.id,
        });
        accepted += res.accepted.length;
        skipped += res.skipped.length;
        gone.push(...res.accepted);
      }
      removeRows(gone);
      done(accepted, skipped);
    });

  const bulkIgnore = () =>
    run(async () => {
      const res = await api.discovery.hosts.bulk({
        ids: [...selected],
        action: "ignore",
      });
      removeRows(res.ignored);
      done(0, res.skipped.length, res.ignored.length);
    });

  const canvasMissing = canvases !== null && canvases.length === 0;
  const count = selected.size;

  return (
    <section className="dq" aria-labelledby="dq-title">
      <header className="dq__head">
        <h2 id="dq-title" className="dq__title">
          Review queue
        </h2>
        <div className="tabs" role="group" aria-label="Host status">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="tabs__tab"
              aria-pressed={tab === t.id}
              onClick={() => switchTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="dq__source">
          <span aria-hidden="true">Source</span>
          <div className="tabs" role="group" aria-label="Source">
            {SOURCES.map((t) => (
              <button
                key={t.id}
                type="button"
                className="tabs__tab"
                aria-pressed={source === t.id}
                onClick={() => {
                  setSource(t.id);
                  setSelected(new Set());
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        {jobId !== null && (
          <p className="dq__filter">
            <span>
              Scan <span className="num">#{jobId}</span> only
            </span>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={onClearJob}
            >
              Show all scans
            </button>
          </p>
        )}
      </header>

      {tab === "pending" && (
        <div className="dq__bar">
          <div className="field dq__canvas">
            <label className="field__label" htmlFor="dq-canvas">
              Target canvas
            </label>
            <select
              id="dq-canvas"
              className="select"
              value={activeCanvas?.id ?? ""}
              disabled={!canvases || canvases.length === 0}
              onChange={(e) => pickCanvas(Number(e.target.value))}
            >
              {(canvases ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="dq__actions">
            <button
              type="button"
              className="btn btn--primary"
              disabled={!canAccept || count === 0}
              onClick={bulkAccept}
            >
              Accept selected
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={!canAct || count === 0}
              onClick={bulkIgnore}
            >
              Ignore selected
            </button>
            <span className="dq__count num" aria-live="polite">
              {count} selected
            </span>
          </div>
          {canvasMissing && (
            <p className="field__hint dq__hint">
              <Link to="/canvas">Create a canvas first</Link>
            </p>
          )}
        </div>
      )}

      {notice && (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`dq__notice dq__notice--${notice.tone}`}
        >
          <span>{notice.text}</span>
          {notice.canvasId !== null && (
            <Link to={`/canvas/${notice.canvasId}`}>Open canvas</Link>
          )}
        </p>
      )}

      {load.status === "loading" && (
        <div role="status" aria-label="Loading hosts" className="skeleton-list">
          <span className="sr-only">Loading hosts</span>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="skeleton-row skeleton-row--sm"
              aria-hidden="true"
            />
          ))}
        </div>
      )}

      {load.status === "error" && (
        <div role="alert" className="notice">
          <p>{load.message}</p>
          <button type="button" className="btn btn--secondary" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {load.status === "ready" && hosts.length === 0 && (
        <div className="empty">
          <p className="page__lede">
            {source === "proxmox" && tab === "pending"
              ? "No Proxmox devices pending. Import from Proxmox on the left."
              : tab === "pending"
                ? "Nothing to review. Hosts found by a scan wait here until you accept or ignore them."
                : tab === "accepted"
                  ? "No accepted hosts yet."
                  : "No ignored hosts."}
          </p>
        </div>
      )}

      {load.status === "ready" && hosts.length > 0 && (
        <div className="dq__scroll">
          <table className="dtable">
            <thead>
              <tr>
                <th scope="col" className="dtable__check">
                  {tab === "pending" && (
                    <input
                      type="checkbox"
                      aria-label="Select all hosts"
                      checked={allSelected}
                      onChange={() =>
                        setSelected(
                          allSelected
                            ? new Set()
                            : new Set(hosts.map((h) => h.id)),
                        )
                      }
                    />
                  )}
                </th>
                <th scope="col">Type</th>
                <th scope="col">Source</th>
                <th scope="col">IP</th>
                <th scope="col">Hostname</th>
                <th scope="col">Vendor</th>
                <th scope="col">MAC</th>
                <th scope="col">Open ports</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {hosts.map((h) => {
                const type = types.get(h.id) ?? h.suggested_type;
                const Glyph = nodeIcons[type];
                const target =
                  h.node_id !== null ? nodeCanvas.get(h.node_id) : undefined;
                return (
                  <tr key={h.id}>
                    <td className="dtable__check">
                      {tab === "pending" && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${h.ip || labelOf(h)}`}
                          checked={selected.has(h.id)}
                          onChange={() =>
                            setSelected((s) => {
                              const next = new Set(s);
                              if (!next.delete(h.id)) next.add(h.id);
                              return next;
                            })
                          }
                        />
                      )}
                    </td>
                    <td>
                      <span className="select-row">
                        <span className="select-row__glyph">
                          <Glyph width={18} height={18} />
                        </span>
                        <select
                          className="select dtable__type"
                          aria-label={`Type for ${h.ip || labelOf(h)}`}
                          value={type}
                          disabled={tab !== "pending"}
                          onChange={(e) =>
                            setTypes((m) =>
                              new Map(m).set(h.id, e.target.value as NodeType),
                            )
                          }
                        >
                          {NODE_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {TYPE_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </span>
                    </td>
                    <td>
                      <SourceCell h={h} />
                    </td>
                    <td className="mono">
                      {h.ip || <span className="dim">Unknown</span>}
                    </td>
                    <td>
                      {(() => {
                        const m = proxmoxOf(h);
                        const name = h.hostname || (
                          <span className="dim">None</span>
                        );
                        if (!m || m.kind === "node") return name;
                        return (
                          <span className="hostcell">
                            <span>{name}</span>
                            <span className="hostcell__parent">
                              on {m.pve_node}
                            </span>
                          </span>
                        );
                      })()}
                    </td>
                    <td>{h.vendor || <span className="dim">Unknown</span>}</td>
                    <td className="mono">
                      {h.mac || <span className="dim">None</span>}
                    </td>
                    <td>
                      {h.open_ports.length === 0 ? (
                        <span className="dim">None</span>
                      ) : (
                        <ul className="chips">
                          {h.open_ports.map((p) => (
                            <li key={p} className="chip num">
                              {p}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="dtable__row-actions">
                      {tab === "pending" ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            disabled={!canAccept}
                            aria-label={`Accept ${h.ip || labelOf(h)}`}
                            onClick={() => acceptOne(h)}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            disabled={!canAct}
                            aria-label={`Ignore ${h.ip || labelOf(h)}`}
                            onClick={() => ignoreOne(h)}
                          >
                            Ignore
                          </button>
                        </>
                      ) : tab === "accepted" && target !== undefined ? (
                        <Link to={`/canvas/${target}`}>Open canvas</Link>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
