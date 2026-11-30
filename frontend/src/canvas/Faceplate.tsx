import { useState } from "react";
import type { NodeType } from "../api/types";
import { nodeIcons } from "../icons/nodes";
import "./faceplate.css";

export type FaceplateStatus = "ok" | "warn" | "down" | "unknown";

export interface FaceplateProps {
  type: NodeType;
  label: string;
  ip?: string;
  hostname?: string;
  status?: FaceplateStatus;
  selected?: boolean;
}

export default function Faceplate({ type, label, ip, hostname, status, selected }: FaceplateProps) {
  const Glyph = nodeIcons[type];
  const sub = ip || hostname || type;
  // One short pulse when a node turns down; not on first paint.
  const [seen, setSeen] = useState(status);
  const [pulse, setPulse] = useState(false);
  if (seen !== status) {
    setSeen(status);
    setPulse(status === "down" && seen !== undefined && seen !== "down");
  }
  return (
    <div
      className={selected ? "faceplate faceplate--selected" : "faceplate"}
      data-type={type}
    >
      <span className="faceplate__tile">
        <Glyph width={20} height={20} />
      </span>
      <span className="faceplate__text">
        <span className="faceplate__label" title={label}>
          {label}
        </span>
        <span className={ip ? "faceplate__sub num" : "faceplate__sub"}>{sub}</span>
      </span>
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
