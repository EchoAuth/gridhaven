import type { DeviceModel, ExpandedPort, PortGroup, PortType } from "../api/types";

export const grp = (over: Partial<PortGroup> & Pick<PortGroup, "id" | "type" | "count">): PortGroup => ({
  start: 1,
  rows: 1,
  numbering: "sequential",
  speed_mbps: 1000,
  poe: "",
  ...over,
});

/** Mirrors the backend loader's expansion. */
export function expand(groups: PortGroup[]): ExpandedPort[] {
  const out: ExpandedPort[] = [];
  for (const g of groups) {
    const rows = Math.min(g.rows, g.count);
    const cols = Math.ceil(g.count / rows);
    for (let i = 0; i < g.count; i++) {
      const odd = g.numbering === "odd_top";
      const row = odd ? i % rows : Math.floor(i / cols);
      const col = odd ? Math.floor(i / rows) : i % cols;
      const number = g.start + i;
      out.push({
        number,
        label: String(number),
        group: g.id,
        type: g.type as PortType,
        speed_mbps: g.speed_mbps,
        poe: g.poe !== "",
        row,
        col,
      });
    }
  }
  return out;
}

export const mk = (slug: string, groups: PortGroup[], over: Partial<DeviceModel> = {}): DeviceModel => ({
  slug,
  vendor: "Acme",
  name: slug,
  kind: "switch",
  height_u: 1,
  builtin: true,
  groups,
  ports: expand(groups),
  port_count: groups.reduce((n, g) => n + g.count, 0),
  ...over,
});

export const eight = mk("sw-8", [grp({ id: "lan", type: "rj45", count: 8 })]);
export const poe24 = mk("sw-24", [
  grp({ id: "lan", type: "rj45", count: 24, poe: "af" }),
  grp({ id: "sfp", type: "sfp_plus", count: 2, start: 25, speed_mbps: 10000 }),
]);
export const odd48 = mk("sw-48", [
  grp({ id: "lan", type: "rj45", count: 48, rows: 2, numbering: "odd_top" }),
  grp({ id: "up", type: "qsfp", count: 2, start: 49, speed_mbps: 40000 }),
]);
export const udm = mk(
  "udm",
  [
    grp({ id: "lan", type: "rj45", count: 8 }),
    grp({ id: "wan", type: "rj45", count: 1, start: 9 }),
    grp({ id: "sfp-lan", type: "sfp_plus", count: 1, start: 9, speed_mbps: 10000 }),
    grp({ id: "sfp-wan", type: "sfp_plus", count: 1, start: 10, speed_mbps: 10000 }),
  ],
  { kind: "firewall" },
);
