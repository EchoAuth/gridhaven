import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Position, ReactFlowProvider } from "@xyflow/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ZoneNode from "./ZoneNode";
import type { ZoneNodeData } from "./flowTypes";

afterEach(cleanup);

function mount(over: Partial<ZoneNodeData> = {}) {
  const data: ZoneNodeData = {
    name: "Servers",
    kind: "zone",
    vlanId: null,
    color: "",
    collapsed: true,
    childCount: 6,
    worst: "down",
    onToggle: vi.fn(),
    ...over,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const props: any = {
    id: "z-1", type: "zone", data, selected: false, dragging: false, draggable: true,
    selectable: true, deletable: true, isConnectable: true, zIndex: 0,
    positionAbsoluteX: 0, positionAbsoluteY: 0, sourcePosition: Position.Right, targetPosition: Position.Left,
  };
  const out = render(
    <ReactFlowProvider>
      <ZoneNode {...props} />
    </ReactFlowProvider>,
  );
  return { ...out, data };
}

describe("ZoneNode chip", () => {
  it("shows name, count and a labelled status dot, with both handles", () => {
    const { container } = mount();
    expect(screen.getByText("Servers")).toBeTruthy();
    expect(screen.getByText("6 devices").className).toContain("num");
    expect(screen.getByLabelText("worst status: down")).toBeTruthy();
    expect(container.querySelectorAll(".react-flow__handle")).toHaveLength(2);
  });

  it("exposes the expanded state and fires the toggle", () => {
    const { data } = mount();
    const btn = screen.getByRole("button", { name: "Expand zone Servers" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(data.onToggle).toHaveBeenCalledWith("z-1");
  });

  it("expands on double click", () => {
    const { container, data } = mount();
    fireEvent.doubleClick(container.querySelector(".flow-zone")!);
    expect(data.onToggle).toHaveBeenCalledWith("z-1");
  });

  it("reads 0 devices with no dot for an empty zone", () => {
    mount({ childCount: 0, worst: undefined });
    expect(screen.getByText("0 devices")).toBeTruthy();
    expect(screen.queryByLabelText(/^worst status/)).toBeNull();
  });

  it("uses the singular for one device", () => {
    mount({ childCount: 1 });
    expect(screen.getByText("1 device")).toBeTruthy();
  });
});

describe("ZoneNode agent counts", () => {
  it("shows online and offline counts with an accessible label", () => {
    mount({ agents: { total: 13, online: 12, offline: 1 }, childCount: 14 });
    expect(screen.getByText("12/13 online").className).toContain("num");
    expect(screen.getByText("1 offline")).toBeTruthy();
    expect(screen.getByLabelText("14 devices, 12 of 13 agents online, 1 offline")).toBeTruthy();
    expect(screen.queryByText("14 devices")).toBeNull();
  });
  it("omits the offline span when none are offline", () => {
    mount({ agents: { total: 13, online: 13, offline: 0 } });
    expect(screen.getByText("13/13 online")).toBeTruthy();
    expect(screen.queryByText(/offline$/)).toBeNull();
  });
  it("shows neither when expanded", () => {
    mount({ collapsed: false, agents: { total: 13, online: 12, offline: 1 } });
    expect(screen.queryByText("12/13 online")).toBeNull();
    expect(screen.queryByText("1 offline")).toBeNull();
  });
});

describe("ZoneNode expanded", () => {
  it("offers Collapse with aria-expanded true and no handles or count", () => {
    const { container, data } = mount({ collapsed: false });
    const btn = screen.getByRole("button", { name: "Collapse zone Servers" });
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(btn);
    expect(data.onToggle).toHaveBeenCalledWith("z-1");
    expect(container.querySelectorAll(".react-flow__handle")).toHaveLength(0);
    expect(screen.queryByText("6 devices")).toBeNull();
  });
});
