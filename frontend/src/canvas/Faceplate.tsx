import { useState } from "react";
import type { NodeType } from "../api/types";
import { CloudIcon, nodeIcons } from "../icons/nodes";
import "./faceplate.css";

export type FaceplateStatus = "ok" | "warn" | "down" | "unknown";

export interface FaceplateProps {
  type: NodeType;
  label: string;
  ip?: string;
  hostname?: string;
  status?: FaceplateStatus;
  selected?: boolean;
  services?: FaceplateService[];
  /** Agent-backed remote host: cloud glyph, no type word in the sub line. */
  agent?: boolean;
}

export interface FaceplateService {
  name: string;
  port: number;
}

const MAX_CHIPS = 3;

export default function Faceplate({ type, label, ip, hostname, status, selected, services, agent }: FaceplateProps) {
  const Glyph = agent ? CloudIcon : nodeIcons[type];
  const sub = ip || hostname || (agent ? "agent" : type);
  const chips = services ?? [];
  const extra = chips.length - MAX_CHIPS;
  // One short pulse when a node turns down; not on first paint.
  const [seen, setSeen] = useState(status);
  const [pulse, setPulse] = useState(false);
  if (seen !== status) {
    setSeen(status);
    setPulse(status === "down" && seen !== undefined && seen !== "down");
  }
  const halo = status === "down" ? " faceplate--halo-down" : status === "warn" ? " faceplate--halo-degraded" : "";
  const tagText = status === "down" ? "DOWN" : status === "warn" ? "DEGRADED" : null;
  const cls = `faceplate faceplate--type-${type}${agent ? " faceplate--agent" : ""}${selected ? " faceplate--selected" : ""}${halo}`;
  const showHost = Boolean(ip && hostname);
  const subClass = ip ? "faceplate__sub num" : hostname ? "faceplate__sub" : "faceplate__sub faceplate__sub--type";
  return (
    <div className={cls} data-type={type}>
      <div className="faceplate__main">
        <span className="faceplate__tile">
          <Glyph width={20} height={20} />
        </span>
        <span className="faceplate__text">
          <span className="faceplate__row">
            <span className="faceplate__label" title={label}>
              {label}
            </span>
            {tagText && (
              <span className={`faceplate__tag faceplate__tag--${status}`} aria-hidden="true">
                {tagText}
              </span>
            )}
          </span>
          <span className={subClass}>
            {showHost ? <span className="faceplate__ip">{sub}</span> : sub}
            {showHost && <span className="faceplate__host">{hostname}</span>}
          </span>
        </span>
      </div>
      {chips.length > 0 && (
        <span className="faceplate__chips">
          {chips.slice(0, MAX_CHIPS).map((c) => (
            <span key={`${c.name}:${c.port}`} className="faceplate__chip">
              <span className="faceplate__chip-name">{c.name}</span> <span className="faceplate__port">{c.port}</span>
            </span>
          ))}
          {extra > 0 && <span className="faceplate__chip faceplate__chip--more">+{extra}</span>}
        </span>
      )}
      {status && (
        <span
          className={`faceplate__status faceplate__status--${status}${pulse ? " faceplate__status--pulse" : ""}`}
          role="img"
          title={`status: ${status}`}
          aria-label={`status: ${status}`}
        />
      )}
    </div>
  );
}
