import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import AlertSwitch from "../alerts/AlertSwitch";
import AlertsLink from "../alerts/AlertsLink";
import { useReadOnly } from "../auth/readOnly";
import type { AlertTargetTest, Check, CheckResult, CheckState } from "../api/types";
import CheckForm from "./CheckForm";
import Sparkline from "./Sparkline";
import "./checks.css";

interface Props {
  nodeId: number;
  /** Host to prefill when adding a check (the node's IP or hostname). */
  defaultTarget?: string;
  /** Bump to refetch the list (e.g. after a live check_state event). */
  refreshToken?: number;
  /** Called after any create/update/delete/run so canvas badges can refresh. */
  onChanged?: () => void;
}

export function relativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "never";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function every(s: number): string {
  if (s % 3600 === 0) return `${s / 3600}h`;
  if (s % 60 === 0) return `${s / 60}m`;
  return `${s}s`;
}

const KIND_LABEL = {
  icmp: "Ping",
  tcp: "TCP",
  http: "HTTP",
  agent: "Agent heartbeat",
} as const;

function Dot({ state }: { state: CheckState }) {
  return (
    <span className="state">
      <span className={`state__dot state__dot--${state}`} aria-hidden="true" />
      <span className="state__text">{state}</span>
    </span>
  );
}

