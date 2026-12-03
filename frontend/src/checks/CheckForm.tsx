import { useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Check, CheckCreate, CheckKind } from "../api/types";
import AlertSettingsFields, {
  alertSettingsBody,
  alertSettingsFrom,
  type AlertSettings,
} from "../alerts/AlertSettingsFields";
import { validateAlert, type AlertErrors } from "../alerts/validateAlert";
import Field from "../canvas/Field";
import {
  validateCheck,
  type CheckDraft,
  type CheckErrors,
  type CheckField,
} from "./validateCheck";

const KINDS: { value: CheckKind; label: string }[] = [
  { value: "icmp", label: "Ping" },
  { value: "tcp", label: "TCP" },
  { value: "http", label: "HTTP" },
];

interface Props {
  nodeId: number;
  check?: Check;
  defaultTarget?: string;
  onSaved: (c: Check) => void;
  onCancel: () => void;
}

const str = (v: number | string | null | undefined) =>
  v == null ? "" : String(v);

function toBody(d: CheckDraft, enabled: boolean): CheckCreate {
  return {
    kind: d.kind,
    target: d.target.trim(),
    port: d.kind === "tcp" ? Number(d.port) : null,
    expect_status:
      d.kind === "http" && d.expect_status.trim()
        ? Number(d.expect_status)
        : null,
    keyword: d.kind === "http" && d.keyword.trim() ? d.keyword.trim() : null,
    interval_s: Number(d.interval_s),
    timeout_s: Number(d.timeout_s),
    enabled,
  };
}

const FIELDS = new Set<string>([
  "kind",
  "target",
  "port",
  "expect_status",
  "keyword",
  "interval_s",
  "timeout_s",
]);

/** Map a FastAPI 422 detail array onto form fields; the rest becomes a form message. */
function serverErrors(err: unknown): { fields: CheckErrors; form: string } {
  if (!(err instanceof ApiError))
    return { fields: {}, form: "Could not reach the server." };
  const fields: CheckErrors = {};
  const rest: string[] = [];
  if (Array.isArray(err.detail)) {
    for (const item of err.detail as { loc?: unknown[]; msg?: unknown }[]) {
      const key = Array.isArray(item?.loc)
        ? String(item.loc[item.loc.length - 1])
        : "";
      const msg = typeof item?.msg === "string" ? item.msg : "Invalid value.";
      if (FIELDS.has(key) && !fields[key as CheckField])
        fields[key as CheckField] = msg;
      else rest.push(msg);
    }
    return { fields, form: rest.join("; ") };
  }
  return { fields, form: err.message };
}

export default function CheckForm({
  nodeId,
  check,
  defaultTarget = "",
  onSaved,
  onCancel,
}: Props) {
  const [draft, setDraft] = useState<CheckDraft>(() => ({
    kind: check?.kind ?? "icmp",
    target: check?.target ?? defaultTarget,
    port: str(check?.port),
    expect_status: str(check?.expect_status),
    keyword: str(check?.keyword),
    interval_s: str(check?.interval_s ?? 60),
    timeout_s: str(check?.timeout_s ?? 5),
  }));
  const [enabled, setEnabled] = useState(check?.enabled ?? true);
  const [alert, setAlert] = useState<AlertSettings>(() => alertSettingsFrom(check));
  const [alertErrors, setAlertErrors] = useState<AlertErrors>({});
  const [errors, setErrors] = useState<CheckErrors>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const uid = `chk-${check?.id ?? "new"}`;
  const remote = check?.source === "agent";

  const set = (k: CheckField) => (e: { target: { value: string } }) => {
    setDraft((d) => ({ ...d, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = remote ? {} : validateCheck(draft);
    const alertFound = validateAlert(alert);
    setAlertErrors(alertFound);
    if (Object.keys(found).length || Object.keys(alertFound).length) {
      setErrors(found);
      setFormError("");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const alertBody = alertSettingsBody(alert);
      const saved = remote
        ? await api.checks.update(check.id, { enabled, ...alertBody })
        : check
          ? await api.checks.update(check.id, { ...toBody(draft, enabled), ...alertBody })
          : await api.checks.create(nodeId, { ...toBody(draft, enabled), ...alertBody });
      onSaved(saved);
    } catch (err) {
      const { fields, form } = serverErrors(err);
      setErrors(fields);
      setFormError(form);
      setBusy(false);
    }
  }

  return (
    <form
      className="check-form"
      onSubmit={submit}
      noValidate
      aria-label={check ? "Edit check" : "Add check"}
    >
      {remote && (
        <>
          <p className="checks__note">
            Probe settings come from GRIDHAVEN_CHECKS on the agent. Only the switch and alerts can change here.
          </p>
          <label className="check-form__toggle">
            <input
              type="checkbox"
              checked={enabled}
              disabled={busy}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>Enabled</span>
          </label>
        </>
      )}
      {!remote && (
        <>
      <fieldset className="check-form__kind" disabled={busy}>
        <legend className="field__label">Kind</legend>
        <div className="seg">
          {KINDS.map((k) => (
            <label key={k.value} className="seg__opt">
              <input
                type="radio"
                name={`${uid}-kind`}
                value={k.value}
                checked={draft.kind === k.value}
                onChange={() => {
                  setDraft((d) => ({ ...d, kind: k.value }));
                  setErrors({});
                }}
              />
              <span>{k.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="check-form__fields" disabled={busy}>
        <Field id={`${uid}-target`} label="Target" error={errors.target}>
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              value={draft.target}
              onChange={set("target")}
              placeholder={
                draft.kind === "http" ? "https://host/path" : "host or IP"
              }
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
        {draft.kind === "tcp" && (
          <Field id={`${uid}-port`} label="Port" error={errors.port}>
            {(p) => (
              <input
                {...p}
                className="input num"
                inputMode="numeric"
                value={draft.port}
                onChange={set("port")}
              />
            )}
          </Field>
        )}
        {draft.kind === "http" && (
          <>
            <Field
              id={`${uid}-status`}
              label="Expected status"
              error={errors.expect_status}
              hint="Blank accepts any 2xx or 3xx."
            >
              {(p) => (
                <input
                  {...p}
                  className="input num"
                  inputMode="numeric"
                  value={draft.expect_status}
                  onChange={set("expect_status")}
                />
              )}
            </Field>
            <Field id={`${uid}-keyword`} label="Keyword" error={errors.keyword}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  value={draft.keyword}
                  onChange={set("keyword")}
                />
              )}
            </Field>
          </>
        )}
        <div className="check-form__pair">
          <Field
            id={`${uid}-interval`}
            label="Interval (s)"
            error={errors.interval_s}
          >
            {(p) => (
              <input
                {...p}
                className="input num"
                inputMode="numeric"
                value={draft.interval_s}
                onChange={set("interval_s")}
              />
            )}
          </Field>
          <Field
            id={`${uid}-timeout`}
            label="Timeout (s)"
            error={errors.timeout_s}
          >
            {(p) => (
              <input
                {...p}
                className="input num"
                inputMode="numeric"
                value={draft.timeout_s}
                onChange={set("timeout_s")}
              />
            )}
          </Field>
        </div>
        <label className="check-form__toggle">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>Enabled</span>
        </label>
      </fieldset>
        </>
      )}

      <AlertSettingsFields
        idPrefix={uid}
        value={alert}
        onChange={(next) => {
          setAlert(next);
          setAlertErrors({});
        }}
        errors={alertErrors}
        disabled={busy}
      />

      {formError && (
        <p className="field__error" role="alert">
          {formError}
        </p>
      )}
      <div className="editor-form__actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Saving" : "Save check"}
        </button>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
