import { useId, useState, type FormEvent, type RefObject } from "react";
import { ApiError, api } from "../api/client";
import type { ScanJob } from "../api/types";

const MAX_PORTS = 64;

/** Returns the parsed ports, or an error message. An empty field means server defaults. */
export function parsePorts(raw: string): { ports: number[] } | { error: string } {
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const ports: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return { error: `"${p}" is not a port number` };
    const n = Number(p);
    if (n < 1 || n > 65535) return { error: `Port ${p} is outside 1 to 65535` };
    if (!ports.includes(n)) ports.push(n);
  }
  if (ports.length > MAX_PORTS) return { error: `Use at most ${MAX_PORTS} ports` };
  return { ports };
}

export default function ScanForm({
  onCreated,
  cidrRef,
}: {
  onCreated: (job: ScanJob) => void;
  cidrRef?: RefObject<HTMLInputElement>;
}) {
  const id = useId();
  const [cidr, setCidr] = useState("");
  const [ports, setPorts] = useState("");
  const [cidrError, setCidrError] = useState<string | null>(null);
  const [portsError, setPortsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setCidrError(null);
    setPortsError(null);
    const value = cidr.trim();
    if (!value) {
      setCidrError("Enter a subnet such as 192.168.1.0/24");
      return;
    }
    const parsed = parsePorts(ports);
    if ("error" in parsed) {
      setPortsError(parsed.error);
      return;
    }
    const body = parsed.ports.length ? { cidr: value, ports: parsed.ports } : { cidr: value };
    setBusy(true);
    try {
      const job = await api.discovery.scans.create(body);
      onCreated(job);
    } catch (err) {
      setCidrError(err instanceof ApiError || err instanceof Error ? err.message : "Could not start the scan");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="scan-form" onSubmit={submit} noValidate aria-label="Start a scan">
      <div className="field">
        <label className="field__label" htmlFor={`${id}-cidr`}>
          Subnet (CIDR)
        </label>
        <input
          id={`${id}-cidr`}
          ref={cidrRef}
          className="input input--mono"
          value={cidr}
          onChange={(e) => setCidr(e.target.value)}
          placeholder="192.168.1.0/24"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={cidrError ? true : undefined}
          aria-describedby={cidrError ? `${id}-cidr-err` : undefined}
        />
        {cidrError && (
          <p id={`${id}-cidr-err`} role="alert" className="field__error">
            {cidrError}
          </p>
        )}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-ports`}>
          Ports (optional)
        </label>
        <input
          id={`${id}-ports`}
          className="input input--mono"
          value={ports}
          onChange={(e) => setPorts(e.target.value)}
          placeholder="22, 80, 443"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={portsError ? true : undefined}
          aria-describedby={`${id}-ports-hint${portsError ? ` ${id}-ports-err` : ""}`}
        />
        <p id={`${id}-ports-hint`} className="field__hint">
          Comma separated, 1 to 65535, up to {MAX_PORTS}. Blank uses the defaults.
        </p>
        {portsError && (
          <p id={`${id}-ports-err`} role="alert" className="field__error">
            {portsError}
          </p>
        )}
      </div>
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {busy ? "Starting" : "Start scan"}
      </button>
    </form>
  );
}
