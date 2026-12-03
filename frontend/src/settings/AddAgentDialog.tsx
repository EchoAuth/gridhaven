import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api } from "../api/client";
import type { AgentToken, AgentTokenCreated } from "../api/types";
import Dialog from "../models/Dialog";
import AgentFormFields, { useCanvases } from "./AgentFormFields";
import { ansiblePlaybook, bulkSshScript, envFile, installCommand, parseHosts, parseTags } from "./agentInstall";
import CopyField from "./CopyField";
import { messageOf } from "./TokensSection";

interface Props {
  onClose: () => void;
  onCreated: (t: AgentToken) => void;
  /** Called after a bulk or Ansible enrolment key is created, so the key list can refresh. */
  onKeyCreated?: () => void;
}

type Mode = "one" | "ssh" | "ansible";
const TABS: { id: Mode; label: string }[] = [
  { id: "one", label: "One host" },
  { id: "ssh", label: "Many hosts (SSH)" },
  { id: "ansible", label: "Ansible" },
];

interface BulkResult {
  mode: "ssh" | "ansible";
  text: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const inOneDay = () => new Date(Date.now() + DAY_MS).toISOString();

export default function AddAgentDialog({ onClose, onCreated, onKeyCreated }: Props) {
  const canvases = useCanvases();
  const [name, setName] = useState("");
  const [canvasId, setCanvasId] = useState("");
  const [tags, setTags] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<AgentTokenCreated | null>(null);
  const [mode, setMode] = useState<Mode>("one");
  const [hostsRaw, setHostsRaw] = useState("");
  const [sshUser, setSshUser] = useState("");
  const [bulk, setBulk] = useState<BulkResult | null>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<Record<Mode, HTMLButtonElement | null>>({ one: null, ssh: null, ansible: null });
  const parsed = parseHosts(hostsRaw);

  const onTabKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === mode);
    const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length].id;
    setMode(next);
    setError(null);
    tabRefs.current[next]?.focus();
  };

  const submitBulk = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 80) {
      setNameError(trimmed ? "Use 80 characters or fewer." : "Enter a key name.");
      return;
    }
    setNameError(null);
    setError(null);
    setPending(true);
    try {
      const tagList = parseTags(tags);
      const ssh = mode === "ssh";
      const made = await api.enrolmentKeys.create({
        name: trimmed,
        canvas_id: canvasId ? Number(canvasId) : null,
        tags: tagList,
        ...(ssh ? { max_uses: parsed.hosts.length } : {}),
        expires_at: inOneDay(),
      });
      const origin = window.location.origin;
      const text = ssh
        ? bulkSshScript(origin, { key: made.key, tags: tagList, hosts: parsed.hosts, sshUser })
        : ansiblePlaybook(origin, { key: made.key, tags: tagList });
      onKeyCreated?.();
      setBulk({ mode: ssh ? "ssh" : "ansible", text });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPending(false);
    }
  };

  const download = (r: BulkResult) => {
    const blob = new Blob([r.text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = r.mode === "ssh" ? "gridhaven-agents.sh" : "gridhaven-agents.yml";
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (created || bulk) doneRef.current?.focus();
  }, [created, bulk]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 80) {
      setNameError(trimmed ? "Use 80 characters or fewer." : "Enter an agent name.");
      return;
    }
    setNameError(null);
    setError(null);
    setPending(true);
    try {
      const made = await api.agentTokens.create({
        name: trimmed,
        canvas_id: canvasId ? Number(canvasId) : null,
        tags: parseTags(tags),
      });
      const { token: _secret, ...info } = made;
      void _secret;
      onCreated(info);
      setCreated(made);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPending(false);
    }
  };

  if (bulk) {
    return (
      <Dialog title={bulk.mode === "ssh" ? "Bulk install ready" : "Ansible install ready"} onClose={onClose}>
        <p className="mdialog__plain">This secret is shown once.</p>
        <CopyField
          multiline
          label={bulk.mode === "ssh" ? "Bulk SSH script" : "Ansible playbook"}
          value={bulk.text}
        />
        <p className="muted small">Gridhaven never runs this script. Run it from a machine with SSH access.</p>
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={() => download(bulk)}>
            Download
          </button>
          <button ref={doneRef} type="button" className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </Dialog>
    );
  }

  if (created) {
    const origin = window.location.origin;
    return (
      <Dialog title="Agent added" onClose={onClose}>
        <p className="mdialog__plain">
          This secret is shown once. Run the command on the host, or save the env file for a manual install.
        </p>
        <CopyField
          label="Install command"
          value={installCommand(origin, { token: created.token, name: created.name, tags: created.tags })}
        />
        <CopyField multiline label="Env file" value={envFile(origin, created.token)} />
        <div className="mdialog__actions">
          <button ref={doneRef} type="button" className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Add agent" onClose={onClose}>
      <div className="addtabs" role="tablist" aria-label="Install method" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[t.id] = el;
            }}
            id={`addtab-${t.id}`}
            type="button"
            role="tab"
            className="addtabs__tab"
            aria-selected={mode === t.id}
            aria-controls="addtab-panel"
            tabIndex={mode === t.id ? 0 : -1}
            onClick={() => {
              setMode(t.id);
              setError(null);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <form
        id="addtab-panel"
        role="tabpanel"
        aria-labelledby={`addtab-${mode}`}
        className="settings__form"
        onSubmit={mode === "one" ? submit : submitBulk}
        noValidate
      >
        <AgentFormFields
          idPrefix="agent"
          nameLabel={mode === "one" ? "Agent name" : "Key name"}
          name={name}
          canvasId={canvasId}
          tags={tags}
          canvases={canvases}
          nameError={nameError}
          onName={setName}
          onCanvas={setCanvasId}
          onTags={setTags}
        />
        {mode === "ssh" && (
          <>
            <div className="field">
              <label className="field__label" htmlFor="agent-hosts">
                Hostnames
              </label>
              <textarea
                id="agent-hosts"
                className="hostlist"
                value={hostsRaw}
                rows={5}
                spellCheck={false}
                autoComplete="off"
                placeholder={"vps-fra-1.example.com\nroot@10.0.0.5 nas"}
                aria-describedby="agent-hosts-help"
                onChange={(e) => setHostsRaw(e.target.value)}
              />
              {parsed.errors.length > 0 ? (
                <ul id="agent-hosts-help" className="settings__error hostlist__errors" role="alert">
                  {parsed.errors.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              ) : (
                <p id="agent-hosts-help" className="muted small">
                  {parsed.hosts.length === 0
                    ? "One host per line: host, user@host or host name."
                    : `${parsed.hosts.length} ${parsed.hosts.length === 1 ? "host" : "hosts"} ready.`}
                </p>
              )}
            </div>
            <div className="field">
              <label className="field__label" htmlFor="agent-ssh-user">
                SSH user (optional)
              </label>
              <input
                id="agent-ssh-user"
                className="field__input"
                value={sshUser}
                autoComplete="off"
                onChange={(e) => setSshUser(e.target.value)}
              />
            </div>
          </>
        )}
        {error && (
          <p className="settings__error" role="alert">
            {error}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={pending || (mode === "ssh" && (parsed.hosts.length === 0 || parsed.errors.length > 0))}
          >
            {mode === "one" ? "Create agent" : pending ? "Creating key" : "Create key"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
