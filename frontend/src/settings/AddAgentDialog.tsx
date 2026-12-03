import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { AgentToken, AgentTokenCreated } from "../api/types";
import Dialog from "../models/Dialog";
import AgentFormFields, { useCanvases } from "./AgentFormFields";
import { envFile, installCommand, parseTags } from "./agentInstall";
import CopyField from "./CopyField";
import { messageOf } from "./TokensSection";

interface Props {
  onClose: () => void;
  onCreated: (t: AgentToken) => void;
}

export default function AddAgentDialog({ onClose, onCreated }: Props) {
  const canvases = useCanvases();
  const [name, setName] = useState("");
  const [canvasId, setCanvasId] = useState("");
  const [tags, setTags] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<AgentTokenCreated | null>(null);
  const doneRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (created) doneRef.current?.focus();
  }, [created]);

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
      <form className="settings__form" onSubmit={submit} noValidate>
        <AgentFormFields
          idPrefix="agent"
          nameLabel="Agent name"
          name={name}
          canvasId={canvasId}
          tags={tags}
          canvases={canvases}
          nameError={nameError}
          onName={setName}
          onCanvas={setCanvasId}
          onTags={setTags}
        />
        {error && (
          <p className="settings__error" role="alert">
            {error}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={pending}>
            Create agent
          </button>
        </div>
      </form>
    </Dialog>
  );
}
