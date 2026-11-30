import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { LinkKind, NodeType } from "../api/types";
import { linkGlyphs } from "./links";
import { nodeIcons } from "./nodes";

const nodeTypes: NodeType[] = ["server", "vm", "container", "switch", "router", "ap", "nas", "iot", "service"];
const linkKinds: LinkKind[] = ["ethernet", "wifi", "vlan", "virtual"];

describe("icon sets", () => {
  it.each(nodeTypes)("node icon %s renders a hidden svg", (t) => {
    const C = nodeIcons[t];
    const { container } = render(<C />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
  it.each(linkKinds)("link glyph %s renders a hidden svg", (k) => {
    const C = linkGlyphs[k];
    const { container } = render(<C />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
  it("covers every key exactly", () => {
    expect(Object.keys(nodeIcons).sort()).toEqual([...nodeTypes].sort());
    expect(Object.keys(linkGlyphs).sort()).toEqual([...linkKinds].sort());
  });
});
