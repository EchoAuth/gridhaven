import { useContext, useState } from "react";
import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from "@xyflow/react";
import type { LinkKind } from "../api/types";
import { linkGlyphs } from "../icons/links";
import type { LinkFlowEdge } from "./flowTypes";
import { labelSize } from "./edgeLabels";
import { LabelsContext } from "./LabelsContext";
import { ObstaclesContext } from "./ObstaclesContext";
import { useLinkStyle } from "./linkStyle";
import { routeLink } from "./routing";
import "./flow.css";

const DASH: Record<LinkKind, string | undefined> = {
  ethernet: undefined,
  wifi: "6 4",
  vlan: undefined,
  virtual: "1 4",
};

// One dash period per kind, so the flowing offset loops without a jump.
const PERIOD: Record<LinkKind, string | undefined> = {
  ethernet: undefined,
  wifi: "10px",
  vlan: undefined,
  virtual: "5px",
};

const TRUNC = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

export function formatSpeed(mbps: number): string {
  if (mbps >= 1000 && mbps % 500 === 0) return `${mbps / 1000}G`;
  return `${mbps}M`;
}

export default function LinkEdge(props: EdgeProps<LinkFlowEdge>) {
  const { id, source, target, sourceX, sourceY, targetX, targetY, data, selected } = props;
  const kind: LinkKind = data?.kind ?? "ethernet";
  const { showLabels } = useContext(LabelsContext);
  const [hovered, setHovered] = useState(false);
  const dx = ((data?.parallelIndex ?? 0) - ((data?.parallelCount ?? 1) - 1) / 2) * 10;
  const obstacles = useContext(ObstaclesContext);
  const blockers = [...obstacles].flatMap(([nid, r]) => (nid === source || nid === target ? [] : [r]));
  const linkStyle = useLinkStyle();
  const route = routeLink({ x: sourceX + dx, y: sourceY }, { x: targetX + dx, y: targetY }, blockers, linkStyle);
  const path = route.path;
  const midX = route.labelAt.x;
  const midY = route.labelAt.y;
  const placed = data?.labelPos;
  const active = selected || hovered;
  const labelX = placed ? placed.x : midX;
  const labelY = placed ? placed.y : midY;
  const stroke = selected ? "var(--selection)" : `var(--link-${kind})`;
  const speed = data?.speedMbps ? formatSpeed(data.speedMbps) : "";
  const label = data?.label ?? "";
  const Glyph = linkGlyphs[kind];
  const visible = active || (showLabels && !!placed);
  const size = labelSize(label, speed);
  const bondMembers = data?.bondMembers ?? 0;
  const bonded = bondMembers >= 2;
  const baseWidth = selected ? 2 : 1.5;

  return (
    <>
      <g onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        <BaseEdge
          id={id}
          path={path}
          interactionWidth={12}
          className={data?.flow ? "link-edge--flow" : undefined}
          style={{
            stroke,
            strokeWidth: bonded ? baseWidth + 2 : baseWidth,
            strokeDasharray: DASH[kind],
            ["--flow-period" as string]: PERIOD[kind],
            strokeLinecap: kind === "virtual" ? "round" : "butt",
            fill: "none",
          }}
        />
      </g>
      {bonded && (
        <EdgeLabelRenderer>
          <div
            className="flow-bond"
            role="img"
            aria-label={`Bond of ${bondMembers} links`}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY - ((label || speed) && visible ? 18 : 0)}px)`,
            }}
          >
            <span className="num">{"×"}{bondMembers}</span>
          </div>
        </EdgeLabelRenderer>
      )}
      {(label || speed) && visible && (
        <EdgeLabelRenderer>
          <div
            className={selected ? "flow-pill flow-pill--selected" : "flow-pill"}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              width: size.w,
              height: size.h,
              boxSizing: "border-box",
            }}
            title={[label, speed].filter(Boolean).join(" ")}
            data-kind={kind}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
          >
            <Glyph width={12} height={12} />
            {label && <span className="flow-pill__label" style={TRUNC}>{label}</span>}
            {speed && <span className="flow-pill__speed num">{speed}</span>}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
