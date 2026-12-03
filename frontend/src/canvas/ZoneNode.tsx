import type { CSSProperties } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { ZoneFlowNode } from "./flowTypes";
import "./faceplate.css";
import "./flow.css";

export function countLabel(n: number): string {
  return `${n} ${n === 1 ? "device" : "devices"}`;
}

function agentsLabel(devices: number, a: { total: number; online: number; offline: number }): string {
  return `${countLabel(devices)}, ${a.online} of ${a.total} agents online, ${a.offline} offline`;
}

export default function ZoneNode({ id, data, selected, isConnectable }: NodeProps<ZoneFlowNode>) {
  const custom = /^#[0-9a-f]{3,8}$/i.test(data.color ?? "");
  const style = custom ? ({ "--zone-color": data.color } as CSSProperties) : undefined;
  const collapsed = data.collapsed;
  const cls = [
    "flow-zone",
    selected ? "flow-zone--selected" : "",
    collapsed ? "flow-zone--collapsed" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const toggle = data.onToggle ? (
    <button
      type="button"
      className="flow-zone__toggle nodrag nopan"
      aria-label={`${collapsed ? "Expand" : "Collapse"} zone ${data.name}`}
      aria-expanded={!collapsed}
      title={collapsed ? "Expand zone (Z)" : "Collapse zone (Z)"}
      onClick={(e) => {
        e.stopPropagation();
        data.onToggle?.(id);
      }}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path
          d={collapsed ? "M4 2.5 8 6 4 9.5" : "M2.5 4 6 8 9.5 4"}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  ) : null;

  return (
    <div
      className={cls}
      style={style}
      data-kind={data.kind}
      data-custom={custom ? "" : undefined}
      onDoubleClick={collapsed ? () => data.onToggle?.(id) : undefined}
    >
      {collapsed && (
        <Handle type="target" position={Position.Top} className="flow-handle" isConnectable={isConnectable} />
      )}
      <div className="flow-zone__head">
        {toggle}
        <span className="flow-zone__name" title={data.name}>
          {data.name}
        </span>
        {!collapsed && data.kind === "vlan" && data.vlanId != null && (
          <span className="flow-zone__chip num">VLAN {data.vlanId}</span>
        )}
        {collapsed && (
          <>
            {data.agents ? (
              <span
                className="flow-zone__counts"
                title={agentsLabel(data.childCount, data.agents)}
                aria-label={agentsLabel(data.childCount, data.agents)}
              >
                <span className="flow-zone__count num">
                  {data.agents.online}/{data.agents.total} online
                </span>
                {data.agents.offline > 0 && (
                  <span className="flow-zone__count flow-zone__count--down num">{data.agents.offline} offline</span>
                )}
              </span>
            ) : (
              <span className="flow-zone__count num">{countLabel(data.childCount)}</span>
            )}
            {data.childCount > 0 && data.worst && (
              <span
                className={`faceplate__status faceplate__status--${data.worst} flow-zone__dot`}
                role="img"
                title={`worst status: ${data.worst}`}
                aria-label={`worst status: ${data.worst}`}
              />
            )}
          </>
        )}
      </div>
      {collapsed && (
        <Handle type="source" position={Position.Bottom} className="flow-handle" isConnectable={isConnectable} />
      )}
    </div>
  );
}
