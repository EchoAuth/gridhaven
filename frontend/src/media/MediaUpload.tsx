import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { MediaFile } from "../api/types";
import { mediaErrorMessage } from "./mediaErrors";

export interface DeviceChoice {
  id: number;
  label: string;
}

/**
 * Upload form. With `nodeId` the device is fixed and the select is hidden.
 * `onUploaded` returns true when the file was already in the list, which shows the note.
 */
export default function MediaUpload({
  nodeId,
  devices = [],
  defaultDeviceId = null,
  focusDevice = false,
  onUploaded,
}: {
  nodeId?: number;
  devices?: DeviceChoice[];
  defaultDeviceId?: number | null;
  focusDevice?: boolean;
  onUploaded: (m: MediaFile) => boolean;
}) {
  const uid = useId();
  const [device, setDevice] = useState(defaultDeviceId === null ? "" : String(defaultDeviceId));
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const select = useRef<HTMLSelectElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusDevice) select.current?.focus();
  }, [focusDevice]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setNote(null);
    const target = nodeId ?? (device ? Number(device) : null);
    if (target === null) return setError("Choose a device");
    if (!file) return setError("Choose a file");
    setBusy(true);
    setError(null);
    try {
      const m = await api.uploadMedia(target, file, title.trim() || undefined);
      setNote(onUploaded(m) ? "Already uploaded" : `Uploaded ${m.title}`);
      setFile(null);
      setTitle("");
      if (fileInput.current) fileInput.current.value = "";
    } catch (err) {
      setError(mediaErrorMessage(err));
    }
    setBusy(false);
  }

  return (
    <form className="media-upload" onSubmit={(e) => void submit(e)} aria-label="Upload media">
      {nodeId === undefined && (
        <label className="media-field">
          <span>Device</span>
          <select ref={select} value={device} onChange={(e) => setDevice(e.target.value)}>
            <option value="">Choose a device</option>
            {devices.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="media-field">
        <span>File</span>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <label className="media-field">
        <span>Title (optional)</span>
        <input
          type="text"
          value={title}
          maxLength={200}
          placeholder="Defaults to the file name"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <div className="media-upload__go">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Uploading..." : "Upload"}
        </button>
        {error && (
          <p role="alert" className="media-err" id={`${uid}-err`}>
            {error}
          </p>
        )}
        {note && !error && (
          <p role="status" className="media-note">
            {note}
          </p>
        )}
      </div>
    </form>
  );
}
