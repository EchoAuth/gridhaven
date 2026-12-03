import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { api } from "../api/client";
import AgentRollout from "./AgentRollout";
import type { AgentRelease, AgentToken, AgentTokenCreated } from "../api/types";
import AddAgentDialog from "./AddAgentDialog";
import { envFile, installCommand } from "./agentInstall";
import CopyField from "./CopyField";
import EnrolmentKeysPanel from "./EnrolmentKeysPanel";
import { formatAbsolute, formatRelative } from "./format";
import { messageOf } from "./TokensSection";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; tokens: AgentToken[] };

function Status({ t }: { t: AgentToken }) {
  const kind = !t.agent ? "never" : t.agent.online ? "online" : "offline";
  const text =
    kind === "never"
      ? "Never connected"
      : kind === "online"
        ? "Online"
        : "Offline";
  return (
    <span className="agents__status">
      <span
        className={`agents__shape agents__shape--${kind}`}
        aria-hidden="true"
      />
      {text}
    </span>
  );
}

function RenameInput({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void onSave(value.trim());
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };
  return (
    <input
      ref={ref}
      className="field__input"
      aria-label="Agent name"
      value={value}
      maxLength={80}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={onKey}
    />
  );
}

export default function AgentsSection() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [adding, setAdding] = useState(false);
  const [keysVersion, setKeysVersion] = useState(0);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [rotated, setRotated] = useState<{
    label: string;
    made: AgentTokenCreated;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [mutError, setMutError] = useState<string | null>(null);
  const [release, setRelease] = useState<AgentRelease | "loading" | null>(
    "loading",
  );
  const addRef = useRef<HTMLButtonElement>(null);

  const fetchTokens = useCallback(() => {
    api.agentTokens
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

  useEffect(() => {
    let live = true;
    Promise.resolve(api.agentRelease())
      .then((r) => live && setRelease(r))
      .catch(() => live && setRelease(null)); // a failed lookup leaves the line out
    return () => {
      live = false;
    };
  }, []);

  const patch = (fn: (t: AgentToken[]) => AgentToken[]) =>
    setLoad((l) =>
      l.status === "ready" ? { status: "ready", tokens: fn(l.tokens) } : l,
    );

  const rename = async (t: AgentToken, name: string) => {
    if (!t.agent) return;
    if (!name || name.length > 80) {
      setRenameError(
        name ? "Use 80 characters or fewer." : "Enter an agent name.",
      );
      return;
    }
    if (name === t.agent.name) {
      setRenaming(null);
      return;
    }
    setRenameError(null);
    try {
      const updated = await api.agents.rename(t.agent.id, name);
      patch((all) =>
        all.map((x) => (x.id === t.id ? { ...x, agent: updated } : x)),
      );
      setRenaming(null);
    } catch (err) {
      setRenameError(messageOf(err));
    }
  };

  const rotate = async (t: AgentToken, label: string) => {
    if (
      !window.confirm(
        `Rotate the token for ${label}? The current token stops working immediately.`,
      )
    )
      return;
    setMutError(null);
    setPending(true);
    try {
      const made = await api.agentTokens.rotate(t.id);
      const { token: _secret, ...info } = made;
      void _secret;
      patch((all) =>
        all.map((x) =>
          x.id === t.id ? { ...x, ...info, agent: info.agent ?? x.agent } : x,
        ),
      );
      setRotated({ label, made });
    } catch (err) {
      setMutError(messageOf(err));
    } finally {
      setPending(false);
    }
  };

  const revoke = async (t: AgentToken, label: string) => {
    if (
      !window.confirm(
        `Revoke ${label}? The agent on that host stops reporting immediately.`,
      )
    )
      return;
    setMutError(null);
    setPending(true);
    try {
      await api.agentTokens.revoke(t.id);
      patch((all) => all.filter((x) => x.id !== t.id));
      setRotated((r) => (r && r.made.id === t.id ? null : r));
    } catch (err) {
      setMutError(messageOf(err));
    } finally {
      setPending(false);
    }
  };

  const latest =
    typeof release === "object" && release ? release.latest_version : null;
  const origin = window.location.origin;
  const addButton = (
    <button
      ref={addRef}
      type="button"
      className="btn btn--primary"
      onClick={() => setAdding(true)}
    >
      Add agent
    </button>
  );

  return (
    <section className="settings__panel" aria-labelledby="agents-h">
      <div className="agents__head">
        <h2 id="agents-h" className="settings__title">
          Agents
        </h2>
        {load.status === "ready" && load.tokens.length > 0 && addButton}
      </div>

      {release === "loading" ? (
        <p
          className="agents__latest"
          aria-busy="true"
          aria-label="Loading latest agent version"
        >
          Latest agent version:{" "}
          <span className="agents__latest-skel" aria-hidden="true" />
        </p>
      ) : (
        release && (
          <p className="agents__latest">
            Latest agent version:{" "}
            <span className="num">{release.latest_version ?? "Unknown"}</span>
          </p>
        )
      )}

      <AgentRollout />

      {mutError && (
        <p className="settings__error" role="alert">
          {mutError}
        </p>
      )}

      {load.status === "loading" && (
        <div
          className="agents__skeleton"
          aria-busy="true"
          aria-label="Loading agents"
        >
          {[0, 1, 2].map((i) => (
            <div key={i} className="agents__skeleton-row" />
          ))}
        </div>
      )}
      {load.status === "error" && (
        <div className="settings__error" role="alert">
          <span>{load.message}</span>{" "}
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              setLoad({ status: "loading" });
              fetchTokens();
            }}
          >
            Retry
          </button>
        </div>
      )}
      {load.status === "ready" && load.tokens.length === 0 && (
        <div className="agents__empty">
          <p className="muted">
            No agents yet. Add one to report from a VPS or any host outside the
            lab.
          </p>
          <div>{addButton}</div>
        </div>
      )}
      {load.status === "ready" && load.tokens.length > 0 && (
        <table className="settings__table agents__table">
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Name</th>
              <th scope="col">Host</th>
              <th scope="col">Version</th>
              <th scope="col">Last seen</th>
              <th scope="col">Tags</th>
              <th scope="col">Token</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {load.tokens.map((t) => {
              const label = t.agent?.name ?? t.name;
              const seen = t.agent?.last_seen_at;
              return (
                <tr key={t.id}>
                  <td data-label="Status">
                    <Status t={t} />
                  </td>
                  <td data-label="Name">
                    {t.agent && renaming === t.agent.id ? (
                      <div className="agents__rename">
                        <RenameInput
                          initial={t.agent.name}
                          onSave={(n) => rename(t, n)}
                          onCancel={() => {
                            setRenaming(null);
                            setRenameError(null);
                          }}
                        />
                        {renameError && (
                          <span className="settings__error" role="alert">
                            {renameError}
                          </span>
                        )}
                      </div>
                    ) : (
                      label
                    )}
                  </td>
                  <td data-label="Host">{t.agent?.hostname ?? "-"}</td>
                  <td data-label="Version" className="num">
                    {t.agent?.version ?? "-"}
                    {t.agent?.outdated && (
                      <span
                        className="agents__badge agents__outdated"
                        title={
                          latest
                            ? `Latest is ${latest}`
                            : "A newer agent version is available"
                        }
                      >
                        Outdated
                      </span>
                    )}
                  </td>
                  <td data-label="Last seen" className="num">
                    {seen ? (
                      <time dateTime={seen} title={formatAbsolute(seen)}>
                        {formatRelative(seen)}
                      </time>
                    ) : (
                      "Never"
                    )}
                  </td>
                  <td data-label="Tags">
                    {t.tags.length ? (
                      <span className="agents__chips">
                        {t.tags.map((g) => (
                          <span key={g} className="agents__chip">
                            {g}
                          </span>
                        ))}
                      </span>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td data-label="Token" className="mono">
                    {t.prefix}…
                  </td>
                  <td className="settings__actions">
                    <span className="agents__actions">
                      {t.agent && (
                        <button
                          type="button"
                          className="btn btn--secondary"
                          aria-label={`Rename ${label}`}
                          onClick={() => {
                            setRenameError(null);
                            setRenaming(t.agent!.id);
                          }}
                        >
                          Rename
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn--secondary"
                        disabled={pending}
                        aria-label={`Rotate token for ${label}`}
                        onClick={() => rotate(t, label)}
                      >
                        Rotate token
                      </button>
                      <button
                        type="button"
                        className="btn btn--danger"
                        disabled={pending}
                        aria-label={`Revoke ${label}`}
                        onClick={() => revoke(t, label)}
                      >
                        Revoke
                      </button>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <EnrolmentKeysPanel refreshToken={keysVersion} />

      {adding && (
        <AddAgentDialog
          onClose={() => setAdding(false)}
          onCreated={(info) => patch((all) => [info, ...all])}
          onKeyCreated={() => setKeysVersion((v) => v + 1)}
        />
      )}
      <div>
        {rotated && (
          <div className="settings__callout">
            <p role="status">
              New token for {rotated.label}. This secret is shown once.
            </p>
            <CopyField
              label="Install command"
              value={installCommand(origin, {
                token: rotated.made.token,
                name: rotated.label,
                tags: rotated.made.tags,
              })}
            />
            <CopyField
              multiline
              label="Env file"
              value={envFile(origin, rotated.made.token)}
            />
            <div>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setRotated(null)}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
