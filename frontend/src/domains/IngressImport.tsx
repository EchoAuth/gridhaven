import { useId, useState } from "react";
import { api } from "../api/client";
import type { IngressImportResult } from "../api/types";
import Dialog from "../models/Dialog";
import { messageOf } from "./common";
import { exposureEndpoint, exposureTarget } from "./domainFormat";

const MAX_BYTES = 1024 * 1024;

export default function IngressImport({
  canvasId,
  onClose,
  onImported,
}: {
  canvasId: number;
  onClose: () => void;
  onImported: (result: IngressImportResult) => void;
}) {
  const uid = useId();
  const [content, setContent] = useState("");
  const [preview, setPreview] = useState<{ content: string; result: IngressImportResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fresh = preview !== null && preview.content === content;
  const result = fresh ? preview.result : null;
  const canImport = result !== null && result.errors.length === 0 && !busy;

  async function run(dry: boolean) {
    if (busy) return;
    if (!content.trim()) return setError("Paste a cloudflared config.yml first");
    if (content.length > MAX_BYTES) return setError("Content is larger than 1 MB");
    setBusy(true);
    setError(null);
    try {
      const res = await api.importTunnelIngress({ canvas_id: canvasId, content, dry_run: dry });
      if (dry) setPreview({ content, result: res });
      else onImported(res);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Import tunnel ingress" onClose={onClose}>
      <form
        className="mdialog__form dm-import"
        onSubmit={(e) => {
          e.preventDefault();
          void run(true);
        }}
      >
        <label className="mdialog__field" htmlFor={`${uid}-content`}>
          cloudflared config.yml
          <textarea
            id={`${uid}-content`}
            className="mdialog__input dm-mono dm-import__text"
            rows={9}
            spellCheck={false}
            value={content}
            placeholder={"ingress:\n  - hostname: app.example.net\n    service: http://nas:8080\n  - service: http_status:404"}
            onChange={(e) => setContent(e.target.value)}
          />
        </label>

        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        {result && (
          <div className="dm-import__preview" aria-label="Preview result">
            <p className="dm-import__counts num">
              {result.created} to create, {result.unchanged} unchanged
            </p>
            {result.errors.length > 0 && (
              <ul className="dm-import__errors" aria-label="Import errors">
                {result.errors.map((er, i) => (
                  <li key={i} className="form-error">
                    <span className="num">Entry {er.index}</span>: {er.message}
                  </li>
                ))}
              </ul>
            )}
            {result.exposures.length > 0 && (
              <div className="dm-scroll dm-import__table" role="region" aria-label="Parsed exposures" tabIndex={0}>
                <table className="dm-table">
                  <thead>
                    <tr>
                      <th scope="col">Endpoint</th>
                      <th scope="col">Target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.exposures.map((x, i) => (
                      <tr key={`${x.hostname}-${i}`}>
                        <td className="dm-mono">{exposureEndpoint(x)}</td>
                        <td className="dm-mono">{exposureTarget(x)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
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
