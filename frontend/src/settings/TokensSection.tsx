import { useCallback, useEffect, useState, type FormEvent, type RefObject } from "react";
import { ApiError, api } from "../api/client";
import type { ApiTokenCreated, ApiTokenInfo } from "../api/types";
import CopyField from "./CopyField";
import { formatAbsolute, formatRelative } from "./format";

export const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; tokens: ApiTokenInfo[] };

interface Props {
  nameRef?: RefObject<HTMLInputElement>;
}

export default function TokensSection({ nameRef }: Props) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [created, setCreated] = useState<ApiTokenCreated | null>(null);
  const [pending, setPending] = useState(false);
  const [mutError, setMutError] = useState<string | null>(null);

  const fetchTokens = useCallback(() => {
    api.tokens
      .list()
      .then((tokens) => {
        if (!Array.isArray(tokens)) throw new Error("Unexpected response");
        setLoad({ status: "ready", tokens });
      })
      .catch((e) => setLoad({ status: "error", message: messageOf(e) }));
  }, []);

  useEffect(() => {
    fetchTokens();
  }, [fetchTokens]);

  const retry = () => {
    setLoad({ status: "loading" });
    fetchTokens();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 80) {
      setNameError(trimmed ? "Use 80 characters or fewer." : "Enter a token name.");
      return;
    }
    setNameError(null);
    setMutError(null);
    setPending(true);
    try {
      const made = await api.tokens.create(trimmed);
      setCreated(made);
      setName("");
      const { token: _secret, ...info } = made;
      void _secret;
      setLoad((l) => (l.status === "ready" ? { status: "ready", tokens: [info, ...l.tokens] } : l));
    } catch (err) {
      setMutError(messageOf(err));
    } finally {
      setPending(false);
    }
  };

  const revoke = async (t: ApiTokenInfo) => {
    if (!window.confirm(`Revoke token ${t.name}? Clients using it stop working immediately.`)) return;
    setMutError(null);
    setPending(true);
    try {
      await api.tokens.revoke(t.id);
      setLoad((l) =>
        l.status === "ready" ? { status: "ready", tokens: l.tokens.filter((x) => x.id !== t.id) } : l,
      );
    } catch (err) {
      setMutError(messageOf(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="settings__panel" aria-labelledby="tokens-h">
      <h2 id="tokens-h" className="settings__title">
        API tokens
      </h2>
      <form className="settings__form" onSubmit={submit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor="token-name">
            Token name
          </label>
          <div className="settings__inline">
            <input
              id="token-name"
              ref={nameRef}
              className="field__input"
              value={name}
              maxLength={80}
              autoComplete="off"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? "token-name-err" : undefined}
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" className="btn btn--primary" disabled={pending}>
              Create token
            </button>
          </div>
          {nameError && (
            <p id="token-name-err" className="settings__error" role="alert">
              {nameError}
            </p>
          )}
        </div>
      </form>

      <div aria-live="polite">
        {created && (
          <div className="settings__callout">
            <p>Copy this token now. It will not be shown again.</p>
            <CopyField label="New token" value={created.token} />
            <div>
              <button type="button" className="btn btn--secondary" onClick={() => setCreated(null)}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>

      {mutError && (
        <p className="settings__error" role="alert">
          {mutError}
        </p>
      )}

      {load.status === "loading" && <p className="muted">Loading tokens</p>}
      {load.status === "error" && (
        <div className="settings__error" role="alert">
          <span>{load.message}</span>{" "}
          <button type="button" className="btn btn--secondary" onClick={retry}>
            Retry
          </button>
        </div>
      )}
      {load.status === "ready" && load.tokens.length === 0 && (
        <p className="muted">No API tokens. Create one for scripts and integrations.</p>
      )}
      {load.status === "ready" && load.tokens.length > 0 && (
        <table className="settings__table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Prefix</th>
              <th scope="col">Created</th>
              <th scope="col">Last used</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {load.tokens.map((t) => (
              <tr key={t.id}>
                <td data-label="Name">{t.name}</td>
                <td data-label="Prefix" className="mono">
                  {t.prefix}…
                </td>
                <td data-label="Created" className="num">
                  <time dateTime={t.created_at} title={formatAbsolute(t.created_at)}>
                    {formatRelative(t.created_at)}
                  </time>
                </td>
                <td data-label="Last used" className="num">
                  {t.last_used_at ? (
                    <time dateTime={t.last_used_at} title={formatAbsolute(t.last_used_at)}>
                      {formatRelative(t.last_used_at)}
                    </time>
                  ) : (
                    "Never"
                  )}
                </td>
                <td className="settings__actions">
                  <button
                    type="button"
                    className="btn btn--danger"
                    disabled={pending}
                    aria-label={`Revoke ${t.name}`}
                    onClick={() => revoke(t)}
                  >
                    Revoke
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small">
        Send as <code className="mono">Authorization: Bearer &lt;token&gt;</code>
      </p>
    </section>
  );
}
