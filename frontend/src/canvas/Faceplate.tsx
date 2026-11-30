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
          className={`faceplate__status faceplate__status--${status}`}
          role="img"
          aria-label={`status: ${status}`}
        />
      )}
    </div>
  );
}
