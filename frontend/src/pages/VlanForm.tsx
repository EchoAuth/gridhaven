import { useId, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Vlan } from "../api/types";
import { fieldOfError } from "../ip/ipFormat";
import Dialog from "../models/Dialog";

const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

const FIELDS: Record<string, string[]> = {
  vid: ["vid", "vlan id", "vlan", "4094"],
};

export default function VlanForm({
  vlan,
  canvasId,
  onClose,
  onSaved,
}: {
  vlan: Vlan | null;
  canvasId: number;
  onClose: () => void;
  onSaved: (vlan: Vlan) => void;
}) {
  const uid = useId();
  const [vid, setVid] = useState(vlan ? String(vlan.vid) : "");
  const [name, setName] = useState(vlan?.name ?? "");
  const [notes, setNotes] = useState(vlan?.notes ?? "");
  const [error, setError] = useState<{
    field: string | null;
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const n = Number(vid);
    if (!Number.isInteger(n) || n < 1 || n > 4094) {
      return setError({
        field: "vid",
        message: "VLAN id must be a whole number from 1 to 4094",
      });
    }
    setBusy(true);
    setError(null);
    try {
      const saved = vlan
        ? await api.updateVlan(vlan.id, { vid: n, name: name.trim(), notes })
        : await api.createVlan({
            canvas_id: canvasId,
            vid: n,
            name: name.trim(),
            notes,
          });
      onSaved(saved);
    } catch (err) {
      const message = messageOf(err);
      setError({ field: fieldOfError(message, FIELDS), message });
      setBusy(false);
    }
  }

  const vidError = error?.field === "vid" ? error.message : null;

  return (
    <Dialog title={vlan ? "Edit VLAN" : "New VLAN"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit}>
        <label className="mdialog__field" htmlFor={`${uid}-vid`}>
          VLAN id
          <input
            id={`${uid}-vid`}
            className="mdialog__input ip-mono"
            inputMode="numeric"
            value={vid}
            onChange={(e) => setVid(e.target.value)}
            required
            {...(vidError
              ? { "aria-invalid": true, "aria-describedby": `${uid}-vid-err` }
              : {})}
          />
          {vidError && (
            <span id={`${uid}-vid-err`} role="alert" className="form-error">
              {vidError}
            </span>
          )}
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-name`}>
          Name
          <input
            id={`${uid}-name`}
            className="mdialog__input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-notes`}>
          Notes
          <textarea
            id={`${uid}-notes`}
            className="mdialog__input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        {error && error.field === null && (
          <p role="alert" className="form-error">
            {error.message}
          </p>
        )}
        <div className="mdialog__actions">
          <button
            type="button"
            className="btn btn--secondary"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {vlan ? "Save VLAN" : "Create VLAN"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
