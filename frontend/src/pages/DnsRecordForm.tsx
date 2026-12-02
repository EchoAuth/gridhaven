import { useId, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { DnsRecord, DnsRecordType, Node } from "../api/types";
import { looksLikeIpv4 } from "../domains/domainFormat";
import { messageOf } from "../domains/common";
import Dialog from "../models/Dialog";

export const RECORD_TYPES: DnsRecordType[] = [
  "A",
  "AAAA",
  "CNAME",
  "MX",
  "TXT",
  "NS",
  "SRV",
  "CAA",
];

export function validateRecordValue(type: DnsRecordType, value: string): string | null {
  const v = value.trim();
  if (!v) return "Value is required";
  if (type === "A" && !looksLikeIpv4(v)) return "An A record needs an IPv4 address, like 10.0.0.5";
  if (type === "AAAA" && !v.includes(":")) return "An AAAA record needs an IPv6 address, like fd00::5";
  return null;
}

export default function DnsRecordForm({
  domainId,
  record,
  nodes,
  onClose,
  onSaved,
}: {
  domainId: number;
  record: DnsRecord | null;
  nodes: Pick<Node, "id" | "label">[];
  onClose: () => void;
  onSaved: (record: DnsRecord) => void;
}) {
  const uid = useId();
  const [name, setName] = useState(record?.name ?? "@");
  const [type, setType] = useState<DnsRecordType>(record?.type ?? "A");
  const [value, setValue] = useState(record?.value ?? "");
  const [ttl, setTtl] = useState(record?.ttl != null ? String(record.ttl) : "");
  const [proxied, setProxied] = useState(record?.proxied ?? false);
  const [nodeId, setNodeId] = useState(record?.node_id != null ? String(record.node_id) : "");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const [error, setError] = useState<{ field: "value" | "ttl" | null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const bad = validateRecordValue(type, value);
    if (bad) return setError({ field: "value", message: bad });
    const ttlNum = ttl.trim() === "" ? null : Number(ttl);
    if (ttlNum !== null && (!Number.isInteger(ttlNum) || ttlNum < 0))
      return setError({ field: "ttl", message: "TTL must be a whole number of seconds" });
    setBusy(true);
    setError(null);
    const body = {
      name: name.trim() || "@",
      type,
      value: value.trim(),
      ttl: ttlNum,
      proxied,
      node_id: nodeId === "" ? null : Number(nodeId),
      notes,
    };
    try {
      const saved = record
        ? await api.updateDnsRecord(record.id, body)
        : await api.createDnsRecord(domainId, body);
      onSaved(saved);
    } catch (err) {
      setError({ field: null, message: messageOf(err) });
      setBusy(false);
    }
  }

  const fieldErr = (k: "value" | "ttl") =>
    error?.field === k ? (
      <span id={`${uid}-${k}-err`} role="alert" className="form-error">
        {error.message}
      </span>
    ) : null;
  const aria = (k: "value" | "ttl") =>
    error?.field === k ? { "aria-invalid": true as const, "aria-describedby": `${uid}-${k}-err` } : {};

  return (
    <Dialog title={record ? "Edit DNS record" : "New DNS record"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit} noValidate>
        <div className="dm-form-pair">
          <label className="mdialog__field" htmlFor={`${uid}-name`}>
            Name
            <input
              id={`${uid}-name`}
              className="mdialog__input dm-mono"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="mdialog__field" htmlFor={`${uid}-type`}>
            Type
            <select
              id={`${uid}-type`}
              className="mdialog__input"
              value={type}
              onChange={(e) => setType(e.target.value as DnsRecordType)}
            >
              {RECORD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="mdialog__field" htmlFor={`${uid}-value`}>
          Value
          <input
            id={`${uid}-value`}
            className="mdialog__input dm-mono"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            {...aria("value")}
          />
          {fieldErr("value")}
        </label>
        <div className="dm-form-pair">
          <label className="mdialog__field" htmlFor={`${uid}-ttl`}>
            TTL (seconds)
            <input
              id={`${uid}-ttl`}
              className="mdialog__input dm-mono"
              inputMode="numeric"
              value={ttl}
              placeholder="Provider default"
              onChange={(e) => setTtl(e.target.value)}
              {...aria("ttl")}
            />
            {fieldErr("ttl")}
          </label>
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
        </div>
        <label className="dm-check-field" htmlFor={`${uid}-proxied`}>
          <input
            id={`${uid}-proxied`}
            type="checkbox"
            checked={proxied}
            onChange={(e) => setProxied(e.target.checked)}
          />
          Proxied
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
            {record ? "Save record" : "Create record"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
