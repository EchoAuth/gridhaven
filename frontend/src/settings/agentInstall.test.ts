import { describe, expect, it } from "vitest";
import { envFile, installCommand, parseTags, shellQuote } from "./agentInstall";

const O = "https://gh.example.com";

describe("agentInstall", () => {
  it("builds a token command and omits empty tags", () => {
    expect(installCommand(O, { token: "gha_abc", name: "web", tags: [] })).toBe(
      "curl -fsSL https://gh.example.com/agent/install.sh | sh -s -- --url https://gh.example.com --token gha_abc --name web",
    );
  });
  it("adds tags and uses a key", () => {
    const c = installCommand(O, { key: "ghk_x", tags: ["a", "b"] });
    expect(c).toContain("--key ghk_x --name vps-1 --tags a,b");
    expect(c).not.toContain("--token");
  });
  it("quotes unsafe values", () => {
    expect(shellQuote("my host")).toBe("'my host'");
    expect(shellQuote("it's")).toBe("'it'\\''s'");
    expect(installCommand(O, { token: "gha_1", name: "my host", tags: [] })).toContain("--name 'my host'");
  });
  it("writes an env file", () => {
    expect(envFile(O, "gha_abc")).toBe("GRIDHAVEN_URL=https://gh.example.com\nGRIDHAVEN_AGENT_TOKEN=gha_abc\n");
  });
  it("parses tags", () => {
    expect(parseTags(" a, b,,a ")).toEqual(["a", "b"]);
  });
});
