import { useId, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Bond, BondMode } from "../api/types";

export const BOND_MODES: BondMode[] = ["lacp", "static", "active-backup"];
export const MODE_LABELS: Record<BondMode, string> = {
  lacp: "LACP",
  static: "Static",
  "active-backup": "Active-backup",
};

type Props = { onDone: () => void; onCancel: () => void } & (
  | { canvasId: number; cableIds: number[]; bond?: undefined }
  | { bond: Bond; canvasId?: undefined; cableIds?: undefined }
);

/** Inline form for a bond's name and mode: creates one from `cableIds`, or edits `bond`. */
export default function BondForm(props: Props) {
  const { bond, onDone, onCancel } = props;
  const uid = useId();
  const [name, setName] = useState(bond?.name ?? "");
  const [mode, setMode] = useState<BondMode>(bond?.mode ?? "lacp");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 40) {
      setError("Name must be 1 to 40 characters");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (bond) {
        const patch: { name?: string; mode?: BondMode } = {};
        if (trimmed !== bond.name) patch.name = trimmed;
        if (mode !== bond.mode) patch.mode = mode;
        await api.updateBond(bond.id, patch);
      } else {
        await api.createBond(props.canvasId, { name: trimmed, mode, cable_ids: props.cableIds });
      }
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="bonds__form"
      onSubmit={(e) => void submit(e)}
      noValidate
      aria-label={bond ? "Edit bond" : "New bond"}
    >
      <label className="field__label" htmlFor={`${uid}-n`}>
        Bond name
      </label>
      <input
        id={`${uid}-n`}
        className="input"
        value={name}
        maxLength={40}
        placeholder="e.g. uplink-lag"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${uid}-err` : undefined}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
      />
      <label className="field__label" htmlFor={`${uid}-m`}>
        Mode
      </label>
      <select id={`${uid}-m`} className="select" value={mode} onChange={(e) => setMode(e.target.value as BondMode)}>
        {BOND_MODES.map((m) => (
          <option key={m} value={m}>
            {MODE_LABELS[m]}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${uid}-err`} role="alert" className="field__error">
          {error}
        </p>
      )}
      <div className="bonds__actions">
        <button type="submit" className="btn btn--secondary" disabled={busy}>
          {bond ? (busy ? "Saving..." : "Save") : busy ? "Creating..." : "Create bond"}
        </button>
        <button type="button" className="btn btn--secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
