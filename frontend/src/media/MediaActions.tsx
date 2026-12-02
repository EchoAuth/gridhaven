import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { MediaFile } from "../api/types";
import { mediaErrorMessage } from "./mediaErrors";

type Mode = "idle" | "rename" | "delete";

/** Rename and delete for one file; delete asks first, rename is an inline input. */
export default function MediaActions({
  item,
  onRenamed,
  onDeleted,
}: {
  item: MediaFile;
  onRenamed: (m: MediaFile) => void;
  onDeleted: (id: number) => void;
}) {
  const [mode, setMode] = useState<Mode>("idle");
  const [draft, setDraft] = useState(item.title);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const renameBtn = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);

  useEffect(() => {
    if (mode === "rename") input.current?.select();
    else if (mode === "idle" && restore.current) {
      restore.current = false;
      renameBtn.current?.focus();
    }
  }, [mode]);

  const back = () => {
    restore.current = true;
    setErr(null);
    setMode("idle");
  };

  async function save() {
    const title = draft.trim();
    if (title.length < 1 || title.length > 200) {
      setErr("Title must be 1 to 200 characters");
      return;
    }
    if (title === item.title) return back();
    setBusy(true);
    setErr(null);
    try {
      const m = await api.updateMedia(item.id, { title });
      onRenamed(m);
      back();
    } catch (e) {
      setErr(mediaErrorMessage(e));
    }
    setBusy(false);
  }

  async function remove() {
    setBusy(true);
    setErr(null);
    try {
      await api.deleteMedia(item.id);
      onDeleted(item.id);
      return;
    } catch (e) {
      setErr(mediaErrorMessage(e));
    }
    setBusy(false);
  }

  return (
    <div className="media-actions">
      {mode === "idle" && (
        <>
          <button
            ref={renameBtn}
            type="button"
            className="media-act"
            aria-label={`Rename ${item.title}`}
            onClick={() => {
              setDraft(item.title);
              setMode("rename");
            }}
          >
            Rename
          </button>
          <button
            type="button"
            className="media-act"
            aria-label={`Delete ${item.title}`}
            onClick={() => setMode("delete")}
          >
            Delete
          </button>
        </>
      )}
      {mode === "rename" && (
        <input
          ref={input}
          type="text"
          className="media-rename"
          aria-label={`New title for ${item.title}`}
          value={draft}
          maxLength={200}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              back();
            }
          }}
        />
      )}
      {mode === "delete" && (
        <div className="media-confirm" role="group" aria-label={`Confirm delete ${item.title}`}>
          <span className="media-confirm__q">Delete {item.title}?</span>
          <button type="button" className="media-act media-act--danger" disabled={busy} onClick={() => void remove()}>
            Delete
          </button>
          <button type="button" className="media-act" disabled={busy} onClick={back}>
            Cancel
          </button>
        </div>
      )}
      {err && (
        <p role="alert" className="media-err">
          {err}
        </p>
      )}
    </div>
  );
}
