import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type {
  AlertDetail,
  AlertMaster,
  AlertMessageStatus,
  AlertRow,
  AlertRule,
  ServiceRow,
  AlertSummary,
  AlertTarget,
  AlertTargetTest,
} from "../api/types";
import { useBasePath } from "../auth/readOnly";
import { formatAgo, useNow } from "../canvas/relativeTime";
import AlertSwitch from "../alerts/AlertSwitch";
import Dialog from "../models/Dialog";
import { downloadText } from "../models/download";
import AlertRuleForm, { serviceLabel } from "./AlertRuleForm";
import AlertTargetForm, { TARGET_KIND_LABEL } from "./AlertTargetForm";
import "./pages.css";
import "./alerts.css";

const SKELETON_ROWS = 3;
const HISTORY_LIMIT = 100;

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

/** Loads one API resource; `reload` refetches without clearing what is shown. */
function useLoad<T>(fetcher: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<Load<T>>({ status: "loading" });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(fetcher)
      .then((data) => live && setState({ status: "ready", data }))
      .catch((e: unknown) => live && setState({ status: "error", message: messageOf(e) }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const retry = useCallback(() => {
    setState({ status: "loading" });
    setVersion((v) => v + 1);
  }, []);
  return { state, reload, retry };
}

export function formatDuration(s: number): string {
  const total = Math.max(0, Math.round(s));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

const MESSAGE_LABEL: Record<AlertMessageStatus, string> = {
  pending: "Message pending",
  sent: "Message sent",
  failed: "Message failed",
  cancelled: "Message cancelled",
};

function Skeleton({ label }: { label: string }) {
  return (
    <>
      <div className="al-skeletons" aria-hidden="true">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <span key={i} className="al-skel" />
        ))}
      </div>
      <div role="status" className="sr-only">
        {label}
      </div>
    </>
  );
}

function ErrorNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="notice">
      <p>{message}</p>
      <button type="button" className="btn btn--secondary" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

function MessageChip({ status }: { status: AlertMessageStatus | null }) {
  if (!status) return <span className="al-chip al-chip--none">No message</span>;
  return <span className={`al-chip al-chip--${status}`}>{MESSAGE_LABEL[status]}</span>;
}

function StateChip({ state }: { state: AlertRow["state"] }) {
  return (
    <span className={`al-state al-state--${state}`}>
      <span className="al-state__shape" aria-hidden="true" />
      {state === "open" ? "Open" : "Resolved"}
    </span>
  );
}

