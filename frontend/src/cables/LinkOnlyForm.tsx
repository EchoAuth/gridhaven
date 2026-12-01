import { useId, useMemo, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Link, LinkKind, Node } from "../api/types";
import { KIND_LABELS, LINK_KINDS } from "../canvas/LinkForm";

export default function LinkOnlyForm({
  node,
  canvasId,
  nodes,
  connected,
  onCreated,
  onCancel,
}: {
  node: Node;
  canvasId: number;
  nodes: Node[];
  connected: Set<number>;
  onCreated: (l: Link) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState("");
  const [kind, setKind] = useState<LinkKind>("ethernet");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    return nodes
      .filter((n) => n.id !== node.id)
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.ip.toLowerCase().includes(q))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [nodes, node.id, query]);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    if (!target) {
      setError("Pick a device to connect to");
      return;
    }
    const id = Number(target);
    if (connected.has(id)) {
      setError("Already connected");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const link = await api.links.create(canvasId, { source_id: node.id, target_id: id, kind });
      onCreated(link);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? "Already connected" : e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="drawer__cable" onSubmit={(e) => void submit(e)} noValidate aria-label="Link without ports">
      <h5 className="cables__form-title">Link without ports</h5>
      <label className="field__label" htmlFor={`${uid}-q`}>
        Find device
      </label>
      <input
        id={`${uid}-q`}
        className="input"
        value={query}
        placeholder="Name or IP"
        onChange={(e) => setQuery(e.target.value)}
      />
      <label className="field__label" htmlFor={`${uid}-t`}>
        Connect to
      </label>
      <select
        id={`${uid}-t`}
        className="select"
        value={target}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${uid}-err` : undefined}
        onChange={(e) => {
          setTarget(e.target.value);
          setError(null);
        }}
      >
        <option value="">{options.length ? "Choose a device" : "No matching devices"}</option>
        {options.map((n) => (
          <option key={n.id} value={n.id}>
            {n.ip ? `${n.label} (${n.ip})` : n.label}
          </option>
        ))}
      </select>
      <label className="field__label" htmlFor={`${uid}-k`}>
        Cable kind
      </label>
      <select id={`${uid}-k`} className="select" value={kind} onChange={(e) => setKind(e.target.value as LinkKind)}>
        {LINK_KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABELS[k]}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${uid}-err`} role="alert" className="field__error">
          {error}
        </p>
      )}
      <div className="drawer__cable-actions">
        <button type="submit" className="btn btn--secondary" disabled={busy}>
          {busy ? "Creating..." : "Create"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
