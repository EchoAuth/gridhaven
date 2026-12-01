import { useId, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Rack } from "../api/types";
import Dialog from "../models/Dialog";

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

export default function RackForm({
  rack,
  canvasId,
  onClose,
  onSaved,
}: {
  rack: Rack | null;
  canvasId: number;
  onClose: () => void;
  onSaved: (rack: Rack) => void;
}) {
  const uid = useId();
  const [name, setName] = useState(rack?.name ?? "");
  const [location, setLocation] = useState(rack?.location ?? "");
  const [height, setHeight] = useState(String(rack?.height_u ?? 42));
  const [budget, setBudget] = useState(rack?.power_budget_w != null ? String(rack.power_budget_w) : "");
  const [notes, setNotes] = useState(rack?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const h = Number(height);
    if (!name.trim()) return setError("Name is required");
    if (!Number.isInteger(h) || h < 1 || h > 60) return setError("Height must be a whole number from 1 to 60 U");
    const w = budget.trim() === "" ? null : Number(budget);
    if (w !== null && (!Number.isFinite(w) || w < 0)) return setError("Power budget must be zero or more watts");
    setBusy(true);
    setError(null);
    try {
      const saved = rack
        ? await api.updateRack(rack.id, { name: name.trim(), location, height_u: h, power_budget_w: w, notes })
        : await api.createRack({
            canvas_id: canvasId,
            name: name.trim(),
            location,
            height_u: h,
            power_budget_w: w,
            notes,
          });
      onSaved(saved);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <Dialog title={rack ? "Edit rack" : "New rack"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit}>
        <label className="mdialog__field" htmlFor={`${uid}-name`}>
          Name
          <input id={`${uid}-name`} className="mdialog__input" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-loc`}>
          Location
          <input id={`${uid}-loc`} className="mdialog__input" value={location} onChange={(e) => setLocation(e.target.value)} />
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-h`}>
          Height (U)
          <input
            id={`${uid}-h`}
            className="mdialog__input num"
            type="number"
            min={1}
            max={60}
            value={height}
            onChange={(e) => setHeight(e.target.value)}
          />
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-w`}>
          Power budget (W), optional
          <input
            id={`${uid}-w`}
            className="mdialog__input num"
            type="number"
            min={0}
            step="any"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
          />
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-notes`}>
          Notes
          <textarea id={`${uid}-notes`} className="mdialog__input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {rack ? "Save rack" : "Create rack"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
