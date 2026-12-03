import { useCallback, useEffect, useState } from "react";
import { Link as RouterLink, useInRouterContext } from "react-router";
import { ApiError, api } from "../api/client";
import type { AgentDetail, AgentPoint, CheckResult } from "../api/types";
import Sparkline from "../checks/Sparkline";
import { formatAgo, useNow } from "../canvas/relativeTime";
import { formatPct, formatRate, formatUptime } from "./format";
import "./agents.css";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: AgentDetail };

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

/** Metric points as sparkline samples, newest first, with the value in `latency_ms`. */
const SPARK_MAX = 48;

/** Reduce to at most SPARK_MAX buckets, keeping each bucket's peak so spikes stay visible. */
function bucket(points: AgentPoint[], key: "cpu_pct" | "mem_pct"): AgentPoint[] {
  if (points.length <= SPARK_MAX) return points;
  const size = Math.ceil(points.length / SPARK_MAX);
  const out: AgentPoint[] = [];
  for (let i = 0; i < points.length; i += size) {
    const chunk = points.slice(i, i + size);
    out.push(
      chunk.reduce((best, p) => ((p[key] ?? -1) > (best[key] ?? -1) ? p : best), chunk[0]),
    );
  }
  return out;
}

function samples(all: AgentPoint[], key: "cpu_pct" | "mem_pct"): CheckResult[] {
  return bucket(all, key)
    .map((p, i) => ({
      id: i,
      check_id: 0,
      at: p.at,
      state: p[key] === null ? ("unknown" as const) : ("up" as const),
      latency_ms: p[key],
      detail: "",
    }))
    .reverse();
}

interface Props {
  nodeId: number;
  /** Bump to refetch (a live check_state event). */
  refreshToken?: number;
}

export default function AgentSection({ nodeId, refreshToken }: Props) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const now = useNow(5000);
  const retry = useCallback(() => {
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let live = true;
    Promise.resolve(api.agents.forNode(nodeId))
      .then((data) => live && setLoad({ status: "ready", data }))
      .catch((e: unknown) => live && setLoad({ status: "error", message: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [nodeId, refreshToken, attempt]);

  const headingId = `agent-${nodeId}`;
  return (
    <section className="drawer__section agent" aria-labelledby={headingId}>
      <h4 className="drawer__h" id={headingId}>
        Agent
      </h4>
      {load.status === "loading" && (
        <div className="agent__skeleton" role="status" aria-label="Loading agent">
          {[0, 1, 2].map((i) => (
            <span key={i} className="agent__skel" />
          ))}
        </div>
      )}
      {load.status === "error" && (
        <p className="agent__error" role="alert">
          <span>{load.message}</span>
          <button type="button" className="btn btn--secondary" onClick={retry}>
            Retry
          </button>
        </p>
      )}
      {load.status === "ready" && <Ready data={load.data} now={now} />}
    </section>
  );
}

function SettingsLink() {
  const inRouter = useInRouterContext();
  return inRouter ? (
    <RouterLink to="/settings#agents">Open agent settings</RouterLink>
  ) : (
    <a href="/settings#agents">Open agent settings</a>
  );
}

function Ready({ data, now }: { data: AgentDetail; now: number }) {
  const m = data.latest;
  const head = (
    <p className="agent__meta">
      <span className={`drawer-dot drawer-dot--${data.online ? "up" : "down"}`} aria-hidden="true" />
      <span className="agent__state">{data.online ? "Online" : "Offline"}</span>
      {data.version && <span className="num">v{data.version}</span>}
      {data.os && <span>{data.os}</span>}
      <span className="num">reported {formatAgo(data.last_seen_at, now)}</span>
    </p>
  );
  if (!m) {
    return (
      <>
        {head}
        <p className="drawer__empty">
          No report yet. <SettingsLink />
        </p>
      </>
    );
  }
  const cells: [string, string][] = [
    ["CPU", formatPct(m.cpu_pct)],
    ["Load", m.load1 === null ? "n/a" : m.load1.toFixed(2)],
    ["Memory", formatPct(m.mem_pct)],
    ["Swap", formatPct(m.swap_pct)],
    ["Uptime", formatUptime(m.uptime_s)],
    ["Net in", formatRate(m.net_rx_bps)],
    ["Net out", formatRate(m.net_tx_bps)],
    ["Public IP", m.public_ip],
  ];
  return (
    <>
      {head}
      {data.problems.length > 0 && (
        <ul className="agent__problems" aria-label="Problems">
          {data.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <dl className="drawer__grid agent__grid">
        {cells
          .filter(([, v]) => v !== "")
          .map(([k, v]) => (
            <div key={k} className="drawer__cell">
              <dt>{k}</dt>
              <dd className="num">{v}</dd>
            </div>
          ))}
      </dl>
      {m.disks.length > 0 && (
        <ul className="agent__disks" aria-label="Disks">
          {m.disks.map((d) => {
            const pct = Math.min(100, Math.max(0, d.used_pct ?? 0));
            return (
              <li key={d.mount} className={`agent__disk${pct >= 90 ? " agent__disk--full" : ""}`}>
                <span className="agent__mount" title={d.mount}>
                  {d.mount}
                </span>
                <span
                  className="agent__bar"
                  role="meter"
                  aria-label={`Disk ${d.mount} used`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(pct)}
                >
                  <span className="agent__fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="num agent__pct">{formatPct(d.used_pct)}</span>
              </li>
            );
          })}
        </ul>
      )}
      {data.history.length > 1 && (
        <div className="agent__trends">
          <div className="agent__trend">
            <span className="agent__trend-name">CPU, 24 h</span>
            <Sparkline
              results={samples(data.history, "cpu_pct")}
              max={100}
              label={`CPU over the last 24 hours, ${data.history.length} samples`}
            />
          </div>
          <div className="agent__trend">
            <span className="agent__trend-name">Memory, 24 h</span>
            <Sparkline
              results={samples(data.history, "mem_pct")}
              max={100}
              label={`Memory over the last 24 hours, ${data.history.length} samples`}
            />
          </div>
        </div>
      )}
    </>
  );
}
