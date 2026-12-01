import { useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { PollResult, SnmpConfig, SnmpConfigIn, SnmpTestResult, SnmpVersion } from "../api/types";
import Field from "../canvas/Field";
import { formatAgo, useNow } from "../canvas/relativeTime";
import "../checks/checks.css";
import "./ports.css";
import { useSnmp } from "./useSnmp";

interface Props {
  nodeId: number;
  /** Placeholder for the host field. */
  nodeIp: string;
  readOnly: boolean;
  /** Called after a poll so the caller can refetch ports and the unresolved list. */
  onPolled?: () => void;
  /** Opens the device form, where the model is picked. */
  onPickModel?: () => void;
}

type Draft = {
  enabled: boolean;
  version: SnmpVersion;
  host: string;
  port: string;
  interval_s: string;
  timeout_s: string;
  community: string;
  v3_user: string;
  v3_auth_proto: "none" | "sha" | "sha256";
  v3_auth_key: string;
  v3_priv_proto: "none" | "aes" | "aes256";
  v3_priv_key: string;
};

const FIELD_KEYS = [
  "host",
  "port",
  "interval_s",
  "timeout_s",
  "community",
  "v3_user",
  "v3_auth_key",
  "v3_priv_key",
] as const;
type FieldKey = (typeof FIELD_KEYS)[number];

const fromConfig = (c: SnmpConfig | null): Draft => ({
  enabled: c?.enabled ?? true,
  version: c?.version ?? "2c",
  host: c?.host ?? "",
  port: String(c?.port ?? 161),
  interval_s: String(c?.interval_s ?? 300),
  timeout_s: String(c?.timeout_s ?? 2),
  community: "",
  v3_user: c?.v3_user ?? "",
  v3_auth_proto: c?.v3_auth_proto ?? "sha",
  v3_auth_key: "",
  v3_priv_proto: c?.v3_priv_proto ?? "aes",
  v3_priv_key: "",
});

/** Builds the PUT body; empty secret fields are left out so the server keeps what it has. */
export function toBody(d: Draft): SnmpConfigIn {
  const body: SnmpConfigIn = { enabled: d.enabled, version: d.version };
  if (d.host.trim()) body.host = d.host.trim();
  if (d.port.trim()) body.port = Number(d.port);
  if (d.interval_s.trim()) body.interval_s = Number(d.interval_s);
  if (d.timeout_s.trim()) body.timeout_s = Number(d.timeout_s);
  if (d.version === "2c") {
    if (d.community) body.community = d.community;
  } else {
    if (d.v3_user.trim()) body.v3_user = d.v3_user.trim();
    body.v3_auth_proto = d.v3_auth_proto;
    body.v3_priv_proto = d.v3_priv_proto;
    if (d.v3_auth_key) body.v3_auth_key = d.v3_auth_key;
    if (d.v3_priv_key) body.v3_priv_key = d.v3_priv_key;
  }
  return body;
}

/** Splits a 422 into per-field messages (by `loc`) and whatever is left for the form top. */
function mapErrors(err: unknown): { fields: Partial<Record<FieldKey, string>>; form: string | null } {
  if (!(err instanceof ApiError)) return { fields: {}, form: err instanceof Error ? err.message : "Request failed" };
  const fields: Partial<Record<FieldKey, string>> = {};
  const rest: string[] = [];
  if (err.status === 422 && Array.isArray(err.detail)) {
    for (const item of err.detail as Array<{ loc?: unknown[]; msg?: string }>) {
      const key = item.loc?.[item.loc.length - 1];
      const msg = item.msg ?? "Invalid value";
      if (typeof key === "string" && (FIELD_KEYS as readonly string[]).includes(key)) {
        fields[key as FieldKey] = msg;
      } else rest.push(msg);
    }
    return { fields, form: rest.length ? rest.join("; ") : null };
  }
  if (err.status === 422 && typeof err.detail === "string") {
    const m = /^(community|v3_user|v3_auth_key|v3_priv_key)\b/.exec(err.detail);
    if (m) return { fields: { [m[1]]: err.detail } as Partial<Record<FieldKey, string>>, form: null };
  }
  return { fields: {}, form: err.message };
}

function Spinner() {
  return <span className="snmp__spin" aria-hidden="true" />;
}

type Action = "test" | "poll" | "save" | "remove" | null;

function pollLine(label: string, r: PollResult["lldp"]): string | null {
  return r ? `${label} ${r.resolved} resolved, ${r.unresolved} unresolved` : null;
}

export default function SnmpSection({ nodeId, nodeIp, readOnly, onPolled, onPickModel }: Props) {
  const snmp = useSnmp(nodeId, !readOnly);
  const now = useNow(30_000);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => fromConfig(null));
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Action>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [test, setTest] = useState<SnmpTestResult | { error: string; ok: false } | null>(null);
  const [poll, setPoll] = useState<PollResult | null>(null);
  const [needsModel, setNeedsModel] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (readOnly) return null;

  const idp = `snmp-${nodeId}`;
  const config = snmp.state.status === "ready" ? snmp.state.config : null;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    if ((FIELD_KEYS as readonly string[]).includes(k)) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const open = (c: SnmpConfig | null) => {
    setDraft(fromConfig(c));
    setErrors({});
    setFormError(null);
    setConfirmRemove(false);
    setEditing(true);
  };
  const clearResults = () => {
    setTest(null);
    setPoll(null);
    setNeedsModel(false);
    setActionError(null);
  };

  const save = async (ev: FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setBusy("save");
    setErrors({});
    setFormError(null);
    try {
      await api.putSnmp(nodeId, toBody(draft));
      setEditing(false);
      clearResults();
      snmp.reload();
    } catch (e) {
      const m = mapErrors(e);
      setErrors(m.fields);
      setFormError(m.form);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy("remove");
    try {
      await api.deleteSnmp(nodeId);
      setEditing(false);
      setConfirmRemove(false);
      clearResults();
      snmp.retry();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(null);
    }
  };

  const runTest = async () => {
    if (busy) return;
    clearResults();
    setBusy("test");
    try {
      setTest(await api.testSnmp(nodeId));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setNeedsModel(true);
      else setTest({ ok: false, error: e instanceof Error ? e.message : "Request failed" });
    } finally {
      setBusy(null);
    }
  };

  const runPoll = async () => {
    if (busy) return;
    clearResults();
    setBusy("poll");
    try {
      setPoll(await api.pollSnmp(nodeId));
      snmp.reload();
      onPolled?.();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setNeedsModel(true);
      else setActionError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(null);
    }
  };

  const secretHint = (kept: boolean) => (kept ? "Stored, leave blank to keep" : undefined);
  const kept = !!config?.has_secret;
  const keptV2 = kept && config?.version === "2c" && draft.version === "2c";
  const keptV3 = kept && config?.version === "3" && draft.version === "3";

  const text = (k: FieldKey, label: string, opts: { type?: string; mono?: boolean; placeholder?: string; hint?: string; inputMode?: "numeric" | "decimal" } = {}) => (
    <Field id={`${idp}-${k}`} label={label} error={errors[k]} hint={opts.hint}>
      {(p) => (
        <input
          {...p}
          className={`input${opts.mono ? " input--mono" : ""}`}
          type={opts.type ?? "text"}
          inputMode={opts.inputMode}
          autoComplete={opts.type === "password" ? "new-password" : "off"}
          spellCheck={false}
          placeholder={opts.placeholder}
          value={draft[k]}
          onChange={(e) => set(k, e.target.value)}
        />
      )}
    </Field>
  );

  return (
    <section className="drawer__section snmp" aria-labelledby={`${idp}-h`}>
      <h4 className="drawer__h" id={`${idp}-h`}>
        SNMP
        {config && (
          <span className={`snmp__flag${config.enabled ? "" : " snmp__flag--off"}`}>
            {config.enabled ? "Enabled" : "Disabled"}
          </span>
        )}
      </h4>

      {snmp.state.status === "loading" && (
        <div className="ports__skeleton" role="status" aria-label="Loading SNMP settings">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ports__skeleton-row" />
          ))}
        </div>
      )}

      {snmp.state.status === "error" && (
        <p className="ports__error" role="alert">
          <span>SNMP settings unavailable: {snmp.state.message}</span>
          <button type="button" className="btn btn--secondary" onClick={snmp.retry}>
            Retry
          </button>
        </p>
      )}

      {snmp.state.status === "missing" && !editing && (
        <div className="snmp__empty">
          <p className="drawer__empty">Poll this device read-only over SNMP for ports, LLDP and MAC tables.</p>
          <button type="button" className="btn btn--secondary" onClick={() => open(null)}>
            Set up SNMP
          </button>
        </div>
      )}

      {config && !editing && (
        <>
          <dl className="snmp__summary">
            <div>
              <dt>Version</dt>
              <dd>{config.version}</dd>
            </div>
            <div>
              <dt>Target</dt>
              <dd className="snmp__mono">
                {config.host || nodeIp || "node IP"}:{config.port}
              </dd>
            </div>
            <div>
              <dt>Interval</dt>
              <dd className="num">{config.interval_s}s</dd>
            </div>
            <div>
              <dt>Last poll</dt>
              <dd className="num">{config.last_poll_at ? formatAgo(config.last_poll_at, now) : "never"}</dd>
            </div>
            <div>
              <dt>Last OK</dt>
              <dd className="num">{config.last_ok_at ? formatAgo(config.last_ok_at, now) : "never"}</dd>
            </div>
          </dl>
          {config.last_error && (
            <p className="snmp__error" role="status">
              <span className="snmp__tag">Error</span> {config.last_error}
            </p>
          )}
          <div className="snmp__actions">
            <button type="button" className="btn btn--secondary" disabled={busy !== null} aria-busy={busy === "test"} onClick={() => void runTest()}>
              {busy === "test" && <Spinner />}Test
            </button>
            <button type="button" className="btn btn--secondary" disabled={busy !== null} aria-busy={busy === "poll"} onClick={() => void runPoll()}>
              {busy === "poll" && <Spinner />}Poll now
            </button>
            <button type="button" className="btn btn--secondary" disabled={busy !== null} onClick={() => open(config)}>
              Edit
            </button>
          </div>
        </>
      )}

      {needsModel && (
        <p className="snmp__result" role="status">
          <span className="snmp__tag">Blocked</span> Pick a device model first.{" "}
          {onPickModel && (
            <button type="button" className="snmp__link" onClick={onPickModel}>
              Open the device form
            </button>
          )}
        </p>
      )}
      {actionError && (
        <p className="snmp__result snmp__result--bad" role="alert">
          <span className="snmp__tag">Failed</span> {actionError}
        </p>
      )}
      {test && (
        <p className={`snmp__result${test.ok ? "" : " snmp__result--bad"}`} role="status">
          {test.ok ? (
            <>
              <span className="snmp__tag">OK</span>
              <span>
                {"sys_name" in test && test.sys_name ? `${test.sys_name}, ` : ""}
                <span className="num">{"interfaces" in test ? test.interfaces : 0}</span> interfaces
              </span>
            </>
          ) : (
            <>
              <span className="snmp__tag">Failed</span> {test.error || "No answer"}
            </>
          )}
        </p>
      )}
      {poll && (
        <div className={`snmp__result${poll.ok ? "" : " snmp__result--bad"}`} role="status">
          <span className="snmp__tag">{poll.ok ? "Polled" : "Failed"}</span>
          <div>
            {poll.error && <p className="snmp__line">{poll.error}</p>}
            <p className="snmp__line">
              <span className="num">{poll.ports_matched}</span> ports matched,{" "}
              <span className="num">{(poll.ports_unmatched ?? []).length}</span> unmatched
            </p>
            {[pollLine("LLDP:", poll.lldp), pollLine("MAC:", poll.mac)]
              .filter(Boolean)
              .map((l) => (
                <p key={l} className="snmp__line num">
                  {l}
                </p>
              ))}
          </div>
        </div>
      )}

      {editing && (
        <form className="snmp__form" onSubmit={(e) => void save(e)} noValidate>
          <fieldset className="snmp__fields" disabled={busy !== null}>
            <legend className="sr-only">SNMP settings</legend>
            {formError && (
              <p className="snmp__error" role="alert">
                {formError}
              </p>
            )}
            <label className="check-form__toggle">
              <input type="checkbox" checked={draft.enabled} onChange={(e) => set("enabled", e.target.checked)} />
              Enabled
            </label>
            <div className="field">
              <span className="field__label" id={`${idp}-ver`}>
                Version
              </span>
              <div className="seg" role="radiogroup" aria-labelledby={`${idp}-ver`}>
                {(["2c", "3"] as const).map((v) => (
                  <label key={v} className="seg__opt">
                    <input
                      type="radio"
                      name={`${idp}-version`}
                      value={v}
                      checked={draft.version === v}
                      onChange={() => set("version", v)}
                    />
                    <span>v{v}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="snmp__grid">
              <div className="snmp__wide">
                {text("host", "Host", { mono: true, placeholder: nodeIp || "Node IP" })}
              </div>
              {text("port", "Port", { mono: true, inputMode: "numeric" })}
              {text("interval_s", "Interval (s)", { mono: true, inputMode: "numeric" })}
              {text("timeout_s", "Timeout (s)", { mono: true, inputMode: "decimal" })}
            </div>
            {draft.version === "2c" ? (
              text("community", "Community", { type: "password", mono: true, placeholder: secretHint(keptV2) })
            ) : (
              <>
                {text("v3_user", "User", { mono: true })}
                <div className="snmp__grid">
                  <Field id={`${idp}-auth`} label="Auth protocol">
                    {(p) => (
                      <select
                        {...p}
                        className="select"
                        value={draft.v3_auth_proto}
                        onChange={(e) => set("v3_auth_proto", e.target.value as Draft["v3_auth_proto"])}
                      >
                        <option value="none">None</option>
                        <option value="sha">SHA</option>
                        <option value="sha256">SHA-256</option>
                      </select>
                    )}
                  </Field>
                  {text("v3_auth_key", "Auth key", { type: "password", mono: true, placeholder: secretHint(keptV3) })}
                  <Field id={`${idp}-priv`} label="Privacy protocol">
                    {(p) => (
                      <select
                        {...p}
                        className="select"
                        value={draft.v3_priv_proto}
                        onChange={(e) => set("v3_priv_proto", e.target.value as Draft["v3_priv_proto"])}
                      >
                        <option value="none">None</option>
                        <option value="aes">AES</option>
                        <option value="aes256">AES-256</option>
                      </select>
                    )}
                  </Field>
                  {text("v3_priv_key", "Privacy key", { type: "password", mono: true, placeholder: secretHint(keptV3) })}
                </div>
              </>
            )}
          </fieldset>
          <div className="snmp__actions">
            <button type="submit" className="btn btn--primary" disabled={busy !== null} aria-busy={busy === "save"}>
              {busy === "save" && <Spinner />}Save
            </button>
            <button type="button" className="btn btn--secondary" disabled={busy !== null} onClick={() => setEditing(false)}>
              Cancel
            </button>
            {config && !confirmRemove && (
              <button type="button" className="btn btn--secondary snmp__remove" disabled={busy !== null} onClick={() => setConfirmRemove(true)}>
                Remove
              </button>
            )}
          </div>
          {config && confirmRemove && (
            <p className="snmp__confirm" role="alert">
              <span>Remove SNMP settings and the stored secret?</span>
              <button type="button" className="btn btn--secondary snmp__remove" disabled={busy !== null} aria-busy={busy === "remove"} onClick={() => void remove()}>
                {busy === "remove" && <Spinner />}Confirm remove
              </button>
              <button type="button" className="btn btn--secondary" disabled={busy !== null} onClick={() => setConfirmRemove(false)}>
                Keep
              </button>
            </p>
          )}
        </form>
      )}
    </section>
  );
}
