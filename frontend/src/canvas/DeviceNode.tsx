import { Handle, Position, type NodeProps } from "@xyflow/react";
import Faceplate from "./Faceplate";
import type { DeviceFlowNode } from "./flowTypes";
import "./flow.css";

export default function DeviceNode({ data, selected }: NodeProps<DeviceFlowNode>) {
  return (
    <div className="flow-device">
      <Handle type="target" position={Position.Left} className="flow-handle" />
      <Faceplate
        type={data.type}
        label={data.label}
        ip={data.ip}
        hostname={data.hostname}
        status={data.status}
        selected={selected}
      />
      <Handle type="source" position={Position.Right} className="flow-handle" />
    </div>
  );
}
