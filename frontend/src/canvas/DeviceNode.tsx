import { Handle, Position, type NodeProps } from "@xyflow/react";
import Faceplate from "./Faceplate";
import type { DeviceFlowNode } from "./flowTypes";
import "./flow.css";

export default function DeviceNode({ data, selected, isConnectable }: NodeProps<DeviceFlowNode>) {
  return (
    <div className="flow-device">
      <Handle type="target" position={Position.Top} className="flow-handle" isConnectable={isConnectable} />
      <Faceplate
        type={data.type}
        label={data.label}
        ip={data.ip}
        hostname={data.hostname}
        status={data.status}
        selected={selected}
        services={data.services}
        agent={data.agent}
      />
      <Handle type="source" position={Position.Bottom} className="flow-handle" isConnectable={isConnectable} />
    </div>
  );
}
