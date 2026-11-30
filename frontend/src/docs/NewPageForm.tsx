import { useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { PageRead } from "../api/types";

interface Props {
  initialTitle?: string;
  initialSlug?: string;
  onCreated: (page: PageRead) => void;
  onCancel: () => void;
}

export default function NewPageForm({ initialTitle = "", initialSlug = "", onCreated, onCancel }: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [slug, setSlug] = useState(initialSlug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Give the page a title.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const page = await api.pages.create({
        title: title.trim(),
        ...(slug.trim() ? { slug: slug.trim() } : {}),
      });
      onCreated(page);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? "That slug is already taken."
          : err instanceof Error
            ? err.message
            : "Request failed",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="docs-new" onSubmit={submit} aria-label="New page">
      <label className="docs-field">
        <span>Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </label>
      <label className="docs-field">
        <span>Slug (optional)</span>
        <input
          className="docs-mono"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          placeholder="derived from title"
        />
      </label>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="docs-row">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Creating…" : "Create page"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
