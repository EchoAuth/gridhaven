import { useState, type FormEvent } from "react";
import { ApiError, putNodeSpecs } from "../api/client";
import type { NodeSpecs, NodeSpecsUpdate, StorageHealth, StorageKind } from "../api/types";
import { HEALTH_LABEL, KIND_LABEL, gbpsText, sizeText } from "./format";
import SpecSourceChip, { SPEC_SOURCE_LABEL } from "./SpecSourceChip";
import "./hardware.css";

export interface StorageRowValues {
  key: number;
  device: string;
  kind: StorageKind;
  size: string;
  health: StorageHealth;
}
export interface NicRowValues {
  key: number;
  name: string;
  mac: string;
  speed: string;
}
export interface SpecsFormValues {
  cpu_model: string;
  cpu_cores: string;
  cpu_threads: string;
  ram_installed_gb: string;
  ram_slots_total: string;
  ram_slots_free: string;
  storage: StorageRowValues[];
  nics: NicRowValues[];
}

/** Errors keyed by field: `cpu_cores`, `storage.0.size`, `nics.1.mac`, ... */
export type SpecsErrors = Record<string, string>;

const INT = /^\d+$/;
const MAC = /^[0-9a-fA-F]{2}(:[0-9a-fA-F]{2}){5}$/;
const SCALARS = ["cpu_cores", "cpu_threads", "ram_installed_gb", "ram_slots_total", "ram_slots_free"] as const;
type ScalarKey = (typeof SCALARS)[number];

const SCALAR_LABEL: Record<ScalarKey, string> = {
  cpu_cores: "Cores",
  cpu_threads: "Threads",
  ram_installed_gb: "RAM (GB)",
  ram_slots_total: "RAM slots, total",
  ram_slots_free: "RAM slots, free",
};

/** Client-side checks that mirror the API's: whole numbers, threads >= cores, free <= total, MAC shape. */
export function validateSpecs(v: SpecsFormValues): SpecsErrors {
  const e: SpecsErrors = {};
  for (const k of SCALARS) {
    const s = v[k].trim();
    if (s !== "" && !INT.test(s)) e[k] = "Use a whole number, 0 or more";
  }
  if (!e.cpu_cores && !e.cpu_threads && v.cpu_cores.trim() !== "" && v.cpu_threads.trim() !== "") {
    if (Number(v.cpu_threads) < Number(v.cpu_cores)) e.cpu_threads = "Threads can't be fewer than cores";
  }
  if (!e.ram_slots_total && !e.ram_slots_free && v.ram_slots_total.trim() !== "" && v.ram_slots_free.trim() !== "") {
    if (Number(v.ram_slots_free) > Number(v.ram_slots_total)) e.ram_slots_free = "Free slots can't exceed total";
  }
  v.storage.forEach((r, i) => {
    if (r.device.trim() === "") e[`storage.${i}.device`] = "Device is required";
    const s = r.size.trim();
    if (!INT.test(s) || Number(s) <= 0) e[`storage.${i}.size`] = "Size must be a whole number above 0";
  });
  v.nics.forEach((r, i) => {
    if (r.name.trim() === "") e[`nics.${i}.name`] = "Name is required";
    if (r.mac.trim() !== "" && !MAC.test(r.mac.trim())) e[`nics.${i}.mac`] = "Use the form aa:bb:cc:dd:ee:ff";
    if (r.speed.trim() !== "" && !INT.test(r.speed.trim())) e[`nics.${i}.speed`] = "Use a whole number, 0 or more";
  });
  return e;
}

const str = (n: number | null): string => (n === null ? "" : String(n));
const num = (s: string): number | null => (s.trim() === "" ? null : Number(s));

/** The request body: changed scalars only, plus the full manual storage and NIC lists. */
export function buildUpdate(specs: NodeSpecs, v: SpecsFormValues): NodeSpecsUpdate {
  const body: NodeSpecsUpdate = {};
  const model = v.cpu_model.trim() === "" ? null : v.cpu_model.trim();
  if (model !== specs.cpu_model) body.cpu_model = model;
  for (const k of SCALARS) {
    const next = num(v[k]);
    if (next !== specs[k]) body[k] = next;
  }
  body.storage = v.storage.map((r) => ({
    device: r.device.trim(),
    kind: r.kind,
    size_gb: Number(r.size),
    health: r.health,
  }));
  body.nics = v.nics.map((r) => ({
    name: r.name.trim(),
    mac: r.mac.trim() === "" ? null : r.mac.trim().toLowerCase(),
    speed_mbps: num(r.speed),
  }));
  return body;
}

let rowSeq = 0;
const next = () => ++rowSeq;

