import { useId, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { BackupJobOut, BackupStatus, Node } from "../api/types";
import { messageOf } from "../domains/common";
import { DeviceSelect, Field, describedBy, rangeError } from "../ops/FormBits";
import {
  BACKUP_STATUSES,
  backupStatusLabel,
  fromLocalInput,
  parseNumber,
  toLocalInput,
} from "../ops/opsFormat";
import Dialog from "../models/Dialog";

type Errors = Partial<Record<"node" | "name" | "size" | "age", string>>;

export default function BackupForm({
  job,
  nodes,
  onClose,
  onSaved,
}: {
  job: BackupJobOut | null;
  nodes: Node[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const uid = useId();
  const plugin = job !== null && job.source !== "manual";
  const [node, setNode] = useState(job ? String(job.node_id) : "");
  const [name, setName] = useState(job?.name ?? "");
  const [tool, setTool] = useState(job?.tool ?? "");
  const [target, setTarget] = useState(job?.target ?? "");
  const [lastRun, setLastRun] = useState(toLocalInput(job?.last_run_at ?? null));
  const [status, setStatus] = useState<BackupStatus>(job?.last_status ?? "unknown");
  const [size, setSize] = useState(job?.last_size_bytes != null ? String(job.last_size_bytes) : "");
  const [maxAge, setMaxAge] = useState(String(job?.max_age_hours ?? 26));
  const [notes, setNotes] = useState(job?.notes ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const sizeN = parseNumber(size);
    const ageN = parseNumber(maxAge);
    const next: Errors = {
      node: !job && !node ? "Choose a device" : undefined,
      name: !plugin && !name.trim() ? "Name is required" : undefined,
      size: plugin ? undefined : rangeError("Size", sizeN, 0),
      age: rangeError("Max age", ageN, 1, undefined, true),
    };
    if (Object.values(next).some(Boolean)) {
      setErrors(next);
      return;
    }
    setErrors({});
    setApiError(null);
    setBusy(true);
    try {
      if (job) {
        await api.updateBackup(
          job.id,
          plugin
            ? { max_age_hours: ageN as number, notes }
            : {
                name: name.trim(),
                tool: tool.trim(),
                target: target.trim(),
                last_run_at: fromLocalInput(lastRun),
                last_status: status,
                last_size_bytes: sizeN as number | null,
                max_age_hours: ageN as number,
                notes,
              },
        );
      } else {
        await api.createBackup({
          node_id: Number(node),
          name: name.trim(),
          tool: tool.trim(),
          target: target.trim(),
          last_run_at: fromLocalInput(lastRun),
          last_status: status,
          last_size_bytes: sizeN as number | null,
          max_age_hours: ageN as number,
          notes,
        });
      }
      onSaved();
    } catch (err) {
      setApiError(messageOf(err));
      setBusy(false);
    }
  }

  const id = (k: string) => `${uid}-${k}`;
  return (
    <Dialog title={job ? "Edit backup job" : "New backup job"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        {plugin && (
          <p className="ops-hint">
            Reported by {job.source}. Only notes and max age can be changed here; the plugin owns the rest.
          </p>
        )}
        <DeviceSelect
          id={id("node")}
          nodes={nodes}
          value={node}
          onChange={setNode}
          disabled={job !== null}
          error={errors.node}
        />
        <Field id={id("name")} label="Name" error={errors.name}>
          <input
            id={id("name")}
            className="mdialog__input ops-mono"
            value={name}
            disabled={plugin}
            placeholder="nightly"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy(id("name"), errors.name)}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="ops-pair">
          <Field id={id("tool")} label="Tool">
            <input
              id={id("tool")}
              className="mdialog__input"
              value={tool}
              disabled={plugin}
              placeholder="restic"
              onChange={(e) => setTool(e.target.value)}
            />
          </Field>
          <Field id={id("status")} label="Last status">
            <select
              id={id("status")}
              className="mdialog__input"
              value={status}
              disabled={plugin}
              onChange={(e) => setStatus(e.target.value as BackupStatus)}
            >
              {BACKUP_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {backupStatusLabel(s)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field id={id("target")} label="Target">
          <input
            id={id("target")}
            className="mdialog__input ops-mono"
            value={target}
            disabled={plugin}
            placeholder="s3:backups.example.net/nas"
            onChange={(e) => setTarget(e.target.value)}
          />
        </Field>
        <Field id={id("run")} label="Last run">
          <div className="ops-inline">
            <input
              id={id("run")}
              className="mdialog__input"
              type="datetime-local"
              value={lastRun}
              disabled={plugin}
              onChange={(e) => setLastRun(e.target.value)}
            />
            <button
              type="button"
              className="btn btn--secondary"
              disabled={plugin || !lastRun}
              onClick={() => setLastRun("")}
            >
              Clear
            </button>
          </div>
        </Field>
        <div className="ops-pair">
          <Field id={id("size")} label="Last size in bytes" error={errors.size}>
            <input
              id={id("size")}
              className="mdialog__input ops-mono"
              inputMode="numeric"
              value={size}
              disabled={plugin}
              aria-invalid={errors.size ? true : undefined}
              aria-describedby={describedBy(id("size"), errors.size)}
              onChange={(e) => setSize(e.target.value)}
            />
          </Field>
          <Field id={id("age")} label="Max age in hours" error={errors.age}>
            <input
              id={id("age")}
              className="mdialog__input ops-mono"
              inputMode="numeric"
              value={maxAge}
              aria-invalid={errors.age ? true : undefined}
              aria-describedby={describedBy(id("age"), errors.age)}
              onChange={(e) => setMaxAge(e.target.value)}
            />
          </Field>
        </div>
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
            {job ? "Save job" : "Create job"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
