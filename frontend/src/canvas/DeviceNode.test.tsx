import { cleanup, render, screen } from "@testing-library/react";
import { Position, ReactFlowProvider } from "@xyflow/react";
import { afterEach, describe, expect, it } from "vitest";
import DeviceNode from "./DeviceNode";
import type { DeviceNodeData } from "./flowTypes";

afterEach(cleanup);

function mount(over: Partial<DeviceNodeData> = {}) {
  const data: DeviceNodeData = { type: "server", label: "pve-01", ip: "10.0.10.11", hostname: "", services: [], apiId: 1, ...over };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const props: any = {
    id: "n-1", type: "device", data, selected: false, dragging: false, draggable: true,
    selectable: true, deletable: true, isConnectable: true, zIndex: 0,
    positionAbsoluteX: 0, positionAbsoluteY: 0, sourcePosition: Position.Right, targetPosition: Position.Left,
  };
  return render(
    <ReactFlowProvider>
      <DeviceNode {...props} />
    </ReactFlowProvider>,
  );
}

describe("DeviceNode", () => {
  it("renders label, ip and exactly two handles", () => {
    const { container } = mount();
    expect(screen.getByText("pve-01")).toBeTruthy();
    expect(screen.getByText("10.0.10.11")).toBeTruthy();
    expect(container.querySelectorAll(".react-flow__handle")).toHaveLength(2);
    expect(container.querySelector(".react-flow__handle.source")).toBeTruthy();
    expect(container.querySelector(".react-flow__handle.target")).toBeTruthy();
  });
  it("puts the target handle on top and the source on the bottom", () => {
    const { container } = mount();
    expect(container.querySelector(".react-flow__handle.target.react-flow__handle-top")).toBeTruthy();
    expect(container.querySelector(".react-flow__handle.source.react-flow__handle-bottom")).toBeTruthy();
    expect(container.querySelector(".react-flow__handle-left")).toBeNull();
    expect(container.querySelector(".react-flow__handle-right")).toBeNull();
  });
  it("shows a status dot only when status is given", () => {
    const { container } = mount();
    expect(container.querySelector(".faceplate__status")).toBeNull();
    cleanup();
    const r = mount({ status: "ok" });
    expect(r.container.querySelector(".faceplate__status--ok")).toBeTruthy();
  });
});
