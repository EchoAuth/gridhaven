import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type { AgentListParams, AgentOverview, Canvas, HealthDeviceGroup, HealthItem, HealthKind, HealthParams, HealthState } from "../api/types";
import { useBasePath } from "../auth/readOnly";
import { formatAgo, useNow } from "../canvas/relativeTime";
import { formatPct, maxDiskPct } from "../agents/format";
import { CloudIcon, nodeIcons } from "../icons/nodes";
import Dialog from "../models/Dialog";
import { sourceLabel } from "../ops/opsFormat";
import HealthItemForm, { KINDS, KIND_LABEL } from "./HealthItemForm";
import "./pages.css";
import "./health.css";

const SKELETON_ROWS = 5;

type AgentLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; agents: AgentOverview[] };

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; groups: HealthDeviceGroup[] };

export const STATE_LABEL: Record<HealthState, string> = {
  ok: "OK",
  warn: "Needs a look",
  degraded: "Degraded",
  unknown: "Unknown",
};
const STATE_ORDER: HealthState[] = ["ok", "warn", "degraded", "unknown"];

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

function daysFrom(iso: unknown, now: number): number | null {
  if (typeof iso !== "string") return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.round((t - now) / 86_400_000);
}

function agoDays(iso: unknown, now: number): string | null {
  const d = daysFrom(iso, now);
  return d === null ? null : `${Math.max(0, -d)} d ago`;
}

/** The one-line key value shown for an item. */
export function keyValue(item: HealthItem, now: number): string {
  const d = item.data;
  switch (item.kind) {
    case "cert": {
      const days = daysFrom(d.expires_at, now);
      if (days === null) return d.error ? String(d.error) : "expiry unknown";
      return days >= 0 ? `expires in ${days} d` : `expired ${-days} d ago`;
    }
    case "pool": {
      const scrub = agoDays(d.last_scrub_at, now);
      return `${String(d.used_pct)}% used${scrub ? `, scrub ${scrub}` : ""}`;
    }
    case "psu":
      return `${String(d.status)}${d.watts != null ? `, ${String(d.watts)} W` : ""}`;
    case "sensor":
      return `${String(d.value)} ${String(d.unit ?? "")}`.trim();
    case "disk": {
      const parts = [`SMART ${String(d.smart)}`];
      if (d.wear_pct != null) parts.push(`wear ${String(d.wear_pct)}%`);
      if (d.reallocated != null) parts.push(`${String(d.reallocated)} reallocated`);
      if (d.temp_c != null) parts.push(`${String(d.temp_c)} C`);
      return parts.join(", ");
    }
    case "unit":
      return `${String(d.active)} (${String(d.sub)})`;
    case "container":
      return `${String(d.health)}${d.status ? `, ${String(d.status)}` : ""}`;
  }
}

function StateBadge({ state }: { state: HealthState }) {
  return (
    <span className={`hl-badge hl-badge--${state}`}>
      <span className="hl-badge__shape" aria-hidden="true" />
      {STATE_LABEL[state]}
    </span>
  );
}

