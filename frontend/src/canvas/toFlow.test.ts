import { describe, expect, it } from "vitest";
import type { CanvasDetail } from "../api/types";
import type { DeviceFlowNode } from "./flowTypes";
import { assignParallel, fromFlowPositions, linkToEdge, toFlow } from "./toFlow";

const s = { created_at: "", updated_at: "" };

function detail(): CanvasDetail {
  return {
    id: 1,
    name: "c",
    description: "",
    is_default: true,
    layout_saved: true,
    viewport: { x: 0, y: 0, zoom: 1 },
    node_count: 3,
    link_count: 2,
    ...s,
    zones: [
      {
        id: 5,
        canvas_id: 1,
        name: "Lab",
        kind: "vlan",
        vlan_id: 20,
        color: "",
        x: 100,
        y: 200,
        width: 300,
        height: 250,
        collapsed: false,
        ...s,
      },
    ],
    nodes: [
      {
        id: 1,
        canvas_id: 1,
        zone_id: 5,
        parent_id: null,
        type: "server",
        label: "a",
        hostname: "",
        ip: "10.0.0.1",
        mac: "",
        notes: "",
        x: 150,
        y: 260,
        meta: {},
        ...s,
      },
      {
        id: 2,
        canvas_id: 1,
        zone_id: 99,
        parent_id: null,
        type: "nas",
        label: "b",
        hostname: "",
        ip: "",
        mac: "",
        notes: "",
        x: 700,
        y: 40,
        meta: {},
        ...s,
      },
      {
        id: 3,
        canvas_id: 1,
        zone_id: null,
        parent_id: null,
        type: "ap",
        label: "c",
        hostname: "",
        ip: "",
        mac: "",
        notes: "",
        x: 10,
        y: 20,
        meta: {},
        ...s,
      },
    ],
    links: [
      {
        id: 7,
        canvas_id: 1,
        source_id: 1,
        target_id: 2,
        kind: "ethernet",
        label: "",
        vlan_id: null,
        speed_mbps: null,
        ...s,
      },
      {
        id: 8,
        canvas_id: 1,
        source_id: 1,
        target_id: 404,
        kind: "wifi",
        label: "",
        vlan_id: null,
        speed_mbps: null,
        ...s,
      },
    ],
  };
}

describe("toFlow", () => {
  it("prefixes ids and puts zones first", () => {
    const { nodes, edges } = toFlow(detail());
    expect(nodes.map((n) => n.id)).toEqual(["z-5", "n-1", "n-2", "n-3"]);
    expect(nodes[0].zIndex).toBe(-1);
    expect(nodes.filter((n) => n.type === "device").every((n) => n.zIndex === 1)).toBe(true);
    expect(edges.every((e) => e.zIndex === 0)).toBe(true);
    expect(nodes[0].style).toEqual({ width: 300, height: 250 });
    expect(edges[0]).toMatchObject({
      id: "l-7",
      source: "n-1",
      target: "n-2",
      type: "link",
    });
  });
  it("parents devices relative to their zone", () => {
    const n = toFlow(detail()).nodes[1];
    expect(n.parentId).toBe("z-5");
    expect(n.position).toEqual({ x: 50, y: 60 });
  });
  it("leaves orphan zone_id unparented with absolute position", () => {
    const n = toFlow(detail()).nodes[2];
    expect(n.parentId).toBeUndefined();
    expect(n.position).toEqual({ x: 700, y: 40 });
  });
  it("drops links to missing nodes", () => {
    expect(toFlow(detail()).edges.map((e) => e.id)).toEqual(["l-7"]);
  });
  it("emits zone_id as a number for zoned devices and null otherwise", () => {
    const out = fromFlowPositions(toFlow(detail()).nodes);
    expect(out.nodes.map((n) => n.zone_id)).toEqual([5, null, null]);
  });

  it("round-trips absolute positions", () => {
    const d = detail();
    const out = fromFlowPositions(toFlow(d).nodes);
    expect(out.nodes).toEqual(
      d.nodes.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        zone_id: n.id === 1 ? 5 : null,
      })),
    );
    expect(out.zones).toEqual([
      { id: 5, x: 100, y: 200, width: 300, height: 250, collapsed: false },
    ]);
  });
});

describe("toFlow services", () => {
  const first = (meta: Record<string, unknown>) => {
    const d = detail();
    d.nodes[0].meta = meta;
    return toFlow(d).nodes.find((n) => n.id === "n-1") as DeviceFlowNode;
  };
  it("passes valid services through", () => {
    const svc = [{ name: "SSH", port: 22 }, { name: "Proxmox", port: 8006 }];
    expect(first({ services: svc }).data.services).toEqual(svc);
  });
  it("uses an empty list when absent", () => {
    expect(first({}).data.services).toEqual([]);
  });
  it("ignores malformed values", () => {
    expect(first({ services: "ssh" }).data.services).toEqual([]);
    expect(
      first({
        services: [{ name: "SSH", port: 22 }, { name: "x", port: 1.5 }, { name: 3, port: 80 }, null, { name: "y" }, "z"],
      }).data.services,
    ).toEqual([{ name: "SSH", port: 22 }]);
  });
});

describe("assignParallel", () => {
  const link = (id: number, s: number, t: number) =>
    linkToEdge({
      id, canvas_id: 1, source_id: s, target_id: t, kind: "ethernet", label: "",
      vlan_id: null, speed_mbps: null, created_at: "", updated_at: "",
    });
  it("indexes links sharing a pair in either direction", () => {
    const out = assignParallel([link(1, 1, 2), link(2, 2, 1), link(3, 1, 3)]);
    expect(out.map((e) => [e.data?.parallelIndex, e.data?.parallelCount])).toEqual([
      [0, 2], [1, 2], [0, 1],
    ]);
  });
  it("gives a single link index 0 of 1", () => {
    const out = assignParallel([link(1, 1, 2)]);
    expect([out[0].data?.parallelIndex, out[0].data?.parallelCount]).toEqual([0, 1]);
  });
});

describe("bond edges", () => {
  const base = { id: 1, canvas_id: 1, source_id: 1, target_id: 2, kind: "ethernet" as const, label: "", vlan_id: null, speed_mbps: null, created_at: "", updated_at: "" };
  it("maps member_count to bondMembers when bonded", () => {
    expect(linkToEdge({ ...base, bond_id: 5, member_count: 2 }).data?.bondMembers).toBe(2);
  });
  it("leaves bondMembers unset for a plain link", () => {
    expect(linkToEdge({ ...base, bond_id: null, member_count: 1 }).data?.bondMembers).toBeUndefined();
    expect(linkToEdge(base).data?.bondMembers).toBeUndefined();
  });
});
