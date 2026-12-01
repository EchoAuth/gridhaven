import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ApiError, api, eventsUrl } from "../api/client";
import type { Canvas, CheckKind, HistoryBucket, ServiceParams, ServiceRow, UptimeWindow } from "../api/types";
import { useBasePath } from "../auth/readOnly";
import { formatAgo, useNow } from "../canvas/relativeTime";
import { PlayIcon } from "../icons/nav";
import LiveIndicator from "../live/LiveIndicator";
import type { Connection } from "../live/useLiveStatus";
import "./pages.css";
import "./services.css";

const KINDS: CheckKind[] = ["icmp", "tcp", "http"];
const SEARCH_DEBOUNCE_MS = 250;
const SSE_DEBOUNCE_MS = 500;
const POLL_MS = 60_000;
const SKELETON_ROWS = 6;
const WINDOW_S = { h24: 86_400, d7: 7 * 86_400, d30: 30 * 86_400 } as const;

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: ServiceRow[] };

type Filters = { q: string; canvas: string; kind: string; down: boolean };

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

export function formatPct(w: UptimeWindow): string {
  if (w.pct === null) return "n/a";
  // Never round a window that has downtime up to a clean 100.0.
  const pct = w.pct < 100 && w.pct >= 99.95 ? 99.9 : w.pct;
  return `${pct.toFixed(1)}%`;
}

