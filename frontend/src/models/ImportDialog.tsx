import { useState } from "react";
import { ApiError, api } from "../api/client";
import type { DeviceModel } from "../api/types";
import Dialog from "./Dialog";

const MAX_BYTES = 64 * 1024;

/** Paste or load a model YAML. The overwrite option appears only after the slug turned out taken. */
export default function ImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (model: DeviceModel) => void;
}) {
  const [text, setText] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooBig = new Blob([text]).size > MAX_BYTES;

  async function load(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError("That file is larger than 64 KiB");
      return;
    }
    setText(await file.text());
    setConflict(false);
    setOverwrite(false);
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || tooBig || busy) return;
    setBusy(true);
    setError(null);
    try {
      onImported(await api.models.importYaml({ yaml: text, overwrite }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setConflict(true);
      setError(err instanceof Error ? err.message : "Import failed");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Import YAML" onClose={onClose}>
      <form className="mdialog__form" onSubmit={(e) => void submit(e)}>
        <label className="mdialog__field">
          <span>Model YAML</span>
          <textarea
            className="mdialog__input mdialog__mono mdialog__text"
            rows={10}
            spellCheck={false}
            placeholder={"slug: my-switch\nvendor: Acme\nname: Box\nkind: switch\ngroups: []"}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setConflict(false);
              setOverwrite(false);
            }}
          />
        </label>
        <label className="mdialog__field">
          <span>Or load a file</span>
          <input
            className="mdialog__input"
            type="file"
            accept=".yaml,.yml,text/yaml,text/plain"
            onChange={(e) => void load(e.target.files?.[0])}
          />
        </label>
        {tooBig && (
          <p className="mdialog__error" role="alert">
            The YAML is larger than 64 KiB
          </p>
        )}
        {conflict && (
          <label className="mdialog__check">
            <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
            <span>Overwrite the existing model with this slug</span>
          </label>
        )}
        {error && (
          <p className="mdialog__error" role="alert">
            {error}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={!text.trim() || tooBig || busy}>
            {busy ? "Importing" : overwrite ? "Overwrite" : "Import"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
