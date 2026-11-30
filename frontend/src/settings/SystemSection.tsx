import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import type { SystemInfo, TunnelState } from "../api/types";
import { formatAbsolute, formatUptime } from "./format";
import { messageOf } from "./TokensSection";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; info: SystemInfo };

const STATE_LABEL: Record<TunnelState, string> = {
  connected: "Connected",
  disconnected: "Disconnected",
  unreachable: "Unreachable",
  unknown: "Unknown",
  not_configured: "Not configured",
};

const STATE_TONE: Record<TunnelState, string> = {
  connected: "ok",
  disconnected: "error",
  unreachable: "error",
  unknown: "warn",
  not_configured: "muted",
};

export default function SystemSection() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);

  const fetchInfo = useCallback(() => {
    return api.system
      .get()
      .then((info) => {
        if (!info || typeof info !== "object" || !info.tunnel || typeof info.tunnel !== "object")
          throw new Error("Unexpected response");
        setLoad({ status: "ready", info });
      })
      .catch((e) => setLoad({ status: "error", message: messageOf(e) }))
      .finally(() => setRefreshing(false));
  }, []);

  useEffect(() => {
    void fetchInfo();
  }, [fetchInfo]);

  const retry = () => {
    setLoad({ status: "loading" });
    void fetchInfo();
  };

  const refresh = () => {
    setRefreshing(true);
    void fetchInfo();
  };

  const status = (what: string) => (
    <>
      {load.status === "loading" && <p className="muted">Loading {what}</p>}
      {load.status === "error" && (
        <div className="settings__error" role="alert">
          <span>{load.message}</span>{" "}
          <button type="button" className="btn btn--secondary" onClick={retry}>
            Retry
          </button>
        </div>
      )}
    </>
  );

  const info = load.status === "ready" ? load.info : null;
  const t = info?.tunnel;
  const tunnelState: TunnelState = t && t.state in STATE_LABEL ? t.state : "unknown";

  return (
    <>
      <section className="settings__panel" aria-labelledby="system-h">
        <h2 id="system-h" className="settings__title">
          System
        </h2>
        {status("system info")}
        {info && (
          <dl className="settings__facts">
            <dt>App</dt>
            <dd>{info.app_name}</dd>
            <dt>Version</dt>
            <dd className="num">{info.version}</dd>
            <dt>Python</dt>
            <dd className="num">{info.python}</dd>
            <dt>Database</dt>
            <dd>{info.database}</dd>
            <dt>Data dir</dt>
            <dd className="mono">{info.data_dir}</dd>
            <dt>Checks</dt>
            <dd>{info.checks_enabled ? "Enabled" : "Disabled"}</dd>
            <dt>Uptime</dt>
            <dd className="num">{formatUptime(info.uptime_s)}</dd>
            <dt>Started</dt>
            <dd className="num">{formatAbsolute(info.started_at)}</dd>
          </dl>
        )}
      </section>

      <section className="settings__panel" aria-labelledby="tunnel-h">
        <h2 id="tunnel-h" className="settings__title">
          Cloudflare Tunnel
        </h2>
        {status("tunnel status")}
        {t && (
          <>
            <p>
              <span className={`pill pill--${STATE_TONE[tunnelState]}`}>
                <span className="pill__dot" aria-hidden="true" />
                {STATE_LABEL[tunnelState]}
              </span>
              {tunnelState === "connected" && typeof t.connections === "number" && (
                <span className="muted small num">
                  {" "}
                  {t.connections} {t.connections === 1 ? "connection" : "connections"}
                </span>
              )}
            </p>
            {tunnelState === "not_configured" ? (
              <p className="muted">No tunnel token set. Add CF_TUNNEL_TOKEN to .env to connect.</p>
            ) : (
              t.detail && <p className="muted">{t.detail}</p>
            )}
            <dl className="settings__facts">
              {t.metrics_url && (
                <>
                  <dt>Metrics</dt>
                  <dd className="mono">{t.metrics_url}</dd>
                </>
              )}
              {t.checked_at && (
                <>
                  <dt>Checked</dt>
                  <dd className="num">{formatAbsolute(t.checked_at)}</dd>
                </>
              )}
            </dl>
            <div>
              <button
                type="button"
                className="btn btn--secondary"
                disabled={refreshing}
                onClick={refresh}
              >
                Refresh
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}
