import { useId, useState, type ChangeEvent } from "react";
import { ApiError, api } from "../api/client";
import type { LeaseFormat, LeaseImportResult } from "../api/types";
import Dialog from "../models/Dialog";
import { relativeExpiry } from "./ipFormat";

const MAX_BYTES = 1024 * 1024;
const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

interface Preview {
  content: string;
  format: LeaseFormat;
  result: LeaseImportResult;
}

export default function LeaseImport({
  canvasId,
  onClose,
  onImported,
}: {
  canvasId: number;
  onClose: () => void;
  onImported: (result: LeaseImportResult) => void;
}) {
  const uid = useId();
  const [format, setFormat] = useState<LeaseFormat>("dnsmasq");
  const [content, setContent] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fresh =
    preview !== null &&
    preview.content === content &&
    preview.format === format;
  const canImport = fresh && preview.result.errors.length === 0 && !busy;

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError(
        "File is larger than 1 MB. Split the lease file and import it in parts.",
      );
      return;
    }
    try {
      setContent(await file.text());
      setError(null);
    } catch {
      setError("Could not read that file");
    }
  }

  async function run(dry: boolean) {
    if (busy) return;
    if (content.length > MAX_BYTES)
      return setError("Content is larger than 1 MB. Import it in parts.");
    if (!content.trim())
      return setError("Paste lease data or choose a file first");
    setBusy(true);
    setError(null);
    try {
      const result = await api.importLeases({
        canvas_id: canvasId,
        format,
        content,
        dry_run: dry,
      });
      if (dry) setPreview({ content, format, result });
      else onImported(result);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const result = fresh ? preview.result : null;

  return (
    <Dialog title="Import DHCP leases" onClose={onClose}>
      <form
        className="mdialog__form ip-import"
        onSubmit={(e) => {
          e.preventDefault();
          void run(true);
        }}
      >
        <label className="mdialog__field" htmlFor={`${uid}-format`}>
          Format
          <select
            id={`${uid}-format`}
            className="mdialog__input"
            value={format}
            onChange={(e) => setFormat(e.target.value as LeaseFormat)}
          >
            <option value="dnsmasq">dnsmasq leases</option>
            <option value="isc">ISC dhcpd leases</option>
            <option value="csv">CSV (ip, mac, hostname, expires)</option>
          </select>
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-content`}>
          Lease data
          <textarea
            id={`${uid}-content`}
            className="mdialog__input ip-mono ip-import__text"
            rows={8}
            spellCheck={false}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-file`}>
          Or choose a file (up to 1 MB)
          <input
            id={`${uid}-file`}
            className="mdialog__input"
            type="file"
            onChange={(e) => void onFile(e)}
          />
        </label>

        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        {result && (
          <div className="ip-import__preview" aria-label="Preview result">
            <p className="ip-import__counts num">
              {result.created} to create, {result.updated} to update,{" "}
              {result.unchanged} unchanged
            </p>
            {result.errors.length > 0 && (
              <ul className="ip-import__errors" aria-label="Import errors">
                {result.errors.map((er, i) => (
                  <li key={i} className="form-error">
                    <span className="num">Line {er.line}</span>: {er.message}
                  </li>
                ))}
              </ul>
            )}
            {result.leases.length > 0 && (
              <div
                className="ip-scroll ip-import__table"
                role="region"
                aria-label="Parsed leases"
                tabIndex={0}
              >
                <table className="ip-table">
                  <thead>
                    <tr>
                      <th scope="col">IP</th>
                      <th scope="col">MAC</th>
                      <th scope="col">Hostname</th>
                      <th scope="col">Expires</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.leases.map((l, i) => (
                      <tr key={`${l.ip}-${i}`}>
                        <td className="ip-mono">{l.ip}</td>
                        <td className="ip-mono">{l.mac}</td>
                        <td>{l.hostname || "-"}</td>
                        <td className="num">{relativeExpiry(l.expires_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="mdialog__actions">
          <button
            type="button"
            className="btn btn--secondary"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn--secondary" disabled={busy}>
            Preview
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!canImport}
            onClick={() => void run(false)}
          >
            Import
          </button>
        </div>
      </form>
    </Dialog>
  );
}
