import type { CSSProperties } from "react";
import type { NodeProps } from "@xyflow/react";
import type { ZoneFlowNode } from "./flowTypes";
import "./flow.css";

export default function ZoneNode({ data, selected }: NodeProps<ZoneFlowNode>) {
  const style = data.color ? ({ "--zone-color": data.color } as CSSProperties) : undefined;
  return (
    <div
      className={selected ? "flow-zone flow-zone--selected" : "flow-zone"}
      style={style}
      data-kind={data.kind}
    >
      <div className="flow-zone__head">
        <span className="flow-zone__name">{data.name}</span>
        {data.kind === "vlan" && data.vlanId != null && (
          <span className="flow-zone__chip num">VLAN {data.vlanId}</span>
        )}
      </div>
    </div>
  );
}