function useFilters() {
  const [params, setParams] = useSearchParams();
  const patch = useCallback(
    (next: { problems?: boolean; canvas?: string; kind?: string }) => {
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          if (next.problems !== undefined) {
            if (next.problems) out.set("problems", "1");
            else out.delete("problems");
          }
          for (const key of ["canvas", "kind"] as const) {
            const v = next[key];
            if (v === undefined) continue;
            if (v) out.set(key, v);
            else out.delete(key);
          }
          return out;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return {
    problems: params.get("problems") === "1",
    canvas: params.get("canvas") ?? "",
    kind: params.get("kind") ?? "",
    patch,
  };
}

export default function Health() {
  const base = useBasePath();
  const { problems, canvas, kind, patch } = useFilters();
  const [canvases, setCanvases] = useState<Canvas[]>([]);
  const [form, setForm] = useState<{ item: HealthItem | null; nodeName?: string } | null>(null);
  const [removing, setRemoving] = useState<{ item: HealthItem; device: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const now = useNow(30_000);

  const [version, setVersion] = useState(0);
  const refetch = useCallback(() => setVersion((v) => v + 1), []);
  const requestKey = `${canvas}|${problems}|${version}`;
  const [result, setResult] = useState<{ key: string; groups?: HealthDeviceGroup[]; error?: string } | null>(null);

  useEffect(() => {
    let live = true;
    const p: Pick<HealthParams, "canvas_id" | "problems"> = {};
    const canvasId = Number(canvas);
    if (canvas && Number.isInteger(canvasId)) p.canvas_id = canvasId;
    if (problems) p.problems = true;
    Promise.resolve(api.health.summary(p))
      .then((groups) => live && setResult({ key: requestKey, groups: Array.isArray(groups) ? groups : [] }))
      .catch((e: unknown) => live && setResult({ key: requestKey, error: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [canvas, problems, requestKey]);

  // Loading is derived: the stored result belongs to an older request.
  const load = useMemo<Load>(
    () =>
      !result || result.key !== requestKey
        ? { status: "loading" }
        : result.groups
          ? { status: "ready", groups: result.groups }
          : { status: "error", message: result.error ?? "Request failed" },
    [result, requestKey],
  );

  const [agentResult, setAgentResult] = useState<{ key: string; agents?: AgentOverview[]; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    const p: AgentListParams = {};
    const canvasId = Number(canvas);
    if (canvas && Number.isInteger(canvasId)) p.canvas_id = canvasId;
    if (problems) p.problems = true;
    Promise.resolve(api.agents.list(p))
      .then((agents) => live && setAgentResult({ key: requestKey, agents: Array.isArray(agents) ? agents : [] }))
      .catch((e: unknown) => live && setAgentResult({ key: requestKey, error: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [canvas, problems, requestKey]);

  const agentLoad = useMemo<AgentLoad>(
    () =>
      !agentResult || agentResult.key !== requestKey
        ? { status: "loading" }
        : agentResult.agents
          ? { status: "ready", agents: agentResult.agents }
          : { status: "error", message: agentResult.error ?? "Request failed" },
    [agentResult, requestKey],
  );
  const agents = useMemo(() => (agentLoad.status === "ready" ? agentLoad.agents : []), [agentLoad]);

  useEffect(() => {
    let live = true;
    Promise.resolve(api.canvases.list())
      .then((list) => live && setCanvases(Array.isArray(list) ? list : []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const kindFilter = (KINDS as string[]).includes(kind) ? (kind as HealthKind) : "";

  // The kind filter is applied here: the summary endpoint has no kind parameter.
  const groups = useMemo(() => {
    if (load.status !== "ready") return [];
    if (!kindFilter) return load.groups;
    return load.groups
      .map((g) => ({ ...g, items: g.items.filter((i) => i.kind === kindFilter) }))
      .filter((g) => g.items.length > 0);
  }, [load, kindFilter]);

  const counts = useMemo(() => {
    const c: Record<HealthState, number> = { ok: 0, warn: 0, degraded: 0, unknown: 0 };
    for (const g of groups) for (const i of g.items) c[i.state] += 1;
    for (const a of agents) c[a.health] += 1;
    return c;
  }, [groups, agents]);

  async function confirmRemove() {
    if (!removing) return;
    try {
      await api.health.remove(removing.item.id);
      setRemoving(null);
      refetch();
    } catch (e) {
      setRemoving(null);
      setActionError(`Could not delete ${removing.item.name}: ${messageOf(e)}`);
    }
  }

  const defaultCanvasId = canvas && Number.isInteger(Number(canvas)) ? Number(canvas) : undefined;

  return (
    <section className="health" aria-labelledby="health-title">
      <header className="health__head">
        <h2 id="health-title">Health</h2>
        {load.status === "ready" && (
          <ul className="health__counts" aria-label="Item counts by state">
            {STATE_ORDER.map((s) => (
              <li key={s} className={`health__count health__count--${s}`}>
                <span className="num">{counts[s]}</span> {STATE_LABEL[s].toLowerCase()}
              </li>
            ))}
          </ul>
        )}
      </header>

      <div className="hl-filters" role="group" aria-label="Filter health items">
        <button type="button" className="hl-toggle" aria-pressed={problems} onClick={() => patch({ problems: !problems })}>
          Problems only
        </button>
        <label className="hl-field">
          <span className="sr-only">Canvas</span>
          <select value={canvas} onChange={(e) => patch({ canvas: e.target.value })}>
            <option value="">All canvases</option>
            {canvases.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="hl-field">
          <span className="sr-only">Kind</span>
          <select value={kindFilter} onChange={(e) => patch({ kind: e.target.value })}>
            <option value="">All kinds</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn--primary hl-add" onClick={() => setForm({ item: null })}>
          Add item
        </button>
      </div>

      {actionError && (
        <div role="alert" className="notice">
          <p>{actionError}</p>
        </div>
      )}

      {load.status === "error" && (
        <div role="alert" className="notice">
          <p>{load.message}</p>
          <button type="button" className="btn btn--secondary" onClick={refetch}>
            Retry
          </button>
        </div>
      )}

      {load.status === "loading" && (
        <div className="hl-skeletons" aria-hidden="true">
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <span key={i} className="hl-skel" />
          ))}
        </div>
      )}
      {load.status === "loading" && (
        <div role="status" className="sr-only">
          Loading health items
        </div>
      )}

      {load.status === "ready" && groups.length === 0 && agentLoad.status === "ready" && agents.length === 0 && (
        <div className="empty">
          {problems ? (
            <>
              <h3 className="empty__title">Nothing needs a look</h3>
              <p className="page__lede">Every item is reporting healthy values right now.</p>
              <button type="button" className="btn btn--secondary" onClick={() => patch({ problems: false })}>
                Show all items
              </button>
            </>
          ) : (
            <>
              <h3 className="empty__title">No health items yet</h3>
              <p className="page__lede">
                Plugins and HTTPS checks report certificates, pools, disks and sensors here. You can also add an item by hand.
              </p>
              <button type="button" className="btn btn--primary" onClick={() => setForm({ item: null })}>
                Add item
              </button>
            </>
          )}
        </div>
      )}

      <RemoteHosts load={agentLoad} base={base} now={now} onRetry={refetch} />

      {groups.map((g) => {
        const Icon = nodeIcons[g.node_type];
        const titleId = `hl-dev-${g.node_id}`;
        return (
          <section key={g.node_id} className="hl-device" aria-labelledby={titleId}>
            <header className="hl-device__head">
              {Icon && <Icon className="hl-device__icon" aria-hidden="true" />}
              <h3 id={titleId} className="hl-device__name">
                <Link to={`${base}/canvas/${g.canvas_id}`}>{g.node_name}</Link>
              </h3>
              <span className="hl-device__canvas">{g.canvas_name}</span>
              <StateBadge state={g.state} />
            </header>
            <table className="hl-table">
              <caption className="sr-only">Health items on {g.node_name}</caption>
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Name</th>
                  <th scope="col">Value</th>
                  <th scope="col">State</th>
                  <th scope="col">Source</th>
                  <th scope="col">Observed</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {g.items.map((item) => (
                  <tr key={item.id} className={`hl-row hl-row--${item.state}`}>
                    <td className="hl-kind" data-label="Kind">
                      {KIND_LABEL[item.kind]}
                    </td>
                    <td className="hl-name" data-label="Name">
                      {item.name}
                    </td>
                    <td className="hl-value num" data-label="Value" title={item.detail || undefined}>
                      {keyValue(item, now)}
                    </td>
                    <td className="hl-state" data-label="State">
                      <StateBadge state={item.state} />
                    </td>
                    <td className="hl-source" data-label="Source">
                      <span className="hl-chip">{sourceLabel(item.source)}</span>
                    </td>
                    <td className="hl-observed num" data-label="Observed">
                      {item.observed_at ? formatAgo(item.observed_at, now) : "never"}
                    </td>
                    <td className="hl-actions">
                      <button
                        type="button"
                        className="btn btn--secondary hl-act"
                        aria-label={`Edit ${item.name}`}
                        onClick={() => setForm({ item, nodeName: g.node_name })}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary hl-act"
                        aria-label={`Delete ${item.name}`}
                        onClick={() => setRemoving({ item, device: g.node_name })}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}

      {form && (
        <HealthItemForm
          item={form.item}
          nodeName={form.nodeName}
          canvases={canvases}
          defaultCanvasId={defaultCanvasId}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            setActionError(null);
            refetch();
          }}
        />
      )}

      {removing && (
        <Dialog title="Delete health item" onClose={() => setRemoving(null)}>
          <p className="page__lede">
            Delete {removing.item.name} from {removing.device}? Plugins that still report it will add it back.
          </p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setRemoving(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={confirmRemove}>
              Delete item
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

const SKELETON_AGENT_ROWS = 2;

function RemoteHosts({
  load,
  base,
  now,
  onRetry,
}: {
  load: AgentLoad;
  base: string;
  now: number;
  onRetry: () => void;
}) {
  if (load.status === "ready" && load.agents.length === 0) return null;
  return (
    <section className="hl-device hl-remote" aria-labelledby="hl-remote-title">
      <header className="hl-device__head">
        <CloudIcon className="hl-device__icon" aria-hidden="true" />
        <h3 id="hl-remote-title" className="hl-device__name">
          Remote hosts
        </h3>
        <span className="hl-device__canvas">Reported by agents</span>
      </header>
      {load.status === "loading" && (
        <>
          <div className="hl-skeletons hl-remote__skeletons" aria-hidden="true">
            {Array.from({ length: SKELETON_AGENT_ROWS }, (_, i) => (
              <span key={i} className="hl-skel" />
            ))}
          </div>
          <div role="status" className="sr-only">
            Loading remote hosts
          </div>
        </>
      )}
      {load.status === "error" && (
        <div role="alert" className="hl-remote__error">
          <p>Could not load remote hosts: {load.message}</p>
          <button type="button" className="btn btn--secondary" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
      {load.status === "ready" && (
        <table className="hl-table hl-agents">
          <caption className="sr-only">Remote hosts reported by agents</caption>
          <thead>
            <tr>
              <th scope="col">Host</th>
              <th scope="col">State</th>
              <th scope="col">Problems</th>
              <th scope="col">CPU</th>
              <th scope="col">Memory</th>
              <th scope="col">Disk</th>
              <th scope="col">Last seen</th>
            </tr>
          </thead>
          <tbody>
            {load.agents.map((a) => (
              <tr key={a.id} className={`hl-row hl-row--${a.health}`}>
                <td className="hl-name hl-agent-name" data-label="Host">
                  <CloudIcon className="hl-agent-icon" width={16} height={16} aria-hidden="true" />
                  {a.node_id !== null && a.canvas_id !== null ? (
                    <Link to={`${base}/canvas/${a.canvas_id}?node=${a.node_id}`}>{a.name}</Link>
                  ) : (
                    a.name
                  )}
                </td>
                <td className="hl-state" data-label="State">
                  <StateBadge state={a.health} />
                </td>
                <td className="hl-problems" data-label="Problems">
                  {a.problems.length > 0 ? a.problems.join(", ") : <span className="hl-none">none</span>}
                </td>
                <td className="hl-metric num" data-label="CPU">
                  {formatPct(a.latest?.cpu_pct)}
                </td>
                <td className="hl-metric num" data-label="Memory">
                  {formatPct(a.latest?.mem_pct)}
                </td>
                <td className="hl-metric num" data-label="Disk">
                  {formatPct(maxDiskPct(a.latest?.disks))}
                </td>
                <td className="hl-observed num" data-label="Last seen">
                  {a.last_seen_at ? formatAgo(a.last_seen_at, now) : "never"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
