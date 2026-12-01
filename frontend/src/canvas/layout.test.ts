import { describe, expect, it } from "vitest";
import type { DeviceFlowNode, ZoneFlowNode } from "./flowTypes";
import { buildLayout } from "./layout";

const zone: ZoneFlowNode = {
  id: "z-3",
  type: "zone",
  position: { x: 100, y: 200 },
  style: { width: 300, height: 200 },
  data: { name: "Core", kind: "zone", vlanId: null, color: "", collapsed: false, childCount: 0, worst: undefined },
};
const device: DeviceFlowNode = {
  id: "n-7",
  type: "device",
  parentId: "z-3",
  position: { x: 10, y: 20 },
  data: { type: "router", label: "gw", ip: "", hostname: "", services: [], apiId: 7 },
};

describe("buildLayout", () => {
  it("turns zone-relative devices into absolute positions", () => {
    const l = buildLayout([zone, device], { x: 0, y: 0, zoom: 1 });
    expect(l.nodes).toEqual([{ id: 7, x: 110, y: 220, zone_id: 3 }]);
    expect(l.zones).toEqual([
      { id: 3, x: 100, y: 200, width: 300, height: 200, collapsed: false },
    ]);
  });

  it("emits zone_id null for a device outside any zone", () => {
    const free: DeviceFlowNode = {
      ...device,
      parentId: undefined,
      position: { x: 1, y: 2 },
    };
    expect(buildLayout([zone, free], { x: 0, y: 0, zoom: 1 }).nodes).toEqual([
      { id: 7, x: 1, y: 2, zone_id: null },
    ]);
  });

  it("keeps the stored box for a zone measured at chip size, and writes the collapsed set", () => {
    const chip: ZoneFlowNode = { ...zone, measured: { width: 200, height: 48 } };
    const l = buildLayout([chip, device], { x: 0, y: 0, zoom: 1 }, new Set(["z-3"]));
    expect(l.zones).toEqual([{ id: 3, x: 100, y: 200, width: 300, height: 200, collapsed: true }]);
  });

  it("rounds zoom to 2 decimals and x/y to integers", () => {
    const l = buildLayout([], { x: 12.6, y: -3.4, zoom: 1.23456 });
    expect(l.viewport).toEqual({ x: 13, y: -3, zoom: 1.23 });
  });
});