function Results({ checkId, reload }: { checkId: number; reload: number }) {
  const [rows, setRows] = useState<CheckResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    api.checks
      .results(checkId, 50)
      .then((r) => {
        if (live) {
          setRows(r);
          setFailed(false);
        }
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [checkId, reload]);

  if (failed) return <p className="field__error">Could not load results.</p>;
  if (!rows) return <p className="checks__note">Loading results</p>;
  if (!rows.length) return <p className="checks__note">No results yet. The first run happens within one interval.</p>;
  return (
    <div className="results">
      <Sparkline results={rows} />
      <div className="results__scroll">
        <table className="results__table">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">State</th>
              <th scope="col" className="results__num">
                Latency
              </th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 20).map((r) => (
              <tr key={r.id}>
                <td className="num">{new Date(r.at).toLocaleString()}</td>
                <td>
                  <Dot state={r.state} />
                </td>
                <td className="num results__num">
                  {r.latency_ms == null
                    ? "-"
                    : `${Math.round(r.latency_ms)} ms`}
                </td>
                <td>{r.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TestResults({ value }: { value: AlertTargetTest[] | string | undefined }) {
  if (value === undefined) return null;
  if (value === "none")
    return (
      <p className="check__ran" role="status">
        No targets to send to. Add one in <AlertsLink>Alerts</AlertsLink>.
      </p>
    );
  if (typeof value === "string")
    return (
      <p className="field__error" role="alert">
        {value}
      </p>
    );
  return (
    <ul className="check__tests" role="status" aria-label="Test results">
      {value.map((t, i) => (
        <li key={t.target_id ?? i} className={t.status === "sent" ? "" : "field__error"}>
          {t.target_name ?? `Target ${t.target_id ?? i + 1}`}: {t.status === "sent" ? "ok" : `error, ${t.detail}`}
        </li>
      ))}
    </ul>
  );
}

export default function ChecksSection({
  nodeId,
  defaultTarget = "",
  refreshToken = 0,
  onChanged,
}: Props) {
  const readOnly = useReadOnly();
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [running, setRunning] = useState<number | null>(null);
  const [ran, setRan] = useState<Record<number, CheckResult>>({});
  const [reload, setReload] = useState(0);
  const [alertBusy, setAlertBusy] = useState<number | null>(null);
  const [alertError, setAlertError] = useState<Record<number, string>>({});
  const [testing, setTesting] = useState<number | null>(null);
  const [tests, setTests] = useState<Record<number, AlertTargetTest[] | "none" | string>>({});
  const [rowError, setRowError] = useState<Record<number, string>>({});
  const seq = useRef(0);

  const load = useCallback(
    (silent: boolean) => {
      const mine = ++seq.current;
      if (!silent) {
        setChecks(null);
        setError("");
      }
      api.checks
        .list(nodeId)
        .then((rows) => {
          if (mine !== seq.current) return;
          setChecks(rows);
          setError("");
        })
        .catch((e: unknown) => {
          if (mine !== seq.current || silent) return;
          setError(e instanceof Error ? e.message : "Could not load checks.");
        });
    },
    [nodeId],
  );

  useEffect(() => {
    load(false);
    const counter = seq;
    return () => {
      counter.current += 1;
    };
  }, [load]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    load(true);
    setReload((n) => n + 1);
  }, [refreshToken, load]);

  const changed = () => onChanged?.();

  async function run(c: Check) {
    setRunning(c.id);
    setRowError((m) => ({ ...m, [c.id]: "" }));
    try {
      const r = await api.checks.run(c.id);
      setRan((m) => ({ ...m, [c.id]: r }));
      setChecks((rows) =>
        rows
          ? rows.map((x) => (x.id === c.id ? { ...x, last_state: r.state } : x))
          : rows,
      );
      setReload((n) => n + 1);
      changed();
    } catch (e) {
      setRowError((m) => ({
        ...m,
        [c.id]: e instanceof Error ? e.message : "Run failed.",
      }));
    } finally {
      setRunning(null);
    }
  }

  async function toggleAlert(c: Check, next: boolean) {
    setAlertError((m) => ({ ...m, [c.id]: "" }));
    setAlertBusy(c.id);
    setChecks((rows) => rows && rows.map((x) => (x.id === c.id ? { ...x, alert_enabled: next } : x)));
    try {
      const saved = await api.checks.update(c.id, { alert_enabled: next });
      setChecks((rows) => rows && rows.map((x) => (x.id === c.id ? saved : x)));
      changed();
    } catch (e) {
      setChecks((rows) => rows && rows.map((x) => (x.id === c.id ? { ...x, alert_enabled: !next } : x)));
      setAlertError((m) => ({
        ...m,
        [c.id]: `Could not change alerts: ${e instanceof Error ? e.message : "Request failed"}`,
      }));
    } finally {
      setAlertBusy(null);
    }
  }

  async function sendTest(c: Check) {
    setTesting(c.id);
    setTests((m) => {
      const n = { ...m };
      delete n[c.id];
      return n;
    });
    try {
      const r = await api.checks.alertTest(c.id);
      setTests((m) => ({ ...m, [c.id]: Array.isArray(r) && r.length > 0 ? r : "none" }));
    } catch (e) {
      setTests((m) => ({
        ...m,
        [c.id]: `Test failed: ${e instanceof Error ? e.message : "Request failed"}`,
      }));
    } finally {
      setTesting(null);
    }
  }

  async function remove(c: Check) {
    try {
      await api.checks.remove(c.id);
      setChecks((rows) => (rows ? rows.filter((x) => x.id !== c.id) : rows));
      setConfirming(null);
      if (open === c.id) setOpen(null);
      changed();
    } catch (e) {
      setRowError((m) => ({
        ...m,
        [c.id]: e instanceof Error ? e.message : "Delete failed.",
      }));
    }
  }

  const saved = (c: Check) => {
    setChecks((rows) => {
      const list = rows ?? [];
      return list.some((x) => x.id === c.id)
        ? list.map((x) => (x.id === c.id ? c : x))
        : [...list, c];
    });
    setAdding(false);
    setEditing(null);
    changed();
  };

  return (
    <section className="checks" aria-labelledby={`checks-h-${nodeId}`}>
      <div className="checks__head">
        <h3 id={`checks-h-${nodeId}`} className="checks__title">
          Checks
        </h3>
        {!readOnly && checks && checks.length > 0 && !adding && (
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => setAdding(true)}
          >
            Add check
          </button>
        )}
      </div>

      {error && (
        <div className="checks__error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => load(false)}
          >
            Retry
          </button>
        </div>
      )}

      {!error && checks === null && (
        <ul
          className="checks__list"
          aria-busy="true"
          aria-label="Loading checks"
        >
          {[0, 1].map((i) => (
            <li key={i} className="check check--skeleton" />
          ))}
        </ul>
      )}

      {checks && checks.length === 0 && !adding && (
        <div className="checks__empty">
          <p>
            {readOnly
              ? "No checks on this device."
              : "No checks yet. Add a ping, TCP or HTTP check to watch this device."}
          </p>
          {!readOnly && (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setAdding(true)}
            >
              Add check
            </button>
          )}
        </div>
      )}

      {checks && checks.length > 0 && (
        <ul className="checks__list">
          {checks.map((c) =>
            !readOnly && editing === c.id ? (
              <li key={c.id} className="check">
                <CheckForm
                  nodeId={nodeId}
                  check={c}
                  onSaved={saved}
                  onCancel={() => setEditing(null)}
                />
              </li>
            ) : (
              <li key={c.id} className="check">
                <div className="check__row">
                  <button
                    type="button"
                    className="check__main"
                    aria-expanded={open === c.id}
                    aria-label={`${KIND_LABEL[c.kind]} ${c.target}${c.port ? `:${c.port}` : ""} history`}
                    onClick={() => setOpen(open === c.id ? null : c.id)}
                  >
                    <Dot state={c.last_state} />
                    <span className="check__kind">{KIND_LABEL[c.kind]}</span>
                    <span className="check__target">
                      {c.target}
                      {c.port ? `:${c.port}` : ""}
                    </span>
                    {c.source === "agent" && c.kind !== "agent" && (
                      <span className="check__chip">via agent</span>
                    )}
                  </button>
                  <p className="check__meta num">
                    <span>every {every(c.interval_s)}</span>
                    <span>changed {relativeTime(c.last_change_at)}</span>
                    {!c.enabled && <span>paused</span>}
                  </p>
                  {ran[c.id] && (
                    <p className="check__ran num" role="status">
                      Result: {ran[c.id].state}
                      {ran[c.id].latency_ms != null &&
                        ` in ${Math.round(ran[c.id].latency_ms!)} ms`}
                    </p>
                  )}
                  {rowError[c.id] && (
                    <p className="field__error">{rowError[c.id]}</p>
                  )}
                  {alertError[c.id] && (
                    <p className="field__error" role="alert">
                      {alertError[c.id]}
                    </p>
                  )}
                  <TestResults value={tests[c.id]} />
                  {!readOnly && (
                    <AlertSwitch
                      size="small"
                      checked={c.alert_enabled}
                      busy={alertBusy === c.id}
                      label={`Alerts for ${KIND_LABEL[c.kind]} ${c.target}${c.port ? `:${c.port}` : ""}`}
                      onChange={(next) => toggleAlert(c, next)}
                    />
                  )}
                  {readOnly ? null : confirming === c.id ? (
                    <div
                      className="check__actions"
                      role="group"
                      aria-label="Confirm delete"
                    >
                      <span className="check__confirm">Delete this check?</span>
                      <button
                        type="button"
                        className="btn btn--danger"
                        onClick={() => remove(c)}
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        onClick={() => setConfirming(null)}
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <div className="check__actions">
                      {c.source !== "agent" && (
                        <button
                          type="button"
                          className="btn btn--secondary"
                          disabled={running === c.id}
                          aria-busy={running === c.id}
                          onClick={() => run(c)}
                        >
                          {running === c.id ? "Running" : "Run now"}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn--secondary"
                        disabled={testing === c.id}
                        aria-busy={testing === c.id}
                        onClick={() => sendTest(c)}
                      >
                        {testing === c.id ? "Sending" : "Send test"}
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        onClick={() => {
                          setAdding(false);
                          setEditing(c.id);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        onClick={() => setConfirming(c.id)}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                  {!readOnly && c.source === "agent" && (
                    <p className="checks__note">
                      Will come back on the next report unless removed from GRIDHAVEN_CHECKS
                    </p>
                  )}
                </div>
                {open === c.id && <Results checkId={c.id} reload={reload} />}
              </li>
            ),
          )}
        </ul>
      )}

      {!readOnly && adding && (
        <div className="check check--new">
          <CheckForm
            nodeId={nodeId}
            defaultTarget={defaultTarget}
            onSaved={saved}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}
    </section>
  );
}
