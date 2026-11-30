import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ApiError, api } from "../api/client";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import type { PageRead } from "../api/types";
import HistoryPanel from "./HistoryPanel";
import MarkdownView from "./MarkdownView";
import { relativeTime } from "./PageList";

type Mode = "edit" | "preview" | "split" | "history";
const MODES: { id: Mode; label: string }[] = [
  { id: "edit", label: "Edit" },
  { id: "preview", label: "Preview" },
  { id: "split", label: "Split" },
  { id: "history", label: "History" },
];

interface Props {
  page: PageRead;
  onSaved: (page: PageRead) => void;
  onDeleted: (page: PageRead) => void;
  onDirtyChange: (dirty: boolean) => void;
  onReload: () => void;
  onMissing: (slug: string, label: string) => void;
}

export default function PageEditor({ page, onSaved, onDeleted, onDirtyChange, onReload, onMissing }: Props) {
  const readOnly = useReadOnly();
  const prefix = useBasePath();
  const [base, setBase] = useState(page);
  const [title, setTitle] = useState(page.title);
  const [body, setBody] = useState(page.body_md);
  const [mode, setMode] = useState<Mode>(readOnly ? "preview" : "split");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedRev = useRef(0);
  const [restored, setRestored] = useState<string | null>(null);
  const [conflictRev, setConflictRev] = useState<number | null>(null);

  const dirty = title !== base.title || body !== base.body_md;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  useEffect(() => {
    if (!saved) return;
    const t = window.setTimeout(() => setSaved(false), 2000);
    return () => window.clearTimeout(t);
  }, [saved]);

  const save = useCallback(async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setError(null);
    setConflictRev(null);
    setRestored(null);
    try {
      const next = await api.pages.update(base.id, { title, body_md: body, base_rev: base.rev });
      setBase(next);
      setSaved(true);
      onSaved(next);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const rev = (e.body as { current_rev?: unknown } | null)?.current_rev;
        setConflictRev(typeof rev === "number" ? rev : -1);
      } else {
        setError(e instanceof Error ? e.message : "Save failed");
      }
    } finally {
      setSaving(false);
    }
  }, [dirty, saving, base, title, body, onSaved]);

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!readOnly && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [readOnly]);

  function onRestored(restoredFrom: number, next: PageRead) {
    setBase(next);
    setTitle(next.title);
    setBody(next.body_md);
    setConflictRev(null);
    setError(null);
    setRestored(`Restored rev ${restoredFrom} as rev ${next.rev}`);
    onSaved(next);
  }

  async function remove() {
    if (!window.confirm(`Delete “${base.title}”? This cannot be undone.`)) return;
    try {
      await api.pages.remove(base.id);
      onDirtyChange(false);
      onDeleted(base);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    }
  }

  const view = useMemo(
    () => <MarkdownView body={body} links={base.links} onMissing={onMissing} />,
    [body, base.links, onMissing],
  );

  return (
    <article className="docs-editor">
      <header className="docs-editor__head">
        <Link to={`${prefix}/docs`} className="docs-back">
          All pages
        </Link>
        {readOnly ? (
          <h2 className="docs-title docs-title--static">{base.title}</h2>
        ) : (
          <input
            className="docs-title"
            aria-label="Page title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        )}
        <div className="docs-editor__bar">
          {!readOnly && (
            <div role="tablist" aria-label="Editor view" className="docs-tabs">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === m.id}
                  className="docs-tab"
                  onClick={() => setMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          <span className="docs-mono docs-editor__slug">{base.slug}</span>
          <span className="docs-editor__meta num">
            rev {base.rev} · {relativeTime(base.updated_at)}
          </span>
          <span className="docs-editor__spacer" />
          {!readOnly && (
            <>
              <span className="docs-editor__state" role="status">
                {dirty ? "Unsaved changes" : (restored ?? (saved ? "Saved" : ""))}
              </span>
              <button type="button" className="btn btn--secondary btn--danger" onClick={remove}>
                Delete
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void save()}
                disabled={!dirty || saving}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </>
          )}
        </div>
      </header>

      {conflictRev !== null && (
        <div role="alert" className="notice docs-conflict">
          <p>
            This page changed elsewhere{conflictRev >= 0 ? ` (now rev ${conflictRev})` : ""}. Reload to
            see it, or copy your text first.
          </p>
          <button type="button" className="btn btn--secondary" onClick={onReload}>
            Reload
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {mode === "history" ? (
        <HistoryPanel
          page={base}
          dirty={dirty}
          onSelect={(rev) => {
            selectedRev.current = rev;
          }}
          onRestored={(next) => onRestored(selectedRev.current, next)}
          onConflict={(rev) => setConflictRev(rev)}
        />
      ) : (
        <div className={`docs-panes docs-panes--${mode}`}>
          {mode !== "preview" && (
            <textarea
              className="docs-textarea"
              aria-label="Markdown body"
              spellCheck={false}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write markdown. Link pages with [[Page title]]."
            />
          )}
          {mode !== "edit" && <div className="docs-preview">{view}</div>}
        </div>
      )}

      <section className="docs-refs" aria-label="Links and backlinks">
        <div>
          <h2>Links</h2>
          {base.links.length === 0 ? (
            <p className="docs-muted">No outgoing links.</p>
          ) : (
            <ul>
              {base.links.map((l) => (
                <li key={l.slug}>
                  {l.exists ? (
                    <Link to={`${prefix}/docs/${l.slug}`}>{l.title ?? l.slug}</Link>
                  ) : readOnly ? (
                    <span className="wikilink wikilink--missing">{l.slug}</span>
                  ) : (
                    <button
                      type="button"
                      className="wikilink wikilink--missing docs-linkbtn"
                      onClick={() => onMissing(l.slug, l.slug)}
                    >
                      {l.slug}
                    </button>
                  )}
                  {!l.exists && <span className="docs-muted"> missing</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h2>Backlinks</h2>
          {base.backlinks.length === 0 ? (
            <p className="docs-muted">No pages link here.</p>
          ) : (
            <ul>
              {base.backlinks.map((b) => (
                <li key={b.id}>
                  <Link to={`${prefix}/docs/${b.slug}`}>{b.title}</Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </article>
  );
}
