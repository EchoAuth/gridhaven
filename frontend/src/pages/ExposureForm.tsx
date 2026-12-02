import { useId, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Exposure, ExposureKind, ExposureProtocol, Node } from "../api/types";
import { messageOf } from "../domains/common";
import Dialog from "../models/Dialog";

type Field = "hostname" | "external_port" | "internal_port";

const portOk = (s: string) => {
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= 65535;
};

export default function ExposureForm({
  exposure,
  canvasId,
  nodes,
  onClose,
  onSaved,
}: {
  exposure: Exposure | null;
  canvasId: number;
  nodes: Pick<Node, "id" | "label">[];
  onClose: () => void;
  onSaved: (e: Exposure) => void;
}) {
  const uid = useId();
  const [kind, setKind] = useState<ExposureKind>(exposure?.kind ?? "tunnel");
  const [hostname, setHostname] = useState(exposure?.hostname ?? "");
  const [extPort, setExtPort] = useState(exposure?.external_port != null ? String(exposure.external_port) : "");
  const [protocol, setProtocol] = useState<ExposureProtocol>(exposure?.protocol ?? "https");
  const [nodeId, setNodeId] = useState(exposure?.node_id != null ? String(exposure.node_id) : "");
  const [intPort, setIntPort] = useState(exposure?.internal_port != null ? String(exposure.internal_port) : "");
  const [intended, setIntended] = useState(exposure?.intended ?? true);
  const [notes, setNotes] = useState(exposure?.notes ?? "");
  const [error, setError] = useState<{ field: Field | null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  function validate(): { field: Field; message: string } | null {
    if (kind === "tunnel" && !hostname.trim())
      return { field: "hostname", message: "Hostname is required for a tunnel" };
    if (kind === "port_forward" && extPort.trim() === "")
      return { field: "external_port", message: "External port is required for a port forward" };
    if (extPort.trim() !== "" && !portOk(extPort))
      return { field: "external_port", message: "External port must be between 1 and 65535" };
    if (intPort.trim() !== "" && !portOk(intPort))
      return { field: "internal_port", message: "Internal port must be between 1 and 65535" };
    return null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const bad = validate();
    if (bad) return setError(bad);
    setBusy(true);
    setError(null);
    const body = {
      kind,
      hostname: hostname.trim(),
      external_port: extPort.trim() === "" ? null : Number(extPort),
      protocol,
      node_id: nodeId === "" ? null : Number(nodeId),
      internal_port: intPort.trim() === "" ? null : Number(intPort),
      intended,
      notes,
    };
    try {
      const saved = exposure
        ? await api.updateExposure(exposure.id, body)
        : await api.createExposure({ canvas_id: canvasId, ...body });
      onSaved(saved);
    } catch (err) {
      setError({ field: null, message: messageOf(err) });
      setBusy(false);
    }
  }

  const err = (k: Field) =>
    error?.field === k ? (
      <span id={`${uid}-${k}-err`} role="alert" className="form-error">
        {error.message}
      </span>
    ) : null;
  const aria = (k: Field) =>
    error?.field === k ? { "aria-invalid": true as const, "aria-describedby": `${uid}-${k}-err` } : {};

  return (
    <Dialog title={exposure ? "Edit exposure" : "New exposure"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        <div className="dm-form-pair">
          <label className="mdialog__field" htmlFor={`${uid}-kind`}>
            Kind
            <select
              id={`${uid}-kind`}
              className="mdialog__input"
              value={kind}
              onChange={(e) => setKind(e.target.value as ExposureKind)}
            >
              <option value="tunnel">Tunnel</option>
              <option value="port_forward">Port forward</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="mdialog__field" htmlFor={`${uid}-proto`}>
            Protocol
            <select
              id={`${uid}-proto`}
              className="mdialog__input"
              value={protocol}
              onChange={(e) => setProtocol(e.target.value as ExposureProtocol)}
            >
              <option value="https">https</option>
              <option value="http">http</option>
              <option value="tcp">tcp</option>
              <option value="udp">udp</option>
            </select>
          </label>
        </div>
        <label className="mdialog__field" htmlFor={`${uid}-host`}>
          Hostname{kind === "tunnel" ? " (required)" : ""}
          <input
            id={`${uid}-host`}
            className="mdialog__input dm-mono"
            value={hostname}
            placeholder="app.example.net"
            onChange={(e) => setHostname(e.target.value)}
            {...aria("hostname")}
          />
          {err("hostname")}
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-ext`}>
          External port{kind === "port_forward" ? " (required)" : ""}
          <input
            id={`${uid}-ext`}
            className="mdialog__input dm-mono"
            inputMode="numeric"
            value={extPort}
            onChange={(e) => setExtPort(e.target.value)}
            {...aria("external_port")}
          />
          {err("external_port")}
        </label>
        <div className="dm-form-pair">
          <label className="mdialog__field" htmlFor={`${uid}-node`}>
            Device
            <select
              id={`${uid}-node`}
              className="mdialog__input"
              value={nodeId}
              onChange={(e) => setNodeId(e.target.value)}
            >
              <option value="">None</option>
              {nodes.map((n) => (
                <option key={n.id} value={String(n.id)}>
                  {n.label}
                </option>
              ))}
            </select>
          </label>
          <label className="mdialog__field" htmlFor={`${uid}-int`}>
            Internal port
            <input
              id={`${uid}-int`}
              className="mdialog__input dm-mono"
              inputMode="numeric"
              value={intPort}
              onChange={(e) => setIntPort(e.target.value)}
              {...aria("internal_port")}
            />
            {err("internal_port")}
          </label>
        </div>
        <label className="dm-check-field" htmlFor={`${uid}-intended`}>
          <input
            id={`${uid}-intended`}
            type="checkbox"
            checked={intended}
            onChange={(e) => setIntended(e.target.checked)}
          />
          Intended to be reachable
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-notes`}>
          Notes
          <textarea
            id={`${uid}-notes`}
            className="mdialog__input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        {error && error.field === null && (
          <p role="alert" className="form-error">
            {error.message}
          </p>
        )}
        <div className="mdialog__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {exposure ? "Save exposure" : "Create exposure"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
