import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { LogEntryOut, LogFilter } from "../api/types";
import { useReadOnly } from "../auth/readOnly";
import { Banner, CanvasSelect, Confirm, ErrorNotice, Scroll, Skeleton, messageOf } from "../domains/common";
import OpsEmpty, { CONFIGS_DOCS_URL } from "../ops/OpsEmpty";
import StateChip from "../ops/StateChip";
import { severityLabel, severityTone } from "../ops/logFormat";
import { useOps } from "../ops/useOps";
import "./pages.css";
import "../racks/racks.css";
import "../domains/domains.css";
import "../ops/ops.css";
import "../ops/configs.css";

export const AUTO_KEY = "gridhaven.logs.autoRefresh";
const LIMIT = 200;
const POLL_MS = 5000;
const SEVERITY_OPTIONS = [
  { value: "", label: "All severities" },
  { value: "3", label: "<= Error" },
  { value: "4", label: "<= Warning" },
  { value: "5", label: "<= Notice" },
  { value: "6", label: "<= Info" },
];

const pad = (n: number) => String(n).padStart(2, "0");
function timeOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "-" : `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
const dateOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d.toLocaleString();
};

function readAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "0";
  } catch {
    return true;
  }
}

/** A text input mirrored into the URL after a pause. */
function useDebounced(value: string, apply: (v: string) => void, ms = 300) {
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });
  useEffect(() => {
    const t = setTimeout(() => applyRef.current(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
}

type Phase = { status: "loading" } | { status: "error"; message: string } | { status: "ready" };

export default function Logs() {
  const readOnly = useReadOnly();
  const ops = useOps();
  const { canvasId, canvases } = ops;

  const nodeParam = ops.params.get("node") ?? "";
  const severityParam = ops.params.get("severity") ?? "";
  const qParam = ops.params.get("q") ?? "";
  const appParam = ops.params.get("app") ?? "";
  const nodeId = ops.nodes.some((n) => String(n.id) === nodeParam) ? Number(nodeParam) : null;
  const severityMax = /^[0-7]$/.test(severityParam) ? Number(severityParam) : undefined;

  const [qText, setQText] = useState(qParam);
  const [appText, setAppText] = useState(appParam);
  const setParam = (key: string, value: string) =>
    ops.patch((out) => {
      if (value) out.set(key, value);
      else out.delete(key);
    });
  const apply = (key: string) => (v: string) => {
    if ((ops.params.get(key) ?? "") !== v)
      ops.patch((out) => {
        if (v) out.set(key, v);
        else out.delete(key);
      });
  };
  useDebounced(qText, apply("q"));
  useDebounced(appText, apply("app"));

  const [rows, setRows] = useState<LogEntryOut[]>([]);
  const [result, setResult] = useState<{ key: string; error?: string } | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [auto, setAuto] = useState(readAuto);
  const [banner, setBanner] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [version, setVersion] = useState(0);

  const rowsRef = useRef(rows);
  const token = useRef(0);
  const filter: LogFilter = {
    canvas_id: canvasId ?? undefined,
    node_id: nodeId ?? undefined,
    severity_max: severityMax,
    q: qParam || undefined,
    app: appParam || undefined,
  };
  const filterRef = useRef(filter);
  const filterKey = JSON.stringify(filter);
  useEffect(() => {
    rowsRef.current = rows;
    filterRef.current = filter;
  });
  const canFetch = canvases.status === "ready" && canvasId !== null;

  useEffect(() => {
    if (!canFetch) return;
    const mine = ++token.current;
    const key = `${filterKey}|${version}`;
    api
      .listLogs({ ...filterRef.current, limit: LIMIT })
      .then((r) => {
        if (mine !== token.current) return;
        setRows(r);
        setMore(r.length >= LIMIT);
        setResult({ key });
      })
      .catch((e: unknown) => {
        if (mine === token.current) setResult({ key, error: messageOf(e) });
      });
  }, [canFetch, filterKey, version]);

  const phase: Phase =
    !result || result.key !== `${filterKey}|${version}`
      ? { status: "loading" }
      : result.error !== undefined
        ? { status: "error", message: result.error }
        : { status: "ready" };

  const poll = useCallback(async () => {
    if (document.hidden) return;
    const current = rowsRef.current;
    if (current.length === 0) return;
    const mine = token.current;
    try {
      const fresh = await api.listLogs({ ...filterRef.current, since: current[0].ts, limit: LIMIT });
      if (mine !== token.current) return;
      setRows((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const add = fresh.filter((r) => !seen.has(r.id));
        return add.length ? [...add, ...prev] : prev;
      });
    } catch {
      /* the next tick tries again */
    }
  }, []);

  useEffect(() => {
    if (!auto || !canFetch) return;
    const t = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(t);
  }, [auto, canFetch, poll]);

  const setAutoRefresh = (on: boolean) => {
    setAuto(on);
    try {
      localStorage.setItem(AUTO_KEY, on ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  };

  async function loadOlder() {
    if (rows.length === 0 || loadingMore) return;
    setLoadingMore(true);
    setBanner(null);
    const mine = token.current;
    try {
      const before = Math.min(...rows.map((r) => r.id));
      const r = await api.listLogs({ ...filter, before_id: before, limit: LIMIT });
      if (mine !== token.current) return;
      setRows((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...r.filter((x) => !seen.has(x.id))];
      });
      setMore(r.length >= LIMIT);
    } catch (e) {
      setBanner(`Could not load older lines: ${messageOf(e)}`);
    }
    setLoadingMore(false);
  }

  async function clear() {
    setConfirmClear(false);
    if (nodeId === null) return;
    setBanner(null);
    try {
      await api.clearLogs(nodeId);
    } catch (e) {
      setBanner(`Could not clear logs: ${messageOf(e)}`);
    }
    setVersion((v) => v + 1);
  }

  const filtered = nodeId !== null || severityMax !== undefined || !!qParam || !!appParam;
  const loaded = canFetch && phase.status === "ready";
  const empty = loaded && rows.length === 0 && !filtered;
  const nodeLabel = ops.nodes.find((n) => n.id === nodeId)?.label;

  return (
    <section className="racks ops" aria-labelledby="log-title">
      <header className="racks__head">
        <h2 id="log-title">Logs</h2>
        <div className="racks__tools">
          <CanvasSelect list={ops.list} value={canvasId} onChange={ops.setCanvas} />
        </div>
      </header>

      {canvases.status === "error" && <ErrorNotice message={canvases.message} onRetry={ops.retryCanvases} />}
      {phase.status === "error" && canFetch && (
        <ErrorNotice message={phase.message} onRetry={() => setVersion((v) => v + 1)} />
      )}
      <Banner message={banner} />

      {canvases.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">Log lines belong to a device on a canvas. Create a canvas first.</p>
        </div>
      )}

      {empty && (
        <OpsEmpty
          title="No log lines on this canvas"
          tracks="This page shows syslog and pushed log lines from your devices, newest first."
          feed="Point a device at the syslog listener or push lines over the API; see"
          docsUrl={CONFIGS_DOCS_URL}
          docsLabel="Configs and Logs in the API docs"
          action={null}
        />
      )}

      {canFetch && !empty && phase.status !== "error" && (
        <>
          <div className="ops-bar">
            <div className="log-filters" role="group" aria-label="Filter log lines">
              <label className="rk-field">
                <span className="sr-only">Device</span>
                <select value={nodeId === null ? "" : String(nodeId)} onChange={(e) => setParam("node", e.target.value)}>
                  <option value="">All devices</option>
                  {ops.nodes.map((n) => (
                    <option key={n.id} value={String(n.id)}>
                      {n.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="rk-field">
                <span className="sr-only">Severity</span>
                <select
                  value={severityMax === undefined ? "" : String(severityMax)}
                  onChange={(e) => setParam("severity", e.target.value)}
                >
                  {SEVERITY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="search"
                aria-label="Search messages"
                placeholder="Search messages"
                value={qText}
                onChange={(e) => setQText(e.target.value)}
              />
              <input
                type="text"
                aria-label="App"
                placeholder="App"
                value={appText}
                onChange={(e) => setAppText(e.target.value)}
              />
            </div>
            <div className="ops-filters">
              <span className="log-live" role="status">
                {auto ? "Live" : "Paused"}
              </span>
              <button
                type="button"
                className="ops-toggle"
                aria-pressed={auto}
                onClick={() => setAutoRefresh(!auto)}
              >
                Auto-refresh
              </button>
              {!readOnly && nodeId !== null && (
                <button type="button" className="btn btn--secondary" onClick={() => setConfirmClear(true)}>
                  Clear device logs
                </button>
              )}
            </div>
          </div>

          {phase.status === "loading" ? (
            <Skeleton label="Loading log lines" />
          ) : rows.length === 0 ? (
            <p className="rk-hint">No log lines match these filters</p>
          ) : (
            <>
              <Scroll label="Log lines">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th scope="col">Time</th>
                      <th scope="col">Device</th>
                      <th scope="col">Severity</th>
                      <th scope="col">App</th>
                      <th scope="col">Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const tone = severityTone(r.severity);
                      return (
                        <tr key={r.id} data-tone={tone === "muted" ? undefined : tone}>
                          <td className="ops-mono log-time" title={dateOf(r.ts)}>
                            {timeOf(r.ts)}
                          </td>
                          <td>{r.node_label}</td>
                          <td>
                            <StateChip label={severityLabel(r.severity)} tone={tone} />
                          </td>
                          <td className="ops-mono">{r.app || "-"}</td>
                          <td className="ops-mono log-msg">{r.message}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Scroll>
              {more && (
                <button type="button" className="btn btn--secondary log-more" disabled={loadingMore} onClick={() => void loadOlder()}>
                  Load older
                </button>
              )}
            </>
          )}
        </>
      )}

      {canvases.status === "loading" && <Skeleton label="Loading log lines" />}

      {confirmClear && (
        <Confirm
          title="Clear device logs"
          action="Clear logs"
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => void clear()}
        >
          Delete every stored log line for {nodeLabel ?? "this device"}? This cannot be undone.
        </Confirm>
      )}
    </section>
  );
}
