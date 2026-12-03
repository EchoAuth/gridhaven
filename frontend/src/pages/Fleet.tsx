import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type {
  AgentRelease,
  FleetListParams,
  FleetOut,
  FleetRow,
  FleetStatus,
} from "../api/types";
import { formatPct, formatUptime } from "../agents/format";
import MetricSpark from "../agents/MetricSpark";
import { useBasePath } from "../auth/readOnly";
import { formatAgo, useNow } from "../canvas/relativeTime";
import "./pages.css";
import "./fleet.css";

const REFRESH_MS = 30_000;
const SKELETON_ROWS = 6;
const DASH = "—";

type RowStatus = "offline" | "degraded" | "warn" | "ok" | "unknown";
const STATUS_RANK: Record<RowStatus, number> = {
  offline: 0,
  degraded: 1,
  warn: 2,
  ok: 3,
  unknown: 4,
};
const STATUS_LABEL: Record<RowStatus, string> = {
  offline: "Offline",
  degraded: "Degraded",
  warn: "Needs a look",
  ok: "OK",
  unknown: "Unknown",
};
const STATUS_OPTIONS: { value: FleetStatus; label: string }[] = [
  { value: "online", label: "Online" },
  { value: "offline", label: "Offline" },
  { value: "ok", label: "OK" },
  { value: "warn", label: "Needs a look" },
  { value: "degraded", label: "Degraded" },
  { value: "unknown", label: "Unknown" },
];
const STATUS_VALUES = STATUS_OPTIONS.map((o) => o.value as string);

type SortKey =
  | "name"
  | "status"
  | "last_seen"
  | "load1"
  | "cpu_pct"
  | "mem_pct"
  | "disk_pct"
  | "uptime_s"
  | "containers"
  | "updates"
  | "cert_days_min"
  | "version";
type Dir = "asc" | "desc";
type Group = "" | "zone" | "tag";

const rowStatus = (r: FleetRow): RowStatus => (r.online ? r.health : "offline");

const seen = (r: FleetRow) => {
  const t = r.last_seen_at ? Date.parse(r.last_seen_at) : NaN;
  return Number.isNaN(t) ? null : t;
};

const VALUE: Record<SortKey, (r: FleetRow) => number | string | null> = {
  name: (r) => r.name.toLowerCase(),
  status: (r) => STATUS_RANK[rowStatus(r)],
  last_seen: seen,
  load1: (r) => r.load1,
  cpu_pct: (r) => r.cpu_pct,
  mem_pct: (r) => r.mem_pct,
  disk_pct: (r) => r.disk_pct,
  uptime_s: (r) => r.uptime_s,
  containers: (r) => r.containers_total,
  updates: (r) => r.updates_pending,
  cert_days_min: (r) => r.cert_days_min,
  version: (r) => r.version,
};
const SORT_KEYS = Object.keys(VALUE) as SortKey[];
const NUMERIC_FIRST_DESC: SortKey[] = [
  "last_seen",
  "load1",
  "cpu_pct",
  "mem_pct",
  "disk_pct",
  "uptime_s",
  "updates",
];

function compare(
  a: number | string | null,
  b: number | string | null,
  dir: Dir,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1; // nulls last, whatever the direction
  if (b === null) return -1;
  const c =
    typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b));
  return dir === "asc" ? c : -c;
}

function sortRows(rows: FleetRow[], sort: SortKey | "", dir: Dir): FleetRow[] {
  const key: SortKey = sort || "status";
  const byName = (a: FleetRow, b: FleetRow) => a.name.localeCompare(b.name);
  return [...rows].sort(
    (a, b) => compare(VALUE[key](a), VALUE[key](b), dir) || byName(a, b),
  );
}

const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

const pct = (v: number | null) =>
  v === null ? DASH : formatPct(v).slice(0, -1);

