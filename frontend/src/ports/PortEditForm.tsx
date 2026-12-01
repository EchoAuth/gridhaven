import { useId, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Node, PortRow, PortState, PortUpdate } from "../api/types";
import "./ports.css";

const STATES: PortState[] = ["up", "down", "disabled", "unknown"];
const STATE_LABEL: Record<PortState, string> = { up: "Up", down: "Down", disabled: "Disabled", unknown: "Unknown" };

type FieldName = "speed" | "poe" | "vlan" | "tagged" | "description" | "peerPort";
type Errors = Partial<Record<FieldName, string>>;

interface Values {
  state: PortState;
  speed: string;
  poe: string;
  vlan: string;
  tagged: string;
  description: string;
  peer: string;
  peerPort: string;
}

const initial = (r: PortRow): Values => ({
  state: r.state,
  speed: r.speed_mbps != null ? String(r.speed_mbps) : "",
  poe: r.poe_watts != null ? String(r.poe_watts) : "",
  vlan: r.vlan_id != null ? String(r.vlan_id) : "",
  tagged: r.tagged_vlans.join(", "),
  description: r.description,
  peer: r.connected ? String(r.connected.node_id) : "",
  peerPort: r.connected?.port_key ?? "",
});

const INT = /^\d+$/;
const vlanOk = (n: number) => n >= 1 && n <= 4094;

/** Server detail (string, or a list of validation items) as one line. */
function detailText(e: unknown): string {
  if (e instanceof ApiError) {
    const d = e.detail;
    if (typeof d === "string" && d) return d;
    if (Array.isArray(d)) {
      const msgs = d.map((i) => (i && typeof i === "object" && "msg" in i ? String((i as { msg: unknown }).msg) : ""));
      const joined = msgs.filter(Boolean).join("; ");
      if (joined) return joined;
    }
    return e.message;
  }
  return e instanceof Error ? e.message : "Request failed";
}

interface Parsed {
  errors: Errors;
  update: PortUpdate;
}

/** Validates like the backend and returns only the fields that differ from `row`. */
export function parseForm(row: PortRow, v: Values): Parsed {
  const errors: Errors = {};
  const update: PortUpdate = {};

  if (v.state !== row.state) update.state = v.state;

  const speed = v.speed.trim();
  if (speed !== (row.speed_mbps != null ? String(row.speed_mbps) : "")) {
    if (speed === "") update.speed_mbps = null;
    else if (!INT.test(speed) || Number(speed) <= 0) errors.speed = "Speed must be a whole number above 0";
    else update.speed_mbps = Number(speed);
  }

  const poe = v.poe.trim();
  if (row.poe_capable && poe !== (row.poe_watts != null ? String(row.poe_watts) : "")) {
    if (poe === "") update.poe_watts = null;
    else if (!/^\d+(\.\d+)?$/.test(poe) || Number(poe) > 100) errors.poe = "PoE must be between 0 and 100 W";
    else update.poe_watts = Number(poe);
  }

  const vlan = v.vlan.trim();
  if (vlan !== (row.vlan_id != null ? String(row.vlan_id) : "")) {
    if (vlan === "") update.vlan_id = null;
    else if (!INT.test(vlan) || !vlanOk(Number(vlan))) errors.vlan = "VLAN must be between 1 and 4094";
    else update.vlan_id = Number(vlan);
  }

  const parts = v.tagged
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const bad = parts.some((s) => !INT.test(s) || !vlanOk(Number(s)));
  const nums = parts.map(Number);
  if (bad) errors.tagged = "Each tagged VLAN must be between 1 and 4094";
  else if (new Set(nums).size !== nums.length) errors.tagged = "Tagged VLANs must be unique";
  else if (nums.join(",") !== row.tagged_vlans.join(",")) update.tagged_vlans = nums;

  if (v.description !== row.description) {
    if (v.description.length > 120) errors.description = "Description is at most 120 characters";
    else update.description = v.description;
  }

  const peerBefore = row.connected ? String(row.connected.node_id) : "";
  if (v.peer !== peerBefore) update.connected_node_id = v.peer === "" ? null : Number(v.peer);

  const pp = v.peerPort.trim();
  if (pp !== (row.connected?.port_key ?? "")) {
    if (pp.length > 48) errors.peerPort = "Peer port is at most 48 characters";
    else update.connected_port_key = pp === "" ? null : pp;
  }

  return { errors, update };
}

interface PortEditFormProps {
  nodeId: number;
  row: PortRow;
  /** Canvas devices the port can be cabled to. */
  nodes: Node[];
  onSaved: () => void;
  onCancel: () => void;
}

