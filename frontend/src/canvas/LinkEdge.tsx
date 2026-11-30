import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from "@xyflow/react";
import type { LinkKind } from "../api/types";
import { linkGlyphs } from "../icons/links";
import type { LinkFlowEdge } from "./flowTypes";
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
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const width = selected ? 2.5 : kind === "vlan" ? 2 : 1.5;
  const stroke = selected || kind === "vlan" ? "var(--action)" : "var(--muted)";
  const speed = data?.speedMbps ? formatSpeed(data.speedMbps) : "";
  const label = data?.label ?? "";
  const Glyph = linkGlyphs[kind];

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke,
          strokeWidth: width,
          strokeDasharray: DASH[kind],
          strokeLinecap: kind === "virtual" ? "round" : "butt",
          fill: "none",
        }}
      />
      {(label || speed) && (
        <EdgeLabelRenderer>
          <div
            className={selected ? "flow-pill flow-pill--selected" : "flow-pill"}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            data-kind={kind}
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
