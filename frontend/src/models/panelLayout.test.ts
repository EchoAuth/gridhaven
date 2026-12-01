import { describe, expect, it } from "vitest";
import { panelLayout, type PanelPort } from "./panelLayout";
import { eight, odd48, poe24, udm } from "./panelLayout.fixtures";

const overlaps = (a: PanelPort, b: PanelPort) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("panelLayout", () => {
  it.each([
    ["8-port", eight],
    ["24+2 SFP", poe24],
    ["odd_top 48", odd48],
    ["UDM-Pro mixed", udm],
  ])("never overlaps two ports: %s", (_n, m) => {
    const { ports, width, height } = panelLayout(m);
    expect(ports).toHaveLength(m.ports.length);
    for (let i = 0; i < ports.length; i++) {
      expect(ports[i].x + ports[i].w).toBeLessThanOrEqual(width);
      expect(ports[i].y + ports[i].h).toBeLessThanOrEqual(height);
      for (let j = i + 1; j < ports.length; j++) expect(overlaps(ports[i], ports[j])).toBe(false);
    }
  });

  it("puts port 1 above port 2 on odd_top", () => {
    const { ports } = panelLayout(odd48);
    const p1 = ports.find((p) => p.label === "1")!;
    const p2 = ports.find((p) => p.label === "2")!;
    const p3 = ports.find((p) => p.label === "3")!;
    expect(p1.x).toBe(p2.x);
    expect(p1.y).toBeLessThan(p2.y);
    expect(p3.x).toBeGreaterThan(p1.x);
    expect(p1.labelY).toBeLessThan(p1.y);
    expect(p2.labelY).toBeGreaterThan(p2.y + p2.h);
  });

  it("keeps group order left to right with a 12 px gap and cage widths", () => {
    const { ports } = panelLayout(poe24);
    const lan = ports.filter((p) => p.group === "lan");
    const sfp = ports.filter((p) => p.group === "sfp");
    const lanEnd = Math.max(...lan.map((p) => p.x + p.w));
    expect(Math.min(...sfp.map((p) => p.x)) - lanEnd).toBe(12);
    expect(sfp[0].w).toBe(22);
    expect(lan[0].w).toBe(18);
    expect(panelLayout(odd48).ports.find((p) => p.type === "qsfp")!.w).toBe(28);
  });

  it("grows wider with port count", () => {
    expect(panelLayout(poe24).width).toBeGreaterThan(panelLayout(eight).width);
    expect(panelLayout(odd48).height).toBeGreaterThan(panelLayout(eight).height);
  });
});