export function formatCoverage(seconds: number): string {
  if (seconds >= 2 * 86_400) return `${Math.floor(seconds / 86_400)}d`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.max(1, Math.floor(seconds / 60))}m`;
}

/** The hint shown when retention covers less than the window, e.g. "14d of data". */
export function coverageHint(row: ServiceRow): string | null {
  const slack = 2 * row.interval_s + 60;
  for (const key of ["d30", "d7", "h24"] as const) {
    const w = row.uptime[key];
    if (w.coverage_s > 0 && w.coverage_s < WINDOW_S[key] - slack) return `${formatCoverage(w.coverage_s)} of data`;
  }
  return null;
}

export function historySummary(history: HistoryBucket[]): string {
  const n = { up: 0, down: 0, none: 0 };
  for (const b of history) n[b.state] += 1;
  return `Last 24 h: ${n.up} up, ${n.down} down, ${n.none} no data`;
}

const STATE_LABEL = { up: "Up", down: "Down", unknown: "Unknown" } as const;
const BUCKET_LABEL = { up: "up", down: "down", none: "no data" } as const;

function bucketTitle(b: HistoryBucket): string {
  const hh = String(new Date(b.start).getHours()).padStart(2, "0");
  return `${hh}:00 ${BUCKET_LABEL[b.state]}`;
}

function HistoryStrip({ history }: { history: HistoryBucket[] }) {
  return (
    <div className="svc-strip" role="img" aria-label={historySummary(history)}>
      {history.map((b) => (
        <span key={b.start} className={`svc-bar svc-bar--${b.state}`} title={bucketTitle(b)} />
      ))}
    </div>
  );
}

function useFilters() {
  const [params, setParams] = useSearchParams();
  const filters: Filters = {
    q: params.get("q") ?? "",
    canvas: params.get("canvas") ?? "",
    kind: params.get("kind") ?? "",
    down: params.get("down") === "1",
  };
  const patch = useCallback(
    (next: Partial<Filters>) => {
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          const merged = {
            q: next.q ?? out.get("q") ?? "",
            canvas: next.canvas ?? out.get("canvas") ?? "",
            kind: next.kind ?? out.get("kind") ?? "",
            down: next.down ?? out.get("down") === "1",
          };
          for (const key of ["q", "canvas", "kind"] as const) {
            if (merged[key]) out.set(key, merged[key]);
            else out.delete(key);
          }
          if (merged.down) out.set("down", "1");
          else out.delete("down");
          return out;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return { filters, patch };
}

function toRequest(f: Filters): ServiceParams {
  const p: ServiceParams = {};
  const canvas = Number(f.canvas);
  if (f.canvas && Number.isInteger(canvas)) p.canvas_id = canvas;
  if (f.down) p.state = "down";
  if ((KINDS as string[]).includes(f.kind)) p.kind = f.kind as CheckKind;
  if (f.q.trim()) p.q = f.q.trim();
  return p;
}

export default function Services() {
  const base = useBasePath();
  const navigate = useNavigate();
  const { filters, patch } = useFilters();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [canvases, setCanvases] = useState<Canvas[]>([]);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [running, setRunning] = useState<ReadonlySet<number>>(new Set());
  const [runError, setRunError] = useState<string | null>(null);
  const [qInput, setQInput] = useState(filters.q);
  const committedQ = useRef(filters.q);
  const searchRef = useRef<HTMLInputElement>(null);
  const now = useNow(15_000);

  const request = useMemo(() => toRequest(filters), [filters.q, filters.canvas, filters.kind, filters.down]); // eslint-disable-line react-hooks/exhaustive-deps
  const requestKey = JSON.stringify(request);
  const requestRef = useRef(request);
  const seq = useRef(0);
  const hasData = useRef(false);

  const refetch = useCallback((silent: boolean) => {
    const mine = ++seq.current;
    if (!silent || !hasData.current) setLoad({ status: "loading" });
    api.services
      .list(requestRef.current)
      .then((rows) => {
        if (mine !== seq.current) return;
        hasData.current = true;
        setLoad({ status: "ready", rows: Array.isArray(rows) ? rows : [] });
        setConnection((c) => (c === "reconnecting" ? "live" : c));
      })
      .catch((e: unknown) => {
        if (mine !== seq.current) return;
        // A failed background refresh keeps the rows on screen.
        if (silent && hasData.current) setConnection("reconnecting");
        else setLoad({ status: "error", message: messageOf(e) });
      });
  }, []);

  // Filters changed: fetch with a loading state (rows stay if we already have some).
  useEffect(() => {
    requestRef.current = JSON.parse(requestKey) as ServiceParams;
    refetch(hasData.current);
  }, [requestKey, refetch]);

  // Live: SSE nudges a debounced refetch; polling is the safety net.
  useEffect(() => {
    let timer: number | undefined;
    const poll = window.setInterval(() => refetch(true), POLL_MS);
    let source: EventSource | undefined;
    if (typeof EventSource !== "undefined") {
      source = new EventSource(eventsUrl());
      source.onopen = () => setConnection("live");
      source.onerror = () => setConnection("reconnecting");
      source.addEventListener("check_state", () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => refetch(true), SSE_DEBOUNCE_MS);
      });
    }
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(poll);
      source?.close();
    };
  }, [refetch]);

  useEffect(() => {
    let live = true;
    Promise.resolve(api.canvases.list())
      .then((list) => live && setCanvases(Array.isArray(list) ? list : []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // Search box: debounce into the URL, and follow the URL when it changes elsewhere.
  useEffect(() => {
    if (qInput === committedQ.current) return;
    const t = window.setTimeout(() => {
      committedQ.current = qInput;
      patch({ q: qInput });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [qInput, patch]);
  useEffect(() => {
    if (filters.q !== committedQ.current) {
      committedQ.current = filters.q;
      setQInput(filters.q);
    }
  }, [filters.q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  async function runNow(row: ServiceRow) {
    setRunError(null);
    setRunning((s) => new Set(s).add(row.check_id));
    try {
      await api.checks.run(row.check_id);
      refetch(true);
    } catch (e) {
      setRunError(`Could not run the check for ${row.node_name}: ${messageOf(e)}`);
    } finally {
      setRunning((s) => {
        const next = new Set(s);
        next.delete(row.check_id);
        return next;
      });
    }
  }

  function clearFilters() {
    committedQ.current = "";
    setQInput("");
    patch({ q: "", canvas: "", kind: "", down: false });
  }

  const anyFilter = Boolean(filters.q || filters.canvas || filters.kind || filters.down);
  const onlyDown = filters.down && !filters.q && !filters.canvas && !filters.kind;
  const rows = load.status === "ready" ? load.rows : [];

  return (
    <section className="services" aria-labelledby="services-title">
      <header className="services__head">
        <h2 id="services-title">Services</h2>
        {load.status === "ready" && (
          <span className="services__count num">
            {rows.length} {rows.length === 1 ? "check" : "checks"}
          </span>
        )}
        <LiveIndicator connection={connection} />
      </header>

      <div className="svc-filters" role="search" aria-label="Filter services">
        <label className="svc-field svc-field--search">
          <span className="sr-only">Search services</span>
          <input
            ref={searchRef}
            type="search"
            value={qInput}
            placeholder="Search device, IP or target  ( / )"
            onChange={(e) => setQInput(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className="svc-field">
          <span className="sr-only">Canvas</span>
          <select value={filters.canvas} onChange={(e) => patch({ canvas: e.target.value })}>
            <option value="">All canvases</option>
            {canvases.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="svc-field">
          <span className="sr-only">Kind</span>
          <select value={filters.kind} onChange={(e) => patch({ kind: e.target.value })}>
            <option value="">All kinds</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="svc-toggle"
          aria-pressed={filters.down}
          onClick={() => patch({ down: !filters.down })}
        >
          Only down
        </button>
      </div>

      {runError && (
        <div role="alert" className="notice">
          <p>{runError}</p>
        </div>
      )}

      {load.status === "error" && (
        <div role="alert" className="notice">
          <p>{load.message}</p>
          <button type="button" className="btn btn--secondary" onClick={() => refetch(false)}>
            Retry
          </button>
        </div>
      )}

      {load.status === "ready" && rows.length === 0 && (
        <div className="empty">
          {onlyDown ? (
            <>
              <h3 className="empty__title">Everything is up</h3>
              <p className="page__lede">No check is down right now.</p>
              <button type="button" className="btn btn--secondary" onClick={clearFilters}>
                Show all services
              </button>
            </>
          ) : anyFilter ? (
            <>
              <h3 className="empty__title">No services match</h3>
              <p className="page__lede">Nothing fits these filters. Loosen them to see more checks.</p>
              <button type="button" className="btn btn--secondary" onClick={clearFilters}>
                Clear filters
              </button>
            </>
          ) : (
            <>
              <h3 className="empty__title">No services yet</h3>
              <p className="page__lede">Checks are added from a device on the Map. Open a canvas, pick a device and add one.</p>
              <button type="button" className="btn btn--primary" onClick={() => navigate(`${base}/canvas`)}>
                Open canvases
              </button>
            </>
          )}
        </div>
      )}

      {(load.status === "loading" || (load.status === "ready" && rows.length > 0)) && (
        <table className="svc-table" aria-busy={load.status === "loading"}>
          <caption className="sr-only">Every check with its latest result, uptime and 24 hour history</caption>
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Device</th>
              <th scope="col">Service</th>
              <th scope="col">Target</th>
              <th scope="col">Last result</th>
              <th scope="col">Uptime 24h / 7d / 30d</th>
              <th scope="col">History</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {load.status === "loading" ? (
              Array.from({ length: SKELETON_ROWS }, (_, i) => (
                <tr key={i} className="svc-row svc-row--skeleton" aria-hidden="true">
                  <td colSpan={8}>
                    <span className="svc-skel" />
                  </td>
                </tr>
              ))
            ) : (
              rows.map((row) => <Row key={row.check_id} row={row} base={base} now={now} busy={running.has(row.check_id)} onRun={runNow} />)
            )}
          </tbody>
        </table>
      )}
      {load.status === "loading" && (
        <div role="status" className="sr-only">
          Loading services
        </div>
      )}
    </section>
  );
}

function Row({
  row,
  base,
  now,
  busy,
  onRun,
}: {
  row: ServiceRow;
  base: string;
  now: number;
  busy: boolean;
  onRun: (row: ServiceRow) => void;
}) {
  const hint = coverageHint(row);
  const target = row.port !== null ? `${row.target}:${row.port}` : row.target;
  return (
    <tr className={`svc-row svc-row--${row.state}`} data-state={row.state}>
      <td className="svc-status" data-label="Status">
        <span className={`svc-dot svc-dot--${row.state}`} aria-hidden="true" />
        <span>{STATE_LABEL[row.state]}</span>
        {!row.enabled && <span className="svc-paused">paused</span>}
      </td>
      <td className="svc-device" data-label="Device">
        <Link to={`${base}/canvas/${row.canvas_id}`} className="svc-device__name">
          {row.node_name}
        </Link>
        <span className="svc-sub" title={row.zone_name ? `${row.canvas_name} / ${row.zone_name}` : row.canvas_name}>
          {row.node_ip ?? row.canvas_name}
        </span>
      </td>
      <td className="svc-service" data-label="Service">
        <span className="svc-kind">{row.kind.toUpperCase()}</span>
        {row.port !== null && <span className="svc-sub num">:{row.port}</span>}
      </td>
      <td className="svc-target" data-label="Target">
        <span className="svc-mono" title={target}>
          {row.target}
        </span>
      </td>
      <td className="svc-last" data-label="Last result" title={row.last_detail || undefined}>
        <span className="num">{formatAgo(row.last_at, now)}</span>
        {row.last_latency_ms !== null && <span className="svc-sub num">{row.last_latency_ms.toFixed(1)} ms</span>}
      </td>
      <td className="svc-uptime" data-label="Uptime">
        <dl className="svc-uptime__grid">
          {(["h24", "d7", "d30"] as const).map((k) => (
            <div key={k}>
              <dt>{k === "h24" ? "24h" : k === "d7" ? "7d" : "30d"}</dt>
              <dd className="num">{formatPct(row.uptime[k])}</dd>
            </div>
          ))}
        </dl>
        {hint && <span className="svc-hint">{hint}</span>}
      </td>
      <td className="svc-history" data-label="History">
        <HistoryStrip history={row.history} />
      </td>
      <td className="svc-actions">
        <button
          type="button"
          className="icon-btn"
          disabled={busy}
          aria-label={`Run check now for ${row.node_name} ${row.kind}`}
          title="Run now"
          onClick={() => onRun(row)}
        >
          <PlayIcon />
        </button>
      </td>
    </tr>
  );
}
