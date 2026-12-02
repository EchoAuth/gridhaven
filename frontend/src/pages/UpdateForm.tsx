import { useId, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Node, PendingUpdateOut } from "../api/types";
import { messageOf } from "../domains/common";
import { DeviceSelect, Field, describedBy } from "../ops/FormBits";
import Dialog from "../models/Dialog";

type Errors = Partial<Record<"node" | "pkg", string>>;

export default function UpdateForm({
  update,
  nodes,
  defaultNode,
  onClose,
  onSaved,
}: {
  update: PendingUpdateOut | null;
  nodes: Node[];
  defaultNode?: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const uid = useId();
  const [node, setNode] = useState(
    update ? String(update.node_id) : defaultNode ? String(defaultNode) : "",
  );
  const [pkg, setPkg] = useState(update?.package ?? "");
  const [current, setCurrent] = useState(update?.current_version ?? "");
  const [next, setNext] = useState(update?.new_version ?? "");
  const [manager, setManager] = useState(update?.manager ?? "");
  const [security, setSecurity] = useState(update?.security ?? false);
  const [notes, setNotes] = useState(update?.notes ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const found: Errors = {
      node: !update && !node ? "Choose a device" : undefined,
      pkg: !pkg.trim() ? "Package is required" : undefined,
    };
    if (Object.values(found).some(Boolean)) {
      setErrors(found);
      return;
    }
    setErrors({});
    setApiError(null);
    setBusy(true);
    const body = {
      package: pkg.trim(),
      current_version: current.trim(),
      new_version: next.trim(),
      manager: manager.trim(),
      security,
      notes,
    };
    try {
      if (update) await api.updateUpdate(update.id, body);
      else await api.createUpdate({ node_id: Number(node), ...body });
      onSaved();
    } catch (err) {
      setApiError(messageOf(err));
      setBusy(false);
    }
  }

  const id = (k: string) => `${uid}-${k}`;
  return (
    <Dialog title={update ? "Edit pending update" : "New pending update"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        <DeviceSelect
          id={id("node")}
          nodes={nodes}
          value={node}
          onChange={setNode}
          disabled={update !== null}
          error={errors.node}
        />
        <Field id={id("pkg")} label="Package" error={errors.pkg}>
          <input
            id={id("pkg")}
            className="mdialog__input ops-mono"
            value={pkg}
            placeholder="openssl"
            aria-invalid={errors.pkg ? true : undefined}
            aria-describedby={describedBy(id("pkg"), errors.pkg)}
            onChange={(e) => setPkg(e.target.value)}
          />
        </Field>
        <div className="ops-pair">
          <Field id={id("cur")} label="Current version">
            <input
              id={id("cur")}
              className="mdialog__input ops-mono"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </Field>
          <Field id={id("new")} label="New version">
            <input
              id={id("new")}
              className="mdialog__input ops-mono"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </Field>
        </div>
        <Field id={id("mgr")} label="Package manager">
          <input
            id={id("mgr")}
            className="mdialog__input"
            value={manager}
            placeholder="apt"
            onChange={(e) => setManager(e.target.value)}
          />
        </Field>
        <label className="ops-check-field" htmlFor={id("sec")}>
          <input
            id={id("sec")}
            type="checkbox"
            checked={security}
            onChange={(e) => setSecurity(e.target.checked)}
          />
          Security update
        </label>
        <Field id={id("notes")} label="Notes">
          <textarea
            id={id("notes")}
            className="mdialog__input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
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
            {update ? "Save update" : "Create update"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