export default function PortEditForm({ nodeId, row, nodes, onSaved, onCancel }: PortEditFormProps) {
  const uid = useId();
  const [values, setValues] = useState<Values>(() => initial(row));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);
  const hasManual = row.sources.some((s) => s.source === "manual");
  const peers = nodes.filter((n) => n.id !== nodeId).sort((a, b) => a.label.localeCompare(b.label));

  const set = <K extends keyof Values>(k: K, v: Values[K]) => {
    setValues((cur) => ({ ...cur, [k]: v }));
    setFormError(null);
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    const { errors: errs, update } = parseForm(row, values);
    setErrors(errs);
    if (Object.keys(errs).length) {
      setFormError(null);
      return;
    }
    if (Object.keys(update).length === 0) {
      setFormError("No changes to save");
      return;
    }
    setBusy("save");
    setFormError(null);
    try {
      await api.putPort(nodeId, row.group, row.number, update);
      onSaved();
    } catch (e) {
      setFormError(detailText(e));
      setBusy(null);
    }
  };

  const clear = async () => {
    if (busy) return;
    setBusy("clear");
    setFormError(null);
    try {
      await api.deletePort(nodeId, row.group, row.number);
      onSaved();
    } catch (e) {
      setFormError(detailText(e));
      setBusy(null);
    }
  };

  const id = (n: string) => `${uid}-${n}`;
  const fieldErr = (name: FieldName) =>
    errors[name] ? (
      <p id={id(`${name}-err`)} className="field__error">
        {errors[name]}
      </p>
    ) : null;
  const aria = (name: FieldName) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? id(`${name}-err`) : undefined,
  });

  return (
    <form className="port-form" onSubmit={(e) => void submit(e)} noValidate aria-label={`Edit port ${row.label}`}>
      <p className="port-form__title">
        Port <span className="num">{row.label}</span>
        <span className="ports__group">{row.group}</span>
      </p>
      <div className="port-form__grid">
        <div className="field">
          <label className="field__label" htmlFor={id("state")}>
            State
          </label>
          <select
            id={id("state")}
            className="select"
            value={values.state}
            onChange={(e) => set("state", e.target.value as PortState)}
          >
            {STATES.map((s) => (
              <option key={s} value={s}>
                {STATE_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field__label" htmlFor={id("speed")}>
            Speed (Mbps)
          </label>
          <input
            id={id("speed")}
            className="input input--mono"
            inputMode="numeric"
            value={values.speed}
            onChange={(e) => set("speed", e.target.value)}
            {...aria("speed")}
          />
          {fieldErr("speed")}
        </div>
        {row.poe_capable && (
          <div className="field">
            <label className="field__label" htmlFor={id("poe")}>
              PoE (W)
            </label>
            <input
              id={id("poe")}
              className="input input--mono"
              inputMode="decimal"
              value={values.poe}
              onChange={(e) => set("poe", e.target.value)}
              {...aria("poe")}
            />
            {fieldErr("poe")}
          </div>
        )}
        <div className="field">
          <label className="field__label" htmlFor={id("vlan")}>
            VLAN (untagged)
          </label>
          <input
            id={id("vlan")}
            className="input input--mono"
            inputMode="numeric"
            placeholder="1-4094"
            value={values.vlan}
            onChange={(e) => set("vlan", e.target.value)}
            {...aria("vlan")}
          />
          {fieldErr("vlan")}
        </div>
        <div className="field">
          <label className="field__label" htmlFor={id("tagged")}>
            Tagged VLANs
          </label>
          <input
            id={id("tagged")}
            className="input input--mono"
            placeholder="20, 30"
            value={values.tagged}
            onChange={(e) => set("tagged", e.target.value)}
            {...aria("tagged")}
          />
          {fieldErr("tagged")}
        </div>
        <div className="field port-form__wide">
          <label className="field__label" htmlFor={id("description")}>
            Description
          </label>
          <input
            id={id("description")}
            className="input"
            maxLength={120}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            {...aria("description")}
          />
          {fieldErr("description")}
        </div>
        <div className="field">
          <label className="field__label" htmlFor={id("peer")}>
            Connected node
          </label>
          <select id={id("peer")} className="select" value={values.peer} onChange={(e) => set("peer", e.target.value)}>
            <option value="">Nothing</option>
            {peers.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field__label" htmlFor={id("peerPort")}>
            Peer port
          </label>
          <input
            id={id("peerPort")}
            className="input input--mono"
            placeholder="lan:3"
            value={values.peerPort}
            onChange={(e) => set("peerPort", e.target.value)}
            {...aria("peerPort")}
          />
          {fieldErr("peerPort")}
        </div>
      </div>
      {formError && (
        <p role="alert" className="field__error">
          {formError}
        </p>
      )}
      <div className="port-form__actions">
        <button type="submit" className="btn btn--primary" disabled={busy !== null}>
          {busy === "save" ? "Saving..." : "Save"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel} disabled={busy !== null}>
          Cancel
        </button>
        {hasManual && (
          <button
            type="button"
            className="btn btn--secondary port-form__clear"
            onClick={() => void clear()}
            disabled={busy !== null}
          >
            {busy === "clear" ? "Clearing..." : "Clear manual"}
          </button>
        )}
      </div>
    </form>
  );
}
