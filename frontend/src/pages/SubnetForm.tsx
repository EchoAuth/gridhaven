import { useId, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Subnet, Vlan } from "../api/types";
import { fieldOfError } from "../ip/ipFormat";
import Dialog from "../models/Dialog";

const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

const FIELDS: Record<string, string[]> = {
  dhcp_start: ["dhcp_start", "dhcp start"],
  dhcp_end: ["dhcp_end", "dhcp end"],
  gateway: ["gateway"],
  vlan_id: ["vlan"],
  cidr: ["cidr", "overlap", "subnet"],
};

type FieldKey =
  "cidr" | "name" | "vlan_id" | "gateway" | "dhcp_start" | "dhcp_end" | "notes";

export default function SubnetForm({
  subnet,
  canvasId,
  vlans,
  onClose,
  onSaved,
}: {
  subnet: Subnet | null;
  canvasId: number;
  vlans: Vlan[];
  onClose: () => void;
  onSaved: (subnet: Subnet) => void;
}) {
  const uid = useId();
  const [cidr, setCidr] = useState(subnet?.cidr ?? "");
  const [name, setName] = useState(subnet?.name ?? "");
  const [vlanId, setVlanId] = useState(
    subnet?.vlan_id != null ? String(subnet.vlan_id) : "",
  );
  const [gateway, setGateway] = useState(subnet?.gateway ?? "");
  const [dhcpStart, setDhcpStart] = useState(subnet?.dhcp_start ?? "");
  const [dhcpEnd, setDhcpEnd] = useState(subnet?.dhcp_end ?? "");
  const [notes, setNotes] = useState(subnet?.notes ?? "");
  const [error, setError] = useState<{
    field: string | null;
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!cidr.trim())
      return setError({ field: "cidr", message: "CIDR is required" });
    setBusy(true);
    setError(null);
    const body = {
      cidr: cidr.trim(),
      name: name.trim(),
      vlan_id: vlanId === "" ? null : Number(vlanId),
      gateway: gateway.trim(),
      dhcp_start: dhcpStart.trim(),
      dhcp_end: dhcpEnd.trim(),
      notes,
    };
    try {
      const saved = subnet
        ? await api.updateSubnet(subnet.id, body)
        : await api.createSubnet({ canvas_id: canvasId, ...body });
      onSaved(saved);
    } catch (err) {
      const message = messageOf(err);
      setError({ field: fieldOfError(message, FIELDS), message });
      setBusy(false);
    }
  }

  const fieldError = (k: FieldKey) =>
    error?.field === k ? error.message : null;
  const mono = "mdialog__input ip-mono";
  const err = (k: FieldKey) =>
    fieldError(k) ? (
      <span id={`${uid}-${k}-err`} role="alert" className="form-error">
        {fieldError(k)}
      </span>
    ) : null;
  const aria = (k: FieldKey) =>
    fieldError(k)
      ? { "aria-invalid": true as const, "aria-describedby": `${uid}-${k}-err` }
      : {};

  return (
    <Dialog title={subnet ? "Edit subnet" : "New subnet"} onClose={onClose}>
      <form className="mdialog__form" onSubmit={submit}>
        <label className="mdialog__field" htmlFor={`${uid}-cidr`}>
          CIDR
          <input
            id={`${uid}-cidr`}
            className={mono}
            value={cidr}
            placeholder="10.0.0.0/24"
            onChange={(e) => setCidr(e.target.value)}
            required
            {...aria("cidr")}
          />
          {err("cidr")}
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-name`}>
          Name
          <input
            id={`${uid}-name`}
            className="mdialog__input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-vlan`}>
          VLAN
          <select
            id={`${uid}-vlan`}
            className="mdialog__input"
            value={vlanId}
            onChange={(e) => setVlanId(e.target.value)}
            {...aria("vlan_id")}
          >
            <option value="">None</option>
            {vlans.map((v) => (
              <option key={v.id} value={String(v.id)}>
                {v.vid}
                {v.name ? ` ${v.name}` : ""}
              </option>
            ))}
          </select>
          {err("vlan_id")}
        </label>
        <label className="mdialog__field" htmlFor={`${uid}-gw`}>
          Gateway
          <input
            id={`${uid}-gw`}
            className={mono}
            value={gateway}
            placeholder="10.0.0.1"
            onChange={(e) => setGateway(e.target.value)}
            {...aria("gateway")}
          />
          {err("gateway")}
        </label>
        <div className="ip-form-pair">
          <label className="mdialog__field" htmlFor={`${uid}-ds`}>
            DHCP start
            <input
              id={`${uid}-ds`}
              className={mono}
              value={dhcpStart}
              onChange={(e) => setDhcpStart(e.target.value)}
              {...aria("dhcp_start")}
            />
            {err("dhcp_start")}
          </label>
          <label className="mdialog__field" htmlFor={`${uid}-de`}>
            DHCP end
            <input
              id={`${uid}-de`}
              className={mono}
              value={dhcpEnd}
              onChange={(e) => setDhcpEnd(e.target.value)}
              {...aria("dhcp_end")}
            />
            {err("dhcp_end")}
          </label>
        </div>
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
          <button
            type="button"
            className="btn btn--secondary"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {subnet ? "Save subnet" : "Create subnet"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