function AlertTable({
  caption,
  rows,
  history,
  now,
  onOpen,
}: {
  caption: string;
  rows: AlertRow[];
  history?: boolean;
  now: number;
  onOpen: (id: number) => void;
}) {
  return (
    <div className="al-scroll">
      <table className="al-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Service</th>
            <th scope="col">Device</th>
            {history && <th scope="col">State</th>}
            <th scope="col">Opened</th>
            {history && <th scope="col">Resolved</th>}
            <th scope="col">Duration</th>
            <th scope="col">Folded</th>
            <th scope="col">Messages</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="al-row" onClick={() => onOpen(r.id)}>
              <td className="al-service">
                <button type="button" className="al-link" onClick={(e) => { e.stopPropagation(); onOpen(r.id); }}>
                  {r.check_label}
                </button>
              </td>
              <td>{r.node_label}</td>
              {history && (
                <td>
                  <StateChip state={r.state} />
                </td>
              )}
              <td className="al-num">{formatAgo(r.opened_at, now)}</td>
              {history && <td className="al-num">{r.resolved_at ? formatAgo(r.resolved_at, now) : "-"}</td>}
              <td className="al-num">{formatDuration(r.duration_s)}</td>
              <td>{r.folded_count > 0 ? <span className="al-chip">+{r.folded_count} folded</span> : <span className="al-dash">-</span>}</td>
              <td>
                <MessageChip status={r.message_status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AlertSection({
  id,
  title,
  load,
  retry,
  empty,
  skeletonLabel,
  children,
}: {
  id: string;
  title: string;
  load: Load<AlertRow[]>;
  retry: () => void;
  empty: ReactNode;
  skeletonLabel: string;
  children: (rows: AlertRow[]) => ReactNode;
}) {
  return (
    <section className="al-section" aria-labelledby={id}>
      <h3 id={id} className="al-section__title">
        {title}
      </h3>
      {load.status === "loading" && <Skeleton label={skeletonLabel} />}
      {load.status === "error" && <ErrorNotice message={load.message} onRetry={retry} />}
      {load.status === "ready" && (load.data.length === 0 ? empty : children(load.data))}
    </section>
  );
}

function DetailDialog({ id, now, onClose }: { id: number; now: number; onClose: () => void }) {
  const { state, retry } = useLoad<AlertDetail>(() => api.alerts.get(id), [id]);
  return (
    <Dialog title="Alert detail" onClose={onClose}>
      <div className="al-detail">
        {state.status === "loading" && <Skeleton label="Loading alert" />}
        {state.status === "error" && <ErrorNotice message={state.message} onRetry={retry} />}
        {state.status === "ready" && (
          <>
            <p className="al-detail__head">
              <strong>{state.data.check_label}</strong> on {state.data.node_label}
              <span className="al-detail__meta">
                <StateChip state={state.data.state} /> opened {formatAgo(state.data.opened_at, now)}, lasted{" "}
                <span className="al-num">{formatDuration(state.data.duration_s)}</span>
              </span>
            </p>
            <h3 className="al-detail__title">Folded alerts</h3>
            {state.data.children.length === 0 ? (
              <p className="al-muted">Nothing is folded into this alert.</p>
            ) : (
              <ul className="al-children">
                {state.data.children.map((c) => (
                  <li key={c.id}>
                    {c.check_label} on {c.node_label} <StateChip state={c.state} />
                  </li>
                ))}
              </ul>
            )}
            <h3 className="al-detail__title">Messages</h3>
            {state.data.messages.length === 0 ? (
              <p className="al-muted">No messages were sent for this alert.</p>
            ) : (
              <div className="al-scroll">
                <table className="al-table">
                  <caption className="sr-only">Messages for this alert</caption>
                  <thead>
                    <tr>
                      <th scope="col">Target</th>
                      <th scope="col">Kind</th>
                      <th scope="col">Status</th>
                      <th scope="col">Attempts</th>
                      <th scope="col">Last error</th>
                      <th scope="col">Sent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.data.messages.map((m) => (
                      <tr key={m.id}>
                        <td>{m.target_name}</td>
                        <td>{m.kind}</td>
                        <td>{m.status}</td>
                        <td className="al-num">{m.attempts}</td>
                        <td className="al-err">{m.last_error || "-"}</td>
                        <td className="al-num">{m.sent_at ? formatAgo(m.sent_at, now) : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose} autoFocus>
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function MasterSwitch({
  master,
  onChange,
}: {
  master: AlertMaster;
  onChange: (enabled: boolean) => Promise<void>;
}) {
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const checked = pending ?? master.enabled;
  async function toggle() {
    const next = !checked;
    setError(null);
    setPending(next);
    try {
      await onChange(next);
    } catch (e) {
      setError(`Could not change the switch: ${messageOf(e)}`);
    } finally {
      setPending(null);
    }
  }
  return (
    <div className="al-master">
      <AlertSwitch checked={checked} onChange={toggle} label="Send alerts" text="Send alerts" />
      {master.source === "env" && <span className="al-muted">from .env</span>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </div>
  );
}

const SCOPE_LABEL: Record<AlertRule["scope"], string> = {
  everything: "Everything",
  zone: "Zone",
  tag: "Tag",
  service: "Service",
};

function appliesTo(r: AlertRule, services: ServiceRow[]): string {
  if (r.scope === "everything") return "All services";
  if (r.scope === "tag") return `Tag ${r.tag ?? ""}`;
  if (r.scope === "zone") {
    const z = services.find((s) => s.zone_id === r.zone_id);
    return z && z.zone_name ? `Zone ${z.zone_name}` : `unknown zone #${r.zone_id}`;
  }
  const s = services.find((x) => x.check_id === r.check_id);
  return s ? `${serviceLabel(s)}${s.port != null ? `:${s.port}` : ""}` : `unknown service #${r.check_id}`;
}

function RulesSection({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const { state, reload, retry } = useLoad(
    async () => {
      const [rules, services, targets] = await Promise.all([
        api.alerts.rules.list(),
        api.services.list(),
        api.alerts.targets.list(),
      ]);
      return { rules, services, targets };
    },
    [refreshKey],
  );
  const [form, setForm] = useState<AlertRule | "new" | null>(null);
  const [removing, setRemoving] = useState<AlertRule | null>(null);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  async function toggle(r: AlertRule, next: boolean) {
    setActionError(null);
    setBusy((p) => new Set(p).add(r.id));
    try {
      await api.alerts.rules.update(r.id, { enabled: next });
      reload();
      onChanged();
    } catch (e) {
      setActionError(`Could not update ${r.name}: ${messageOf(e)}`);
    } finally {
      setBusy((p) => {
        const n = new Set(p);
        n.delete(r.id);
        return n;
      });
    }
  }

  async function confirmRemove() {
    if (!removing) return;
    const r = removing;
    try {
      await api.alerts.rules.remove(r.id);
      setRemoving(null);
      reload();
      onChanged();
    } catch (e) {
      setRemoving(null);
      setActionError(`Could not delete ${r.name}: ${messageOf(e)}`);
    }
  }

  const data = state.status === "ready" ? state.data : null;
  const targetNames = (r: AlertRule) =>
    r.target_ids === null
      ? "All enabled targets"
      : r.target_ids.map((tid) => data?.targets.find((t) => t.id === tid)?.name ?? `unknown target #${tid}`).join(", ") ||
        "No targets";

  return (
    <section className="al-section" aria-labelledby="al-rules">
      <div className="al-section__head">
        <h3 id="al-rules" className="al-section__title">
          Rules
        </h3>
        <button type="button" className="btn btn--secondary" onClick={() => setForm("new")}>
          Add rule
        </button>
      </div>
      <p className="al-muted al-rules-lede">
        Optional. Rules add services to alerting by zone, tag or service. Per-service switches still work without them.
      </p>
      {actionError && (
        <div role="alert" className="notice">
          <p>{actionError}</p>
        </div>
      )}
      {state.status === "loading" && <Skeleton label="Loading alert rules" />}
      {state.status === "error" && <ErrorNotice message={state.message} onRetry={retry} />}
      {data && data.rules.length === 0 && (
        <div className="empty">
          <h4 className="empty__title">No rules</h4>
          <p className="page__lede">Rules are optional. Most setups only need the Alert me switch per service.</p>
          <button type="button" className="btn btn--secondary" onClick={() => setForm("new")}>
            Add rule
          </button>
        </div>
      )}
      {data && data.rules.length > 0 && (
        <div className="al-scroll">
          <table className="al-table al-rules-table">
            <caption className="sr-only">Alert rules</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Scope</th>
                <th scope="col">Applies to</th>
                <th scope="col">Targets</th>
                <th scope="col">Enabled</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.rules.map((r) => (
                <tr key={r.id}>
                  <td className="al-rules-name">{r.name}</td>
                  <td>{SCOPE_LABEL[r.scope]}</td>
                  <td>{appliesTo(r, data.services)}</td>
                  <td>{targetNames(r)}</td>
                  <td>
                    <AlertSwitch
                      size="small"
                      checked={r.enabled}
                      busy={busy.has(r.id)}
                      label={`Enable rule ${r.name}`}
                      onChange={(next) => toggle(r, next)}
                    />
                  </td>
                  <td>
                    <div className="al-rules-actions">
                      <button type="button" className="btn btn--secondary al-act" aria-label={`Edit rule ${r.name}`} onClick={() => setForm(r)}>
                        Edit
                      </button>
                      <button type="button" className="btn btn--secondary al-act" aria-label={`Delete rule ${r.name}`} onClick={() => setRemoving(r)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {form && data && (
        <AlertRuleForm
          rule={form === "new" ? null : form}
          services={data.services}
          targets={data.targets}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
            onChanged();
          }}
        />
      )}
      {removing && (
        <Dialog title={`Delete rule ${removing.name}?`} onClose={() => setRemoving(null)}>
          <p className="page__lede">Delete rule {removing.name}? Services it covered keep their own switches.</p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setRemoving(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={confirmRemove}>
              Delete rule
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function TargetsSection({ onAdd, refreshKey, onChanged }: { onAdd: () => void; refreshKey: number; onChanged: () => void }) {
  const { state, reload, retry } = useLoad<AlertTarget[]>(() => api.alerts.targets.list(), [refreshKey]);
  const [form, setForm] = useState<AlertTarget | null>(null);
  const [removing, setRemoving] = useState<AlertTarget | null>(null);
  const [testing, setTesting] = useState<Set<number>>(new Set());
  const [results, setResults] = useState<Record<number, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  async function toggle(t: AlertTarget) {
    setActionError(null);
    try {
      await api.alerts.targets.update(t.id, { enabled: !t.enabled });
      reload();
      onChanged();
    } catch (e) {
      setActionError(`Could not update ${t.name}: ${messageOf(e)}`);
    }
  }

  async function sendTest(t: AlertTarget) {
    setTesting((p) => new Set(p).add(t.id));
    setResults((p) => Object.fromEntries(Object.entries(p).filter(([k]) => Number(k) !== t.id)));
    let text: string;
    try {
      const r: AlertTargetTest = await api.alerts.targets.test(t.id);
      text = r.status === "sent" ? "sent" : `failed: ${r.detail}`;
    } catch (e) {
      text = `failed: ${messageOf(e)}`;
    }
    setResults((p) => ({ ...p, [t.id]: text }));
    setTesting((p) => {
      const n = new Set(p);
      n.delete(t.id);
      return n;
    });
  }

  async function confirmRemove() {
    if (!removing) return;
    const t = removing;
    try {
      await api.alerts.targets.remove(t.id);
      setRemoving(null);
      reload();
      onChanged();
    } catch (e) {
      setRemoving(null);
      setActionError(`Could not delete ${t.name}: ${messageOf(e)}`);
    }
  }

  return (
    <section className="al-section" aria-labelledby="al-targets">
      <div className="al-section__head">
        <h3 id="al-targets" className="al-section__title">
          Targets
        </h3>
        <button type="button" className="btn btn--primary" onClick={onAdd}>
          Add target
        </button>
      </div>
      {actionError && (
        <div role="alert" className="notice">
          <p>{actionError}</p>
        </div>
      )}
      {state.status === "loading" && <Skeleton label="Loading targets" />}
      {state.status === "error" && <ErrorNotice message={state.message} onRetry={retry} />}
      {state.status === "ready" && state.data.length === 0 && (
        <div className="empty">
          <h4 className="empty__title">No targets yet</h4>
          <p className="page__lede">Add a target so alerts can be delivered.</p>
          <button type="button" className="btn btn--primary" onClick={onAdd}>
            Add target
          </button>
        </div>
      )}
      {state.status === "ready" && state.data.length > 0 && (
        <ul className="al-targets">
          {state.data.map((t) => (
            <li key={t.id} className="al-target">
              <div className="al-target__main">
                <span className="al-target__name">{t.name}</span>
                <span className="al-chip">{TARGET_KIND_LABEL[t.kind]}</span>
                {t.secret_set && <span className="al-chip">secret set</span>}
                <AlertSwitch
                  size="small"
                  checked={t.enabled}
                  label={`Enable ${t.name}`}
                  onChange={() => toggle(t)}
                />
              </div>
              <div className="al-target__actions">
                {results[t.id] && (
                  <span role="status" className={`al-result${results[t.id].startsWith("failed") ? " al-result--failed" : ""}`}>
                    {results[t.id]}
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn--secondary al-act"
                  disabled={testing.has(t.id)}
                  aria-label={`Send test to ${t.name}`}
                  onClick={() => sendTest(t)}
                >
                  Send test
                </button>
                <button type="button" className="btn btn--secondary al-act" aria-label={`Edit ${t.name}`} onClick={() => setForm(t)}>
                  Edit
                </button>
                <button type="button" className="btn btn--secondary al-act" aria-label={`Delete ${t.name}`} onClick={() => setRemoving(t)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <AlertTargetForm
          target={form}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
            onChanged();
          }}
        />
      )}
      {removing && (
        <Dialog title="Delete alert target" onClose={() => setRemoving(null)}>
          <p className="page__lede">Delete {removing.name}? Alerts will no longer be delivered there.</p>
          <div className="mdialog__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setRemoving(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={confirmRemove}>
              Delete target
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

export default function Alerts() {
  const base = useBasePath();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const [version, setVersion] = useState(0);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  async function exportYaml() {
    setExporting(true);
    setExportError(null);
    try {
      downloadText("gridhaven-alerts.yaml", await api.alerts.exportYaml());
    } catch (e) {
      setExportError(`Could not export: ${messageOf(e)}`);
    } finally {
      setExporting(false);
    }
  }

  const summary = useLoad<{ summary: AlertSummary; master: AlertMaster }>(
    async () => {
      const [s, m] = await Promise.all([api.alerts.summary(), api.alerts.master.get()]);
      return { summary: s, master: m };
    },
    [version],
  );
  const open = useLoad<AlertRow[]>(() => api.alerts.list({ state: "open" }), [version]);
  const history = useLoad<AlertRow[]>(() => api.alerts.list({ state: "all", limit: HISTORY_LIMIT }), [version]);
  const [masterOverride, setMasterOverride] = useState<AlertMaster | null>(null);

  const adding = addOpen || params.get("new-target") === "1";
  const closeAdd = useCallback(() => {
    setAddOpen(false);
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        out.delete("new-target");
        return out;
      },
      { replace: true },
    );
  }, [setParams]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const data = summary.state.status === "ready" ? summary.state.data : null;
  const master = masterOverride ?? data?.master ?? null;

  async function setMaster(enabled: boolean) {
    const next = await api.alerts.master.set(enabled);
    setMasterOverride(next);
    summary.reload();
  }

  const paused = master !== null && !master.enabled;

  return (
    <section className="alerts" aria-labelledby="alerts-title">
      <header className="al-head">
        <div className="al-head__title">
          <h2 id="alerts-title">Alerts</h2>
          <div className="al-export">
            <button type="button" className="btn btn--secondary" disabled={exporting} onClick={exportYaml}>
              {exporting ? "Exporting..." : "Export YAML"}
            </button>
            <span className="al-muted">Secrets are left out.</span>
          </div>
        </div>
        {exportError && (
          <p role="alert" className="form-error">
            {exportError}
          </p>
        )}
        {summary.state.status === "loading" && <Skeleton label="Loading alert summary" />}
        {summary.state.status === "error" && <ErrorNotice message={summary.state.message} onRetry={summary.retry} />}
        {data && master && (
          <div className="al-head__row">
            <ul className="al-stats">
              <li>
                Services with alerts:{" "}
                <span className="al-num">
                  {data.summary.services_with_alerts} of {data.summary.services_total}
                </span>{" "}
                <Link to={`${base}/services`}>Enable more</Link>
              </li>
              <li>
                <span className="al-num">{data.summary.open}</span> open
              </li>
              <li>
                <span className="al-num">{data.summary.targets_enabled}</span> enabled targets
              </li>
            </ul>
            <MasterSwitch key={String(master.enabled) + master.source} master={master} onChange={setMaster} />
          </div>
        )}
      </header>

      {data && data.summary.services_with_alerts === 0 && (
        <div className="empty">
          <h3 className="empty__title">No services have alerts on</h3>
          <p className="page__lede">Alerts are opt-in per service. Turn them on for the services you want to hear about.</p>
          <Link className="btn btn--secondary" to={`${base}/services`}>
            Open services
          </Link>
        </div>
      )}

      {paused && (
        <div role="status" className="al-banner">
          <strong>Sending is paused.</strong> Alerts are still recorded, but no messages go out until Send alerts is on.
        </div>
      )}

      <details className="al-help">
        <summary>How alerts work</summary>
        <ul>
          <li>Alerts are opt-in per service. Only services with alerts on can open one.</li>
          <li>A check must fail N times in a row (the threshold) before an alert opens.</li>
          <li>One message goes out per root cause. Alerts caused by it are folded into it.</li>
          <li>A recovery message follows when the service comes back.</li>
          <li>A cooldown stops the same alert from repeating too soon.</li>
          <li>Quiet hours hold messages until the window ends.</li>
          <li>The master switch pauses all sending without losing any settings.</li>
        </ul>
      </details>

      <AlertSection
        id="al-open"
        title="Open alerts"
        load={open.state}
        retry={open.retry}
        skeletonLabel="Loading open alerts"
        empty={
          <div className="empty">
            <h4 className="empty__title">No open alerts</h4>
            <p className="page__lede">Every service with alerts on is reporting normally.</p>
          </div>
        }
      >
        {(rows) => <AlertTable caption="Open alerts" rows={rows} now={now} onOpen={setDetailId} />}
      </AlertSection>

      <AlertSection
        id="al-history"
        title="History"
        load={history.state}
        retry={history.retry}
        skeletonLabel="Loading alert history"
        empty={
          <div className="empty">
            <h4 className="empty__title">No alerts yet</h4>
            <p className="page__lede">Opened and resolved alerts will be listed here.</p>
          </div>
        }
      >
        {(rows) => <AlertTable caption="Alert history" rows={rows} history now={now} onOpen={setDetailId} />}
      </AlertSection>

      <RulesSection refreshKey={version} onChanged={refresh} />

      <TargetsSection onAdd={() => setAddOpen(true)} refreshKey={version} onChanged={refresh} />

      {adding && (
        <AlertTargetForm
          target={null}
          onClose={closeAdd}
          onSaved={() => {
            closeAdd();
            refresh();
          }}
        />
      )}
      {detailId !== null && <DetailDialog id={detailId} now={now} onClose={() => setDetailId(null)} />}
    </section>
  );
}
