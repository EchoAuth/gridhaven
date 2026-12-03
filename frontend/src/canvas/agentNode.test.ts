import { describe, expect, it } from "vitest";
import { isAgentNode } from "./agentNode";

describe("isAgentNode", () => {
  it("is true only for meta.agent === true", () => {
    expect(isAgentNode({ meta: { agent: true } })).toBe(true);
    expect(isAgentNode({ meta: { agent: "true" } })).toBe(false);
    expect(isAgentNode({ meta: { agent: false } })).toBe(false);
    expect(isAgentNode({ meta: {} })).toBe(false);
    expect(isAgentNode(undefined)).toBe(false);
  });
});
