import { useId, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { ConfigSnapshotOut, Node } from "../api/types";
import { messageOf } from "../domains/common";
import Dialog from "../models/Dialog";
import { DeviceSelect, Field, describedBy } from "../ops/FormBits";

export const MAX_CONFIG_BYTES = 1024 * 1024;

type Mode = "paste" | "upload";
type Errors = Partial<Record<"node" | "name" | "content", string>>;

export default function ConfigForm({
  snapshot,
  nodes,
  defaultNode,
  onClose,
  onSaved,
}: {
  snapshot: ConfigSnapshotOut | null;
  nodes: Node[];
  defaultNode: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const uid = useId();
  const [node, setNode] = useState(snapshot ? String(snapshot.node_id) : defaultNode !== null ? String(defaultNode) : "");
  const [name, setName] = useState(snapshot?.name ?? "running-config");
  const [mode, setMode] = useState<Mode>("paste");
  const [content, setContent] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState(snapshot?.notes ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: Errors = {
      node: !snapshot && !node ? "Choose a device" : undefined,
      name: !name.trim() ? "Name is required" : undefined,
    };
    if (!snapshot) {
      if (mode === "paste") {
        if (!content.trim()) next.content = "Paste the config text";
        else if (new Blob([content]).size > MAX_CONFIG_BYTES) next.content = "Config is larger than 1 MiB";
      } else if (!file) next.content = "Choose a file";
      else if (file.size > MAX_CONFIG_BYTES) next.content = "File is larger than 1 MiB";
    }
    if (Object.values(next).some(Boolean)) {
      setErrors(next);
      return;
    }
    setErrors({});
    setApiError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (snapshot) {
        await api.updateConfig(snapshot.id, { name: name.trim(), notes });
      } else if (mode === "paste") {
        const r = await api.createConfig(Number(node), { name: name.trim(), content, notes });
        if (!r.created) {
          setInfo("Same as an existing snapshot, nothing new saved");
          setBusy(false);
          return;
        }
      } else {
        const r = await api.uploadConfig(Number(node), file as File, name.trim());
        if (!r.created) {
          setInfo("Same as an existing snapshot, nothing new saved");
          setBusy(false);
          return;
        }
        if (notes.trim()) await api.updateConfig(r.snapshot.id, { notes });
      }
      onSaved();
    } catch (err) {
      setApiError(messageOf(err));
      setBusy(false);
    }
  }

  const id = (k: string) => `${uid}-${k}`;
  return (
    <Dialog title={snapshot ? "Edit config snapshot" : "New config snapshot"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        <DeviceSelect
          id={id("node")}
          nodes={nodes}
          value={node}
          onChange={setNode}
          disabled={snapshot !== null}
          error={errors.node}
        />
        <Field id={id("name")} label="Name" error={errors.name}>
          <input
            id={id("name")}
            className="mdialog__input ops-mono"
            value={name}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy(id("name"), errors.name)}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {!snapshot && (
          <>
            <div className="cfg-tabs" role="group" aria-label="Config source">
              <button type="button" className="ops-toggle" aria-pressed={mode === "paste"} onClick={() => setMode("paste")}>
                Paste
              </button>
              <button type="button" className="ops-toggle" aria-pressed={mode === "upload"} onClick={() => setMode("upload")}>
                Upload
              </button>
            </div>
            {mode === "paste" ? (
              <Field id={id("content")} label="Config text" error={errors.content}>
                <textarea
                  id={id("content")}
                  className="mdialog__input mdialog__mono mdialog__text"
                  rows={8}
                  value={content}
                  aria-invalid={errors.content ? true : undefined}
                  aria-describedby={describedBy(id("content"), errors.content)}
                  onChange={(e) => setContent(e.target.value)}
                />
              </Field>
            ) : (
              <Field id={id("file")} label="Config file" error={errors.content} hint="Text file, up to 1 MiB">
                <input
                  id={id("file")}
                  type="file"
                  className="mdialog__input"
                  aria-invalid={errors.content ? true : undefined}
                  aria-describedby={describedBy(id("file"), errors.content, "hint")}
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </Field>
            )}
          </>
        )}
        <Field id={id("notes")} label="Notes">
          <textarea
            id={id("notes")}
            className="mdialog__input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        {info && (
          <p role="status" className="ops-hint">
            {info}
          </p>
        )}
        {apiError && (
          <p role="alert" className="form-error">
            {apiError}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            Save snapshot
          </button>
        </div>
      </form>
    </Dialog>
  );
}
