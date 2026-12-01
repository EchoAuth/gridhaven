import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api/client";
import { SLUG_RE } from "./expand";
import Dialog from "./Dialog";

/** Copies a model under a new slug, then opens the copy in the editor. */
export default function CloneDialog({
  source,
  onClose,
}: {
  source: { slug: string; name: string };
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [slug, setSlug] = useState(`${source.slug}-custom`.slice(0, 80));
  const [name, setName] = useState(source.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slugOk = SLUG_RE.test(slug);
  const slugHint = slug !== "" && !slugOk ? "Lowercase letters, digits and hyphens, 2 to 80 characters" : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!slugOk || !name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await api.models.clone(source.slug, { slug, name: name.trim() });
      void navigate(`/models/${encodeURIComponent(made.slug)}/edit`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Clone failed");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Clone to edit" onClose={onClose}>
      <form className="mdialog__form" onSubmit={(e) => void submit(e)}>
        <label className="mdialog__field">
          <span>New slug</span>
          <input
            className="mdialog__input mdialog__mono"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={slugHint ? true : undefined}
          />
          {slugHint && <span className="mdialog__hint">{slugHint}</span>}
        </label>
        <label className="mdialog__field">
          <span>Name</span>
          <input className="mdialog__input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
        {error && (
          <p className="mdialog__error" role="alert">
            {error}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={!slugOk || !name.trim() || busy}>
            {busy ? "Cloning" : "Clone"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
