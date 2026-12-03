import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { EnrolmentKey, EnrolmentKeyCreate, EnrolmentKeyCreated } from "../api/types";
import AgentFormFields, { useCanvases } from "./AgentFormFields";
import { installCommand, parseTags } from "./agentInstall";
import CopyField from "./CopyField";
import { formatAbsolute } from "./format";
import { messageOf } from "./TokensSection";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; keys: EnrolmentKey[] };

function stateLabel(k: EnrolmentKey): string | null {
  if (k.usable) return null;
  if (k.expires_at && new Date(k.expires_at).getTime() <= Date.now()) return "Expired";
  if (k.max_uses !== null && k.uses >= k.max_uses) return "Used up";
  return "Expired";
}

export default function EnrolmentKeysPanel({ refreshToken = 0 }: { refreshToken?: number }) {
  const canvases = useCanvases();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [name, setName] = useState("");
  const [canvasId, setCanvasId] = useState("");
  const [tags, setTags] = useState("");
  const [expiry, setExpiry] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [mutError, setMutError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<EnrolmentKeyCreated | null>(null);

  const fetchKeys = useCallback(() => {
    api.enrolmentKeys
      .list()
      .then((keys) => {
        if (!Array.isArray(keys)) throw new Error("Unexpected response");
        setLoad({ status: "ready", keys });
      })
      .catch((e) => setLoad({ status: "error", message: messageOf(e) }));
  }, []);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys, refreshToken]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    setNameError(null);
    setFieldError(null);
    if (!trimmed || trimmed.length > 80) {
      setNameError(trimmed ? "Use 80 characters or fewer." : "Enter a key name.");
      return;
    }
    const body: EnrolmentKeyCreate = {
      name: trimmed,
      canvas_id: canvasId ? Number(canvasId) : null,
      tags: parseTags(tags),
    };
    if (expiry) {
      const at = new Date(`${expiry}T23:59:59`);
      if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) {
        setFieldError("Expiry must be a future date.");
        return;
      }
      body.expires_at = at.toISOString();
    }
    if (maxUses.trim()) {
      const n = Number(maxUses);
      if (!Number.isInteger(n) || n < 1 || n > 10000) {
        setFieldError("Max uses must be a whole number from 1 to 10000.");
        return;
      }
      body.max_uses = n;
    }
    setMutError(null);
    setPending(true);
    try {
      const made = await api.enrolmentKeys.create(body);
      setCreated(made);
      setName("");
      setTags("");
      setExpiry("");
      setMaxUses("");
      const { key: _secret, ...info } = made;
      void _secret;
      setLoad((l) => (l.status === "ready" ? { status: "ready", keys: [info, ...l.keys] } : l));
    } catch (err) {
      setMutError(messageOf(err));
    } finally {
      setPending(false);
    }
  };

  const revoke = async (k: EnrolmentKey) => {
    if (!window.confirm(`Revoke enrolment key ${k.name}? Hosts can no longer enrol with it.`)) return;
    setMutError(null);
    setPending(true);
    try {
      await api.enrolmentKeys.revoke(k.id);
      setLoad((l) => (l.status === "ready" ? { status: "ready", keys: l.keys.filter((x) => x.id !== k.id) } : l));
    } catch (err) {
      setMutError(messageOf(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="agents__keys" role="group" aria-labelledby="enrol-h">
      <h3 id="enrol-h" className="settings__subtitle">
        Enrolment keys
      </h3>
      <p className="muted small">
        One key enrols many hosts. Each host exchanges it for its own agent token.
      </p>
      <form className="settings__form" onSubmit={submit} noValidate>
        <div className="agents__formgrid">
          <AgentFormFields
            idPrefix="key"
            nameLabel="Key name"
            name={name}
            canvasId={canvasId}
            tags={tags}
            canvases={canvases}
            nameError={nameError}
            onName={setName}
            onCanvas={setCanvasId}
            onTags={setTags}
          />
          <div className="field">
            <label className="field__label" htmlFor="key-expiry">
              Expires on (optional)
            </label>
            <input id="key-expiry" type="date" className="field__input" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="key-max">
              Max uses (optional)
            </label>
            <input
              id="key-max"
              inputMode="numeric"
              className="field__input num"
              value={maxUses}
              autoComplete="off"
              onChange={(e) => setMaxUses(e.target.value)}
            />
          </div>
        </div>
        {fieldError && (
          <p className="settings__error" role="alert">
            {fieldError}
          </p>
        )}
        <div className="agents__formactions">
          <button type="submit" className="btn btn--secondary" disabled={pending}>
            Create key
          </button>
        </div>
      </form>

      <div>
        {created && (
          <div className="settings__callout">
            <p role="status">This secret is shown once. Run the command on each host, changing the name.</p>
            <CopyField
              label="Fleet install command"
              value={installCommand(window.location.origin, { key: created.key, name: "vps-1", tags: created.tags })}
            />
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
      {load.status === "loading" && <p className="muted">Loading enrolment keys</p>}
      {load.status === "error" && (
        <div className="settings__error" role="alert">
          <span>{load.message}</span>{" "}
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              setLoad({ status: "loading" });
              fetchKeys();
            }}
          >
            Retry
          </button>
        </div>
      )}
      {load.status === "ready" && load.keys.length === 0 && <p className="muted">No enrolment keys.</p>}
      {load.status === "ready" && load.keys.length > 0 && (
        <table className="settings__table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Prefix</th>
              <th scope="col">Uses</th>
              <th scope="col">Expires</th>
              <th scope="col">State</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {load.keys.map((k) => (
              <tr key={k.id}>
                <td data-label="Name">{k.name}</td>
                <td data-label="Prefix" className="mono">
                  {k.prefix}…
                </td>
                <td data-label="Uses" className="num">
                  {k.uses} / {k.max_uses ?? "unlimited"}
                </td>
                <td data-label="Expires" className="num">
                  {k.expires_at ? <time dateTime={k.expires_at}>{formatAbsolute(k.expires_at)}</time> : "Never"}
                </td>
                <td data-label="State">
                  {stateLabel(k) ? <span className="agents__badge">{stateLabel(k)}</span> : "Active"}
                </td>
                <td className="settings__actions">
                  <button
                    type="button"
                    className="btn btn--danger"
                    disabled={pending}
                    aria-label={`Revoke key ${k.name}`}
                    onClick={() => revoke(k)}
                  >
                    Revoke
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
