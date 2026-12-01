import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { AlertTarget, Check } from "../api/types";
import AlertSwitch from "./AlertSwitch";
import AlertsLink from "./AlertsLink";
import MasterNotice from "./MasterNotice";
import type { AlertDraft, AlertErrors } from "./validateAlert";
import "./alerts.css";

export interface AlertSettings extends AlertDraft {
  recovery: boolean;
  /** "all" sends to every enabled target (stored as null). */
  target_mode: "all" | "some";
  target_ids: number[];
}

export function alertSettingsFrom(c?: Check): AlertSettings {
  return {
    enabled: c?.alert_enabled ?? false,
    threshold: String(c?.alert_threshold ?? 3),
    recovery: c?.alert_recovery ?? true,
    cooldown_min: String((c?.alert_cooldown_s ?? 900) / 60),
    quiet_start: c?.alert_quiet_start ?? "",
    quiet_end: c?.alert_quiet_end ?? "",
    target_mode: c?.alert_target_ids == null ? "all" : "some",
    target_ids: c?.alert_target_ids ?? [],
  };
}

export function alertSettingsBody(s: AlertSettings) {
  return {
    alert_enabled: s.enabled,
    alert_threshold: Number(s.threshold),
    alert_recovery: s.recovery,
    alert_cooldown_s: Math.round(Number(s.cooldown_min) * 60),
    alert_quiet_start: s.quiet_start || null,
    alert_quiet_end: s.quiet_end || null,
    alert_target_ids: s.target_mode === "all" ? null : s.target_ids,
  };
}

interface Props {
  idPrefix: string;
  value: AlertSettings;
  onChange: (next: AlertSettings) => void;
  errors?: AlertErrors;
  disabled?: boolean;
}

type Targets = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; list: AlertTarget[] };

export default function AlertSettingsFields({ idPrefix, value, onChange, errors = {}, disabled }: Props) {
  const [targets, setTargets] = useState<Targets>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => api.alerts.targets.list())
      .then((list) => live && setTargets({ status: "ready", list: Array.isArray(list) ? list : [] }))
      .catch((e: unknown) => live && setTargets({ status: "error", message: e instanceof Error ? e.message : "Request failed" }));
    return () => {
      live = false;
    };
  }, [attempt]);

  const set = (patch: Partial<AlertSettings>) => onChange({ ...value, ...patch });
  const off = !value.enabled || Boolean(disabled);
  const id = (s: string) => `${idPrefix}-al-${s}`;
  const toggleTarget = (tid: number) =>
    set({ target_ids: value.target_ids.includes(tid) ? value.target_ids.filter((x) => x !== tid) : [...value.target_ids, tid] });

  return (
    <fieldset className="al-fields" disabled={disabled}>
      <legend>Alerts</legend>
      <MasterNotice />
      <div className="al-fields__row">
        <AlertSwitch checked={value.enabled} onChange={(enabled) => set({ enabled })} label="Alert me" text="Alert me" disabled={disabled} />
      </div>

      <fieldset className="al-fields__inner" disabled={off} aria-label="Alert settings">
        <div className="field">
          <label className="field__label" htmlFor={id("threshold")}>
            Alert after N failed checks
          </label>
          <input
            id={id("threshold")}
            className="input num"
            type="number"
            min={1}
            max={20}
            inputMode="numeric"
            value={value.threshold}
            aria-invalid={errors.threshold ? true : undefined}
            aria-describedby={errors.threshold ? id("threshold-error") : undefined}
            onChange={(e) => set({ threshold: e.target.value })}
          />
          {errors.threshold && (
            <p id={id("threshold-error")} className="field__error">
              {errors.threshold}
            </p>
          )}
        </div>

        <label className="check-form__toggle">
          <input type="checkbox" checked={value.recovery} onChange={(e) => set({ recovery: e.target.checked })} />
          <span>Send recovery</span>
        </label>

        <div className="field">
          <label className="field__label" htmlFor={id("cooldown")}>
            Cooldown (minutes)
          </label>
          <input
            id={id("cooldown")}
            className="input num"
            type="number"
            min={0}
            max={1440}
            inputMode="numeric"
            value={value.cooldown_min}
            aria-invalid={errors.cooldown ? true : undefined}
            aria-describedby={errors.cooldown ? id("cooldown-error") : undefined}
            onChange={(e) => set({ cooldown_min: e.target.value })}
          />
          {errors.cooldown && (
            <p id={id("cooldown-error")} className="field__error">
              {errors.cooldown}
            </p>
          )}
        </div>

        <div className="field">
          <span className="field__label" id={id("quiet-label")}>
            Quiet hours
          </span>
          <div className="al-fields__row" role="group" aria-labelledby={id("quiet-label")}>
            <label>
              <span>From</span>
              <input
                type="time"
                className="input num"
                value={value.quiet_start}
                aria-invalid={errors.quiet ? true : undefined}
                aria-describedby={errors.quiet ? id("quiet-error") : undefined}
                onChange={(e) => set({ quiet_start: e.target.value })}
              />
            </label>
            <label>
              <span>To</span>
              <input
                type="time"
                className="input num"
                value={value.quiet_end}
                aria-invalid={errors.quiet ? true : undefined}
                aria-describedby={errors.quiet ? id("quiet-error") : undefined}
                onChange={(e) => set({ quiet_end: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={!value.quiet_start && !value.quiet_end}
              onClick={() => set({ quiet_start: "", quiet_end: "" })}
            >
              No quiet hours
            </button>
          </div>
          {errors.quiet && (
            <p id={id("quiet-error")} className="field__error">
              {errors.quiet}
            </p>
          )}
        </div>

        <div className="field" role="radiogroup" aria-labelledby={id("targets-label")}>
          <span className="field__label" id={id("targets-label")}>
            Send to
          </span>
          <div className="al-fields__row">
            <label>
              <input type="radio" name={id("mode")} checked={value.target_mode === "all"} onChange={() => set({ target_mode: "all" })} />
              <span>All targets</span>
            </label>
            <label>
              <input type="radio" name={id("mode")} checked={value.target_mode === "some"} onChange={() => set({ target_mode: "some" })} />
              <span>Only these</span>
            </label>
          </div>
          {targets.status === "loading" && (
            <p className="al-fields__note" role="status" aria-busy="true">
              Loading targets
            </p>
          )}
          {targets.status === "error" && (
            <p className="al-fields__note" role="alert">
              Could not load targets: {targets.message}{" "}
              <button type="button" className="btn btn--secondary" onClick={() => setAttempt((n) => n + 1)}>
                Retry
              </button>
            </p>
          )}
          {targets.status === "ready" && targets.list.length === 0 && (
            <p className="al-fields__note">
              No targets yet. Add one in <AlertsLink>Alerts</AlertsLink>.
            </p>
          )}
          {targets.status === "ready" && targets.list.length > 0 && value.target_mode === "some" && (
            <ul className="al-fields__targets">
              {targets.list.map((t) => (
                <li key={t.id}>
                  <label>
                    <input type="checkbox" checked={value.target_ids.includes(t.id)} onChange={() => toggleTarget(t.id)} />
                    <span>
                      {t.name}
                      {t.enabled ? "" : " (off)"}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      </fieldset>
    </fieldset>
  );
}