function StatusBadge({ status }: { status: RowStatus }) {
  return (
    <span className={`fl-badge fl-badge--${status}`}>
      <span className="fl-badge__shape" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

function CertDays({ days }: { days: number | null }) {
  if (days === null) return <>{DASH}</>;
  const level = days <= 3 ? "danger" : days <= 14 ? "warn" : "";
  return (
    <span className={level ? `fl-cert fl-cert--${level}` : undefined}>
      {days} d
      {level === "danger" && (
        <span className="sr-only"> (expires very soon)</span>
      )}
      {level === "warn" && <span className="sr-only"> (expires soon)</span>}
    </span>
  );
}

type Column = { key: SortKey; label: string; num?: boolean; sticky?: boolean };
const COLUMNS: Column[] = [
  { key: "name", label: "Name", sticky: true },
  { key: "status", label: "Status" },
  { key: "last_seen", label: "Last seen" },
  { key: "load1", label: "Load", num: true },
  { key: "cpu_pct", label: "CPU %", num: true },
  { key: "mem_pct", label: "RAM %", num: true },
  { key: "disk_pct", label: "Disk %", num: true },
  { key: "uptime_s", label: "Uptime", num: true },
  { key: "containers", label: "Containers", num: true },
  { key: "updates", label: "Updates", num: true },
  { key: "cert_days_min", label: "Cert days", num: true },
  { key: "version", label: "Version" },
];
const COL_COUNT = COLUMNS.length + 2;

type Fetched = { key: string; out: FleetOut; at: string };

function useFleetParams() {
  const [sp, setSp] = useSearchParams();
  const zoneNum = Number(sp.get("zone"));
  const zone = sp.get("zone") && Number.isInteger(zoneNum) ? zoneNum : null;
  const tag = sp.get("tag") ?? "";
  const statusRaw = sp.get("status") ?? "";
  const status: FleetStatus | "" = STATUS_VALUES.includes(statusRaw)
    ? (statusRaw as FleetStatus)
    : "";
  const problems = sp.get("problems") === "1";
  const updates = sp.get("updates") === "1";
  const outdated = sp.get("outdated") === "1";
  const sortRaw = sp.get("sort") ?? "";
  const sort: SortKey | "" = (SORT_KEYS as string[]).includes(sortRaw)
    ? (sortRaw as SortKey)
    : "";
  const dir: Dir = sp.get("dir") === "desc" ? "desc" : "asc";
  const groupRaw = sp.get("group");
  const group: Group =
    groupRaw === "zone" || groupRaw === "tag" ? groupRaw : "";

  const patch = useCallback(
    (next: Record<string, string | null>) => {
      setSp(
        (prev) => {
          const out = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(next)) {
            if (v) out.set(k, v);
            else out.delete(k);
          }
          return out;
        },
        { replace: true },
      );
    },
    [setSp],
  );
  return {
    zone,
    tag,
    status,
    problems,
    updates,
    outdated,
    sort,
    dir,
    group,
    patch,
  };
}

export default function Fleet() {
  const base = useBasePath();
  const navigate = useNavigate();
  const f = useFleetParams();
  const { zone, tag, status, problems, patch } = f;
  const now = useNow(1000);

  const [version, setVersion] = useState(0);
  const [good, setGood] = useState<Fetched | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(
    null,
  );
  const [zones, setZones] = useState<Map<number, string>>(() => new Map());
  const [tags, setTags] = useState<Set<string>>(() => new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [release, setRelease] = useState<AgentRelease | null>(null);

  const params = useMemo(() => {
    const p: FleetListParams = {};
    if (zone !== null) p.zone_id = zone;
    if (tag) p.tag = tag;
    if (status) p.status = status;
    if (problems) p.problems = true;
    return p;
  }, [zone, tag, status, problems]);
  const key = JSON.stringify(params);
  const paramsRef = useRef(params);
  useEffect(() => {
    paramsRef.current = params;
  }, [params]);

  useEffect(() => {
    let live = true;
    const run = () => {
      setRefreshing(true);
      Promise.resolve(api.fleet.list(paramsRef.current))
        .then((out) => {
          if (!live) return;
          const rows = Array.isArray(out?.rows) ? out.rows : [];
          setGood({
            key,
            out: { counters: out.counters, rows },
            at: new Date().toISOString(),
          });
          setFailed(null);
          // Option lists only ever grow, so a narrowed view keeps its siblings selectable.
          setZones((prev) => {
            const next = new Map(prev);
            for (const r of rows)
              if (r.zone_id !== null && r.zone_name)
                next.set(r.zone_id, r.zone_name);
            return next;
          });
          setTags((prev) => new Set([...prev, ...rows.flatMap((r) => r.tags)]));
        })
        .catch(
          (e: unknown) => live && setFailed({ key, message: messageOf(e) }),
        )
        .finally(() => live && setRefreshing(false));
    };
    run();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") run();
    }, REFRESH_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [key, version]);

  useEffect(() => {
    let live = true;
    Promise.resolve(api.agentRelease())
      .then((r) => live && setRelease(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [version]);

  const refetch = useCallback(() => setVersion((v) => v + 1), []);

  const current = good && good.key === key;
  const hardError = failed && failed.key === key && !current;
  const staleNote = failed && failed.key === key && !!good;
  const loading = !good && !hardError;
  const out = good?.out ?? null;

  const rows = useMemo(() => {
    if (!out) return [];
    let list = out.rows;
    if (f.updates) list = list.filter((r) => r.updates_pending > 0);
    if (f.outdated) list = list.filter((r) => r.outdated);
    return sortRows(list, f.sort, f.dir);
  }, [out, f.updates, f.outdated, f.sort, f.dir]);

  const groups = useMemo(() => {
    if (!f.group) return null;
    const m = new Map<string, FleetRow[]>();
    for (const r of rows) {
      const g =
        f.group === "zone"
          ? (r.zone_name ?? "No zone")
          : (r.tags[0] ?? "Untagged");
      m.set(g, [...(m.get(g) ?? []), r]);
    }
    const last = f.group === "zone" ? "No zone" : "Untagged";
    return [...m.entries()].sort(([a], [b]) =>
      a === last ? 1 : b === last ? -1 : a.localeCompare(b),
    );
  }, [rows, f.group]);

  const anyFilter =
    zone !== null || !!tag || !!status || problems || f.updates || f.outdated;
  const clear = () =>
    patch({
      zone: null,
      tag: null,
      status: null,
      problems: null,
      updates: null,
      outdated: null,
    });

  const counterFilter = {
    total: !status && !problems && !f.updates && !f.outdated,
    online: status === "online" && !problems && !f.updates && !f.outdated,
    offline: status === "offline" && !problems && !f.updates && !f.outdated,
    problems: problems && !status && !f.updates && !f.outdated,
    updates: f.updates && !status && !problems && !f.outdated,
    outdated: f.outdated && !status && !problems && !f.updates,
  };
  const counters = out?.counters;
  const COUNTERS: {
    id: keyof typeof counterFilter;
    label: string;
    value: number | undefined;
    apply: Record<string, string | null>;
  }[] = [
    {
      id: "total",
      label: "Total",
      value: counters?.total,
      apply: { status: null, problems: null, updates: null, outdated: null },
    },
    {
      id: "online",
      label: "Online",
      value: counters?.online,
      apply: {
        status: "online",
        problems: null,
        updates: null,
        outdated: null,
      },
    },
    {
      id: "offline",
      label: "Offline",
      value: counters?.offline,
      apply: {
        status: "offline",
        problems: null,
        updates: null,
        outdated: null,
      },
    },
    {
      id: "problems",
      label: "Problems",
      value: counters?.problems,
      apply: { status: null, problems: "1", updates: null, outdated: null },
    },
    {
      id: "updates",
      label: "Need updates",
      value: counters?.need_updates,
      apply: { status: null, problems: null, updates: "1", outdated: null },
    },
    {
      id: "outdated",
      label: "Outdated agents",
      value: counters?.outdated ?? 0,
      apply: { status: null, problems: null, updates: null, outdated: "1" },
    },
  ];

  function onSort(k: SortKey) {
    const active = f.sort || "status";
    if (active === k) patch({ sort: k, dir: f.dir === "asc" ? "desc" : "asc" });
    else
      patch({ sort: k, dir: NUMERIC_FIRST_DESC.includes(k) ? "desc" : "asc" });
  }

  const noAgents =
    current && out !== null && out.counters.total === 0 && !anyFilter;
  const filteredEmpty =
    current && out !== null && rows.length === 0 && !noAgents;

  function open(r: FleetRow) {
    if (r.canvas_id === null || r.node_id === null) return;
    navigate(`${base}/canvas/${r.canvas_id}?node=${r.node_id}`);
  }

  const latest = release?.latest_version ?? null;

  function renderRow(r: FleetRow) {
    const st = rowStatus(r);
    const clickable = r.canvas_id !== null && r.node_id !== null;
    const titleParts: string[] = [];
    if (r.problems.length) titleParts.push(r.problems.join("; "));
    if (!clickable)
      titleParts.push("Not placed on a canvas, so there is no node to open");
    return (
      <tr
        key={r.id}
        className={`fl-row${clickable ? " fl-row--link" : ""}${r.problems.length ? " fl-row--problem" : ""}`}
        title={titleParts.join(". ") || undefined}
        tabIndex={clickable ? 0 : undefined}
        onClick={clickable ? () => open(r) : undefined}
        onKeyDown={
          clickable
            ? (e) => {
                if (e.key === "Enter" && e.target === e.currentTarget) open(r);
              }
            : undefined
        }
      >
        <th scope="row" className="fl-name">
          <span className="fl-name__main">{r.name}</span>
          {r.hostname && <span className="fl-name__host">{r.hostname}</span>}
        </th>
        <td>
          <StatusBadge status={st} />
        </td>
        <td className="fl-muted">{formatAgo(r.last_seen_at, now)}</td>
        <td className="fl-num">
          {r.load1 === null ? DASH : r.load1.toFixed(2)}
        </td>
        <td className="fl-num">{pct(r.cpu_pct)}</td>
        <td className="fl-num">{pct(r.mem_pct)}</td>
        <td className="fl-num">{pct(r.disk_pct)}</td>
        <td className="fl-num">
          {r.uptime_s === null ? DASH : formatUptime(r.uptime_s)}
        </td>
        <td className="fl-num">
          {r.containers_total === null
            ? DASH
            : `${r.containers_up ?? 0}/${r.containers_total}`}
        </td>
        <td className="fl-num">
          {r.updates_pending}
          {r.updates_security > 0 && (
            <span className="fl-sec" title={`${r.updates_security} security`}>
              {r.updates_security}s<span className="sr-only"> security</span>
            </span>
          )}
        </td>
        <td className="fl-num">
          <CertDays days={r.cert_days_min} />
        </td>
        <td className="fl-muted">
          <span className="fl-version">
            <span className="fl-version__num">{r.version ?? DASH}</span>
            {r.outdated && (
              <span
                className="fl-outdated"
                title={
                  latest
                    ? `Latest is ${latest}`
                    : "A newer agent version is available"
                }
              >
                Outdated
              </span>
            )}
          </span>
        </td>
        <td className="fl-spark">
          <MetricSpark label="CPU" values={r.spark.cpu} />
        </td>
        <td className="fl-spark">
          <MetricSpark label="RAM" values={r.spark.mem} />
        </td>
      </tr>
    );
  }

  const ariaSort = (k: SortKey) => {
    const active = f.sort || "status";
    return active === k
      ? f.dir === "asc"
        ? "ascending"
        : "descending"
      : undefined;
  };

  const showTable = out !== null && !noAgents && !filteredEmpty;

  return (
    <section className="fleet" aria-labelledby="fleet-title">
      <header className="fleet__head">
        <h2 id="fleet-title">Fleet</h2>
        <span className="fleet__updated" aria-live="off">
          {good ? `updated ${formatAgo(good.at, now)}` : ""}
        </span>
        {staleNote && (
          <span className="fleet__stale" role="status">
            Last refresh failed
          </span>
        )}
        <button
          type="button"
          className="btn btn--secondary fleet__refresh"
          onClick={refetch}
          disabled={refreshing}
        >
          Refresh
        </button>
      </header>

      {loading ? (
        <>
          <div className="fl-counters" aria-hidden="true">
            {COUNTERS.map((c) => (
              <span key={c.id} className="fl-skel fl-skel--counter" />
            ))}
          </div>
          <div className="fl-skeletons" aria-hidden="true">
            {Array.from({ length: SKELETON_ROWS }, (_, i) => (
              <span key={i} className="fl-skel" />
            ))}
          </div>
          <div role="status" className="sr-only">
            Loading fleet
          </div>
        </>
      ) : hardError ? (
        <div role="alert" className="notice">
          <p>{failed.message}</p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={refetch}
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="fl-counters" role="group" aria-label="Fleet counters">
            {COUNTERS.map((c) => (
              <button
                key={c.id}
                type="button"
                className="fl-counter"
                aria-pressed={counterFilter[c.id]}
                onClick={() => patch(c.apply)}
              >
                <span className="fl-counter__label">{c.label}</span>
                <span className="fl-counter__value">{c.value ?? DASH}</span>
              </button>
            ))}
          </div>

          <div className="fl-filters" role="group" aria-label="Filter agents">
            <label className="fl-field">
              <span className="sr-only">Zone</span>
              <select
                value={zone === null ? "" : String(zone)}
                onChange={(e) => patch({ zone: e.target.value })}
              >
                <option value="">All zones</option>
                {[...zones.entries()]
                  .sort(([, a], [, b]) => a.localeCompare(b))
                  .map(([id, name]) => (
                    <option key={id} value={String(id)}>
                      {name}
                    </option>
                  ))}
                {zone !== null && !zones.has(zone) && (
                  <option value={String(zone)}>Zone {zone}</option>
                )}
              </select>
            </label>
            <label className="fl-field">
              <span className="sr-only">Tag</span>
              <select
                value={tag}
                onChange={(e) => patch({ tag: e.target.value })}
              >
                <option value="">All tags</option>
                {[...tags].sort().map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
                {tag && !tags.has(tag) && <option value={tag}>{tag}</option>}
              </select>
            </label>
            <label className="fl-field">
              <span className="sr-only">Status</span>
              <select
                value={status}
                onChange={(e) => patch({ status: e.target.value })}
              >
                <option value="">All statuses</option>
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              role="switch"
              aria-checked={problems}
              className="fl-switch"
              onClick={() => patch({ problems: problems ? null : "1" })}
            >
              <span className="fl-switch__track" aria-hidden="true">
                <span className="fl-switch__thumb" />
              </span>
              Only problems
            </button>
            <label className="fl-field fl-field--group">
              <span className="fl-field__label">Group by</span>
              <select
                value={f.group}
                onChange={(e) => patch({ group: e.target.value })}
              >
                <option value="">None</option>
                <option value="zone">Zone</option>
                <option value="tag">Tag</option>
              </select>
            </label>
            {anyFilter && (
              <button type="button" className="fl-clear" onClick={clear}>
                Clear filters
              </button>
            )}
          </div>

          {noAgents && (
            <div className="empty">
              <h3 className="empty__title">No agents yet</h3>
              <p className="page__lede">
                Agents report CPU, memory, disk and container state from each
                host. Add one to see it here.
              </p>
              <Link className="btn btn--primary" to="/settings#agents">
                Add agent
              </Link>
            </div>
          )}

          {filteredEmpty && (
            <div className="empty">
              <h3 className="empty__title">No agents match these filters</h3>
              <p className="page__lede">
                Widen the zone, tag or status, or drop the problems switch.
              </p>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={clear}
              >
                Clear filters
              </button>
            </div>
          )}

          {showTable && (
            <div
              className="fl-scroll"
              tabIndex={0}
              role="region"
              aria-label="Agents table"
            >
              <table className="fl-table">
                <thead>
                  <tr>
                    {COLUMNS.map((c) => (
                      <th
                        key={c.key}
                        scope="col"
                        aria-sort={ariaSort(c.key)}
                        className={
                          `${c.num ? "fl-num" : ""}${c.sticky ? " fl-name" : ""}`.trim() ||
                          undefined
                        }
                      >
                        <button
                          type="button"
                          className="fl-sort"
                          onClick={() => onSort(c.key)}
                        >
                          {c.label}
                          <span className="fl-sort__mark" aria-hidden="true">
                            {ariaSort(c.key) === "ascending"
                              ? "▲"
                              : ariaSort(c.key) === "descending"
                                ? "▼"
                                : ""}
                          </span>
                        </button>
                      </th>
                    ))}
                    <th scope="col" className="fl-spark-h">
                      CPU 24 h
                    </th>
                    <th scope="col" className="fl-spark-h">
                      RAM 24 h
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {groups
                    ? groups.map(([name, list]) => (
                        <Fragment key={name}>
                          <tr className="fl-group">
                            <th scope="colgroup" colSpan={COL_COUNT}>
                              <span className="fl-group__name">{name}</span>
                              <span className="fl-group__count">
                                {list.filter((r) => r.online).length} online /{" "}
                                {list.length}
                              </span>
                            </th>
                          </tr>
                          {list.map(renderRow)}
                        </Fragment>
                      ))
                    : rows.map(renderRow)}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
