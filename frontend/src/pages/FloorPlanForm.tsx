import { useId, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { FloorPlan } from "../api/types";
import Dialog from "../models/Dialog";

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Request failed");

export default function FloorPlanForm({
  plan,
  canvasId,
  onClose,
  onSaved,
}: {
  plan: FloorPlan | null;
  canvasId: number;
  onClose: () => void;
  onSaved: (plan: FloorPlan) => void;
}) {
  const uid = useId();
  const [name, setName] = useState(plan?.name ?? "");
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return setError("Name is required");
    setBusy(true);
    setError(null);
    try {
      const saved = plan
        ? await api.updateFloorPlan(plan.id, { name: name.trim(), notes })
        : await api.createFloorPlan({ canvas_id: canvasId, name: name.trim(), notes });
      onSaved(saved);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <Dialog title={plan ? "Edit floor plan" : "New floor plan"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit}>
        <label className="mdialog__field" htmlFor={`${uid}-name`}>
          Name
          <input id={`${uid}-name`} className="mdialog__input" value={name} onChange={(e) => setName(e.target.value)} required />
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
            {plan ? "Save floor plan" : "Create floor plan"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
