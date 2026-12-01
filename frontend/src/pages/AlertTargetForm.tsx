import { useId, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { AlertTarget, AlertTargetCreate, AlertTargetKind, AlertTargetSecret } from "../api/types";
import Dialog from "../models/Dialog";

export const TARGET_KIND_LABEL: Record<AlertTargetKind, string> = {
  log: "Log only",
  webhook: "Webhook",
  discord: "Discord",
  slack: "Slack",
  telegram: "Telegram",
  ntfy: "ntfy",
  gotify: "Gotify",
  smtp: "Email (SMTP)",
};
export const TARGET_KINDS = Object.keys(TARGET_KIND_LABEL) as AlertTargetKind[];

type FieldType = "text" | "number" | "url" | "email" | "checkbox";
interface Field {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  default?: string;
}

const CONFIG_FIELDS: Record<AlertTargetKind, Field[]> = {
  log: [],
  webhook: [],
  discord: [],
  slack: [],
  telegram: [{ key: "chat_id", label: "Chat ID", type: "text", required: true }],
  ntfy: [
    { key: "server", label: "Server", type: "url", required: true, default: "https://ntfy.sh" },
    { key: "topic", label: "Topic", type: "text", required: true },
  ],
  gotify: [{ key: "server", label: "Server", type: "url", required: true }],
  smtp: [
    { key: "host", label: "Host", type: "text", required: true },
    { key: "port", label: "Port", type: "number", required: true, default: "587" },
    { key: "username", label: "Username", type: "text" },
    { key: "from", label: "From address", type: "email", required: true },
    { key: "to", label: "To address", type: "email", required: true },
    { key: "starttls", label: "Use STARTTLS", type: "checkbox", default: "true" },
  ],
};

const SECRET_FIELD: Record<AlertTargetKind, { key: keyof AlertTargetSecret; label: string; required: boolean } | null> = {
  log: null,
  webhook: { key: "url", label: "Webhook URL", required: true },
  discord: { key: "url", label: "Webhook URL", required: true },
  slack: { key: "url", label: "Webhook URL", required: true },
  telegram: { key: "token", label: "Bot token", required: true },
  ntfy: { key: "token", label: "Access token (optional)", required: false },
  gotify: { key: "token", label: "Application token", required: true },
  smtp: { key: "password", label: "Password", required: false },
};

function initial(kind: AlertTargetKind, config: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of CONFIG_FIELDS[kind]) {
    const v = config[f.key];
    out[f.key] = v === undefined || v === null ? (f.default ?? "") : String(v);
  }
  return out;
}

function buildConfig(kind: AlertTargetKind, v: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of CONFIG_FIELDS[kind]) {
    const raw = (v[f.key] ?? "").trim();
    if (f.type === "checkbox") out[f.key] = raw === "true";
    else if (!raw) continue;
    else if (f.type === "number") out[f.key] = Number(raw);
    else out[f.key] = raw;
  }
  return out;
}

export default function AlertTargetForm({
  target,
  onClose,
  onSaved,
}: {
  target: AlertTarget | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const uid = useId();
  const editing = target !== null;
  const [kind, setKind] = useState<AlertTargetKind>(target?.kind ?? "telegram");
  const [name, setName] = useState(target?.name ?? "");
  const [values, setValues] = useState(() => initial(target?.kind ?? "telegram", target?.config ?? {}));
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fields = CONFIG_FIELDS[kind];
  const secretField = SECRET_FIELD[kind];
  const id = (s: string) => `${uid}-${s}`;

  function changeKind(next: AlertTargetKind) {
    setKind(next);
    setValues(initial(next, {}));
    setSecret("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give the target a name.");
    for (const f of fields) {
      if (f.required && !(values[f.key] ?? "").trim()) return setError(`${f.label} is required.`);
      if (f.type === "number" && (values[f.key] ?? "").trim() && !Number.isFinite(Number(values[f.key])))
        return setError(`${f.label} must be a number.`);
    }
    const typed = secret.trim();
    if (secretField?.required && !editing && !typed) return setError(`${secretField.label} is required.`);
    const secretBody: AlertTargetSecret | undefined = secretField && typed ? { [secretField.key]: typed } : undefined;
    const config = buildConfig(kind, values);
    setSaving(true);
    try {
      if (target) {
        await api.alerts.targets.update(target.id, {
          name: name.trim(),
          config,
          ...(secretBody ? { secret: secretBody } : {}),
        });
      } else {
        const body: AlertTargetCreate = {
          name: name.trim(),
          kind,
          ...(fields.length ? { config } : {}),
          ...(secretBody ? { secret: secretBody } : {}),
        };
        await api.alerts.targets.create(body);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not save the target");
      setSaving(false);
    }
  }

  return (
    <Dialog title={editing ? "Edit alert target" : "Add alert target"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        <label className="mdialog__field" htmlFor={id("kind")}>
          Kind
          <select
            id={id("kind")}
            className="mdialog__input"
            value={kind}
            disabled={editing}
            onChange={(e) => changeKind(e.target.value as AlertTargetKind)}
          >
            {TARGET_KINDS.map((k) => (
              <option key={k} value={k}>
                {TARGET_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="mdialog__field" htmlFor={id("name")}>
          Name
          <input id={id("name")} className="mdialog__input" value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
        {fields.map((f) =>
          f.type === "checkbox" ? (
            <label key={f.key} className="mdialog__check" htmlFor={id(f.key)}>
              <input
                id={id(f.key)}
                type="checkbox"
                checked={values[f.key] === "true"}
                onChange={(e) => setValues((p) => ({ ...p, [f.key]: String(e.target.checked) }))}
              />
              {f.label}
            </label>
          ) : (
            <label key={f.key} className="mdialog__field" htmlFor={id(f.key)}>
              {f.label}
              <input
                id={id(f.key)}
                className="mdialog__input"
                type={f.type}
                value={values[f.key] ?? ""}
                autoComplete="off"
                onChange={(e) => setValues((p) => ({ ...p, [f.key]: e.target.value }))}
              />
            </label>
          ),
        )}
        {secretField && (
          <label className="mdialog__field" htmlFor={id("secret")}>
            {secretField.label}
            <input
              id={id("secret")}
              className="mdialog__input"
              type="password"
              value={secret}
              autoComplete="new-password"
              placeholder={editing ? "Unchanged" : undefined}
              onChange={(e) => setSecret(e.target.value)}
            />
          </label>
        )}
        {kind === "log" && <p className="mdialog__hint al-hint">Writes each alert to the server log. Nothing is sent out.</p>}
        {error && (
          <p role="alert" className="mdialog__error">
            {error}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            Save target
          </button>
        </div>
      </form>
    </Dialog>
  );
}
