import { useId, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Node, UpsOut } from "../api/types";
import { messageOf } from "../domains/common";
import { DeviceSelect, Field, describedBy, rangeError } from "../ops/FormBits";
import { parseNumber } from "../ops/opsFormat";
import Dialog from "../models/Dialog";

type Key = "node" | "name" | "load" | "battery" | "runtime" | "warn";
type Errors = Partial<Record<Key, string>>;

const text = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

export default function UpsForm({
  ups,
  nodes,
  onClose,
  onSaved,
}: {
  ups: UpsOut | null;
  nodes: Node[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const uid = useId();
  const [node, setNode] = useState(ups ? String(ups.node_id) : "");
  const [name, setName] = useState(ups?.name ?? "");
  const [load, setLoad] = useState(text(ups?.load_pct));
  const [battery, setBattery] = useState(text(ups?.battery_pct));
  const [runtime, setRuntime] = useState(text(ups?.runtime_s));
  const [warn, setWarn] = useState(String(ups?.warn_runtime_s ?? 600));
  const [onBattery, setOnBattery] = useState(ups?.on_battery ?? false);
  const [notes, setNotes] = useState(ups?.notes ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const loadN = parseNumber(load);
    const batteryN = parseNumber(battery);
    const runtimeN = parseNumber(runtime);
    const warnN = parseNumber(warn);
    const next: Errors = {
      node: !ups && !node ? "Choose a device" : undefined,
      name: !name.trim() ? "Name is required" : undefined,
      load: rangeError("Load", loadN, 0, 100),
      battery: rangeError("Battery", batteryN, 0, 100),
      runtime: rangeError("Runtime", runtimeN, 0),
      warn: rangeError("Warn below", warnN, 0, undefined, true),
    };
    if (Object.values(next).some(Boolean)) {
      setErrors(next);
      return;
    }
    setErrors({});
    setApiError(null);
    setBusy(true);
    const body = {
      name: name.trim(),
      load_pct: loadN as number | null,
      battery_pct: batteryN as number | null,
      runtime_s: runtimeN as number | null,
      warn_runtime_s: warnN as number,
      on_battery: onBattery,
      notes,
    };
    try {
      if (ups) await api.updateUps(ups.id, body);
      else await api.createUps({ node_id: Number(node), ...body });
      onSaved();
    } catch (err) {
      setApiError(messageOf(err));
      setBusy(false);
    }
  }

  const id = (k: string) => `${uid}-${k}`;
  const num = (k: Key, label: string, value: string, set: (v: string) => void) => (
    <Field id={id(k)} label={label} error={errors[k]}>
      <input
        id={id(k)}
        className="mdialog__input ops-mono"
        inputMode="decimal"
        value={value}
        aria-invalid={errors[k] ? true : undefined}
        aria-describedby={describedBy(id(k), errors[k])}
        onChange={(e) => set(e.target.value)}
      />
    </Field>
  );

  return (
    <Dialog title={ups ? "Edit UPS" : "New UPS"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        <DeviceSelect
          id={id("node")}
          nodes={nodes}
          value={node}
          onChange={setNode}
          disabled={ups !== null}
          error={errors.node}
        />
        <Field id={id("name")} label="Name" error={errors.name}>
          <input
            id={id("name")}
            className="mdialog__input ops-mono"
            value={name}
            placeholder="ups-main"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy(id("name"), errors.name)}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="ops-pair">
          {num("load", "Load in %", load, setLoad)}
          {num("battery", "Battery in %", battery, setBattery)}
        </div>
        <div className="ops-pair">
          {num("runtime", "Runtime in seconds", runtime, setRuntime)}
          {num("warn", "Warn below, in seconds", warn, setWarn)}
        </div>
        <label className="ops-check-field" htmlFor={id("batt")}>
          <input
            id={id("batt")}
            type="checkbox"
            checked={onBattery}
            onChange={(e) => setOnBattery(e.target.checked)}
          />
          Running on battery
        </label>
        <Field id={id("notes")} label="Notes">
          <textarea
            id={id("notes")}
            className="mdialog__input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        {apiError && (
          <p role="alert" className="form-error">
            {apiError}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {ups ? "Save UPS" : "Create UPS"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