const KINDS = Object.keys(KIND_LABEL) as StorageKind[];
const HEALTHS = Object.keys(HEALTH_LABEL) as StorageHealth[];

interface Props {
  nodeId: number;
  specs: NodeSpecs;
  onSaved: (s: NodeSpecs) => void;
  onCancel: () => void;
}

export default function SpecsForm({ nodeId, specs, onSaved, onCancel }: Props) {
  const [values, setValues] = useState<SpecsFormValues>(() => ({
    cpu_model: specs.cpu_model ?? "",
    cpu_cores: str(specs.cpu_cores),
    cpu_threads: str(specs.cpu_threads),
    ram_installed_gb: str(specs.ram_installed_gb),
    ram_slots_total: str(specs.ram_slots_total),
    ram_slots_free: str(specs.ram_slots_free),
    storage: specs.storage
      .filter((r) => r.source === "manual")
      .map((r) => ({ key: next(), device: r.device, kind: r.kind, size: String(r.size_gb), health: r.health })),
    nics: specs.nics
      .filter((r) => r.source === "manual")
      .map((r) => ({ key: next(), name: r.name, mac: r.mac ?? "", speed: str(r.speed_mbps) })),
  }));
  const [errors, setErrors] = useState<SpecsErrors>({});
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const foreignStorage = specs.storage.filter((r) => r.source !== "manual");
  const foreignNics = specs.nics.filter((r) => r.source !== "manual");
  const pid = `hwf-${nodeId}`;

  const set = <K extends keyof SpecsFormValues>(k: K, v: SpecsFormValues[K]) => {
    setValues((p) => ({ ...p, [k]: v }));
    setErrors((p) => Object.fromEntries(Object.entries(p).filter(([f]) => f !== k)));
  };
  const patchStorage = (key: number, patch: Partial<StorageRowValues>, field?: string) => {
    setValues((p) => ({ ...p, storage: p.storage.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
    if (field) setErrors((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== field)));
  };
  const patchNic = (key: number, patch: Partial<NicRowValues>, field?: string) => {
    setValues((p) => ({ ...p, nics: p.nics.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
    if (field) setErrors((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== field)));
  };

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (saving) return;
    const found = validateSpecs(values);
    setErrors(found);
    setServerError(null);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      onSaved(await putNodeSpecs(nodeId, buildUpdate(specs, values)));
    } catch (e) {
      setServerError(
        e instanceof ApiError && typeof e.detail === "string"
          ? e.detail
          : e instanceof Error
            ? e.message
            : "Could not save hardware",
      );
      setSaving(false);
    }
  }

  const err = (name: string) =>
    errors[name] ? (
      <p id={`${pid}-${name}-err`} className="field__error">
        {errors[name]}
      </p>
    ) : null;
  const aria = (name: string) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${pid}-${name}-err` : undefined,
  });

  return (
    <form className="hw-form" onSubmit={(e) => void submit(e)} noValidate aria-label="Edit hardware">
      <div className="hw-form__grid">
        <div className="field hw-form__wide">
          <label className="field__label" htmlFor={`${pid}-cpu_model`}>
            CPU model
          </label>
          <input
            id={`${pid}-cpu_model`}
            className="input"
            value={values.cpu_model}
            onChange={(e) => set("cpu_model", e.target.value)}
          />
        </div>
        {SCALARS.map((k) => (
          <div className="field" key={k}>
            <label className="field__label" htmlFor={`${pid}-${k}`}>
              {SCALAR_LABEL[k]}
            </label>
            <input
              id={`${pid}-${k}`}
              className="input input--mono"
              inputMode="numeric"
              value={values[k]}
              onChange={(e) => set(k, e.target.value)}
              {...aria(k)}
            />
            {err(k)}
          </div>
        ))}
      </div>

      <fieldset className="hw-form__group">
        <legend>Storage</legend>
        {foreignStorage.map((r) => (
          <p key={`f${r.id}`} className="hw-form__fixed">
            <SpecSourceChip source={r.source} />
            <span>
              {r.device}, {sizeText(r.size_gb)}
            </span>
            <span>from {SPEC_SOURCE_LABEL[r.source]}, not editable</span>
          </p>
        ))}
        {values.storage.map((r, i) => (
          <div key={r.key} className="hw-form__item" role="group" aria-label={`Storage ${i + 1}`}>
            <div className="field">
              <label className="field__label" htmlFor={`${pid}-s${r.key}-device`}>
                Storage {i + 1} device
              </label>
              <input
                id={`${pid}-s${r.key}-device`}
                className="input"
                value={r.device}
                onChange={(e) => patchStorage(r.key, { device: e.target.value }, `storage.${i}.device`)}
                {...aria(`storage.${i}.device`)}
              />
              {err(`storage.${i}.device`)}
            </div>
            <div className="field">
              <label className="field__label" htmlFor={`${pid}-s${r.key}-kind`}>
                Storage {i + 1} kind
              </label>
              <select
                id={`${pid}-s${r.key}-kind`}
                className="select"
                value={r.kind}
                onChange={(e) => patchStorage(r.key, { kind: e.target.value as StorageKind })}
              >
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor={`${pid}-s${r.key}-size`}>
                Storage {i + 1} size (GB)
              </label>
              <input
                id={`${pid}-s${r.key}-size`}
                className="input input--mono"
                inputMode="numeric"
                value={r.size}
                onChange={(e) => patchStorage(r.key, { size: e.target.value }, `storage.${i}.size`)}
                {...aria(`storage.${i}.size`)}
              />
              {err(`storage.${i}.size`)}
            </div>
            <div className="field">
              <label className="field__label" htmlFor={`${pid}-s${r.key}-health`}>
                Storage {i + 1} health
              </label>
              <select
                id={`${pid}-s${r.key}-health`}
                className="select"
                value={r.health}
                onChange={(e) => patchStorage(r.key, { health: e.target.value as StorageHealth })}
              >
                {HEALTHS.map((h) => (
                  <option key={h} value={h}>
                    {HEALTH_LABEL[h]}
                  </option>
                ))}
              </select>
            </div>
            <div className="hw-form__item-actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setValues((p) => ({ ...p, storage: p.storage.filter((x) => x.key !== r.key) }))}
              >
                Remove storage {i + 1}
              </button>
            </div>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() =>
              setValues((p) => ({
                ...p,
                storage: [...p.storage, { key: next(), device: "", kind: "nvme", size: "", health: "unknown" }],
              }))
            }
          >
            Add storage
          </button>
        </div>
      </fieldset>

      <fieldset className="hw-form__group">
        <legend>Network cards</legend>
        {foreignNics.map((r) => (
          <p key={`f${r.id}`} className="hw-form__fixed">
            <SpecSourceChip source={r.source} />
            <span>
              {r.name}
              {r.speed_mbps ? `, ${gbpsText(r.speed_mbps)}` : ""}
            </span>
            <span>from {SPEC_SOURCE_LABEL[r.source]}, not editable</span>
          </p>
        ))}
        {values.nics.map((r, i) => (
          <div key={r.key} className="hw-form__item" role="group" aria-label={`NIC ${i + 1}`}>
            <div className="field">
              <label className="field__label" htmlFor={`${pid}-n${r.key}-name`}>
                NIC {i + 1} name
              </label>
              <input
                id={`${pid}-n${r.key}-name`}
                className="input"
                value={r.name}
                onChange={(e) => patchNic(r.key, { name: e.target.value }, `nics.${i}.name`)}
                {...aria(`nics.${i}.name`)}
              />
              {err(`nics.${i}.name`)}
            </div>
            <div className="field">
              <label className="field__label" htmlFor={`${pid}-n${r.key}-mac`}>
                NIC {i + 1} MAC
              </label>
              <input
                id={`${pid}-n${r.key}-mac`}
                className="input input--mono"
                placeholder="aa:bb:cc:dd:ee:ff"
                value={r.mac}
                onChange={(e) => patchNic(r.key, { mac: e.target.value }, `nics.${i}.mac`)}
                {...aria(`nics.${i}.mac`)}
              />
              {err(`nics.${i}.mac`)}
            </div>
            <div className="field">
              <label className="field__label" htmlFor={`${pid}-n${r.key}-speed`}>
                NIC {i + 1} speed (Mbps)
              </label>
              <input
                id={`${pid}-n${r.key}-speed`}
                className="input input--mono"
                inputMode="numeric"
                value={r.speed}
                onChange={(e) => patchNic(r.key, { speed: e.target.value }, `nics.${i}.speed`)}
                {...aria(`nics.${i}.speed`)}
              />
              {err(`nics.${i}.speed`)}
            </div>
            <div className="hw-form__item-actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setValues((p) => ({ ...p, nics: p.nics.filter((x) => x.key !== r.key) }))}
              >
                Remove NIC {i + 1}
              </button>
            </div>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() =>
              setValues((p) => ({ ...p, nics: [...p.nics, { key: next(), name: "", mac: "", speed: "" }] }))
            }
          >
            Add NIC
          </button>
        </div>
      </fieldset>

      {serverError && (
        <p className="hw-form__error" role="alert">
          {serverError}
        </p>
      )}
      <div className="hw-form__actions">
        <button type="submit" className="btn btn--primary" disabled={saving}>
          {saving ? "Saving" : "Save"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}
