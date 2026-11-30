import { cleanup, render } from "@testing-library/react";
import { Position, ReactFlowProvider } from "@xyflow/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// EdgeLabelRenderer portals into the ReactFlow viewport, which jsdom cannot lay out.
vi.mock("@xyflow/react", async (orig) => ({
  ...(await orig<typeof import("@xyflow/react")>()),
  EdgeLabelRenderer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
import type { LinkKind } from "../api/types";
import LinkEdge from "./LinkEdge";
import type { LinkEdgeData } from "./flowTypes";

afterEach(cleanup);

function edge(over: Partial<LinkEdgeData>) {
  const data: LinkEdgeData = { kind: "ethernet", label: "", vlanId: null, speedMbps: null, ...over };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const props: any = {
    id: "l-1", source: "n-1", target: "n-2", type: "link", data,
    sourceX: 0, sourceY: 0, targetX: 100, targetY: 50,
    sourcePosition: Position.Right, targetPosition: Position.Left,
    selected: false, animated: false, selectable: true, deletable: true,
    sourceHandleId: null, targetHandleId: null,
  };
  return render(
    <ReactFlowProvider>
      <svg>
        <LinkEdge {...props} />
      </svg>
    </ReactFlowProvider>,
  );
}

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
    const { container } = edge({ speedMbps });
    expect(container.querySelector(".flow-pill__speed")?.textContent).toBe(text);
  });
  it("renders no pill without label or speed", () => {
    const { container } = edge({});
    expect(container.querySelector(".flow-pill")).toBeNull();
  });
});
