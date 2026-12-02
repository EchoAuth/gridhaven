import { useId, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Domain } from "../api/types";
import { dateOnly } from "../domains/domainFormat";
import { messageOf } from "../domains/common";
import Dialog from "../models/Dialog";

export default function DomainForm({
  domain,
  canvasId,
  onClose,
  onSaved,
}: {
  domain: Domain | null;
  canvasId: number;
  onClose: () => void;
  onSaved: (domain: Domain) => void;
}) {
  const uid = useId();
  const [name, setName] = useState(domain?.name ?? "");
  const [registrar, setRegistrar] = useState(domain?.registrar ?? "");
  const [expires, setExpires] = useState(dateOnly(domain?.expires_at ?? null));
  const [autoRenew, setAutoRenew] = useState(domain?.auto_renew ?? false);
  const [notes, setNotes] = useState(domain?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return setError("Domain name is required");
    setBusy(true);
    setError(null);
    const body = {
      name: name.trim(),
      registrar: registrar.trim(),
      expires_at: expires ? `${expires}T00:00:00Z` : null,
      auto_renew: autoRenew,
      notes,
    };
    try {
      const saved = domain
        ? await api.updateDomain(domain.id, body)
        : await api.createDomain({ canvas_id: canvasId, ...body });
      onSaved(saved);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <Dialog title={domain ? "Edit domain" : "New domain"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit}>
        <label className="mdialog__field" htmlFor={`${uid}-name`}>
          Domain name
          <input
            id={`${uid}-name`}
            className="mdialog__input dm-mono"
            value={name}
            placeholder="example.net"
            onChange={(e) => setName(e.target.value)}
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${uid}-err` : undefined}
          />
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-reg`}>
          Registrar
          <input
            id={`${uid}-reg`}
            className="mdialog__input"
            value={registrar}
            onChange={(e) => setRegistrar(e.target.value)}
          />
        </label>
        <div className="dm-form-pair">
          <label className="mdialog__field" htmlFor={`${uid}-exp`}>
            Expires on
            <input
              id={`${uid}-exp`}
              className="mdialog__input"
              type="date"
              value={expires}
              onChange={(e) => setExpires(e.target.value)}
            />
          </label>
          <div>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={!expires}
              onClick={() => setExpires("")}
            >
              Clear date
            </button>
          </div>
        </div>
        <label className="dm-check-field" htmlFor={`${uid}-renew`}>
          <input
            id={`${uid}-renew`}
            type="checkbox"
            checked={autoRenew}
            onChange={(e) => setAutoRenew(e.target.checked)}
          />
          Auto-renew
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
        {error && (
          <p id={`${uid}-err`} role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {domain ? "Save domain" : "Create domain"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
