import { cleanup, fireEvent, render } from "@testing-library/react";
import { Position, ReactFlowProvider } from "@xyflow/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// EdgeLabelRenderer portals into the ReactFlow viewport, which jsdom cannot lay out.
vi.mock("@xyflow/react", async (orig) => ({
  ...(await orig<typeof import("@xyflow/react")>()),
  EdgeLabelRenderer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
import type { LinkKind } from "../api/types";
import { labelSize } from "./edgeLabels";
import flowCss from "./flow.css?raw";
import LinkEdge, { formatSpeed } from "./LinkEdge";
import { LabelsContext } from "./LabelsContext";
import { ObstaclesContext } from "./ObstaclesContext";
import type { LinkEdgeData } from "./flowTypes";

afterEach(cleanup);

function edge(over: Partial<LinkEdgeData>, opts: { showLabels?: boolean; labelPos?: { x: number; y: number } | null; selected?: boolean; obstacles?: Map<string, { x: number; y: number; w: number; h: number }> } = {}) {
  const data: LinkEdgeData = {
    kind: "ethernet", label: "", vlanId: null, speedMbps: null, parallelIndex: 0, parallelCount: 1, ...(opts.labelPos !== undefined ? { labelPos: opts.labelPos } : {}), ...over,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const props: any = {
    id: "l-1", source: "n-1", target: "n-2", type: "link", data,
    sourceX: 0, sourceY: 0, targetX: 100, targetY: 50,
    sourcePosition: Position.Bottom, targetPosition: Position.Top,
    selected: opts.selected ?? false, animated: false, selectable: true, deletable: true,
    sourceHandleId: null, targetHandleId: null,
  };
  return render(
    <ReactFlowProvider>
      <LabelsContext.Provider value={{ showLabels: opts.showLabels ?? false }}>
        <ObstaclesContext.Provider value={opts.obstacles ?? new Map()}>
          <svg>
            <LinkEdge {...props} />
          </svg>
        </ObstaclesContext.Provider>
      </LabelsContext.Provider>
    </ReactFlowProvider>,
  );
}

describe("LinkEdge flow", () => {
  it("marks a healthy-to-healthy edge as flowing", () => {
    expect(edge({ flow: true }).container.querySelector("path.link-edge--flow")).not.toBeNull();
    cleanup();
    expect(edge({ flow: false }).container.querySelector(".link-edge--flow")).toBeNull();
  });

  it("animates only inside prefers-reduced-motion: no-preference and never while exporting", () => {
    const css = flowCss;
    const open = css.indexOf("@media (prefers-reduced-motion: no-preference)");
    expect(open).toBeGreaterThan(-1);
    // the block ends at the keyframes that follow it
    const block = css.slice(open, css.indexOf("@keyframes link-flow"));
    expect(block).toContain("animation: link-flow 1.6s linear infinite");
    expect(block).toContain("stroke-dasharray");
    expect(block).toMatch(/\.is-exporting \.link-edge--flow\s*{[^}]*animation: none/);
    const outside = css.replace(block, "");
    expect(outside).not.toMatch(/animation:\s*link-flow/);
    expect(outside).not.toMatch(/\.link-edge--flow\s*{/);
  });
});

describe("LinkEdge", () => {
  const cases: [LinkKind, string | null][] = [
    ["ethernet", null],
    ["wifi", "6 4"],
    ["vlan", null],
    ["virtual", "1 4"],
  ];
  it.each(cases)("%s dasharray", (kind, dash) => {
    const { container } = edge({ kind });
    const path = container.querySelector("path.react-flow__edge-path") as SVGPathElement;
    expect(path.style.strokeDasharray || null).toBe(dash);
  });
  it.each([[1000, "1G"], [10000, "10G"], [100, "100M"]])("speed %i renders %s", (speedMbps, text) => {
    const { container } = edge({ speedMbps }, { showLabels: true, labelPos: { x: 0, y: 0 } });
    expect(container.querySelector(".flow-pill__speed")?.textContent).toBe(text);
  });
  it("renders no pill without label or speed", () => {
    const { container } = edge({});
    expect(container.querySelector(".flow-pill")).toBeNull();
  });
  it("hides the label by default and shows it with showLabels or selection", () => {
    expect(edge({ label: "uplink" }).container.querySelector(".flow-pill")).toBeNull();
    cleanup();
    expect(edge({ label: "uplink" }, { showLabels: true, labelPos: { x: 0, y: 0 } }).container.querySelector(".flow-pill")).toBeTruthy();
    cleanup();
    expect(edge({ label: "uplink" }, { selected: true }).container.querySelector(".flow-pill")).toBeTruthy();
  });
  it.each([[72, "72M"], [1000, "1G"], [2500, "2.5G"], [10000, "10G"]])("formatSpeed %i is %s", (v, t) => {
    expect(formatSpeed(v)).toBe(t);
  });
  it("sizes the pill from labelSize", () => {
    const { container } = edge({ label: "uplink", speedMbps: 2500 }, { showLabels: true, labelPos: { x: 1, y: 2 } });
    const pill = container.querySelector(".flow-pill") as HTMLElement;
    expect(pill.style.width).toBe(`${labelSize("uplink", "2.5G").w}px`);
    expect(pill.style.height).toBe("20px");
  });
  it("uses labelPos when present and the midpoint when null", () => {
    const at = (labelPos: { x: number; y: number } | null) => {
      const { container } = edge({ label: "a", labelPos }, { selected: true });
      const t = (container.querySelector(".flow-pill") as HTMLElement).style.transform;
      cleanup();
      return t;
    };
    expect(at({ x: 7, y: 9 })).toContain("translate(7px, 9px)");
    expect(at(null)).not.toContain("translate(7px, 9px)");
  });
  it("shows the pill on hover", () => {
    const { container } = edge({ label: "a" });
    expect(container.querySelector(".flow-pill")).toBeNull();
    fireEvent.mouseEnter(container.querySelector("g") as Element);
    expect(container.querySelector(".flow-pill")).toBeTruthy();
  });
  it("has no marker and strokes with the kind token", () => {
    const { container } = edge({ kind: "wifi" });
    const path = container.querySelector("path.react-flow__edge-path") as SVGPathElement;
    expect(path.getAttribute("marker-end")).toBeNull();
    expect(path.getAttribute("style")).toContain("var(--link-wifi)");
  });
  it.each(["ethernet", "vlan", "virtual", "wifi"] as LinkKind[])("%s strokes 1.5 wide", (kind) => {
    const { container } = edge({ kind });
    const path = container.querySelector("path.react-flow__edge-path") as SVGPathElement;
    expect(path.style.strokeWidth).toBe("1.5");
    expect(path.getAttribute("marker-start")).toBeNull();
  });
  it("selected is 2 wide in the selection colour", () => {
    const { container } = edge({}, { selected: true });
    const path = container.querySelector("path.react-flow__edge-path") as SVGPathElement;
    expect(path.style.strokeWidth).toBe("2");
    expect(path.style.stroke).toBe("var(--selection)");
  });
  it("offsets parallel links by 5px", () => {
    const start = (over: Partial<LinkEdgeData>) => {
      const { container } = edge(over);
      const d = container.querySelector("path.react-flow__edge-path")?.getAttribute("d") ?? "";
      cleanup();
      return Number(/^M([-\d.]+)/.exec(d)?.[1]);
    };
    expect(start({ parallelIndex: 1, parallelCount: 2 }) - start({})).toBe(5);
  });
  it("routes orthogonally around a blocking obstacle, and ignores its own endpoints", () => {
    const d = (o?: Map<string, { x: number; y: number; w: number; h: number }>) =>
      edge({}, { obstacles: o }).container.querySelector("path.react-flow__edge-path")?.getAttribute("d") ?? "";
    const block = d(new Map([["n-9", { x: 20, y: 15, w: 60, h: 20 }]]));
    expect(block).not.toContain("C");
    cleanup();
    expect(d()).toContain("C");
    cleanup();
    expect(d(new Map([["n-1", { x: 20, y: 15, w: 60, h: 20 }]]))).toContain("C");
  });
});

describe("LinkEdge bond badge", () => {
  it("shows x3 with its label, even with labels hidden, and a thicker stroke", () => {
    const { getByLabelText, container } = edge({ bondMembers: 3 }, { showLabels: false });
    const badge = getByLabelText("Bond of 3 links");
    expect(badge.textContent).toBe("\u00d73");
    const path = container.querySelector("path.react-flow__edge-path") as SVGPathElement;
    expect(path.style.strokeWidth).toBe("3.5");
  });
  it("has no badge without bondMembers or with one member", () => {
    expect(edge({}).container.querySelector(".flow-bond")).toBeNull();
    cleanup();
    expect(edge({ bondMembers: 1 }).container.querySelector(".flow-bond")).toBeNull();
  });
});
