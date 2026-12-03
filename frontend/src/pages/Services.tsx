import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ApiError, api, eventsUrl } from "../api/client";
import type { AlertBulkSwitch, Canvas, CheckKind, HistoryBucket, ServiceParams, ServiceRow, UptimeWindow } from "../api/types";
import AlertSwitch from "../alerts/AlertSwitch";
import MasterNotice from "../alerts/MasterNotice";
import { useBasePath } from "../auth/readOnly";
import { formatAgo, useNow } from "../canvas/relativeTime";
import { CloudIcon } from "../icons/nodes";
import { PlayIcon } from "../icons/nav";
import Dialog from "../models/Dialog";
import LiveIndicator from "../live/LiveIndicator";
import type { Connection } from "../live/useLiveStatus";
import "./pages.css";
import "./services.css";

const KINDS: CheckKind[] = ["icmp", "tcp", "http", "agent"];
const KIND_OPTION: Record<CheckKind, string> = { icmp: "ICMP", tcp: "TCP", http: "HTTP", agent: "Agent heartbeat" };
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
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [alertBusy, setAlertBusy] = useState<ReadonlySet<number>>(new Set());
  const [alertErrors, setAlertErrors] = useState<Record<number, string>>({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState("");
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const [group, setGroup] = useState<{ by: "zone" | "tag"; value: string; label: string; enabled: boolean } | null>(null);
  const [zoneInput, setZoneInput] = useState("");
  const [tagInput, setTagInput] = useState("");
  const selectAllRef = useRef<HTMLInputElement>(null);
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

  function patchRows(ids: ReadonlySet<number>, alert_enabled: boolean) {
    setLoad((l) =>
      l.status === "ready"
        ? { ...l, rows: l.rows.map((r) => (ids.has(r.check_id) ? { ...r, alert_enabled } : r)) }
        : l,
    );
  }

  async function toggleAlert(row: ServiceRow, next: boolean) {
    setAlertErrors((m) => ({ ...m, [row.check_id]: "" }));
    setAlertBusy((b) => new Set(b).add(row.check_id));
    patchRows(new Set([row.check_id]), next);
    try {
      await api.checks.update(row.check_id, { alert_enabled: next });
    } catch (e) {
      patchRows(new Set([row.check_id]), !next);
      setAlertErrors((m) => ({ ...m, [row.check_id]: `Could not change alerts: ${messageOf(e)}` }));
    } finally {
      setAlertBusy((b) => {
        const n = new Set(b);
        n.delete(row.check_id);
        return n;
      });
    }
  }

  async function bulk(body: AlertBulkSwitch, subject: string) {
    setBulkBusy(true);
    setBulkError(null);
    setBulkMsg("");
    try {
      const r = await api.alerts.bulk(body);
      patchRows(new Set(r.check_ids), body.enabled);
      setBulkMsg(`Alerts ${body.enabled ? "on" : "off"} for ${r.updated} ${r.updated === 1 ? "service" : "services"}${subject}`);
      return true;
    } catch (e) {
      setBulkError(`Could not change alerts: ${messageOf(e)}`);
      return false;
    } finally {
      setBulkBusy(false);
    }
  }

  async function bulkSelected(enabled: boolean) {
    await bulk({ enabled, check_ids: selectedIds }, "");
  }

  async function confirmGroup() {
    if (!group) return;
    const g = group;
    setGroup(null);
    const body: AlertBulkSwitch =
      g.by === "zone"
        ? { enabled: g.enabled, zone_id: Number(g.value) }
        : { enabled: g.enabled, tag: g.value, ...(filters.canvas && Number.isInteger(Number(filters.canvas)) ? { canvas_id: Number(filters.canvas) } : {}) };
    await bulk(body, ` in ${g.label}`);
  }

  async function testSelected() {
    setBulkBusy(true);
    setBulkError(null);
    setBulkMsg("");
    let ok = 0;
    let failed = 0;
    let none = 0;
    const testable = rows.filter((r) => selected.has(r.check_id) && !r.agent).map((r) => r.check_id);
    for (const id of testable) {
      try {
        const r = await api.checks.alertTest(id);
        if (!Array.isArray(r) || r.length === 0) none += 1;
        else if (r.every((t) => t.status === "sent")) ok += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
    const parts = [`${ok} delivered`];
    if (failed) parts.push(`${failed} with errors`);
    if (none) parts.push(`${none} with no targets`);
    setBulkMsg(`Test sent for ${testable.length} ${testable.length === 1 ? "service" : "services"}: ${parts.join(", ")}`);
    setBulkBusy(false);
  }

  function toggleSelect(id: number, on: boolean) {
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  }

  function clearFilters() {
    committedQ.current = "";
    setQInput("");
    patch({ q: "", canvas: "", kind: "", down: false });
  }

  const anyFilter = Boolean(filters.q || filters.canvas || filters.kind || filters.down);
  const onlyDown = filters.down && !filters.q && !filters.canvas && !filters.kind;
  const rows = useMemo(() => (load.status === "ready" ? load.rows : []), [load]);
  const selectedIds = useMemo(() => rows.filter((r) => selected.has(r.check_id)).map((r) => r.check_id), [rows, selected]);
  const zones = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of rows) if (r.zone_id !== null && r.zone_name) m.set(r.zone_id, r.zone_name);
    return [...m.entries()].map(([id, name]) => ({ id, name }));
  }, [rows]);
  const allSelected = rows.length > 0 && selectedIds.length === rows.length;
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selectedIds.length > 0 && !allSelected;
  }, [selectedIds.length, allSelected]);
  const tagValue = tagInput.trim();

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
                {KIND_OPTION[k]}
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

      <MasterNotice />

      {load.status === "ready" && rows.length > 0 && (
        <div className="svc-bulk">
          <div className="svc-group">
            <button
              type="button"
              className="svc-toggle"
              aria-expanded={groupOpen}
              aria-controls="svc-group-panel"
              onClick={() => setGroupOpen((o) => !o)}
            >
              Bulk by group
            </button>
            {groupOpen && (
              <div id="svc-group-panel" className="svc-group__panel" role="group" aria-label="Bulk by group">
                <div className="svc-group__row">
                  <label className="svc-field">
                    <span className="sr-only">Zone</span>
                    <select value={zoneInput} onChange={(e) => setZoneInput(e.target.value)}>
                      <option value="">{zones.length ? "Choose a zone" : "No zones in these rows"}</option>
                      {zones.map((z) => (
                        <option key={z.id} value={String(z.id)}>
                          {z.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {([true, false] as const).map((enabled) => (
                    <button
                      key={String(enabled)}
                      type="button"
                      className="svc-toggle"
                      disabled={!zoneInput || bulkBusy}
                      onClick={() =>
                        setGroup({ by: "zone", value: zoneInput, label: `zone ${zones.find((z) => String(z.id) === zoneInput)?.name ?? ""}`, enabled })
                      }
                    >
                      {enabled ? "Alerts on for zone..." : "Alerts off for zone..."}
                    </button>
                  ))}
                </div>
                <div className="svc-group__row">
                  <label className="svc-field">
                    <span className="sr-only">Tag</span>
                    <input value={tagInput} placeholder="Tag name" autoComplete="off" onChange={(e) => setTagInput(e.target.value)} />
                  </label>
                  {([true, false] as const).map((enabled) => (
                    <button
                      key={String(enabled)}
                      type="button"
                      className="svc-toggle"
                      disabled={!tagValue || bulkBusy}
                      onClick={() => setGroup({ by: "tag", value: tagValue, label: `tag ${tagValue}`, enabled })}
                    >
                      {enabled ? "Alerts on for tag..." : "Alerts off for tag..."}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {selectedIds.length > 0 && (
            <div className="svc-bar-sel" role="group" aria-label="Selected services">
              <span className="num">{selectedIds.length} selected</span>
              <button type="button" className="svc-toggle" disabled={bulkBusy} onClick={() => bulkSelected(true)}>
                Alerts on
              </button>
              <button type="button" className="svc-toggle" disabled={bulkBusy} onClick={() => bulkSelected(false)}>
                Alerts off
              </button>
              <button type="button" className="svc-toggle" disabled={bulkBusy} onClick={testSelected}>
                Send test
              </button>
              <button type="button" className="svc-toggle" disabled={bulkBusy} onClick={() => setSelected(new Set())}>
                Clear
              </button>
            </div>
          )}
        </div>
      )}
      <div role="status" aria-live="polite" className={bulkMsg ? "svc-live" : "sr-only"}>
        {bulkMsg}
      </div>
      {bulkError && (
        <div role="alert" className="notice">
          <p>{bulkError}</p>
        </div>
      )}
      {group && (
        <Dialog title={`Alerts ${group.enabled ? "on" : "off"} for ${group.label}`} onClose={() => setGroup(null)}>
          <p className="page__lede">
            Turn alerts {group.enabled ? "on" : "off"} for every check in {group.label}
            {group.by === "tag" && filters.canvas ? " on the selected canvas" : ""}?
          </p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setGroup(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={confirmGroup}>
              Turn alerts {group.enabled ? "on" : "off"}
            </button>
          </div>
        </Dialog>
      )}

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
        <div className="svc-scroll">
        <table className="svc-table" aria-busy={load.status === "loading"}>
          <caption className="sr-only">Every check with its latest result, uptime and 24 hour history</caption>
          <thead>
            <tr>
              <th scope="col" className="svc-check">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  aria-label="Select all services"
                  checked={allSelected}
                  disabled={load.status !== "ready"}
                  onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.check_id)) : new Set())}
                />
              </th>
              <th scope="col">Status</th>
              <th scope="col">Device</th>
              <th scope="col">Service</th>
              <th scope="col">Target</th>
              <th scope="col">Last result</th>
              <th scope="col">Uptime 24h / 7d / 30d</th>
              <th scope="col">History</th>
              <th scope="col">Alert</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {load.status === "loading" ? (
              Array.from({ length: SKELETON_ROWS }, (_, i) => (
                <tr key={i} className="svc-row svc-row--skeleton" aria-hidden="true">
                  <td colSpan={10}>
                    <span className="svc-skel" />
                  </td>
                </tr>
              ))
            ) : (
              rows.map((row) => (
                <Row
                  key={row.check_id}
                  row={row}
                  base={base}
                  now={now}
                  busy={running.has(row.check_id)}
                  onRun={runNow}
                  selected={selected.has(row.check_id)}
                  onSelect={toggleSelect}
                  alertBusy={alertBusy.has(row.check_id)}
                  alertError={alertErrors[row.check_id]}
                  onAlert={toggleAlert}
                />
              ))
            )}
          </tbody>
        </table>
        </div>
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
  selected,
  onSelect,
  alertBusy,
  alertError,
  onAlert,
}: {
  row: ServiceRow;
  base: string;
  now: number;
  busy: boolean;
  onRun: (row: ServiceRow) => void;
  selected: boolean;
  onSelect: (id: number, on: boolean) => void;
  alertBusy: boolean;
  alertError?: string;
  onAlert: (row: ServiceRow, next: boolean) => void;
}) {
  const hint = coverageHint(row);
  const target = row.port !== null ? `${row.target}:${row.port}` : row.target;
  return (
    <tr className={`svc-row svc-row--${row.state}`} data-state={row.state} aria-selected={selected || undefined}>
      <td className="svc-check">
        <input
          type="checkbox"
          checked={selected}
          aria-label={`Select ${row.node_name} ${row.kind}`}
          onChange={(e) => onSelect(row.check_id, e.target.checked)}
        />
      </td>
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
        <span className="svc-kind">
          {row.agent && <CloudIcon className="svc-kind__icon" width={14} height={14} />}
          {row.kind.toUpperCase()}
        </span>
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
      <td className="svc-alert" data-label="Alert">
        <AlertSwitch
          size="small"
          checked={row.alert_enabled}
          busy={alertBusy}
          label={`Alerts for ${row.node_name} ${row.kind}`}
          onChange={(next) => onAlert(row, next)}
        />
        {alertError && (
          <span role="alert" className="svc-alert__err">
            {alertError}
          </span>
        )}
      </td>
      <td className="svc-actions">
        <button
          type="button"
          className="icon-btn"
          disabled={busy || row.agent}
          aria-label={`Run check now for ${row.node_name} ${row.kind}`}
          title={row.agent ? "Set by agent reports" : "Run now"}
          onClick={() => onRun(row)}
        >
          <PlayIcon />
        </button>
      </td>
    </tr>
  );
}
