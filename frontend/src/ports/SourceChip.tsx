import type { PortSource } from "../api/types";
import { formatAgo } from "../canvas/relativeTime";
import "./ports.css";

export const SOURCE_LABEL: Record<PortSource, string> = {
  lldp: "LLDP",
  cdp: "CDP",
  mac: "MAC",
  arp: "ARP",
  snmp: "SNMP",
  cable: "Cable",
  manual: "Manual",
};

interface Props {
  source: PortSource;
  /** ISO time of the observation; shown in the tooltip as "3m ago". */
  observedAt?: string;
}

/** One port source. The text is always there; the border style is a second, non-colour cue. */
export default function SourceChip({ source, observedAt }: Props) {
  const label = SOURCE_LABEL[source];
  const title = observedAt ? `${label}, observed ${formatAgo(observedAt)}` : label;
  return (
    <span className={`ports__src ports__src--${source}`} title={title}>
      {label}
    </span>
  );
}
