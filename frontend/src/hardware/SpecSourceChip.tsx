import type { SpecSource } from "../api/types";
import "../ports/ports.css";
import "./hardware.css";

export const SPEC_SOURCE_LABEL: Record<SpecSource, string> = {
  manual: "Manual",
  agent: "Agent",
  proxmox: "Proxmox",
  snmp: "SNMP",
};

/** One spec source. Same chip as the port sources: text always shown, border style as the second cue. */
export default function SpecSourceChip({ source }: { source: SpecSource }) {
  const label = SPEC_SOURCE_LABEL[source];
  return (
    <span className={`ports__src ports__src--${source}`} title={`Source: ${label}`}>
      {label}
    </span>
  );
}
