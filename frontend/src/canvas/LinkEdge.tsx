import { useContext, useState } from "react";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from "@xyflow/react";
import type { LinkKind } from "../api/types";
import { linkGlyphs } from "../icons/links";
import type { LinkFlowEdge } from "./flowTypes";
import { LabelsContext } from "./LabelsContext";
import "./flow.css";

const DASH: Record<LinkKind, string | undefined> = {
  ethernet: undefined,
  wifi: "6 4",
  vlan: undefined,
  virtual: "1 4",
};

export function formatSpeed(mbps: number): string {
  if (mbps === 1000) return "1G";
  if (mbps === 10000) return "10G";
  return `${mbps}M`;
}

export default function LinkEdge(props: EdgeProps<LinkFlowEdge>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected } =
    props;
  const kind: LinkKind = data?.kind ?? "ethernet";
  const { showLabels } = useContext(LabelsContext);
  const [hovered, setHovered] = useState(false);
  const dx = ((data?.parallelIndex ?? 0) - ((data?.parallelCount ?? 1) - 1) / 2) * 10;
  const [path, midX, midY] = getBezierPath({
    sourceX: sourceX + dx,
    sourceY,
    sourcePosition,
    targetX: targetX + dx,
    targetY,
    targetPosition,
  });
  const placed = data?.labelPos;
  const active = selected || hovered;
  const labelX = placed && (showLabels || !active) ? placed.x : midX;
  const labelY = placed && (showLabels || !active) ? placed.y : midY;
  const stroke = selected ? "var(--selection)" : `var(--link-${kind})`;
  const speed = data?.speedMbps ? formatSpeed(data.speedMbps) : "";
  const label = data?.label ?? "";
  const Glyph = linkGlyphs[kind];
  const visible = active || (showLabels && placed !== null);

  return (
    <>
      <g onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        <BaseEdge
          id={id}
          path={path}
          interactionWidth={12}
          style={{
            stroke,
            strokeWidth: selected ? 2 : 1.5,
            strokeDasharray: DASH[kind],
            strokeLinecap: kind === "virtual" ? "round" : "butt",
            fill: "none",
          }}
        />
      </g>
      {(label || speed) && visible && (
        <EdgeLabelRenderer>
          <div
            className={selected ? "flow-pill flow-pill--selected" : "flow-pill"}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            data-kind={kind}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
          >
            <Glyph width={12} height={12} />
            {label && <span className="flow-pill__label">{label}</span>}
            {speed && <span className="flow-pill__speed num">{speed}</span>}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
