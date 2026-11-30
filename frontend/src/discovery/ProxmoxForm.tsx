import { useId, useState, type FormEvent, type RefObject } from "react";
import { ApiError, api } from "../api/client";
import type { ProxmoxImportResult } from "../api/types";

const STORE_KEY = "gridhaven.proxmox.last";
const URL_RE = /^https?:\/\/\S+$/;
const TOKEN_RE = /^[^@\s]+@[^!\s]+![^\s]+$/;

interface Last {
  base_url: string;
  token_id: string;
  verify_tls: boolean;
}

function readLast(): Last {
  const fallback: Last = { base_url: "", token_id: "", verify_tls: true };
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return fallback;
    const v = JSON.parse(raw) as Partial<Last>;
    return {
      base_url: typeof v.base_url === "string" ? v.base_url : "",
      token_id: typeof v.token_id === "string" ? v.token_id : "",
      verify_tls: v.verify_tls !== false,
    };
  } catch {
    return fallback;
  }
}

export default function ProxmoxForm({
  onImported,
  urlRef,
}: {
  onImported: (r: ProxmoxImportResult) => void;
  urlRef?: RefObject<HTMLInputElement>;
}) {
  const id = useId();
  const [init] = useState(readLast);
  const [url, setUrl] = useState(init.base_url);
  const [tokenId, setTokenId] = useState(init.token_id);
  const [secret, setSecret] = useState("");
  const [verify, setVerify] = useState(init.verify_tls);
  const [errors, setErrors] = useState<{ url?: string; token?: string; secret?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    const base_url = url.trim();
    const token_id = tokenId.trim();
    const next: typeof errors = {};
    if (!URL_RE.test(base_url)) next.url = "Enter the API URL, such as https://pve.lan:8006";
    if (!TOKEN_RE.test(token_id)) next.token = "Format is user@realm!tokenname";
    if (!secret.trim()) next.secret = "Enter the token secret";
    setErrors(next);
    if (next.url || next.token || next.secret) return;
    setBusy(true);
    try {
      const result = await api.discovery.proxmox({ base_url, token_id, secret, verify_tls: verify });
      try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify({ base_url, token_id, verify_tls: verify }));
      } catch {
        /* storage unavailable */
      }
      setSecret("");
      onImported(result);
    } catch (err) {
      setServerError(err instanceof ApiError || err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="scan-form" onSubmit={submit} noValidate aria-label="Import from Proxmox">
      <div className="field">
        <label className="field__label" htmlFor={`${id}-url`}>
          API URL
        </label>
        <input
          id={`${id}-url`}
          ref={urlRef}
          className="input input--mono"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://pve.lan:8006"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={errors.url ? true : undefined}
          aria-describedby={errors.url ? `${id}-url-err` : undefined}
        />
        {errors.url && (
          <p id={`${id}-url-err`} className="field__error">
            {errors.url}
          </p>
        )}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-token`}>
          Token ID
        </label>
        <input
          id={`${id}-token`}
          className="input input--mono"
          value={tokenId}
          onChange={(e) => setTokenId(e.target.value)}
          placeholder="root@pam!gridhaven"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={errors.token ? true : undefined}
          aria-describedby={errors.token ? `${id}-token-err` : undefined}
        />
        {errors.token && (
          <p id={`${id}-token-err`} className="field__error">
            {errors.token}
          </p>
        )}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-secret`}>
          Secret
        </label>
        <input
          id={`${id}-secret`}
          type="password"
          className="input input--mono"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={errors.secret ? true : undefined}
          aria-describedby={`${id}-secret-hint${errors.secret ? ` ${id}-secret-err` : ""}`}
        />
        <p id={`${id}-secret-hint`} className="field__hint">
          Use a read-only token (PVEAuditor role). The secret is sent once and never stored.
        </p>
        {errors.secret && (
          <p id={`${id}-secret-err`} className="field__error">
            {errors.secret}
          </p>
        )}
      </div>
      <label className="check-row">
        <input type="checkbox" checked={verify} onChange={(e) => setVerify(e.target.checked)} />
        <span>Verify TLS certificate</span>
      </label>
      {serverError && (
        <p role="alert" className="field__error pve__error">
          {serverError}
        </p>
      )}
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {busy ? "Importing..." : "Import inventory"}
      </button>
    </form>
  );
}
