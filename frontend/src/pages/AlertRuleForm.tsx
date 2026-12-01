import { useId, useMemo, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { AlertRule, AlertRuleCreate, AlertRuleScope, AlertTarget, ServiceRow } from "../api/types";
import Dialog from "../models/Dialog";

const NAME_MAX = 80;

const SCOPES: { value: AlertRuleScope; label: string }[] = [
  { value: "everything", label: "Everything" },
  { value: "zone", label: "Zone" },
  { value: "tag", label: "Tag" },
  { value: "service", label: "Service" },
];

export const serviceLabel = (s: ServiceRow) => `${s.node_name} - ${s.kind} ${s.target}`;

type Errors = Partial<Record<"name" | "scope" | "targets", string>>;

export default function AlertRuleForm({
  rule,
  services,
  targets,
  onClose,
  onSaved,
}: {
  rule: AlertRule | null;
  services: ServiceRow[];
  targets: AlertTarget[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const uid = useId();
  const id = (s: string) => `${uid}-${s}`;
  const [name, setName] = useState(rule?.name ?? "");
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [scope, setScope] = useState<AlertRuleScope>(rule?.scope ?? "everything");
  const [zoneId, setZoneId] = useState(rule?.zone_id != null ? String(rule.zone_id) : "");
  const [tag, setTag] = useState(rule?.tag ?? "");
  const [checkId, setCheckId] = useState(rule?.check_id != null ? String(rule.check_id) : "");
  const [onlyThese, setOnlyThese] = useState(rule?.target_ids != null);
  const [picked, setPicked] = useState<Set<number>>(new Set(rule?.target_ids ?? []));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const zones = useMemo(() => {
    const seen = new Map<number, string>();
    for (const s of services) {
      if (s.zone_id != null && !seen.has(s.zone_id)) seen.set(s.zone_id, `${s.zone_name ?? `Zone #${s.zone_id}`} (${s.canvas_name})`);
    }
    return [...seen];
  }, [services]);

  function togglePicked(tid: number, on: boolean) {
    setPicked((p) => {
      const n = new Set(p);
      if (on) n.add(tid);
      else n.delete(tid);
      return n;
    });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmed = name.trim();
    const errs: Errors = {};
    if (!trimmed) errs.name = "Give the rule a name.";
    else if (trimmed.length > NAME_MAX) errs.name = `Keep the name to ${NAME_MAX} characters.`;
    if (scope === "zone" && !zoneId) errs.scope = "Pick a zone.";
    if (scope === "tag" && !tag.trim()) errs.scope = "Enter a tag.";
    if (scope === "service" && !checkId) errs.scope = "Pick a service.";
    if (onlyThese && picked.size === 0) errs.targets = "Tick at least one target.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const body: AlertRuleCreate = {
      name: trimmed,
      enabled,
      scope,
      zone_id: scope === "zone" ? Number(zoneId) : null,
      tag: scope === "tag" ? tag.trim().toLowerCase() : null,
      check_id: scope === "service" ? Number(checkId) : null,
      target_ids: onlyThese ? [...picked].sort((a, b) => a - b) : null,
    };
    setSaving(true);
    try {
      if (rule) await api.alerts.rules.update(rule.id, body);
      else await api.alerts.rules.create(body);
      onSaved();
    } catch (err) {
      setFormError(err instanceof ApiError || err instanceof Error ? err.message : "Could not save the rule");
      setSaving(false);
    }
  }

  const scopeDesc = errors.scope ? id("scope-err") : undefined;
  return (
    <Dialog title={rule ? "Edit alert rule" : "Add alert rule"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        <div className="mdialog__field">
          <label htmlFor={id("name")}>Name</label>
          <input
            id={id("name")}
            className="mdialog__input"
            value={name}
            autoComplete="off"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? id("name-err") : undefined}
            onChange={(e) => setName(e.target.value)}
          />
          {errors.name && (
            <span id={id("name-err")} className="mdialog__error">
              {errors.name}
            </span>
          )}
        </div>
        <label className="mdialog__check" htmlFor={id("enabled")}>
          <input id={id("enabled")} type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Enabled
        </label>

        <fieldset className="al-rules-fieldset">
          <legend>Scope</legend>
          <div className="al-rules-choices">
            {SCOPES.map((s) => (
              <label key={s.value} className="mdialog__check">
                <input
                  type="radio"
                  name={id("scope")}
                  value={s.value}
                  checked={scope === s.value}
                  onChange={() => {
                    setScope(s.value);
                    setErrors((p) => ({ ...p, scope: undefined }));
                  }}
                />
                {s.label}
              </label>
            ))}
          </div>
          {scope === "zone" && (
            <select
              aria-label="Zone"
              className="mdialog__input"
              value={zoneId}
              disabled={zones.length === 0}
              aria-describedby={scopeDesc}
              aria-invalid={errors.scope ? true : undefined}
              onChange={(e) => setZoneId(e.target.value)}
            >
              {zones.length === 0 ? (
                <option value="">No zones yet</option>
              ) : (
                <>
                  <option value="">Choose a zone</option>
                  {zones.map(([zid, label]) => (
                    <option key={zid} value={zid}>
                      {label}
                    </option>
                  ))}
                </>
              )}
            </select>
          )}
          {scope === "tag" && (
            <input
              aria-label="Tag"
              className="mdialog__input"
              value={tag}
              autoComplete="off"
              aria-describedby={scopeDesc}
              aria-invalid={errors.scope ? true : undefined}
              onChange={(e) => setTag(e.target.value)}
            />
          )}
          {scope === "service" && (
            <select
              aria-label="Service"
              className="mdialog__input"
              value={checkId}
              disabled={services.length === 0}
              aria-describedby={scopeDesc}
              aria-invalid={errors.scope ? true : undefined}
              onChange={(e) => setCheckId(e.target.value)}
            >
              {services.length === 0 ? (
                <option value="">No services yet</option>
              ) : (
                <>
                  <option value="">Choose a service</option>
                  {services.map((s) => (
                    <option key={s.check_id} value={s.check_id}>
                      {serviceLabel(s)}
                    </option>
                  ))}
                </>
              )}
            </select>
          )}
          {errors.scope && (
            <span id={id("scope-err")} className="mdialog__error">
              {errors.scope}
            </span>
          )}
        </fieldset>

        <fieldset className="al-rules-fieldset" aria-describedby={errors.targets ? id("targets-err") : undefined}>
          <legend>Targets</legend>
          <div className="al-rules-choices">
            <label className="mdialog__check">
              <input type="radio" name={id("targets")} checked={!onlyThese} onChange={() => setOnlyThese(false)} />
              All enabled targets
            </label>
            <label className="mdialog__check">
              <input type="radio" name={id("targets")} checked={onlyThese} onChange={() => setOnlyThese(true)} />
              Only these
            </label>
          </div>
          {onlyThese &&
            (targets.length === 0 ? (
              <span className="mdialog__hint al-hint">No targets yet</span>
            ) : (
              <div className="al-rules-choices al-rules-choices--list">
                {targets.map((t) => (
                  <label key={t.id} className="mdialog__check">
                    <input type="checkbox" checked={picked.has(t.id)} onChange={(e) => togglePicked(t.id, e.target.checked)} />
                    {t.name}
                  </label>
                ))}
              </div>
            ))}
          {errors.targets && (
            <span id={id("targets-err")} className="mdialog__error">
              {errors.targets}
            </span>
          )}
        </fieldset>

        {formError && (
          <p role="alert" className="mdialog__error">
            {formError}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {rule ? "Save rule" : "Create rule"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
